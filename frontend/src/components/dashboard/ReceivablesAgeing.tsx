"use client";

import Link from "@/components/layout/PortalLink";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useNow } from "@/hooks/useWorkspace";
import { money } from "@/lib/format";
import type { Database } from "@/types/domain";

const BUCKETS = [
  { label: "0–7 days", min: 0, max: 7, bar: "bg-sage-500" },
  { label: "8–14 days", min: 8, max: 14, bar: "bg-amber-400" },
  { label: "15–30 days", min: 15, max: 30, bar: "bg-orange-500" },
  { label: "30+ days", min: 31, max: Infinity, bar: "bg-red-500" },
] as const;

/** Open receivables in the interim ledger, by days since the invoice was posted. */
export function ReceivablesAgeing({ db }: { db: Database }) {
  const now = useNow();
  const open = db.orders.filter((o) => o.invoice?.postedAt && (o.paymentStatus === "awaiting" || o.paymentStatus === "held"));
  const rows = BUCKETS.map((b) => {
    const inBucket = open.filter((o) => {
      const days = Math.floor((now - Date.parse(o.invoice!.postedAt!)) / 86_400_000);
      return days >= b.min && days <= b.max;
    });
    return { ...b, count: inBucket.length, amount: inBucket.reduce((s, o) => s + (o.invoice?.balance ?? 0), 0) };
  });
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const held = open.filter((o) => o.paymentStatus === "held").reduce((s, o) => s + (o.invoice?.balance ?? 0), 0);

  return (
    <section className={cn(cardSurface, cardPadding, "mt-5")}>
      <div className="mb-5 flex items-center justify-between gap-3">
        <div>
          <h3 className="text-section-title">Receivables ageing</h3>
          <p className="text-figure mt-2 text-[24px]">{money(total)}</p>
        </div>
        <Link href="/queue?group=payment" className="group flex items-center gap-1 text-[13px] font-semibold text-brand-600 hover:text-brand-700">
          Awaiting payment <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>

      {/* Stacked bar — one whole, split by age */}
      <div className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Receivables by age">
        {rows.map(
          (r, i) =>
            r.amount > 0 && (
              <motion.span
                key={r.label}
                className={cn("h-full", r.bar)}
                initial={{ width: 0 }}
                animate={{ width: `${(r.amount / Math.max(1, total)) * 100}%` }}
                transition={{ type: "spring", stiffness: 90, damping: 20, delay: i * 0.05 }}
              />
            ),
        )}
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-4 lg:grid-cols-5">
        {rows.map((r) => (
          <div key={r.label} className="rounded-xl bg-slate-50/80 p-3.5">
            <dt className="flex items-center gap-2 text-[12.5px] text-ink-500">
              <span className={cn("size-2 rounded-full", r.bar)} />
              {r.label}
            </dt>
            <dd className="mt-1.5 text-[16px] font-semibold text-ink-900 tabular-nums">{money(r.amount)}</dd>
            <dd className="text-caption">{r.count} invoice{r.count === 1 ? "" : "s"}</dd>
          </div>
        ))}
        <div className="rounded-xl bg-red-50/70 p-3.5">
          <dt className="text-[12.5px] text-red-700">On hold</dt>
          <dd className="mt-1.5 text-[16px] font-semibold text-red-700 tabular-nums">{money(held)}</dd>
          <dd className="text-caption text-red-600/80">Release blocked</dd>
        </div>
      </dl>
    </section>
  );
}
