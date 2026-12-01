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
export type OrderFieldSection = "order" | "customer" | "vehicle" | "freight" | "inspection" | "evidence";

export type CsvColumn = {
  key: string;
  label: string;
  /** Column name in the source record / CSV export (e.g. "CHASSIS NO"). Defaults to `key`. */
  column?: string;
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
  customer: "Buyer",
  vehicle: "Vehicle",
  freight: "Shipping",
  inspection: "Inspection",
  evidence: "Evidence",
};

/** Purchase-price currencies and their NZD rate (customs value is held in NZD). */
export const CURRENCIES: { value: string; label: string; toNzd: number }[] = [
  { value: "¥", label: "¥ JPY", toNzd: 0.0112 },
  { value: "NZD", label: "NZD", toNzd: 1 },
  { value: "AUD", label: "AUD", toNzd: 1.09 },
  { value: "USD", label: "USD", toNzd: 1.68 },
  { value: "GBP", label: "GBP", toNzd: 2.13 },
];

/*
 * Columns follow the source order record (Hubnet-style export). System columns
 * — REG/UPDATED stamps, *CD codes, branch numbers, T&T IDs, flags, GUID — are
 * set by the system, not entered, so they aren't fields here.
 */
export const ORDER_FIELDS: CsvColumn[] = [
  { key: "source_ref", column: "REF.NO.", label: "Ref. no.", section: "order", example: "1052170", hint: "Reference in the source system" },
  { key: "ah_ref", column: "AH REF.NO.", label: "AH ref. no.", section: "order", example: "1052170" },
  { key: "order_date", column: "ORDER DATE", label: "Order date", section: "order", type: "date", example: "2026-11-02", hint: "YYYY-MM-DD or YYYYMMDD in the CSV" },
  { key: "agent_name", column: "AGENT NAME", label: "Agent", section: "order", example: "Kansai Export Co.", suggestions: ["Kansai Export Co.", "Chubu Auto Export", "Kanto Vehicle Trading"] },
  { key: "invoice_no", column: "INVOICE NO.", label: "Invoice no.", section: "order", example: "40218835" },
  { key: "booking_no", column: "BOOKING NO", label: "Booking no.", section: "order", example: "18004412093" },
  {
    key: "shipping_status",
    column: "STATUS",
    label: "Status",
    section: "order",
    type: "select",
    example: "BOOKED",
    options: [
      { value: "", label: "Not set" },
      { value: "BOOKED", label: "Booked" },
      { value: "GATE IN", label: "Gate in" },
      { value: "SHIPPED", label: "Shipped" },
      { value: "ARRIVED", label: "Arrived" },
    ],
  },
  { key: "notes", column: "NOTE", label: "Note", section: "order", example: "Dealer wants delivery before 20 Dec" },
  { key: "stock_check", label: "Request stock check", section: "order", type: "yesno", example: "no", hint: "Ask a checker to confirm the vehicle is in stock" },

  { key: "customer_name", column: "BUYER NAME", label: "Buyer name", section: "customer", required: true, example: "Harbour Motors Ltd", hint: "Matches an existing buyer by name, otherwise creates one" },
  { key: "buyer_address", column: "BUYER ADDRESS", label: "Buyer address", section: "customer", required: true, example: "12 Quay Street, Auckland 1010" },
  { key: "phone", column: "BUYER PHONE NUMBER", label: "Buyer phone number", section: "customer", example: "09 555 0140" },
  { key: "email", column: "BUYER EMAIL", label: "Buyer email", section: "customer", required: true, type: "email", example: "orders@harbourmotors.test" },
  { key: "consignee_name", column: "DOCUMENT CONSIGNEE NAME", label: "Document consignee name", section: "customer", example: "Harbour Motors Ltd", hint: "Leave blank when it's the buyer" },
  { key: "consignee_address", column: "DOCUMENT CONSIGNEE ADDRESS", label: "Document consignee address", section: "customer", example: "12 Quay Street, Auckland 1010" },
  { key: "consignee_phone", column: "DOCUMENT CONSIGNEE PHONE NUMBER", label: "Document consignee phone", section: "customer", example: "09 555 0140" },
  { key: "consignee_email", column: "DOCUMENT CONSIGNEE EMAIL", label: "Document consignee email", section: "customer", type: "email", example: "orders@harbourmotors.test" },
  { key: "shipper_name", column: "DOCUMENT SHIPPER NAME", label: "Document shipper name", section: "customer", example: "Kansai Export Co., Ltd." },

  { key: "vin", column: "CHASSIS NO", label: "Chassis no.", section: "vehicle", required: true, example: "ZVW30-1234567", hint: "Japanese chassis (NHP10-1234567) or a 17-character VIN" },
  { key: "make", column: "MAKE", label: "Make", section: "vehicle", required: true, example: "Toyota", suggestions: ["Toyota", "Mazda", "Nissan", "Honda", "Subaru", "Suzuki", "Mitsubishi", "BMW", "Land Rover", "MINI"] },
  { key: "model", column: "CAR NAME", label: "Car name", section: "vehicle", required: true, example: "Prius" },
  { key: "model_code", column: "MODEL CODE", label: "Model code", section: "vehicle", example: "DAA-ZVW30" },
  { key: "model_variant", column: "MODEL VARIANT", label: "Model variant", section: "vehicle", example: "0310" },
  { key: "grade", column: "GRADE", label: "Grade", section: "vehicle", example: "S Touring" },
  { key: "year", column: "YEAR", label: "Year", section: "vehicle", required: true, type: "number", example: "2019" },
  { key: "colour", column: "CAR COLOR", label: "Car color", section: "vehicle", example: "Silver" },
  { key: "odometer_km", column: "MILEAGE", label: "Mileage (km)", section: "vehicle", type: "number", example: "48200" },
  { key: "engine_cc", column: "ENGINE SIZE", label: "Engine size (cc)", section: "vehicle", type: "number", example: "1800" },
  { key: "fuel", column: "FUEL", label: "Fuel", section: "vehicle", example: "GASOLINE", suggestions: ["GASOLINE", "DIESEL", "HYBRID", "ELECTRIC", "LPG"] },
  { key: "seats", column: "SEAT1", label: "Seats", section: "vehicle", type: "number", example: "5" },
  { key: "shape", column: "SHAPE", label: "Shape", section: "vehicle", example: "W", hint: "Body shape code, e.g. S sedan, W wagon, H hatch" },
  { key: "weight_kg", column: "WEIGHT", label: "Weight (kg)", section: "vehicle", type: "number", example: "1350" },
  { key: "gvm_kg", column: "GVM", label: "GVM (kg)", section: "vehicle", type: "number", example: "1625" },
  { key: "length_cm", column: "LENGTH", label: "Length (cm)", section: "vehicle", type: "number", example: "448" },
  { key: "width_cm", column: "WIDTH", label: "Width (cm)", section: "vehicle", type: "number", example: "175" },
  { key: "height_cm", column: "HEIGHT", label: "Height (cm)", section: "vehicle", type: "number", example: "149" },
  { key: "m3", column: "M3", label: "M3", section: "vehicle", type: "number", example: "11.69" },
  { key: "currency", column: "CURRENCY", label: "Currency", section: "vehicle", required: true, type: "select", example: "¥", options: CURRENCIES.map(({ value, label }) => ({ value, label })) },
  { key: "price", column: "PRICE", label: "Price", section: "vehicle", required: true, type: "number", example: "1250000", hint: "Customs value is worked out in NZD from this" },

  { key: "shipping_company", column: "SHIPPING COMPANY", label: "Shipping company", section: "freight", example: "Pacific Ro-Ro Lines", suggestions: ["Pacific Ro-Ro Lines", "Tasman Car Carriers", "Southern Cross Shipping"] },
  { key: "vessel", column: "VESSEL", label: "Vessel", section: "freight", required: true, example: "MV Tasman Trader" },
  { key: "voyage_no", column: "VOY.NO", label: "Voy. no.", section: "freight", required: true, example: "0117A" },
  { key: "origin_port", column: "POL", label: "POL (port of loading)", section: "freight", required: true, example: "Nagoya", suggestions: ["Nagoya", "Osaka", "Yokohama", "Kobe", "Southampton"] },
  { key: "destination_port", column: "POD", label: "POD (port of discharge)", section: "freight", required: true, example: "Auckland", suggestions: ["Auckland", "Tauranga", "Wellington", "Lyttelton"] },
  { key: "destination", column: "DESTINATION", label: "Destination", section: "freight", example: "NEW ZEALAND", suggestions: ["NEW ZEALAND", "AUSTRALIA"] },
  { key: "etd", column: "ETD", label: "ETD", section: "freight", type: "date", example: "2026-11-20", hint: "YYYY-MM-DD or YYYYMMDD in the CSV" },
  { key: "eta", column: "ETA", label: "ETA", section: "freight", required: true, type: "date", example: "2026-12-14", hint: "YYYY-MM-DD or YYYYMMDD in the CSV" },
  { key: "freight_forwarder", column: "FREIGHT FORWARDER", label: "Freight forwarder", section: "freight", example: "Chubu Forwarding" },
  { key: "keep_place", column: "KEEP PLACE", label: "Keep place", section: "freight", example: "Nagoya Yard 3", hint: "Yard holding the vehicle before loading" },
  { key: "gate_in", column: "GATE IN", label: "Gate in", section: "freight", type: "date", example: "2026-11-10" },
  { key: "bl_no", column: "B/L NO", label: "B/L no.", section: "freight", example: "PRRL18004412093" },
  { key: "house_bl_no", column: "HOUSE B/L NO", label: "House B/L no.", section: "freight", example: "40218835" },
  { key: "container_no", column: "CONTAINER NO", label: "Container no.", section: "freight", example: "TGHU 482193-0" },
  { key: "seal_no", column: "SEAL NO", label: "Seal no.", section: "freight", example: "SL-220418" },

  { key: "inspection", column: "INSPECTION", label: "Inspection", section: "inspection", example: "Not inspected", suggestions: ["Not inspected", "Inspected"] },
  { key: "meter_inspection", column: "METER INSPECTION", label: "Meter inspection", section: "inspection", example: "Checked", suggestions: ["Checked", "Not checked"] },
  { key: "maf", column: "MAF", label: "MAF", section: "inspection", example: "JEVIC", suggestions: ["JEVIC", "QISJ", "ATJ"], hint: "Inspection agency" },
  { key: "aei", column: "AEI", label: "AEI", section: "inspection", example: "JP1004UV" },
  { key: "asbestos_check", column: "ASBESTOS CHECK", label: "Asbestos check", section: "inspection", example: "Clear", suggestions: ["Clear", "Found", "Not checked"] },
  { key: "asbestos_repair", column: "ASBESTOS REPAIR", label: "Asbestos repair", section: "inspection", example: "Not needed" },
  { key: "vehicle_condition", column: "VEHICLE CONDITION", label: "Vehicle condition", section: "inspection", example: "Minor scratches, rear bumper" },
  { key: "nzta_damage", column: "NZTA DAMAGE", label: "NZTA damage", section: "inspection", example: "None" },

  { key: "export_certificate_ref", label: "Export certificate", section: "evidence", example: "EC-55102", hint: "Reference in the CSV; attach the file in the form" },
  { key: "biosecurity_ref", label: "Biosecurity clearance", section: "evidence", example: "BIO-20931", hint: "Reference in the CSV; attach the file in the form" },
];

/** Kept for existing callers: the CSV columns are exactly the order fields. */
export const CSV_COLUMNS = ORDER_FIELDS;

/** CSV / record column name for a field. */
export const columnOf = (f: CsvColumn) => f.column ?? f.key;

/** Fields that map onto the order's own model; every other filled field is kept in `order.record`. */
const CORE_KEYS = new Set([
  "source_ref",
  "notes",
  "stock_check",
  "customer_name",
  "buyer_address",
  "phone",
  "email",
  "vin",
  "make",
  "model",
  "year",
  "colour",
  "odometer_km",
  "vessel",
  "voyage_no",
  "origin_port",
  "destination_port",
  "eta",
  "export_certificate_ref",
  "biosecurity_ref",
]);

/** Required flag after business rules (e.g. odometer can be made mandatory by an admin). */
export function isRequired(db: Database, f: CsvColumn) {
  return f.required || (f.key === "odometer_km" && !!db.settings.requiredFields.odometer);
}

const YES = new Set(["yes", "y", "true", "1"]);
export const isYes = (v?: string) => YES.has((v ?? "").trim().toLowerCase());

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "20261129" (source record) or "2026-11-29" → "2026-11-29"; anything else is returned as given. */
export function normDate(v: string) {
  const s = v.trim();
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : s;
}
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

/** Customs value in NZD from the record's price and currency. */
export function valueNzdOf(price: string, currency: string) {
  const rate = CURRENCIES.find((c) => c.value === currency.trim())?.toNzd ?? 1;
  return Math.round(Number(price) * rate);
}

/** Turn checked field values (+ any attached files) into the capture input. */
export function buildOrderInput(db: Database, data: Record<string, string>, actor: Actor, source: "manual" | "import", files: Evidence[] = []): NewOrderInput {
  const v = (k: string) => (data[k] ?? "").trim();
  const customer: Customer = matchCustomer(db, v("customer_name")) ?? {
    id: `cus_${crypto.randomUUID().slice(0, 8)}`,
    name: v("customer_name"),
    type: "dealer",
    contact: v("customer_name"),
    email: v("email"),
    phone: v("phone"),
    // Last part of the address (city / region), else the destination country.
    region:
      v("buyer_address")
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .at(-1) ?? v("destination"),
    address: v("buyer_address"),
  };
  const now = new Date().toISOString();
  const ref = (kind: Evidence["kind"], value: string): Evidence => ({ id: `evd_${crypto.randomUUID().slice(0, 8)}`, kind, fileName: `Reference ${value}`, sizeKb: 0, at: now, by: actor.id });
  const has = (kind: Evidence["kind"]) => files.some((x) => x.kind === kind);
  const documents = [
    ...files,
    ...(v("export_certificate_ref") && !has("export_certificate") ? [ref("export_certificate", v("export_certificate_ref"))] : []),
    ...(v("biosecurity_ref") && !has("biosecurity") ? [ref("biosecurity", v("biosecurity_ref"))] : []),
  ];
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
    documents,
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
  return (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ";" : ",";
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
  const missing = ORDER_FIELDS.filter((c) => isRequired(db, c) && !header.includes(c.key)).map(columnOf);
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
