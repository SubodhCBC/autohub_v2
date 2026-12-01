/**
 * Core domain model shared by every role. Mirror these in the NestJS DTOs /
 * Prisma schema so the frontend carries into the MVP unchanged.
 */
import type { Role } from "./auth";

export type ID = string;
export type ISODate = string;

/** Book-to-deliver lifecycle — one order moves left to right. */
export type OrderStage =
  | "captured" // entered by operations, validation pending
  | "validated" // passed validation & duplicate check
  | "charges_review" // charge override awaiting checker
  | "priced" // charge package approved
  | "invoice_requested" // invoice instruction sent to finance
  | "invoiced" // invoice posted in the interim ledger
  | "paid" // payment cleared / funded
  | "release_review" // release requested, awaiting checker
  | "released" // release approved
  | "delivered"; // delivery instruction issued & completed

export type PaymentStatus = "not_invoiced" | "awaiting" | "cleared" | "held";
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

export type Vehicle = {
  vin: string;
  make: string;
  model: string;
  year: number;
  colour: string;
  /** Customs value in NZD. */
  valueNzd: number;
  odometerKm?: number;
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
  at: ISODate;
  by: ID;
};

/** One line of a customer price: the vehicle, an approved charge, or a Finance adjustment (negative = discount). */
export type PriceLine = { kind: "vehicle" | "charge" | "adjustment"; code: string; label: string; amount: number };

/** Customer price as quoted, ordered and invoiced. NZD; GST is added on the subtotal. */
export type PriceBreakdown = { lines: PriceLine[]; subtotal: number; gstRate: number; gst: number; total: number };

/** Finance's customer quote — the price the PO and the invoice are raised from. */
export type Quote = {
  number: string;
  revision: number;
  breakdown: PriceBreakdown;
  createdAt: ISODate;
  createdBy: ID;
  validUntil: ISODate;
  note?: string;
};

export type Invoice = {
  instructionId: string;
  invoiceNo?: string;
  postedAt?: ISODate;
  /** Finance user who created the invoice. */
  postedBy?: ID;
  /** Price breakdown invoiced (from the approved PO); absent on older records. */
  breakdown?: PriceBreakdown;
  total: number;
  balance: number;
  payments?: Payment[];
};

export type Delivery = {
  transporter: string;
  address: string;
  instructedAt?: ISODate;
  deliveredAt?: ISODate;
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

/** Billing track (Finance): verification → PO → customer approval → cleared for dispatch. */
export type BillingStatus = "pending_verification" | "verified" | "po_sent" | "po_approved" | "po_declined" | "cleared_for_dispatch";

export type PurchaseOrder = {
  number: string;
  /** Total incl. GST, NZD. */
  amount: number;
  /** Price breakdown sent to the customer (from the quote); absent on older records. */
  breakdown?: PriceBreakdown;
  /** Quote the PO was raised from. */
  quoteNumber?: string;
  /** Secure link token for the customer's approval page. */
  token: string;
  sentAt: ISODate;
  sentBy: ID;
  decision?: "approved" | "declined";
  decidedAt?: ISODate;
  /** Name typed by the customer when deciding. */
  decidedByName?: string;
  declineReason?: string;
};

export type Billing = {
  status: BillingStatus;
  verifiedBy?: ID;
  verifiedAt?: ISODate;
  quote?: Quote;
  po?: PurchaseOrder;
  clearedBy?: ID;
  clearedAt?: ISODate;
};

/** Physical stock confirmation by a checker when the vehicle isn't showing as landed. */
export type StockCheck = {
  status: "requested" | "matched" | "unmatched";
  requestedBy: ID;
  requestedAt: ISODate;
  checkedBy?: ID;
  checkedAt?: ISODate;
  note?: string;
};

export type Order = {
  id: ID;
  /** Set once the order is cancelled — it stays on record but leaves every queue. */
  cancelled?: { at: ISODate; by: ID; reason: string };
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
  /** Billing track; absent on records created before it existed (derived from stage). */
  billing?: Billing;
  stock?: StockCheck;
  /** Release allowed without cleared payment, approved by a checker (US-11). */
  fundingException?: { reason: string; requestedBy: ID; approvedBy: ID; approvedAt: ISODate };
};

export type ExceptionType = "validation" | "duplicate" | "missing_evidence" | "pricing" | "payment" | "reconciliation" | "other";
export type ExceptionSeverity = "low" | "medium" | "high";

export type OrderException = {
  id: ID;
  orderId: ID;
  type: ExceptionType;
  reason: string;
  severity: ExceptionSeverity;
  /** Blocking exceptions stop the release gate. */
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
};

export type ApprovalKind = "release" | "charge_override" | "exception_override" | "order_change" | "stock_check" | "cancellation";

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
  /** Why the request was raised (exception override). */
  requestNote?: string;
  /** Proposed high-risk field changes awaiting sign-off (order_change). */
  changes?: FieldChange[];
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

export type StaffUser = {
  id: ID;
  name: string;
  email: string;
  role: Role;
  title: string;
  status: "active" | "invited" | "suspended";
  mfa: boolean;
  lastActiveAt?: ISODate;
  /** SHA-256 of the password (prototype). Seeded demo accounts use the shared demo password. */
  passwordHash?: string;
  /** One-time activation token while status is "invited". */
  inviteToken?: string;
  invitedAt?: ISODate;
  invitedBy?: ID;
};

export type AdapterMode = "disabled" | "mock" | "live";

export type IntegrationId = "manual" | "file_import" | "hubnet" | "interim_ledger" | "exo" | "notifications";

/** Admin-configurable business rules and integration modes. */
export type Settings = {
  /** Charge overrides above this % of catalogue need maker-checker approval. */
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
  backfilled?: true;
  /** "empty" = the workspace was started with no orders (day-one view); absent = sample data. */
  dataset?: "empty";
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
  /**
   * The other dataset, parked while this one is in use (see store/db loadDataset),
   * so switching between "with data" and "without data" never loses work.
   */
  parked?: Database;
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
