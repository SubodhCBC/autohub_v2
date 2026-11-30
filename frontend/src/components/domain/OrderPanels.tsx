"use client";

import { useMemo, useState, type ReactNode } from "react";
import { BellRing, FileCheck2, GitPullRequestArrow, HandCoins, Mail, MessageSquare, Paperclip, PencilLine, ShieldCheck, Truck } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Select } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { toast } from "@/components/ui/Toast";
import { FilePickButton, toEvidence } from "./EvidenceSlot";
import { EDITABLE_FIELDS, validateEdits, type EditableField } from "@/domain/orders";
import { BILLING_LABEL, billingOf, EVIDENCE_LABEL, pendingApproval, WorkflowError } from "@/domain/workflow";
import { PermissionError } from "@/domain/permissions";
import { userName } from "@/domain/selectors";
import { saveOrderEdits } from "@/store/db";
import type { useWorkspace } from "@/hooks/useWorkspace";
import { dateTime, money, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Evidence, Order } from "@/types/domain";

type Run = ReturnType<typeof useWorkspace>["run"];

/* ------------------------------------------------------------ Edit order */

const GROUPS: EditableField["group"][] = ["Customer", "Vehicle", "Voyage", "Delivery", "Record"];

/** Edit order details. High-risk fields are marked and go to a checker before they change. */
export function EditOrderModal({ db, order, user, open, onClose }: { db: Database; order: Order; user: SessionUser; open: boolean; onClose: () => void }) {
  const initial = useMemo(() => Object.fromEntries(EDITABLE_FIELDS.map((f) => [f.key, f.get(order)])), [order]);
  const [values, setValues] = useState<Record<string, string>>(initial);
  const [tried, setTried] = useState(false);
  const errors = validateEdits(db, order, values);
  const changed = EDITABLE_FIELDS.filter((f) => (values[f.key] ?? "").trim() !== f.get(order));
  const risky = changed.filter((f) => f.highRisk);
  const pendingChange = pendingApproval(db, order.id, "order_change");

  function reset() {
    setValues(initial);
    setTried(false);
  }

  function save() {
    setTried(true);
    if (Object.keys(errors).length) return;
    if (!changed.length) {
      onClose();
      return;
    }
    try {
      const { applied, pending } = saveOrderEdits({ id: user.id, role: user.role }, order.id, values);
      toast.success(
        pending ? "Sent for approval" : "Order updated",
        [applied && `${applied} change${applied > 1 ? "s" : ""} saved`, pending && `${pending} high-risk change${pending > 1 ? "s" : ""} waiting for a checker`].filter(Boolean).join(" · "),
      );
      reset();
      onClose();
    } catch (e) {
      toast.error("Not saved", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
    }
  }

  const fieldError = (k: string) => (tried ? errors[k] : undefined);

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Edit order details"
      description={`${order.id} · every change is recorded with your name and the time`}
      icon={<PencilLine />}
      size="lg"
      footer={
        <>
          <p className="mr-auto hidden text-caption sm:block">
            {changed.length ? `${changed.length} change${changed.length > 1 ? "s" : ""}${risky.length ? ` · ${risky.length} need approval` : ""}` : "No changes yet"}
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button onClick={save} disabled={!changed.length || (risky.length > 0 && !!pendingChange)}>
            {risky.length ? "Save & request approval" : "Save changes"}
          </Button>
        </>
      }
    >
      {pendingChange && (
        <p className="mb-4 rounded-xl border border-violet-200 bg-violet-50/60 px-3.5 py-2.5 text-[12.5px] text-violet-800">
          A high-risk change is already waiting for a checker. Other details can still be updated.
        </p>
      )}
      <div className="space-y-6">
        {GROUPS.map((g) => (
          <div key={g}>
            <p className="text-overline mb-2.5">{g}</p>
            <div className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
              {EDITABLE_FIELDS.filter((f) => f.group === g).map((f) => {
                const isChanged = (values[f.key] ?? "").trim() !== f.get(order);
                return (
                  <Field
                    key={f.key}
                    htmlFor={`edit-${f.key}`}
                    label={
                      <span className="inline-flex items-center gap-1.5">
                        {f.label}
                        {f.highRisk && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-1.5 py-px text-[10.5px] font-medium text-violet-700 ring-1 ring-violet-100 ring-inset" title="Changes need a checker's approval">
                            <ShieldCheck className="size-3" /> Approval
                          </span>
                        )}
                      </span>
                    }
                    required={f.required}
                    error={fieldError(f.key)}
                    hint={isChanged && !fieldError(f.key) ? `Was: ${f.get(order) || "—"}` : undefined}
                  >
                    {f.type === "select" ? (
                      <Select id={`edit-${f.key}`} value={values[f.key]} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} options={f.options ?? []} />
                    ) : (
                      <Input
                        id={`edit-${f.key}`}
                        type={f.type === "date" ? "date" : f.type === "number" ? "number" : f.type === "email" ? "email" : "text"}
                        value={values[f.key]}
                        invalid={!!fieldError(f.key)}
                        className={cn(f.key === "vehicle.vin" && "font-mono uppercase")}
                        onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                      />
                    )}
                  </Field>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

/* --------------------------------------------------------- Pending change */

/** High-risk edit waiting for a checker: before → after, and the decision for checkers. */
export function PendingChangeBanner({ db, order, user, onDecide }: { db: Database; order: Order; user: SessionUser; onDecide: (approve: boolean) => void }) {
  const req = pendingApproval(db, order.id, "order_change");
  if (!req) return null;
  const isChecker = user.role === "checker";
  const own = req.requestedBy === user.id;
  return (
    <Banner tone="violet" icon={<GitPullRequestArrow />} title="Order change waiting for approval" meta={`Requested by ${userName(db, req.requestedBy)} · ${relative(req.requestedAt)}`}>
      <ul className="mt-2 space-y-1 text-[13px]">
        {(req.changes ?? []).map((c) => (
          <li key={c.field} className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-ink-500">{c.label}</span>
            <span className="text-ink-400 line-through">{c.before || "—"}</span>
            <span className="text-ink-400">→</span>
            <span className="font-medium text-ink-800">{c.after || "—"}</span>
          </li>
        ))}
      </ul>
      {isChecker &&
        (own ? (
          <p className="mt-3 text-[12.5px] text-ink-500">You raised this change — another checker must decide.</p>
        ) : (
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="success" onClick={() => onDecide(true)}>
              Approve change
            </Button>
            <Button size="sm" variant="secondary" onClick={() => onDecide(false)}>
              Reject
            </Button>
          </div>
        ))}
    </Banner>
  );
}

/** Funding exception requested or approved (release before payment clears). */
export function FundingBanner({ db, order }: { db: Database; order: Order }) {
  const req = pendingApproval(db, order.id, "exception_override");
  if (order.fundingException) {
    const f = order.fundingException;
    return (
      <Banner tone="sage" icon={<HandCoins />} title="Funding exception approved" meta={`Approved by ${userName(db, f.approvedBy)} · ${relative(f.approvedAt)}`}>
        <p className="mt-1 text-[13px] text-ink-600">
          Release may go ahead before payment clears. Reason: <span className="text-ink-800">{f.reason}</span>
        </p>
      </Banner>
    );
  }
  if (!req) return null;
  return (
    <Banner tone="amber" icon={<HandCoins />} title="Funding exception requested" meta={`By ${userName(db, req.requestedBy)} · ${relative(req.requestedAt)}`}>
      <p className="mt-1 text-[13px] text-ink-600">{req.requestNote}</p>
      <p className="mt-1 text-caption">A maker-checker decides from the header or the Approvals queue.</p>
    </Banner>
  );
}

function Banner({ tone, icon, title, meta, children }: { tone: "violet" | "amber" | "sage"; icon: ReactNode; title: string; meta: string; children: ReactNode }) {
  const tones = {
    violet: "border-violet-200 from-violet-50 [&_.ic]:bg-violet-100 [&_.ic]:text-violet-700",
    amber: "border-amber-200 from-amber-50 [&_.ic]:bg-amber-100 [&_.ic]:text-amber-700",
    sage: "border-sage-200 from-sage-50 [&_.ic]:bg-sage-100 [&_.ic]:text-sage-700",
  };
  return (
    <div className={cn("mt-4 flex items-start gap-3 rounded-2xl border bg-gradient-to-r to-white px-4 py-3.5", tones[tone])}>
      <span className="ic flex size-9 shrink-0 items-center justify-center rounded-xl [&_svg]:size-[18px]">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink-800">{title}</p>
        <p className="text-caption">{meta}</p>
        {children}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Evidence */

const KINDS: { value: Evidence["kind"]; label: string }[] = (Object.keys(EVIDENCE_LABEL) as Evidence["kind"][]).map((k) => ({ value: k, label: EVIDENCE_LABEL[k] }));

/** Documents on the order, with who attached them; employees and finance can add more. */
export function EvidenceList({ db, order, user, run }: { db: Database; order: Order; user: SessionUser; run: Run }) {
  const [kind, setKind] = useState<Evidence["kind"]>("other");
  const canAttach = user.role === "employee" || user.role === "finance";
  const items = order.evidence ?? [];
  return (
    <div>
      {items.length === 0 ? (
        <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">No documents attached yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-ink-500 ring-1 ring-slate-200/80 ring-inset">
                <FileCheck2 className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] text-ink-800">{e.fileName}</p>
                <p className="text-caption truncate">
                  {EVIDENCE_LABEL[e.kind]} · {e.sizeKb} KB · {userName(db, e.by)} · {dateTime(e.at)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {canAttach && order.stage !== "delivered" && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select className="sm:w-56" value={kind} onChange={(e) => setKind(e.target.value as Evidence["kind"])} options={KINDS} aria-label="Document type" />
          <FilePickButton
            onPick={(f) => run("attach_evidence", order.id, { evidence: toEvidence(f, kind, user.id) }, "Document attached")}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 text-[13px] font-medium text-ink-700 hover:border-slate-300 hover:bg-slate-50"
          >
            <Paperclip className="size-4" /> Attach document
          </FilePickButton>
        </div>
      )}
    </div>
  );
}

/* --------------------------------------------------------------- Payments */

export function PaymentsList({ db, order }: { db: Database; order: Order }) {
  const payments = order.invoice?.payments ?? [];
  if (!payments.length) return null;
  return (
    <div className="mt-5">
      <p className="text-overline mb-1">Payments received</p>
      <ul className="divide-y divide-slate-100">
        {payments.map((p, i) => (
          <li key={i} className="flex items-baseline justify-between gap-4 py-2.5 text-[13px]">
            <span className="min-w-0 truncate text-ink-600">
              <span className="font-mono text-[12px] text-ink-700">{p.reference}</span> · {userName(db, p.by)} · {dateTime(p.at)}
            </span>
            <span className="shrink-0 text-ink-800 tabular-nums">{money(p.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Amount + reference form for recording a payment. */
export function PaymentFields({ balance, amount, reference, onAmount, onReference }: { balance: number; amount: string; reference: string; onAmount: (v: string) => void; onReference: (v: string) => void }) {
  const n = Number(amount);
  const over = n > balance + 0.005;
  return (
    <div className="space-y-4">
      <Field label="Amount received (NZD)" required error={over ? `More than the outstanding ${money(balance)}` : undefined} hint={!over ? `Outstanding ${money(balance)} — a smaller amount is recorded as a part payment` : undefined}>
        <Input inputMode="decimal" value={amount} invalid={over} onChange={(e) => onAmount(e.target.value.replace(/[^\d.]/g, ""))} className="tabular-nums" />
      </Field>
      <Field label="Payment reference" required hint="Bank or remittance reference — recorded with your name and the time.">
        <Input value={reference} onChange={(e) => onReference(e.target.value)} placeholder="e.g. ANZ-TT-554210" />
      </Field>
    </div>
  );
}

/* --------------------------------------------------------------- Delivery */

/** Delivery instruction, confirmation and stakeholder notifications. */
export function DeliveryPanel({ db, order }: { db: Database; order: Order }) {
  const notices = (db.notices ?? []).filter((n) => n.orderId === order.id);
  const d = order.delivery;
  return (
    <div>
      <dl className="divide-y divide-slate-100">
        <Row label="Transporter" value={d?.transporter || "—"} />
        <Row label="Delivery address" value={d?.address || "—"} />
        <Row label="Instruction issued" value={d?.instructedAt ? dateTime(d.instructedAt) : <span className="text-ink-400">Not yet</span>} />
        <Row label="Delivered" value={d?.deliveredAt ? dateTime(d.deliveredAt) : order.stage === "delivered" ? "Yes" : <span className="text-ink-400">Not yet</span>} />
      </dl>
      <p className="text-overline mt-5 mb-1 flex items-center gap-1.5">
        <BellRing className="size-3" /> Notifications
      </p>
      {notices.length === 0 ? (
        <p className="text-caption">Stakeholders are notified when the delivery instruction is issued and again on delivery.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {notices.map((n) => (
            <li key={n.id} className="flex items-start gap-2.5 py-2.5">
              <span className="mt-0.5 text-ink-400">{n.channel === "email" ? <Mail className="size-4" strokeWidth={1.75} /> : <MessageSquare className="size-4" strokeWidth={1.75} />}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] text-ink-700">{n.subject}</p>
                <p className="text-caption truncate">
                  To {n.to} · {n.channel === "email" ? "Email" : "In-app"} · {relative(n.at)}
                </p>
              </div>
              <Badge variant="success">Sent</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-[13px] text-ink-400">{label}</dt>
      <dd className="min-w-0 truncate text-right text-[13.5px] text-ink-800">{value}</dd>
    </div>
  );
}

export const DeliveryIcon = Truck;

/* ---------------------------------------------------------------- Billing */

const BILLING_STEPS = ["Verified", "PO sent", "Customer approved", "Cleared for dispatch"];
const BILLING_ORDER = ["pending_verification", "verified", "po_sent", "po_approved", "cleared_for_dispatch"];

/** Finance billing track: verification, PO, customer approval, dispatch clearance. */
export function BillingPanel({ db, order, user }: { db: Database; order: Order; user: SessionUser }) {
  const b = billingOf(order);
  // po_declined sits at the "PO sent" step, shown as not approved.
  const at = b.status === "po_declined" ? 2 : BILLING_ORDER.indexOf(b.status);
  const link = b.po ? `${typeof window === "undefined" ? "" : window.location.origin}/po/${b.po.token}` : "";
  return (
    <div>
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {BILLING_STEPS.map((label, i) => {
          const done = at >= i + 1;
          return (
            <li
              key={label}
              className={cn(
                "rounded-xl px-3 py-2 text-[12.5px] ring-1 ring-inset",
                done ? "bg-sage-50 text-sage-700 ring-sage-200" : "bg-slate-50 text-ink-400 ring-slate-200/80",
              )}
            >
              {label}
            </li>
          );
        })}
      </ol>
      <dl className="mt-4 divide-y divide-slate-100">
        <Row
          label="Billing status"
          value={<Badge variant={b.status === "po_declined" ? "danger" : b.status === "cleared_for_dispatch" ? "success" : "info"}>{BILLING_LABEL[b.status]}</Badge>}
        />
        {b.verifiedAt && <Row label="Verified" value={`${userName(db, b.verifiedBy!)} · ${dateTime(b.verifiedAt)}`} />}
        {b.po && <Row label="Purchase order" value={<span className="font-mono text-[12.5px]">{b.po.number}</span>} />}
        {b.po && <Row label="PO amount (incl. GST)" value={money(b.po.amount)} />}
        {b.po && <Row label="Sent to customer" value={`${order.customer.email} · ${dateTime(b.po.sentAt)}`} />}
        {b.po?.decision && (
          <Row label={b.po.decision === "approved" ? "Approved by customer" : "Declined by customer"} value={`${b.po.decidedByName} · ${dateTime(b.po.decidedAt!)}`} />
        )}
        {b.po?.declineReason && <Row label="Decline reason" value={b.po.declineReason} />}
        {b.clearedAt && <Row label="Cleared for dispatch" value={`${userName(db, b.clearedBy!)} · ${dateTime(b.clearedAt)}`} />}
      </dl>
      {b.status === "po_sent" && user.role === "finance" && (
        <div className="mt-4 flex flex-col gap-2 rounded-xl bg-slate-50/80 p-3 ring-1 ring-slate-100 ring-inset sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink-500">{link}</p>
          <Button size="sm" variant="secondary" onClick={() => navigator.clipboard?.writeText(link).then(() => toast.success("Customer approval link copied", order.customer.email))}>
            Copy approval link
          </Button>
        </div>
      )}
    </div>
  );
}

/** Stock confirmation status, shown to the employee for the next dispatch step. */
export function StockBadge({ order }: { order: Order }) {
  if (order.voyage.arrivedAt && order.stock?.status !== "unmatched") return <Badge variant="success">In stock · landed</Badge>;
  if (!order.stock) return <Badge variant="neutral">Not in stock yet</Badge>;
  if (order.stock.status === "requested") return <Badge variant="warning" dot pulse>Stock check with checker</Badge>;
  return order.stock.status === "matched" ? <Badge variant="success">Stock matched</Badge> : <Badge variant="danger">Stock unmatched</Badge>;
}
