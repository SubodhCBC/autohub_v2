/**
 * The single workflow every role shares. Screens never mutate orders directly —
 * they call `runAction()`, which checks role + stage + segregation of duties,
 * applies the change, writes the audit trail and hands work to the next role.
 * The NestJS service will implement the same table server-side.
 */
import type { Role } from "@/types/auth";
import type { Approval, AuditEvent, Billing, Database, Evidence, FieldChange, Notice, Order, OrderException, OrderStage } from "@/types/domain";
import { breakdownOf, QUOTE_VALID_DAYS, quoteLines, quoteProblem, type QuoteInput } from "./pricing";
import { valueNzdOf } from "./orderFields";

/**
 * Autohub status glossary. Every screen shows ONE plain order status
 * (`statusOf`), which says whose turn it is. It's built from the stage, billing
 * and payment fields, so every role sees the same thing at the same moment.
 *
 * Status:  New order → Set price → (Price approval) → Quote → With customer → Send for invoice
 *          → Invoicing → Awaiting payment → Payment received → Ready for release
 *          → Release approval → Delivery → Out for delivery → Delivered → Completed
 * Steps:   Order · Price · Quote · Payment · Release · Delivery   (STATUS_STEPS, the progress bar)
 * Payment: Not invoiced · Unpaid · Paid · On hold          (components/domain/badges)
 * Stock:   In stock · Not in stock · Stock check pending · Stock found · Stock not found  (OrderPanels › StockBadge)
 *
 * A role's main buttons only unlock when the status is theirs (`STATUS_GATE`
 * in canRun), so nobody can act before the role in front of them has finished.
 */
export const STAGES: { id: OrderStage; label: string; short: string; owner: Role }[] = [
  { id: "captured", label: "New order", short: "New order", owner: "employee" },
  { id: "validated", label: "Set price", short: "Set price", owner: "employee" },
  { id: "charges_review", label: "Price approval", short: "Price approval", owner: "checker" },
  { id: "priced", label: "Quote", short: "Quote", owner: "finance" },
  { id: "invoice_requested", label: "Invoicing", short: "Invoicing", owner: "finance" },
  { id: "invoiced", label: "Awaiting payment", short: "Awaiting payment", owner: "finance" },
  { id: "paid", label: "Payment received", short: "Payment received", owner: "finance" },
  { id: "release_review", label: "Release approval", short: "Release approval", owner: "checker" },
  { id: "released", label: "Delivery", short: "Delivery", owner: "employee" },
  { id: "delivered", label: "Delivered", short: "Delivered", owner: "employee" },
];

export const STAGE_INDEX = Object.fromEntries(STAGES.map((s, i) => [s.id, i])) as Record<OrderStage, number>;
export const stageMeta = (id: OrderStage) => STAGES[STAGE_INDEX[id]];

export type ActionId =
  | "validate"
  | "submit_charges"
  | "approve_charges"
  | "reject_charges"
  | "request_invoice"
  | "post_invoice"
  | "record_payment"
  | "hold_payment"
  | "request_release"
  | "approve_release"
  | "reject_release"
  | "issue_delivery"
  | "confirm_delivery"
  | "request_funding_exception"
  | "approve_funding_exception"
  | "reject_funding_exception"
  | "approve_change"
  | "reject_change"
  | "attach_evidence"
  | "verify_billing"
  | "create_quote"
  | "generate_po"
  | "clear_for_dispatch"
  | "request_stock_check"
  | "confirm_stock_matched"
  | "confirm_stock_unmatched"
  | "resolve_exception"
  | "raise_exception"
  | "edit_charges"
  | "cancel_order"
  | "request_cancellation"
  | "approve_cancellation"
  | "reject_cancellation";

type ActionRule = { roles: Role[]; from?: OrderStage[]; label: string };

/** Who may do what, and from which stage. */
export const ACTIONS: Record<ActionId, ActionRule> = {
  validate: { roles: ["employee"], from: ["captured"], label: "Confirm details" },
  submit_charges: { roles: ["employee"], from: ["validated"], label: "Submit price" },
  approve_charges: { roles: ["checker"], from: ["charges_review"], label: "Approve price" },
  reject_charges: { roles: ["checker"], from: ["charges_review"], label: "Return price" },
  request_invoice: { roles: ["employee"], from: ["priced"], label: "Send for invoice" },
  post_invoice: { roles: ["finance"], from: ["invoice_requested"], label: "Create invoice" },
  record_payment: { roles: ["finance"], from: ["invoiced"], label: "Record payment" },
  hold_payment: { roles: ["finance"], from: ["invoiced"], label: "Put payment on hold" },
  request_release: { roles: ["employee"], from: ["paid"], label: "Ask for release" },
  approve_release: { roles: ["checker"], from: ["release_review"], label: "Approve release" },
  reject_release: { roles: ["checker"], from: ["release_review"], label: "Return release" },
  issue_delivery: { roles: ["employee"], from: ["released"], label: "Book delivery" },
  confirm_delivery: { roles: ["employee"], from: ["released"], label: "Mark delivered" },
  request_funding_exception: { roles: ["employee"], from: ["invoiced"], label: "Ask to release before payment" },
  approve_funding_exception: { roles: ["checker"], from: ["invoiced"], label: "Approve release before payment" },
  reject_funding_exception: { roles: ["checker"], from: ["invoiced"], label: "Return release before payment" },
  approve_change: { roles: ["checker"], label: "Approve change" },
  reject_change: { roles: ["checker"], label: "Return change" },
  attach_evidence: { roles: ["employee", "finance"], label: "Document added" },
  verify_billing: { roles: ["finance"], label: "Check billing" },
  create_quote: { roles: ["finance"], label: "Create quote" },
  generate_po: { roles: ["finance"], label: "Send PO to customer" },
  clear_for_dispatch: { roles: ["finance"], label: "Mark ready for release" },
  request_stock_check: { roles: ["employee"], label: "Ask for stock check" },
  confirm_stock_matched: { roles: ["checker"], label: "Stock found" },
  confirm_stock_unmatched: { roles: ["checker"], label: "Stock not found" },
  resolve_exception: { roles: ["employee", "finance", "checker"], label: "Resolve" },
  raise_exception: { roles: ["employee", "finance", "checker"], label: "Raise exception" },
  edit_charges: { roles: ["employee"], from: ["validated"], label: "Edit charges" },
  // Before an invoice exists the employee cancels directly; after it, the Maker-Checker decides.
  cancel_order: { roles: ["employee"], from: ["captured", "validated", "charges_review", "priced", "invoice_requested"], label: "Cancel order" },
  request_cancellation: { roles: ["employee"], from: ["invoiced", "paid", "release_review", "released"], label: "Ask to cancel" },
  approve_cancellation: { roles: ["checker"], label: "Approve cancellation" },
  reject_cancellation: { roles: ["checker"], label: "Return cancellation" },
};

export type Actor = { id: string; role: Role };

const CATALOGUE = [
  { code: "FRT", label: "Ocean freight", min: 1650, max: 2600 },
  { code: "BMSB", label: "BMSB treatment", min: 185, max: 245 },
  { code: "BIO", label: "Biosecurity inspection", min: 72, max: 72 },
  { code: "CUS", label: "Customs entry & clearance", min: 165, max: 165 },
  { code: "CMP", label: "Entry certification & compliance", min: 695, max: 895 },
  { code: "PRT", label: "Port handling & storage", min: 140, max: 390 },
  { code: "DEL", label: "Inland delivery", min: 240, max: 620 },
] as const;

/** Catalogue range for a charge code. */
export const catalogueRule = (code: string) => CATALOGUE.find((c) => c.code === code);

/** True when an amount sits outside the catalogue range by more than the threshold. */
export function isOverride(code: string, amount: number, thresholdPct: number) {
  const rule = catalogueRule(code);
  if (!rule) return false;
  const t = thresholdPct / 100;
  return amount > rule.max * (1 + t) || amount < rule.min * (1 - t);
}

/** Re-flag overrides against the current threshold (Admin › Business rules). */
export function flagOverrides(charges: Order["charges"], thresholdPct: number): Order["charges"] {
  return charges.map((c) => ({ code: c.code, label: c.label, amount: c.amount, ...(isOverride(c.code, c.amount, thresholdPct) ? { overridden: true } : {}) }));
}

/** Charge package from the confirmed catalogue (fixed rate, or the midpoint of a range). */
export function catalogueCharges(): Order["charges"] {
  return CATALOGUE.map((c) => ({ code: c.code, label: c.label, amount: Math.round((c.min + c.max) / 2 / 5) * 5 }));
}

export class WorkflowError extends Error {}

/** Blocking, unresolved exceptions on an order. */
export function blockingExceptions(db: Database, orderId: string) {
  return db.exceptions.filter((e) => e.orderId === orderId && e.blocking && e.status === "open");
}

/** Actions that must carry a written reason (kept in the audit trail). */
const NEEDS_REASON: ActionId[] = [
  "reject_charges",
  "reject_release",
  "hold_payment",
  "resolve_exception",
  "raise_exception",
  "request_funding_exception",
  "reject_funding_exception",
  "reject_change",
  "confirm_stock_unmatched",
];

/* ------------------------------------------------------------ Billing & stock */

/** Stages before charges are approved — a PO can't be raised yet. */
const PRE_PRICING: OrderStage[] = ["captured", "validated", "charges_review"];

/**
 * Billing status. Records created before the billing track existed get one from
 * their stage, so seeded and older orders keep moving.
 */
export function billingOf(o: Order): Billing {
  if (o.billing) return o.billing;
  const i = STAGE_INDEX[o.stage];
  if (i < STAGE_INDEX.invoice_requested) return { status: "pending_verification" };
  if (o.paymentStatus === "cleared" && i >= STAGE_INDEX.paid) return { status: "cleared_for_dispatch" };
  return { status: "po_approved" };
}

export const BILLING_LABEL: Record<Billing["status"], string> = {
  pending_verification: "Billing not checked",
  verified: "Billing checked",
  po_sent: "PO with customer",
  po_approved: "PO approved",
  po_declined: "PO declined",
  cleared_for_dispatch: "Cleared by Finance",
};

/** In stock: landed at the NZ port, or confirmed by a checker. */
export function inStock(o: Order) {
  return !!o.voyage.arrivedAt || o.stock?.status === "matched";
}

/* ------------------------------------------------------------ Order status */

export type StatusKey =
  | "new"
  | "pricing"
  | "price_approval"
  | "quote"
  | "customer_approval"
  | "send_invoice"
  | "invoicing"
  | "payment"
  | "payment_hold"
  | "payment_received"
  | "release_request"
  | "release_approval"
  | "delivery"
  | "out_for_delivery"
  | "delivered"
  | "completed"
  | "cancelled";

/** Who has the order now. "customer" = waiting on the customer's PO answer. */
export type StatusOwner = Role | "customer" | "none";

export type OrderStatus = {
  key: StatusKey;
  /** Short plain name shown on badges. */
  label: string;
  owner: StatusOwner;
  /** What the owner has to do, in one sentence. */
  todo: string;
  /** Index into STATUS_STEPS (the 6-step progress bar). */
  step: number;
  tone: "neutral" | "info" | "warning" | "violet" | "brand" | "success" | "danger";
};

/** The 6 big steps every order goes through. */
export const STATUS_STEPS = ["Order", "Price", "Quote", "Payment", "Release", "Delivery"] as const;

const S = (key: StatusKey, label: string, owner: StatusOwner, todo: string, step: number, tone: OrderStatus["tone"]): OrderStatus => ({ key, label, owner, todo, step, tone });

/** The one status of an order, as every role sees it. */
export function statusOf(o: Order): OrderStatus {
  // A cancelled order keeps the step it reached, so its history still reads correctly.
  if (o.cancelled) return S("cancelled", "Cancelled", "none", `Cancelled — ${o.cancelled.reason}`, statusOf({ ...o, cancelled: undefined }).step, "neutral");
  const b = billingOf(o);
  switch (o.stage) {
    case "captured":
      return S("new", "New order", "employee", "Check the order details and confirm them.", 0, "neutral");
    case "validated":
      return S("pricing", "Set price", "employee", "Set the price and submit it.", 1, "info");
    case "charges_review":
      return S("price_approval", "Price approval", "checker", "The price is outside the price list — approve it or send it back.", 1, "violet");
    case "priced":
      if (b.status === "po_sent") return S("customer_approval", "With customer", "customer", "Waiting for the customer to approve the PO.", 2, "info");
      if (b.status === "po_approved" || b.status === "cleared_for_dispatch") return S("send_invoice", "Send for invoice", "employee", "Customer approved the PO — send the order for invoicing.", 3, "warning");
      if (b.status === "po_declined") return S("quote", "Quote", "finance", "The customer declined the PO — revise the quote if needed and send it again.", 2, "danger");
      return S("quote", "Quote", "finance", b.status === "pending_verification" ? "Check billing, then create the quote and send the PO." : b.quote ? "Send the PO to the customer." : "Create the quote with the vehicle price.", 2, "info");
    case "invoice_requested":
      return S("invoicing", "Invoicing", "finance", "Create the invoice from the approved PO.", 3, "warning");
    case "invoiced":
      return o.paymentStatus === "held"
        ? S("payment_hold", "Payment on hold", "finance", "Sort out the payment, then record it.", 3, "danger")
        : S("payment", "Awaiting payment", "finance", "Record the customer's payment when it arrives.", 3, "warning");
    case "paid":
      return b.status === "cleared_for_dispatch"
        ? S("release_request", "Ready for release", "employee", "Ask the Maker-Checker to release the vehicle.", 4, "brand")
        : S("payment_received", "Payment received", "finance", "Mark the order ready for release.", 3, "success");
    case "release_review":
      return S("release_approval", "Release approval", "checker", "Approve the release or send it back.", 4, "violet");
    case "released":
      return o.delivery?.instructedAt
        ? S("out_for_delivery", "Out for delivery", "employee", "Mark it delivered when it arrives.", 5, "brand")
        : S("delivery", "Delivery", "employee", "Book the delivery.", 5, "brand");
    case "delivered":
      return S("completed", "Completed", "none", "All done.", 5, "success");
  }
}

/**
 * Main-path actions and the status they belong to. An action is locked until
 * the order reaches that status — i.e. until the role before has finished.
 * (Side tasks — exceptions, documents, stock checks, order changes — aren't gated.)
 */
const STATUS_GATE: Partial<Record<ActionId, StatusKey[]>> = {
  validate: ["new"],
  submit_charges: ["pricing"],
  edit_charges: ["pricing"],
  approve_charges: ["price_approval"],
  reject_charges: ["price_approval"],
  verify_billing: ["quote"],
  create_quote: ["quote"],
  generate_po: ["quote"],
  request_invoice: ["send_invoice"],
  post_invoice: ["invoicing"],
  record_payment: ["payment", "payment_hold"],
  hold_payment: ["payment"],
  request_funding_exception: ["payment", "payment_hold"],
  approve_funding_exception: ["payment", "payment_hold"],
  reject_funding_exception: ["payment", "payment_hold"],
  clear_for_dispatch: ["payment_received"],
  request_release: ["release_request"],
  approve_release: ["release_approval"],
  reject_release: ["release_approval"],
  issue_delivery: ["delivery"],
  confirm_delivery: ["out_for_delivery"],
};

const OWNER_NAME: Record<StatusOwner, string> = { admin: "Admin", employee: "the Employee team", finance: "Finance", checker: "the Maker-Checker", customer: "the customer", none: "nobody" };

/** Why a main-path action is still locked, or null when its turn has come. */
export function statusGate(o: Order, action: ActionId): string | null {
  const keys = STATUS_GATE[action];
  if (!keys) return null;
  const st = statusOf(o);
  if (keys.includes(st.key)) return null;
  if (st.owner === "none") return "This order is complete.";
  return `Not yet — waiting for ${OWNER_NAME[st.owner]} (${st.label}).`;
}

/** Is this action on the main path (gated by status)? */
export const isStatusAction = (action: ActionId) => action in STATUS_GATE;

/** Open request of a kind on an order. */
export function pendingApproval(db: Database, orderId: string, kind: Approval["kind"]) {
  return db.approvals.find((a) => a.orderId === orderId && a.kind === kind && a.status === "pending");
}

/** Can this actor perform the action on this order right now? Returns a reason when not. */
export function canRun(db: Database, actor: Actor, action: ActionId, order?: Order): string | null {
  const rule = ACTIONS[action];
  if (order?.cancelled && action !== "resolve_exception") return "This order is cancelled.";
  if (!rule.roles.includes(actor.role)) return "Your role can't perform this action.";
  if (order && rule.from && !rule.from.includes(order.stage)) return "Not available at this stage.";
  // Strict hand-off: a step unlocks only once the role before has finished theirs.
  const gate = order ? statusGate(order, action) : null;
  if (gate) return gate;
  // Segregation of duties: whoever raised a request can never decide it, even after a role change.
  const decides: Partial<Record<ActionId, Approval["kind"]>> = {
    approve_charges: "charge_override",
    reject_charges: "charge_override",
    approve_release: "release",
    reject_release: "release",
    approve_funding_exception: "exception_override",
    reject_funding_exception: "exception_override",
    approve_change: "order_change",
    reject_change: "order_change",
    confirm_stock_matched: "stock_check",
    confirm_stock_unmatched: "stock_check",
    approve_cancellation: "cancellation",
    reject_cancellation: "cancellation",
  };
  const kind = decides[action];
  if (order && kind) {
    const req = db.approvals.find((a) => a.orderId === order.id && a.kind === kind && a.status === "pending");
    if (req?.requestedBy === actor.id) return "You raised this request — another approver must decide.";
  }
  if (order && action === "approve_release") {
    if (blockingExceptions(db, order.id).length) return "Fix the blocking exceptions first.";
    if (order.paymentStatus !== "cleared" && !order.fundingException) return "Unpaid vehicles can't be released unless release before payment is approved.";
    if (pendingApproval(db, order.id, "order_change")) return "A pending order change must be decided first.";
  }
  if (order && kind && !pendingApproval(db, order.id, kind)) return "There is no open request to decide.";
  if (order && action === "request_release" && pendingApproval(db, order.id, "order_change")) return "A pending order change must be decided first.";
  if (order && (action === "request_release" || action === "approve_release") && billingOf(order).status !== "cleared_for_dispatch") {
    return "Finance hasn't marked this order ready for release yet.";
  }
  if (order && action === "request_invoice" && !["po_approved", "cleared_for_dispatch"].includes(billingOf(order).status)) {
    return "The customer must approve the PO first.";
  }
  if (order && action === "issue_delivery" && !inStock(order)) {
    return order.stock?.status === "unmatched" ? "Stock not found — sort this out before delivery." : "Vehicle isn't in stock yet — add the arrival date or ask for a stock check.";
  }
  if (order && action === "verify_billing") {
    if (order.stage === "delivered") return "Delivered orders are already billed.";
    if (billingOf(order).status !== "pending_verification") return "Billing is already verified.";
  }
  if (order && (action === "create_quote" || action === "generate_po")) {
    const st = billingOf(order).status;
    if (st !== "verified" && st !== "po_declined") return st === "pending_verification" ? "Check billing first." : "A PO is already with the customer.";
    if (PRE_PRICING.includes(order.stage)) return `Charges must be approved before a ${action === "create_quote" ? "quote" : "PO"} can be raised.`;
  }
  if (order && action === "generate_po" && !billingOf(order).quote) return "Create the quote first — the PO is raised from it.";
  if (order && action === "clear_for_dispatch") {
    if (billingOf(order).status !== "po_approved") return "Needs a customer-approved PO.";
    if (order.paymentStatus !== "cleared" && !order.fundingException) return "Not paid yet, and release before payment isn't approved.";
  }
  if (order && action === "request_stock_check") {
    if (order.stage === "delivered") return "Already delivered.";
    if (inStock(order)) return "The vehicle is already in stock.";
    if (pendingApproval(db, order.id, "stock_check")) return "A stock check is already with the Maker-Checker.";
  }
  if (order && action === "request_cancellation" && pendingApproval(db, order.id, "cancellation")) return "A cancellation request is already waiting for a decision.";
  if (order && action === "issue_delivery" && order.delivery?.instructedAt) return "The delivery instruction has already been issued.";
  if (order && action === "confirm_delivery" && !order.delivery?.instructedAt) return "Issue the delivery instruction first.";
  if (order && action === "request_funding_exception") {
    if (order.paymentStatus === "cleared") return "Already paid.";
    if (pendingApproval(db, order.id, "exception_override")) return "Already waiting for a decision.";
  }
  if (order && (action === "request_release" || action === "validate") && blockingExceptions(db, order.id).length) {
    return "Fix the blocking exceptions first.";
  }
  return null;
}

let seq = 0;
const uid = (p: string) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`;

/**
 * Display name for a recorded audit action. Older entries were written with
 * earlier button names; show them with today's names (the record itself is unchanged).
 */
const LEGACY_ACTION: Record<string, string> = {
  "Mark as checked": ACTIONS.validate.label,
  "Send to Finance": ACTIONS.request_invoice.label,
  "Add invoice number": ACTIONS.post_invoice.label,
};
export const actionLabel = (action: string) => LEGACY_ACTION[action] ?? action;

export function audit(db: Database, actor: Actor | "system", action: string, detail: string, orderId?: string): AuditEvent {
  const ev: AuditEvent = {
    id: uid("evt"),
    at: new Date().toISOString(),
    actorId: actor === "system" ? "system" : actor.id,
    actorRole: actor === "system" ? "system" : actor.role,
    orderId,
    action,
    detail,
  };
  db.audit.unshift(ev);
  return ev;
}

/**
 * Apply an action to a draft copy of the database. Throws WorkflowError when the
 * actor isn't allowed. Callers commit the returned draft via the store.
 */
export function runAction(
  db: Database,
  actor: Actor,
  action: ActionId,
  orderId: string,
  payload: {
    reason?: string;
    invoiceNo?: string;
    exceptionId?: string;
    charges?: Order["charges"];
    /** record_payment */
    amount?: number;
    reference?: string;
    /** attach_evidence */
    evidence?: Evidence;
    /** raise_exception */
    exception?: { type: OrderException["type"]; severity: OrderException["severity"]; blocking: boolean; ownerRole: OrderException["ownerRole"] };
    /** create_quote */
    quote?: QuoteInput;
  } = {},
): Database {
  const draft = structuredClone(db);
  const order = draft.orders.find((o) => o.id === orderId);
  if (!order) throw new WorkflowError("Order not found.");
  const blocked = canRun(draft, actor, action, order);
  if (blocked) throw new WorkflowError(blocked);
  if (NEEDS_REASON.includes(action) && !payload.reason?.trim()) throw new WorkflowError("A reason is required.");
  if (action === "post_invoice" && !payload.invoiceNo?.trim()) throw new WorkflowError("Enter the ledger invoice number.");
  if (action === "record_payment") {
    if (!payload.reference?.trim()) throw new WorkflowError("Enter the payment reference.");
    if (!(payload.amount && payload.amount > 0)) throw new WorkflowError("Enter the amount received.");
    if (order.invoice && payload.amount > order.invoice.balance + 0.005) throw new WorkflowError("The amount is more than the outstanding balance.");
  }
  if (action === "attach_evidence" && !payload.evidence) throw new WorkflowError("Choose a document to attach.");
  if (action === "raise_exception" && !payload.exception) throw new WorkflowError("Choose the exception type.");
  if (action === "create_quote") {
    if (!payload.quote) throw new WorkflowError("Enter the quote details.");
    const problem = quoteProblem(payload.quote);
    if (problem) throw new WorkflowError(problem);
    if (breakdownOf(quoteLines(order, payload.quote)).total <= 0) throw new WorkflowError("The quote total must be more than zero.");
  }
  if (action === "resolve_exception") {
    const ex = draft.exceptions.find((e) => e.id === payload.exceptionId && e.orderId === orderId);
    if (!ex || ex.status !== "open") throw new WorkflowError("This exception is no longer open.");
    if (ex.ownerRole !== actor.role) throw new WorkflowError("Only the owning team can resolve this exception.");
  }

  const now = new Date().toISOString();
  const move = (to: OrderStage) => {
    order.stage = to;
    order.updatedAt = now;
  };
  const decide = (kind: Approval["kind"], status: "approved" | "rejected") => {
    const a = draft.approvals.find((x) => x.orderId === orderId && x.kind === kind && x.status === "pending");
    if (a) Object.assign(a, { status, decidedBy: actor.id, decidedAt: now, reason: payload.reason });
  };
  const request = (kind: Approval["kind"], extra: Partial<Approval> = {}) =>
    draft.approvals.unshift({ id: uid("apr"), orderId, kind, requestedBy: actor.id, requestedAt: now, status: "pending", ...extra });
  let detail: string | undefined;

  switch (action) {
    case "validate":
      move("validated");
      break;
    case "edit_charges": {
      const before = new Map(order.charges.map((c) => [c.code, c.amount]));
      if (payload.charges) order.charges = flagOverrides(payload.charges, draft.settings.overrideThresholdPct);
      const diffs = order.charges
        .filter((c) => before.get(c.code) !== c.amount)
        .map((c) => `${c.label}: ${before.has(c.code) ? `$${before.get(c.code)}` : "—"} → $${c.amount}${c.overridden ? " (override)" : ""}`);
      detail = diffs.length ? diffs.join(" · ") : payload.reason;
      order.updatedAt = now;
      break;
    }
    case "submit_charges":
      if (order.charges.length === 0) order.charges = catalogueCharges();
      order.charges = flagOverrides(order.charges, draft.settings.overrideThresholdPct);
      if (order.charges.some((c) => c.overridden)) {
        move("charges_review");
        request("charge_override");
      } else move("priced");
      break;
    case "approve_charges": {
      decide("charge_override", "approved");
      move("priced");
      // Approving the price settles the open pricing exception too — one decision, not two.
      const settled = draft.exceptions.filter((e) => e.orderId === orderId && e.type === "pricing" && e.status === "open");
      for (const e of settled) Object.assign(e, { status: "resolved", resolvedAt: now, resolvedBy: actor.id, resolution: "Price approved" });
      if (settled.length) detail = `Price approved · ${settled.length} pricing exception${settled.length > 1 ? "s" : ""} resolved`;
      break;
    }
    case "reject_charges":
      // Back to the employee to correct the package and resubmit.
      decide("charge_override", "rejected");
      move("validated");
      break;
    case "request_invoice": {
      // Invoice the price the customer approved on the PO (older POs: the charges).
      const total = billingOf(order).po?.breakdown?.total ?? order.charges.reduce((s, c) => s + c.amount, 0);
      order.invoice = { instructionId: `INS-${order.id.slice(3)}`, total, balance: total };
      move("invoice_requested");
      break;
    }
    case "post_invoice": {
      const breakdown = billingOf(order).po?.breakdown;
      if (order.invoice) {
        order.invoice.invoiceNo = payload.invoiceNo!.trim();
        order.invoice.postedAt = now;
        order.invoice.postedBy = actor.id;
        if (breakdown) order.invoice.breakdown = structuredClone(breakdown);
      }
      order.paymentStatus = "awaiting";
      move("invoiced");
      if (breakdown && order.invoice) {
        notify(draft, orderId, `${order.customer.contact} <${order.customer.email}>`, "email", `Invoice ${order.invoice.invoiceNo} for your ${order.vehicle.year} ${order.vehicle.make} ${order.vehicle.model}`);
        detail = `Invoice ${order.invoice.invoiceNo} · $${breakdown.total.toLocaleString("en-NZ")} incl. GST · ${breakdown.lines.length} lines · sent to ${order.customer.email}`;
      }
      break;
    }
    case "record_payment": {
      const inv = order.invoice!;
      const amount = Math.round(payload.amount! * 100) / 100;
      const ref = payload.reference!.trim();
      inv.payments = [...(inv.payments ?? []), { amount, reference: ref, at: now, by: actor.id }];
      inv.balance = Math.max(0, Math.round((inv.balance - amount) * 100) / 100);
      if (inv.balance === 0) {
        order.paymentStatus = "cleared";
        move("paid");
        detail = `$${amount.toLocaleString("en-NZ")} received · ref ${ref} · balance cleared`;
      } else {
        order.paymentStatus = "awaiting";
        order.updatedAt = now;
        detail = `Part payment $${amount.toLocaleString("en-NZ")} · ref ${ref} · balance $${inv.balance.toLocaleString("en-NZ")}`;
      }
      break;
    }
    case "hold_payment":
      order.paymentStatus = "held";
      order.updatedAt = now;
      break;
    case "request_release":
      request("release");
      move("release_review");
      break;
    case "approve_release":
      decide("release", "approved");
      move("released");
      break;
    case "reject_release":
      decide("release", "rejected");
      move("paid");
      break;
    case "issue_delivery": {
      // The instruction is issued and stakeholders are told; delivery itself is confirmed separately.
      order.delivery = { transporter: order.delivery?.transporter ?? "Transporter", address: order.delivery?.address ?? order.customer.region, ...order.delivery, instructedAt: now };
      order.updatedAt = now;
      const v = `${order.vehicle.year} ${order.vehicle.make} ${order.vehicle.model}`;
      notify(draft, orderId, order.delivery.transporter, "email", `Delivery instruction ${order.id}: collect ${v} for ${order.delivery.address}`);
      notify(draft, orderId, `${order.customer.contact} <${order.customer.email}>`, "email", `Your ${v} is released and booked for delivery with ${order.delivery.transporter}`);
      detail = `To ${order.delivery.transporter} · ${order.delivery.address} · customer notified`;
      break;
    }
    case "confirm_delivery": {
      if (order.delivery) order.delivery.deliveredAt = now;
      move("delivered");
      notify(draft, orderId, `${order.customer.contact} <${order.customer.email}>`, "email", `Your ${order.vehicle.year} ${order.vehicle.make} ${order.vehicle.model} has been delivered`);
      break;
    }
    case "request_funding_exception":
      request("exception_override", { requestNote: payload.reason!.trim() });
      order.updatedAt = now;
      break;
    case "approve_funding_exception": {
      const req = pendingApproval(draft, orderId, "exception_override")!;
      decide("exception_override", "approved");
      order.fundingException = { reason: req.requestNote ?? "", requestedBy: req.requestedBy, approvedBy: actor.id, approvedAt: now };
      move("paid");
      detail = `Release before payment approved — ${req.requestNote ?? ""}${payload.reason ? ` · ${payload.reason}` : ""}`;
      break;
    }
    case "reject_funding_exception":
      decide("exception_override", "rejected");
      order.updatedAt = now;
      break;
    case "approve_change": {
      const req = pendingApproval(draft, orderId, "order_change")!;
      decide("order_change", "approved");
      const by = draft.users.find((u) => u.id === req.requestedBy);
      applyChanges(draft, order, req.changes ?? [], { id: req.requestedBy, role: by?.role ?? "employee" }, now);
      detail = describeChanges(req.changes ?? []);
      break;
    }
    case "reject_change":
      decide("order_change", "rejected");
      order.updatedAt = now;
      break;
    case "verify_billing":
      order.billing = { ...billingOf(order), status: "verified", verifiedBy: actor.id, verifiedAt: now };
      order.updatedAt = now;
      detail = `Customer, vehicle and freight details checked${payload.reason ? ` · ${payload.reason}` : ""}`;
      break;
    case "create_quote": {
      const prev = billingOf(order).quote;
      const revision = (prev?.revision ?? 0) + 1;
      const breakdown = breakdownOf(quoteLines(order, payload.quote!));
      const quote = {
        number: `QT-${order.id.slice(3)}${revision > 1 ? `-R${revision}` : ""}`,
        revision,
        breakdown,
        createdAt: now,
        createdBy: actor.id,
        validUntil: new Date(Date.now() + QUOTE_VALID_DAYS * 86_400_000).toISOString(),
        note: payload.quote!.note?.trim() || undefined,
      };
      order.billing = { ...billingOf(order), quote };
      order.updatedAt = now;
      const vehicleLine = breakdown.lines.find((l) => l.kind === "vehicle")!;
      const adj = breakdown.lines.filter((l) => l.kind === "adjustment").reduce((s, l) => s + l.amount, 0);
      detail = `${quote.number} · vehicle $${vehicleLine.amount.toLocaleString("en-NZ")} · charges $${breakdown.lines
        .filter((l) => l.kind === "charge")
        .reduce((s, l) => s + l.amount, 0)
        .toLocaleString("en-NZ")}${adj ? ` · adjustments $${adj.toLocaleString("en-NZ")}` : ""} · total $${breakdown.total.toLocaleString("en-NZ")} incl. GST`;
      break;
    }
    case "generate_po": {
      const quote = billingOf(order).quote!;
      const breakdown = structuredClone(quote.breakdown);
      const n = draft.orders.filter((o) => o.billing?.po).length + 1;
      const po = {
        number: `PO-${order.id.slice(3)}-${String(n).padStart(2, "0")}`,
        amount: breakdown.total,
        breakdown,
        quoteNumber: quote.number,
        token: uid("po").replace(/_/g, ""),
        sentAt: now,
        sentBy: actor.id,
      };
      const amount = po.amount;
      order.billing = { ...billingOf(order), status: "po_sent", po };
      order.updatedAt = now;
      notify(draft, orderId, `${order.customer.contact} <${order.customer.email}>`, "email", `Purchase order ${po.number} for your ${order.vehicle.year} ${order.vehicle.make} ${order.vehicle.model} — please review and approve`);
      detail = `${po.number} · $${amount.toLocaleString("en-NZ")} incl. GST · approval link sent to ${order.customer.email}`;
      break;
    }
    case "clear_for_dispatch":
      order.billing = { ...billingOf(order), status: "cleared_for_dispatch", clearedBy: actor.id, clearedAt: now };
      order.updatedAt = now;
      notify(draft, orderId, "Operations team", "in_app", `${order.id} is ready to dispatch`);
      detail = order.paymentStatus === "cleared" ? "PO approved and paid" : "PO approved · release before payment approved";
      break;
    case "request_stock_check":
      request("stock_check", { requestNote: payload.reason?.trim() || undefined });
      order.stock = { status: "requested", requestedBy: actor.id, requestedAt: now };
      order.updatedAt = now;
      break;
    case "confirm_stock_matched":
    case "confirm_stock_unmatched": {
      const matched = action === "confirm_stock_matched";
      decide("stock_check", matched ? "approved" : "rejected");
      order.stock = { ...order.stock!, status: matched ? "matched" : "unmatched", checkedBy: actor.id, checkedAt: now, note: payload.reason?.trim() || undefined };
      order.updatedAt = now;
      notify(draft, orderId, "Operations team", "in_app", `${order.id} stock ${matched ? "found" : "not found"}${payload.reason ? ` — ${payload.reason}` : ""}`);
      break;
    }
    case "attach_evidence": {
      const ev = payload.evidence!;
      order.evidence = [...(order.evidence ?? []), ev];
      order.updatedAt = now;
      // Link it to the open exception it answers; the owning team still resolves it.
      const match = EVIDENCE_EXCEPTION[ev.kind];
      draft.exceptions
        .filter(
          (e) =>
            e.orderId === orderId &&
            e.status === "open" &&
            (e.type === "missing_evidence" ? !!match && e.reason.toLowerCase().includes(match) : ev.kind === "remittance" && (e.type === "payment" || e.type === "reconciliation")),
        )
        .forEach((e) => (e.evidenceIds = [...(e.evidenceIds ?? []), ev.id]));
      detail = `${EVIDENCE_LABEL[ev.kind]} · ${ev.fileName}`;
      break;
    }
    case "raise_exception": {
      const ex = payload.exception!;
      // Nothing left to block once a vehicle is delivered.
      const blocking = ex.blocking && order.stage !== "delivered";
      draft.exceptions.unshift({
        id: uid("exc"),
        orderId,
        type: ex.type,
        reason: payload.reason!.trim(),
        severity: ex.severity,
        blocking,
        ownerRole: ex.ownerRole,
        status: "open",
        createdAt: now,
        raisedBy: actor.id,
      });
      order.updatedAt = now;
      notify(draft, orderId, `${ex.ownerRole[0].toUpperCase()}${ex.ownerRole.slice(1)} team`, "in_app", `New exception on ${order.id}: ${payload.reason!.trim()}`);
      detail = `${payload.reason!.trim()} · ${ex.severity} · owner ${ex.ownerRole}${blocking ? " · blocks release" : ""}`;
      break;
    }
    case "cancel_order":
    case "approve_cancellation": {
      if (action === "approve_cancellation") decide("cancellation", "approved");
      const req = action === "approve_cancellation" ? draft.approvals.find((x) => x.orderId === orderId && x.kind === "cancellation" && x.decidedAt === now) : undefined;
      const reason = (req?.requestNote ?? payload.reason ?? "").trim();
      order.cancelled = { at: now, by: req?.requestedBy ?? actor.id, reason };
      order.updatedAt = now;
      // Nothing is left to decide or fix on a cancelled order.
      for (const a of draft.approvals) if (a.orderId === orderId && a.status === "pending") Object.assign(a, { status: "rejected", decidedBy: actor.id, decidedAt: now, reason: "Order cancelled" });
      for (const e of draft.exceptions) if (e.orderId === orderId && e.status === "open") Object.assign(e, { status: "resolved", resolvedAt: now, resolvedBy: actor.id, resolution: "Order cancelled" });
      // Cancelled after an invoice: Finance must close it in the ledger (credit note, and a refund if paid).
      const inv = order.invoice;
      if (inv?.invoiceNo) {
        const paid = (inv.payments ?? []).reduce((t, p) => t + p.amount, 0);
        const what = paid > 0 ? `Issue a credit note for ${inv.invoiceNo} and refund ${paid.toLocaleString("en-NZ")} paid` : `Issue a credit note for ${inv.invoiceNo}`;
        draft.exceptions.unshift({ id: `exc_${crypto.randomUUID().slice(0, 8)}`, orderId, type: "payment", reason: `Order cancelled after invoice — ${what}`, severity: "high", blocking: false, ownerRole: "finance", status: "open", createdAt: now });
        notify(draft, orderId, "Finance team", "in_app", `${orderId} cancelled after invoice — ${what.toLowerCase()}`);
      }
      detail = `Order cancelled · ${reason}`;
      break;
    }
    case "request_cancellation":
      request("cancellation", { requestNote: payload.reason?.trim() });
      order.updatedAt = now;
      detail = `Cancellation requested · ${payload.reason?.trim() ?? ""}`;
      break;
    case "reject_cancellation":
      decide("cancellation", "rejected");
      order.updatedAt = now;
      break;
    case "resolve_exception": {
      const ex = draft.exceptions.find((e) => e.id === payload.exceptionId);
      if (ex) Object.assign(ex, { status: "resolved", resolvedAt: now, resolvedBy: actor.id, resolution: payload.reason!.trim() });
      break;
    }
  }

  const vehicle = `${order.vehicle.year} ${order.vehicle.make} ${order.vehicle.model}`;
  const text = detail ?? payload.reason ?? (action === "post_invoice" ? `Ledger invoice ${payload.invoiceNo!.trim()} · ${vehicle}` : vehicle);
  audit(draft, actor, ACTIONS[action].label, text, orderId);
  return draft;
}

/* ------------------------------------------------------------------ helpers */

export const EVIDENCE_LABEL: Record<Evidence["kind"], string> = {
  export_certificate: "Export certificate",
  biosecurity: "Biosecurity clearance",
  remittance: "Payment remittance",
  other: "Supporting document",
};

/** Words in a missing-evidence exception that a document kind answers. */
const EVIDENCE_EXCEPTION: Partial<Record<Evidence["kind"], string>> = {
  export_certificate: "export certificate",
  biosecurity: "biosecurity",
};

export function notify(db: Database, orderId: string, to: string, channel: Notice["channel"], subject: string) {
  db.notices = [{ id: uid("ntc"), at: new Date().toISOString(), orderId, to, channel, subject }, ...(db.notices ?? [])];
}

export function describeChanges(changes: FieldChange[]) {
  return changes.map((c) => `${c.label}: ${c.before || "—"} → ${c.after || "—"}`).join(" · ");
}

/** Field setters used when an order edit is applied (directly or after sign-off). */
type Setter = (o: Order, v: string) => void;
const num = (v: string) => (v.trim() === "" ? undefined : Number(v));
export const FIELD_SETTERS: Record<string, Setter> = {
  "customer.name": (o, v) => (o.customer.name = v),
  "customer.type": (o, v) => (o.customer.type = v as Order["customer"]["type"]),
  "customer.contact": (o, v) => (o.customer.contact = v),
  "customer.email": (o, v) => (o.customer.email = v),
  "customer.phone": (o, v) => (o.customer.phone = v),
  "customer.region": (o, v) => (o.customer.region = v),
  "customer.address": (o, v) => (o.customer.address = v || undefined),
  "vehicle.vin": (o, v) => (o.vehicle.vin = v.trim().toUpperCase()),
  "vehicle.make": (o, v) => (o.vehicle.make = v),
  "vehicle.model": (o, v) => (o.vehicle.model = v),
  "vehicle.year": (o, v) => (o.vehicle.year = Number(v)),
  "vehicle.colour": (o, v) => (o.vehicle.colour = v),
  "vehicle.valueNzd": (o, v) => (o.vehicle.valueNzd = Number(v)),
  "vehicle.odometerKm": (o, v) => (o.vehicle.odometerKm = num(v)),
  "voyage.vessel": (o, v) => (o.voyage.vessel = v),
  "voyage.voyageNo": (o, v) => (o.voyage.voyageNo = v.trim().toUpperCase()),
  "voyage.originPort": (o, v) => (o.voyage.originPort = v),
  "voyage.destinationPort": (o, v) => (o.voyage.destinationPort = v),
  "voyage.eta": (o, v) => (o.voyage.eta = new Date(v).toISOString()),
  "voyage.arrivedAt": (o, v) => (o.voyage.arrivedAt = v ? new Date(v).toISOString() : undefined),
  "delivery.transporter": (o, v) => (o.delivery = { address: o.delivery?.address ?? "", ...o.delivery, transporter: v }),
  "delivery.address": (o, v) => (o.delivery = { transporter: o.delivery?.transporter ?? "", ...o.delivery, address: v }),
  sourceRef: (o, v) => (o.sourceRef = v || undefined),
  notes: (o, v) => (o.notes = v || undefined),
  ownerId: (o, v) => (o.ownerId = v),
};

/** Customer fields live on every order of that customer — keep them in step. */
const CUSTOMER_FIELDS = new Set(["customer.name", "customer.type", "customer.contact", "customer.email", "customer.phone", "customer.region", "customer.address"]);

/** "record.B/L NO" sets (or clears) that source-record field. */
const recordSetter = (column: string): Setter => (o, v) => {
  const next = { ...o.record };
  if (v) next[column] = v;
  else delete next[column];
  o.record = Object.keys(next).length ? next : undefined;
};

/**
 * Apply field changes with provenance. Customer details update every order of
 * that customer. A changed chassis is re-checked for format and duplicates and
 * any problem is raised as an exception — never merged silently.
 */
export function applyChanges(db: Database, order: Order, changes: FieldChange[], by: Actor, at: string) {
  for (const c of changes) {
    const set = FIELD_SETTERS[c.field] ?? (c.field.startsWith("record.") ? recordSetter(c.field.slice(7)) : undefined);
    if (!set) continue;
    const targets = CUSTOMER_FIELDS.has(c.field) ? db.orders.filter((o) => o.customer.id === order.customer.id) : [order];
    for (const t of targets) {
      set(t, c.after);
      t.provenance = { ...t.provenance, [c.field]: { by: by.id, at, source: "manual" } };
      t.updatedAt = at;
    }
  }
  // Price or currency changed: the customs value follows (it is the price in NZD).
  if (changes.some((c) => c.field === "record.PRICE" || c.field === "record.CURRENCY")) {
    const price = order.record?.PRICE;
    if (price && !Number.isNaN(Number(price))) {
      const before = order.vehicle.valueNzd;
      const after = valueNzdOf(price, order.record?.CURRENCY ?? "NZD");
      if (after !== before) {
        order.vehicle.valueNzd = after;
        order.provenance = { ...order.provenance, "vehicle.valueNzd": { by: by.id, at, source: "manual" } };
        audit(db, "system", "Customs value recalculated", `Customs value (NZD): ${before} → ${after} · from price ${order.record?.CURRENCY ?? ""} ${price}`.replace("  ", " "), order.id);
      }
    }
  }
  if (changes.some((c) => c.field === "vehicle.vin")) {
    const vin = order.vehicle.vin;
    const raise = (type: "validation" | "duplicate", reason: string) => {
      db.exceptions.unshift({ id: uid("exc"), orderId: order.id, type, reason, severity: "high", blocking: true, ownerRole: "employee", status: "open", createdAt: at });
      audit(db, "system", "Exception raised", reason, order.id);
    };
    if (!/^[A-Z0-9]{2,7}-\d{6,7}$/.test(vin) && !/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)) raise("validation", "Chassis number fails format check");
    const dupe = db.orders.find((o) => o.id !== order.id && o.vehicle.vin.toUpperCase() === vin);
    if (dupe) raise("duplicate", `Possible duplicate of ${dupe.id} — same chassis number`);
  }
}

/* --------------------------------------------------- Customer PO decision */

/** Find the order behind a customer's PO link. */
export function orderForPoToken(db: Database, token: string) {
  return db.orders.find((o) => o.billing?.po?.token === token);
}

/**
 * The customer approves or declines a PO from the secure link. Recorded with the
 * name they type and the time; Finance and operations are notified.
 */
export function customerDecidePo(db: Database, token: string, approve: boolean, name: string, reason?: string): Database {
  const draft = structuredClone(db);
  const order = orderForPoToken(draft, token);
  if (!order || !order.billing?.po) throw new WorkflowError("This approval link isn't valid.");
  if (order.billing.status !== "po_sent" || order.billing.po.decision) throw new WorkflowError("This purchase order has already been answered.");
  if (!name.trim()) throw new WorkflowError("Enter your name.");
  if (!approve && !reason?.trim()) throw new WorkflowError("Tell us why you're declining.");
  const now = new Date().toISOString();
  Object.assign(order.billing.po, { decision: approve ? "approved" : "declined", decidedAt: now, decidedByName: name.trim(), declineReason: approve ? undefined : reason!.trim() });
  order.billing.status = approve ? "po_approved" : "po_declined";
  order.updatedAt = now;
  const ev: AuditEvent = {
    id: uid("evt"),
    at: now,
    actorId: name.trim().toLowerCase() === order.customer.name.toLowerCase() ? `customer:${order.customer.name}` : `customer:${name.trim()} (${order.customer.name})`,
    actorRole: "system",
    orderId: order.id,
    action: approve ? "PO approved by customer" : "PO declined by customer",
    detail: `${order.billing.po.number} · via secure link${approve ? "" : ` · ${reason!.trim()}`}`,
  };
  draft.audit.unshift(ev);
  notify(draft, order.id, "Finance team", "in_app", `${order.billing.po.number} ${approve ? "approved" : "declined"} by ${order.customer.name}`);
  return draft;
}
