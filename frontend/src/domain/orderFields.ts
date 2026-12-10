/**
 * Order fields — ONE list shared by the Create order form, the CSV upload and
 * Edit order, so all three carry the same fields, labels, sections and
 * required rules. `key` is the form key; `column` is the source-record / CSV
 * column name. No imports from other domain modules (orders.ts and imports.ts
 * both read it).
 */
export type OrderFieldSection = "order" | "customer" | "vehicle" | "freight" | "inspection";

/** Who fills a field after the order is created. */
export type LaterRole = "finance" | "employee" | "checker";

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
  /**
   * Known only after the order is created, and filled by the role that owns
   * that work: Finance (invoice no., set automatically when the invoice is
   * generated), the employee in the "Release request" tab (shipping details) or the
   * Checker at "Release clearance" (inspection). Left off the Create order
   * form; Edit order and the CSV upload still carry it.
   */
  later?: LaterRole;
  /**
   * Not asked on Create order either: "system" — filled automatically when the
   * order is created (Ref. no. and AH ref. no. = the order ID, Order date =
   * today). Edit order and the CSV upload still carry it.
   */
  skipOnCreate?: "system";
};

export const SECTION_LABEL: Record<OrderFieldSection, string> = {
  order: "Order details",
  customer: "Buyer",
  vehicle: "Vehicle",
  freight: "Shipping",
  inspection: "Inspection",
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
 * set by the system, not entered, so they aren't fields here. The exception is
 * the two inspection codes (METER INSPECTION CD, INSPECTION CD), which the
 * Checker records with the inspection.
 */
export const ORDER_FIELDS: CsvColumn[] = [
  { key: "source_ref", skipOnCreate: "system", column: "REF.NO.", label: "Ref. no.", section: "order", example: "1052170", hint: "Reference in the source system" },
  { key: "ah_ref", skipOnCreate: "system", column: "AH REF.NO.", label: "AH ref. no.", section: "order", example: "1052170" },
  { key: "order_date", skipOnCreate: "system", column: "ORDER DATE", label: "Order date", section: "order", type: "date", example: "2026-11-02", hint: "YYYY-MM-DD or YYYYMMDD in the CSV" },
  { key: "invoice_no", later: "finance", column: "INVOICE NO.", label: "Invoice no.", section: "order", example: "40218835" },
  {
    key: "shipping_status", later: "employee",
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

  { key: "agent_name", column: "AGENT NAME", label: "Agent", section: "customer", example: "Kansai Export Co.", suggestions: ["Kansai Export Co.", "Chubu Auto Export", "Kanto Vehicle Trading"] },
  { key: "customer_name", column: "BUYER NAME", label: "Buyer name", section: "customer", required: true, example: "Harbour Motors Ltd", hint: "Matches an existing buyer by name, otherwise creates one" },
  { key: "buyer_address", column: "BUYER ADDRESS", label: "Buyer address", section: "customer", required: true, example: "12 Quay Street, Auckland 1010" },
  { key: "phone", column: "BUYER PHONE NUMBER", label: "Buyer phone number", section: "customer", example: "09 555 0140" },
  { key: "email", column: "BUYER EMAIL", label: "Buyer email", section: "customer", required: true, type: "email", example: "orders@harbourmotors.test" },
  { key: "consignee_cd", later: "finance", column: "DOCUMENT CONSIGNEE CD", label: "Document consignee code", section: "freight", example: "76314" },
  { key: "consignee_branch", later: "finance", column: "DOCUMENT CONSIGNEE BRANCH NO", label: "Document consignee branch no.", section: "freight", example: "0" },
  { key: "consignee_name", column: "DOCUMENT CONSIGNEE NAME", label: "Document consignee name", section: "freight", example: "Harbour Motors Ltd", hint: "The buyer, unless the documents go to someone else" },
  { key: "consignee_address", column: "DOCUMENT CONSIGNEE ADDRESS", label: "Document consignee address", section: "freight", example: "12 Quay Street, Auckland 1010" },
  { key: "consignee_phone", column: "DOCUMENT CONSIGNEE PHONE NUMBER", label: "Document consignee phone", section: "freight", example: "09 555 0140" },
  { key: "consignee_email", column: "DOCUMENT CONSIGNEE EMAIL", label: "Document consignee email", section: "freight", type: "email", example: "orders@harbourmotors.test" },
  { key: "shipper_cd", later: "finance", column: "DOCUMENT SHIPPER CD", label: "Document shipper code", section: "freight", example: "9813" },
  { key: "shipper_branch", later: "finance", column: "DOCUMENT SHIPPER BRANCH NO", label: "Document shipper branch no.", section: "freight", example: "0" },
  { key: "shipper_name", column: "DOCUMENT SHIPPER NAME", label: "Document shipper name", section: "freight", example: "Kansai Export Co., Ltd." },

  { key: "vin", column: "CHASSIS NO", label: "Chassis no.", section: "vehicle", required: true, example: "1C4HJWKG6JL876617", hint: "17-character chassis / VIN (e.g. 1C4HJWKG6JL876617)" },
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
  { key: "weight_kg", later: "employee", column: "WEIGHT", label: "Weight (kg)", section: "vehicle", type: "number", example: "1350" },
  { key: "gvm_kg", later: "employee", column: "GVM", label: "GVM (kg)", section: "vehicle", type: "number", example: "1625" },
  { key: "length_cm", later: "employee", column: "LENGTH", label: "Length (cm)", section: "vehicle", type: "number", example: "448" },
  { key: "width_cm", later: "employee", column: "WIDTH", label: "Width (cm)", section: "vehicle", type: "number", example: "175" },
  { key: "height_cm", later: "employee", column: "HEIGHT", label: "Height (cm)", section: "vehicle", type: "number", example: "149" },
  { key: "m3", later: "employee", column: "M3", label: "M3", section: "vehicle", type: "number", example: "11.69" },
  { key: "currency", later: "finance", column: "CURRENCY", label: "Currency", section: "vehicle", type: "select", example: "¥", options: CURRENCIES.map(({ value, label }) => ({ value, label })) },
  { key: "price", later: "finance", column: "PRICE", label: "Price", section: "vehicle", type: "number", example: "1250000", hint: "Customs value is worked out in NZD from this" },
  { key: "finance", later: "finance", column: "FINANCE", label: "Finance", section: "vehicle", example: "", hint: "Finance arrangement, if any" },
  { key: "landed", later: "finance", column: "LANDED", label: "Landed", section: "vehicle", example: "" },
  { key: "landed_price", later: "finance", column: "LANDED PRICE", label: "Landed price", section: "vehicle", type: "number", example: "0" },
  { key: "vehicle_condition", later: "checker", column: "VEHICLE CONDITION", label: "Vehicle condition", section: "vehicle", example: "Minor scratches, rear bumper" },
  { key: "stock_check", column: "STOCK CHECK", label: "Request stock check", section: "vehicle", type: "yesno", example: "no", hint: "Ask a checker to confirm the vehicle is in stock" },
  { key: "high_risk", skipOnCreate: "system", column: "HIGH RISK", label: "High risk", section: "order", type: "yesno", example: "no", hint: "Mark highest risk for Checker inspection" },
  {
    key: "queue_stage",
    skipOnCreate: "system",
    column: "QUEUE STAGE",
    label: "Queue stage",
    section: "order",
    type: "select",
    example: "Price & PO",
    options: [
      { value: "", label: "Price & PO (default)" },
      { value: "pricing", label: "Price & PO" },
      { value: "invoice_pending", label: "Generate invoice" },
      { value: "awaiting_payment", label: "Awaiting payment" },
      { value: "under_clearance", label: "Release clearance" },
      { value: "cleared", label: "Ready for release" },
      { value: "released", label: "Released" },
    ],
    hint: "Optional workflow queue stage (defaults to Price & PO)",
  },

  { key: "shipping_company", column: "SHIPPING COMPANY", label: "Shipping company", section: "freight", example: "Pacific Ro-Ro Lines", suggestions: ["Pacific Ro-Ro Lines", "Tasman Car Carriers", "Southern Cross Shipping"] },
  { key: "vessel", column: "VESSEL", label: "Vessel", section: "freight", required: true, example: "MV Tasman Trader" },
  { key: "voyage_no", column: "VOY.NO", label: "Voy. no.", section: "freight", required: true, example: "0117A" },
  { key: "booking_no", column: "BOOKING NO", label: "Booking no.", section: "freight", example: "18004412093" },
  { key: "origin_port", column: "POL", label: "POL (port of loading)", section: "freight", required: true, example: "Nagoya", suggestions: ["Nagoya", "Osaka", "Yokohama", "Kobe", "Southampton"] },
  { key: "destination_port", column: "POD", label: "POD (port of discharge)", section: "freight", required: true, example: "Auckland", suggestions: ["Auckland", "Tauranga", "Wellington", "Lyttelton"] },
  { key: "destination", column: "DESTINATION", label: "Destination", section: "freight", example: "NEW ZEALAND", suggestions: ["NEW ZEALAND", "AUSTRALIA"] },
  { key: "etd", column: "ETD", label: "ETD", section: "freight", type: "date", example: "2026-11-20", hint: "YYYY-MM-DD or YYYYMMDD in the CSV" },
  { key: "eta", column: "ETA", label: "ETA", section: "freight", required: true, type: "date", example: "2026-12-14", hint: "YYYY-MM-DD or YYYYMMDD in the CSV" },
  { key: "notes", column: "NOTE", label: "Note", section: "freight", example: "Dealer wants delivery before 20 Dec" },
  { key: "freight_forwarder", later: "employee", column: "FREIGHT FORWARDER", label: "Freight forwarder", section: "freight", example: "Chubu Forwarding" },
  { key: "keep_place", later: "employee", column: "KEEP PLACE", label: "Keep place", section: "freight", example: "Nagoya Yard 3", hint: "Yard holding the vehicle before loading" },
  { key: "gate_in", later: "employee", column: "GATE IN", label: "Gate in", section: "freight", type: "date", example: "2026-11-10" },
  { key: "bl_no", later: "employee", column: "B/L NO", label: "B/L no.", section: "freight", example: "PRRL18004412093" },
  { key: "house_bl_no", later: "employee", column: "HOUSE B/L NO", label: "House B/L no.", section: "freight", example: "40218835" },
  { key: "container_no", later: "employee", column: "CONTAINER NO", label: "Container no.", section: "freight", example: "TGHU 482193-0" },
  { key: "seal_no", later: "employee", column: "SEAL NO", label: "Seal no.", section: "freight", example: "SL-220418" },

  { key: "meter_inspection_cd", later: "checker", column: "METER INSPECTION CD", label: "Meter inspection code", section: "inspection", example: "0" },
  { key: "meter_inspection", later: "checker", column: "METER INSPECTION", label: "Meter inspection", section: "inspection", example: "Checked", suggestions: ["Checked", "Not checked"] },
  { key: "inspection_cd", later: "checker", column: "INSPECTION CD", label: "Inspection code", section: "inspection", example: "1" },
  { key: "inspection", later: "checker", column: "INSPECTION", label: "Inspection", section: "inspection", example: "Not inspected", suggestions: ["Not inspected", "Inspected"] },
  { key: "maf", later: "checker", column: "MAF", label: "MAF", section: "inspection", example: "JEVIC", suggestions: ["JEVIC", "QISJ", "ATJ"], hint: "Inspection agency" },
  { key: "facility_name", later: "checker", column: "FACILITY NAME", label: "Facility name", section: "inspection", example: "Nagoya Kinjo1" },
  { key: "aei", later: "checker", column: "AEI", label: "AEI", section: "inspection", example: "JP1004UV" },
  { key: "asbestos_check", later: "checker", column: "ASBESTOS CHECK", label: "Asbestos check", section: "inspection", example: "Clear", suggestions: ["Clear", "Found", "Not checked"] },
  { key: "asbestos_repair", later: "checker", column: "ASBESTOS REPAIR", label: "Asbestos repair", section: "inspection", example: "Not needed" },
  { key: "nzta_damage", later: "checker", column: "NZTA DAMAGE", label: "NZTA damage", section: "inspection", example: "None" },
];

/**
 * The fields an employee fills on Create order (Buyer · Vehicle · Shipping) — everything not marked
 * `later` or `skipOnCreate`. Request stock check and Agent aren't offered on Create order; the CSV upload still carries them.
 */
const NOT_ON_CREATE = new Set(["stock_check", "agent_name"]);
export const CREATE_FIELDS = ORDER_FIELDS.filter((f) => !f.later && !f.skipOnCreate && !NOT_ON_CREATE.has(f.key));

/**
 * Create order and Edit order steps, in small headed groups so each step reads in order
 * (source-record order within a group). Keys are Create order field keys.
 * Shipping › Documents: the document consignee and shipper (Finance can still change them on Generate invoice).
 */
export const STEP_GROUPS: Partial<Record<OrderFieldSection, { title: string; keys: string[] }[]>> = {
  customer: [
    { title: "Buyer", keys: ["customer_name", "phone", "email", "buyer_address"] },
  ],
  vehicle: [
    { title: "Identification", keys: ["vin", "make", "model", "model_code", "model_variant", "grade", "year", "colour"] },
    { title: "Specifications", keys: ["odometer_km", "engine_cc", "fuel", "seats", "shape"] },
  ],
  freight: [
    { title: "Carrier", keys: ["shipping_company", "vessel", "voyage_no", "booking_no"] },
    { title: "Route & dates", keys: ["origin_port", "destination_port", "destination", "etd", "eta"] },
    { title: "Documents", keys: ["consignee_name", "consignee_phone", "consignee_email", "shipper_name", "consignee_address"] },
    { title: "Note", keys: ["notes"] },
  ],
};

/** A step's items in their groups; anything not listed lands in a last "Other" group so nothing is lost. */
export function groupFields<T>(sec: OrderFieldSection, items: T[], keyOf: (t: T) => string): { title: string; fields: T[] }[] {
  const defs = STEP_GROUPS[sec] ?? [];
  const listed = new Set(defs.flatMap((g) => g.keys));
  const groups = defs.map((g) => ({ title: g.title, fields: g.keys.flatMap((k) => items.filter((t) => keyOf(t) === k)) }));
  const rest = items.filter((t) => !listed.has(keyOf(t)));
  if (rest.length) groups.push({ title: "Other", fields: rest });
  return groups.filter((g) => g.fields.length);
}

/**
 * CSV upload columns, in the same steps and groups as Create order (Buyer · Vehicle · Shipping),
 * then the columns filled after creation (system refs, logistics, finance, inspection).
 * Every order field appears exactly once.
 */
export const CSV_GROUPS: { title: string; fields: CsvColumn[] }[] = (() => {
  const steps: OrderFieldSection[] = ["customer", "vehicle", "freight"];
  const created = steps.flatMap((sec) =>
    groupFields(sec, CREATE_FIELDS.filter((f) => f.section === sec), (f) => f.key).map((g) => ({ title: `${SECTION_LABEL[sec]} · ${g.title}`, fields: g.fields })),
  );
  const used = new Set(created.flatMap((g) => g.fields.map((f) => f.key)));
  const later = (["order", ...steps, "inspection"] as OrderFieldSection[]).map((sec) => ({
    title: sec === "order" ? `${SECTION_LABEL.order} · Filled after creation` : sec === "inspection" ? SECTION_LABEL.inspection : `${SECTION_LABEL[sec]} · Filled after creation`,
    fields: ORDER_FIELDS.filter((f) => f.section === sec && !used.has(f.key)),
  }));
  return [...created, ...later].filter((g) => g.fields.length);
})();

/** The CSV template's column order (see CSV_GROUPS). */
export const CSV_ORDER: CsvColumn[] = CSV_GROUPS.flatMap((g) => g.fields);

/** The inspection fields — what the Checker records on a highest-risk order's Inspection request. */
export const INSPECTION_FIELDS = ORDER_FIELDS.filter((f) => f.section === "inspection");

/**
 * The source record's "documentation" group — what Finance confirms on Generate invoice:
 * the invoice no. (set automatically) and the document consignee and shipper printed on it.
 */
const DOCUMENTATION_COLUMNS = [
  "INVOICE NO.",
  "DOCUMENT CONSIGNEE CD",
  "DOCUMENT CONSIGNEE BRANCH NO",
  "DOCUMENT CONSIGNEE NAME",
  "DOCUMENT CONSIGNEE ADDRESS",
  "DOCUMENT CONSIGNEE PHONE NUMBER",
  "DOCUMENT CONSIGNEE EMAIL",
  "DOCUMENT SHIPPER CD",
  "DOCUMENT SHIPPER BRANCH NO",
  "DOCUMENT SHIPPER NAME",
];
export const DOCUMENTATION_FIELDS: CsvColumn[] = DOCUMENTATION_COLUMNS.map((c) => ORDER_FIELDS.find((f) => (f.column ?? f.key) === c)!);

/**
 * The source record's "finance" group, shown on Generate invoice: currency and price (from the
 * order — changing them goes through Edit order and a checker) and the finance / landed fields
 * Finance fills there.
 */
export const FINANCE_FIELDS: CsvColumn[] = ["CURRENCY", "PRICE", "FINANCE", "LANDED", "LANDED PRICE"].map((c) => ORDER_FIELDS.find((f) => (f.column ?? f.key) === c)!);

/** What Finance can change on Generate invoice: the documentation (not the invoice no.) and the finance / landed fields. */
export const INVOICE_EDIT_FIELDS: CsvColumn[] = [...DOCUMENTATION_FIELDS, ...FINANCE_FIELDS].filter((f) => !["INVOICE NO.", "CURRENCY", "PRICE"].includes(f.column ?? f.key));

/** Fields a role fills after creation (see `later`). */
export const laterFieldsFor = (role: string) => ORDER_FIELDS.filter((f) => f.later === role);

/** CSV / record column name for a field. */
export const columnOf = (f: CsvColumn) => f.column ?? f.key;

/** Fields that map onto the order's own model; every other filled field is kept in `order.record`. */
export const CORE_KEYS = new Set([
  "source_ref",
  "notes",
  "stock_check",
  "high_risk",
  "queue_stage",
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
]);

/** Normalize common date formats ("20261129", "2026-11-29", "2026/11/29", "29/11/2026", "11/29/2026") → "YYYY-MM-DD". */
export function normDate(v: string) {
  const s = v.trim();
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  if (compact) return `${compact[1]}-${compact[2]}-${compact[3]}`;
  const ymd = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(s);
  if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, "0")}-${ymd[3].padStart(2, "0")}`;
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const [, a, b, y] = dmy;
    const [m, d] = Number(b) > 12 && Number(a) <= 12 ? [a, b] : [b, a];
    return `${y}-${m.padStart(2, "0")}-${d.padStart(2, "0")}`;
  }
  return s;
}

/** Customs value in NZD from the record's price and currency. */
export function valueNzdOf(price: string, currency: string) {
  const rate = CURRENCIES.find((c) => c.value === currency.trim())?.toNzd ?? 1;
  return Math.round(Number(price) * rate);
}
