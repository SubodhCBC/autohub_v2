/**
 * Role work queues — what each role needs to act on next. Used by the Work Queue
 * page, role dashboards and the sidebar badge, so every view agrees.
 */
import type { Role } from "@/types/auth";
import type { Database, Order } from "@/types/domain";
import { statusOf, type StatusKey } from "./workflow";
import { readyToMatch } from "./reconciliation";

export type QueueGroup = { id: string; label: string; hint: string; orders: Order[] };

export function queueFor(db: Database, role: Role): QueueGroup[] {
  // Queues follow the one order status, so an order only shows for the role whose turn it is.
  // Exceptions aren't a queue group — they have their own page (and sidebar badge).
  const is = (...keys: StatusKey[]) => db.orders.filter((o) => keys.includes(statusOf(o).key));
  const pending = (kind: "exception_override" | "order_change" | "stock_check" | "cancellation") => {
    const ids = new Set(db.approvals.filter((a) => a.status === "pending" && a.kind === kind).map((a) => a.orderId));
    return db.orders.filter((o) => ids.has(o.id));
  };

  if (role === "employee") {
    return [
      { id: "validate", label: "New order", hint: "Check the order details and confirm them", orders: is("new") },
      { id: "price", label: "Set price", hint: "Set the price and submit it", orders: is("pricing") },
      { id: "invoice", label: "Send for invoice", hint: "Customer approved the PO — send it for invoicing", orders: is("send_invoice") },
      { id: "release", label: "Ready for release", hint: "Finance confirmed payment — ask for release", orders: is("release_request") },
      { id: "stock", label: "Stock checks", hint: "The checker's answer on vehicles not in stock", orders: db.orders.filter((o) => o.stage !== "delivered" && !o.cancelled && !!o.stock) },
      { id: "deliver", label: "Delivery", hint: "Book the delivery", orders: is("delivery") },
      { id: "confirm", label: "Out for delivery", hint: "Mark it delivered when it arrives", orders: is("out_for_delivery") },
    ];
  }
  if (role === "finance") {
    return [
      { id: "verify", label: "Quote", hint: "Check billing, create the quote and send the PO", orders: is("quote") },
      { id: "po", label: "With customer", hint: "PO sent — waiting for the customer to approve", orders: is("customer_approval") },
      { id: "invoice", label: "Invoicing", hint: "Create the invoice from the approved PO", orders: is("invoicing") },
      { id: "payment", label: "Awaiting payment", hint: "Record payments, or put them on hold", orders: is("payment", "payment_hold") },
      { id: "dispatch", label: "Payment received", hint: "Paid — mark it ready for release", orders: is("payment_received") },
      { id: "reconcile", label: "To reconcile", hint: "Delivered, paid and agrees with the ledger — matched on the next run", orders: db.orders.filter((o) => readyToMatch(db, o)) },
    ];
  }
  if (role === "checker") {
    return [
      { id: "release", label: "Release approval", hint: "Approve before a vehicle leaves", orders: is("release_approval") },
      { id: "charges", label: "Price approval", hint: "Prices outside the price list", orders: is("price_approval") },
      { id: "stock", label: "Stock checks", hint: "Confirm the vehicle is in stock — found or not found", orders: pending("stock_check") },
      { id: "funding", label: "Release before payment", hint: "Release before payment — needs a reason", orders: pending("exception_override") },
      { id: "changes", label: "Order changes", hint: "Important changes waiting for a second person", orders: pending("order_change") },
      { id: "cancellations", label: "Cancellations", hint: "Invoiced orders the employee asked to cancel", orders: pending("cancellation") },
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
