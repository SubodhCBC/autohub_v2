/**
 * Customer price breakdown — Finance builds it as a quote; the PO and the
 * invoice carry the same lines, so the customer sees one consistent price:
 *
 *   Vehicle price            (set by Finance; defaults to the vehicle value)
 * + Approved charges         (freight, compliance… — fixed once the price is approved)
 * + Adjustments              (Finance only; negative = discount)
 * = Subtotal, + GST 15%, = Total (NZD)
 */
import type { Order, PriceBreakdown, PriceLine } from "@/types/domain";

export const GST_RATE = 0.15;
/** Days a quote stays valid. */
export const QUOTE_VALID_DAYS = 14;

const round2 = (n: number) => Math.round(n * 100) / 100;

export const vehicleLabel = (o: Order) => `${o.vehicle.year} ${o.vehicle.make} ${o.vehicle.model}`;

/** Totals for a set of lines. */
export function breakdownOf(lines: PriceLine[], gstRate = GST_RATE): PriceBreakdown {
  const clean = lines.map((l) => ({ ...l, amount: round2(l.amount) }));
  const subtotal = round2(clean.reduce((s, l) => s + l.amount, 0));
  const gst = round2(subtotal * gstRate);
  return { lines: clean, subtotal, gstRate, gst, total: round2(subtotal + gst) };
}

export type QuoteInput = {
  vehiclePrice: number;
  adjustments: { label: string; amount: number }[];
  note?: string;
};

/** Lines for a quote: vehicle, the order's approved charges, then adjustments. */
export function quoteLines(order: Order, input: QuoteInput): PriceLine[] {
  return [
    { kind: "vehicle", code: "VEH", label: `Vehicle — ${vehicleLabel(order)}`, amount: input.vehiclePrice },
    ...order.charges.map((c): PriceLine => ({ kind: "charge", code: c.code, label: c.label, amount: c.amount })),
    ...input.adjustments.map((a, i): PriceLine => ({ kind: "adjustment", code: `ADJ${i + 1}`, label: a.label.trim(), amount: a.amount })),
  ];
}

/** Problems with a quote, or null when it can be saved. */
export function quoteProblem(input: QuoteInput): string | null {
  if (!(input.vehiclePrice > 0)) return "Enter the vehicle price.";
  if (input.adjustments.some((a) => !a.label.trim())) return "Every adjustment needs a description.";
  if (input.adjustments.some((a) => !Number.isFinite(a.amount) || a.amount === 0)) return "Every adjustment needs an amount (negative for a discount).";
  return null;
}

/** Starting values for the quote form: the last quote, or the vehicle value. */
export function quoteDefaults(order: Order): QuoteInput {
  const q = order.billing?.quote;
  if (q) {
    return {
      vehiclePrice: q.breakdown.lines.find((l) => l.kind === "vehicle")?.amount ?? order.vehicle.valueNzd,
      adjustments: q.breakdown.lines.filter((l) => l.kind === "adjustment").map((l) => ({ label: l.label, amount: l.amount })),
      note: q.note,
    };
  }
  return { vehiclePrice: order.vehicle.valueNzd, adjustments: [] };
}

/**
 * Charges-only breakdown for records raised before quotes existed, so their
 * older PO / invoice still shows the lines it was priced from.
 */
export function chargesOnlyBreakdown(order: Order): PriceBreakdown {
  return breakdownOf(order.charges.map((c) => ({ kind: "charge", code: c.code, label: c.label, amount: c.amount })));
}

export type BillingDocKind = "quote" | "po" | "invoice";

/** The breakdown a document shows (stored on it, or rebuilt for older records). */
export function docBreakdown(order: Order, kind: BillingDocKind): PriceBreakdown | null {
  const b = order.billing;
  if (kind === "quote") return b?.quote?.breakdown ?? null;
  if (kind === "po") return b?.po ? (b.po.breakdown ?? chargesOnlyBreakdown(order)) : null;
  const inv = order.invoice;
  if (!inv) return null;
  if (inv.breakdown) return inv.breakdown;
  // Older invoices were raised on the charges alone, without GST itemised.
  const legacy = chargesOnlyBreakdown(order);
  return Math.abs(legacy.total - inv.total) < 0.01 ? legacy : breakdownOf(legacy.lines, 0);
}
