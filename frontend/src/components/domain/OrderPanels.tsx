"use client";

import { RoleBadge } from "./badges";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowRight, BellRing, Eye, FileCheck2, FileText, Lock, MoreHorizontal, GitPullRequestArrow, HandCoins, Mail, MessageSquare, Paperclip, PencilLine, ShieldCheck, Truck } from "lucide-react";
import { EvidenceViewer } from "./EvidenceViewer";
import { BillingDocModal, billingDocs } from "./BillingDocs";
import type { BillingDocKind } from "@/domain/pricing";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Select } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { toast } from "@/components/ui/Toast";
import { FilePickButton, toEvidence } from "./EvidenceSlot";
import { EDITABLE_FIELDS, validateEdits, type AvailableAction, type EditableField } from "@/domain/orders";
import { ACTIONS, BILLING_LABEL, billingOf, EVIDENCE_LABEL, pendingApproval, WorkflowError, type ActionId } from "@/domain/workflow";
import { can, PermissionError } from "@/domain/permissions";
import { userName } from "@/domain/selectors";
import { saveOrderEdits } from "@/store/db";
import type { useWorkspace } from "@/hooks/useWorkspace";
import { dateTime, money, relative } from "@/lib/format";
import type { Role, SessionUser } from "@/types/auth";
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
      <Banner tone="sage" icon={<HandCoins />} title="Release before payment approved" meta={`Approved by ${userName(db, f.approvedBy)} · ${relative(f.approvedAt)}`}>
        <p className="mt-1 text-[13px] text-ink-600">
          The vehicle can be released before payment. Reason: <span className="text-ink-800">{f.reason}</span>
        </p>
      </Banner>
    );
  }
  if (!req) return null;
  return (
    <Banner tone="amber" icon={<HandCoins />} title="Release before payment requested" meta={`By ${userName(db, req.requestedBy)} · ${relative(req.requestedAt)}`}>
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

/**
 * Documents on the order, with who attached them. Every role with
 * `evidence.view` can open them; employees and finance can add more.
 */
export function EvidenceList({ db, order, user, run }: { db: Database; order: Order; user: SessionUser; run: Run }) {
  const [kind, setKind] = useState<Evidence["kind"]>("other");
  const [viewing, setViewing] = useState<Evidence | null>(null);
  const canAttach = ACTIONS.attach_evidence.roles.includes(user.role);
  const canView = can(user.role, "evidence.view");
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
              {canView && (
                <Button size="sm" variant="secondary" leftIcon={<Eye />} onClick={() => setViewing(e)}>
                  View
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canView && <EvidenceViewer db={db} evidence={viewing} onClose={() => setViewing(null)} />}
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

const BILLING_STEPS = ["Billing checked", "Quote made", "PO sent", "PO approved", "Ready for release"];
const DOC_LABEL: Record<BillingDocKind, string> = { quote: "Quote", po: "PO", invoice: "Invoice" };

/** Finance billing track: verification, quote, PO, customer approval, dispatch clearance. */
export function BillingPanel({ db, order, user }: { db: Database; order: Order; user: SessionUser }) {
  const b = billingOf(order);
  const [doc, setDoc] = useState<BillingDocKind | null>(null);
  const docs = billingDocs(order);
  // Steps done: older records without a quote count it as done once a PO exists.
  const quoted = !!b.quote || !!b.po || ["po_sent", "po_approved", "po_declined", "cleared_for_dispatch"].includes(b.status);
  const done = [
    b.status !== "pending_verification",
    quoted,
    ["po_sent", "po_approved", "po_declined", "cleared_for_dispatch"].includes(b.status),
    ["po_approved", "cleared_for_dispatch"].includes(b.status),
    b.status === "cleared_for_dispatch",
  ];
  const link = b.po ? `${typeof window === "undefined" ? "" : window.location.origin}/po/${b.po.token}` : "";
  return (
    <div>
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {BILLING_STEPS.map((label, i) => {
          const isDone = done[i];
          return (
            <li
              key={label}
              className={cn(
                "rounded-xl px-3 py-2 text-[12.5px] ring-1 ring-inset",
                isDone ? "bg-sage-50 text-sage-700 ring-sage-200" : "bg-slate-50 text-ink-400 ring-slate-200/80",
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
        {b.verifiedAt && <Row label="Billing checked" value={`${userName(db, b.verifiedBy!)} · ${dateTime(b.verifiedAt)}`} />}
        {b.quote && (
          <Row
            label="Quote"
            value={
              <span>
                <span className="font-mono text-[12.5px]">{b.quote.number}</span> · {money(b.quote.breakdown.total)} · {userName(db, b.quote.createdBy)}
              </span>
            }
          />
        )}
        {b.quote && (
          <Row
            label="Vehicle price"
            value={money(b.quote.breakdown.lines.filter((l) => l.kind === "vehicle").reduce((s, l) => s + l.amount, 0))}
          />
        )}
        {b.po && <Row label="Purchase order" value={<span className="font-mono text-[12.5px]">{b.po.number}</span>} />}
        {b.po && <Row label="PO amount (incl. GST)" value={money(b.po.amount)} />}
        {b.po && <Row label="Sent to customer" value={`${order.customer.email} · ${dateTime(b.po.sentAt)}`} />}
        {b.po?.decision && (
          <Row label={b.po.decision === "approved" ? "Approved by customer" : "Declined by customer"} value={`${b.po.decidedByName} · ${dateTime(b.po.decidedAt!)}`} />
        )}
        {b.po?.declineReason && <Row label="Decline reason" value={b.po.declineReason} />}
        {b.clearedAt && <Row label="Ready for release" value={`${userName(db, b.clearedBy!)} · ${dateTime(b.clearedAt)}`} />}
      </dl>
      {b.status === "po_sent" && user.role === "finance" && (
        <div className="mt-4 flex flex-col gap-2 rounded-xl bg-slate-50/80 p-3 ring-1 ring-slate-100 ring-inset sm:flex-row sm:items-center">
          <p className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink-500">{link}</p>
          <Button size="sm" variant="secondary" onClick={() => navigator.clipboard?.writeText(link).then(() => toast.success("Customer approval link copied", order.customer.email))}>
            Copy approval link
          </Button>
        </div>
      )}
      {docs.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-caption mr-1">Documents</span>
          {docs.map((k) => (
            <Button key={k} size="sm" variant="secondary" leftIcon={<FileText />} onClick={() => setDoc(k)}>
              {DOC_LABEL[k]}
            </Button>
          ))}
        </div>
      )}
      <BillingDocModal db={db} order={order} kind={doc} onClose={() => setDoc(null)} />
    </div>
  );
}

/** Stock confirmation status, shown to the employee for the next dispatch step. */
export function StockBadge({ order }: { order: Order }) {
  if (order.voyage.arrivedAt && order.stock?.status !== "unmatched") return <Badge variant="success">In stock</Badge>;
  if (!order.stock) return <Badge variant="neutral">Not in stock</Badge>;
  if (order.stock.status === "requested") return <Badge variant="warning" dot pulse>Stock check pending</Badge>;
  return order.stock.status === "matched" ? <Badge variant="success">Stock found</Badge> : <Badge variant="danger">Stock not found</Badge>;
}

/* --------------------------------------------------------------- Actions */

/** Decision pairs: the "no" option sits beside the "yes" button. */
const PAIR: Partial<Record<ActionId, ActionId>> = {
  approve_release: "reject_release",
  approve_charges: "reject_charges",
  approve_funding_exception: "reject_funding_exception",
  approve_change: "reject_change",
  confirm_stock_matched: "confirm_stock_unmatched",
};
/** Never the main button — offered as the "no" option or in the More menu. */
const SECONDARY_ONLY: ActionId[] = ["reject_release", "reject_charges", "reject_funding_exception", "reject_change", "confirm_stock_unmatched", "hold_payment", "request_funding_exception", "request_stock_check"];
const DANGER: ActionId[] = ["reject_release", "reject_charges", "reject_funding_exception", "reject_change", "confirm_stock_unmatched", "hold_payment"];
const NO_LABEL: Partial<Record<ActionId, string>> = { confirm_stock_unmatched: "Not found" };
/** Hint for a role's own step when the order's main next step belongs to someone else (parallel work). */
const ACTION_HINT: Partial<Record<ActionId, string>> = {
  verify_billing: "Check the customer, vehicle and freight details for billing.",
  create_quote: "Quote the customer with the vehicle price breakdown.",
  generate_po: "Send the PO to the customer to approve.",
  request_stock_check: "Ask a checker to confirm the vehicle is in stock.",
  confirm_stock_matched: "Confirm whether the vehicle is in stock.",
  approve_change: "Approve or return the requested order change.",
  approve_funding_exception: "Approve or decline release before payment.",
};

type MenuItem = { key: string; label: string; onSelect: () => void; danger?: boolean; icon?: ReactNode };

/**
 * The order's action area, the same on every portal: one main button for the
 * role's next step, its "no" option beside it for decisions, everything else in
 * a small More menu. Only actions the role is allowed to take ever appear.
 */
export function OrderActions({
  actions,
  nextRole,
  nextText,
  role,
  canEditDetails,
  onStart,
  onEdit,
  done,
}: {
  actions: AvailableAction[];
  nextRole: Role;
  nextText: string;
  role: Role;
  canEditDetails: boolean;
  onStart: (a: AvailableAction) => void;
  onEdit: () => void;
  /** Shown instead of the waiting card when the order needs nothing more (e.g. delivered). */
  done?: ReactNode;
}) {
  const primary = actions.find((a) => !a.blocked && !SECONDARY_ONLY.includes(a.id));
  const pairId = primary ? PAIR[primary.id] : undefined;
  const pair = pairId ? actions.find((a) => a.id === pairId && !a.blocked) : undefined;
  const blocked = !primary ? actions.find((a) => a.blocked && !SECONDARY_ONLY.includes(a.id)) : undefined;
  const menu: MenuItem[] = [
    ...actions
      .filter((a) => a !== primary && a !== pair && a !== blocked && !a.blocked)
      .map((a) => ({ key: a.id, label: a.label, danger: DANGER.includes(a.id), onSelect: () => onStart(a) })),
    ...(canEditDetails ? [{ key: "edit", label: "Edit details", icon: <PencilLine className="size-4" />, onSelect: onEdit }] : []),
  ];
  const mine = nextRole === role;

  if (primary || blocked) {
    return (
      <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
        <div className="flex items-center gap-2 sm:justify-end">
          {menu.length > 0 && <MoreMenu items={menu} />}
          {pair && (
            <Button variant="secondary" onClick={() => onStart(pair)}>
              {NO_LABEL[pair.id] ?? pair.label.split(" ")[0]}
            </Button>
          )}
          {primary ? (
            <Button onClick={() => onStart(primary)} rightIcon={<ArrowRight />}>
              {primary.label}
            </Button>
          ) : (
            <Button disabled leftIcon={<Lock />}>
              {blocked!.label}
            </Button>
          )}
        </div>
        {blocked ? (
          <p className="max-w-xs text-right text-[12px] text-red-600">{blocked.blocked}</p>
        ) : (
          (mine || ACTION_HINT[primary!.id]) && <p className="max-w-xs text-right text-caption">Your next step · {mine ? nextText : ACTION_HINT[primary!.id]}</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex shrink-0 items-start gap-2 sm:justify-end">
      {done ?? (
        <div className="max-w-xs rounded-xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/80 ring-inset">
          <div className="flex items-center gap-2">
            <span className="text-[12px] text-ink-500">Waiting on</span>
            <RoleBadge role={nextRole} />
          </div>
          <p className="mt-1 text-[12.5px] leading-snug text-ink-600">{nextText}</p>
        </div>
      )}
      {menu.length > 0 && <MoreMenu items={menu} />}
    </div>
  );
}

/** Small "⋯" menu for less common actions. */
function MoreMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-ink-500 shadow-[0_2px_12px_rgba(0,0,0,0.03)] transition-colors hover:border-slate-300 hover:text-ink-900"
      >
        <MoreHorizontal className="size-4" />
      </button>
      {open && (
        <div role="menu" className="absolute top-full right-0 z-20 mt-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-modal">
          {items.map((it) => (
            <button
              key={it.key}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] transition-colors",
                it.danger ? "text-red-600 hover:bg-red-50" : "text-ink-700 hover:bg-slate-50 hover:text-ink-900",
              )}
            >
              {it.icon}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
