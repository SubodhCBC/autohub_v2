"use client";

import { useMemo, useState } from "react";
import { BadgeCheck, Paperclip, ReceiptText, TriangleAlert, UserRound, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button, Field, Select, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { FilePickButton, toEvidence } from "./EvidenceSlot";
import { vehicleName } from "@/domain/selectors";
import { ROLE_LABELS, type Role } from "@/types/auth";
import type { Database, Evidence } from "@/types/domain";
import type { useWorkspace } from "@/hooks/useWorkspace";

type Run = ReturnType<typeof useWorkspace>["run"];
type Department = Exclude<Role, "admin">;

/** What the form collected — handed to `onRaise` when there's no order yet (Create order). */
export type RaisedException = { reason: string; ownerRole: Department; evidence?: Evidence };

/** The departments an exception can be sent to, with what each one fixes. */
const DEPARTMENTS: { role: Department; icon: LucideIcon; hint: string }[] = [
  { role: "employee", icon: UserRound, hint: "Order details, documents, price breakdown" },
  { role: "finance", icon: ReceiptText, hint: "Payments, invoices, ledger" },
  { role: "checker", icon: BadgeCheck, hint: "Release clearance and sign-offs" },
];

/**
 * Raise an exception on an order: the reason, an optional supporting file and
 * the department that has to fix it. It lands in that department's Exceptions
 * list (and every counter) straight away, and blocks clearance until resolved.
 * Without `orderId` the user also picks the order.
 */
export function RaiseExceptionModal({
  db,
  open,
  onClose,
  run,
  orderId,
  actorId,
  onRaise,
  subject,
}: {
  db: Database;
  open: boolean;
  onClose: () => void;
  run: Run;
  orderId?: string;
  actorId: string;
  /** Create order: there's no order yet — the caller creates it with this exception. Returns true when done. */
  onRaise?: (e: RaisedException) => boolean;
  /** Line under the title when there's no order yet. */
  subject?: string;
}) {
  const orders = useMemo(() => db.orders.filter((o) => o.stage !== "released").sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [db]);
  const [order, setOrder] = useState(orderId ?? "");
  const [owner, setOwner] = useState<Department>("employee");
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<Evidence | null>(null);
  const [tried, setTried] = useState(false);
  const target = orderId ?? order;
  const current = db.orders.find((o) => o.id === target);

  function close() {
    setOrder(orderId ?? "");
    setOwner("employee");
    setReason("");
    setFile(null);
    setTried(false);
    onClose();
  }

  function submit() {
    setTried(true);
    if (onRaise) {
      if (!reason.trim()) return;
      if (onRaise({ reason: reason.trim(), ownerRole: owner, evidence: file ?? undefined })) close();
      return;
    }
    if (!target || !reason.trim()) return;
    const ok = run(
      "raise_exception",
      target,
      {
        reason: reason.trim(),
        exception: { type: file ? "missing_evidence" : "other", severity: "high", blocking: true, ownerRole: owner },
        evidence: file ?? undefined,
      },
      `Exception sent to ${ROLE_LABELS[owner]}`,
    );
    if (ok) close();
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Raise exception"
      description={subject ?? (current ? `${current.id} · ${vehicleName(current)} · ${current.customer.name}` : "Choose the order, say what's wrong and who fixes it")}
      icon={<TriangleAlert />}
      size="lg"
      footer={
        <>
          <p className="mr-auto hidden text-caption sm:block">Blocks release clearance until it&apos;s resolved.</p>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button variant="danger" leftIcon={<TriangleAlert />} onClick={submit} disabled={!reason.trim() || (!onRaise && !target)}>
            Raise exception
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {!orderId && !onRaise && (
          <Field label="Order" required htmlFor="rx-order" error={tried && !target ? "Choose the order" : undefined}>
            <Select
              id="rx-order"
              value={order}
              placeholder="Select an order"
              onChange={(e) => setOrder(e.target.value)}
              options={orders.map((o) => ({ value: o.id, label: `${o.id} · ${vehicleName(o)} · ${o.customer.name}` }))}
            />
          </Field>
        )}

        <Field label="Reason" required htmlFor="rx-reason" error={tried && !reason.trim() ? "Tell the team what's wrong" : undefined}>
          <Textarea id="rx-reason" rows={4} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What's wrong, and what needs to happen — e.g. Odometer on the export certificate doesn't match the auction sheet" />
        </Field>

        <div>
          <p className="mb-1.5 text-[13px] font-medium text-ink-800">Attachment</p>
          {file ? (
            <div className="flex items-center gap-3 rounded-xl border border-sage-200 bg-sage-50/50 px-3.5 py-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white text-sage-600 ring-1 ring-sage-200 ring-inset">
                <Paperclip className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-medium text-ink-800">{file.fileName}</p>
                <p className="text-caption">{file.sizeKb} KB · added to the order&apos;s documents</p>
              </div>
              <button type="button" onClick={() => setFile(null)} aria-label="Remove attachment" className="flex size-8 items-center justify-center rounded-lg text-ink-400 hover:bg-white hover:text-red-600">
                <X className="size-4" />
              </button>
            </div>
          ) : (
            <FilePickButton
              onPick={(f) => setFile(toEvidence(f, "other", actorId))}
              className="flex w-full items-center gap-3 rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/50 px-4 py-4 text-left transition-colors hover:border-brand-300 hover:bg-brand-50/30"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white text-ink-500 ring-1 ring-slate-200 ring-inset">
                <Paperclip className="size-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-[13.5px] font-medium text-ink-800">Attach a file</span>
                <span className="block text-caption">Photo, PDF or document that shows the problem · optional</span>
              </span>
            </FilePickButton>
          )}
        </div>

        <div role="radiogroup" aria-label="Department">
          <p className="mb-1.5 text-[13px] font-medium text-ink-800">
            Department <span className="text-brand-600">*</span>
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {DEPARTMENTS.map((d) => {
              const on = owner === d.role;
              const Icon = d.icon;
              return (
                <button
                  key={d.role}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => setOwner(d.role)}
                  className={cn(
                    "relative flex flex-col items-start gap-2 rounded-xl border p-3.5 text-left transition-all",
                    on ? "border-brand-500 bg-brand-50/50 shadow-[0_0_0_3px_rgb(229_39_26/0.12)]" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/60",
                  )}
                >
                  <span className={cn("flex size-8 items-center justify-center rounded-lg ring-1 ring-inset", on ? "bg-brand-600 text-white ring-brand-600" : "bg-slate-50 text-ink-500 ring-slate-200")}>
                    <Icon className="size-4" />
                  </span>
                  <span>
                    <span className="block text-[13.5px] font-semibold text-ink-900">{ROLE_LABELS[d.role]}</span>
                    <span className="block text-[12px] leading-snug text-ink-500">{d.hint}</span>
                  </span>
                  <span className={cn("absolute top-3 right-3 size-4 rounded-full ring-1 ring-inset", on ? "bg-brand-600 ring-brand-600 shadow-[inset_0_0_0_3px_white]" : "bg-white ring-slate-300")} />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Modal>
  );
}
