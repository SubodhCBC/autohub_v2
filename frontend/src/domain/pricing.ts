/**
 * Customer price breakdown — the employee sets the charges, "Generate PO" turns
 * them into the PO, and the invoice Finance generates from the PO carries the
 * same lines, so the customer sees one consistent price:
 *
 *   Charges (freight, compliance… — from the price list, editable)
 * = Subtotal, + GST 15%, = Total (NZD)
 */
import type { Order, PriceBreakdown, PriceLine } from "@/types/domain";

export const GST_RATE = 0.15;

/** The entity on every tax invoice, and the account customers pay into. */
export const ISSUER = {
  brand: "Autohub Procurement",
  tagline: "New Zealand trade desk",
  legalName: "Autohub Procurement NZ Ltd",
  address: "Level 4, 152 Quay Street, Auckland 1010, New Zealand",
  nzbn: "9429038291024",
  gstNo: "112-984-291",
  email: "accounts@autohub.co.nz",
  phone: "+64 9 555 0192",
  bank: { name: "ANZ New Zealand", accountName: "Autohub Procurement NZ Ltd", account: "01-0288-0349821-00" },
} as const;

/** Does a bank / remittance reference quote this PO ("PO-24990", or just its number "24990")? */
export function quotesPo(reference: string, poNumber: string) {
  const ref = reference.toUpperCase();
  const digits = poNumber.replace(/\D/g, "");
  return ref.includes(poNumber.toUpperCase()) || (digits.length >= 4 && ref.replace(/\D/g, " ").split(" ").includes(digits));
}

/** Payment terms Finance can set on an invoice (days from issue). */
export const PAYMENT_TERMS = [7, 14, 30] as const;
export const DEFAULT_TERMS = 14;

/** Due date for an invoice issued at `issuedAt` with these terms. */
export const invoiceDueAt = (issuedAt: string, days: number = DEFAULT_TERMS) => new Date(Date.parse(issuedAt) + days * 86_400_000).toISOString();

const round2 = (n: number) => Math.round(n * 100) / 100;

export const vehicleLabel = (o: Order) => `${o.vehicle.year} ${o.vehicle.make} ${o.vehicle.model}`;

/** Totals for a set of lines. */
export function breakdownOf(lines: PriceLine[], gstRate = GST_RATE): PriceBreakdown {
  const clean = lines.map((l) => ({ ...l, amount: round2(l.amount) }));
  const subtotal = round2(clean.reduce((s, l) => s + l.amount, 0));
  const gst = round2(subtotal * gstRate);
  return { lines: clean, subtotal, gstRate, gst, total: round2(subtotal + gst) };
}

/** The order's price breakdown, from its charges (what the PO is generated from). */
export function chargesOnlyBreakdown(order: Order): PriceBreakdown {
  return breakdownOf(order.charges.map((c) => ({ kind: "charge", code: c.code, label: c.label, amount: c.amount })));
}

export type BillingDocKind = "po" | "invoice";

/** The breakdown a document shows (stored on it, or rebuilt from the charges). */
export function docBreakdown(order: Order, kind: BillingDocKind): PriceBreakdown | null {
  if (kind === "po") return order.billing?.po?.breakdown ?? null;
  const inv = order.invoice;
  if (!inv?.invoiceNo) return null;
  return inv.breakdown ?? order.billing?.po?.breakdown ?? chargesOnlyBreakdown(order);
}
