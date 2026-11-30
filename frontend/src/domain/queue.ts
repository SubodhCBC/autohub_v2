/**
 * Role work queues — what each role needs to act on next. Used by the Work Queue
 * page, role dashboards and the sidebar badge, so every view agrees.
 */
import type { Role } from "@/types/auth";
import type { Database, Order } from "@/types/domain";
import { billingOf, blockingExceptions } from "./workflow";
import { readyToMatch } from "./reconciliation";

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
      { id: "exceptions", label: "Exceptions to fix", hint: "Fix data or documents so the order can move", orders: withMine("employee") },
      { id: "validate", label: "To check", hint: "Check the order details", orders: at("captured").filter(clear) },
      { id: "price", label: "To price", hint: "Set the price and submit it", orders: at("validated").filter(clear) },
      { id: "invoice", label: "Send to Finance", hint: "Customer approved the PO — send it to Finance", orders: at("priced").filter((o) => ["po_approved", "cleared_for_dispatch"].includes(billingOf(o).status)) },
      { id: "release", label: "Ready to dispatch", hint: "Finance marked it ready — ask for release", orders: at("paid").filter((o) => clear(o) && billingOf(o).status === "cleared_for_dispatch") },
      { id: "stock", label: "Stock checks", hint: "The checker's answer on vehicles not in stock", orders: db.orders.filter((o) => o.stage !== "delivered" && !!o.stock) },
      { id: "deliver", label: "To deliver", hint: "Book the delivery", orders: at("released").filter((o) => !o.delivery?.instructedAt) },
      { id: "confirm", label: "Mark delivered", hint: "Delivery booked — mark it delivered when it arrives", orders: at("released").filter((o) => !!o.delivery?.instructedAt) },
    ];
  }
  if (role === "finance") {
    return [
      {
        id: "verify",
        label: "To check",
        hint: "Check billing, then send the PO once the order is priced",
        orders: db.orders.filter((o) => {
          const st = billingOf(o).status;
          if (o.stage === "delivered") return false;
          if (st === "pending_verification") return true;
          // Verified (or declined) — Finance's next move is the PO, possible once charges are approved.
          return (st === "verified" || st === "po_declined") && !["captured", "validated", "charges_review"].includes(o.stage);
        }),
      },
      { id: "po", label: "PO with customer", hint: "PO sent — waiting for the customer to approve", orders: db.orders.filter((o) => billingOf(o).status === "po_sent") },
      { id: "invoice", label: "To invoice", hint: "Create the invoice in the ledger and add its number", orders: at("invoice_requested") },
      { id: "payment", label: "Unpaid", hint: "Record payments, or put them on hold", orders: at("invoiced") },
      { id: "dispatch", label: "Ready to dispatch", hint: "PO approved and paid — mark it ready to dispatch", orders: db.orders.filter((o) => billingOf(o).status === "po_approved" && (o.paymentStatus === "cleared" || !!o.fundingException)) },
      { id: "exceptions", label: "Payment issues", hint: "Short payments and references that don't match", orders: withType("finance", false) },
      { id: "differences", label: "Ledger mismatches", hint: "Reconciliation found a mismatch with the ledger", orders: withType("finance", true) },
      { id: "reconcile", label: "To reconcile", hint: "Paid and agrees with the ledger — matched on the next run", orders: db.orders.filter((o) => readyToMatch(db, o)) },
    ];
  }
  if (role === "checker") {
    return [
      { id: "release", label: "Release checks", hint: "Approve before a vehicle leaves", orders: at("release_review") },
      { id: "charges", label: "Price checks", hint: "Prices outside the price list", orders: at("charges_review") },
      { id: "stock", label: "Stock checks", hint: "Confirm the vehicle is in stock — found or not found", orders: pending("stock_check") },
      { id: "funding", label: "Release before payment", hint: "Release before payment — needs a reason", orders: pending("exception_override") },
      { id: "changes", label: "Order changes", hint: "Important changes waiting for a second person", orders: pending("order_change") },
      { id: "exceptions", label: "Pricing issues", hint: "Raised for review", orders: withMine("checker") },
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
