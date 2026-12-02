"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowRight, Banknote, CircleCheck, Lock } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { Button } from "@/components/ui/FormControls";
import { PaymentReview } from "@/components/domain/PaymentReview";
import { NoAccess } from "./NoAccess";
import { can } from "@/domain/permissions";
import { canRun } from "@/domain/workflow";
import { vehicleName } from "@/domain/selectors";
import { moneyExact } from "@/lib/format";
import type { PaymentAttachment } from "@/types/domain";
import { CreatedMeta } from "@/components/domain/CreatedMeta";

/**
 * Finance › Record payment (Awaiting payment) on its own page, like Generate
 * invoice and Clear payment: the invoice being paid beside the amount and
 * reference, then one button. Paid in full → the order moves to Clear payment.
 */
export function RecordPaymentPage() {
  const { id } = useParams<{ id: string }>();
  const { db, user, actor, run } = useWorkspace();
  const router = usePortalRouter();
  // Starts at the outstanding balance (the usual case: paid in full), as before.
  const [amount, setAmount] = useState(() => String(db?.orders.find((x) => x.id === id)?.invoice?.balance ?? ""));
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [attachments, setAttachments] = useState<PaymentAttachment[]>([]);
  const [done, setDone] = useState<{ amount: number; reference: string; balance: number } | null>(null);
  if (!db || !user || !actor) return null;
  const o = db.orders.find((x) => x.id === id);
  if (!o || !can(user.role, "queue.view")) return <NoAccess />;

  const backHref = `/queue/${o.id}`;
  const balance = o.invoice?.balance ?? 0;

  // Recorded: confirm on the page, with what's next.
  if (done) {
    const full = done.balance <= 0.005;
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
            <h2 className="mt-5 text-[22px] font-semibold tracking-[-0.02em] text-ink-900">{full ? "Payment received in full" : "Part payment recorded"}</h2>
            <p className="mt-1 font-mono text-[14px] font-medium text-brand-700">{done.reference}</p>
            <dl className="mx-auto mt-6 max-w-sm divide-y divide-slate-100 rounded-xl border border-slate-200 text-left text-[13.5px]">
              {[
                ["Order", `${o.id} · ${vehicleName(o)}`],
                ["Recorded", moneyExact(done.amount)],
                ["Balance", moneyExact(done.balance)],
                ["Next step", full ? "Clear payment — verify it and clear it" : "Stays in Awaiting payment"],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
                  <dt className="shrink-0 text-ink-400">{k}</dt>
                  <dd className="min-w-0 truncate text-right text-ink-800">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <footer className="flex flex-col-reverse items-center justify-center gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:flex-row">
            <Button variant="secondary" size="lg" onClick={() => router.push("/queue?group=payment")}>
              Next payment
            </Button>
            {full ? (
              <Button size="lg" rightIcon={<ArrowRight />} onClick={() => router.push(`/queue/${o.id}/clear`)}>
                Clear payment now
              </Button>
            ) : (
              <Button size="lg" rightIcon={<ArrowRight />} onClick={() => router.push(backHref)}>
                Open {o.id}
              </Button>
            )}
          </footer>
        </section>
      </motion.div>
    );
  }

  const blocked = canRun(db, actor, "record_payment", o);
  if (blocked) {
    return (
      <div className="mx-auto w-full max-w-xl">
        <BackLink href={backHref}>{o.id}</BackLink>
        <div className={cn(cardSurface, cardPadding, "flex items-start gap-3 hover:translate-y-0")}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-ink-500">
            <Lock className="size-4" />
          </span>
          <div>
            <p className="text-[14px] font-semibold text-ink-900">A payment can&apos;t be recorded now</p>
            <p className="mt-0.5 text-[13px] text-ink-500">{blocked}</p>
            <Link href={backHref} className="mt-3 inline-flex text-[13px] font-semibold text-brand-600 hover:text-brand-700">
              Back to {o.id}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const n = Number(amount);
  const ready = n > 0 && n <= balance + 0.005 && !!reference.trim();

  function record() {
    const ref = reference.trim();
    if (run("record_payment", o!.id, { amount: n, reference: ref, reason: note.trim() || undefined, attachments })) setDone({ amount: n, reference: ref, balance: Math.max(0, Math.round((balance - n) * 100) / 100) });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="mx-auto w-full max-w-5xl">
      <BackLink href={backHref}>{o.id}</BackLink>
      <div className="mb-6 flex min-w-0 items-center gap-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-brand">
          <Banknote className="size-[22px]" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">Record payment</h2>
          <p className="mt-0.5 truncate text-[13.5px] text-ink-500">
            <span className="font-medium text-ink-700">{o.id}</span> · {vehicleName(o)} · {o.customer.name}
            {o.invoice?.invoiceNo ? ` · ${o.invoice.invoiceNo}` : ""}
          </p>
          <CreatedMeta db={db} order={o} className="mt-1.5" />
        </div>
      </div>

      <PaymentReview db={db} order={o} amount={amount} reference={reference} onAmount={setAmount} onReference={setReference} note={note} onNote={setNote} attachments={attachments} onAttachments={setAttachments} />

      {/* Action bar */}
      <div className="sticky bottom-4 z-10 mt-6">
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white/95 px-5 py-4 shadow-[0_12px_32px_-16px_rgb(16_24_40/0.25)] backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-ink-600">
            <span className="font-semibold text-ink-900 tabular-nums">{moneyExact(balance)}</span> outstanding
            {n > 0 && n <= balance + 0.005 && <> · recording <span className="font-semibold text-ink-900 tabular-nums">{moneyExact(n)}</span>{n >= balance - 0.005 ? " — paid in full" : " — part payment"}</>}
            {!ready && <span className="block text-[12px] text-amber-700 sm:inline sm:before:content-['_·_']">Enter the amount and the payment reference</span>}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => router.push(backHref)}>
              Cancel
            </Button>
            <Button size="lg" variant="success" leftIcon={<Banknote />} disabled={!ready} onClick={record}>
              Record payment
            </Button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
