/**
 * The single workflow every role shares. Screens never mutate orders directly —
 * they call `runAction()`, which checks role + stage + segregation of duties,
 * applies the change, writes the audit trail and hands work to the next role.
 * The NestJS service will implement the same table server-side.
 */
import type { Role } from "@/types/auth";
import type { Approval, AuditEvent, Database, FieldChange, Notice, Order, OrderException, OrderStage, PaymentAttachment, VehicleImage } from "@/types/domain";
import { chargesOnlyBreakdown, DEFAULT_TERMS, invoiceDueAt } from "./pricing";
import { columnOf, INSPECTION_FIELDS, INVOICE_EDIT_FIELDS, laterFieldsFor, valueNzdOf, type CsvColumn } from "./orderFields";

/**
 * Autohub status glossary. Every screen shows ONE order status (`statusOf`),
 * which says whose turn it is. It's derived from the stored stage and payment
 * fields only, so every role and every open tab sees the same name at the same
 * moment (changes sync live through the shared store).
 *
 *   Draft → Pricing → Invoice pending → Awaiting payment
 *   → Under clearance (⇄ Clearance on hold) → Cleared for release → Released
 *
 *   Employee: Draft, Pricing (Generate PO), Clearance on hold (fix + Resubmit),
 *             Cleared for release (Release vehicle); shipping details from the clearance on
 *   Finance:  Invoice pending (Generate invoice — raised from the PO and sent to
 *             the customer), Awaiting payment (Record payment — the funds are verified,
 *             the payment recorded and cleared and the ledger updated, all in one step, so
 *             Finance's work on the order ends there)
 *   Checker:  Under clearance (Approve clearance / Put on hold / Raise exception) —
 *             EVERY order needs this sign-off once its payment is in, not only the
 *             highest-risk ones (see routeAfterPayment)
 *
 * Steps (progress bar): Order · Price · Payment · Clearance · Release
 * Payment badge:        Not billed · Unpaid · Paid · On hold   (components/domain/badges)
 *
 * A role's main buttons only unlock when the status is theirs (`STATUS_GATE`
 * in canRun), so nobody can act before the role in front of them has finished.
 */
export const STAGES: { id: OrderStage; label: string; short: string; owner: Role }[] = [
  { id: "draft", label: "Draft", short: "Draft", owner: "employee" },
  { id: "pricing", label: "Pricing", short: "Pricing", owner: "employee" },
  { id: "awaiting_payment", label: "Awaiting payment", short: "Awaiting payment", owner: "finance" },
  { id: "payment_cleared", label: "Payment cleared", short: "Payment cleared", owner: "employee" },
  { id: "clearance", label: "Under clearance", short: "Under clearance", owner: "checker" },
  { id: "clearance_hold", label: "Clearance on hold", short: "Clearance on hold", owner: "employee" },
  { id: "cleared", label: "Cleared for release", short: "Cleared", owner: "employee" },
  { id: "released", label: "Released", short: "Released", owner: "employee" },
];

export const STAGE_INDEX = Object.fromEntries(STAGES.map((s, i) => [s.id, i])) as Record<OrderStage, number>;
export const stageMeta = (id: OrderStage) => STAGES[STAGE_INDEX[id]];

export type ActionId =
  | "validate"
  | "edit_charges"
  | "generate_po"
  | "generate_invoice"
  | "record_payment"
  | "clear_payment"
  | "hold_payment"
  | "resume_payment"
  | "approve_release"
  | "hold_release"
  | "resubmit_release"
  | "save_shipping"
  | "release_vehicle"
  | "approve_change"
  | "reject_change"
  | "confirm_stock_found"
  | "confirm_stock_not_found"
  | "pass_inspection"
  | "fail_inspection"
  | "resolve_exception"
  | "raise_exception"
  | "mark_high_risk";

type ActionRule = { roles: Role[]; from?: OrderStage[]; label: string };

/** Who may do what, and from which stage. */
export const ACTIONS: Record<ActionId, ActionRule> = {
  validate: { roles: ["employee"], from: ["draft"], label: "Confirm details" },
  // Price & PO works on Draft and Pricing alike: generating the PO also confirms the details.
  edit_charges: { roles: ["employee"], from: ["draft", "pricing"], label: "Edit price breakdown" },
  generate_po: { roles: ["employee"], from: ["draft", "pricing"], label: "Generate PO" },
  generate_invoice: { roles: ["finance"], from: ["awaiting_payment"], label: "Generate invoice" },
  // Finance's last step on the order: the funds are verified, the payment recorded and cleared,
  // the ledger updated and the order sent to the Checker — all in one window.
  record_payment: { roles: ["finance"], from: ["awaiting_payment"], label: "Record payment" },
  // Merged into Record payment. Kept (with no roles) so older audit entries still read.
  clear_payment: { roles: [], from: ["awaiting_payment"], label: "Clear payment" },
  // Payments are taken in full, in one go: no holds. Kept (with no roles) so older audit entries still read.
  hold_payment: { roles: [], from: ["awaiting_payment"], label: "Put payment on hold" },
  resume_payment: { roles: [], from: ["awaiting_payment"], label: "Resume payment" },
  // Shipping details (forwarder, B/L, container…) — saved any time from payment cleared until release; no status change.
  save_shipping: { roles: ["employee"], from: ["payment_cleared", "clearance", "clearance_hold", "cleared"], label: "Shipping details saved" },
  approve_release: { roles: ["checker"], from: ["clearance"], label: "Approve clearance" },
  hold_release: { roles: ["checker"], from: ["clearance"], label: "Put on hold" },
  resubmit_release: { roles: ["employee"], from: ["clearance_hold"], label: "Resubmit for clearance" },
  release_vehicle: { roles: ["employee"], from: ["cleared"], label: "Release vehicle" },
  approve_change: { roles: ["checker"], label: "Approve change" },
  reject_change: { roles: ["checker"], label: "Return change" },
  confirm_stock_found: { roles: ["checker"], label: "Stock found" },
  confirm_stock_not_found: { roles: ["checker"], label: "Stock not found" },
  pass_inspection: { roles: ["checker"], label: "Pass inspection" },
  fail_inspection: { roles: ["checker"], label: "Fail inspection" },
  resolve_exception: { roles: ["employee", "finance", "checker"], label: "Resolve" },
  raise_exception: { roles: ["employee", "finance", "checker"], label: "Raise exception" },
  // Edit order › Mark highest risk: before the PO it sends the Checker's risk check (Generate PO waits
  // for it); with Finance it sends the order to the Checker's release clearance once the payment clears.
  mark_high_risk: { roles: ["employee"], from: ["draft", "pricing", "awaiting_payment"], label: "Marked highest risk" },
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

/** Mark amounts outside the price list (shown as "Off price list"; no approval step). */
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
const NEEDS_REASON: ActionId[] = ["hold_payment", "hold_release", "resolve_exception", "raise_exception", "reject_change", "confirm_stock_not_found", "fail_inspection", "mark_high_risk"];

/* ------------------------------------------------------------ Order status */

export type StatusKey =
  | "draft"
  | "pricing"
  | "invoice_pending"
  | "awaiting_payment"
  | "payment_hold"
  | "payment_received"
  | "payment_cleared"
  | "under_clearance"
  | "clearance_hold"
  | "cleared"
  | "released";

/** Who has the order now. */
export type StatusOwner = Role | "none";

export type OrderStatus = {
  key: StatusKey;
  /** Short plain name shown on badges. */
  label: string;
  owner: StatusOwner;
  /** What the owner has to do, in one sentence. */
  todo: string;
  /** Index into STATUS_STEPS (the progress bar). */
  step: number;
  tone: "neutral" | "info" | "warning" | "violet" | "brand" | "success" | "danger";
};

/** The 5 big steps every order goes through. */
export const STATUS_STEPS = ["Order", "Price", "Payment", "Clearance", "Release"] as const;

type StatusDef = Omit<OrderStatus, "key">;

/** Every status with its one name — badges, queues, filters and dashboards all read this. */
export const STATUS: Record<StatusKey, StatusDef> = {
  draft: { label: "Draft", owner: "employee", todo: "Set the price breakdown, then generate the PO.", step: 0, tone: "neutral" },
  pricing: { label: "Pricing", owner: "employee", todo: "Set the price breakdown, then generate the PO.", step: 1, tone: "info" },
  invoice_pending: { label: "Invoice pending", owner: "finance", todo: "Generate the invoice from the PO and send it to the customer.", step: 2, tone: "info" },
  awaiting_payment: { label: "Awaiting payment", owner: "finance", todo: "Check and record the customer's payment.", step: 2, tone: "warning" },
  payment_hold: { label: "Payment on hold", owner: "finance", todo: "Sort out the payment, then resume it.", step: 2, tone: "danger" },
  payment_received: { label: "Payment received", owner: "finance", todo: "Verify the payment and clear it.", step: 2, tone: "violet" },
  payment_cleared: { label: "Payment cleared", owner: "employee", todo: "Payment is cleared — the order moves on by itself.", step: 3, tone: "success" },
  under_clearance: { label: "Under clearance", owner: "checker", todo: "Verify the vehicle details — approve, put on hold or raise an exception.", step: 3, tone: "violet" },
  clearance_hold: { label: "Clearance on hold", owner: "employee", todo: "Fix what the checker flagged, then resubmit for clearance.", step: 3, tone: "danger" },
  cleared: { label: "Cleared for release", owner: "employee", todo: "Release the vehicle.", step: 4, tone: "success" },
  released: { label: "Released", owner: "none", todo: "Vehicle released.", step: 4, tone: "success" },
};

/** Status keys in lifecycle order (for filters and pipelines). */
export const STATUS_ORDER = Object.keys(STATUS) as StatusKey[];

/**
 * Statuses an order can't reach any more — kept in the glossary so saved orders and older audit
 * entries still read, but left out of filters so no one is offered an always-empty view.
 * Both went when Record payment became one step (record + verify + clear) that hands the order
 * straight to the Checker: nothing rests at "paid, not cleared" or at "cleared, not yet routed".
 */
export const RETIRED_STATUSES: StatusKey[] = ["payment_received", "payment_cleared"];

/** Statuses offered as filters: the lifecycle without the retired ones. */
export const FILTER_STATUSES = STATUS_ORDER.filter((k) => !RETIRED_STATUSES.includes(k));

const STAGE_STATUS: Record<OrderStage, StatusKey> = {
  draft: "draft",
  pricing: "pricing",
  awaiting_payment: "awaiting_payment",
  payment_cleared: "payment_cleared",
  clearance: "under_clearance",
  clearance_hold: "clearance_hold",
  cleared: "cleared",
  released: "released",
};

/** The one status of an order, as every role sees it. */
export function statusOf(o: Order): OrderStatus {
  const key: StatusKey = o.stage === "awaiting_payment" ? financeStatus(o) : STAGE_STATUS[o.stage];
  const def = STATUS[key];
  // The checker's reason is shown on the order's hold banner, so the step line stays short.
  return { key, ...def };
}

/** Where an order with Finance stands: invoice to raise, payment to record, or payment to clear. */
function financeStatus(o: Order): StatusKey {
  if (o.paymentStatus === "held") return "payment_hold";
  if (!o.invoice?.invoiceNo) return "invoice_pending";
  return o.invoice.balance <= 0.005 ? "payment_received" : "awaiting_payment";
}

/**
 * Main-path actions and the status they belong to. An action is locked until
 * the order reaches that status — i.e. until the role before has finished.
 * (Side tasks — exceptions, order changes — aren't gated.)
 */
const STATUS_GATE: Partial<Record<ActionId, StatusKey[]>> = {
  validate: ["draft"],
  edit_charges: ["draft", "pricing"],
  generate_po: ["draft", "pricing"],
  generate_invoice: ["invoice_pending"],
  record_payment: ["awaiting_payment"],
  hold_payment: ["awaiting_payment", "payment_received"],
  clear_payment: ["payment_received"],
  resume_payment: ["payment_hold"],
  approve_release: ["under_clearance"],
  hold_release: ["under_clearance"],
  resubmit_release: ["clearance_hold"],
  release_vehicle: ["cleared"],
};

const OWNER_NAME: Record<StatusOwner, string> = { admin: "Admin", employee: "the Employee team", finance: "Finance", checker: "the Checker", customer: "the customer", none: "nobody" };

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
  if (!rule.roles.includes(actor.role)) return "Your role can't perform this action.";
  if (order && rule.from && !rule.from.includes(order.stage)) return "Not available at this stage.";
  if (order && (action === "record_payment" || action === "hold_payment" || action === "clear_payment") && order.paymentStatus === "held") return "The payment is on hold — resume it first.";
  // Strict hand-off: a step unlocks only once the role before has finished theirs.
  const gate = order ? statusGate(order, action) : null;
  if (gate) return gate;
  // Segregation of duties: whoever raised a request can never decide it, even after a role change.
  const decides: Partial<Record<ActionId, Approval["kind"]>> = {
    approve_release: "release",
    hold_release: "release",
    approve_change: "order_change",
    reject_change: "order_change",
    confirm_stock_found: "stock_check",
    confirm_stock_not_found: "stock_check",
    pass_inspection: "inspection",
    fail_inspection: "inspection",
  };
  const kind = decides[action];
  if (order && kind) {
    const req = pendingApproval(db, order.id, kind);
    if (!req) return "There is no open request to decide.";
    if (req.requestedBy === actor.id) return "You raised this request — another approver must decide.";
  }
  if (!order) return null;
  const blocked = blockingExceptions(db, order.id).length > 0;
  if ((action === "validate" || action === "generate_po") && blocked) return "Fix the blocking exceptions first.";
  // Recording the payment also clears it, so a blocking payment exception stops it here.
  if (action === "record_payment" && blockingExceptions(db, order.id).some((e) => e.ownerRole === "finance")) return "Resolve the blocking payment exception first.";
  // Highest risk: the Checker's risk check (inspection) comes back verified before the PO is generated.
  // Checked before the price breakdown, so the page (which lifts "Set the price breakdown first" while
  // amounts are entered on screen) never shows Generate PO as ready while the risk check is still open.
  if (action === "generate_po" && pendingApproval(db, order.id, "inspection")) return "Waiting for the Checker's risk check — this order is marked highest risk.";
  if (action === "generate_po" && order.charges.length === 0) return "Set the price breakdown first.";
  if (action === "approve_release") {
    if (blocked) return "Fix the blocking exceptions first — or put the order on hold.";
    if (order.paymentStatus !== "cleared") return "Payment isn't cleared.";
  }
  if ((action === "approve_release" || action === "resubmit_release") && pendingApproval(db, order.id, "order_change")) {
    // The edit (e.g. a corrected chassis number) is with the Checker; release/resubmit waits for that decision.
    return action === "resubmit_release"
      ? "Your order change is with the Checker for approval — resubmit once it's approved."
      : "This order has a change waiting for your decision — approve or return it first.";
  }
  // Resubmitting is the employee saying "fixed": their own blocking exceptions (what the Checker flagged)
  // close with the resubmission. Anything owned by another team still has to be resolved first.
  if (action === "resubmit_release" && blockingExceptions(db, order.id).some((e) => e.ownerRole !== "employee")) return "Fix the blocking exceptions first.";
  return null;
}

let seq = 0;
const uid = (p: string) => `${p}_${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Display name for a recorded audit action (older entries keep their own names). */
export const actionLabel = (action: string) => action;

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

const nzd = (n: number) => `$${n.toLocaleString("en-NZ")}`;

/** Ledger invoice number for an order (the interim-ledger adapter is a mock). */
export const invoiceNoFor = (orderId: string) => `INV-${Number(orderId.slice(3)) + 40000}`;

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
    exceptionId?: string;
    charges?: Order["charges"];
    /** generate_invoice: payment terms in days */
    dueDays?: number;
    /** record_payment */
    amount?: number;
    reference?: string;
    /** record_payment: files attached as proof; resolve_exception: supporting files (details only). */
    attachments?: PaymentAttachment[];
    /**
     * save_shipping / resubmit_release (employee: shipping), approve_release
     * (checker: inspection) and pass / fail_inspection (checker: inspection fields only):
     * source-record values keyed by column, e.g. { "B/L NO": "…" }.
     * Only the acting role's own fields are taken; the rest are ignored.
     */
    record?: Record<string, string>;
    /** generate_invoice: payload.record also carries the documentation (document consignee and shipper). */
    /** raise_exception */
    exception?: { type: OrderException["type"]; severity: OrderException["severity"]; blocking: boolean; ownerRole: OrderException["ownerRole"]; fields?: string[]; stage?: OrderException["stage"] };
  } = {},
): Database {
  const draft = structuredClone(db);
  const order = draft.orders.find((o) => o.id === orderId);
  if (!order) throw new WorkflowError("Order not found.");
  const blocked = canRun(draft, actor, action, order);
  if (blocked) throw new WorkflowError(blocked);
  if (NEEDS_REASON.includes(action) && !payload.reason?.trim()) throw new WorkflowError("A reason is required.");
  if (action === "record_payment") {
    if (!payload.reference?.trim()) throw new WorkflowError("Enter the payment reference.");
    if (!(payload.amount && payload.amount > 0)) throw new WorkflowError("Enter the amount received.");
    // Full payment only: the amount must clear the whole outstanding balance.
    const due = order.invoice?.balance ?? 0;
    if (Math.abs(payload.amount - due) > 0.005) throw new WorkflowError(`Record the full balance of $${due.toFixed(2)} — payments are taken in full.`);
    if (order.invoice && payload.amount > order.invoice.balance + 0.005) throw new WorkflowError("The amount is more than the outstanding balance.");
  }
  if (action === "raise_exception" && !payload.exception) throw new WorkflowError("Choose the exception type.");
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
    const files = payload.attachments?.length ? payload.attachments : undefined;
    if (a) Object.assign(a, { status, decidedBy: actor.id, decidedAt: now, reason: payload.reason?.trim() || undefined, ...(files ? { attachments: files } : {}) });
    // Files attached to the decision stay with the order's documents too.
    if (files) order.evidence = [...(order.evidence ?? []), ...files.map((f) => ({ id: uid("evd"), kind: "other" as const, fileName: f.fileName, sizeKb: f.sizeKb, ...(f.mime ? { mime: f.mime } : {}), at: now, by: actor.id }))];
  };
  const filesNote = () => (payload.attachments?.length ? ` · ${payload.attachments.length} file${payload.attachments.length === 1 ? "" : "s"} attached (${payload.attachments.map((f) => f.fileName).join(", ")})` : "");
  const requestRelease = () =>
    draft.approvals.unshift({ id: uid("apr"), orderId, kind: "release", requestedBy: actor.id, requestedAt: now, status: "pending", requestNote: payload.reason?.trim() || undefined });
  /** Save the acting role's own after-creation fields (shipping or inspection) from the payload, with provenance. */
  const fillRecord = (fields: CsvColumn[] = laterFieldsFor(actor.role), what?: string) => {
    if (!payload.record) return;
    const changes: FieldChange[] = fields.flatMap((f) => {
      const col = columnOf(f);
      const before = order.record?.[col] ?? "";
      const after = (payload.record?.[col] ?? before).trim();
      return after === before ? [] : [{ field: `record.${col}`, label: f.label, before, after }];
    });
    if (!changes.length) return;
    applyChanges(draft, order, changes, actor, now);
    audit(draft, actor, what ?? (actor.role === "checker" ? "Inspection recorded" : "Shipping details recorded"), changes.map((c) => `${c.label}: ${c.after || "—"}`).join(" · "), orderId);
  };
  const vehicle = `${order.vehicle.year} ${order.vehicle.make} ${order.vehicle.model}`;
  const customer = `${order.customer.contact} <${order.customer.email}>`;
  let detail: string | undefined;

  switch (action) {
    case "validate":
      move("pricing");
      break;
    case "edit_charges": {
      const before = new Map(order.charges.map((c) => [c.code, c.amount]));
      if (payload.charges) {
        // The existing items — the order's own lines, or the price list for a new breakdown — are fixed: no role
        // removes one or renames it; only its amount changes. New items can be added (with a description) and
        // then stay on the order like the rest.
        const items = order.charges.length ? order.charges : catalogueCharges();
        const amounts = new Map(payload.charges.map((c) => [c.code, c.amount]));
        if (items.some((c) => !amounts.has(c.code))) throw new WorkflowError("Price items can't be removed — only their amounts change.");
        const known = new Set(items.map((c) => c.code));
        const added = payload.charges.filter((c) => !known.has(c.code));
        if (added.some((c) => !c.label.trim())) throw new WorkflowError("Every added item needs a description.");
        if (new Set(payload.charges.map((c) => c.code)).size !== payload.charges.length) throw new WorkflowError("An item is listed twice.");
        order.charges = flagOverrides(
          [...items.map((c) => ({ code: c.code, label: c.label, amount: amounts.get(c.code)! })), ...added.map((c) => ({ code: c.code, label: c.label.trim(), amount: c.amount }))],
          draft.settings.overrideThresholdPct,
        );
      }
      const diffs = order.charges
        .filter((c) => before.get(c.code) !== c.amount)
        .map((c) => `${c.label}: ${before.has(c.code) ? `$${before.get(c.code)}` : "—"} → $${c.amount}${c.overridden ? " (off price list)" : ""}`);
      detail = diffs.length ? diffs.join(" · ") : payload.reason;
      order.updatedAt = now;
      break;
    }
    case "generate_po": {
      // From Draft, generating the PO confirms the details too (recorded as its own step).
      if (order.stage === "draft") audit(draft, actor, ACTIONS.validate.label, "Confirmed with Generate PO", orderId);
      const breakdown = chargesOnlyBreakdown(order);
      const po = { number: `PO-${order.id.slice(3)}`, amount: breakdown.total, breakdown, generatedAt: now, generatedBy: actor.id };
      order.billing = { po };
      // The payable Finance raises the invoice from (the invoice number comes with Generate invoice).
      order.invoice = { instructionId: `INS-${order.id.slice(3)}`, total: breakdown.total, balance: breakdown.total };
      order.paymentStatus = "not_invoiced";
      move("awaiting_payment");
      notify(draft, orderId, "Finance team", "in_app", `${po.number} received for ${order.id} — generate the invoice`);
      detail = `${po.number} · ${nzd(po.amount)} incl. GST · sent to Finance`;
      break;
    }
    case "generate_invoice": {
      // Raised from the PO, posted to the ledger and emailed to the customer. Finance confirms the
      // documentation (document consignee and shipper) with it; the invoice no. is set below.
      // Finance also fills the finance / landed fields; currency and price stay as on the order.
      fillRecord(INVOICE_EDIT_FIELDS, "Documentation recorded");
      const amount = order.billing?.po?.amount ?? 0;
      const inv = order.invoice ?? (order.invoice = { instructionId: `INS-${order.id.slice(3)}`, total: amount, balance: amount });
      inv.invoiceNo = invoiceNoFor(order.id);
      // The source record's INVOICE NO. is this invoice — Finance never types it.
      order.record = { ...order.record, "INVOICE NO.": inv.invoiceNo };
      inv.postedAt = now;
      inv.postedBy = actor.id;
      const days = payload.dueDays && payload.dueDays > 0 ? payload.dueDays : DEFAULT_TERMS;
      inv.dueAt = invoiceDueAt(now, days);
      inv.breakdown = structuredClone(order.billing?.po?.breakdown);
      order.paymentStatus = "awaiting";
      order.updatedAt = now;
      notify(draft, orderId, customer, "email", `Invoice ${inv.invoiceNo} for your ${vehicle} — ${nzd(inv.total)} due ${inv.dueAt.slice(0, 10)}`);
      detail = [`Invoice ${inv.invoiceNo} · ${nzd(inv.total)} incl. GST · from ${order.billing?.po?.number ?? "the PO"} · due in ${days} days · sent to the customer`, payload.reason?.trim()].filter(Boolean).join(" · ");
      break;
    }
    case "record_payment": {
      const inv = order.invoice!;
      const amount = Math.round(payload.amount! * 100) / 100;
      const ref = payload.reference!.trim();
      const note = payload.reason?.trim() || undefined;
      const files = payload.attachments?.length ? payload.attachments : undefined;
      inv.payments = [...(inv.payments ?? []), { amount, reference: ref, ...(note ? { note } : {}), ...(files ? { attachments: files } : {}), at: now, by: actor.id }];
      inv.balance = Math.max(0, Math.round((inv.balance - amount) * 100) / 100);
      // Recording the payment clears it: Finance confirms the funds in the same window, so the
      // ledger is updated here and the vehicle counts as paid. There is no separate Clear payment.
      order.paymentStatus = "cleared";
      order.reconciled = true;
      notify(draft, orderId, customer, "email", `Invoice ${inv.invoiceNo} for your ${vehicle} — paid in full`);
      // Paid, so it goes to the Checker for the final sign-off before the employee can release it.
      routeAfterPayment(draft, order, actor.id, now);
      detail = [
        `${nzd(amount)} received · ref ${ref} · paid in full · funds confirmed in the bank · ledger updated · invoice ${inv.invoiceNo}`,
        "sent to the Checker for release clearance",
        note,
        files && `${files.length} file${files.length === 1 ? "" : "s"} attached (${files.map((f) => f.fileName).join(", ")})`,
      ]
        .filter(Boolean)
        .join(" · ");
      break;
    }
    case "hold_payment":
      order.paymentStatus = "held";
      order.updatedAt = now;
      break;
    case "resume_payment":
      // Back where it was: payment still owed, or paid in full and waiting to be cleared.
      order.paymentStatus = order.invoice?.invoiceNo ? (order.invoice.balance <= 0.005 ? "received" : "awaiting") : "not_invoiced";
      order.updatedAt = now;
      break;
    case "save_shipping":
      // Only the shipping fields change; fillRecord writes its own audit entry.
      fillRecord();
      order.updatedAt = now;
      return draft;
    case "approve_release":
      fillRecord();
      decide("release", "approved");
      move("cleared");
      notify(draft, orderId, "Employee team", "in_app", `${order.id} cleared — release the vehicle`);
      detail = `${payload.reason?.trim() || vehicle}${filesNote()}`;
      break;
    case "hold_release": {
      const reason = payload.reason!.trim();
      decide("release", "rejected");
      order.clearanceHold = { reason, by: actor.id, at: now };
      move("clearance_hold");
      notify(draft, orderId, "Employee team", "in_app", `${order.id} clearance on hold — ${reason}`);
      detail = `On hold · ${reason}`;
      break;
    }
    case "resubmit_release": {
      const was = order.clearanceHold?.reason;
      fillRecord();
      // What the Checker flagged is fixed — close the employee's blocking exceptions with the resubmission.
      for (const ex of blockingExceptions(draft, orderId).filter((e) => e.ownerRole === "employee")) {
        Object.assign(ex, { status: "resolved", resolvedAt: now, resolvedBy: actor.id, resolution: payload.reason?.trim() || "Fixed and resubmitted to the Checker" });
      }
      order.clearanceHold = undefined;
      requestRelease();
      move("clearance");
      notify(draft, orderId, "Checker team", "in_app", `${order.id} resubmitted for release clearance`);
      detail = [was && `Was on hold: ${was}`, payload.reason?.trim()].filter(Boolean).join(" · ") || vehicle;
      break;
    }
    case "release_vehicle":
      order.releasedAt = now;
      move("released");
      notify(draft, orderId, customer, "email", `Your ${vehicle} has been released`);
      break;
    case "approve_change": {
      const req = pendingApproval(draft, orderId, "order_change")!;
      decide("order_change", "approved");
      const by = draft.users.find((u) => u.id === req.requestedBy);
      applyChanges(draft, order, req.changes ?? [], { id: req.requestedBy, role: by?.role ?? "employee" }, now);
      detail = describeChanges(req.changes ?? []);
      notify(draft, orderId, "Employee team", "in_app", `${order.id} order change approved — ${detail}`);
      break;
    }
    case "reject_change":
      decide("order_change", "rejected");
      order.updatedAt = now;
      notify(draft, orderId, "Employee team", "in_app", `${order.id} order change returned — ${payload.reason!.trim()}`);
      break;
    case "confirm_stock_found":
    case "confirm_stock_not_found": {
      const found = action === "confirm_stock_found";
      decide("stock_check", found ? "approved" : "rejected");
      order.stock = { ...(order.stock ?? { requestedBy: actor.id, requestedAt: now }), status: found ? "found" : "not_found", checkedBy: actor.id, checkedAt: now, note: payload.reason?.trim() || undefined };
      order.updatedAt = now;
      notify(draft, orderId, "Employee team", "in_app", `${order.id} stock ${found ? "found" : "not found"}${payload.reason ? ` — ${payload.reason.trim()}` : ""}`);
      detail = found ? `In stock${payload.reason ? ` · ${payload.reason.trim()}` : ""}` : `Not found · ${payload.reason!.trim()}`;
      break;
    }
    case "pass_inspection":
    case "fail_inspection": {
      // Highest-risk order: the checker records the inspection and passes or fails it.
      const passed = action === "pass_inspection";
      const note = payload.reason?.trim() || undefined;
      fillRecord(INSPECTION_FIELDS);
      decide("inspection", passed ? "approved" : "rejected");
      order.riskInspection = { ...(order.riskInspection ?? { requestedBy: actor.id, requestedAt: now }), status: passed ? "passed" : "failed", checkedBy: actor.id, checkedAt: now, note };
      order.updatedAt = now;
      if (!passed) {
        draft.exceptions.unshift({
          id: uid("exc"),
          orderId,
          type: "validation",
          reason: `Inspection failed — ${note}`,
          severity: "high",
          blocking: order.stage !== "released",
          ownerRole: "employee",
          status: "open",
          createdAt: now,
          raisedBy: actor.id,
        });
      }
      notify(draft, orderId, "Employee team", "in_app", `${order.id} inspection ${passed ? "passed" : `failed — ${note}`}`);
      detail = (passed ? `Passed${note ? ` · ${note}` : ""}` : `Failed · ${note} · blocking exception sent to the employee`) + filesNote();
      break;
    }
    case "mark_high_risk": {
      if (order.highRisk) throw new WorkflowError("This order is already marked highest risk.");
      // The employee's note to the Checker travels with the request (and the later release clearance).
      const note = payload.reason!.trim();
      order.highRisk = true;
      order.highRiskNote = note;
      order.updatedAt = now;
      if (order.stage === "draft" || order.stage === "pricing") {
        order.riskInspection = { status: "requested", requestedBy: actor.id, requestedAt: now, requestNote: note };
        draft.approvals.unshift({ id: uid("apr"), orderId, kind: "inspection", requestedBy: actor.id, requestedAt: now, status: "pending", requestNote: note });
        notify(draft, orderId, "Checker team", "in_app", `${order.id} marked highest risk — ${note}`);
        detail = `Risk check (inspection) sent to the Checker · Generate PO waits for it · Note: ${note}`;
      } else {
        detail = `Goes to the Checker for release clearance once the payment clears · Note: ${note}`;
      }
      break;
    }
    case "raise_exception": {
      const ex = payload.exception!;
      // Nothing left to block once a vehicle is released.
      const blocking = ex.blocking && order.stage !== "released";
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
        // Related Create order fields (as chosen) and the stage — given, or left for stampExceptions to set from the order.
        ...(ex.fields ? { fields: ex.fields, contextManual: true } : {}),
        ...(ex.stage ? { stage: ex.stage } : {}),
      });
      order.updatedAt = now;
      notify(draft, orderId, `${ex.ownerRole[0].toUpperCase()}${ex.ownerRole.slice(1)} team`, "in_app", `New exception on ${order.id}: ${payload.reason!.trim()}`);
      detail = `${payload.reason!.trim()} · sent to ${ex.ownerRole}${blocking ? " · blocks clearance" : ""}`;
      break;
    }
    case "resolve_exception": {
      const ex = draft.exceptions.find((e) => e.id === payload.exceptionId);
      // Files attached to the resolution are kept as the order's evidence and linked to the exception.
      const files = (payload.attachments ?? []).map((f) => ({ id: uid("evd"), kind: "other" as const, fileName: f.fileName, sizeKb: f.sizeKb, ...(f.mime ? { mime: f.mime } : {}), at: now, by: actor.id }));
      if (files.length) order.evidence = [...(order.evidence ?? []), ...files];
      if (ex)
        Object.assign(ex, {
          status: "resolved",
          resolvedAt: now,
          resolvedBy: actor.id,
          resolution: payload.reason!.trim(),
          ...(files.length ? { evidenceIds: [...(ex.evidenceIds ?? []), ...files.map((f) => f.id)] } : {}),
        });
      break;
    }
  }

  audit(draft, actor, ACTIONS[action].label, detail ?? payload.reason ?? vehicle, orderId);
  return draft;
}

/* ------------------------------------------------------------------ helpers */

/**
 * Once the payment is in, the order goes to the Checker for release clearance — EVERY order, not
 * only the ones marked highest risk (those carry their note into the request). The employee can
 * release the vehicle after the Checker approves, so nothing leaves the yard unchecked.
 */
export function routeAfterPayment(db: Database, order: Order, by: string, now: string): "clearance" {
  order.updatedAt = now;
  db.approvals.unshift({
    id: uid("apr"),
    orderId: order.id,
    kind: "release",
    requestedBy: by,
    requestedAt: now,
    status: "pending",
    requestNote: order.highRisk
      ? order.highRiskNote
        ? `Highest risk — ${order.highRiskNote}`
        : "Highest risk — sent automatically when the payment was recorded"
      : "Sent automatically when the payment was recorded",
  });
  order.stage = "clearance";
  notify(db, order.id, "Checker team", "in_app", `${order.id} is paid — waiting for release clearance${order.highRisk ? " (highest risk)" : ""}`);
  return "clearance";
}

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

const normVinKey = (v: string) => v.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");

/** Claim and remove any queued auto-match vehicle photos stored for `vin`. */
export function claimPendingImages(db: Database, vin: string): VehicleImage[] {
  const target = normVinKey(vin);
  if (!target || !db.pendingImages?.length) return [];
  const idx = db.pendingImages.findIndex((p) => normVinKey(p.vin) === target);
  if (idx < 0) return [];
  const [entry] = db.pendingImages.splice(idx, 1);
  return entry?.images ?? [];
}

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
    const claimed = claimPendingImages(db, vin);
    if (claimed.length) {
      order.vehicle = { ...order.vehicle, images: [...(order.vehicle.images ?? []), ...claimed] };
      audit(db, "system", "Vehicle images auto-attached", `${claimed.length} queued photo${claimed.length === 1 ? "" : "s"} attached for ${vin}`, order.id);
    }
  }
}
