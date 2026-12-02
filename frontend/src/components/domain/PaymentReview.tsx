"use client";

import { CalendarClock, Hash, Paperclip, ReceiptText, Upload, X } from "lucide-react";
import { FilePickButton } from "./FilePickButton";
import { cn } from "@/lib/cn";
import { Field, Input, Textarea } from "@/components/ui/FormControls";
import { invoiceDueAt } from "@/domain/pricing";
import { userName, vehicleName } from "@/domain/selectors";
import { date, dateTime, moneyExact } from "@/lib/format";
import { useNow } from "@/hooks/useWorkspace";
import { StatusPill, type InvoiceStatus } from "./TaxInvoice";
import type { Database, Order, PaymentAttachment } from "@/types/domain";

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
  attachments = [],
  onAttachments,
}: {
  db: Database;
  order: Order;
  amount: string;
  reference: string;
  onAmount: (v: string) => void;
  onReference: (v: string) => void;
  note?: string;
  onNote?: (v: string) => void;
  /** Files attached as proof of the payment (remittance advice, bank slip…). */
  attachments?: PaymentAttachment[];
  onAttachments?: (files: PaymentAttachment[]) => void;
}) {
  const now = useNow();
  const inv = o.invoice;
  const total = inv?.total ?? 0;
  const balance = inv?.balance ?? 0;
  const payments = inv?.payments ?? [];
  const paidBefore = payments.reduce((s, p) => s + p.amount, 0);
  const n = Number(amount) || 0;
  const over = n > balance + 0.005;
  const poRef = o.billing?.po?.number ?? o.id;
  const dueAt = inv?.dueAt ?? (inv?.postedAt ? invoiceDueAt(inv.postedAt) : undefined);
  const overdueDays = dueAt ? Math.floor((now - Date.parse(dueAt)) / DAY) : 0;
  const status: InvoiceStatus = paidBefore > 0 ? { label: "Part paid", tone: "warning" } : { label: "Awaiting payment", tone: "warning" };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
      {/* The invoice being paid */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_12px_32px_-16px_rgb(16_24_40/0.12)]">
        <div className="h-1 bg-brand-600" />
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
            {/* Billed to the document consignee when one is set (as on the invoice), else the buyer. */}
            <p className="font-bold text-ink-900">{o.record?.["DOCUMENT CONSIGNEE NAME"] || o.customer.name}</p>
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

          <dl>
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
          <div className="mt-5">
            <Field label="Payment reference" required>
              <Input leftIcon={<Hash />} value={reference} onChange={(e) => onReference(e.target.value)} placeholder="e.g. TT-554210" />
            </Field>
          </div>

          {onAttachments && (
            <div className="mt-5">
              <Field label="Attachments (optional)" hint="Remittance advice, bank slip or screenshot — PDF, image, Word or Excel.">
                <div className="space-y-2">
                  {attachments.length > 0 && (
                    <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                      {attachments.map((f, i) => (
                        <li key={`${f.fileName}-${i}`} className="flex items-center gap-2.5 px-3 py-2">
                          <Paperclip className="size-4 shrink-0 text-ink-400" />
                          <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-800">{f.fileName}</span>
                          <span className="shrink-0 text-[11.5px] text-ink-400 tabular-nums">{f.sizeKb >= 1024 ? `${(f.sizeKb / 1024).toFixed(1)} MB` : `${f.sizeKb} KB`}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${f.fileName}`}
                            onClick={() => onAttachments(attachments.filter((_, j) => j !== i))}
                            className="flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                          >
                            <X className="size-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <FilePickButton
                    onPick={(file) => onAttachments([...attachments, { fileName: file.name, sizeKb: Math.max(1, Math.round(file.size / 1024)), mime: file.type || undefined }])}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-3 text-[13px] font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-700"
                  >
                    <Upload className="size-4" />
                    {attachments.length ? "Attach another file" : "Attach a file"}
                  </FilePickButton>
                </div>
              </Field>
            </div>
          )}

          {onNote && (
            <div className="mt-5">
              <Field label="Note (optional)" hint="Kept with the payment and in the audit trail.">
                <Textarea rows={2} value={note ?? ""} onChange={(e) => onNote(e.target.value)} placeholder="e.g. Paid by the dealer's parent company" />
              </Field>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
