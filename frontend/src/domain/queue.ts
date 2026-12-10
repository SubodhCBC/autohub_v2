/**
 * Role work queues — what each role needs to act on next, and what it is
 * waiting on. Used by the Work Queue page, role dashboards and the sidebar
 * badge, so every view agrees.
 *
 * Groups follow the one order status (`statusOf`), so an order moves between
 * groups — in every open tab and browser — the moment its status changes.
 * Within a group, an order needs this role when the status owner is this role;
 * otherwise it is "waiting on others" and isn't counted in the badge.
 */
import type { Role } from "@/types/auth";
import type { Approval, Database, Order } from "@/types/domain";
import { blockingExceptions, STATUS, statusOf, type StatusKey } from "./workflow";

export type QueueGroup = {
  id: string;
  label: string;
  hint: string;
  /** Statuses shown in this group, in flow order. */
  statuses: StatusKey[];
  orders: Order[];
  /** Orders in this group whose turn is this role's. */
  actionable: Order[];
  /**
   * Orders here stopped by an open blocking exception. They stay in the group — an order that
   * vanishes from every queue is an order nobody remembers — but they are never this role's
   * turn, so they don't reach `actionable` or the sidebar badge. Lists mark them "Blocked".
   */
  blocked: Order[];
};

type GroupDef = {
  id: string;
  label: string;
  hint: string;
  statuses: StatusKey[];
};

/**
 * The employee's order statuses after the PO, by group — shared by My work queue and the Orders page tabs.
 *
 * Awaiting payment covers the whole stretch the order is with Finance after the invoice. An order
 * leaves it when Finance records the payment — one step that verifies the funds, records and clears
 * the payment and marks the vehicle paid — and it then goes straight to the Checker. The old
 * "payment received, not yet cleared" resting point is gone, so Finance and the employee show the
 * same Awaiting payment list.
 *
 * Invoice pending (Finance's "Generate invoice") is Finance's own step: it isn't a group in the employee's
 * queue, and those orders are on the employee's Orders page ("Invoice & payment" tab).
 */
const EMPLOYEE_STATUSES = {
  invoice: ["invoice_pending"],
  payment: ["awaiting_payment", "payment_hold", "payment_received"],
  checker: ["under_clearance", "clearance_hold"],
  ready: ["cleared"],
} satisfies Record<string, StatusKey[]>;

/**
 * Employee › Orders: every order past Price & PO, filtered by the same groups as My work queue
 * (released orders sit with Ready for release).
 */
export const EMPLOYEE_ORDER_TABS: OrdersPageTab[] = [
  { id: "po", label: "Price & PO", statuses: ["draft", "pricing"] },
  { id: "payment", label: "Invoice & payment", statuses: [...EMPLOYEE_STATUSES.invoice, ...EMPLOYEE_STATUSES.payment] },
  { id: "checker", label: "Awaiting Checker", statuses: EMPLOYEE_STATUSES.checker },
  { id: "ready", label: "Ready for Release/Released", statuses: [...EMPLOYEE_STATUSES.ready, "released"] },
];

/**
 * Checker › Order · Approved vehicles: the orders it has cleared for release. Once the Checker
 * approves, the order is the employee's again — Cleared for release, then Released — so the list
 * shows where each vehicle has got to rather than the decision that is already made.
 */
export const CHECKER_ORDER_TABS: OrdersPageTab[] = [{ id: "approved", label: "Approved vehicles", statuses: ["cleared", "released"] }];

const GROUPS: Partial<Record<Role, GroupDef[]>> = {
  employee: [
    // Orders created in the app get their PO at creation; this holds the ones that still need one
    // (bulk-imported orders to price, or orders stopped by a blocking exception).
    { id: "po", label: "Price & PO", hint: "Set the price breakdown and generate the PO. An order stopped by a blocking exception stays here, marked Blocked, until it's resolved", statuses: ["draft", "pricing"] },
    // Stays here for the whole Finance phase. Finance's Record payment — which also clears it — is
    // what takes an order out of this group, straight to the Checker.
    { id: "payment", label: "Awaiting payment", hint: "With Finance — invoice sent, waiting for the customer's payment to be received and cleared", statuses: EMPLOYEE_STATUSES.payment },
    {
      id: "checker",
      label: "Awaiting Checker",
      hint: "Every paid order waits here for the Checker's release clearance, and highest-risk orders also for the risk check before the PO. Anything put on hold comes back here for you to fix and resubmit",
      statuses: EMPLOYEE_STATUSES.checker,
    },
    { id: "ready", label: "Ready for release", hint: "Paid and approved by the Checker — release the vehicle", statuses: EMPLOYEE_STATUSES.ready },
  ],
  finance: [
    { id: "invoice", label: "Generate invoice", hint: "PO received from the employee — generate the invoice and send it to the customer", statuses: ["invoice_pending"] },
    // Finance's last step on an order: Record payment verifies the funds, records and clears the
    // payment and updates the ledger in one go, then the order goes to the Checker. There is no
    // "Payment Completed" group to follow it into.
    { id: "payment", label: "Awaiting payment", hint: "Invoice sent — verify the funds and record the customer's payment in full. That clears it and marks the vehicle paid", statuses: ["awaiting_payment", "payment_hold", "payment_received"] },
  ],
  checker: [{ id: "clearance", label: "Release clearance", hint: "Verify the vehicle details — approve, put on hold with a reason, or raise an exception", statuses: ["under_clearance"] }],
};

/* Order page tabs -----------------------------------------------------------
 * One Autohub lifecycle for every role, named as stages (nouns) from the order
 * flow, so a tab is never confused with a status: the status itself ("Awaiting
 * payment", "Payment on hold"…) shows under the tab, and the work queues keep
 * their own "what's waiting" names.
 *   Order · Pricing & PO · Payment · Release request · Clearance · Release
 */
export type OrderTab = { id: "order" | "pricing" | "payment" | "release_request" | "clearance" | "release"; label: string; statuses: StatusKey[] };

export const ORDER_TABS: OrderTab[] = [
  { id: "order", label: "Order", statuses: [] },
  { id: "pricing", label: "Pricing & PO", statuses: ["draft", "pricing"] },
  { id: "payment", label: "Payment", statuses: ["invoice_pending", "awaiting_payment", "payment_hold", "payment_received"] },
  // Passed through automatically when the payment is recorded; holds the shipping details.
  { id: "release_request", label: "Release request", statuses: ["payment_cleared"] },
  // Every paid order goes through the Checker's release clearance.
  { id: "clearance", label: "Clearance", statuses: ["under_clearance", "clearance_hold"] },
  { id: "release", label: "Release", statuses: ["cleared", "released"] },
];

/** The tab the order is at now. */
export const currentTab = (tabs: OrderTab[], o: Order) => Math.max(0, tabs.findIndex((t) => t.statuses.includes(statusOf(o).key)));

/** Which step's details a tab shows (0 Order … 4 Release): the order's own step when it's on this tab, else the tab's last step. */
export function tabStep(tab: OrderTab, o: Order) {
  const key = statusOf(o).key;
  if (tab.statuses.includes(key)) return STATUS[key].step;
  return tab.statuses.length ? Math.max(...tab.statuses.map((k) => STATUS[k].step)) : 0;
}

/** A filter tab on the Orders page. */
export type OrdersPageTab = { id: string; label: string; statuses: StatusKey[] };

/**
 * Orders page tabs for a role that works from a queue — the same groups as its My work queue,
 * plus where finished orders sit. Other roles get none (Admin keeps the full register).
 * - Employee: Invoice & payment · Awaiting Checker · Ready for Release/Released
 * - Finance:  Generate invoice · Awaiting payment · Released
 * - Checker:  Approved vehicles — what it has signed off, which is an order listing and not a
 *   queue of work, so it lives under Order in the menu rather than under Approvals.
 */
export function ordersPageTabs(role: Role): OrdersPageTab[] | null {
  if (role === "checker") return CHECKER_ORDER_TABS;
  if (role === "employee") return EMPLOYEE_ORDER_TABS;
  if (role === "finance") return [...(GROUPS.finance ?? []).map((g) => ({ id: g.id, label: g.label, statuses: [...g.statuses] })), { id: "released", label: "Released", statuses: ["released"] }];
  return null;
}

/**
 * Orders "with the Checker" — the one list behind both the Employee's "Awaiting Checker" and the
 * Checker's "Pending approvals", so the two always show the same number:
 *  - every order with an open Checker request (risk check, release clearance, stock check, order change);
 *  - every order the Checker put on hold, waiting for the Employee to fix and resubmit it.
 * Each order counts once.
 */
export function withCheckerIds(db: Database): Set<string> {
  // Only orders that exist: a request left on a deleted order would count in the badge but show in no list.
  const exists = new Set(db.orders.map((o) => o.id));
  const ids = new Set<string>();
  for (const a of db.approvals) if (a.status === "pending" && exists.has(a.orderId)) ids.add(a.orderId);
  for (const o of db.orders) if (o.stage === "clearance_hold") ids.add(o.id);
  return ids;
}

/**
 * When the order last came to the Checker (or, on hold, when it was put on hold) — both lists show the
 * latest first by this, so Awaiting Checker and Pending approvals keep the same rows in the same order.
 */
export function withCheckerAt(db: Database, orderId: string): string {
  let at = "";
  for (const a of db.approvals) if (a.orderId === orderId && a.status === "pending" && a.requestedAt > at) at = a.requestedAt;
  const o = db.orders.find((x) => x.id === orderId);
  if (o?.stage === "clearance_hold") {
    const h = o.clearanceHold?.at ?? o.updatedAt;
    if (h > at) at = h;
  }
  return at;
}

/**
 * When the order reached the stage it's at now — every portal lists its queues latest first by this,
 * so Employee, Finance, Checker and Admin show the same orders in the same order:
 * Price & PO (created / risk check passed) · Generate invoice (PO generated) · Awaiting payment (invoice sent) ·
 * Awaiting Checker (`withCheckerAt`) · cleared / released (last change).
 */
export function enteredStageAt(db: Database, o: Order): string {
  switch (statusOf(o).key) {
    case "draft":
    case "pricing":
      return o.riskInspection?.status === "passed" ? (o.riskInspection.checkedAt ?? o.createdAt) : o.createdAt;
    case "invoice_pending":
      return o.billing?.po?.generatedAt ?? o.updatedAt;
    case "awaiting_payment":
    case "payment_hold":
      return o.invoice?.postedAt ?? o.updatedAt;
    case "payment_received":
      return o.invoice?.payments?.at(-1)?.at ?? o.updatedAt;
    case "under_clearance":
    case "clearance_hold":
      return withCheckerAt(db, o.id) || o.updatedAt;
    default:
      return o.releasedAt ?? o.updatedAt;
  }
}

/** Latest first, by `enteredStageAt`. */
export const latestInStage = (db: Database) => (a: Order, b: Order) => enteredStageAt(db, b).localeCompare(enteredStageAt(db, a));

/** Latest first, by `withCheckerAt`. */
const latestWithChecker = (db: Database) => (a: string, b: string) => withCheckerAt(db, b).localeCompare(withCheckerAt(db, a));

/**
 * How a work-queue group's rows are sorted: latest first by `enteredStageAt`, except Employee ›
 * Awaiting Checker, which keeps the Checker's Pending approvals order (`withCheckerAt`) — a risk check
 * on a Price & PO order or an order change on a paid one came to the Checker later than its stage began.
 */
export function queueGroupSort(db: Database, role: Role, groupId: string): (a: Order, b: Order) => number {
  // Employee › Awaiting payment spans the whole Finance phase, so rows keep the order they arrived in
  // (when the invoice was sent): recording a payment leaves the row where it is instead of jumping it.
  if (role === "employee" && groupId === "payment") {
    const at = (o: Order) => o.invoice?.postedAt ?? enteredStageAt(db, o);
    return (a, b) => at(b).localeCompare(at(a));
  }
  if (role === "employee" && groupId === "checker") {
    const cmp = latestWithChecker(db);
    return (a, b) => cmp(a.id, b.id);
  }
  return latestInStage(db);
}

/** An order the Checker put on hold — back with the Employee, waiting to be resubmitted. */
export const onCheckerHold = (o: Order) => o.stage === "clearance_hold";

/**
 * The Checker's Pending approvals: one request per order in `withCheckerIds` — the open request
 * (oldest first if there are several), or for a held order its release request that was put on hold.
 */
/**
 * A held order with no release request on record (e.g. imported already on hold): stands in for the
 * request in Pending approvals, so the list still has one row per order in `withCheckerIds`.
 */
function heldWithoutRequest(db: Database, orderId: string): Approval | undefined {
  const o = db.orders.find((x) => x.id === orderId);
  if (!o || !onCheckerHold(o)) return undefined;
  const at = o.clearanceHold?.at ?? o.updatedAt;
  return { id: `hold_${o.id}`, orderId: o.id, kind: "release", requestedBy: o.ownerId, requestedAt: at, status: "rejected", decidedAt: at };
}

export function checkerPendingRequests(db: Database): Approval[] {
  const out: Approval[] = [];
  for (const id of withCheckerIds(db)) {
    const mine = db.approvals.filter((a) => a.orderId === id);
    const open = mine.filter((a) => a.status === "pending").sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))[0];
    const held = mine.filter((a) => a.kind === "release").sort((a, b) => (b.decidedAt ?? b.requestedAt).localeCompare(a.decidedAt ?? a.requestedAt))[0];
    const pick = open ?? held ?? heldWithoutRequest(db, id);
    if (pick) out.push(pick);
  }
  // Latest first — the same order as Employee › Awaiting Checker.
  const cmp = latestWithChecker(db);
  return out.sort((a, b) => cmp(a.orderId, b.orderId));
}

export function queueFor(db: Database, role: Role): QueueGroup[] {
  const byStatus = new Map<StatusKey, Order[]>();
  for (const o of db.orders) {
    const k = statusOf(o).key;
    byStatus.set(k, [...(byStatus.get(k) ?? []), o]);
  }
  // Employee › Awaiting Checker is exactly the orders "with the Checker" (withCheckerIds) — the same list
  // as the Checker's Pending approvals. An order waiting on a Checker request before its PO (risk check,
  // stock check) sits there, not in Price & PO, and comes back to Price & PO once the Checker answers.
  const withChecker = role === "employee" ? withCheckerIds(db) : new Set<string>();
  const waitingOnChecker = (o: Order) => withChecker.has(o.id) && !onCheckerHold(o);
  return (GROUPS[role] ?? []).map((g) => {
    const base = g.statuses.flatMap((s) => byStatus.get(s) ?? []);
    const orders =
      g.id === "po" && role === "employee"
        ? base.filter((o) => !withChecker.has(o.id))
        : g.id === "checker" && role === "employee"
          ? db.orders.filter((o) => withChecker.has(o.id)).sort((a, b) => latestWithChecker(db)(a.id, b.id))
          : base;
    const blocked = orders.filter((o) => blockingExceptions(db, o.id).length > 0);
    /*
     * Price & PO: a blocking exception stops the order being priced, so it isn't this role's
     * turn — but it stays in the list, marked Blocked, rather than disappearing. Awaiting
     * Checker is the exception to the exception: an order the Checker put on hold is back with
     * the employee precisely to fix what was flagged, so it stays actionable.
     */
     const stoppedHere = g.id === "po" ? new Set(blocked.map((o) => o.id)) : new Set<string>();
    // Waiting on a Checker request isn't the employee's turn; a held order (back with you) is.
    return {
      ...g,
      orders,
      blocked,
      actionable: orders.filter((o) =>
        g.id === "checker" && role === "employee" ? onCheckerHold(o) : !stoppedHere.has(o.id) && STATUS[statusOf(o).key].owner === role && !waitingOnChecker(o),
      ),
    };
  });
}

/**
 * The stage an order is at, named by the viewer's own work-queue group (Employee: "Awaiting payment"
 * for an invoice pending with Finance). Released orders read "Released"; a status outside the role's
 * queue keeps its status name.
 */
export function queueStageLabel(groups: QueueGroup[], o: Order) {
  const key = statusOf(o).key;
  if (key === "released") return "Released";
  return (groups.find((g) => g.orders.some((x) => x.id === o.id)) ?? groups.find((g) => g.statuses.includes(key)))?.label ?? STATUS[key].label;
}

/** Distinct orders waiting on this role (the sidebar badge). Order changes count for the checker. */
export function queueCount(db: Database, role: Role) {
  const ids = new Set<string>();
  for (const g of queueFor(db, role)) g.actionable.forEach((o) => ids.add(o.id));
  if (role === "checker") db.approvals.filter((a) => a.status === "pending" && (a.kind === "order_change" || a.kind === "stock_check" || a.kind === "inspection")).forEach((a) => ids.add(a.orderId));
  return ids.size;
}

/* Approvals (Checker) ------------------------------------------------------
 * The checker's counterpart of the work queue: sidebar › Approvals › All,
 * Pending, Approved. Like the queue groups, these are derived from the shared
 * database, so a request moves from Pending to Approved — in every open tab and
 * browser — the moment it is decided, and new requests appear as they are raised.
 */
export type ApprovalGroupId = "all" | "pending" | "approved" | "declined";

export type ApprovalGroup = {
  id: ApprovalGroupId;
  /** Sidebar label. */
  label: string;
  /** Page title. */
  title: string;
  hint: string;
  approvals: Approval[];
  /** Requests in this group still waiting for a decision. */
  pending: number;
};

const APPROVAL_GROUPS: { id: ApprovalGroupId; label: string; title: string; hint: string; match: (a: Approval) => boolean }[] = [
  { id: "all", label: "All", title: "All approvals", hint: "Every request — release clearance, order changes, stock checks and highest-risk risk checks", match: () => true },
  { id: "pending", label: "Pending approvals", title: "Pending approvals", hint: "Requests with you — waiting for your decision, or on hold until the employee resubmits", match: (a) => a.status === "pending" },
  { id: "approved", label: "Approved", title: "Approved", hint: "Signed off — cleared vehicles go back to the employee for release", match: (a) => a.status === "approved" },
  // Admin only: requests the Checker returned, put on hold or failed.
  { id: "declined", label: "Not approved", title: "Not approved", hint: "Returned, put on hold or failed by the Checker", match: (a) => a.status === "rejected" },
];

export function approvalGroups(db: Database): ApprovalGroup[] {
  // Waiting first (oldest first, like the queue); decided ones newest decision first.
  const sorted = [...db.approvals].sort((a, b) => {
    const pa = a.status === "pending", pb = b.status === "pending";
    if (pa !== pb) return pa ? -1 : 1;
    return pa ? a.requestedAt.localeCompare(b.requestedAt) : (b.decidedAt ?? b.requestedAt).localeCompare(a.decidedAt ?? a.requestedAt);
  });
  return APPROVAL_GROUPS.map(({ match, ...g }) => {
    // Pending approvals: one request per order with the Checker — the same list as Employee › Awaiting Checker.
    const approvals = g.id === "pending" ? checkerPendingRequests(db) : sorted.filter(match);
    return { ...g, approvals, pending: approvals.filter((a) => a.status === "pending").length };
  });
}

/** The group an order opened from Approvals belongs to now: Pending while a request is open, else its latest decision. */
export function approvalGroupOf(db: Database, orderId: string): ApprovalGroup | undefined {
  const groups = approvalGroups(db);
  const mine = db.approvals.filter((a) => a.orderId === orderId);
  if (!mine.length) return undefined;
  if (withCheckerIds(db).has(orderId)) return groups.find((g) => g.id === "pending");
  const latest = [...mine].sort((a, b) => (b.decidedAt ?? b.requestedAt).localeCompare(a.decidedAt ?? a.requestedAt))[0];
  // Returned / on hold / failed: in no Checker group (the Checker sees Pending approvals and Approved only).
  return latest.status === "approved" ? groups.find((g) => g.id === "approved") : undefined;
}

/**
 * The Checker's Approvals menu: Pending approvals only — what still needs a decision. What it has
 * already approved is a list of vehicles, not work waiting, so it sits under Order › Approved
 * vehicles (CHECKER_ORDER_TABS) with no count.
 */
export const checkerApprovalGroups = (db: Database) => approvalGroups(db).filter((g) => g.id === "pending");