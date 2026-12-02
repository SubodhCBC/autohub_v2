"use client";

import { useState, type ReactNode } from "react";
import { Mail, ReceiptText, Send, BookCheck, Clock3 } from "lucide-react";
import { cn } from "@/lib/cn";
import { LogoMark } from "@/components/layout/Logo";
import { Field, Textarea } from "@/components/ui/FormControls";
import { ISSUER, invoiceDueAt } from "@/domain/pricing";
import { vehicleName } from "@/domain/selectors";
import { date, moneyExact } from "@/lib/format";
import type { Order, PriceBreakdown, PriceLine } from "@/types/domain";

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

const KIND_NOTE: Record<PriceLine["kind"], string> = {
  vehicle: "Vehicle",
  charge: "Shipping, compliance & delivery",
  adjustment: "Adjustment",
};

function Meta({ label, children, accent }: { label: string; children: ReactNode; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-end gap-3">
      <dt className="text-ink-400">{label}</dt>
      <dd className={cn("min-w-[118px] text-right font-mono text-[12px] font-semibold", accent ? "text-brand-600" : "text-ink-900")}>{children}</dd>
    </div>
  );
}

/**
 * The tax invoice as the customer receives it: issuer, invoice facts, billed-to
 * and vehicle, every line from the PO, totals, and how to pay (bank details and
 * the payment reference Finance matches the transfer against).
 * Used for the Generate invoice preview and to view the issued invoice.
 */
export function TaxInvoice({
  order: o,
  breakdown,
  invoiceNo,
  issuedAt,
  dueAt,
  status,
  paid = 0,
}: {
  order: Order;
  breakdown: PriceBreakdown;
  invoiceNo: string;
  issuedAt: string;
  dueAt: string;
  status: InvoiceStatus;
  /** Payments received so far (issued invoices). */
  paid?: number;
}) {
  const reference = o.billing?.po?.number ?? o.id;
  const balance = Math.max(0, Math.round((breakdown.total - paid) * 100) / 100);
  const gstPct = Math.round(breakdown.gstRate * 100);
  return (
    <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-[13px] text-ink-700 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_12px_32px_-16px_rgb(16_24_40/0.12)]">
      <div className="h-1 bg-brand-600" />
      <div className="space-y-7 px-6 py-7 sm:px-9">
        {/* Issuer · invoice facts */}
        <header className="flex flex-col gap-6 border-b border-slate-100 pb-7 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <LogoMark className="size-10" />
              <div>
                <p className="text-[19px] leading-none font-extrabold tracking-[-0.02em] text-ink-900 uppercase">{ISSUER.brand}</p>
                <p className="mt-1 text-[10px] font-semibold tracking-[0.16em] text-ink-400 uppercase">{ISSUER.tagline}</p>
              </div>
            </div>
            <div className="mt-4 space-y-0.5 text-[12px] leading-relaxed text-ink-500">
              <p className="font-medium text-ink-700">{ISSUER.legalName}</p>
              <p>{ISSUER.address}</p>
              <p>
                NZBN: {ISSUER.nzbn} · GST No: {ISSUER.gstNo}
              </p>
              <p>
                {ISSUER.email} · {ISSUER.phone}
              </p>
            </div>
          </div>
          <div className="shrink-0 sm:text-right">
            <h2 className="text-[26px] leading-none font-extrabold tracking-[-0.02em] text-ink-900 uppercase">Tax invoice</h2>
            <dl className="mt-4 space-y-1 text-[12px]">
              <Meta label="Invoice number">{invoiceNo}</Meta>
              <Meta label="Date issued">{date(issuedAt)}</Meta>
              <Meta label="Payment due">{date(dueAt)}</Meta>
              <Meta label="Payment reference" accent>
                {reference}
              </Meta>
            </dl>
            <StatusPill status={status} className="mt-4" />
          </div>
        </header>

        {/* Billed to · vehicle & procurement */}
        <section className="grid grid-cols-1 gap-6 rounded-2xl bg-slate-50/80 p-5 ring-1 ring-slate-200/70 ring-inset sm:grid-cols-2">
          <div className="min-w-0">
            {(() => {
              // Billed to the document consignee when one is set, else the buyer.
              const r = o.record ?? {};
              const name = r["DOCUMENT CONSIGNEE NAME"] || o.customer.name;
              const address = r["DOCUMENT CONSIGNEE ADDRESS"] || o.customer.address || o.customer.region;
              const email = r["DOCUMENT CONSIGNEE EMAIL"] || o.customer.email;
              const phone = r["DOCUMENT CONSIGNEE PHONE NUMBER"] || o.customer.phone;
              const code = r["DOCUMENT CONSIGNEE CD"];
              return (
                <>
                  <p className="text-[10.5px] font-semibold tracking-[0.12em] text-ink-400 uppercase">Billed to (consignee)</p>
                  <p className="mt-2 text-[15px] font-bold text-ink-900">
                    {name}
                    {code && <span className="ml-1.5 font-mono text-[11px] font-medium text-ink-400">#{code}{r["DOCUMENT CONSIGNEE BRANCH NO"] ? `-${r["DOCUMENT CONSIGNEE BRANCH NO"]}` : ""}</span>}
                  </p>
                  {name === o.customer.name && <p className="text-ink-600">Attention: {o.customer.contact}</p>}
                  <p className="text-ink-600">{address}</p>
                  <p className="text-ink-600">
                    {email}
                    {phone ? ` · ${phone}` : ""}
                  </p>
                </>
              );
            })()}
          </div>
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold tracking-[0.12em] text-ink-400 uppercase">Vehicle & procurement details</p>
            <p className="mt-2 text-[15px] font-bold text-ink-900">{vehicleName(o)}</p>
            <p className="text-ink-600">
              Chassis / VIN: <span className="font-mono font-semibold text-ink-800">{o.vehicle.vin}</span>
            </p>
            <p className="text-ink-600">
              Purchase order: <span className="font-semibold text-ink-800">{reference}</span> · Order {o.id}
            </p>
            <p className="text-ink-600">
              {o.voyage.vessel} {o.voyage.voyageNo} · {o.voyage.originPort} → {o.voyage.destinationPort}
            </p>
            {o.record?.["DOCUMENT SHIPPER NAME"] && (
              <p className="text-ink-600">
                Shipper: <span className="font-semibold text-ink-800">{o.record["DOCUMENT SHIPPER NAME"]}</span>
                {o.record["DOCUMENT SHIPPER CD"] && <span className="ml-1 font-mono text-[11px] text-ink-400">#{o.record["DOCUMENT SHIPPER CD"]}</span>}
              </p>
            )}
          </div>
        </section>

        {/* Lines */}
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[520px]">
            <thead>
              <tr className="border-b border-slate-200 text-[10.5px] font-semibold tracking-[0.1em] text-ink-400 uppercase">
                <th className="px-1 py-3 text-left font-semibold">Item / description</th>
                <th className="px-3 py-3 text-left font-semibold">Code</th>
                <th className="px-3 py-3 text-center font-semibold">Qty</th>
                <th className="px-3 py-3 text-right font-semibold">Unit price</th>
                <th className="px-1 py-3 text-right font-semibold">Amount (NZD)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {breakdown.lines.map((l) => (
                <tr key={l.code}>
                  <td className="px-1 py-3.5">
                    <p className="font-semibold text-ink-900">{l.label}</p>
                    <p className="text-[11.5px] text-ink-400">{KIND_NOTE[l.kind]}</p>
                  </td>
                  <td className="px-3 py-3.5 font-mono text-[12px] text-ink-500">{l.code}</td>
                  <td className="px-3 py-3.5 text-center font-semibold text-ink-800 tabular-nums">1</td>
                  <td className="px-3 py-3.5 text-right text-ink-700 tabular-nums">{moneyExact(l.amount)}</td>
                  <td className={cn("px-1 py-3.5 text-right font-semibold tabular-nums", l.amount < 0 ? "text-sage-700" : "text-ink-900")}>{moneyExact(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Terms · totals */}
        <section className="flex flex-col gap-6 border-t border-slate-200 pt-6 sm:flex-row sm:justify-between">
          <div className="max-w-sm">
            <p className="font-semibold text-ink-800">Terms of trade</p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink-500">
              Payment due by {date(dueAt)}. Quote the payment reference on your transfer so it can be matched. The vehicle is released once the full amount has cleared.
            </p>
          </div>
          <dl className="w-full space-y-2 sm:w-72">
            <div className="flex justify-between">
              <dt className="text-ink-500">Subtotal (excl. GST)</dt>
              <dd className="font-semibold text-ink-800 tabular-nums">{moneyExact(breakdown.subtotal)}</dd>
            </div>
            {gstPct > 0 && (
              <div className="flex justify-between">
                <dt className="text-ink-500">GST ({gstPct}%)</dt>
                <dd className="font-semibold text-ink-800 tabular-nums">{moneyExact(breakdown.gst)}</dd>
              </div>
            )}
            {paid > 0 && (
              <>
                <div className="flex justify-between border-t border-slate-100 pt-2">
                  <dt className="text-ink-500">Total (incl. GST)</dt>
                  <dd className="font-semibold text-ink-800 tabular-nums">{moneyExact(breakdown.total)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-ink-500">Paid</dt>
                  <dd className="font-semibold text-sage-700 tabular-nums">−{moneyExact(paid)}</dd>
                </div>
              </>
            )}
            <div className="flex items-baseline justify-between gap-3 border-t-2 border-ink-900 pt-3">
              <dt className="text-[14px] font-extrabold text-ink-900">{paid > 0 ? "Balance due" : "Total amount due"}</dt>
              <dd className={cn("text-[20px] font-extrabold tracking-[-0.02em] tabular-nums", balance > 0 ? "text-brand-600" : "text-sage-700")}>{moneyExact(balance)}</dd>
            </div>
          </dl>
        </section>

      </div>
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
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
      <TaxInvoice order={o} breakdown={breakdown} invoiceNo={invoiceNo} issuedAt={issuedAt} dueAt={dueAt} status={{ label: "Draft", tone: "draft" }} />

      <aside className="flex flex-col gap-4">
        <div className="rounded-2xl bg-brand-700 p-5 text-white shadow-[0_12px_30px_-12px_rgb(229_39_26/0.6)]">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-white/70 uppercase">Amount due</p>
          <p className="mt-1 text-[28px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{moneyExact(breakdown.total)}</p>
          <p className="mt-2 text-[12.5px] text-white/80">
            {breakdown.lines.length} {breakdown.lines.length === 1 ? "line" : "lines"} · incl. {moneyExact(breakdown.gst)} GST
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

        <Field label="Note (optional)" hint="Recorded in the audit trail with your name and the time.">
          <Textarea value={comment} onChange={(e) => onComment(e.target.value)} placeholder="Anything the team should know?" rows={3} />
        </Field>
        <p className="flex items-start gap-2 text-[12px] text-ink-400">
          <Mail className="mt-0.5 size-3.5 shrink-0" /> The customer gets this invoice by email as soon as you confirm.
        </p>
      </aside>
    </div>
  );
}
