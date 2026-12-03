"use client";

import { useState } from "react";
import { BadgeCheck } from "lucide-react";
import { Button, Field, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { PaymentVerification } from "./ClearPaymentReview";
import { SuccessDialog } from "./ConfirmDialogs";
import { vehicleName } from "@/domain/selectors";
import { moneyExact } from "@/lib/format";
import type { Database, Order } from "@/types/domain";

type Run = (action: "clear_payment", orderId: string, payload: { reason?: string }) => boolean;

/**
 * Finance › Clear payment (Payment Completed) in one window, no separate
 * page: the Verification checks and the bank sign-off, an optional note,
 * then Clear payment. The ledger is updated and the order moves on by itself
 * (highest risk → the Checker; the rest → ready for release). A success
 * confirmation then shows what happened; `onCleared` runs when it's closed.
 */
export function ClearPaymentModal({ db, order: o, open, onClose, run, onCleared }: { db: Database; order: Order; open: boolean; onClose: () => void; run: Run; onCleared: (r: { total: number; toChecker: boolean }) => void }) {
  const [shownFor, setShownFor] = useState(false);
  const [funds, setFunds] = useState(false);
  const [note, setNote] = useState("");
  /** Cleared: the success confirmation, then `onCleared` when it closes. */
  const [done, setDone] = useState<{ total: number; toChecker: boolean; invoiceNo?: string; reference?: string } | null>(null);
  if (open !== shownFor) {
    setShownFor(open);
    if (open) {
      setFunds(false);
      setNote("");
      setDone(null);
    }
  }
  const received = Math.round((o.invoice?.payments ?? []).reduce((s, p) => s + p.amount, 0) * 100) / 100;

  function clear() {
    const reference = o.invoice?.payments?.[o.invoice.payments.length - 1]?.reference;
    if (run("clear_payment", o.id, { reason: note.trim() || undefined })) setDone({ total: received, toChecker: !!o.highRisk, invoiceNo: o.invoice?.invoiceNo, reference });
  }

  return (
    <>
    <Modal
      open={open && !done}
      onClose={onClose}
      title="Clear payment"
      description={`${o.id} · ${vehicleName(o)} · ${o.customer.name}${o.invoice?.invoiceNo ? ` · ${o.invoice.invoiceNo}` : ""}`}
      icon={<BadgeCheck />}
      size="lg"
      footer={
        <div className="flex w-full flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[13px] text-ink-600">
            <span className="font-semibold text-ink-900 tabular-nums">{moneyExact(received)}</span> received · {o.highRisk ? "then to the Checker" : "then ready for release"}
            {!funds && <span className="block text-[12px] text-amber-700 sm:inline sm:before:content-['_·_']">Verify the funds are in the bank account</span>}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button size="lg" variant="success" leftIcon={<BadgeCheck />} disabled={!funds} onClick={clear}>
              Clear payment
            </Button>
          </div>
        </div>
      }
    >
      <PaymentVerification db={db} order={o} fundsChecked={funds} onFundsChecked={setFunds} />
      <Field label="Note (optional)" hint="Recorded in the audit trail with your name and the time." className="mt-4">
        <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Matched on the bank statement of 1 Dec" />
      </Field>
    </Modal>

    {/* Payment cleared: what happened and where the order is now. */}
    <SuccessDialog
      open={open && !!done}
      onClose={() => {
        // Close at once (no lingering window while the next page loads), then hand back.
        if (!done) return;
        const r = { total: done.total, toChecker: done.toChecker };
        setDone(null);
        onClose();
        onCleared(r);
      }}
      title="Payment cleared"
      body={done ? clearToast(o.id, done)[1] : undefined}
      chip={done?.invoiceNo}
      facts={
        done
          ? [
              { label: "Order", value: `${o.id} · ${vehicleName(o)}` },
              { label: "Cleared", value: moneyExact(done.total) },
              ...(done.reference ? [{ label: "Payment reference", value: done.reference, mono: true }] : []),
              { label: "Ledger", value: "Updated" },
              { label: "Order moves to", value: done.toChecker ? "Awaiting Checker (release clearance)" : "Ready for release" },
            ]
          : undefined
      }
    />
    </>
  );
}

/** The toast after Clear payment. */
export function clearToast(orderId: string, r: { total: number; toChecker: boolean }): [string, string] {
  return [`Payment cleared · ${moneyExact(r.total)}`, r.toChecker ? `Ledger updated. ${orderId} has gone to the Checker for release clearance.` : `Ledger updated. ${orderId} is ready for release.`];
}
