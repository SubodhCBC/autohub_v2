"use client";

import { useState } from "react";
import { ReceiptText } from "lucide-react";
import { Button } from "@/components/ui/FormControls";
import { InvoicePreview } from "./TaxInvoice";
import { ConfirmDialog } from "./ConfirmDialogs";
import { stepCopy } from "./stepCopy";
import { invoiceNoFor } from "@/domain/workflow";
import { chargesOnlyBreakdown, DEFAULT_TERMS, invoiceDueAt } from "@/domain/pricing";
import type { Order } from "@/types/domain";

/** What was sent. */
export type InvoiceSent = { invoiceNo: string; total: number; dueAt: string };

type Run = (action: "generate_invoice", orderId: string, payload: { dueDays: number; reason?: string }) => boolean;

/**
 * Finance › Generate invoice, right on the order page: the tax invoice raised
 * from the PO (and an optional note), then Generate invoice → confirm. The
 * invoice is posted to the ledger, emailed to the customer and the order moves
 * to Awaiting payment (`onSent`).
 */
export function InvoiceSteps({ order: o, run, onSent }: { order: Order; run: Run; onSent: (s: InvoiceSent) => void }) {
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const breakdown = o.billing?.po?.breakdown ?? chargesOnlyBreakdown(o);
  const invoiceNo = invoiceNoFor(o.id);
  const dueDays = DEFAULT_TERMS;
  const words = stepCopy("generate_invoice", o, { dueDays });
  // The invoice goes out with the order's details as they are.
  const preview: Order = { ...o, record: { ...o.record, "INVOICE NO.": invoiceNo } };

  function send() {
    const dueAt = invoiceDueAt(new Date().toISOString(), dueDays);
    setConfirming(false);
    if (run("generate_invoice", o.id, { dueDays, reason: note.trim() || undefined })) onSent({ invoiceNo, total: breakdown.total, dueAt });
  }

  return (
    <div>
      <div className="px-3 py-4 sm:px-7 sm:py-6">
        <InvoicePreview order={preview} breakdown={breakdown} invoiceNo={invoiceNo} dueDays={dueDays} comment={note} onComment={setNote} />
      </div>
      <footer className="flex flex-col gap-3 rounded-b-2xl border-t border-slate-100 bg-slate-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <p className="text-[13px] text-ink-600">
          Raised from <span className="font-medium text-ink-800">{o.billing?.po?.number ?? "the PO"}</span> · check the lines and totals.
        </p>
        <Button size="lg" leftIcon={<ReceiptText />} onClick={() => setConfirming(true)} className="w-full justify-center sm:w-auto">
          Generate invoice
        </Button>
      </footer>

      {words && (
        <ConfirmDialog
          open={confirming}
          onClose={() => setConfirming(false)}
          onYes={send}
          icon={<ReceiptText />}
          title={words.title}
          body={words.body}
          to={words.to}
          facts={words.facts}
          yesLabel="Generate invoice"
        />
      )}
    </div>
  );
}
