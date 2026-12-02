"use client";

import { AlertTriangle, Check, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { userName } from "@/domain/selectors";
import { blockingExceptions } from "@/domain/workflow";
import { date, moneyExact } from "@/lib/format";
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

/**
 * Verification — the automatic checks against the invoice and Finance's
 * sign-off that the funds are in the bank. Shared by Clear payment and Record
 * payment (where `incoming` is the payment being recorded now, not yet saved).
 */
export function PaymentVerification({
  db,
  order: o,
  incoming,
  fundsChecked,
  onFundsChecked,
}: {
  db: Database;
  order: Order;
  incoming?: { amount: number; reference: string };
  fundsChecked: boolean;
  onFundsChecked: (v: boolean) => void;
}) {
  const inv = o.invoice;
  const total = inv?.total ?? 0;
  const payments = [...(inv?.payments ?? []).map((p) => ({ amount: p.amount, reference: p.reference })), ...(incoming && incoming.amount > 0 ? [incoming] : [])];
  const received = Math.round(payments.reduce((s, p) => s + p.amount, 0) * 100) / 100;
  const blockers = blockingExceptions(db, o.id).filter((e) => e.ownerRole === "finance");
  const openFinance = db.exceptions.filter((e) => e.orderId === o.id && e.status === "open" && e.ownerRole === "finance" && !e.blocking);
  const paidUp = Math.abs(received - total) < 0.005;

  const checks: Check[] = [
    { ok: paidUp, title: paidUp ? "Paid in full" : "Amount doesn't match", detail: `${moneyExact(received)} received against ${moneyExact(total)} invoiced` },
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
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[14px] font-bold text-ink-900">
          <ShieldCheck className="size-[18px] text-sage-600" /> Verification
        </p>
        <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset", passed === checks.length ? "bg-sage-50 text-sage-700 ring-sage-200" : "bg-amber-50 text-amber-700 ring-amber-200")}>
          {passed} of {checks.length} checks passed
        </span>
      </div>
      <ul className="mt-2 grid grid-cols-1 divide-slate-100 sm:grid-cols-2 sm:gap-x-6">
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
          <span className="block text-ink-500">{moneyExact(received)} seen in the bank account. Recorded with your name and the time.</span>
        </span>
      </label>
    </div>
  );
}
