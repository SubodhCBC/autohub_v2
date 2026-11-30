/**
 * Brings seeded / older records up to the current workflow so every role sees
 * the same, consistent story: billing track with a PO, supporting documents,
 * payment records with references, and delivery dates.
 *
 * Runs on new seed data and once on data saved by an earlier build (in place —
 * nobody loses their work). Only fills what is missing; never overwrites.
 */
import type { Database, Order } from "@/types/domain";

const STAGES: Order["stage"][] = ["captured", "validated", "charges_review", "priced", "invoice_requested", "invoiced", "paid", "release_review", "released", "delivered"];
const at = (o: Order, s: Order["stage"]) => STAGES.indexOf(o.stage) >= STAGES.indexOf(s);
const shift = (iso: string, hours: number) => new Date(Date.parse(iso) + hours * 3_600_000).toISOString();
const short = (seed: string) => Math.abs([...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)).toString(36).padStart(8, "0").slice(0, 8);

export function backfill(db: Database): boolean {
  let changed = false;
  const finance = db.users.find((u) => u.role === "finance" && u.status === "active")?.id ?? "system";
  const paidOrders = db.orders.filter((o) => o.stage === "paid");

  for (const o of db.orders) {
    const total = o.charges.reduce((s, c) => s + c.amount, 0);

    // Supporting documents — except ones an open "missing evidence" exception says are missing.
    if (!o.evidence) {
      const missing = db.exceptions.filter((e) => e.orderId === o.id && e.type === "missing_evidence" && e.status === "open").map((e) => e.reason.toLowerCase());
      const docs: NonNullable<Order["evidence"]> = [];
      const by = o.ownerId;
      if (!missing.some((m) => m.includes("export certificate")))
        docs.push({ id: `evd_${short(o.id + "ec")}`, kind: "export_certificate", fileName: `export-certificate-${o.id}.pdf`, sizeKb: 184, at: shift(o.createdAt, 1), by });
      if (!missing.some((m) => m.includes("biosecurity")))
        docs.push({ id: `evd_${short(o.id + "bio")}`, kind: "biosecurity", fileName: `biosecurity-clearance-${o.id}.pdf`, sizeKb: 96, at: shift(o.createdAt, 2), by });
      o.evidence = docs;
      changed = true;
    }

    // Billing track with a purchase order that matches the stage.
    if (!o.billing) {
      if (o.stage === "captured") o.billing = { status: "pending_verification" };
      else if (o.stage === "validated" || o.stage === "charges_review") o.billing = { status: "verified", verifiedBy: finance, verifiedAt: shift(o.createdAt, 3) };
      else {
        const po = {
          number: `PO-${o.id.slice(3)}-01`,
          amount: Math.round(total * 1.15 * 100) / 100,
          token: `po${short(o.id + "po")}`,
          sentAt: shift(o.createdAt, 6),
          sentBy: finance,
          decision: "approved" as const,
          decidedAt: shift(o.createdAt, 20),
          decidedByName: o.customer.contact,
        };
        // One paid order is left for Finance to clear, so that queue has work.
        const cleared = at(o, "paid") && o.paymentStatus === "cleared" && !(o.stage === "paid" && o.id === paidOrders[0]?.id);
        o.billing = {
          status: cleared ? "cleared_for_dispatch" : "po_approved",
          verifiedBy: finance,
          verifiedAt: shift(o.createdAt, 3),
          po,
          ...(cleared ? { clearedBy: finance, clearedAt: shift(o.updatedAt, -2) } : {}),
        };
      }
      changed = true;
    }

    // Payment record behind every cleared invoice.
    if (o.invoice && o.paymentStatus === "cleared" && !o.invoice.payments?.length) {
      o.invoice.payments = [{ amount: o.invoice.total, reference: `TT-${o.id.slice(3)}`, at: shift(o.updatedAt, -4), by: finance }];
      o.invoice.balance = 0;
      changed = true;
    }

    // Delivered vehicles: confirmed delivery date (and they have landed).
    if (o.stage === "delivered") {
      if (o.delivery && !o.delivery.deliveredAt) {
        o.delivery.deliveredAt = o.delivery.instructedAt ?? o.updatedAt;
        changed = true;
      }
      if (!o.voyage.arrivedAt) {
        o.voyage.arrivedAt = o.voyage.eta;
        changed = true;
      }
    }
  }
  if (!db.notices) {
    db.notices = [];
    changed = true;
  }
  return changed;
}
