"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowRight, BadgeCheck, CircleCheck, Lock } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { Button } from "@/components/ui/FormControls";
import { ClearPaymentReview } from "@/components/domain/ClearPaymentReview";
import { NoAccess } from "./NoAccess";
import { can } from "@/domain/permissions";
import { canRun } from "@/domain/workflow";
import { vehicleName } from "@/domain/selectors";
import { moneyExact } from "@/lib/format";
import { CreatedMeta } from "@/components/domain/CreatedMeta";

/**
 * Finance › Clear payment on its own page (it's too big for a modal): the
 * checks against the invoice, the "funds are in the bank" confirmation and a
 * note, then one button — the ledger is updated and the order moves on by
 * itself (highest risk → the Checker; the rest → ready for release).
 */
export function ClearPaymentPage() {
  const { id } = useParams<{ id: string }>();
  const { db, user, actor, run } = useWorkspace();
  const router = usePortalRouter();
  const [fundsChecked, setFundsChecked] = useState(false);
  const [note, setNote] = useState("");
  const [done, setDone] = useState<{ total: number; invoiceNo: string; toChecker: boolean } | null>(null);
  if (!db || !user || !actor) return null;
  const o = db.orders.find((x) => x.id === id);
  if (!o || !can(user.role, "queue.view")) return <NoAccess />;

  const backHref = `/queue/${o.id}`;
  const received = Math.round((o.invoice?.payments ?? []).reduce((s, p) => s + p.amount, 0) * 100) / 100;

  // Cleared: confirm on the page, with where the order went and what's next.
  if (done) {
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="mx-auto w-full max-w-xl">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-center shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
          <div className="px-6 pt-10 pb-8 sm:px-10">
            <motion.span
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.1 }}
              className="mx-auto flex size-16 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-8 ring-sage-50/60"
            >
              <CircleCheck className="size-8" />
            </motion.span>
            <h2 className="mt-5 text-[22px] font-semibold tracking-[-0.02em] text-ink-900">Payment cleared</h2>
            <p className="mt-1 font-mono text-[14px] font-medium text-brand-700">{done.invoiceNo}</p>
            <dl className="mx-auto mt-6 max-w-sm divide-y divide-slate-100 rounded-xl border border-slate-200 text-left text-[13.5px]">
              {[
                ["Order", `${o.id} · ${vehicleName(o)}`],
                ["Cleared", moneyExact(done.total)],
                ["Ledger", "Updated"],
                ["Order moved to", done.toChecker ? "Under clearance — with the Checker (highest risk)" : "Ready for release"],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
                  <dt className="shrink-0 text-ink-400">{k}</dt>
                  <dd className="min-w-0 truncate text-right text-ink-800">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <footer className="flex flex-col-reverse items-center justify-center gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:flex-row">
            <Button variant="secondary" size="lg" onClick={() => router.push("/queue?group=clear")}>
              Next payment
            </Button>
            <Button size="lg" rightIcon={<ArrowRight />} onClick={() => router.push(`/orders/${o.id}`)}>
              Open {o.id}
            </Button>
          </footer>
        </section>
      </motion.div>
    );
  }

  const blocked = canRun(db, actor, "clear_payment", o);
  if (blocked) {
    return (
      <div className="mx-auto w-full max-w-xl">
        <BackLink href={backHref}>{o.id}</BackLink>
        <div className={cn(cardSurface, cardPadding, "flex items-start gap-3 hover:translate-y-0")}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-ink-500">
            <Lock className="size-4" />
          </span>
          <div>
            <p className="text-[14px] font-semibold text-ink-900">The payment can&apos;t be cleared now</p>
            <p className="mt-0.5 text-[13px] text-ink-500">{o.paymentStatus === "cleared" ? "This payment is already cleared." : blocked}</p>
            <Link href={backHref} className="mt-3 inline-flex text-[13px] font-semibold text-brand-600 hover:text-brand-700">
              Back to {o.id}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  function clear() {
    const invoiceNo = o!.invoice?.invoiceNo ?? "";
    if (run("clear_payment", o!.id, { reason: note.trim() || undefined })) setDone({ total: received, invoiceNo, toChecker: !!o!.highRisk });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="mx-auto w-full max-w-5xl">
      <BackLink href={backHref}>{o.id}</BackLink>
      <div className="mb-6 flex min-w-0 items-center gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-brand">
          <BadgeCheck className="size-[22px]" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">Clear payment</h2>
          <p className="mt-0.5 truncate text-[13.5px] text-ink-500">
            <span className="font-medium text-ink-700">{o.id}</span> · {vehicleName(o)} · {o.customer.name}
            {o.invoice?.invoiceNo ? ` · ${o.invoice.invoiceNo}` : ""}
          </p>
          <CreatedMeta db={db} order={o} className="mt-1.5" />
        </div>
      </div>

      <ClearPaymentReview db={db} order={o} fundsChecked={fundsChecked} onFundsChecked={setFundsChecked} note={note} onNote={setNote} />

      {/* Action bar */}
      <div className="sticky bottom-4 z-10 mt-6">
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white/95 px-5 py-4 shadow-[0_12px_32px_-16px_rgb(16_24_40/0.25)] backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-ink-600">
            <span className="font-semibold text-ink-900 tabular-nums">{moneyExact(received)}</span> received ·{" "}
            {o.highRisk ? "goes to the Checker for release clearance (highest risk)" : "then ready for release"}
            {!fundsChecked && <span className="block text-[12px] text-amber-700 sm:inline sm:before:content-['_·_']">Confirm the funds are in the bank first</span>}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => router.push(backHref)}>
              Cancel
            </Button>
            <Button size="lg" variant="success" leftIcon={<BadgeCheck />} disabled={!fundsChecked} onClick={clear}>
              Clear payment
            </Button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
