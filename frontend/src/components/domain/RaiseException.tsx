"use client";

import { useMemo, useState } from "react";
import { BadgeCheck, Check, ListChecks, ReceiptText, TriangleAlert, UserRound, type LucideIcon } from "lucide-react";
import { RAISE_FIELD_GROUPS, stageNow } from "@/domain/exceptionContext";
import { StageChip } from "./ExceptionContext";
import { cn } from "@/lib/cn";
import { Button, Field, Select, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { vehicleName } from "@/domain/selectors";
import { ROLE_LABELS, type Role } from "@/types/auth";
import type { Database } from "@/types/domain";
import type { useWorkspace } from "@/hooks/useWorkspace";

type Run = ReturnType<typeof useWorkspace>["run"];
type Department = Exclude<Role, "admin">;

/** What the form collected — handed to `onRaise` when there's no order yet (Create order). */
export type RaisedException = { reason: string; ownerRole: Department; fields: string[] };

/** The departments an exception can be sent to, with what each one fixes. */
const DEPARTMENTS: { role: Department; icon: LucideIcon; hint: string }[] = [
  { role: "employee", icon: UserRound, hint: "Order details, price breakdown" },
  { role: "finance", icon: ReceiptText, hint: "Payments, invoices, ledger" },
  { role: "checker", icon: BadgeCheck, hint: "Release clearance and sign-offs" },
];

/**
 * Raise an exception on an order: the reason and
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
  onRaise,
  onRaised,
  subject,
}: {
  db: Database;
  open: boolean;
  onClose: () => void;
  run: Run;
  orderId?: string;
  /** Create order: there's no order yet — the caller creates it with this exception. Returns true when done. */
  onRaise?: (e: RaisedException) => boolean;
  /** Called once the exception has been raised on the order (after the window closes). */
  onRaised?: () => void;
  /** Line under the title when there's no order yet. */
  subject?: string;
}) {
  const orders = useMemo(() => db.orders.filter((o) => o.stage !== "released").sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [db]);
  const [order, setOrder] = useState(orderId ?? "");
  const [owner, setOwner] = useState<Department>("employee");
  const [reason, setReason] = useState("");
  /** Create order fields this exception is about (optional, any number). */
  const [fields, setFields] = useState<string[]>([]);
  const [fieldStep, setFieldStep] = useState(0);
  const [tried, setTried] = useState(false);
  const target = orderId ?? order;
  const current = db.orders.find((o) => o.id === target);

  function close() {
    setOrder(orderId ?? "");
    setOwner("employee");
    setReason("");
    setFields([]);
    setFieldStep(0);
    setTried(false);
    onClose();
  }

  function submit() {
    setTried(true);
    // Every exception names the Create order field(s) it's about.
    if (!fields.length) return;
    if (onRaise) {
      if (!reason.trim()) return;
      if (onRaise({ reason: reason.trim(), ownerRole: owner, fields })) close();
      return;
    }
    if (!target || !reason.trim()) return;
    const ok = run(
      "raise_exception",
      target,
      {
        reason: reason.trim(),
        // The fields it's about, and the My work queue stage the order is at right now.
        exception: { type: "other", severity: "high", blocking: true, ownerRole: owner, fields, stage: current ? stageNow(current) : undefined },
      },
      `Exception sent to ${ROLE_LABELS[owner]}`,
    );
    if (ok) {
      close();
      onRaised?.();
    }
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
          <Button variant="danger" leftIcon={<TriangleAlert />} onClick={submit} disabled={!reason.trim() || !fields.length || (!onRaise && !target)}>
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

        {/* Where it was raised (My work queue stage) */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 text-[12.5px] text-ink-500">
          <span>Raised at</span>
          <StageChip stage={onRaise ? "create" : current ? stageNow(current) : undefined} />
          <span className="text-ink-400">· recorded with the exception</span>
        </div>

        {/* Related Create order fields */}
        <div>
          <div className="mb-1.5 flex items-center justify-between gap-3">
            <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink-800">
              <ListChecks className="size-4 text-ink-400" /> Related order fields <span className="text-brand-600">*</span>
            </p>
            {fields.length > 0 && (
              <button type="button" onClick={() => setFields([])} className="rounded-md px-1.5 text-[12px] font-medium text-ink-500 hover:text-ink-900">
                Clear {fields.length}
              </button>
            )}
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div role="tablist" aria-label="Create order step" className="flex gap-1 border-b border-slate-100 bg-slate-50/70 p-1">
              {RAISE_FIELD_GROUPS.map((st, i) => {
                const picked = st.groups.flatMap((g) => g.fields).filter((f) => fields.includes(f.key)).length;
                return (
                  <button
                    key={st.step}
                    type="button"
                    role="tab"
                    aria-selected={fieldStep === i}
                    onClick={() => setFieldStep(i)}
                    className={cn(
                      "flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium",
                      fieldStep === i ? "bg-white text-ink-900 shadow-sm ring-1 ring-slate-900/5" : "text-ink-500 hover:text-ink-900",
                    )}
                  >
                    {st.step}
                    {picked > 0 && <span className="min-w-4 rounded-full bg-brand-600 px-1 text-[10.5px] font-bold text-white tabular-nums">{picked}</span>}
                  </button>
                );
              })}
            </div>
            <div className="max-h-56 space-y-3 overflow-y-auto p-3.5">
              {RAISE_FIELD_GROUPS[fieldStep].groups.map((g) => (
                <div key={g.title}>
                  <p className="mb-1.5 text-[11px] font-semibold tracking-[0.06em] text-ink-400 uppercase">{g.title}</p>
                  <div className="flex flex-wrap gap-1.5">
                    {g.fields.map((f) => {
                      const on = fields.includes(f.key);
                      return (
                        <button
                          key={f.key}
                          type="button"
                          aria-pressed={on}
                          onClick={() => setFields((x) => (on ? x.filter((k) => k !== f.key) : [...x, f.key]))}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[12.5px] font-medium active:scale-[0.98]",
                            on ? "border-brand-300 bg-brand-50 text-brand-700" : "border-slate-200 bg-white text-ink-600 hover:border-slate-300 hover:text-ink-900",
                          )}
                        >
                          {on && <Check className="size-3.5" strokeWidth={2.5} />}
                          {f.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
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
