"use client";

import { useState } from "react";
import { Banknote } from "lucide-react";
import { Button } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { PaymentReview } from "./PaymentReview";
import { PaymentVerification } from "./ClearPaymentReview";
import { SuccessDialog } from "./ConfirmDialogs";
import { vehicleName } from "@/domain/selectors";
import { moneyExact } from "@/lib/format";
import type { Database, Order, PaymentAttachment } from "@/types/domain";

type Run = (
  action: "record_payment",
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
export function paymentToast(orderId: string, r: PaymentRecorded): [string, string] {
  return [`Payment recorded · ${moneyExact(r.amount)}`, `${orderId} is paid in full and the ledger is updated. It has gone to the Checker for release clearance.`];
}

/**
 * Finance › Record payment (Awaiting payment) — Finance's last step on the order, in one window:
 * the invoice being paid, the amount and reference, the Verification checks and the sign-off that
 * the funds are in the bank. Recording the payment also clears it (there is no separate Clear
 * payment step and no Payment Completed queue): the vehicle is marked paid, the ledger is updated
 * and the order goes to the Checker for release clearance — which every order needs before the
 * employee can release the vehicle.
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
  /** Finance's sign-off that the funds are in the bank account — what used to be Clear payment. */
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
  // Full payment only: the amount is fixed at the outstanding balance. The funds tick is the clearance.
  const valid = n > 0 && Math.abs(n - balance) <= 0.005 && !!ref && funds;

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
    // Recorded and cleared in the one step; the order is now with the Checker.
    setDone({
      amount: n,
      reference: ref,
      balance: after,
      full: after <= 0.005,
      cleared: true,
      toChecker: true,
    });
  }

  const hint = !(n > 0) || !ref ? "Enter the amount and the payment reference" : !funds ? "Confirm the funds are in the bank account" : null;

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
              <span className="font-semibold text-ink-900 tabular-nums">{moneyExact(balance)}</span> due in full
              {valid && (
                <>
                  {" · recording "}
                  <span className="font-semibold text-ink-900 tabular-nums">{moneyExact(n)}</span>
                  {" — paid in full, ledger updated, then to the Checker"}
                </>
              )}
              {hint && <span className="block text-[12px] text-amber-700 sm:inline sm:before:content-['_·_']">{hint}</span>}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button size="lg" variant="success" leftIcon={<Banknote />} disabled={!valid} onClick={record}>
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

        {/* The checks that used to sit in Clear payment — ticked here, so recording clears it. */}
        <div className="mt-5">
          <PaymentVerification db={db} order={o} incoming={n > 0 && ref ? { amount: n, reference: ref } : undefined} fundsChecked={funds} onFundsChecked={setFunds} />
        </div>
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
        title={done ? "Payment recorded & cleared" : ""}
        body={done ? paymentToast(o.id, done)[1] : undefined}
        chip={done?.reference}
        facts={
          done
            ? [
                { label: "Order", value: `${o.id} · ${vehicleName(o)}` },
                { label: "Invoice", value: o.invoice?.invoiceNo ?? "—", mono: true },
                { label: "Received", value: moneyExact(done.amount) },
                { label: "Status", value: "Paid in full · cleared" },
                { label: "Ledger", value: "Updated" },
                { label: "Order moves to", value: "Awaiting Checker (release clearance)" },
              ]
            : undefined
        }
      />
    </>
  );
}
