"use client";

import { AlertTriangle, ArrowRight, BadgeCheck, CalendarClock, CircleCheck, Hash, Landmark, ReceiptText } from "lucide-react";
import { cn } from "@/lib/cn";
import { Field, Input, Textarea } from "@/components/ui/FormControls";
import { ISSUER, invoiceDueAt, quotesPo } from "@/domain/pricing";
import { userName, vehicleName } from "@/domain/selectors";
import { date, dateTime, moneyExact } from "@/lib/format";
import { useNow } from "@/hooks/useWorkspace";
import { StatusPill, type InvoiceStatus } from "./TaxInvoice";
import type { Database, Order } from "@/types/domain";

const DAY = 86_400_000;

/**
 * Record payment — review screen. Left: the invoice being paid (amount due,
 * due date, what has come in so far, and the reference to match). Right: the
 * payment being recorded, with a live view of what's left and where the order
 * goes next.
 */
export function PaymentReview({
  db,
  order: o,
  amount,
  reference,
  onAmount,
  onReference,
  note,
  onNote,
}: {
  db: Database;
  order: Order;
  amount: string;
  reference: string;
  onAmount: (v: string) => void;
  onReference: (v: string) => void;
  note?: string;
  onNote?: (v: string) => void;
}) {
  const now = useNow();
  const inv = o.invoice;
  const total = inv?.total ?? 0;
  const balance = inv?.balance ?? 0;
  const payments = inv?.payments ?? [];
  const paidBefore = payments.reduce((s, p) => s + p.amount, 0);
  const n = Number(amount) || 0;
  const over = n > balance + 0.005;
  const after = Math.max(0, Math.round((balance - n) * 100) / 100);
  const full = n > 0 && !over && after <= 0.005;
  const poRef = o.billing?.po?.number ?? o.id;
  const ref = reference.trim();
  const refMatches = !!ref && quotesPo(ref, poRef);
  const dueAt = inv?.dueAt ?? (inv?.postedAt ? invoiceDueAt(inv.postedAt) : undefined);
  const overdueDays = dueAt ? Math.floor((now - Date.parse(dueAt)) / DAY) : 0;
  const status: InvoiceStatus = paidBefore > 0 ? { label: "Part paid", tone: "warning" } : { label: "Awaiting payment", tone: "warning" };
  const pct = (v: number) => (total > 0 ? Math.min(100, (v / total) * 100) : 0);
  const chips = [
    { label: "Full balance", value: balance },
    ...(balance >= 2 ? [{ label: "Half", value: Math.round((balance / 2) * 100) / 100 }] : []),
  ];

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      {/* The invoice being paid */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_12px_32px_-16px_rgb(16_24_40/0.12)]">
        <div className="h-1 bg-gradient-to-r from-brand-600 via-brand-500 to-brand-700" />
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset">
              <ReceiptText className="size-[18px]" />
            </span>
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold tracking-[0.14em] text-ink-400 uppercase">Tax invoice</p>
              <p className="truncate font-mono text-[15px] font-bold text-ink-900">{inv?.invoiceNo ?? "—"}</p>
            </div>
          </div>
          <StatusPill status={status} />
        </header>

        <div className="space-y-4 px-5 py-4 text-[13px]">
          <div>
            <p className="font-bold text-ink-900">{o.customer.name}</p>
            <p className="text-ink-500">
              {vehicleName(o)} · <span className="font-mono text-[12px]">{o.vehicle.vin}</span>
            </p>
          </div>

          <div className="rounded-xl bg-slate-50/80 p-4 ring-1 ring-slate-200/70 ring-inset">
            <p className="text-[10.5px] font-semibold tracking-[0.12em] text-ink-400 uppercase">Amount due</p>
            <p className="mt-1 text-[28px] leading-none font-extrabold tracking-[-0.02em] text-brand-600 tabular-nums">{moneyExact(balance)}</p>
            <p className="mt-1.5 text-[12px] text-ink-500">
              of {moneyExact(total)} incl. GST{paidBefore > 0 ? ` · ${moneyExact(paidBefore)} received` : ""}
            </p>
            {dueAt && (
              <p className={cn("mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold ring-1 ring-inset", overdueDays > 0 ? "bg-red-50 text-red-700 ring-red-200" : "bg-white text-ink-600 ring-slate-200")}>
                <CalendarClock className="size-3.5" />
                {overdueDays > 0 ? `Overdue by ${overdueDays} ${overdueDays === 1 ? "day" : "days"} · due ${date(dueAt)}` : `Due ${date(dueAt)}`}
              </p>
            )}
          </div>

          <dl className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200 px-3.5 py-3">
              <dt className="text-[10px] font-semibold tracking-[0.12em] text-ink-400 uppercase">Pay into</dt>
              <dd className="mt-1 font-semibold text-ink-900">{ISSUER.bank.name}</dd>
              <dd className="font-mono text-[11.5px] text-ink-500">{ISSUER.bank.account}</dd>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 px-3.5 py-3">
              <dt className="text-[10px] font-semibold tracking-[0.12em] text-ink-400 uppercase">Reference to match</dt>
              <dd className="mt-1 font-mono text-[13px] font-bold text-brand-600">{poRef}</dd>
              <dd className="text-[11.5px] text-ink-500">Quoted on the invoice</dd>
            </div>
          </dl>

          {payments.length > 0 && (
            <div>
              <p className="mb-1.5 text-[10.5px] font-semibold tracking-[0.12em] text-ink-400 uppercase">Received so far</p>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {payments.map((p, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <span className="min-w-0">
                      <span className="block truncate font-mono text-[12px] font-semibold text-ink-800">{p.reference}</span>
                      <span className="block truncate text-[11.5px] text-ink-400">
                        {userName(db, p.by)} · {dateTime(p.at)}
                      </span>
                    </span>
                    <span className="shrink-0 font-semibold text-sage-700 tabular-nums">{moneyExact(p.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* The payment being recorded */}
      <section className="flex flex-col gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <Field label="Amount received (NZD)" required error={over ? `More than the ${moneyExact(balance)} due` : undefined}>
            <div className={cn("flex items-center rounded-xl border bg-white px-4 transition-shadow focus-within:ring-4", over ? "border-red-300 focus-within:ring-red-100" : "border-slate-300 focus-within:border-brand-400 focus-within:ring-brand-100")}>
              <span className="text-[22px] font-semibold text-ink-400">$</span>
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => onAmount(e.target.value.replace(/[^\d.]/g, ""))}
                placeholder="0.00"
                aria-invalid={over || undefined}
                className="h-14 w-full min-w-0 bg-transparent pl-2 text-[26px] font-bold tracking-[-0.02em] text-ink-900 tabular-nums outline-none placeholder:text-ink-300"
              />
              <span className="text-[12px] font-semibold text-ink-400">NZD</span>
            </div>
          </Field>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => onAmount(String(c.value))}
                className={cn(
                  "rounded-full px-3 py-1 text-[12px] font-semibold ring-1 transition-colors ring-inset",
                  Math.abs(n - c.value) < 0.005 ? "bg-brand-600 text-white ring-brand-600" : "bg-white text-ink-700 ring-slate-200 hover:bg-slate-50",
                )}
              >
                {c.label} · {moneyExact(c.value)}
              </button>
            ))}
          </div>

          <div className="mt-5">
            <Field label="Payment reference" required hint={refMatches ? undefined : `Bank or remittance reference — usually quotes ${poRef}.`}>
              <Input leftIcon={<Hash />} value={reference} onChange={(e) => onReference(e.target.value)} placeholder={`e.g. ANZ-TT-554210 ${poRef}`} />
            </Field>
            {ref && (
              <p className={cn("mt-1.5 flex items-center gap-1.5 text-[12px] font-medium", refMatches ? "text-sage-700" : "text-amber-700")}>
                {refMatches ? <CircleCheck className="size-3.5" /> : <AlertTriangle className="size-3.5" />}
                {refMatches ? `Matches ${poRef}` : `Doesn't quote ${poRef} — check the remittance before recording`}
              </p>
            )}
          </div>

          {onNote && (
            <div className="mt-5">
              <Field label="Note (optional)" hint="Kept with the payment and in the audit trail.">
                <Textarea rows={2} value={note ?? ""} onChange={(e) => onNote(e.target.value)} placeholder="e.g. Paid by the dealer's parent company" />
              </Field>
            </div>
          )}
        </div>

        {/* Live outcome */}
        <div className={cn("rounded-2xl border p-5", full ? "border-sage-200 bg-gradient-to-br from-sage-50 to-white" : "border-slate-200 bg-gradient-to-br from-slate-50 to-white")}>
          <div className="flex items-center justify-between text-[12px] font-semibold">
            <span className="text-ink-500">Paid after this payment</span>
            <span className="text-ink-800 tabular-nums">
              {moneyExact(Math.min(total, paidBefore + (over ? 0 : n)))} / {moneyExact(total)}
            </span>
          </div>
          <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-slate-200/70">
            <span className="bg-sage-500" style={{ width: `${pct(paidBefore)}%` }} />
            <span className={cn("transition-[width] duration-300", full ? "bg-sage-400" : "bg-brand-500")} style={{ width: `${over ? 0 : pct(n)}%` }} />
          </div>
          <div className="mt-4 flex items-start gap-3">
            <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset", full ? "bg-sage-100 text-sage-700 ring-sage-200" : "bg-white text-ink-600 ring-slate-200")}>
              {full ? <BadgeCheck className="size-[18px]" /> : <Landmark className="size-[18px]" />}
            </span>
            <div className="min-w-0 text-[13px]">
              <p className="font-bold text-ink-900">{full ? "Paid in full" : n > 0 && !over ? "Part payment" : "Enter the amount received"}</p>
              <p className="text-ink-500">
                {full ? (
                  <>
                    Moves to <span className="font-semibold text-ink-700">Clear payment</span> <ArrowRight className="inline size-3" /> you verify it, then the employee requests the release.
                  </>
                ) : n > 0 && !over ? (
                  <>
                    {moneyExact(after)} stays outstanding on {inv?.invoiceNo ?? poRef}. The order stays in Awaiting payment.
                  </>
                ) : (
                  <>A smaller amount than {moneyExact(balance)} is recorded as a part payment.</>
                )}
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
