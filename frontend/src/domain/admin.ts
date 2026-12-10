/**
 * Admin delete operations across workspace entities (orders, invoices/POs, payments,
 * exceptions, failed import rows, vehicle media/documents, and user accounts).
 *
 * Every function enforces its matching `Permission` via `assertCan`, cleans up
 * linked references so no portal is left with broken/orphaned records, and appends
 * an entry to the immutable audit trail.
 */
import { ROLE_LABELS } from "@/types/auth";
import type { Database } from "@/types/domain";
import { moneyExact, plural } from "@/lib/format";
import { assertCan, can } from "./permissions";
import { vehicleName } from "./selectors";
import { audit, WorkflowError, type Actor } from "./workflow";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Delete an order and cascade cleanup across exceptions, approvals, notices and import batches. */
export function deleteOrder(db: Database, actor: Actor, orderId: string): Database {
  assertCan(actor.role, "orders.delete");
  const target = db.orders.find((o) => o.id === orderId);
  if (!target) throw new WorkflowError("Order not found.");

  const draft = structuredClone(db);
  draft.orders = draft.orders.filter((o) => o.id !== orderId);
  draft.exceptions = draft.exceptions.filter((e) => e.orderId !== orderId);
  draft.approvals = draft.approvals.filter((a) => a.orderId !== orderId);
  if (draft.notices) draft.notices = draft.notices.filter((n) => n.orderId !== orderId);
  if (draft.imports) {
    draft.imports = draft.imports.map((b) =>
      b.orderIds?.includes(orderId) ? { ...b, orderIds: b.orderIds.filter((id) => id !== orderId) } : b,
    );
  }
  if (draft.importRows) {
    draft.importRows = draft.importRows.map((r) => (r.orderId === orderId ? { ...r, orderId: undefined } : r));
  }

  audit(draft, actor, "Order deleted", `${orderId} · ${vehicleName(target)} (${target.vehicle.vin}) · ${target.customer.name}`);
  return draft;
}

/** Delete one vehicle photo (`imageId`) or clear all photos (`imageId` omitted) from an order. */
export function deleteOrderImages(db: Database, actor: Actor, orderId: string, imageId?: string): Database {
  assertCan(actor.role, "orders.delete");
  const draft = structuredClone(db);
  const order = draft.orders.find((o) => o.id === orderId);
  if (!order) throw new WorkflowError("Order not found.");

  const existing = order.vehicle.images ?? [];
  if (!existing.length) return draft;

  if (imageId) {
    const img = existing.find((x) => x.id === imageId);
    if (!img) throw new WorkflowError("Photo not found.");
    const remaining = existing.filter((x) => x.id !== imageId);
    order.vehicle = { ...order.vehicle, images: remaining.length ? remaining : undefined };
    order.updatedAt = new Date().toISOString();
    audit(draft, actor, "Vehicle image deleted", `${img.fileName ?? img.label ?? "Photo"} removed from ${order.vehicle.vin}`, orderId);
  } else {
    order.vehicle = { ...order.vehicle, images: undefined };
    order.updatedAt = new Date().toISOString();
    audit(draft, actor, "Vehicle images cleared", `${plural(existing.length, "photo")} removed from ${order.vehicle.vin}`, orderId);
  }
  return draft;
}

/** Delete a supporting document (`evidence`) from an order. */
export function deleteOrderEvidence(db: Database, actor: Actor, orderId: string, evidenceId: string): Database {
  assertCan(actor.role, "orders.delete");
  const draft = structuredClone(db);
  const order = draft.orders.find((o) => o.id === orderId);
  if (!order) throw new WorkflowError("Order not found.");

  const doc = (order.evidence ?? []).find((e) => e.id === evidenceId);
  if (!doc) throw new WorkflowError("Document not found.");

  const remaining = (order.evidence ?? []).filter((e) => e.id !== evidenceId);
  order.evidence = remaining.length ? remaining : undefined;
  order.updatedAt = new Date().toISOString();
  draft.exceptions = draft.exceptions.map((ex) =>
    ex.orderId === orderId && ex.evidenceIds?.includes(evidenceId)
      ? { ...ex, evidenceIds: ex.evidenceIds.filter((id) => id !== evidenceId) }
      : ex,
  );
  audit(draft, actor, "Document deleted", `${doc.fileName} removed`, orderId);
  return draft;
}

/**
 * Delete the billing entry for an order on Invoices & payments:
 * - If an invoice exists (`o.invoice`), deletes the invoice & its payments and returns the PO to `awaiting_payment` (`not_invoiced`).
 * - If only a PO exists (no invoice yet), deletes the PO (`o.billing`) and returns the order to `pricing`.
 */
export function deleteBillingEntry(db: Database, actor: Actor, orderId: string): { db: Database; kind: "invoice" | "po"; ref: string } {
  assertCan(actor.role, "finance.delete");
  const draft = structuredClone(db);
  const order = draft.orders.find((o) => o.id === orderId);
  if (!order) throw new WorkflowError("Order not found.");

  const now = new Date().toISOString();

  if (order.invoice) {
    const ref = order.invoice.invoiceNo ?? order.invoice.instructionId ?? order.billing?.po?.number ?? order.id;
    order.invoice = undefined;
    order.paymentStatus = "not_invoiced";
    order.reconciled = false;
    order.updatedAt = now;
    if (order.stage !== "draft" && order.stage !== "pricing") {
      order.stage = "awaiting_payment";
      order.clearanceHold = undefined;
      order.releasedAt = undefined;
      draft.approvals = draft.approvals.filter((a) => !(a.orderId === orderId && a.kind === "release" && a.status === "pending"));
    }
    audit(draft, actor, "Invoice deleted", `${ref} · ${order.customer.name} · ${vehicleName(order)}`, orderId);
    return { db: draft, kind: "invoice", ref };
  }

  if (order.billing?.po) {
    const ref = order.billing.po.number;
    order.billing = undefined;
    order.paymentStatus = "not_invoiced";
    order.reconciled = false;
    order.updatedAt = now;
    if (order.stage !== "draft") {
      order.stage = "pricing";
      order.clearanceHold = undefined;
      order.releasedAt = undefined;
      draft.approvals = draft.approvals.filter((a) => !(a.orderId === orderId && a.kind === "release" && a.status === "pending"));
    }
    audit(draft, actor, "Purchase order deleted", `${ref} · ${order.customer.name} · ${vehicleName(order)}`, orderId);
    return { db: draft, kind: "po", ref };
  }

  throw new WorkflowError("No invoice or PO found on this order.");
}

/** Delete an individual recorded payment from an invoice and recalculate the balance & payment state. */
export function deletePayment(db: Database, actor: Actor, orderId: string, paymentIndex: number): Database {
  assertCan(actor.role, "finance.delete");
  const draft = structuredClone(db);
  const order = draft.orders.find((o) => o.id === orderId);
  if (!order?.invoice?.payments?.[paymentIndex]) throw new WorkflowError("Payment entry not found.");

  const removed = order.invoice.payments[paymentIndex];
  const remaining = order.invoice.payments.filter((_, idx) => idx !== paymentIndex);
  const paid = round2(remaining.reduce((sum, p) => sum + p.amount, 0));
  const balance = Math.max(0, round2(order.invoice.total - paid));

  order.invoice = { ...order.invoice, payments: remaining, balance };
  order.updatedAt = new Date().toISOString();

  if (balance > 0.005) {
    order.paymentStatus = "awaiting";
    order.reconciled = false;
    if (order.stage === "payment_cleared" || order.stage === "clearance" || order.stage === "clearance_hold" || order.stage === "cleared" || order.stage === "released") {
      order.stage = "awaiting_payment";
      order.clearanceHold = undefined;
      order.releasedAt = undefined;
      draft.approvals = draft.approvals.filter((a) => !(a.orderId === orderId && a.kind === "release" && a.status === "pending"));
    }
  }

  audit(draft, actor, "Payment deleted", `${removed.reference} (${moneyExact(removed.amount)}) removed from ${order.invoice.invoiceNo ?? orderId}`, orderId);
  return draft;
}

/** Delete an exception entry cleanly (unblocking any step that depended only on this exception). */
export function deleteException(db: Database, actor: Actor, exceptionId: string): Database {
  assertCan(actor.role, "exceptions.delete");
  const target = db.exceptions.find((e) => e.id === exceptionId);
  if (!target) throw new WorkflowError("Exception not found.");

  const draft = structuredClone(db);
  draft.exceptions = draft.exceptions.filter((e) => e.id !== exceptionId);
  const linkedOrder = draft.orders.some((o) => o.id === target.orderId) ? target.orderId : undefined;
  audit(draft, actor, "Exception deleted", `${target.reason} (${target.orderId})`, linkedOrder);
  return draft;
}

/** Delete a failed bulk-import row directly from Exceptions › Import rows to fix. */
export function deleteImportRow(db: Database, actor: Actor, rowId: string): Database {
  assertCan(actor.role, "exceptions.delete");
  const target = (db.importRows ?? []).find((r) => r.id === rowId);
  if (!target) throw new WorkflowError("Import row not found.");

  const draft = structuredClone(db);
  draft.importRows = (draft.importRows ?? []).filter((r) => r.id !== rowId);
  if (draft.imports) {
    draft.imports = draft.imports.map((b) =>
      b.id === target.batchId ? { ...b, failed: Math.max(0, b.failed - 1) } : b,
    );
  }
  audit(draft, actor, "Import row deleted", `${target.fileName} row ${target.rowNo}`);
  return draft;
}

/** Delete a staff or buyer user account (never your own account or the last active Admin). */
export function deleteUser(db: Database, actor: Actor, userId: string): Database {
  assertCan(actor.role, "users.delete");
  if (userId === actor.id) throw new WorkflowError("You cannot delete your own account.");

  const target = db.users.find((u) => u.id === userId);
  if (!target) throw new WorkflowError("User not found.");

  if (target.role === "admin" && target.status === "active") {
    const otherActiveAdmins = db.users.filter((u) => u.role === "admin" && u.status === "active" && u.id !== userId);
    if (otherActiveAdmins.length === 0) throw new WorkflowError("At least one active Admin must stay in the workspace.");
  }

  const draft = structuredClone(db);
  draft.users = draft.users.filter((u) => u.id !== userId);
  audit(draft, actor, "User deleted", `${target.name} (${ROLE_LABELS[target.role]}) · ${target.email}`);
  return draft;
}

/** Remove a saved Auto-Match queued vehicle image group by VIN/key. */
export function deletePendingImageGroup(db: Database, actor: Actor, vin: string): Database {
  if (!can(actor.role, "orders.delete") && !can(actor.role, "orders.import")) {
    assertCan(actor.role, "orders.delete");
  }
  const target = (db.pendingImages ?? []).find((p) => p.vin === vin);
  if (!target) return db;
  const draft = structuredClone(db);
  draft.pendingImages = (draft.pendingImages ?? []).filter((p) => p.vin !== vin);
  audit(draft, actor, "Queued vehicle images removed", `${target.vin} (${plural(target.images.length, "photo")})`);
  return draft;
}
