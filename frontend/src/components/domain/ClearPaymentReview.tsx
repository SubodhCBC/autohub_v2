"use client";

import type { ReactNode } from "react";
import { AlertTriangle, BadgeCheck, BellRing, BookCheck, Check, CircleCheck, Mail, ReceiptText, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { Field, Textarea } from "@/components/ui/FormControls";
import { quotesPo } from "@/domain/pricing";
import { userName, vehicleName } from "@/domain/selectors";
import { blockingExceptions } from "@/domain/workflow";
import { date, dateTime, moneyExact } from "@/lib/format";
import { StatusPill } from "./TaxInvoice";
import type { Database, Order } from "@/types/domain";

type Check = { ok: boolean; warn?: boolean; title: string; detail: string };

function CheckRow({ c }: { c: Check }) {
  const tone = c.ok ? "bg-sage-100 text-sage-700 ring-sage-200" : c.warn ? "bg-amber-100 text-amber-700 ring-amber-200" : "bg-red-100 text-red-700 ring-red-200";
  return (
    <li className="flex items-start gap-3 py-2.5">
      <span className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ring-1 ring-inset [&_svg]:size-3.5", tone)}>{c.ok ? <Check strokeWidth={3} /> : <AlertTriangle />}</span>
      <span className="min-w-0 text-[13px]">
        <span className="block font-semibold text-ink-900">{c.title}</span>
        <span className="block text-ink-500">{c.detail}</span>
      </span>
    </li>
  );
}

function Step({ icon, k, v }: { icon: ReactNode; k: string; v: string }) {
  return (
    <li className="flex gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-ink-600 [&_svg]:size-3.5">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[11.5px] text-ink-400">{k}</span>
        <span className="block font-medium break-words text-ink-800">{v}</span>
      </span>
    </li>
  );
}

/**
 * Clear payment — review screen. Finance verifies the money before it's
 * cleared: the payments against the invoice, automatic checks, the ledger
 * entry that will be posted, and a sign-off that the funds are in the bank.
 */
export function ClearPaymentReview({
  db,
  order: o,
  fundsChecked,
  onFundsChecked,
  note,
  onNote,
}: {
  db: Database;
  order: Order;
  fundsChecked: boolean;
  onFundsChecked: (v: boolean) => void;
  note: string;
  onNote: (v: string) => void;
}) {
  const inv = o.invoice;
  const total = inv?.total ?? 0;
  const payments = inv?.payments ?? [];
  const received = Math.round(payments.reduce((s, p) => s + p.amount, 0) * 100) / 100;
  const poRef = o.billing?.po?.number ?? o.id;
  const quotes = (ref: string) => quotesPo(ref, poRef);
  const unmatched = payments.filter((p) => !quotes(p.reference));
  const blockers = blockingExceptions(db, o.id).filter((e) => e.ownerRole === "finance");
  const openFinance = db.exceptions.filter((e) => e.orderId === o.id && e.status === "open" && e.ownerRole === "finance" && !e.blocking);

  const checks: Check[] = [
    {
      ok: Math.abs(received - total) < 0.005,
      title: Math.abs(received - total) < 0.005 ? "Paid in full" : "Amount doesn't match",
      detail: `${moneyExact(received)} received against ${moneyExact(total)} invoiced`,
    },
    {
      ok: unmatched.length === 0,
      warn: true,
      title: unmatched.length === 0 ? `${payments.length === 1 ? "Reference quotes" : "References quote"} ${poRef}` : payments.length === 1 ? `Reference doesn't quote ${poRef}` : `${unmatched.length} of ${payments.length} references don't quote ${poRef}`,
      detail: unmatched.length === 0 ? "Every payment can be matched to this invoice" : `Check the remittance for ${unmatched.map((p) => p.reference).join(", ")}`,
    },
    {
      ok: blockers.length === 0,
      title: blockers.length === 0 ? "No blocking payment exceptions" : "Blocking payment exception open",
      detail: blockers.length === 0 ? (openFinance.length ? `${openFinance.length} open query, not blocking` : "Nothing open for Finance on this order") : blockers.map((b) => b.reason).join(" · "),
    },
    {
      ok: !!inv?.invoiceNo,
      title: "Invoice issued",
      detail: inv?.invoiceNo ? `${inv.invoiceNo}${inv.postedAt ? ` · ${date(inv.postedAt)}` : ""}${inv.postedBy ? ` · ${userName(db, inv.postedBy)}` : ""}` : "No invoice on this order",
    },
  ];
  const passed = checks.filter((c) => c.ok).length;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
      {/* What came in */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_12px_32px_-16px_rgb(16_24_40/0.12)]">
        <div className="h-1 bg-sage-500" />
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-sage-50 text-sage-600 ring-1 ring-sage-100 ring-inset">
              <ReceiptText className="size-[18px]" />
            </span>
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold tracking-[0.14em] text-ink-400 uppercase">Tax invoice</p>
              <p className="truncate font-mono text-[15px] font-bold text-ink-900">{inv?.invoiceNo ?? "—"}</p>
            </div>
          </div>
          <StatusPill status={{ label: "Payment received", tone: "success" }} />
        </header>

        <div className="space-y-4 px-5 py-4 text-[13px]">
          <div>
            {/* Billed to the document consignee when one is set (as on the invoice), else the buyer. */}
            <p className="font-bold text-ink-900">{o.record?.["DOCUMENT CONSIGNEE NAME"] || o.customer.name}</p>
            <p className="text-ink-500">
              {vehicleName(o)} · <span className="font-mono text-[12px]">{o.vehicle.vin}</span>
            </p>
          </div>

          <div className="rounded-xl bg-sage-50 p-4 ring-1 ring-sage-200/70 ring-inset">
            <p className="text-[10.5px] font-semibold tracking-[0.12em] text-ink-400 uppercase">Received</p>
            <p className="mt-1 text-[28px] leading-none font-extrabold tracking-[-0.02em] text-sage-700 tabular-nums">{moneyExact(received)}</p>
            <p className="mt-1.5 text-[12px] text-ink-500">
              of {moneyExact(total)} incl. GST · balance {moneyExact(inv?.balance ?? 0)}
            </p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200/70">
              <span className="block h-full rounded-full bg-sage-500" style={{ width: `${total ? Math.min(100, (received / total) * 100) : 0}%` }} />
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-[10.5px] font-semibold tracking-[0.12em] text-ink-400 uppercase">
              Payments · {payments.length}
            </p>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
              {payments.map((p, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-mono text-[12px] font-semibold text-ink-800">{p.reference}</span>
                      {quotes(p.reference) ? (
                        <CircleCheck className="size-3.5 shrink-0 text-sage-600" aria-label="Quotes the PO" />
                      ) : (
                        <AlertTriangle className="size-3.5 shrink-0 text-amber-600" aria-label="Doesn't quote the PO" />
                      )}
                    </span>
                    <span className="block truncate text-[11.5px] text-ink-400">
                      {userName(db, p.by)} · {dateTime(p.at)}
                      {p.note ? ` · ${p.note}` : ""}
                    </span>
                  </span>
                  <span className="shrink-0 font-semibold text-sage-700 tabular-nums">{moneyExact(p.amount)}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* The ledger entry clearing posts */}
          <div className="rounded-xl border border-slate-200">
            <p className="flex items-center gap-1.5 border-b border-slate-100 px-3.5 py-2.5 text-[10.5px] font-semibold tracking-[0.12em] text-ink-400 uppercase">
              <BookCheck className="size-3.5" /> Ledger entry on clear
            </p>
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-[10.5px] text-ink-400">
                  <th className="px-3.5 pt-2 text-left font-medium">Account</th>
                  <th className="px-3.5 pt-2 text-right font-medium">Debit</th>
                  <th className="px-3.5 pt-2 text-right font-medium">Credit</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="px-3.5 py-1.5 text-ink-800">Bank</td>
                  <td className="px-3.5 py-1.5 text-right font-semibold text-ink-900 tabular-nums">{moneyExact(received)}</td>
                  <td className="px-3.5 py-1.5 text-right text-ink-300">—</td>
                </tr>
                <tr className="border-t border-slate-100">
                  <td className="px-3.5 py-1.5 pb-2.5 text-ink-800">
                    Accounts receivable
                    <span className="block text-[11px] text-ink-400">{o.customer.name}</span>
                  </td>
                  <td className="px-3.5 py-1.5 pb-2.5 text-right text-ink-300">—</td>
                  <td className="px-3.5 py-1.5 pb-2.5 text-right font-semibold text-ink-900 tabular-nums">{moneyExact(received)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Verify and clear */}
      <section className="flex flex-col gap-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[14px] font-bold text-ink-900">
              <ShieldCheck className="size-[18px] text-sage-600" /> Verification
            </p>
            <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset", passed === checks.length ? "bg-sage-50 text-sage-700 ring-sage-200" : "bg-amber-50 text-amber-700 ring-amber-200")}>
              {passed} of {checks.length} checks passed
            </span>
          </div>
          <ul className="mt-2 divide-y divide-slate-100">
            {checks.map((c) => (
              <CheckRow key={c.title} c={c} />
            ))}
          </ul>

          <label
            className={cn(
              "mt-3 flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-colors",
              fundsChecked ? "border-sage-300 bg-sage-50/70" : "border-slate-200 bg-slate-50/60 hover:border-slate-300",
            )}
          >
            <input type="checkbox" checked={fundsChecked} onChange={(e) => onFundsChecked(e.target.checked)} className="peer sr-only" />
            <span
              aria-hidden
              className={cn(
                "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md ring-1 transition-colors ring-inset peer-focus-visible:ring-2 peer-focus-visible:ring-brand-400",
                fundsChecked ? "bg-sage-600 text-white ring-sage-600" : "bg-white ring-slate-300",
              )}
            >
              {fundsChecked && <Check className="size-3.5" strokeWidth={3} />}
            </span>
            <span className="text-[13px]">
              <span className="block font-semibold text-ink-900">I&apos;ve confirmed the funds are in the bank account</span>
              <span className="block text-ink-500">
                {moneyExact(received)} seen in the bank account. Recorded with your name and the time.
              </span>
            </span>
          </label>
        </div>

        <ol className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-[13px]">
          <Step icon={<BookCheck />} k="Ledger" v={`Receivable cleared · ${moneyExact(received)}`} />
          <Step icon={<BellRing />} k={o.highRisk ? "Checker" : "Employee team"} v={o.highRisk ? "Release clearance (highest risk)" : "Told it's ready for release"} />
          <Step icon={<Mail />} k="Customer" v={`Paid-in-full receipt to ${o.customer.email}`} />
          <Step icon={<BadgeCheck />} k="Order moves to" v={o.highRisk ? "Under clearance" : "Ready for release"} />
        </ol>

        <Field label="Note (optional)" hint="Recorded in the audit trail with your name and the time.">
          <Textarea rows={2} value={note} onChange={(e) => onNote(e.target.value)} placeholder="e.g. Matched on the bank statement of 1 Dec" />
        </Field>
      </section>
    </div>
  );
}
