"use client";

import { useState } from "react";
import { Banknote } from "lucide-react";
import { Button } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { PaymentReview } from "./PaymentReview";
import { SuccessDialog } from "./ConfirmDialogs";
import { PaymentVerification } from "./ClearPaymentReview";
import { vehicleName } from "@/domain/selectors";
import { blockingExceptions } from "@/domain/workflow";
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
  if (!r.full)
    return [
      `Part payment recorded · ${moneyExact(r.amount)}`,
      `${orderId} stays in Awaiting payment · ${moneyExact(r.balance)} outstanding.`,
    ];
  if (!r.cleared)
    return [
      `Payment received · ${moneyExact(r.amount)}`,
      `${orderId} is paid in full and in Payment Completed — resolve the blocking exception to clear it.`,
    ];
  return [
    `Payment received & cleared · ${moneyExact(r.amount)}`,
    r.toChecker
      ? `Ledger updated. ${orderId} has gone to the Checker for release clearance.`
      : `Ledger updated. ${orderId} is ready for release.`,
  ];
}

/**
 * Finance › Record payment (Awaiting payment) in one extra-large window — no
 * separate Clear payment step: the invoice being paid beside the amount and
 * reference and (paid in full) the bank verification, then one
 * button. Paid in full: the payment is recorded and cleared together — the
 * ledger is updated and the order moves on (highest risk → the Checker; the
 * rest → ready for release). A part payment is only recorded.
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
  const [funds, setFunds] = useState(false);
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
      setFunds(false);
      setDone(null);
    }
  }

  const n = Number(amount);
  const ref = reference.trim();
  const valid = n > 0 && n <= balance + 0.005 && !!ref;
  const full = valid && n >= balance - 0.005;
  const ready = valid && (!full || funds);
  // A blocking Finance exception stops the clearing (the payment is still recorded).
  const clearBlocked = blockingExceptions(db, o.id).some(
    (e) => e.ownerRole === "finance",
  );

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
    const paidUp = after <= 0.005;
    const cleared =
      paidUp &&
      !clearBlocked &&
      run("clear_payment", o.id, { reason: note.trim() || undefined });
    setDone({
      amount: n,
      reference: ref,
      balance: after,
      full: paidUp,
      cleared,
      toChecker: !!o.highRisk,
    });
  }

  const hint = !valid
    ? "Enter the amount and the payment reference"
    : full && !funds
      ? "Verify the funds are in the bank account"
      : null;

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
              outstanding
              {valid && (
                <>
                  {" "}
                  · recording{" "}
                  <span className="font-semibold text-ink-900 tabular-nums">
                    {moneyExact(n)}
                  </span>
                  {full
                    ? clearBlocked
                      ? " — paid in full"
                      : o.highRisk
                        ? " — paid in full, then to the Checker"
                        : " — paid in full, then ready for release"
                    : " — part payment"}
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
                disabled={!ready}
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

        {/* Verification (paid in full): the Clear payment checks, here — no separate Clear payment step. */}
        {full && (
          <div className="mt-6">
            <PaymentVerification
              db={db}
              order={o}
              incoming={{ amount: n, reference: ref }}
              fundsChecked={funds}
              onFundsChecked={setFunds}
            />
          </div>
        )}
      </Modal>

      {/* Payment confirmation: what was recorded and where the order is now. */}
      <SuccessDialog
        open={open && !!done}
        onClose={() => done && onRecorded(done)}
        title={
          !done
            ? ""
            : !done.full
              ? "Part payment recorded"
              : done.cleared
                ? "Payment received & cleared"
                : "Payment received"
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
                { label: "Recorded", value: moneyExact(done.amount) },
                { label: "Balance", value: moneyExact(done.balance) },
              ]
            : undefined
        }
      />
    </>
  );
}
