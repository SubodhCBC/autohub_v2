"use client";

import { useState, type ReactNode } from "react";
import { Mail, ReceiptText, Send, BookCheck, Clock3 } from "lucide-react";
import { cn } from "@/lib/cn";
import { Logo } from "@/components/layout/Logo";
import { Field, Textarea } from "@/components/ui/FormControls";
import { ISSUER, invoiceDueAt } from "@/domain/pricing";
import { vehicleName } from "@/domain/selectors";
import { date, moneyExact } from "@/lib/format";
import type { Order, PriceBreakdown } from "@/types/domain";

export type InvoiceStatus = { label: string; tone: "draft" | "warning" | "success" | "danger" };

const PILL: Record<InvoiceStatus["tone"], string> = {
  draft: "bg-slate-50 text-ink-600 ring-slate-200 [&>i]:bg-slate-400",
  warning: "bg-amber-50 text-amber-800 ring-amber-200 [&>i]:bg-amber-500",
  success: "bg-sage-50 text-sage-700 ring-sage-200 [&>i]:bg-sage-500",
  danger: "bg-red-50 text-red-700 ring-red-200 [&>i]:bg-red-500",
};

export function StatusPill({ status, className }: { status: InvoiceStatus; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-bold tracking-[0.08em] uppercase ring-1 ring-inset", PILL[status.tone], className)}>
      <i className="size-1.5 rounded-full" />
      {status.label}
    </span>
  );
}

/** Small uppercase label used across the document. */
function Overline({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[9.5px] font-bold tracking-[0.16em] text-brand-600 uppercase", className)}>{children}</p>;
}

/** A key/value line in the invoice facts. */
function FactRow({ label, children, accent }: { label: string; children: ReactNode; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-ink-400">{label}</dt>
      <dd className={cn("font-mono font-semibold whitespace-nowrap", accent ? "text-brand-600" : "text-ink-900")}>{children}</dd>
    </div>
  );
}

/**
 * The tax invoice as the customer receives it, in Autohub's colours: a white letterhead with the
 * red wordmark, issuer and invoice facts, billed-to and vehicle, every line from the PO, totals in a
 * brand-red band, and the payment reference Finance matches the transfer against.
 * Compact and container-aware, so it reads well in the narrow Generate invoice column too.
 * Payments are taken in full, so the total is either due or paid in full.
 */
export function TaxInvoice({
  order: o,
  breakdown,
  invoiceNo,
  issuedAt,
  dueAt,
  status,
  paid = 0,
  variant = "invoice",
  generatedBy,
}: {
  order: Order;
  breakdown: PriceBreakdown;
  /** The document number (invoice no., or the PO number for variant "po"). */
  invoiceNo: string;
  issuedAt: string;
  /** Payment due date (invoices only). */
  dueAt?: string;
  status: InvoiceStatus;
  /** Payments received so far (issued invoices). */
  paid?: number;
  /** "po": the same document as the purchase order — PO facts, no payment terms. */
  variant?: "invoice" | "po";
  /** PO: who generated it. */
  generatedBy?: string;
}) {
  const isPo = variant === "po";
  const reference = o.billing?.po?.number ?? o.id;
  const paidUp = paid > 0 && paid >= breakdown.total - 0.005;
  const gstPct = Math.round(breakdown.gstRate * 100);

  // Billed to the document consignee when one is set, else the buyer.
  const r = o.record ?? {};
  const billName = r["DOCUMENT CONSIGNEE NAME"] || o.customer.name;
  const billAddress = r["DOCUMENT CONSIGNEE ADDRESS"] || o.customer.address || o.customer.region;
  const billEmail = r["DOCUMENT CONSIGNEE EMAIL"] || o.customer.email;
  const billPhone = r["DOCUMENT CONSIGNEE PHONE NUMBER"] || o.customer.phone;
  const billCode = r["DOCUMENT CONSIGNEE CD"];

  return (
    <article className="@container overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-[12px] text-ink-700 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_16px_36px_-18px_rgb(11_22_40/0.28)]">
      {/* Letterhead — white with the red Autohub wordmark, edged in signal red */}
      <span aria-hidden className="block h-[3px] bg-gradient-to-r from-brand-500 via-brand-600 to-brand-800" />
      <header className="relative flex items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-b from-brand-50/60 to-white px-4 py-4 @sm:gap-4 @sm:px-5 @xl:px-7">
        <div className="min-w-0">
          <Logo tone="dark" size={20} />
          <p className="mt-1.5 text-[9px] font-semibold tracking-[0.2em] text-ink-400 uppercase">{ISSUER.tagline}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[9.5px] font-bold tracking-[0.24em] text-brand-600 uppercase">{isPo ? "Purchase order" : "Tax invoice"}</p>
          <p className="font-display mt-0.5 text-[17px] leading-none font-bold tracking-[-0.01em] text-ink-900 tabular-nums @sm:text-[20px]">{invoiceNo}</p>
        </div>
      </header>

      <div className="space-y-4 px-4 py-4 @sm:px-5 @sm:py-5 @xl:px-7">
        {/* Issuer · invoice facts */}
        <section className="grid grid-cols-1 gap-4 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:gap-6">
          <div className="min-w-0 text-[11.5px] leading-relaxed text-ink-500">
            <p className="font-semibold text-ink-800">{ISSUER.legalName}</p>
            <p>{ISSUER.address}</p>
            <p>
              NZBN {ISSUER.nzbn} · GST {ISSUER.gstNo}
            </p>
            <p>
              {ISSUER.email} · {ISSUER.phone}
            </p>
          </div>
          <div className="min-w-0 @lg:min-w-[200px]">
            <dl className="space-y-1 rounded-xl bg-slate-50 px-3.5 py-2.5 text-[11.5px] ring-1 ring-slate-200/70 ring-inset">
              <FactRow label="Issued">{date(issuedAt)}</FactRow>
              {isPo ? (
                <>
                  {generatedBy && <FactRow label="Generated by">{generatedBy}</FactRow>}
                  <FactRow label="Order" accent>
                    {o.id}
                  </FactRow>
                </>
              ) : (
                <>
                  {dueAt && <FactRow label="Payment due">{date(dueAt)}</FactRow>}
                  <FactRow label="Reference" accent>
                    {reference}
                  </FactRow>
                </>
              )}
            </dl>
            <div className="mt-2 flex justify-end">
              <StatusPill status={status} />
            </div>
          </div>
        </section>

        {/* Billed to · vehicle */}
        <section className="grid grid-cols-1 overflow-hidden rounded-xl ring-1 ring-slate-200/80 ring-inset @md:grid-cols-2">
          <div className="min-w-0 border-l-[3px] border-brand-600 px-3.5 py-3">
            <Overline>{isPo ? "Bill to" : "Billed to"}</Overline>
            <p className="mt-1 text-[13.5px] font-semibold text-ink-900">
              {billName}
              {billCode && (
                <span className="ml-1 font-mono text-[10.5px] font-medium text-ink-400">
                  #{billCode}
                  {r["DOCUMENT CONSIGNEE BRANCH NO"] ? `-${r["DOCUMENT CONSIGNEE BRANCH NO"]}` : ""}
                </span>
              )}
            </p>
            <div className="mt-0.5 space-y-px text-[11.5px] leading-snug text-ink-500">
              {billName === o.customer.name && <p>Attn: {o.customer.contact}</p>}
              <p>{billAddress}</p>
              <p className="truncate" title={billEmail}>
                {billEmail}
              </p>
              {billPhone && <p>{billPhone}</p>}
            </div>
          </div>
          <div className="min-w-0 border-t border-slate-200/80 px-3.5 py-3 @md:border-t-0 @md:border-l">
            <Overline>Vehicle &amp; shipment</Overline>
            <p className="mt-1 text-[13.5px] font-semibold text-ink-900">{vehicleName(o)}</p>
            <div className="mt-0.5 space-y-px text-[11.5px] leading-snug text-ink-500">
              <p>
                Chassis <span className="font-mono font-semibold text-ink-800">{o.vehicle.vin}</span>
              </p>
              <p>
                {o.voyage.vessel} {o.voyage.voyageNo} · {o.voyage.originPort} → {o.voyage.destinationPort}
              </p>
              {r["DOCUMENT SHIPPER NAME"] && <p>Shipper {r["DOCUMENT SHIPPER NAME"]}</p>}
            </div>
          </div>
        </section>

        {/* Lines — qty is always 1, so the amount is the line price */}
        <table className="w-full border-separate border-spacing-0 overflow-hidden rounded-xl ring-1 ring-slate-200/80 ring-inset">
          <thead>
            <tr className="bg-brand-50 text-[9.5px] font-bold tracking-[0.14em] text-brand-700 uppercase">
              <th className="px-3.5 py-2 text-left font-semibold">Description</th>
              <th className="hidden px-3 py-2 text-left font-semibold @lg:table-cell">Code</th>
              <th className="px-3.5 py-2 text-right font-semibold">Amount (NZD)</th>
            </tr>
          </thead>
          <tbody>
            {breakdown.lines.map((l, i) => (
              <tr key={l.code} className={cn("transition-colors duration-150 hover:bg-brand-50/40", i % 2 === 1 && "bg-slate-50/70")}>
                <td className="px-3.5 py-2 font-medium text-ink-900">
                  {l.label}
                  <span className="ml-1.5 font-mono text-[10px] text-ink-400 @lg:hidden">{l.code}</span>
                </td>
                <td className="hidden px-3 py-2 font-mono text-[10.5px] text-ink-400 @lg:table-cell">{l.code}</td>
                <td className={cn("px-3.5 py-2 text-right font-semibold whitespace-nowrap tabular-nums", l.amount < 0 ? "text-sage-700" : "text-ink-900")}>{moneyExact(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Pay by · totals */}
        <section className="grid grid-cols-1 gap-4 @lg:grid-cols-[minmax(0,1fr)_17rem] @lg:items-end">
          <div className="order-2 text-[11.5px] leading-relaxed text-ink-500 @lg:order-1">
            {isPo ? (
              <>
                <Overline>What happens next</Overline>
                <p className="mt-1">
                  Finance issues the tax invoice from <span className="rounded bg-brand-50 px-1 font-mono font-bold text-brand-700">{reference}</span>. The customer pays the full amount in one go against
                  that invoice, and the vehicle is released once the payment has cleared.
                </p>
              </>
            ) : (
              <>
                <Overline>How to pay</Overline>
                <p className="mt-1">
                  Pay the full amount by <span className="font-semibold text-ink-800">{dueAt ? date(dueAt) : "the due date"}</span> and quote{" "}
                  <span className="rounded bg-brand-50 px-1 font-mono font-bold text-brand-700">{reference}</span> on your transfer. The vehicle is released once the payment has cleared.
                </p>
              </>
            )}
          </div>
          <div className="order-1 @lg:order-2">
            <dl className="space-y-1 px-1 text-[12px]">
              <div className="flex justify-between">
                <dt className="text-ink-500">Subtotal (excl. GST)</dt>
                <dd className="font-medium text-ink-800 tabular-nums">{moneyExact(breakdown.subtotal)}</dd>
              </div>
              {gstPct > 0 && (
                <div className="flex justify-between">
                  <dt className="text-ink-500">GST {gstPct}%</dt>
                  <dd className="font-medium text-ink-800 tabular-nums">{moneyExact(breakdown.gst)}</dd>
                </div>
              )}
            </dl>
            <div
              className={cn(
                "mt-2 flex items-center justify-between gap-3 rounded-xl px-3.5 py-2.5 text-white",
                paidUp ? "bg-gradient-to-br from-sage-600 to-sage-700 shadow-[0_8px_20px_-10px_rgb(2_122_72/0.6)]" : "bg-gradient-to-br from-brand-600 to-brand-800 shadow-[0_8px_20px_-10px_rgb(229_39_26/0.7)]",
              )}
            >
              <div className="min-w-0 leading-tight">
                <p className="text-[9.5px] font-bold tracking-[0.16em] whitespace-nowrap text-white/75 uppercase">{paidUp ? "Paid in full" : isPo ? "PO total" : "Total due"}</p>
                <p className="text-[10.5px] whitespace-nowrap text-white/70">NZD · incl. GST</p>
              </div>
              <p className="font-display text-[21px] leading-none font-bold tracking-[-0.02em] whitespace-nowrap tabular-nums">{moneyExact(breakdown.total)}</p>
            </div>
          </div>
        </section>
      </div>

      {/* Footer strip */}
      <footer className="flex items-center justify-between gap-3 border-t border-dashed border-slate-200 bg-slate-50/70 px-4 py-2 text-[10px] text-ink-400 @sm:px-5 @xl:px-7">
        <span className="truncate">{isPo ? `Purchase order · ${ISSUER.legalName}` : "Thank you for your business"}</span>
        <span className="shrink-0 font-mono">GST {ISSUER.gstNo}</span>
      </footer>
    </article>
  );
}

/**
 * Generate invoice — review screen: the invoice exactly as the customer will
 * get it, beside the amount due and what happens next.
 */
export function InvoicePreview({
  order: o,
  breakdown,
  invoiceNo,
  dueDays,
  comment,
  onComment,
}: {
  order: Order;
  breakdown: PriceBreakdown;
  invoiceNo: string;
  /** Payment terms in days (the standard terms; not chosen here). */
  dueDays: number;
  comment: string;
  onComment: (v: string) => void;
}) {
  const [issuedAt] = useState(() => new Date().toISOString());
  const dueAt = invoiceDueAt(issuedAt, dueDays);
  // Sized by the space it's given, not the screen: it sits full width on the Generate invoice page
  // but inside a narrow step panel on the order page. Side by side only when the invoice keeps ~500px;
  // otherwise the invoice goes on top and the summary cards tile underneath it.
  return (
    <div className="@container">
    <div className="grid grid-cols-1 gap-5 @4xl:grid-cols-[minmax(0,1fr)_300px] @6xl:grid-cols-[minmax(0,1fr)_360px]">
      <TaxInvoice order={o} breakdown={breakdown} invoiceNo={invoiceNo} issuedAt={issuedAt} dueAt={dueAt} status={{ label: "Draft", tone: "draft" }} />

      <aside className="grid grid-cols-1 content-start gap-4 @xl:grid-cols-2 @4xl:grid-cols-1">
        <div className="rounded-2xl bg-brand-700 p-5 text-white shadow-[0_12px_30px_-12px_rgb(229_39_26/0.6)]">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-white/70 uppercase">Amount due</p>
          <p className="mt-1 text-[28px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{moneyExact(breakdown.total)}</p>
          <p className="mt-2 text-[12.5px] text-white/80">
            Incl. {moneyExact(breakdown.gst)} GST
          </p>
          <p className="mt-3 flex items-center gap-1.5 border-t border-white/15 pt-3 text-[12.5px] text-white/90">
            <Clock3 className="size-3.5" /> Due {date(dueAt)}
          </p>
        </div>

        <ol className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-[13px]">
          {[
            { icon: <Send />, k: "Sent to", v: `${o.customer.contact} · ${o.customer.email}` },
            { icon: <BookCheck />, k: "Ledger", v: `Posted as ${invoiceNo}` },
            { icon: <ReceiptText />, k: "Order moves to", v: "Awaiting payment" },
          ].map((s) => (
            <li key={s.k} className="flex gap-3">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-ink-600 [&_svg]:size-3.5">{s.icon}</span>
              <span className="min-w-0">
                <span className="block text-[11.5px] text-ink-400">{s.k}</span>
                <span className="block break-words font-medium text-ink-800">{s.v}</span>
              </span>
            </li>
          ))}
        </ol>

        <div className="@xl:col-span-2 @4xl:col-span-1">
          <Field label="Note (optional)" hint="Recorded in the audit trail with your name and the time.">
            <Textarea value={comment} onChange={(e) => onComment(e.target.value)} placeholder="Anything the team should know?" rows={3} />
          </Field>
        </div>
        <p className="flex items-start gap-2 text-[12px] text-ink-400 @xl:col-span-2 @4xl:col-span-1">
          <Mail className="mt-0.5 size-3.5 shrink-0" /> The customer gets this invoice by email as soon as you confirm.
        </p>
      </aside>
    </div>
    </div>
  );
}
