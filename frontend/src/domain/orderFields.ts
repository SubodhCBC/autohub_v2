/**
 * Order fields — ONE list shared by the Create order form, the CSV upload and
 * Edit order, so all three carry the same fields, labels, sections and
 * required rules. `key` is the form key; `column` is the source-record / CSV
 * column name. No imports from other domain modules (orders.ts and imports.ts
 * both read it).
 */
export type OrderFieldSection = "order" | "customer" | "vehicle" | "freight" | "inspection" | "evidence";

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
   * generated), the employee at "Request release" (shipping details) or the
   * Checker at "Release clearance" (inspection). Left off the Create order
   * form; Edit order and the CSV upload still carry it.
   */
  later?: LaterRole;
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
  { key: "invoice_no", later: "finance", column: "INVOICE NO.", label: "Invoice no.", section: "order", example: "40218835" },
  { key: "booking_no", column: "BOOKING NO", label: "Booking no.", section: "order", example: "18004412093" },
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
  { key: "notes", column: "NOTE", label: "Note", section: "order", example: "Dealer wants delivery before 20 Dec" },
  { key: "stock_check", column: "STOCK CHECK", label: "Request stock check", section: "order", type: "yesno", example: "no", hint: "Ask a checker to confirm the vehicle is in stock" },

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
  { key: "weight_kg", later: "employee", column: "WEIGHT", label: "Weight (kg)", section: "vehicle", type: "number", example: "1350" },
  { key: "gvm_kg", later: "employee", column: "GVM", label: "GVM (kg)", section: "vehicle", type: "number", example: "1625" },
  { key: "length_cm", later: "employee", column: "LENGTH", label: "Length (cm)", section: "vehicle", type: "number", example: "448" },
  { key: "width_cm", later: "employee", column: "WIDTH", label: "Width (cm)", section: "vehicle", type: "number", example: "175" },
  { key: "height_cm", later: "employee", column: "HEIGHT", label: "Height (cm)", section: "vehicle", type: "number", example: "149" },
  { key: "m3", later: "employee", column: "M3", label: "M3", section: "vehicle", type: "number", example: "11.69" },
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
  { key: "freight_forwarder", later: "employee", column: "FREIGHT FORWARDER", label: "Freight forwarder", section: "freight", example: "Chubu Forwarding" },
  { key: "keep_place", later: "employee", column: "KEEP PLACE", label: "Keep place", section: "freight", example: "Nagoya Yard 3", hint: "Yard holding the vehicle before loading" },
  { key: "gate_in", later: "employee", column: "GATE IN", label: "Gate in", section: "freight", type: "date", example: "2026-11-10" },
  { key: "bl_no", later: "employee", column: "B/L NO", label: "B/L no.", section: "freight", example: "PRRL18004412093" },
  { key: "house_bl_no", later: "employee", column: "HOUSE B/L NO", label: "House B/L no.", section: "freight", example: "40218835" },
  { key: "container_no", later: "employee", column: "CONTAINER NO", label: "Container no.", section: "freight", example: "TGHU 482193-0" },
  { key: "seal_no", later: "employee", column: "SEAL NO", label: "Seal no.", section: "freight", example: "SL-220418" },

  { key: "inspection", later: "checker", column: "INSPECTION", label: "Inspection", section: "inspection", example: "Not inspected", suggestions: ["Not inspected", "Inspected"] },
  { key: "meter_inspection", later: "checker", column: "METER INSPECTION", label: "Meter inspection", section: "inspection", example: "Checked", suggestions: ["Checked", "Not checked"] },
  { key: "maf", later: "checker", column: "MAF", label: "MAF", section: "inspection", example: "JEVIC", suggestions: ["JEVIC", "QISJ", "ATJ"], hint: "Inspection agency" },
  { key: "aei", later: "checker", column: "AEI", label: "AEI", section: "inspection", example: "JP1004UV" },
  { key: "asbestos_check", later: "checker", column: "ASBESTOS CHECK", label: "Asbestos check", section: "inspection", example: "Clear", suggestions: ["Clear", "Found", "Not checked"] },
  { key: "asbestos_repair", later: "checker", column: "ASBESTOS REPAIR", label: "Asbestos repair", section: "inspection", example: "Not needed" },
  { key: "vehicle_condition", later: "checker", column: "VEHICLE CONDITION", label: "Vehicle condition", section: "inspection", example: "Minor scratches, rear bumper" },
  { key: "nzta_damage", later: "checker", column: "NZTA DAMAGE", label: "NZTA damage", section: "inspection", example: "None" },

  { key: "export_certificate_ref", label: "Export certificate", section: "evidence", example: "EC-55102", hint: "Reference in the CSV; attach the file in the form" },
  { key: "biosecurity_ref", label: "Biosecurity clearance", section: "evidence", example: "BIO-20931", hint: "Reference in the CSV; attach the file in the form" },
];

/** The fields an employee fills on Create order — everything not marked `later`. */
export const CREATE_FIELDS = ORDER_FIELDS.filter((f) => !f.later);

/** Fields a role fills after creation (see `later`). */
export const laterFieldsFor = (role: string) => ORDER_FIELDS.filter((f) => f.later === role);

/** CSV / record column name for a field. */
export const columnOf = (f: CsvColumn) => f.column ?? f.key;

/** Fields that map onto the order's own model; every other filled field is kept in `order.record`. */
export const CORE_KEYS = new Set([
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

/** "20261129" (source record) or "2026-11-29" → "2026-11-29"; anything else is returned as given. */
export function normDate(v: string) {
  const s = v.trim();
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : s;
}

/** Customs value in NZD from the record's price and currency. */
export function valueNzdOf(price: string, currency: string) {
  const rate = CURRENCIES.find((c) => c.value === currency.trim())?.toNzd ?? 1;
  return Math.round(Number(price) * rate);
}
