"use client";

import { useState } from "react";
import { Banknote } from "lucide-react";
import { Button } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { PaymentReview } from "./PaymentReview";
import { SuccessDialog } from "./ConfirmDialogs";
import { vehicleName } from "@/domain/selectors";
import { moneyExact } from "@/lib/format";
import type { Database, Order, PaymentAttachment } from "@/types/domain";

type Run = (
  action: "record_payment" | "clear_payment",
  orderId: string,
  payload: {
    amount?: number;
    reference?: string;
    reason?: string;
    attachments?: PaymentAttachment[];
  },
) => boolean;

/** What happened, for the caller's toast. */
export type PaymentRecorded = {
  amount: number;
  reference: string;
  balance: number;
  full: boolean;
  cleared: boolean;
  toChecker: boolean;
};

/** The toast after Record payment: what happened and where the order is now. */
export function paymentToast(
  orderId: string,
  r: PaymentRecorded,
): [string, string] {
  return [
    `Payment received · ${moneyExact(r.amount)}`,
    `${orderId} is paid in full and now in Payment Completed — verify the funds and clear it there.`,
  ];
}

/**
 * Finance › Record payment (Awaiting payment): the invoice being paid beside the amount and
 * reference, then one button. It only records the payment:
 * payments are taken in full, in one go (the amount is the outstanding balance), and the order
 * moves to Payment Completed (both Finance's and the employee's queues count it there), where
 * Finance verifies the funds and clears it (ClearPaymentModal).
 */
export function RecordPaymentModal({
  db,
  order: o,
  open,
  onClose,
  run,
  onRecorded,
}: {
  db: Database;
  order: Order;
  open: boolean;
  onClose: () => void;
  run: Run;
  onRecorded: (r: PaymentRecorded) => void;
}) {
  const [shownFor, setShownFor] = useState(false);
  const [amount, setAmount] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [attachments, setAttachments] = useState<PaymentAttachment[]>([]);
  /** Recorded: the payment confirmation popup, then `onRecorded` when it closes. */
  const [done, setDone] = useState<PaymentRecorded | null>(null);
  const balance = o.invoice?.balance ?? 0;

  // Each time it opens: a clean form, starting at the outstanding balance (the usual case: paid in full).
  if (open !== shownFor) {
    setShownFor(open);
    if (open) {
      setAmount(String(balance || ""));
      setReference("");
      setNote("");
      setAttachments([]);
      setDone(null);
    }
  }

  const n = Number(amount);
  const ref = reference.trim();
  // Full payment only: the amount is fixed at the outstanding balance.
  const valid = n > 0 && Math.abs(n - balance) <= 0.005 && !!ref;

  function record() {
    const after = Math.max(0, Math.round((balance - n) * 100) / 100);
    if (
      !run("record_payment", o.id, {
        amount: n,
        reference: ref,
        reason: note.trim() || undefined,
        attachments,
      })
    )
      return;
    // Recording only: paid in full → Payment Completed, where Finance verifies and clears it.
    setDone({
      amount: n,
      reference: ref,
      balance: after,
      full: after <= 0.005,
      cleared: false,
      toChecker: !!o.highRisk,
    });
  }

  const hint = !valid ? "Enter the amount and the payment reference" : null;

  return (
    <>
      <Modal
        open={open && !done}
        onClose={onClose}
        title="Record payment"
        description={`${o.id} · ${vehicleName(o)} · ${o.customer.name}${o.invoice?.invoiceNo ? ` · ${o.invoice.invoiceNo}` : ""}`}
        icon={<Banknote />}
        size="2xl"
        footer={
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[13px] text-ink-600">
              <span className="font-semibold text-ink-900 tabular-nums">
                {moneyExact(balance)}
              </span>{" "}
              due in full
              {valid && (
                <>
                  {" "}
                  · recording{" "}
                  <span className="font-semibold text-ink-900 tabular-nums">
                    {moneyExact(n)}
                  </span>
                  {" — paid in full, moves to Payment Completed"}
                </>
              )}
              {hint && (
                <span className="block text-[12px] text-amber-700 sm:inline sm:before:content-['_·_']">
                  {hint}
                </span>
              )}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button
                size="lg"
                variant="success"
                leftIcon={<Banknote />}
                disabled={!valid}
                onClick={record}
              >
                Record payment
              </Button>
            </div>
          </div>
        }
      >
        <PaymentReview
          db={db}
          order={o}
          amount={amount}
          reference={reference}
          onAmount={setAmount}
          onReference={setReference}
          note={note}
          onNote={setNote}
          attachments={attachments}
          onAttachments={setAttachments}
        />

      </Modal>

      {/* Payment confirmation: what was recorded and where the order is now. */}
      <SuccessDialog
        open={open && !!done}
        onClose={() => {
          // Close at once (no lingering window while the next page loads), then hand back.
          if (!done) return;
          const r = done;
          setDone(null);
          onClose();
          onRecorded(r);
        }}
        title={
          done ? "Payment received" : ""
        }
        body={done ? paymentToast(o.id, done)[1] : undefined}
        chip={done?.reference}
        facts={
          done
            ? [
                { label: "Order", value: `${o.id} · ${vehicleName(o)}` },
                {
                  label: "Invoice",
                  value: o.invoice?.invoiceNo ?? "—",
                  mono: true,
                },
                { label: "Received", value: moneyExact(done.amount) },
                { label: "Status", value: "Paid in full" },
              ]
            : undefined
        }
      />
    </>
  );
}
