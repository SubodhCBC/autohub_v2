/**
 * The single workflow every role shares. Screens never mutate orders directly —
 * they call `runAction()`, which checks role + stage + segregation of duties,
 * applies the change, writes the audit trail and hands work to the next role.
 * The NestJS service will implement the same table server-side.
 */
import type { Role } from "@/types/auth";
import type { Approval, AuditEvent, Billing, Database, Evidence, FieldChange, Notice, Order, OrderStage } from "@/types/domain";

/**
 * Autohub status glossary — ONE plain name per status, used on every portal
 * (badges, stepper, status bars, queues, buttons, approvals, next step).
 *
 * Order:   New → Checked → (Price check) → Priced → Ready to invoice → Invoiced → Paid → Release check → Released → Delivered
 * Payment: Not invoiced · Unpaid · Paid · On hold          (components/domain/badges)
 * Billing: To check · Checked · PO sent · PO approved · PO declined · Ready to dispatch   (BILLING_LABEL)
 * Stock:   In stock · Not in stock · Stock check pending · Stock found · Stock not found  (OrderPanels › StockBadge)
 */
export const STAGES: { id: OrderStage; label: string; short: string; owner: Role }[] = [
  { id: "captured", label: "New", short: "New", owner: "employee" },
  { id: "validated", label: "Checked", short: "Checked", owner: "employee" },
  { id: "charges_review", label: "Price check", short: "Price check", owner: "checker" },
  { id: "priced", label: "Priced", short: "Priced", owner: "employee" },
  { id: "invoice_requested", label: "Ready to invoice", short: "Ready to invoice", owner: "finance" },
  { id: "invoiced", label: "Invoiced", short: "Invoiced", owner: "finance" },
  { id: "paid", label: "Paid", short: "Paid", owner: "employee" },
  { id: "release_review", label: "Release check", short: "Release check", owner: "checker" },
  { id: "released", label: "Released", short: "Released", owner: "employee" },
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
  | "generate_po"
  | "clear_for_dispatch"
  | "request_stock_check"
  | "confirm_stock_matched"
  | "confirm_stock_unmatched"
  | "resolve_exception"
  | "edit_charges";

type ActionRule = { roles: Role[]; from?: OrderStage[]; label: string };

/** Who may do what, and from which stage. */
export const ACTIONS: Record<ActionId, ActionRule> = {
  validate: { roles: ["employee"], from: ["captured"], label: "Mark as checked" },
  submit_charges: { roles: ["employee"], from: ["validated"], label: "Submit price" },
  approve_charges: { roles: ["checker"], from: ["charges_review"], label: "Approve price" },
  reject_charges: { roles: ["checker"], from: ["charges_review"], label: "Return price" },
  request_invoice: { roles: ["employee"], from: ["priced"], label: "Send to Finance" },
  post_invoice: { roles: ["finance"], from: ["invoice_requested"], label: "Add invoice number" },
  record_payment: { roles: ["finance"], from: ["invoiced"], label: "Record payment" },
  hold_payment: { roles: ["finance"], from: ["invoiced"], label: "Put payment on hold" },
  request_release: { roles: ["employee"], from: ["paid"], label: "Ask for release" },
  approve_release: { roles: ["checker"], from: ["release_review"], label: "Approve release" },
  reject_release: { roles: ["checker"], from: ["release_review"], label: "Return release" },
  issue_delivery: { roles: ["employee"], from: ["released"], label: "Book delivery" },
  confirm_delivery: { roles: ["employee"], from: ["released"], label: "Mark delivered" },
  request_funding_exception: { roles: ["employee"], from: ["invoiced"], label: "Ask to release before payment" },
  approve_funding_exception: { roles: ["checker"], from: ["invoiced"], label: "Approve release before payment" },
  reject_funding_exception: { roles: ["checker"], from: ["invoiced"], label: "Decline release before payment" },
  approve_change: { roles: ["checker"], label: "Approve change" },
  reject_change: { roles: ["checker"], label: "Return change" },
  attach_evidence: { roles: ["employee", "finance"], label: "Document added" },
  verify_billing: { roles: ["finance"], label: "Check billing" },
  generate_po: { roles: ["finance"], label: "Send PO to customer" },
  clear_for_dispatch: { roles: ["finance"], label: "Mark ready to dispatch" },
  request_stock_check: { roles: ["employee"], label: "Ask for stock check" },
  confirm_stock_matched: { roles: ["checker"], label: "Stock found" },
  confirm_stock_unmatched: { roles: ["checker"], label: "Stock not found" },
  resolve_exception: { roles: ["employee", "finance", "checker"], label: "Resolve" },
  edit_charges: { roles: ["employee"], from: ["validated"], label: "Edit charges" },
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
  pending_verification: "To check",
  verified: "Checked",
  po_sent: "PO sent",
  po_approved: "PO approved",
  po_declined: "PO declined",
  cleared_for_dispatch: "Ready to dispatch",
};

/** In stock: landed at the NZ port, or confirmed by a checker. */
export function inStock(o: Order) {
  return !!o.voyage.arrivedAt || o.stock?.status === "matched";
}

/** Open request of a kind on an order. */
export function pendingApproval(db: Database, orderId: string, kind: Approval["kind"]) {
  return db.approvals.find((a) => a.orderId === orderId && a.kind === kind && a.status === "pending");
}

/** Can this actor perform the action on this order right now? Returns a reason when not. */
export function canRun(db: Database, actor: Actor, action: ActionId, order?: Order): string | null {
  const rule = ACTIONS[action];
  if (!rule.roles.includes(actor.role)) return "Your role can't perform this action.";
  if (order && rule.from && !rule.from.includes(order.stage)) return "Not available at this stage.";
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
    return "Finance hasn't marked this order ready to dispatch yet.";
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
  if (order && action === "generate_po") {
    const st = billingOf(order).status;
    if (st !== "verified" && st !== "po_declined") return st === "pending_verification" ? "Check billing first." : "A PO is already with the customer.";
    if (PRE_PRICING.includes(order.stage)) return "Charges must be approved before a PO can be raised.";
  }
  if (order && action === "clear_for_dispatch") {
    if (billingOf(order).status !== "po_approved") return "Needs a customer-approved PO.";
    if (order.paymentStatus !== "cleared" && !order.fundingException) return "Not paid yet, and release before payment isn't approved.";
  }
  if (order && action === "request_stock_check") {
    if (order.stage === "delivered") return "Already delivered.";
    if (inStock(order)) return "The vehicle is already in stock.";
    if (pendingApproval(db, order.id, "stock_check")) return "A stock check is already with the checker.";
  }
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
    case "approve_charges":
      decide("charge_override", "approved");
      move("priced");
      break;
    case "reject_charges":
      // Back to the employee to correct the package and resubmit.
      decide("charge_override", "rejected");
      move("validated");
      break;
    case "request_invoice": {
      const total = order.charges.reduce((s, c) => s + c.amount, 0);
      order.invoice = { instructionId: `INS-${order.id.slice(3)}`, total, balance: total };
      move("invoice_requested");
      break;
    }
    case "post_invoice":
      if (order.invoice) {
        order.invoice.invoiceNo = payload.invoiceNo!.trim();
        order.invoice.postedAt = now;
      }
      order.paymentStatus = "awaiting";
      move("invoiced");
      break;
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
      notify(draft, orderId, "Finance team", "in_app", `${order.id} delivered — ready to reconcile`);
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
    case "generate_po": {
      const subtotal = (order.charges.length ? order.charges : catalogueCharges()).reduce((s, c) => s + c.amount, 0);
      const amount = Math.round(subtotal * 1.15 * 100) / 100;
      const n = draft.orders.filter((o) => o.billing?.po).length + 1;
      const po = { number: `PO-${order.id.slice(3)}-${String(n).padStart(2, "0")}`, amount, token: uid("po").replace(/_/g, ""), sentAt: now, sentBy: actor.id };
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
  ownerId: (o, v) => (o.ownerId = v),
};

/** Customer fields live on every order of that customer — keep them in step. */
const CUSTOMER_FIELDS = new Set(["customer.name", "customer.type", "customer.contact", "customer.email", "customer.phone", "customer.region"]);

/**
 * Apply field changes with provenance. Customer details update every order of
 * that customer. A changed chassis is re-checked for format and duplicates and
 * any problem is raised as an exception — never merged silently.
 */
export function applyChanges(db: Database, order: Order, changes: FieldChange[], by: Actor, at: string) {
  for (const c of changes) {
    const set = FIELD_SETTERS[c.field];
    if (!set) continue;
    const targets = CUSTOMER_FIELDS.has(c.field) ? db.orders.filter((o) => o.customer.id === order.customer.id) : [order];
    for (const t of targets) {
      set(t, c.after);
      t.provenance = { ...t.provenance, [c.field]: { by: by.id, at, source: "manual" } };
      t.updatedAt = at;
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
    actorId: `customer:${name.trim()} (${order.customer.name})`,
    actorRole: "system",
    orderId: order.id,
    action: approve ? "PO approved by customer" : "PO declined by customer",
    detail: `${order.billing.po.number} · via secure link${approve ? "" : ` · ${reason!.trim()}`}`,
  };
  draft.audit.unshift(ev);
  notify(draft, order.id, "Finance team", "in_app", `${order.billing.po.number} ${approve ? "approved" : "declined"} by ${order.customer.name}`);
  return draft;
}
