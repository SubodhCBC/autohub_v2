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
import type { Customer, Database, Evidence, ImportBatch, ImportRow } from "@/types/domain";
import { createOrder, findDuplicate, isValidChassis, type NewOrderInput } from "./orders";
import { assertCan } from "./permissions";
import { audit, WorkflowError, type Actor } from "./workflow";

/**
 * Order fields — ONE list shared by the Create order form and the CSV upload,
 * so the form and the file always carry the same fields, labels, sections and
 * required rules. `key` is the CSV column name.
 */
export type OrderFieldSection = "order" | "customer" | "vehicle" | "freight" | "evidence";

export type CsvColumn = {
  key: string;
  label: string;
  section: OrderFieldSection;
  required?: boolean;
  example: string;
  type?: "text" | "email" | "number" | "date" | "select" | "yesno";
  options?: { value: string; label: string }[];
  /** Suggestions offered while typing (free text still allowed). */
  suggestions?: string[];
  hint?: string;
};

export const SECTION_LABEL: Record<OrderFieldSection, string> = {
  order: "Order details",
  customer: "Customer",
  vehicle: "Vehicle",
  freight: "Freight",
  evidence: "Evidence",
};

export const ORDER_FIELDS: CsvColumn[] = [
  { key: "source_ref", label: "Source reference", section: "order", example: "BX-118204", hint: "Booking or file reference in the source system" },
  { key: "notes", label: "Notes", section: "order", example: "Dealer wants delivery before 20 Dec" },
  { key: "stock_check", label: "Request stock check", section: "order", type: "yesno", example: "no", hint: "Ask a checker to confirm the vehicle is in stock" },

  { key: "customer_name", label: "Customer name", section: "customer", required: true, example: "Harbour Motors Ltd", hint: "Matches an existing customer by name, otherwise creates one" },
  { key: "customer_type", label: "Customer type", section: "customer", required: true, type: "select", example: "dealer", options: [{ value: "dealer", label: "Dealer" }, { value: "private", label: "Private buyer" }] },
  { key: "contact", label: "Contact person", section: "customer", required: true, example: "Sam Rowe" },
  { key: "email", label: "Email", section: "customer", required: true, type: "email", example: "sam@harbourmotors.test" },
  { key: "phone", label: "Phone", section: "customer", example: "09 555 0140" },
  { key: "region", label: "Region", section: "customer", required: true, example: "Auckland", suggestions: ["Auckland", "Waikato", "Bay of Plenty", "Wellington", "Canterbury", "Otago", "Hawke's Bay", "Manawatū-Whanganui"] },

  { key: "vin", label: "Chassis / VIN", section: "vehicle", required: true, example: "ZVW30-1234567", hint: "Japanese chassis (NHP10-1234567) or a 17-character VIN" },
  { key: "make", label: "Make", section: "vehicle", required: true, example: "Toyota", suggestions: ["Toyota", "Mazda", "Nissan", "Honda", "Subaru", "Suzuki", "Mitsubishi", "BMW", "Land Rover", "MINI"] },
  { key: "model", label: "Model", section: "vehicle", required: true, example: "Prius" },
  { key: "year", label: "Year", section: "vehicle", required: true, type: "number", example: "2019" },
  { key: "colour", label: "Colour", section: "vehicle", example: "Silver" },
  { key: "value_nzd", label: "Customs value (NZD)", section: "vehicle", required: true, type: "number", example: "14500" },
  { key: "odometer_km", label: "Odometer (km)", section: "vehicle", type: "number", example: "48200" },

  { key: "vessel", label: "Vessel", section: "freight", required: true, example: "MV Tasman Trader" },
  { key: "voyage_no", label: "Voyage", section: "freight", required: true, example: "TT2612" },
  { key: "origin_port", label: "Origin port", section: "freight", required: true, example: "Yokohama", suggestions: ["Nagoya", "Osaka", "Yokohama", "Kobe", "Southampton"] },
  { key: "destination_port", label: "NZ port", section: "freight", required: true, example: "Auckland", suggestions: ["Auckland", "Tauranga", "Wellington", "Lyttelton"] },
  { key: "eta", label: "ETA", section: "freight", required: true, type: "date", example: "2026-12-14", hint: "YYYY-MM-DD in the CSV" },
  { key: "transporter", label: "Transporter", section: "freight", example: "KiwiHaul Logistics", suggestions: ["Pacific Car Carriers", "Northline Transport", "KiwiHaul Logistics"] },
  { key: "delivery_address", label: "Delivery address", section: "freight", example: "12 Quay Street, Auckland" },

  { key: "export_certificate_ref", label: "Export certificate", section: "evidence", example: "EC-55102", hint: "Reference in the CSV; attach the file in the form" },
  { key: "biosecurity_ref", label: "Biosecurity clearance", section: "evidence", example: "BIO-20931", hint: "Reference in the CSV; attach the file in the form" },
];

/** Kept for existing callers: the CSV columns are exactly the order fields. */
export const CSV_COLUMNS = ORDER_FIELDS;

/** Required flag after business rules (e.g. odometer can be made mandatory by an admin). */
export function isRequired(db: Database, f: CsvColumn) {
  return f.required || (f.key === "odometer_km" && !!db.settings.requiredFields.odometer);
}

const YES = new Set(["yes", "y", "true", "1"]);
export const isYes = (v?: string) => YES.has((v ?? "").trim().toLowerCase());

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Required and format checks shared by the form and the CSV (field key → message). */
export function fieldErrors(db: Database, data: Record<string, string>): Record<string, string> {
  const v = (k: string) => (data[k] ?? "").trim();
  const out: Record<string, string> = {};
  for (const f of ORDER_FIELDS) if (isRequired(db, f) && !v(f.key)) out[f.key] = `${f.label} is missing`;
  const type = v("customer_type").toLowerCase();
  if (type && type !== "dealer" && type !== "private") out.customer_type = "Customer type must be dealer or private";
  if (v("email") && !EMAIL.test(v("email"))) out.email = "Email is not valid";
  const year = Number(v("year"));
  if (v("year") && (!Number.isInteger(year) || year < 1980 || year > new Date().getFullYear() + 1)) out.year = "Year is not valid";
  if (v("value_nzd") && (Number.isNaN(Number(v("value_nzd"))) || Number(v("value_nzd")) < 0)) out.value_nzd = "Customs value must be a number";
  if (v("odometer_km") && Number.isNaN(Number(v("odometer_km")))) out.odometer_km = "Odometer must be a number";
  if (v("eta") && Number.isNaN(Date.parse(v("eta")))) out.eta = "ETA is not a valid date (use YYYY-MM-DD)";
  if (v("stock_check") && !["yes", "no", "y", "n", "true", "false", "1", "0"].includes(v("stock_check").toLowerCase())) out.stock_check = "Request stock check must be yes or no";
  return out;
}

/** Find a customer by name — the same rule for the form and the CSV. */
export function matchCustomer(db: Database, name: string): Customer | undefined {
  const n = name.trim().toLowerCase();
  return n ? db.orders.find((o) => o.customer.name.toLowerCase() === n)?.customer : undefined;
}

/** Turn checked field values (+ any attached files) into the capture input. */
export function buildOrderInput(db: Database, data: Record<string, string>, actor: Actor, source: "manual" | "import", files: Evidence[] = []): NewOrderInput {
  const v = (k: string) => (data[k] ?? "").trim();
  const customer: Customer = matchCustomer(db, v("customer_name")) ?? {
    id: `cus_${crypto.randomUUID().slice(0, 8)}`,
    name: v("customer_name"),
    type: v("customer_type").toLowerCase() as Customer["type"],
    contact: v("contact"),
    email: v("email"),
    phone: v("phone"),
    region: v("region"),
  };
  const now = new Date().toISOString();
  const ref = (kind: Evidence["kind"], value: string): Evidence => ({ id: `evd_${crypto.randomUUID().slice(0, 8)}`, kind, fileName: `Reference ${value}`, sizeKb: 0, at: now, by: actor.id });
  const has = (kind: Evidence["kind"]) => files.some((x) => x.kind === kind);
  const documents = [
    ...files,
    ...(v("export_certificate_ref") && !has("export_certificate") ? [ref("export_certificate", v("export_certificate_ref"))] : []),
    ...(v("biosecurity_ref") && !has("biosecurity") ? [ref("biosecurity", v("biosecurity_ref"))] : []),
  ];
  return {
    customer,
    vehicle: {
      vin: v("vin").toUpperCase(),
      make: v("make"),
      model: v("model"),
      year: Number(v("year")),
      colour: v("colour") || "Not recorded",
      valueNzd: Number(v("value_nzd")),
      odometerKm: v("odometer_km") ? Number(v("odometer_km")) : undefined,
    },
    voyage: { vessel: v("vessel"), voyageNo: v("voyage_no").toUpperCase(), originPort: v("origin_port"), destinationPort: v("destination_port"), eta: new Date(v("eta")).toISOString() },
    delivery: { transporter: v("transporter") || "To be arranged", address: v("delivery_address") || v("region") },
    documents,
    sourceRef: v("source_ref") || undefined,
    notes: v("notes") || undefined,
    requestStockCheck: isYes(v("stock_check")),
    source,
  };
}

/** Header row + one example row, for the downloadable template. */
export function csvTemplate() {
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [CSV_COLUMNS.map((c) => c.key).join(","), CSV_COLUMNS.map((c) => q(c.example)).join(",")].join("\n") + "\n";
}

/** Excel in some regions saves with ";" — detect the separator from the header line. */
function detectDelimiter(text: string) {
  const first = text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  return (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
}

/** Header cell → field key. Accepts the key ("customer_name") or the form label ("Customer name"). */
export function headerKey(cell: string) {
  const norm = (x: string) => x.trim().toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const n = norm(cell);
  return ORDER_FIELDS.find((f) => f.key === n || norm(f.label) === n)?.key ?? n;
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
    if (!isValidChassis(vin)) errors.push("Chassis fails format check");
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

/** Run a CSV file: create orders from valid rows, keep invalid rows as import exceptions. */
export function importCsv(db: Database, actor: Actor, fileName: string, text: string) {
  assertCan(actor.role, "orders.import");
  assertIntakeOpen(db);
  const rows = parseCsv(text);
  if (rows.length < 2) throw new WorkflowError("The file has no data rows.");
  const header = rows[0].map(headerKey);
  const missing = ORDER_FIELDS.filter((c) => isRequired(db, c) && !header.includes(c.key)).map((c) => c.key);
  if (missing.length) throw new WorkflowError(`Missing columns: ${missing.join(", ")}. Use the template.`);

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
  audit(draft, actor, "Bulk import", `${fileName} · ${batch.total} rows · ${batch.created} orders created · ${batch.failed} sent to exceptions`);
  return { db: draft, batch, createdIds, failed };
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
  const out = res.db;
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
