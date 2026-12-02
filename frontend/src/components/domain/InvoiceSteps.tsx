"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Check, CircleCheck, FileSearch, Inbox, Mail, ReceiptText, Send } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/FormControls";
import { InvoicePreview } from "./TaxInvoice";
import { invoiceNoFor } from "@/domain/workflow";
import { chargesOnlyBreakdown, DEFAULT_TERMS, invoiceDueAt } from "@/domain/pricing";
import { date, moneyExact } from "@/lib/format";
import type { Order } from "@/types/domain";

/** What was sent — kept by the order page so the "Sent" step stays after the order moves on. */
export type InvoiceSent = { invoiceNo: string; total: number; dueAt: string };

type Run = (action: "generate_invoice", orderId: string, payload: { dueDays: number; reason?: string }) => boolean;

const STEPS: { label: string; icon: ReactNode }[] = [
  { label: "Review invoice", icon: <FileSearch /> },
  { label: "Confirm & send", icon: <Send /> },
  { label: "Sent", icon: <CircleCheck /> },
];

/**
 * Finance › Generate invoice, right on the order page as three steps:
 *   1 Review invoice — the tax invoice raised from the PO (and an optional note)
 *   2 Confirm & send — who it's billed and emailed to, the amount and the due date
 *   3 Sent           — the invoice number and what happens next
 * Sending posts the invoice to the ledger, emails the customer and moves the order to Awaiting payment.
 */
export function InvoiceSteps({
  order: o,
  run,
  sent,
  onSent,
  onRecordPayment,
  onNextInvoice,
}: {
  order: Order;
  run: Run;
  sent: InvoiceSent | null;
  onSent: (s: InvoiceSent) => void;
  /** After sending: carry on with the order's next step (Record payment). */
  onRecordPayment: () => void;
  onNextInvoice: () => void;
}) {
  const [step, setStep] = useState(0);
  const [note, setNote] = useState("");
  const breakdown = o.billing?.po?.breakdown ?? chargesOnlyBreakdown(o);
  const invoiceNo = invoiceNoFor(o.id);
  const dueDays = DEFAULT_TERMS;
  const dueAt = invoiceDueAt(new Date().toISOString(), dueDays);
  const billedTo = o.record?.["DOCUMENT CONSIGNEE NAME"] || o.customer.name;
  const emailTo = o.record?.["DOCUMENT CONSIGNEE EMAIL"] || o.customer.email;
  const current = sent ? 2 : step;
  // The invoice goes out with the order's details as they are.
  const preview: Order = { ...o, record: { ...o.record, "INVOICE NO.": invoiceNo } };

  function send() {
    const due = invoiceDueAt(new Date().toISOString(), dueDays);
    if (run("generate_invoice", o.id, { dueDays, reason: note.trim() || undefined })) onSent({ invoiceNo, total: breakdown.total, dueAt: due });
  }

  return (
    <div>
      {/* Steps */}
      <ol className="flex items-center gap-2 border-b border-slate-100 px-5 py-4 sm:px-7">
        {STEPS.map((s, i) => {
          const done = i < current;
          const on = i === current;
          return (
            <li key={s.label} className={cn("flex items-center gap-2", i < STEPS.length - 1 && "flex-1")}>
              <span
                className={cn(
                  "flex size-8 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ring-1 transition-all duration-300 ring-inset [&_svg]:size-4",
                  on ? "bg-brand-600 text-white shadow-brand ring-brand-600" : done ? "bg-sage-50 text-sage-700 ring-sage-200" : "bg-white text-ink-400 ring-slate-200",
                )}
              >
                {done ? <Check strokeWidth={3} /> : s.icon}
              </span>
              <span className={cn("hidden text-[13px] whitespace-nowrap sm:inline", on ? "font-semibold text-ink-900" : done ? "font-medium text-ink-600" : "text-ink-400")}>{s.label}</span>
              {i < STEPS.length - 1 && (
                <span aria-hidden className="mx-1 h-0.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                  <motion.span className="block h-full bg-brand-500" initial={false} animate={{ width: done ? "100%" : "0%" }} transition={{ duration: 0.4, ease: "easeOut" }} />
                </span>
              )}
            </li>
          );
        })}
      </ol>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={current} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.22, ease: "easeOut" }}>
          {current === 0 && (
            <>
              <div className="px-5 py-5 sm:px-7 sm:py-6">
                <InvoicePreview order={preview} breakdown={breakdown} invoiceNo={invoiceNo} dueDays={dueDays} comment={note} onComment={setNote} />
              </div>
              <StepFooter>
                <p className="text-[13px] text-ink-600">
                  Raised from <span className="font-medium text-ink-800">{o.billing?.po?.number ?? "the PO"}</span> · check the lines and totals.
                </p>
                <Button size="lg" rightIcon={<ArrowRight />} onClick={() => setStep(1)}>
                  Continue
                </Button>
              </StepFooter>
            </>
          )}

          {current === 1 && (
            <>
              <div className="px-5 py-6 sm:px-7">
                <div className="mx-auto max-w-xl">
                  <div className="rounded-2xl bg-brand-700 px-6 py-5 text-white shadow-[0_12px_30px_-12px_rgb(229_39_26/0.6)]">
                    <p className="text-[11px] font-semibold tracking-[0.14em] text-white/70 uppercase">Amount due</p>
                    <p className="mt-1 text-[30px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{moneyExact(breakdown.total)}</p>
                    <p className="mt-2 text-[12.5px] text-white/80">
                      {invoiceNo} · incl. {moneyExact(breakdown.gst)} GST · due {date(dueAt)}
                    </p>
                  </div>
                  <dl className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 text-[13.5px]">
                    {[
                      ["Billed to", billedTo],
                      ["Emailed to", emailTo],
                      ["Payment terms", `${dueDays} days · due ${date(dueAt)}`],
                      ["Note", note.trim() || "—"],
                    ].map(([k, v]) => (
                      <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
                        <dt className="shrink-0 text-ink-400">{k}</dt>
                        <dd className="min-w-0 truncate text-right text-ink-800">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  <ul className="mt-4 space-y-2 text-[12.5px] text-ink-500">
                    <li className="flex items-center gap-2">
                      <ReceiptText className="size-3.5 text-ink-400" /> Posted to the ledger as {invoiceNo}
                    </li>
                    <li className="flex items-center gap-2">
                      <Mail className="size-3.5 text-ink-400" /> Emailed to the customer straight away
                    </li>
                    <li className="flex items-center gap-2">
                      <Inbox className="size-3.5 text-ink-400" /> The order moves to Awaiting payment
                    </li>
                  </ul>
                </div>
              </div>
              <StepFooter>
                <Button variant="secondary" leftIcon={<ArrowLeft />} onClick={() => setStep(0)}>
                  Back
                </Button>
                <Button size="lg" leftIcon={<Send />} onClick={send}>
                  Generate &amp; send invoice
                </Button>
              </StepFooter>
            </>
          )}

          {current === 2 && sent && (
            <>
              <div className="px-5 pt-9 pb-7 text-center sm:px-7">
                <motion.span
                  initial={{ scale: 0.6, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.05 }}
                  className="mx-auto flex size-14 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-8 ring-sage-50/60"
                >
                  <CircleCheck className="size-7" />
                </motion.span>
                <h4 className="mt-4 text-[19px] font-semibold tracking-[-0.02em] text-ink-900">Invoice sent</h4>
                <p className="mt-0.5 font-mono text-[14px] font-medium text-brand-700">{sent.invoiceNo}</p>
                <p className="mx-auto mt-3 max-w-md text-[13px] text-ink-500">
                  {moneyExact(sent.total)} emailed to {emailTo} · due {date(sent.dueAt)}. Record the payment here when it arrives.
                </p>
              </div>
              <StepFooter>
                <Button variant="secondary" onClick={onNextInvoice}>
                  Next invoice
                </Button>
                <Button size="lg" rightIcon={<ArrowRight />} onClick={onRecordPayment}>
                  Go to Record payment
                </Button>
              </StepFooter>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function StepFooter({ children }: { children: ReactNode }) {
  return <footer className="flex flex-col gap-3 rounded-b-2xl border-t border-slate-100 bg-slate-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">{children}</footer>;
}
