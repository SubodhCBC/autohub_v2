/**
 * Order capture and role-aware actions — shared by the Orders list, detail and
 * capture screens. The NestJS service implements the same rules server-side.
 */
import type { Role } from "@/types/auth";
import type { Customer, Database, Evidence, FieldChange, Order, OrderException, OrderStage, Provenance } from "@/types/domain";
import { ACTIONS, applyChanges, audit, billingOf, canRun, describeChanges, inStock, notify, pendingApproval, WorkflowError, type ActionId, type Actor } from "./workflow";
import { assertCan } from "./permissions";

/* ------------------------------------------------------------- Phases */

export type Phase = "intake" | "pricing" | "finance" | "release" | "delivered";

export const PHASES: { id: Phase; label: string; stages: OrderStage[] }[] = [
  { id: "intake", label: "Intake", stages: ["captured", "validated"] },
  { id: "pricing", label: "Pricing", stages: ["charges_review", "priced"] },
  { id: "finance", label: "Finance", stages: ["invoice_requested", "invoiced", "paid"] },
  { id: "release", label: "Release", stages: ["release_review", "released"] },
  { id: "delivered", label: "Delivered", stages: ["delivered"] },
];

/** Steps shown in the order stepper (charge review folds into "Priced"). */
export const STEPS: { id: OrderStage; label: string }[] = [
  { id: "captured", label: "Captured" },
  { id: "validated", label: "Validated" },
  { id: "priced", label: "Priced" },
  { id: "invoice_requested", label: "Invoice sent" },
  { id: "invoiced", label: "Invoiced" },
  { id: "paid", label: "Paid" },
  { id: "release_review", label: "Release review" },
  { id: "released", label: "Released" },
  { id: "delivered", label: "Delivered" },
];

/** Position on the stepper; charge review sits between Validated and Priced. */
export function stepIndex(stage: OrderStage) {
  if (stage === "charges_review") return 1.5;
  return STEPS.findIndex((s) => s.id === stage);
}

/* --------------------------------------------------------- Validation */

/** Japanese chassis (e.g. NHP10-1234567) or a 17-character VIN. */
export function isValidChassis(v: string) {
  const s = v.trim().toUpperCase();
  return /^[A-Z0-9]{2,7}-\d{6,7}$/.test(s) || /^[A-HJ-NPR-Z0-9]{17}$/.test(s);
}

export function findDuplicate(db: Database, chassis: string, exceptId?: string) {
  const s = chassis.trim().toUpperCase();
  if (!s) return undefined;
  return db.orders.find((o) => o.id !== exceptId && o.vehicle.vin.toUpperCase() === s);
}

/* ------------------------------------------------------------ Capture */

export type NewOrderInput = {
  customer: Customer;
  vehicle: Order["vehicle"];
  voyage: Order["voyage"];
  delivery: { transporter: string; address: string };
  /** Documents attached at capture (file details). */
  documents: Evidence[];
  /** Reference in the source system, when known. */
  sourceRef?: string;
  /** Internal notes. */
  notes?: string;
  /** Manual form (default) or a governed CSV import. */
  source?: Order["source"];
  /** Ask a checker to confirm physical stock straight away. */
  requestStockCheck?: boolean;
};

/** Field paths that carry provenance on an order. */
export const PROVENANCE_FIELDS = [
  "customer.name",
  "customer.type",
  "customer.contact",
  "customer.email",
  "customer.phone",
  "customer.region",
  "vehicle.vin",
  "vehicle.make",
  "vehicle.model",
  "vehicle.year",
  "vehicle.colour",
  "vehicle.valueNzd",
  "vehicle.odometerKm",
  "voyage.vessel",
  "voyage.voyageNo",
  "voyage.originPort",
  "voyage.destinationPort",
  "voyage.eta",
  "voyage.arrivedAt",
  "delivery.transporter",
  "delivery.address",
  "sourceRef",
  "ownerId",
] as const;

/** Who entered a field and when. Older records fall back to the order's capture. */
export function provenanceOf(o: Order, field: string): Provenance {
  return o.provenance?.[field] ?? { by: o.ownerId, at: o.createdAt, source: o.source };
}

/** Create a captured order. Problems become exceptions — nothing is merged silently. */
export function createOrder(db: Database, actor: Actor, input: NewOrderInput): { db: Database; id: string } {
  assertCan(actor.role, "orders.capture");
  const draft = structuredClone(db);
  const next = Math.max(...draft.orders.map((o) => Number(o.id.slice(3)))) + 1;
  const id = `AH-${next}`;
  const now = new Date().toISOString();

  const order: Order = {
    id,
    createdAt: now,
    updatedAt: now,
    source: input.source ?? "manual",
    ownerId: actor.id,
    stage: "captured",
    customer: input.customer,
    vehicle: { ...input.vehicle, vin: input.vehicle.vin.trim().toUpperCase() },
    voyage: input.voyage,
    charges: [],
    paymentStatus: "not_invoiced",
    delivery: input.delivery,
    reconciled: false,
    sourceRef: input.sourceRef?.trim() || undefined,
    notes: input.notes?.trim() || undefined,
    // Every new order goes straight to Finance for billing verification.
    billing: { status: "pending_verification" },
    evidence: input.documents,
    provenance: Object.fromEntries(PROVENANCE_FIELDS.map((f) => [f, { by: actor.id, at: now, source: input.source ?? ("manual" as const) }])),
  };
  draft.orders.push(order);
  audit(
    draft,
    actor,
    input.source === "import" ? "Order imported" : "Order captured",
    `${order.vehicle.year} ${order.vehicle.make} ${order.vehicle.model} for ${order.customer.name}${order.sourceRef ? ` · ref ${order.sourceRef}` : ""}`,
    id,
  );
  notify(draft, id, "Finance team", "in_app", `${id} submitted — verify billing details`);
  if (input.requestStockCheck && !order.voyage.arrivedAt) {
    draft.approvals.unshift({ id: `apr_${crypto.randomUUID().slice(0, 8)}`, orderId: id, kind: "stock_check", requestedBy: actor.id, requestedAt: now, status: "pending" });
    order.stock = { status: "requested", requestedBy: actor.id, requestedAt: now };
    audit(draft, actor, "Request stock check", "Raised at capture — vehicle not showing as landed", id);
  }

  const raise = (ex: Pick<OrderException, "type" | "reason" | "severity" | "blocking">) => {
    draft.exceptions.unshift({
      id: `exc_${crypto.randomUUID().slice(0, 8)}`,
      orderId: id,
      createdAt: now,
      status: "open",
      ownerRole: "employee",
      ...ex,
    });
    audit(draft, "system", "Exception raised", ex.reason, id);
  };

  if (!isValidChassis(order.vehicle.vin)) {
    raise({ type: "validation", reason: "Chassis number fails format check", severity: "high", blocking: true });
  }
  const dupe = findDuplicate(db, order.vehicle.vin);
  if (dupe) {
    raise({ type: "duplicate", reason: `Possible duplicate of ${dupe.id} — same chassis number`, severity: "high", blocking: true });
  }
  const req = draft.settings.requiredFields;
  const has = (kind: Evidence["kind"]) => input.documents.some((d) => d.kind === kind);
  if (req.exportCertificate && !has("export_certificate")) {
    raise({ type: "missing_evidence", reason: "Export certificate not attached", severity: "medium", blocking: true });
  }
  if (req.biosecurity && !has("biosecurity")) {
    raise({ type: "missing_evidence", reason: "Biosecurity clearance document pending", severity: "high", blocking: true });
  }

  return { db: draft, id };
}

/* ------------------------------------------------------- Next actions */

export type AvailableAction = { id: ActionId; label: string; blocked: string | null };

/** Actions this user's role could take on the order now (with the reason when blocked). */
/** Actions offered elsewhere on the page (exceptions, charges, evidence, pending change) — not as header buttons. */
const INLINE_ACTIONS: ActionId[] = ["resolve_exception", "edit_charges", "attach_evidence", "approve_change", "reject_change"];

export function actionsFor(db: Database, actor: Actor, order: Order): AvailableAction[] {
  const funding = pendingApproval(db, order.id, "exception_override");
  return (Object.keys(ACTIONS) as ActionId[])
    .filter((id) => !INLINE_ACTIONS.includes(id))
    .filter((id) => !(id === "issue_delivery" && order.delivery?.instructedAt))
    .filter((id) => !(id === "confirm_delivery" && !order.delivery?.instructedAt))
    .filter((id) => !(id === "request_funding_exception" && (order.paymentStatus === "cleared" || funding)))
    .filter((id) => !((id === "approve_funding_exception" || id === "reject_funding_exception") && !funding))
    .filter((id) => !(id === "verify_billing" && (billingOf(order).status !== "pending_verification" || order.stage === "delivered")))
    .filter((id) => !(id === "generate_po" && !["verified", "po_declined"].includes(billingOf(order).status)))
    .filter((id) => !(id === "clear_for_dispatch" && (billingOf(order).status !== "po_approved" || (order.paymentStatus !== "cleared" && !order.fundingException))))
    // Waiting on Finance / the customer, not something this role can do yet:
    .filter((id) => !(id === "request_invoice" && !["po_approved", "cleared_for_dispatch"].includes(billingOf(order).status)))
    .filter((id) => !(id === "request_release" && billingOf(order).status !== "cleared_for_dispatch"))
    .filter((id) => !(id === "generate_po" && ["captured", "validated", "charges_review"].includes(order.stage)))
    .filter((id) => !(id === "request_stock_check" && (inStock(order) || order.stage === "delivered" || !!pendingApproval(db, order.id, "stock_check"))))
    .filter((id) => !((id === "confirm_stock_matched" || id === "confirm_stock_unmatched") && !pendingApproval(db, order.id, "stock_check")))
    .filter((id) => {
      const rule = ACTIONS[id];
      return rule.roles.includes(actor.role) && (!rule.from || rule.from.includes(order.stage));
    })
    .filter((id) => !(id === "hold_payment" && order.paymentStatus === "held"))
    .map((id) => ({ id, label: ACTIONS[id].label, blocked: canRun(db, actor, id, order) }));
}

const NEXT_STEP: Record<OrderStage, { role: Role; text: string }> = {
  captured: { role: "employee", text: "Check the captured details and validate the order." },
  validated: { role: "employee", text: "Assemble the charge package from the catalogue and submit it." },
  charges_review: { role: "checker", text: "A charge override needs a second sign-off." },
  priced: { role: "employee", text: "Send the invoice instruction to finance." },
  invoice_requested: { role: "finance", text: "Post the invoice in the interim ledger and record its number." },
  invoiced: { role: "finance", text: "Record the payment received, or place it on hold. If funding is confirmed another way, operations can request a funding exception." },
  paid: { role: "employee", text: "Request release once evidence is complete." },
  release_review: { role: "checker", text: "Approve or reject the vehicle release." },
  released: { role: "employee", text: "Issue the delivery instruction to the transporter, then confirm delivery." },
  delivered: { role: "finance", text: "Delivered. Reconciliation confirms the ledger match." },
};

/** Who acts next — the order stage, refined by the billing track (PO, dispatch clearance). */
export function nextStep(o: Order): { role: Role; text: string } {
  const b = billingOf(o).status;
  if (o.stage === "priced") {
    if (b === "pending_verification") return { role: "finance", text: "Verify the billing details, then raise the PO for the customer." };
    if (b === "verified" || b === "po_declined") return { role: "finance", text: b === "po_declined" ? "The customer declined the PO — update it and send a new one." : "Raise the PO and send it to the customer." };
    if (b === "po_sent") return { role: "finance", text: "Waiting for the customer to approve the PO (link sent by Finance)." };
  }
  if (o.stage === "paid" && b !== "cleared_for_dispatch") return { role: "finance", text: "Payment is in — clear the order for dispatch." };
  return NEXT_STEP[o.stage];
}

/* ------------------------------------------------------------ Editing */

export type EditableField = {
  key: (typeof PROVENANCE_FIELDS)[number];
  label: string;
  group: "Customer" | "Vehicle" | "Voyage" | "Delivery" | "Record";
  /** Changes to these need a second person's sign-off (maker-checker). */
  highRisk?: boolean;
  required?: boolean;
  type?: "text" | "number" | "date" | "email" | "select";
  options?: { value: string; label: string }[];
  get: (o: Order) => string;
};

const day = (iso?: string) => (iso ? iso.slice(0, 10) : "");

export const EDITABLE_FIELDS: EditableField[] = [
  { key: "customer.name", label: "Customer name", group: "Customer", highRisk: true, required: true, get: (o) => o.customer.name },
  { key: "customer.type", label: "Customer type", group: "Customer", highRisk: true, type: "select", options: [{ value: "dealer", label: "Dealer" }, { value: "private", label: "Private buyer" }], get: (o) => o.customer.type },
  { key: "customer.contact", label: "Contact person", group: "Customer", required: true, get: (o) => o.customer.contact },
  { key: "customer.email", label: "Email", group: "Customer", type: "email", required: true, get: (o) => o.customer.email },
  { key: "customer.phone", label: "Phone", group: "Customer", get: (o) => o.customer.phone },
  { key: "customer.region", label: "Region", group: "Customer", required: true, get: (o) => o.customer.region },
  { key: "vehicle.vin", label: "Chassis / VIN", group: "Vehicle", highRisk: true, required: true, get: (o) => o.vehicle.vin },
  { key: "vehicle.make", label: "Make", group: "Vehicle", required: true, get: (o) => o.vehicle.make },
  { key: "vehicle.model", label: "Model", group: "Vehicle", required: true, get: (o) => o.vehicle.model },
  { key: "vehicle.year", label: "Year", group: "Vehicle", type: "number", required: true, get: (o) => String(o.vehicle.year) },
  { key: "vehicle.colour", label: "Colour", group: "Vehicle", get: (o) => o.vehicle.colour },
  { key: "vehicle.valueNzd", label: "Customs value (NZD)", group: "Vehicle", type: "number", highRisk: true, required: true, get: (o) => String(o.vehicle.valueNzd) },
  { key: "vehicle.odometerKm", label: "Odometer (km)", group: "Vehicle", type: "number", get: (o) => (o.vehicle.odometerKm == null ? "" : String(o.vehicle.odometerKm)) },
  { key: "voyage.vessel", label: "Vessel", group: "Voyage", required: true, get: (o) => o.voyage.vessel },
  { key: "voyage.voyageNo", label: "Voyage", group: "Voyage", required: true, get: (o) => o.voyage.voyageNo },
  { key: "voyage.originPort", label: "Origin port", group: "Voyage", required: true, get: (o) => o.voyage.originPort },
  { key: "voyage.destinationPort", label: "Destination port", group: "Voyage", required: true, get: (o) => o.voyage.destinationPort },
  { key: "voyage.eta", label: "ETA", group: "Voyage", type: "date", required: true, get: (o) => day(o.voyage.eta) },
  { key: "voyage.arrivedAt", label: "Arrived", group: "Voyage", type: "date", get: (o) => day(o.voyage.arrivedAt) },
  { key: "delivery.transporter", label: "Transporter", group: "Delivery", get: (o) => o.delivery?.transporter ?? "" },
  { key: "delivery.address", label: "Delivery address", group: "Delivery", get: (o) => o.delivery?.address ?? "" },
  { key: "sourceRef", label: "Source reference", group: "Record", get: (o) => o.sourceRef ?? "" },
];

/** Check edited values; returns field → message for anything invalid. */
export function validateEdits(db: Database, order: Order, values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const f of EDITABLE_FIELDS) {
    const v = (values[f.key] ?? f.get(order)).trim();
    if (f.required && !v) errors[f.key] = "Required";
    else if (f.type === "number" && v && (Number.isNaN(Number(v)) || Number(v) < 0)) errors[f.key] = "Enter a valid number";
    else if (f.type === "email" && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errors[f.key] = "Enter a valid email";
  }
  const year = Number(values["vehicle.year"] ?? order.vehicle.year);
  if (!errors["vehicle.year"] && (year < 1980 || year > new Date().getFullYear() + 1)) errors["vehicle.year"] = "Check the year";
  const vin = (values["vehicle.vin"] ?? order.vehicle.vin).trim().toUpperCase();
  if (!errors["vehicle.vin"] && vin !== order.vehicle.vin.toUpperCase()) {
    if (!isValidChassis(vin)) errors["vehicle.vin"] = "Japanese chassis (e.g. NHP10-1234567) or a 17-character VIN";
    else {
      const dupe = findDuplicate(db, vin, order.id);
      if (dupe) errors["vehicle.vin"] = `Already on ${dupe.id} — duplicates are never merged`;
    }
  }
  return errors;
}

/**
 * Edit an order. Low-risk fields apply at once with before/after in the audit
 * trail; high-risk fields (chassis, customer identity, customs value) wait for
 * a checker's approval and change nothing until then.
 */
export function editOrder(db: Database, actor: Actor, orderId: string, values: Record<string, string>) {
  assertCan(actor.role, "orders.edit");
  const draft = structuredClone(db);
  const order = draft.orders.find((o) => o.id === orderId);
  if (!order) throw new WorkflowError("Order not found.");
  if (order.stage === "delivered") throw new WorkflowError("Delivered orders can't be edited.");
  const errors = validateEdits(draft, order, values);
  if (Object.keys(errors).length) throw new WorkflowError("Check the highlighted fields.");

  const fmt = (f: EditableField, v: string) => (f.options ? (f.options.find((x) => x.value === v)?.label ?? v) : v);
  const changes: (FieldChange & { highRisk?: boolean })[] = EDITABLE_FIELDS.filter((f) => values[f.key] !== undefined && values[f.key].trim() !== f.get(order))
    .map((f) => ({ field: f.key, label: f.label, before: fmt(f, f.get(order)), after: values[f.key].trim(), highRisk: f.highRisk }));
  const now = new Date().toISOString();
  const direct = changes.filter((c) => !c.highRisk).map(({ field, label, before, after }) => ({ field, label, before, after }));
  const review = changes.filter((c) => c.highRisk).map(({ field, label, before, after }) => ({ field, label, before, after }));

  if (review.length && pendingApproval(draft, orderId, "order_change")) {
    throw new WorkflowError("A change to this order is already waiting for approval.");
  }
  if (direct.length) {
    applyChanges(draft, order, direct, actor, now);
    // Show readable values (e.g. "Dealer") in the trail, store raw values on the record.
    const shown = direct.map((c) => {
      const f = EDITABLE_FIELDS.find((x) => x.key === c.field)!;
      return { ...c, after: fmt(f, c.after) };
    });
    audit(draft, actor, "Order updated", describeChanges(shown), orderId);
  }
  if (review.length) {
    draft.approvals.unshift({
      id: `apr_${crypto.randomUUID().slice(0, 8)}`,
      orderId,
      kind: "order_change",
      requestedBy: actor.id,
      requestedAt: now,
      status: "pending",
      changes: review,
    });
    order.updatedAt = now;
    audit(draft, actor, "Order change requested", describeChanges(review), orderId);
  }
  return { db: draft, applied: direct.length, pending: review.length };
}
