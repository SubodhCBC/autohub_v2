/**
 * Role work queues — what each role needs to act on next. Used by the Work Queue
 * page, role dashboards and the sidebar badge, so every view agrees.
 */
import type { Role } from "@/types/auth";
import type { Database, Order } from "@/types/domain";
import { billingOf, blockingExceptions } from "./workflow";

export type QueueGroup = { id: string; label: string; hint: string; orders: Order[] };

export function queueFor(db: Database, role: Role): QueueGroup[] {
  const at = (...stages: Order["stage"][]) => db.orders.filter((o) => stages.includes(o.stage));
  const clear = (o: Order) => blockingExceptions(db, o.id).length === 0;
  const withMine = (r: Role) => {
    const ids = new Set(db.exceptions.filter((e) => e.status === "open" && e.ownerRole === r).map((e) => e.orderId));
    return db.orders.filter((o) => ids.has(o.id));
  };
  // Finance: reconciliation differences vs payment exceptions.
  const withType = (r: Role, reconciliation: boolean) => {
    const ids = new Set(
      db.exceptions.filter((e) => e.status === "open" && e.ownerRole === r && (e.type === "reconciliation") === reconciliation).map((e) => e.orderId),
    );
    return db.orders.filter((o) => ids.has(o.id));
  };
  const pending = (kind: "exception_override" | "order_change" | "stock_check") => {
    const ids = new Set(db.approvals.filter((a) => a.status === "pending" && a.kind === kind).map((a) => a.orderId));
    return db.orders.filter((o) => ids.has(o.id));
  };

  if (role === "employee") {
    return [
      { id: "exceptions", label: "Resolve exceptions", hint: "Fix data or evidence so the order can move", orders: withMine("employee") },
      { id: "validate", label: "Validate", hint: "Check captured details", orders: at("captured").filter(clear) },
      { id: "price", label: "Price", hint: "Assemble and submit charges", orders: at("validated").filter(clear) },
      { id: "invoice", label: "Send to finance", hint: "Customer approved the PO — raise the invoice instruction", orders: at("priced").filter((o) => ["po_approved", "cleared_for_dispatch"].includes(billingOf(o).status)) },
      { id: "release", label: "Ready for dispatch", hint: "Finance cleared billing — request release, then deliver", orders: at("paid").filter((o) => clear(o) && billingOf(o).status === "cleared_for_dispatch") },
      { id: "stock", label: "Stock checks", hint: "Checker's answer on vehicles not showing as landed", orders: db.orders.filter((o) => o.stage !== "delivered" && !!o.stock) },
      { id: "deliver", label: "Deliver", hint: "Issue the delivery instruction", orders: at("released").filter((o) => !o.delivery?.instructedAt) },
      { id: "confirm", label: "Confirm delivery", hint: "Instruction issued — confirm when the vehicle is delivered", orders: at("released").filter((o) => !!o.delivery?.instructedAt) },
    ];
  }
  if (role === "finance") {
    return [
      {
        id: "verify",
        label: "Verify billing",
        hint: "Check new orders, then raise the PO once charges are approved",
        orders: db.orders.filter((o) => {
          const st = billingOf(o).status;
          if (o.stage === "delivered") return false;
          if (st === "pending_verification") return true;
          // Verified (or declined) — Finance's next move is the PO, possible once charges are approved.
          return (st === "verified" || st === "po_declined") && !["captured", "validated", "charges_review"].includes(o.stage);
        }),
      },
      { id: "po", label: "Awaiting customer PO", hint: "PO sent — waiting for the customer's approval", orders: db.orders.filter((o) => billingOf(o).status === "po_sent") },
      { id: "invoice", label: "Record invoice", hint: "Post in the interim ledger", orders: at("invoice_requested") },
      { id: "payment", label: "Record payment", hint: "Record payments received, or hold", orders: at("invoiced") },
      { id: "dispatch", label: "Clear for dispatch", hint: "PO approved and paid (or funding exception) — clear billing", orders: db.orders.filter((o) => billingOf(o).status === "po_approved" && (o.paymentStatus === "cleared" || !!o.fundingException)) },
      { id: "exceptions", label: "Payment exceptions", hint: "Short payments and unmatched references", orders: withType("finance", false) },
      { id: "differences", label: "Ledger differences", hint: "Reconciliation found a mismatch with the interim ledger", orders: withType("finance", true) },
      { id: "reconcile", label: "Reconcile", hint: "Delivered, not yet matched to the ledger", orders: at("delivered").filter((o) => !o.reconciled && o.paymentStatus === "cleared").slice(0, 25) },
    ];
  }
  if (role === "checker") {
    return [
      { id: "release", label: "Release approvals", hint: "Second sign-off before a vehicle leaves", orders: at("release_review") },
      { id: "charges", label: "Charge overrides", hint: "Charges outside the catalogue", orders: at("charges_review") },
      { id: "stock", label: "Stock checks", hint: "Confirm physical stock — matched or unmatched", orders: pending("stock_check") },
      { id: "funding", label: "Funding exceptions", hint: "Release before payment clears — needs authority and reason", orders: pending("exception_override") },
      { id: "changes", label: "Order changes", hint: "High-risk edits waiting for a second person", orders: pending("order_change") },
      { id: "exceptions", label: "Pricing exceptions", hint: "Raised for approver review", orders: withMine("checker") },
    ];
  }
  return [];
}

/** Distinct orders needing action (reconciliation backlog excluded from the badge). */
export function queueCount(db: Database, role: Role) {
  const ids = new Set<string>();
  for (const g of queueFor(db, role)) if (g.id !== "reconcile") g.orders.forEach((o) => ids.add(o.id));
  return ids.size;
}
