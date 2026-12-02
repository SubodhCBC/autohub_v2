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
};

type GroupDef = {
  id: string;
  label: string;
  hint: string;
  statuses: StatusKey[];
  /** Leave out orders with an open blocking exception — they wait on the Exceptions page instead. */
  cleanOnly?: boolean;
};

const GROUPS: Partial<Record<Role, GroupDef[]>> = {
  employee: [
    // Orders created in the app get their PO at creation; this holds the ones that still need one
    // (bulk-imported orders to price, or orders stopped by a blocking exception).
    { id: "po", label: "Price & PO", hint: "Orders ready for their PO — set the price breakdown and generate the PO", statuses: ["draft", "pricing"], cleanOnly: true },
    { id: "payment", label: "Awaiting payment", hint: "With Finance — invoice, payment and clearance", statuses: ["invoice_pending", "awaiting_payment", "payment_hold", "payment_received"] },
    { id: "ready", label: "Ready for release", hint: "Payment cleared — request the release. Release the vehicle once the Checker clears it", statuses: ["payment_cleared", "cleared"] },
    { id: "hold", label: "Clearance on hold", hint: "The Checker put these on hold — fix what was flagged, then resubmit for clearance", statuses: ["clearance_hold"] },
  ],
  finance: [
    { id: "invoice", label: "Generate invoice", hint: "PO received from the employee — generate the invoice and send it to the customer", statuses: ["invoice_pending"] },
    { id: "payment", label: "Awaiting payment", hint: "Invoice sent — check and record the customer's payment. Resume anything on hold once it's sorted out", statuses: ["awaiting_payment", "payment_hold"] },
    { id: "clear", label: "Clear payment", hint: "Paid in full — verify the payment and clear it. The ledger is updated and the employee requests the release", statuses: ["payment_received"] },
  ],
  checker: [{ id: "clearance", label: "Release clearance", hint: "Verify the vehicle details — approve, put on hold with a reason, or raise an exception", statuses: ["under_clearance"] }],
};

export function queueFor(db: Database, role: Role): QueueGroup[] {
  const byStatus = new Map<StatusKey, Order[]>();
  for (const o of db.orders) {
    const k = statusOf(o).key;
    byStatus.set(k, [...(byStatus.get(k) ?? []), o]);
  }
  return (GROUPS[role] ?? []).map((g) => {
    const orders = g.statuses.flatMap((s) => byStatus.get(s) ?? []).filter((o) => !g.cleanOnly || blockingExceptions(db, o.id).length === 0);
    return { ...g, orders, actionable: orders.filter((o) => STATUS[statusOf(o).key].owner === role) };
  });
}

/** Distinct orders waiting on this role (the sidebar badge). Order changes count for the checker. */
export function queueCount(db: Database, role: Role) {
  const ids = new Set<string>();
  for (const g of queueFor(db, role)) g.actionable.forEach((o) => ids.add(o.id));
  if (role === "checker") db.approvals.filter((a) => a.status === "pending" && (a.kind === "order_change" || a.kind === "stock_check")).forEach((a) => ids.add(a.orderId));
  return ids.size;
}

/* Approvals (Checker) ------------------------------------------------------
 * The checker's counterpart of the work queue: sidebar › Approvals › All,
 * Pending, Approved. Like the queue groups, these are derived from the shared
 * database, so a request moves from Pending to Approved — in every open tab and
 * browser — the moment it is decided, and new requests appear as they are raised.
 */
export type ApprovalGroupId = "all" | "pending" | "approved";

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
  { id: "all", label: "All", title: "All approvals", hint: "Every request — release clearance, order changes and stock checks", match: () => true },
  { id: "pending", label: "Pending", title: "Pending approvals", hint: "Waiting for your decision — open a request to approve it, put it on hold with a reason, or raise an exception", match: (a) => a.status === "pending" },
  { id: "approved", label: "Approved", title: "Approved", hint: "Signed off — cleared vehicles go back to the employee for release", match: (a) => a.status === "approved" },
];

export function approvalGroups(db: Database): ApprovalGroup[] {
  // Waiting first (oldest first, like the queue); decided ones newest decision first.
  const sorted = [...db.approvals].sort((a, b) => {
    const pa = a.status === "pending", pb = b.status === "pending";
    if (pa !== pb) return pa ? -1 : 1;
    return pa ? a.requestedAt.localeCompare(b.requestedAt) : (b.decidedAt ?? b.requestedAt).localeCompare(a.decidedAt ?? a.requestedAt);
  });
  return APPROVAL_GROUPS.map(({ match, ...g }) => {
    const approvals = sorted.filter(match);
    return { ...g, approvals, pending: approvals.filter((a) => a.status === "pending").length };
  });
}

/** The group an order opened from Approvals belongs to now: Pending while a request is open, else its latest decision. */
export function approvalGroupOf(db: Database, orderId: string): ApprovalGroup | undefined {
  const groups = approvalGroups(db);
  const mine = db.approvals.filter((a) => a.orderId === orderId);
  if (!mine.length) return undefined;
  if (mine.some((a) => a.status === "pending")) return groups.find((g) => g.id === "pending");
  const latest = [...mine].sort((a, b) => (b.decidedAt ?? b.requestedAt).localeCompare(a.decidedAt ?? a.requestedAt))[0];
  return groups.find((g) => g.id === (latest.status === "approved" ? "approved" : "all"));
}
