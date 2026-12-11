/**
 * Core domain model shared by every role. Mirror these in the NestJS DTOs /
 * Prisma schema so the frontend carries into the MVP unchanged.
 */
import type { Role } from "./auth";

export type ID = string;
export type ISODate = string;

/** Order lifecycle — one order moves left to right (see domain/workflow STAGES). */
export type OrderStage =
  | "draft" // created by the employee, details not confirmed yet
  | "pricing" // employee sets the price breakdown, then generates the PO
  | "awaiting_payment" // PO with Finance: invoice raised, payment recorded, then cleared (or on hold)
  | "payment_cleared" // paid, invoiced, ledger updated — employee requests release
  | "clearance" // checker verifies the vehicle details
  | "clearance_hold" // checker put it on hold — employee fixes and resubmits
  | "cleared" // checker approved — employee releases the vehicle
  | "released"; // vehicle released (final)

/** not_invoiced → awaiting (invoice sent) → received (paid in full, to clear) → cleared; held while with Finance. */
export type PaymentStatus = "not_invoiced" | "awaiting" | "received" | "cleared" | "held";
export type RecordSource = "manual" | "import";

export type Customer = {
  id: ID;
  name: string;
  type: "dealer" | "private";
  contact: string;
  email: string;
  phone: string;
  region: string;
  /** Postal address (BUYER ADDRESS in the source record). */
  address?: string;
};

export type VehicleImage = {
  id: ID;
  url: string;
  label?: string;
  fileName?: string;
};

export type Vehicle = {
  vin: string;
  make: string;
  model: string;
  year: number;
  colour: string;
  /** Customs value in NZD. */
  valueNzd: number;
  odometerKm?: number;
  /** Photos of the vehicle (static sample URLs or uploaded data URLs). */
  images?: VehicleImage[];
};

export type Voyage = {
  vessel: string;
  voyageNo: string;
  originPort: string;
  destinationPort: string;
  eta: ISODate;
  arrivedAt?: ISODate;
};

export type Charge = {
  code: string;
  label: string;
  amount: number;
  /** True when the amount differs from the catalogue rule. */
  overridden?: boolean;
};

/** A payment recorded against the ledger invoice (with provenance). */
export type Payment = {
  amount: number;
  /** Bank / remittance reference. */
  reference: string;
  /** Optional note from Finance (e.g. "Paid by the dealer's parent company"). */
  note?: string;
  /** Files attached as proof (remittance advice, bank slip…). The prototype keeps file details only. */
  attachments?: PaymentAttachment[];
  at: ISODate;
  by: ID;
};

/** A file attached to a payment: its details (the prototype doesn't store the file itself). */
export type PaymentAttachment = { fileName: string; sizeKb: number; mime?: string };

/** One line of a customer price: the vehicle, a charge, or an adjustment (negative = discount). */
export type PriceLine = { kind: "vehicle" | "charge" | "adjustment"; code: string; label: string; amount: number };

/** Customer price as ordered (PO) and invoiced. NZD; GST is added on the subtotal. */
export type PriceBreakdown = { lines: PriceLine[]; subtotal: number; gstRate: number; gst: number; total: number };

export type Invoice = {
  instructionId: string;
  invoiceNo?: string;
  postedAt?: ISODate;
  /** Finance user who created the invoice. */
  postedBy?: ID;
  /** Payment due date (from the payment terms set when it was generated). */
  dueAt?: ISODate;
  /** Price breakdown invoiced (from the PO). */
  breakdown?: PriceBreakdown;
  total: number;
  balance: number;
  payments?: Payment[];
};

export type Delivery = {
  transporter: string;
  address: string;
};

export type EvidenceKind = "export_certificate" | "biosecurity" | "remittance" | "other";

/** A supporting document. The prototype keeps file details only; the MVP stores the file. */
export type Evidence = {
  id: ID;
  kind: EvidenceKind;
  fileName: string;
  sizeKb: number;
  /** MIME type of the uploaded file (absent on reference-only records). */
  mime?: string;
  at: ISODate;
  by: ID;
};

/** Who entered a value, when, and from where. */
export type Provenance = { by: ID; at: ISODate; source: RecordSource };

/** One field edit, kept for before/after history and maker-checker review. */
export type FieldChange = { field: string; label: string; before: string; after: string };

/** Notification sent to a stakeholder (customer, transporter, team). */
export type Notice = {
  id: ID;
  at: ISODate;
  orderId: ID;
  to: string;
  channel: "email" | "in_app";
  subject: string;
};

/** Purchase order the employee generates from the price breakdown; Finance takes payment against it. */
export type PurchaseOrder = {
  number: string;
  /** Total incl. GST, NZD. */
  amount: number;
  breakdown: PriceBreakdown;
  generatedAt: ISODate;
  generatedBy: ID;
};

export type Billing = { po?: PurchaseOrder };

export type Order = {
  id: ID;
  createdAt: ISODate;
  updatedAt: ISODate;
  source: RecordSource;
  /** Reference in the source system or import file, when known. */
  sourceRef?: string;
  ownerId: ID;
  stage: OrderStage;
  customer: Customer;
  vehicle: Vehicle;
  voyage: Voyage;
  charges: Charge[];
  invoice?: Invoice;
  paymentStatus: PaymentStatus;
  delivery?: Delivery;
  /** Contingency records stay "not yet reconciled" until matched to Hubnet / ledger. */
  reconciled: boolean;
  /** Supporting documents attached to the order. */
  evidence?: Evidence[];
  /** Per-field provenance, keyed by field path (e.g. "vehicle.vin"). */
  provenance?: Record<string, Provenance>;
  /** Internal notes entered with the order. */
  notes?: string;
  /**
   * Source-record fields with no place of their own on the order (agent, model
   * code, B/L, inspection…), keyed by their record column name, e.g. "B/L NO".
   */
  record?: Record<string, string>;
  /** The PO generated by the employee (from "Generate PO" on). */
  billing?: Billing;
  /** Set while the checker has the release clearance on hold. */
  clearanceHold?: { reason: string; by: ID; at: ISODate };
  /** When the employee released the vehicle. */
  releasedAt?: ISODate;
  /** Physical stock check, when one was requested. */
  stock?: StockCheck;
  /** Marked "highest risk" at Create order: the Checker inspects it (maker-checker) before Generate PO. */
  highRisk?: boolean;
  /** Why it was marked highest risk — the employee's note to the Checker (shown on every page that shows the request). */
  highRiskNote?: string;
  /** The Checker's inspection of a highest-risk order. */
  riskInspection?: RiskInspection;
};

export type ExceptionType = "validation" | "duplicate" | "missing_evidence" | "pricing" | "payment" | "reconciliation" | "other";
export type ExceptionSeverity = "low" | "medium" | "high";

export type OrderException = {
  id: ID;
  orderId: ID;
  type: ExceptionType;
  reason: string;
  severity: ExceptionSeverity;
  /** Blocking exceptions stop the release clearance. */
  blocking: boolean;
  ownerRole: Role;
  status: "open" | "resolved";
  createdAt: ISODate;
  resolvedAt?: ISODate;
  resolvedBy?: ID;
  /** Who raised it by hand (absent when the system raised it). */
  raisedBy?: ID;
  /** Resolution note (kept with the exception as well as in the audit trail). */
  resolution?: string;
  /** Evidence attached to support or resolve this exception. */
  evidenceIds?: ID[];
  /**
   * The Create order fields this exception is about (CREATE_FIELDS keys, e.g. "vin", "email").
   * Chosen when raising by hand; matched from the reason for system-raised ones (see domain/exceptionContext).
   */
  fields?: string[];
  /**
   * Where the order was in the employee's "My work queue" when this was raised:
   * "create" (at Create order), "po", "payment", "paid", "checker", "ready" or "released".
   */
  stage?: ExceptionStage;
  /** Fields and stage were chosen by the person who raised it — never re-inferred. */
  contextManual?: boolean;
  /** Version of the inference rules that filled `fields`/`stage` (re-run when the rules improve). */
  contextAuto?: number;
};

export type ExceptionStage = "create" | "po" | "invoice" | "payment" | "paid" | "checker" | "ready" | "released";

/**
 * release = the checker's vehicle clearance; order_change = high-risk field edits; stock_check = is the vehicle
 * physically in stock?; inspection = the checker inspects an order marked "highest risk" at Create order.
 */
export type ApprovalKind = "release" | "order_change" | "stock_check" | "inspection";

/** Inspection of an order marked highest risk; the checker records the inspection fields and passes or fails it. */
export type RiskInspection = { status: "requested" | "passed" | "failed"; requestedBy: ID; requestedAt: ISODate; checkedBy?: ID; checkedAt?: ISODate; note?: string; /** The employee's note to the Checker when marking it highest risk. */ requestNote?: string };

/** Stock check the employee asks for at Create order; the checker answers Found / Not found. */
export type StockCheck = { status: "requested" | "found" | "not_found"; requestedBy: ID; requestedAt: ISODate; checkedBy?: ID; checkedAt?: ISODate; note?: string };

export type Approval = {
  id: ID;
  orderId: ID;
  kind: ApprovalKind;
  requestedBy: ID;
  requestedAt: ISODate;
  status: "pending" | "approved" | "rejected";
  decidedBy?: ID;
  decidedAt?: ISODate;
  reason?: string;
  /** Note left by the requester. */
  requestNote?: string;
  /** Proposed high-risk field changes awaiting sign-off (order_change). */
  changes?: FieldChange[];
  /** Files the Checker attached with the decision (details only; also kept as the order's evidence). */
  attachments?: PaymentAttachment[];
};

export type AuditEvent = {
  id: ID;
  at: ISODate;
  actorId: ID;
  actorRole: Role | "system";
  orderId?: ID;
  action: string;
  detail: string;
};

export type StaffAddress = {
  street: string;
  suburb?: string;
  city: string;
  region?: string;
  postcode: string;
  country: string;
};

/**
 * What a buyer told Autohub when they registered (domain/registration). Kept on their account
 * so Autohub has the company, the delivery address the export certificate is couriered to, and
 * the billing address, without asking again on every order.
 */
export type CustomerRegistration = {
  firstName: string;
  lastName: string;
  jobTitle?: string;
  email: string;
  mobile: string;
  phone: string;
  fax?: string;
  importerType: string;
  /** Supplied by a Registered Motor Trader. */
  motorTraderRef?: string;
  company: string;
  physical: StaffAddress;
  /** Where vehicles and the export certificate go; `sameAsPhysical` when it's the company address. */
  delivery: { company?: string; sameAsPhysical: boolean; address: StaffAddress };
  billing: { sameAsPhysical: boolean; address: StaffAddress };
  website?: string;
  /** NZ customers only. */
  co2Number?: string;
  heardFrom?: string;
  /** When they agreed to the Autohub terms of trade. */
  agreedTermsAt: ISODate;
  registeredAt: ISODate;
};

export type StaffUser = {
  id: ID;
  /** Staff number shown to people, e.g. "EMP-1001" (the `id` stays internal). */
  employeeId: string;
  name: string;
  email: string;
  role: Role;
  title: string;
  /** Contact number, e.g. "+64 21 555 0142". */
  phone?: string;
  address?: StaffAddress;
  status: "active" | "invited" | "suspended";
  mfa: boolean;
  lastActiveAt?: ISODate;
  /** SHA-256 of the password (prototype). Seeded demo accounts use the shared demo password. */
  passwordHash?: string;
  /** One-time activation token while status is "invited". */
  inviteToken?: string;
  /**
   * Customer accounts only: the temporary password emailed with the first order, kept in the
   * clear until the buyer sets their own (as `inviteToken` is for staff) and deleted then.
   * The MVP emails it and stores nothing but the hash — see domain/customers.
   */
  tempPassword?: string;
  /** Signed in on a temporary password: choose a real one before the portal opens. */
  mustChangePassword?: boolean;
  /** Customer accounts opened by the buyer themselves: what they told us when they registered. */
  registration?: CustomerRegistration;
  invitedAt?: ISODate;
  invitedBy?: ID;
};

export type AdapterMode = "disabled" | "mock" | "live";

export type IntegrationId = "manual" | "file_import" | "hubnet" | "interim_ledger" | "exo" | "notifications";

/** Admin-configurable business rules and integration modes. */
export type Settings = {
  /** Charges more than this % outside the price list are flagged "Off price list". */
  overrideThresholdPct: number;
  /** Payment must be cleared before release (policy — locked on). */
  releaseRequiresCleared: true;
  /** Requester can never approve their own release (policy — locked on). */
  segregationOfDuties: true;
  requiredFields: Record<string, boolean>;
  integrations: Record<IntegrationId, AdapterMode>;
  /** Set once the CSV intake default has been applied, so an admin's later "Disabled" is respected. */
  fileImportDefaulted?: true;
  /** Set once older records were brought up to the current workflow (mocks/backfill). */
  /** @deprecated One-shot flag; `backfill` now runs on every load (see store/db upgrade). */
  backfilled?: true;
  /** "empty" = the workspace was started with no orders (day-one view); absent = sample data. */
  dataset?: "empty";
  /** Set once the workspace was moved to "without data" as the default (server/store), so a later switch to sample data sticks. */
  emptyDefaulted?: true;
};

export type Database = {
  version: number;
  seededAt: ISODate;
  settings: Settings;
  users: StaffUser[];
  orders: Order[];
  exceptions: OrderException[];
  approvals: Approval[];
  audit: AuditEvent[];
  /** Stakeholder notifications (absent in data saved before this was added). */
  notices?: Notice[];
  /** CSV intake batches and the rows that failed validation. */
  imports?: ImportBatch[];
  importRows?: ImportRow[];
  /** Vehicle photos uploaded before their matching order arrives (auto-attached on create/import). */
  pendingImages?: PendingVehicleImages[];
  /** Bulk upload images runs, newest first. The last 500 are kept. */
  imageUploads?: ImageUploadBatch[];
  /**
   * The other dataset, parked while this one is in use (see store/db loadDataset),
   * so switching between "with data" and "without data" never loses work.
   */
  parked?: Database;
};

export type PendingVehicleImages = {
  /** Normalized Chassis / VIN (or archive key) used for auto-matching. */
  vin: string;
  images: VehicleImage[];
  archiveName?: string;
  uploadedAt: ISODate;
  uploadedBy: ID;
};

/** One photo out of a zip, in the upload log. The picture itself lives on the order or in the queue. */
export type UploadedPhoto = {
  /** SHA-256 of the compressed bytes — the same picture always gets the same id. */
  hash: string;
  fileName: string;
  /** Whether that exact picture was already at its destination when the zip was read. */
  existed: boolean;
};

/** What became of one zip in a bulk image upload. */
export type UploadedZip = {
  name: string;
  chassis: string;
  result: "attached" | "waiting" | "empty" | "failed";
  /** Photos found inside. */
  photos: number;
  /** Photos that were not already there. */
  added: number;
  /** Files inside that were not photos. */
  ignored: number;
  orderId?: ID;
  /** Only set when the zip could not be read. */
  reason?: string;
  images: UploadedPhoto[];
};

/** One run of Bulk upload images — kept so every photo can be traced back to who sent it. */
export type ImageUploadBatch = {
  id: ID;
  startedAt: ISODate;
  completedAt: ISODate;
  by: ID;
  zips: UploadedZip[];
};

export type ImportBatch = { id: ID; fileName: string; at: ISODate; by: ID; total: number; created: number; failed: number; orderIds?: ID[] };

/** A CSV row that failed validation — fixed and re-processed from the Exceptions page. */
export type ImportRow = {
  id: ID;
  batchId: ID;
  fileName: string;
  rowNo: number;
  data: Record<string, string>;
  errors: string[];
  status: "open" | "processed" | "discarded";
  at: ISODate;
  by: ID;
  orderId?: ID;
};
