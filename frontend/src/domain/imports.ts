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
import type { Customer, Database, ImportBatch, ImportRow, VehicleImage } from "@/types/domain";
import { createOrder, findDuplicate, isValidChassis, type NewOrderInput } from "./orders";
import { assertCan } from "./permissions";
import { plural } from "@/lib/format";
import { audit, runAction, WorkflowError, type Actor } from "./workflow";

import { columnOf, CORE_KEYS, CSV_ORDER, CURRENCIES, normDate, ORDER_FIELDS, valueNzdOf, type CsvColumn } from "./orderFields";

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
    source,
  };
}

/** Header row + one example row, for the downloadable template. */
export function csvTemplate() {
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [CSV_COLUMNS.map((c) => q(columnOf(c))).join(","), CSV_COLUMNS.map((c) => q(c.example)).join(",")].join("\n") + "\n";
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

/** Header cell → field key. Accepts the key ("customer_name"), the record column ("BUYER NAME") or the form label. */
export function headerKey(cell: string) {
  // Brackets are kept, so "ETD(Day-Month)" stays its own column and never overwrites "ETD".
  const norm = (x: string) => x.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const n = norm(cell);
  return ORDER_FIELDS.find((f) => f.key === n || norm(columnOf(f)) === n || norm(f.label) === n)?.key ?? n;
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

/** Validate one CSV row with the shared rules; a bad or duplicate chassis is an error here (never merged). */
export function validateRow(db: Database, data: Record<string, string>, seenVins: Set<string>, actor: Actor): { input?: NewOrderInput; errors: string[] } {
  const errors = Object.values(fieldErrors(db, data));
  const vin = (data.vin ?? "").trim().toUpperCase();
  if (vin) {
    if (!isValidChassis(vin)) errors.push("Chassis must be a 17-character VIN");
    const dupe = findDuplicate(db, vin);
    if (dupe) errors.push(`Duplicate chassis — already on ${dupe.id}`);
    else if (seenVins.has(vin)) errors.push("Duplicate chassis — appears earlier in this file");
  }
  if (errors.length) return { errors };
  seenVins.add(vin);
  return { errors, input: buildOrderInput(db, data, actor, "import") };
}

function assertIntakeOpen(db: Database) {
  if (db.settings.integrations.file_import === "disabled") throw new WorkflowError("Controlled file import is switched off. An admin enables it under Integrations.");
}

export type ParsedImportRow = {
  rowNo: number;
  data: Record<string, string>;
  vin: string;
  valid: boolean;
  errors: string[];
};

/** Parse & validate spreadsheet rows without mutating the database, for staged cross-match review. */
export function parseImportRows(db: Database, actor: Actor, rawRows: string[][]): ParsedImportRow[] {
  assertCan(actor.role, "orders.import");
  assertIntakeOpen(db);
  const rows = rawRows.filter((r) => r.some((v) => v.trim() !== ""));
  if (rows.length < 2) throw new WorkflowError("The file has no data rows.");
  const header = rows[0].map(headerKey);
  const missing = ORDER_FIELDS.filter((c) => isRequired(db, c) && !header.includes(c.key)).map(columnOf);
  if (missing.length) throw new WorkflowError(`Missing columns: ${missing.join(", ")}. Add them to the file and upload it again.`);

  const seen = new Set<string>();
  return rows.slice(1).map((cells, i) => {
    const data = Object.fromEntries(header.map((h, j) => [h, (cells[j] ?? "").trim()]));
    const vin = (data.vin ?? "").trim().toUpperCase();
    const { input, errors } = validateRow(db, data, seen, actor);
    return { rowNo: i + 2, data, vin, valid: !!input, errors };
  });
}

export type StagedImportInput = {
  ready: { rowNo: number; data: Record<string, string>; images?: VehicleImage[] }[];
  flagged: { rowNo: number; data: Record<string, string>; errors: string[] }[];
};

/** Commit a staged bulk import: create orders for ready rows (with matched images) and record flagged rows as exceptions. */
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
  const failed: ImportRow[] = [];

  for (const item of staged.ready) {
    const { input, errors } = validateRow(draft, item.data, seen, actor);
    if (input) {
      if (item.images?.length) input.vehicle = { ...input.vehicle, images: item.images };
      const res = createOrder(draft, actor, input);
      draft = res.db;
      try {
        draft = runAction(draft, actor, "validate", res.id);
      } catch (e) {
        if (!(e instanceof WorkflowError)) throw e;
      }
      createdIds.push(res.id);
    } else {
      failed.push({ id: `imr_${crypto.randomUUID().slice(0, 8)}`, batchId: batch.id, fileName, rowNo: item.rowNo, data: item.data, errors, status: "open", at: now, by: actor.id });
    }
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

  batch.created = createdIds.length;
  batch.orderIds = createdIds;
  batch.failed = failed.length;
  draft.imports = [batch, ...(draft.imports ?? [])];
  draft.importRows = [...failed, ...(draft.importRows ?? [])];
  audit(draft, actor, "Bulk import", `${fileName} · ${plural(batch.total, "row")} · ${plural(batch.created, "order")} created · ${batch.failed} sent to exceptions`);
  return { db: draft, batch, createdIds, failed };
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

/**
 * Append matched bulk vehicle photos to existing orders by order ID / VIN.
 * Preserves any photos already on the order.
 */
export function attachBulkImages(db: Database, actor: Actor, matches: BulkImageAttachItem[]) {
  assertCan(actor.role, "orders.import");
  const draft = structuredClone(db);
  const now = new Date().toISOString();
  let updatedOrders = 0;
  let totalPhotos = 0;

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

  if (updatedOrders > 0) {
    audit(draft, actor, "Bulk vehicle images", `${plural(totalPhotos, "photo")} matched across ${plural(updatedOrders, "order")}`);
  }
  return { db: draft, updatedOrders, totalPhotos };
}
