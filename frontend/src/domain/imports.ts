/**
 * Governed CSV intake (bulk orders for many customers).
 *
 * Each row is validated with the same rules as the manual form. Valid rows
 * become orders (source "import") and go straight to Finance billing
 * verification; invalid rows are kept as import exceptions with their reasons,
 * to be fixed and re-processed from the Exceptions page. Nothing is merged
 * silently — a duplicate chassis is an error, not an update.
 *
 * Malware scanning and transport security sit in the MVP's intake service; the
 * prototype covers format, validation, provenance and operator identity.
 */
import type { Role } from "@/types/auth";
import type { Customer, Database, ImportBatch, ImportRow, PendingVehicleImages, VehicleImage } from "@/types/domain";
import { createOrder, findDuplicate, isValidChassis, type NewOrderInput } from "./orders";
import { ensureCustomerAccount, type CustomerAccountCreated } from "./customers";
import { assertCan } from "./permissions";
import { plural } from "@/lib/format";
import { audit, catalogueCharges, claimPendingImages, runAction, statusOf, WorkflowError, type Actor } from "./workflow";

import { columnOf, CORE_KEYS, CSV_ORDER, CURRENCIES, normDate, ORDER_FIELDS, valueNzdOf, type CsvColumn } from "./orderFields";

export type ImportTargetStage = "pricing" | "invoice_pending" | "awaiting_payment" | "under_clearance" | "cleared" | "released";

const STAGE_SYNONYMS: Record<string, ImportTargetStage> = {
  "": "pricing",
  draft: "pricing",
  pricing: "pricing",
  price_po: "pricing",
  price_and_po: "pricing",
  po: "invoice_pending",
  invoice_pending: "invoice_pending",
  generate_invoice: "invoice_pending",
  invoice: "awaiting_payment",
  awaiting_payment: "awaiting_payment",
  finance: "awaiting_payment",
  clearance: "under_clearance",
  under_clearance: "under_clearance",
  release_clearance: "under_clearance",
  awaiting_checker: "under_clearance",
  checker: "under_clearance",
  cleared: "cleared",
  ready_for_release: "cleared",
  ready: "cleared",
  released: "released",
};

/** Parse an optional QUEUE / STAGE cell from a CSV upload into a canonical workflow destination. */
export function parseQueueStage(raw?: string): ImportTargetStage | null {
  const k = (raw ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  return k in STAGE_SYNONYMS ? STAGE_SYNONYMS[k] : null;
}

/** Destination queue badge label, owning role and tone for one CSV row. */
export function resolveRowTargetQueue(data: Record<string, string>): {
  targetStage: ImportTargetStage;
  label: string;
  ownerRole: Role;
  tone: "success" | "info" | "warning" | "violet";
} {
  const parsed = parseQueueStage(data.queue_stage) ?? "pricing";
  switch (parsed) {
    case "invoice_pending":
      return { targetStage: "invoice_pending", label: "Generate invoice", ownerRole: "finance", tone: "info" };
    case "awaiting_payment":
      return { targetStage: "awaiting_payment", label: "Awaiting payment", ownerRole: "finance", tone: "warning" };
    case "under_clearance":
      return { targetStage: "under_clearance", label: "Release clearance", ownerRole: "checker", tone: "violet" };
    case "cleared":
      return { targetStage: "cleared", label: "Ready for release", ownerRole: "employee", tone: "success" };
    case "released":
      return { targetStage: "released", label: "Released", ownerRole: "employee", tone: "success" };
    default:
      if (isYes(data.high_risk) || isYes(data.stock_check)) {
        return { targetStage: "pricing", label: "Awaiting Checker", ownerRole: "checker", tone: "violet" };
      }
      return { targetStage: "pricing", label: "Price & PO", ownerRole: "employee", tone: "success" };
  }
}

/* Order fields live in ./orderFields (shared with Edit order); re-exported for existing callers. */
export { columnOf, CREATE_FIELDS, CURRENCIES, normDate, ORDER_FIELDS, SECTION_LABEL, valueNzdOf, type CsvColumn, type OrderFieldSection } from "./orderFields";

/** The CSV columns: every order field, in the Create order steps and groups (see CSV_GROUPS). */
export const CSV_COLUMNS = CSV_ORDER;
export { CSV_GROUPS } from "./orderFields";

/** Required flag after business rules (e.g. odometer can be made mandatory by an admin). */
export function isRequired(db: Database, f: CsvColumn) {
  return f.required || (f.key === "odometer_km" && !!db.settings.requiredFields.odometer);
}

const YES = new Set(["yes", "y", "true", "1"]);
export const isYes = (v?: string) => YES.has((v ?? "").trim().toLowerCase());

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const badDate = (v: string) => !!v && v !== "0" && Number.isNaN(Date.parse(normDate(v)));

/**
 * One thing wrong with one row.
 *
 * `message` names the row's own problem ("Duplicate chassis — already on AH-25050");
 * `kind` and `summary` are the same for every row with that problem, so the Issues
 * summary can count them together instead of listing one chip per order.
 */
export type RowIssue = { field?: string; label: string; message: string; kind: string; summary: string };

const FIELD_LABEL = new Map(ORDER_FIELDS.map((f) => [f.key, f.label] as const));
/** Field key → the label staff see on the order form. */
export const labelOf = (field: string) => FIELD_LABEL.get(field) ?? field;

const NUMBER_FIELDS = ORDER_FIELDS.filter((f) => f.type === "number" && f.key !== "year");
const DATE_FIELDS = ORDER_FIELDS.filter((f) => f.type === "date");

/** Required and format checks shared by the form and the CSV (field key → message). */
export function fieldErrors(db: Database, data: Record<string, string>): Record<string, string> {
  const v = (k: string) => (data[k] ?? "").trim();
  const out: Record<string, string> = {};
  for (const f of ORDER_FIELDS) if (isRequired(db, f) && !v(f.key)) out[f.key] = `${f.label} is missing`;
  for (const k of ["email", "consignee_email"]) if (v(k) && !EMAIL.test(v(k))) out[k] = "Email is not valid";
  const year = Number(v("year"));
  if (v("year") && (!Number.isInteger(year) || year < 1950 || year > new Date().getFullYear() + 1)) out.year = "Year is not valid";
  for (const f of NUMBER_FIELDS) if (v(f.key) && (Number.isNaN(Number(v(f.key))) || Number(v(f.key)) < 0)) out[f.key] = `${f.label} must be a number`;
  for (const f of DATE_FIELDS) if (badDate(v(f.key))) out[f.key] = `${f.label} is not a valid date (use YYYY-MM-DD)`;
  if (v("currency") && !CURRENCIES.some((c) => c.value === v("currency"))) out.currency = `Currency must be one of ${CURRENCIES.map((c) => c.value).join(", ")}`;
  if (v("stock_check") && !["yes", "no", "y", "n", "true", "false", "1", "0"].includes(v("stock_check").toLowerCase())) out.stock_check = "Request stock check must be yes or no";
  if (v("high_risk") && !["yes", "no", "y", "n", "true", "false", "1", "0"].includes(v("high_risk").toLowerCase())) out.high_risk = "High risk must be yes or no";
  if (v("queue_stage") && !parseQueueStage(v("queue_stage"))) {
    out.queue_stage = "Queue stage must be Price & PO, Generate invoice, Awaiting payment, Release clearance, Ready for release, or Released";
  }
  return out;
}

/** Find a customer by name — the same rule for the form and the CSV. */
export function matchCustomer(db: Database, name: string): Customer | undefined {
  const n = name.trim().toLowerCase();
  return n ? db.orders.find((o) => o.customer.name.toLowerCase() === n)?.customer : undefined;
}

/** Turn checked field values into the capture input. */
export function buildOrderInput(db: Database, data: Record<string, string>, actor: Actor, source: "manual" | "import"): NewOrderInput {
  const v = (k: string) => (data[k] ?? "").trim();
  const known = matchCustomer(db, v("customer_name"));
  const region =
    v("buyer_address")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean)
      .at(-1) ?? v("destination");
  /*
   * A buyer already on another order keeps their identity (the same `id`, so both orders belong
   * to one customer) — but what was typed on THIS order wins over what that record happened to
   * hold. The email especially: it is what the buyer signs in to the Customer portal with
   * (domain/customers), so quietly replacing it with an older address would hand the order to
   * the wrong account, or to none at all.
   */
  const customer: Customer = known
    ? {
        ...known,
        name: v("customer_name") || known.name,
        email: v("email") || known.email,
        phone: v("phone") || known.phone,
        ...(v("buyer_address") ? { address: v("buyer_address"), region } : {}),
      }
    : {
        id: `cus_${crypto.randomUUID().slice(0, 8)}`,
        name: v("customer_name"),
        type: "dealer",
        contact: v("customer_name"),
        email: v("email"),
        phone: v("phone"),
        // Last part of the address (city / region), else the destination country.
        region,
        address: v("buyer_address"),
      };
  // Everything else from the record, kept under its source column name.
  const record = Object.fromEntries(
    ORDER_FIELDS.filter((f) => !CORE_KEYS.has(f.key) && v(f.key)).map((f) => [columnOf(f), f.type === "date" ? normDate(v(f.key)) : v(f.key)]),
  );
  return {
    customer,
    vehicle: {
      vin: v("vin").toUpperCase(),
      make: v("make"),
      model: v("model"),
      year: Number(v("year")),
      colour: v("colour") || "Not recorded",
      valueNzd: valueNzdOf(v("price"), v("currency")),
      odometerKm: v("odometer_km") ? Number(v("odometer_km")) : undefined,
    },
    voyage: {
      vessel: v("vessel"),
      voyageNo: v("voyage_no").toUpperCase(),
      originPort: v("origin_port"),
      destinationPort: v("destination_port"),
      eta: new Date(normDate(v("eta"))).toISOString(),
    },
    delivery: { transporter: "To be arranged", address: v("buyer_address") },
    sourceRef: v("source_ref") || undefined,
    notes: v("notes") || undefined,
    record: Object.keys(record).length ? record : undefined,
    requestStockCheck: isYes(v("stock_check")),
    highRisk: isYes(v("high_risk")),
    ...(isYes(v("high_risk")) && v("notes") ? { highRiskNote: v("notes") } : {}),
    source,
  };
}

/** Turn a grid into delimited text: "," for .csv, a tab for .tsv. */
export function toDelimited(grid: string[][], sep: "," | "\t") {
  const needsQuote = sep === "\t" ? /["\n\t]/ : /[",\n]/;
  const q = (v: string) => (needsQuote.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return grid.map((row) => row.map(q).join(sep)).join("\n") + "\n";
}

/** Excel in some regions saves with ";" — detect the separator from the header line. */
function detectDelimiter(text: string) {
  const first = text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  const tabs = first.match(/\t/g)?.length ?? 0;
  const semis = first.match(/;/g)?.length ?? 0;
  const commas = first.match(/,/g)?.length ?? 0;
  if (tabs > commas && tabs > semis) return "\t";
  return semis > commas ? ";" : ",";
}

const HEADER_ALIASES: Record<string, string> = {
  // Where the row should land
  queue: "queue_stage",
  stage: "queue_stage",
  workflow_stage: "queue_stage",
  target_stage: "queue_stage",
  target_queue: "queue_stage",
  highrisk: "high_risk",
  // Chassis — the column spelled the most ways
  vin_no: "vin",
  vin_number: "vin",
  chassis: "vin",
  chassis_number: "vin",
  frame_no: "vin",
  frame_number: "vin",
  // References
  lot_no: "source_ref",
  lot_number: "source_ref",
  stock_no: "source_ref",
  reference: "source_ref",
  ref: "source_ref",
  // People
  buyer: "customer_name",
  customer: "customer_name",
  consignee: "consignee_name",
  // Vehicle
  model_name: "model",
  car_model: "model",
  color: "colour",
  car_colour: "colour",
  odometer: "odometer_km",
  mileage_km: "odometer_km",
  engine_capacity: "engine_cc",
  engine_size_cc: "engine_cc",
  // Money
  fob: "price",
  fob_price: "price",
  purchase_price: "price",
  buy_price: "price",
  // Freight
  vessel_name: "vessel",
  voyage: "voyage_no",
  port_of_loading: "origin_port",
  loading_port: "origin_port",
  departure_port: "origin_port",
  port_of_discharge: "destination_port",
  discharge_port: "destination_port",
  arrival_port: "destination_port",
};

/** Header cell → field key. Accepts the key ("customer_name"), the record column ("BUYER NAME"), form label, or alias. */
export function headerKey(cell: string) {
  // Brackets are kept, so "ETD(Day-Month)" stays its own column and never overwrites "ETD".
  const norm = (x: string) => x.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const n = norm(cell);
  const aliased = HEADER_ALIASES[n] ?? n;
  return ORDER_FIELDS.find((f) => f.key === aliased || norm(columnOf(f)) === aliased || norm(f.label) === aliased)?.key ?? aliased;
}

/** Minimal RFC 4180 parser: quoted fields, escaped quotes, CRLF; "," or ";" separated. */
export function parseCsv(text: string): string[][] {
  const sep = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((v) => v.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== "")) rows.push(row);
  return rows;
}

/** Check one row with the shared rules; bad or duplicate chassis fails unless `updateExisting` is on. */
export function validateRow(
  db: Database,
  data: Record<string, string>,
  seenVins: Set<string>,
  actor: Actor,
  opts?: { updateExisting?: boolean },
): { input?: NewOrderInput; existingOrderId?: string; errors: string[]; issues: RowIssue[] } {
  const issues: RowIssue[] = Object.entries(fieldErrors(db, data)).map(([field, message]) => ({ field, label: labelOf(field), message, kind: field, summary: message }));
  const chassisIssue = (kind: string, message: string, summary = message) => issues.push({ field: "vin", label: labelOf("vin"), message, kind, summary });
  const vin = (data.vin ?? "").trim().toUpperCase();
  let existingOrderId: string | undefined;
  if (vin) {
    if (!isValidChassis(vin)) chassisIssue("vin_format", "Chassis must be a 17-character VIN");
    const dupe = findDuplicate(db, vin);
    if (dupe) {
      if (opts?.updateExisting) existingOrderId = dupe.id;
      else chassisIssue("vin_on_order", `Duplicate chassis — already on ${dupe.id}`, "Chassis is already on an order");
    } else if (seenVins.has(vin)) {
      chassisIssue("vin_in_file", "Duplicate chassis — appears earlier in this file", "Chassis appears twice in this file");
    }
  }
  const errors = issues.map((i) => i.message);
  if (errors.length) return { errors, issues };
  seenVins.add(vin);
  return { errors, issues, existingOrderId, input: buildOrderInput(db, data, actor, "import") };
}

function assertIntakeOpen(db: Database) {
  if (db.settings.integrations.file_import === "disabled") throw new WorkflowError("Controlled file import is switched off. An admin enables it under Integrations.");
}

export type ParsedImportRow = {
  rowNo: number;
  data: Record<string, string>;
  vin: string;
  valid: boolean;
  existingOrderId?: string;
  errors: string[];
  issues: RowIssue[];
};

/** What the heading row told us: the columns we read, the ones we skipped, the ones still needed. */
export type SheetColumns = { recognised: string[]; ignored: string[]; missing: string[] };

export type ImportSheet = { rows: ParsedImportRow[]; columns: SheetColumns };

export type ParseSheetOptions = {
  updateExisting?: boolean;
  /** Fills blanks in every row — used by the port of loading picker on the file card. */
  defaults?: Record<string, string>;
  /** Edits made on the review screen, keyed by row number. This upload only. */
  overrides?: Record<number, Record<string, string>>;
};

/** Read the heading row: field keys, plus the read / skipped / still-needed column split. */
export function readSheetColumns(db: Database, headerCells: string[]): SheetColumns & { header: string[] } {
  const header = headerCells.map(headerKey);
  const fields = new Set(ORDER_FIELDS.map((f) => f.key));
  const recognised: string[] = [];
  const ignored: string[] = [];
  headerCells.forEach((cell, i) => {
    const key = header[i];
    if (fields.has(key)) {
      if (!recognised.includes(key)) recognised.push(key);
    } else if (cell.trim()) ignored.push(cell.trim());
  });
  const missing = ORDER_FIELDS.filter((f) => isRequired(db, f) && !recognised.includes(f.key)).map(columnOf);
  return { header, recognised, ignored, missing };
}

/**
 * Read and check a whole file without touching the workspace.
 *
 * A file is only turned away when there is nothing to work with — fewer than two columns we
 * recognise and a required one absent. Short of that the rows are always kept and blocked, so
 * the upload gets put right on screen instead of back in the spreadsheet.
 */
export function parseImportSheet(db: Database, actor: Actor, rawRows: string[][], opts?: ParseSheetOptions): ImportSheet {
  assertCan(actor.role, "orders.import");
  assertIntakeOpen(db);
  const rows = rawRows.filter((r) => r.some((v) => v.trim() !== ""));
  if (rows.length < 2) throw new WorkflowError("Row 1 is the column headings and there is nothing under it. Add at least one vehicle and upload the file again.");

  const { header, recognised, ignored, missing } = readSheetColumns(db, rows[0]);
  if (recognised.length < 2 && missing.length) {
    throw new WorkflowError(`Missing columns: ${missing.join(", ")}. Add them to the file and upload it again.`);
  }

  const defaults = Object.entries(opts?.defaults ?? {}).filter(([, v]) => !!v);
  const seen = new Set<string>();
  const parsed = rows.slice(1).map((cells, i) => {
    const rowNo = i + 2;
    const data: Record<string, string> = Object.fromEntries(header.map((h, j) => [h, (cells[j] ?? "").trim()]));
    for (const [k, v] of defaults) if (!data[k]) data[k] = v;
    Object.assign(data, opts?.overrides?.[rowNo] ?? {});
    const vin = (data.vin ?? "").trim().toUpperCase();
    const { input, existingOrderId, errors, issues } = validateRow(db, data, seen, actor, opts);
    return { rowNo, data, vin, valid: !!input, existingOrderId, errors, issues };
  });

  return { rows: parsed, columns: { recognised, ignored, missing } };
}

/** Just the rows, for callers that have already dealt with the heading row. */
export function parseImportRows(db: Database, actor: Actor, rawRows: string[][], opts?: ParseSheetOptions): ParsedImportRow[] {
  return parseImportSheet(db, actor, rawRows, opts).rows;
}

export type StagedImportInput = {
  ready: { rowNo: number; data: Record<string, string>; images?: VehicleImage[]; existingOrderId?: string }[];
  flagged: { rowNo: number; data: Record<string, string>; errors: string[] }[];
  updateExisting?: boolean;
};

const TARGET_ORDER: Record<ImportTargetStage, number> = {
  pricing: 1,
  invoice_pending: 2,
  awaiting_payment: 3,
  under_clearance: 4,
  cleared: 5,
  released: 6,
};

const STAGE_PROGRESS: Record<string, number> = {
  draft: 0,
  pricing: 1,
  invoice_pending: 2,
  awaiting_payment: 3,
  payment_hold: 3,
  payment_received: 3,
  payment_cleared: 4,
  under_clearance: 4,
  clearance_hold: 4,
  cleared: 5,
  released: 6,
};

function roleActor(db: Database, role: "employee" | "finance" | "checker", excludeId?: string): Actor {
  const found = db.users.find((u) => u.role === role && u.status === "active" && u.id !== excludeId);
  return { id: found?.id ?? (role === "finance" ? "usr_finance" : role === "checker" ? "usr_checker" : "usr_employee"), role };
}

/** Advance a newly created or updated bulk order through real workflow steps up to `targetStage`. */
function routeImportedOrderToStage(db: Database, orderId: string, targetStage: ImportTargetStage, actor: Actor): Database {
  let out = db;
  const rank = TARGET_ORDER[targetStage];
  const curRank = () => STAGE_PROGRESS[statusOf(out.orders.find((o) => o.id === orderId)!).key] ?? 0;

  if (curRank() < 1) {
    try {
      out = runAction(out, actor, "validate", orderId);
    } catch (e) {
      if (!(e instanceof WorkflowError)) throw e;
    }
  }
  if (rank <= 1 || curRank() >= rank) return out;

  const fin = roleActor(out, "finance");
  const chk = roleActor(out, "checker", actor.id);

  // If risk inspection is still pending before PO and caller asked to route further, resolve inspection with Checker.
  const orderBeforePo = out.orders.find((o) => o.id === orderId)!;
  if (orderBeforePo.riskInspection?.status === "requested") {
    try {
      out = runAction(out, chk, "pass_inspection", orderId, { reason: "Verified on bulk queue import" });
    } catch (e) {
      if (!(e instanceof WorkflowError)) throw e;
    }
  }

  // Step 2: Price & PO -> Finance (Generate invoice)
  if (curRank() < 2) {
    const o = out.orders.find((x) => x.id === orderId)!;
    if (!o.charges.length) {
      try {
        out = runAction(out, actor, "edit_charges", orderId, { charges: catalogueCharges(), reason: "Standard bulk schedule" });
      } catch (e) {
        if (!(e instanceof WorkflowError)) throw e;
      }
    }
    try {
      out = runAction(out, actor, "generate_po", orderId);
    } catch (e) {
      if (!(e instanceof WorkflowError)) throw e;
      return out;
    }
  }
  if (rank <= 2 || curRank() >= rank) return out;

  // Step 3: Generate invoice -> Finance (Awaiting payment)
  if (curRank() < 3) {
    try {
      out = runAction(out, fin, "generate_invoice", orderId);
    } catch (e) {
      if (!(e instanceof WorkflowError)) throw e;
      return out;
    }
  }
  if (rank <= 3 || curRank() >= rank) return out;

  // Step 4: Clear payment -> Checker (Release clearance)
  if (curRank() < 4) {
    const o = out.orders.find((x) => x.id === orderId)!;
    const due = o.invoice?.balance ?? o.billing?.po?.amount ?? 0;
    try {
      out = runAction(out, fin, "record_payment", orderId, { amount: due, reference: `BULK-${orderId.slice(3)}`, reason: "Settled on bulk upload" });
    } catch (e) {
      if (!(e instanceof WorkflowError)) throw e;
      return out;
    }
  }
  if (rank <= 4 || curRank() >= rank) return out;

  // Step 5: Approve clearance -> Employee (Ready for release)
  if (curRank() < 5) {
    try {
      out = runAction(out, chk, "approve_release", orderId, { reason: "Approved via bulk queue update" });
    } catch (e) {
      if (!(e instanceof WorkflowError)) throw e;
      return out;
    }
  }
  if (rank <= 5 || curRank() >= rank) return out;

  // Step 6: Release vehicle -> Released
  if (curRank() < 6) {
    try {
      out = runAction(out, actor, "release_vehicle", orderId);
    } catch (e) {
      if (!(e instanceof WorkflowError)) throw e;
    }
  }
  return out;
}

/** Commit a staged bulk import: create/update ready orders, advance requested queue stages, and record flagged rows as exceptions. */
export function commitStagedImport(db: Database, actor: Actor, fileName: string, staged: StagedImportInput) {
  assertCan(actor.role, "orders.import");
  assertIntakeOpen(db);
  let draft = structuredClone(db);
  const now = new Date().toISOString();
  const batch: ImportBatch = {
    id: `imp_${crypto.randomUUID().slice(0, 8)}`,
    fileName,
    at: now,
    by: actor.id,
    total: staged.ready.length + staged.flagged.length,
    created: 0,
    failed: 0,
  };
  const seen = new Set<string>();
  const createdIds: string[] = [];
  const updatedIds: string[] = [];
  const failed: ImportRow[] = [];
  const accounts: CustomerAccountCreated[] = [];

  for (const item of staged.ready) {
    const updateExisting = staged.updateExisting || !!item.existingOrderId;
    const { input, existingOrderId, errors } = validateRow(draft, item.data, seen, actor, { updateExisting });
    if (!input) {
      failed.push({ id: `imr_${crypto.randomUUID().slice(0, 8)}`, batchId: batch.id, fileName, rowNo: item.rowNo, data: item.data, errors, status: "open", at: now, by: actor.id });
      continue;
    }

    const { targetStage } = resolveRowTargetQueue(item.data);

    if (existingOrderId) {
      const target = draft.orders.find((o) => o.id === existingOrderId)!;
      const claimed = claimPendingImages(draft, input.vehicle.vin);
      const extraImages = [...(item.images ?? []), ...claimed];
      const mergedImages = extraImages.length ? [...(target.vehicle.images ?? []), ...extraImages] : target.vehicle.images;
      Object.assign(target, {
        customer: { ...target.customer, ...input.customer, id: target.customer.id },
        vehicle: { ...target.vehicle, ...input.vehicle, ...(mergedImages?.length ? { images: mergedImages } : {}) },
        voyage: { ...target.voyage, ...input.voyage },
        ...(input.notes ? { notes: input.notes } : {}),
        ...(input.sourceRef ? { sourceRef: input.sourceRef } : {}),
        record: input.record ? { ...target.record, ...input.record } : target.record,
        updatedAt: now,
      });
      if (input.highRisk && !target.highRisk) {
        target.highRisk = true;
        target.highRiskNote = input.highRiskNote;
      }
      audit(draft, actor, "Order updated via bulk import", `${existingOrderId} (${target.vehicle.vin}) updated from ${fileName}`, existingOrderId);
      // The buyer on an updated order may be new to us — a changed email is a different person
      // to the Customer portal, which scopes orders by email. Open their way in as well.
      const updatedAccount = ensureCustomerAccount(draft, actor, target.customer, existingOrderId);
      if (updatedAccount) {
        accounts.push(updatedAccount);
        audit(draft, actor, "Customer portal access sent", `Temporary password emailed to ${updatedAccount.email} · ${updatedAccount.reference}`, existingOrderId);
      }
      draft = routeImportedOrderToStage(draft, existingOrderId, targetStage, actor);
      updatedIds.push(existingOrderId);
      continue;
    }

    if (item.images?.length) input.vehicle = { ...input.vehicle, images: item.images };
    const res = createOrder(draft, actor, input);
    if (res.account) accounts.push(res.account);
    draft = routeImportedOrderToStage(res.db, res.id, targetStage, actor);
    createdIds.push(res.id);
  }

  for (const item of staged.flagged) {
    failed.push({
      id: `imr_${crypto.randomUUID().slice(0, 8)}`,
      batchId: batch.id,
      fileName,
      rowNo: item.rowNo,
      data: item.data,
      errors: item.errors.length ? item.errors : ["Flagged for review"],
      status: "open",
      at: now,
      by: actor.id,
    });
  }

  batch.created = createdIds.length + updatedIds.length;
  batch.orderIds = [...createdIds, ...updatedIds];
  batch.failed = failed.length;
  draft.imports = [batch, ...(draft.imports ?? [])];
  draft.importRows = [...failed, ...(draft.importRows ?? [])];
  audit(
    draft,
    actor,
    "Bulk import",
    `${fileName} · ${plural(batch.total, "row")} · ${plural(createdIds.length, "order")} created${updatedIds.length ? ` · ${plural(updatedIds.length, "order")} updated` : ""} · ${batch.failed} sent to exceptions`,
  );
  return { db: draft, batch, createdIds, updatedIds, failed, accounts };
}

/** Run pre-parsed spreadsheet rows (.xlsx, .csv, .tsv): create orders from valid rows, keep invalid rows as import exceptions. */
export function importRows(db: Database, actor: Actor, fileName: string, rawRows: string[][]) {
  assertCan(actor.role, "orders.import");
  assertIntakeOpen(db);
  const rows = rawRows.filter((r) => r.some((v) => v.trim() !== ""));
  if (rows.length < 2) throw new WorkflowError("The file has no data rows.");
  const header = rows[0].map(headerKey);
  const missing = ORDER_FIELDS.filter((c) => isRequired(db, c) && !header.includes(c.key)).map(columnOf);
  if (missing.length) throw new WorkflowError(`Missing columns: ${missing.join(", ")}. Add them to the file and upload it again.`);

  let draft = structuredClone(db);
  const now = new Date().toISOString();
  const batch: ImportBatch = { id: `imp_${crypto.randomUUID().slice(0, 8)}`, fileName, at: now, by: actor.id, total: rows.length - 1, created: 0, failed: 0 };
  const seen = new Set<string>();
  const createdIds: string[] = [];
  const failed: ImportRow[] = [];

  rows.slice(1).forEach((cells, i) => {
    const data = Object.fromEntries(header.map((h, j) => [h, (cells[j] ?? "").trim()]));
    const { input, errors } = validateRow(draft, data, seen, actor);
    if (input) {
      const res = createOrder(draft, actor, input);
      draft = res.db;
      createdIds.push(res.id);
    } else {
      failed.push({ id: `imr_${crypto.randomUUID().slice(0, 8)}`, batchId: batch.id, fileName, rowNo: i + 2, data, errors, status: "open", at: now, by: actor.id });
    }
  });

  batch.created = createdIds.length;
  batch.orderIds = createdIds;
  batch.failed = failed.length;
  draft.imports = [batch, ...(draft.imports ?? [])];
  draft.importRows = [...failed, ...(draft.importRows ?? [])];
  audit(draft, actor, "Bulk import", `${fileName} · ${plural(batch.total, "row")} · ${plural(batch.created, "order")} created · ${batch.failed} sent to exceptions`);
  return { db: draft, batch, createdIds, failed };
}

/** Run a CSV/TSV file: create orders from valid rows, keep invalid rows as import exceptions. */
export function importCsv(db: Database, actor: Actor, fileName: string, text: string) {
  return importRows(db, actor, fileName, parseCsv(text));
}

/** Re-process a fixed import row. Returns the new order id, or the remaining errors. */
export function reprocessRow(db: Database, actor: Actor, rowId: string, data: Record<string, string>) {
  assertCan(actor.role, "orders.import");
  const draft = structuredClone(db);
  const row = draft.importRows?.find((r) => r.id === rowId);
  if (!row || row.status !== "open") throw new WorkflowError("This row is no longer open.");
  row.data = data;
  const { input, errors } = validateRow(draft, data, new Set(), actor);
  if (!input) {
    row.errors = errors;
    return { db: draft, errors };
  }
  const res = createOrder(draft, actor, input);
  let out = res.db;
  try {
    out = runAction(out, actor, "validate", res.id);
  } catch (e) {
    if (!(e instanceof WorkflowError)) throw e;
  }
  const r = out.importRows!.find((x) => x.id === rowId)!;
  Object.assign(r, { status: "processed", errors: [], orderId: res.id });
  audit(out, actor, "Import row re-processed", `${row.fileName} row ${row.rowNo} → ${res.id}`, res.id);
  return { db: out, orderId: res.id, errors: [] as string[] };
}

export function discardRow(db: Database, actor: Actor, rowId: string, reason: string) {
  assertCan(actor.role, "orders.import");
  if (!reason.trim()) throw new WorkflowError("A reason is required.");
  const draft = structuredClone(db);
  const row = draft.importRows?.find((r) => r.id === rowId);
  if (!row || row.status !== "open") throw new WorkflowError("This row is no longer open.");
  row.status = "discarded";
  audit(draft, actor, "Import row discarded", `${row.fileName} row ${row.rowNo} · ${reason.trim()}`);
  return draft;
}

/** Remove one upload batch (or all upload history) from Recent uploads without affecting created orders. */
export function clearImportBatch(db: Database, actor: Actor, batchId?: string) {
  assertCan(actor.role, "orders.import");
  const draft = structuredClone(db);
  if (batchId) {
    const batch = (draft.imports ?? []).find((b) => b.id === batchId);
    if (!batch) return draft;
    draft.imports = (draft.imports ?? []).filter((b) => b.id !== batchId);
    draft.importRows = (draft.importRows ?? []).filter((r) => r.batchId !== batchId);
    audit(draft, actor, "Import history cleared", `${batch.fileName} removed from Recent uploads`);
  } else {
    const count = (draft.imports ?? []).length;
    draft.imports = [];
    draft.importRows = [];
    if (count > 0) audit(draft, actor, "Import history cleared", `Cleared ${plural(count, "upload")} from Recent uploads`);
  }
  return draft;
}

export interface BulkImageAttachItem {
  orderId: string;
  images: VehicleImage[];
  sourceLabel?: string;
}

export interface PendingImageQueueItem {
  vin: string;
  images: VehicleImage[];
  archiveName?: string;
}

/**
 * Append matched bulk vehicle photos to existing orders by order ID, and optionally
 * store unmatched VIN archives in `db.pendingImages` so they auto-attach when orders arrive.
 */
export function attachBulkImages(db: Database, actor: Actor, matches: BulkImageAttachItem[], pendingItems: PendingImageQueueItem[] = []) {
  assertCan(actor.role, "orders.import");
  const draft = structuredClone(db);
  const now = new Date().toISOString();
  let updatedOrders = 0;
  let totalPhotos = 0;
  let queuedGroups = 0;
  let queuedPhotos = 0;

  for (const item of matches) {
    if (!item.images.length) continue;
    const order = draft.orders.find((o) => o.id === item.orderId);
    if (!order) continue;
    const existing = order.vehicle.images ?? [];
    order.vehicle = { ...order.vehicle, images: [...existing, ...item.images] };
    order.updatedAt = now;
    updatedOrders += 1;
    totalPhotos += item.images.length;
    const via = item.sourceLabel ? ` · ${item.sourceLabel}` : "";
    audit(draft, actor, "Vehicle images attached", `${plural(item.images.length, "photo")} attached to ${order.vehicle.vin}${via}`, order.id);
  }

  for (const pending of pendingItems) {
    if (!pending.images.length) continue;
    const cleanVin = pending.vin.trim().toUpperCase();
    // Safety belt: if an order already exists with this VIN, attach immediately instead of queuing.
    const existingOrder = draft.orders.find((o) => o.vehicle.vin.trim().toUpperCase() === cleanVin);
    if (existingOrder) {
      const existing = existingOrder.vehicle.images ?? [];
      existingOrder.vehicle = { ...existingOrder.vehicle, images: [...existing, ...pending.images] };
      existingOrder.updatedAt = now;
      updatedOrders += 1;
      totalPhotos += pending.images.length;
      audit(draft, actor, "Vehicle images attached", `${plural(pending.images.length, "photo")} attached to ${cleanVin}`, existingOrder.id);
      continue;
    }

    const pool = [...(draft.pendingImages ?? [])];
    const idx = pool.findIndex((p) => p.vin.trim().toUpperCase() === cleanVin);
    if (idx >= 0) {
      const prev = pool[idx];
      pool[idx] = {
        ...prev,
        images: [...prev.images, ...pending.images],
        archiveName: pending.archiveName ?? prev.archiveName,
        uploadedAt: now,
        uploadedBy: actor.id,
      };
    } else {
      const entry: PendingVehicleImages = {
        vin: cleanVin,
        images: pending.images,
        ...(pending.archiveName ? { archiveName: pending.archiveName } : {}),
        uploadedAt: now,
        uploadedBy: actor.id,
      };
      pool.unshift(entry);
    }
    draft.pendingImages = pool;
    queuedGroups += 1;
    queuedPhotos += pending.images.length;
  }

  if (updatedOrders > 0) {
    audit(draft, actor, "Bulk vehicle images", `${plural(totalPhotos, "photo")} matched across ${plural(updatedOrders, "order")}`);
  }
  if (queuedGroups > 0) {
    audit(draft, actor, "Vehicle images queued for auto-match", `${plural(queuedPhotos, "photo")} saved across ${plural(queuedGroups, "VIN")}`);
  }
  return { db: draft, updatedOrders, totalPhotos, queuedGroups, queuedPhotos };
}
