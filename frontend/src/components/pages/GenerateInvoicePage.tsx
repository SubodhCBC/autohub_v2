"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowRight, CircleCheck, Lock, ReceiptText, Send } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { Button } from "@/components/ui/FormControls";
import { InvoicePreview } from "@/components/domain/TaxInvoice";
import { NoAccess } from "./NoAccess";
import { can } from "@/domain/permissions";
import { canRun, invoiceNoFor } from "@/domain/workflow";
import { chargesOnlyBreakdown, DEFAULT_TERMS, invoiceDueAt } from "@/domain/pricing";
import { vehicleName } from "@/domain/selectors";
import type { Database, Order, PriceBreakdown } from "@/types/domain";
import { date, moneyExact } from "@/lib/format";
import { CreatedMeta } from "@/components/domain/CreatedMeta";

/**
 * Finance › Generate invoice on its own page (it's too big for a modal): the
 * tax invoice raised from the PO, payment terms and a note, then one button —
 * the invoice is posted to the ledger and emailed to the customer, and the
 * order moves to Awaiting payment.
 */
export function GenerateInvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { db, user, actor, run } = useWorkspace();
  const router = usePortalRouter();
  const [sent, setSent] = useState<{ invoiceNo: string; total: number; dueAt: string } | null>(null);
  if (!db || !user || !actor) return null;
  const o = db.orders.find((x) => x.id === id);
  if (!o || !can(user.role, "queue.view")) return <NoAccess />;

  const backHref = `/queue/${o.id}`;
  const breakdown = o.billing?.po?.breakdown ?? chargesOnlyBreakdown(o);
  const invoiceNo = invoiceNoFor(o.id);

  // Sent: confirm on the page, with where to go next.
  if (sent) {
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
            <h2 className="mt-5 text-[22px] font-semibold tracking-[-0.02em] text-ink-900">Invoice sent</h2>
            <p className="mt-1 font-mono text-[14px] font-medium text-brand-700">{sent.invoiceNo}</p>
            <dl className="mx-auto mt-6 max-w-sm divide-y divide-slate-100 rounded-xl border border-slate-200 text-left text-[13.5px]">
              {[
                ["Order", `${o.id} · ${vehicleName(o)}`],
                ["Sent to", o.customer.email],
                ["Amount due", moneyExact(sent.total)],
                ["Payment due", date(sent.dueAt)],
                ["Next step", "Awaiting payment — record it when it arrives"],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
                  <dt className="shrink-0 text-ink-400">{k}</dt>
                  <dd className="min-w-0 truncate text-right text-ink-800">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <footer className="flex flex-col-reverse items-center justify-center gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:flex-row">
            <Button variant="secondary" size="lg" onClick={() => router.push("/queue?group=invoice")}>
              Next invoice
            </Button>
            <Button size="lg" rightIcon={<ArrowRight />} onClick={() => router.push(backHref)}>
              Open {o.id}
            </Button>
          </footer>
        </section>
      </motion.div>
    );
  }

  const blocked = canRun(db, actor, "generate_invoice", o);
  if (blocked) {
    return (
      <div className="mx-auto w-full max-w-xl">
        <BackLink href={backHref}>{o.id}</BackLink>
        <div className={cn(cardSurface, cardPadding, "flex items-start gap-3 hover:translate-y-0")}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-ink-500">
            <Lock className="size-4" />
          </span>
          <div>
            <p className="text-[14px] font-semibold text-ink-900">The invoice can&apos;t be generated now</p>
            <p className="mt-0.5 text-[13px] text-ink-500">{o.invoice?.invoiceNo ? `${o.invoice.invoiceNo} was already sent.` : blocked}</p>
            <Link href={backHref} className="mt-3 inline-flex text-[13px] font-semibold text-brand-600 hover:text-brand-700">
              Back to {o.id}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <InvoiceForm key={o.id} db={db} order={o} breakdown={breakdown} invoiceNo={invoiceNo} onCancel={() => router.push(backHref)} onSent={setSent} run={run} backHref={backHref} />;
}

type Run = ReturnType<typeof useWorkspace>["run"];

function InvoiceForm({
  db,
  order: o,
  breakdown,
  invoiceNo,
  onCancel,
  onSent,
  run,
}: {
  db: Database;
  order: Order;
  breakdown: PriceBreakdown;
  invoiceNo: string;
  backHref: string;
  onCancel: () => void;
  onSent: (s: { invoiceNo: string; total: number; dueAt: string }) => void;
  run: Run;
}) {
  // Standard payment terms (no choice on this page).
  const dueDays = DEFAULT_TERMS;
  const [note, setNote] = useState("");
  // The invoice goes out with the order's details as they are (no documentation / finance fields here).
  const preview: Order = { ...o, record: { ...o.record, "INVOICE NO.": invoiceNo } };

  function send() {
    const dueAt = invoiceDueAt(new Date().toISOString(), dueDays);
    if (run("generate_invoice", o.id, { dueDays, reason: note.trim() || undefined })) onSent({ invoiceNo, total: breakdown.total, dueAt });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <BackLink href={`/queue/${o.id}`}>{o.id}</BackLink>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-brand">
            <ReceiptText className="size-[22px]" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">Generate invoice</h2>
            <p className="mt-0.5 truncate text-[13.5px] text-ink-500">
              <span className="font-medium text-ink-700">{o.id}</span> · {vehicleName(o)} · {o.customer.name} · from {o.billing?.po?.number ?? "the PO"}
            </p>
            <CreatedMeta db={db} order={o} className="mt-1.5" />
          </div>
        </div>
      </div>

      <InvoicePreview order={preview} breakdown={breakdown} invoiceNo={invoiceNo} dueDays={dueDays} comment={note} onComment={setNote} />

      {/* Action bar */}
      <div className="sticky bottom-4 z-10 mt-6">
        <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white/95 px-5 py-4 shadow-[0_12px_32px_-16px_rgb(16_24_40/0.25)] backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-ink-600">
            <span className="font-semibold text-ink-900 tabular-nums">{moneyExact(breakdown.total)}</span> · billed to {o.record?.["DOCUMENT CONSIGNEE NAME"] || o.customer.name} · emailed to {o.customer.email} · due{" "}
            {date(invoiceDueAt(new Date().toISOString(), dueDays))}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onCancel}>
              Cancel
            </Button>
            <Button size="lg" leftIcon={<Send />} onClick={send}>
              Generate &amp; send invoice
            </Button>
          </div>
        </div>
      </div>
    </motion.div>
  );

}
