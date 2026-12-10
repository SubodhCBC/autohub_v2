"use client";

import { CountUp } from "@/components/motion/CountUp";
import { RoleBadge } from "./badges";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Banknote, BellRing, Check, CheckCheck, FileText, Lock, MoreHorizontal, GitPullRequestArrow, Mail, MessageSquare, PackageSearch, Paperclip, PauseCircle, PencilLine, ShieldAlert, Trash2, Truck } from "lucide-react";
import { ConfirmDialog } from "./ConfirmDialogs";
import { BillingDocModal, billingDocs } from "./BillingDocs";
import type { BillingDocKind } from "@/domain/pricing";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Textarea } from "@/components/ui/FormControls";
import type { AvailableAction } from "@/domain/orders";
import { ACTIONS, pendingApproval, type ActionId } from "@/domain/workflow";
import { userName } from "@/domain/selectors";
import { dateTime, moneyExact, relative } from "@/lib/format";
import type { Role, SessionUser } from "@/types/auth";
import type { Database, Order, OrderException } from "@/types/domain";
import Link from "@/components/layout/PortalLink";


/* --------------------------------------------------------- Pending change */

/** High-risk edit waiting for a checker: before → after, and the decision for checkers. */
export function PendingChangeBanner({ db, order, user, onDecide, readOnly }: { db: Database; order: Order; user: SessionUser; onDecide: (approve: boolean) => void; readOnly?: boolean }) {
  const req = pendingApproval(db, order.id, "order_change");
  if (!req) return null;
  const isChecker = !readOnly && user.role === "checker";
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
              Return
            </Button>
          </div>
        ))}
    </Banner>
  );
}

/** The checker's clearance hold: why, by whom, and what the employee does next. */
export function ClearanceHoldBanner({ db, order }: { db: Database; order: Order }) {
  const h = order.clearanceHold;
  if (order.stage !== "clearance_hold" || !h) return null;
  return (
    <Banner tone="amber" icon={<PauseCircle />} title="Clearance on hold" meta={`Put on hold by ${userName(db, h.by)} · ${relative(h.at)}`}>
      <p className="mt-1 text-[13px] text-ink-800">{h.reason}</p>
      <p className="mt-1 text-caption">Edit the order to fix it, resolve any open exception, then resubmit for clearance.</p>
    </Banner>
  );
}

/** Payment is on hold with Finance (Awaiting payment). */
export function isPaymentHeld(order: Order) {
  return order.stage === "awaiting_payment" && order.paymentStatus === "held";
}

/**
 * Payment on hold — one card for the whole situation: the hold reason (from the audit trail),
 * the open Finance exception(s) behind it with their Resolve link, and the next step. The order
 * page leaves these exceptions out of its "Progress blocked" banner and Exceptions list, so the
 * same issue never shows three times.
 */
export function PaymentHoldBanner({ db, order, exceptions = [], canResolve }: { db: Database; order: Order; exceptions?: OrderException[]; canResolve?: boolean }) {
  if (!isPaymentHeld(order)) return null;
  const ev = db.audit.find((e) => e.orderId === order.id && e.action === ACTIONS.hold_payment.label);
  const reason = ev?.detail?.trim();
  const blocking = exceptions.some((e) => e.blocking);
  return (
    <Banner tone="amber" icon={<PauseCircle />} title="Payment on hold" meta={ev ? `Put on hold by ${userName(db, ev.actorId)} · ${relative(ev.at)}` : "With Finance"}>
      {/* The reason once — skipped when it's the exception's own wording, shown just below. */}
      {reason && !exceptions.some((e) => e.reason.trim() === reason) && <p className="mt-1.5 text-[13px] font-medium text-ink-800">{reason}</p>}

      {exceptions.length > 0 && (
        <ul className="mt-2.5 space-y-2">
          {exceptions.map((e) => (
            <li key={e.id} className="flex items-center gap-3 rounded-xl border border-amber-200/80 bg-white/80 px-3 py-2.5">
              <span className={cn("size-2 shrink-0 rounded-full", e.blocking ? "bg-red-500" : "bg-amber-400")} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-ink-900">{e.reason}</p>
                <p className="text-[11.5px] text-ink-500">
                  Exception · with {e.ownerRole[0].toUpperCase() + e.ownerRole.slice(1)}
                  {e.blocking && <span className="font-semibold text-red-600"> · Blocking</span>}
                </p>
              </div>
              {canResolve && (
                <Link href={`/exceptions/${e.id}`} className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-ink-900 shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-slate-300">
                  Resolve
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-2 text-[12.5px] text-ink-500">
        {blocking
          ? "Next: resolve the exception, then resume the payment to record the rest and clear it."
          : "Next: resume the payment once it's sorted out."}
      </p>
    </Banner>
  );
}

function Banner({ tone, icon, title, meta, children }: { tone: "violet" | "amber" | "sage"; icon: ReactNode; title: string; meta: string; children: ReactNode }) {
  const tones = {
    violet: "border-violet-200 bg-violet-50 [&_.ic]:bg-violet-100 [&_.ic]:text-violet-700",
    amber: "border-amber-200 bg-amber-50 [&_.ic]:bg-amber-100 [&_.ic]:text-amber-700",
    sage: "border-sage-200 bg-sage-50 [&_.ic]:bg-sage-100 [&_.ic]:text-sage-700",
  };
  return (
    <div role="status" className={cn("mt-4 flex animate-fade-in-down items-start gap-3 rounded-2xl border px-4 py-3.5", tones[tone])}>
      <span className="ic flex size-9 shrink-0 items-center justify-center rounded-xl [&_svg]:size-[18px]">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink-800">{title}</p>
        <p className="text-caption">{meta}</p>
        {children}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Payments */

export function PaymentsList({
  db,
  order,
  canDelete = false,
  onDeletePayment,
}: {
  db: Database;
  order: Order;
  canDelete?: boolean;
  onDeletePayment?: (index: number) => void;
}) {
  const [confirmIdx, setConfirmIdx] = useState<number | null>(null);
  const payments = order.invoice?.payments ?? [];
  if (!order.invoice?.invoiceNo && !payments.length) return null;
  const target = confirmIdx !== null ? payments[confirmIdx] : undefined;
  return (
    <section className="mt-5">
      <div className="mb-2 flex items-center justify-between gap-3">
        <h4 className="text-[13.5px] font-semibold text-ink-900">Payments received</h4>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-ink-600 tabular-nums">{payments.length}</span>
      </div>
      {payments.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center text-[13px] text-ink-400">No payments recorded yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
          {payments.map((p, i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sage-50 text-sage-700 ring-1 ring-sage-100 ring-inset">
                <Banknote className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-[12.5px] font-medium text-ink-800">{p.reference}</p>
                <p className="truncate text-[12px] text-ink-400">
                  {userName(db, p.by)} · {dateTime(p.at)}
                  {p.note && ` · ${p.note}`}
                </p>
                {!!p.attachments?.length && (
                  <p className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-ink-500" title={p.attachments.map((f) => f.fileName).join(", ")}>
                    <Paperclip className="size-3 shrink-0" />
                    {p.attachments.map((f) => f.fileName).join(", ")}
                  </p>
                )}
              </div>
              <span className="shrink-0 text-[14px] font-semibold text-ink-900 tabular-nums">{moneyExact(p.amount)}</span>
              {canDelete && onDeletePayment && (
                <button
                  type="button"
                  onClick={() => setConfirmIdx(i)}
                  aria-label={`Delete payment ${p.reference}`}
                  title="Delete payment entry"
                  className="flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {target && confirmIdx !== null && (
        <ConfirmDialog
          open
          onClose={() => setConfirmIdx(null)}
          onYes={() => {
            onDeletePayment?.(confirmIdx);
            setConfirmIdx(null);
          }}
          icon={<Trash2 />}
          tone="danger"
          title={`Delete payment ${target.reference}?`}
          body="The invoice balance will be recalculated and the order will return to awaiting payment if a balance remains."
          facts={[
            { label: "Order", value: order.id, mono: true },
            { label: "Reference", value: target.reference, mono: true },
            { label: "Amount", value: moneyExact(target.amount) },
            { label: "Recorded", value: `${userName(db, target.by)} · ${dateTime(target.at)}` },
          ]}
          yesLabel="Delete payment"
        />
      )}
    </section>
  );
}

/** Amount + reference form for recording a payment. */
export function PaymentFields({
  balance,
  amount,
  reference,
  onAmount,
  onReference,
  note,
  onNote,
}: {
  balance: number;
  amount: string;
  reference: string;
  onAmount: (v: string) => void;
  onReference: (v: string) => void;
  /** Optional note kept with the payment and in the audit trail. */
  note?: string;
  onNote?: (v: string) => void;
}) {
  const n = Number(amount);
  const over = n > balance + 0.005;
  return (
    <div className="space-y-4">
      <Field label="Amount received (NZD)" required error={over ? `More than the outstanding ${moneyExact(balance)}` : undefined} hint={!over ? `Outstanding ${moneyExact(balance)} — a smaller amount is recorded as a part payment` : undefined}>
        <Input inputMode="decimal" value={amount} invalid={over} onChange={(e) => onAmount(e.target.value.replace(/[^\d.]/g, ""))} className="tabular-nums" />
      </Field>
      <Field label="Payment reference" required hint="Bank or remittance reference — recorded with your name and the time.">
        <Input value={reference} onChange={(e) => onReference(e.target.value)} placeholder="e.g. ANZ-TT-554210" />
      </Field>
      {onNote && (
        <Field label="Note (optional)" hint="Kept with the payment and in the audit trail.">
          <Textarea rows={3} value={note ?? ""} onChange={(e) => onNote(e.target.value)} placeholder="e.g. Paid by the dealer's parent company; remittance emailed separately" />
        </Field>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- Release */

/** Release details and stakeholder notifications — two separate cards. */
export function ReleasePanel({ db, order }: { db: Database; order: Order }) {
  const notices = (db.notices ?? []).filter((n) => n.orderId === order.id);
  const d = order.delivery;
  const emails = notices.filter((n) => n.channel === "email").length;
  return (
    <div className="space-y-4">
      {/* Release details */}
      <section className="rounded-2xl border border-slate-200/80 bg-white px-4 py-1.5 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_12px_-8px_rgb(16_24_40/0.08)] sm:px-5">
        <dl className="divide-y divide-slate-100">
          <Row label="Transporter" value={d?.transporter || "—"} />
          <Row label="Delivery address" value={d?.address || "—"} />
          <Row label="Released" value={order.releasedAt ? dateTime(order.releasedAt) : order.stage === "released" ? "Yes" : <span className="text-ink-400">Not yet</span>} />
        </dl>
      </section>

      {/* Notifications — who was told what, and how */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_12px_-8px_rgb(16_24_40/0.08)]">
        <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset">
            <BellRing className="size-[18px]" />
          </span>
          <div className="min-w-0 flex-1">
            <h4 className="text-[14px] font-semibold text-ink-900">Notifications</h4>
            <p className="text-caption">
              {notices.length ? `${notices.length} sent · ${emails} email · ${notices.length - emails} in-app` : "Sent at each hand-off and on release"}
            </p>
          </div>
          {notices.length > 0 && (
            <span title="All delivered" className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-sage-50 px-2 py-1 text-[11.5px] font-semibold text-sage-700 ring-1 ring-sage-200 ring-inset sm:px-2.5">
              <CheckCheck className="size-3.5" /> <span className="max-sm:sr-only">All delivered</span>
            </span>
          )}
        </header>

        {notices.length === 0 ? (
          <p className="px-4 py-5 text-[13px] text-ink-500 sm:px-5">The team and the customer are notified at each hand-off and when the vehicle is released.</p>
        ) : (
          <ol className="divide-y divide-slate-100 px-4 py-1 sm:px-5">
            {notices.map((n) => {
              const email = n.channel === "email";
              return (
                <li key={n.id} className="flex items-start gap-3.5 py-3.5">
                  <span
                    className={cn(
                      "flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset",
                      email ? "bg-sky-50 text-sky-600 ring-sky-100" : "bg-violet-50 text-violet-600 ring-violet-100",
                    )}
                  >
                    {email ? <Mail className="size-4" /> : <MessageSquare className="size-4" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-[13.5px] leading-snug font-medium text-ink-900">{n.subject}</p>
                      <span className="shrink-0 text-[11.5px] text-ink-400 tabular-nums" title={dateTime(n.at)}>
                        {relative(n.at)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className={cn("rounded-md px-1.5 py-px text-[11px] font-semibold", email ? "bg-sky-50 text-sky-700" : "bg-violet-50 text-violet-700")}>{email ? "Email" : "In-app"}</span>
                      <span className="min-w-0 truncate text-[12px] text-ink-500">To {n.to}</span>
                      <span className="ml-auto inline-flex items-center gap-1 text-[11.5px] font-medium text-sage-600">
                        <Check className="size-3.5" strokeWidth={2.5} /> Sent
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-[13px] text-ink-400">{label}</dt>
      <dd className="min-w-0 text-right text-[13.5px] [overflow-wrap:anywhere] text-ink-800 sm:truncate">{value}</dd>
    </div>
  );
}

export const ReleaseIcon = Truck;

/* ---------------------------------------------------------------- Billing */

const DOC_LABEL: Record<BillingDocKind, string> = { po: "PO", invoice: "Invoice" };

/** The PO the employee generated, what Finance has received, and the invoice once payment clears. */
export function PoPanel({ db, order }: { db: Database; order: Order }) {
  const po = order.billing?.po;
  const inv = order.invoice;
  const [doc, setDoc] = useState<BillingDocKind | null>(null);
  const docs = billingDocs(order);
  if (!po) {
    return <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">The PO shows here once the employee generates it from the price breakdown.</p>;
  }
  // Payments are taken in full, in one go: the order is either awaiting the full amount or paid in full.
  const total = inv?.total ?? po.amount;
  const settled = !!inv && inv.balance <= 0.005 && (inv.payments?.length ?? 0) > 0;
  const lastPay = inv?.payments?.[inv.payments.length - 1];
  return (
    <div className="space-y-5">
      {/* Amounts at a glance */}
      <div className="rounded-xl border border-slate-200 bg-white">
        <div className="grid grid-cols-1 divide-y divide-slate-100 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
          <Amount label="PO amount" sub="incl. GST" value={moneyExact(po.amount)} />
          <Amount
            label="Payment"
            sub={settled ? `Paid in full${lastPay ? ` · ref ${lastPay.reference}` : ""}` : inv?.invoiceNo ? "Awaiting payment in full" : "Invoice not raised yet"}
            value={moneyExact(total)}
            tone={settled ? "sage" : inv?.invoiceNo ? "amber" : undefined}
          />
        </div>
      </div>

      {/* Billing details */}
      <dl className="grid grid-cols-1 gap-x-8 rounded-xl border border-slate-200 bg-slate-50/50 px-4 sm:grid-cols-2">
        <Row label="Purchase order" value={<span className="font-mono text-[12.5px] font-medium">{po.number}</span>} />
        <Row label="Invoice" value={inv?.invoiceNo ? <span className="font-mono text-[12.5px] font-medium">{inv.invoiceNo}</span> : <span className="text-ink-400">Raised by Finance from the PO</span>} />
        <Row label="PO generated" value={`${userName(db, po.generatedBy)} · ${dateTime(po.generatedAt)}`} />
        <Row label="Ledger" value={order.reconciled ? <Badge variant="success">Updated</Badge> : <span className="text-ink-400">Updated when the payment clears</span>} />
      </dl>

      {docs.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[12.5px] font-medium text-ink-500">Documents</span>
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

/** One amount tile in the payment summary. */
function Amount({ label, sub, value, tone }: { label: string; sub: string; value: string; tone?: "sage" | "amber" }) {
  return (
    <div className="px-4 py-3.5">
      <p className="text-[11.5px] font-semibold tracking-[0.06em] text-ink-400 uppercase">{label}</p>
      <p className={cn("mt-1 text-[20px] font-semibold tracking-[-0.02em] tabular-nums", tone === "sage" ? "text-sage-700" : tone === "amber" ? "text-amber-700" : "text-ink-900")}><CountUp value={value} /></p>
      <p className="text-[12px] text-ink-400">{sub}</p>
    </div>
  );
}

/* --------------------------------------------------------------- Actions */

/** Decision pairs: the "no" option sits beside the "yes" button. */
const PAIR: Partial<Record<ActionId, ActionId>> = {
  approve_release: "hold_release",
  approve_change: "reject_change",
  record_payment: "hold_payment",
  confirm_stock_found: "confirm_stock_not_found",
  pass_inspection: "fail_inspection",
};
/** Never the main button — offered as the "no" option or in the More menu. */
const SECONDARY_ONLY: ActionId[] = ["hold_release", "reject_change", "hold_payment", "confirm_stock_not_found", "fail_inspection"];
const DANGER: ActionId[] = ["hold_release", "reject_change", "hold_payment", "confirm_stock_not_found", "fail_inspection"];
const NO_LABEL: Partial<Record<ActionId, string>> = { hold_release: "Put on hold", hold_payment: "Put on hold", reject_change: "Return", confirm_stock_not_found: "Not found", fail_inspection: "Fail" };
/** Hint for a role's own step when the order's main next step belongs to someone else (parallel work). */
const ACTION_HINT: Partial<Record<ActionId, string>> = {
  approve_change: "Approve or return the requested order change.",
  confirm_stock_found: "Confirm whether the vehicle is in stock.",
  pass_inspection: "Risk check on a highest-risk vehicle — pass or fail it.",
};

/** Highest-risk order: the Checker's inspection — requested, passed or failed. */
export function RiskInspectionBanner({ db, order }: { db: Database; order: Order }) {
  const r = order.riskInspection;
  if (!r) return null;
  if (r.status === "requested")
    return (
      <Banner tone="amber" icon={<ShieldAlert />} title="Highest risk — risk check requested" meta={`By ${userName(db, r.requestedBy)} · ${relative(r.requestedAt)}`}>
        <p className="mt-1 text-[13px] text-ink-600">Waiting for the Checker&apos;s risk check. Pricing &amp; PO opens once it passes.</p>
        {r.requestNote && <RiskNote note={r.requestNote} />}
      </Banner>
    );
  return (
    <Banner tone={r.status === "passed" ? "sage" : "amber"} icon={<ShieldAlert />} title={r.status === "passed" ? "Highest risk — risk check passed" : "Highest risk — risk check failed"} meta={`Inspected by ${userName(db, r.checkedBy!)} · ${relative(r.checkedAt!)}`}>
      {r.requestNote && <RiskNote note={r.requestNote} />}
      {r.note && <p className="mt-1 text-[13px] text-ink-700">Checker: {r.note}</p>}
    </Banner>
  );
}

/** The employee's note to the Checker on why the order is highest risk. */
export function RiskNote({ note, label = "Note to the Checker" }: { note: string; label?: string }) {
  return (
    <p className="mt-2 rounded-lg border-l-[3px] border-amber-300 bg-white/70 px-3 py-2 text-[13px] text-ink-700">
      <span className="mb-0.5 block text-[10.5px] font-semibold tracking-[0.08em] text-amber-700 uppercase">{label}</span>
      {note}
    </p>
  );
}

/** Stock check on the order: requested (with the checker), found, or not found. */
export function StockCheckBanner({ db, order }: { db: Database; order: Order }) {
  const s = order.stock;
  if (!s) return null;
  if (s.status === "requested")
    return (
      <Banner tone="amber" icon={<PackageSearch />} title="Stock check requested" meta={`By ${userName(db, s.requestedBy)} · ${relative(s.requestedAt)}`}>
        <p className="mt-1 text-[13px] text-ink-600">Waiting for the Checker to confirm the vehicle is in stock.</p>
      </Banner>
    );
  return (
    <Banner tone={s.status === "found" ? "sage" : "amber"} icon={<PackageSearch />} title={s.status === "found" ? "Stock found" : "Stock not found"} meta={`Checked by ${userName(db, s.checkedBy!)} · ${relative(s.checkedAt!)}`}>
      {s.note && <p className="mt-1 text-[13px] text-ink-700">{s.note}</p>}
    </Banner>
  );
}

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
  hideHint,
  extraMenu = [],
  hideMenu,
}: {
  actions: AvailableAction[];
  nextRole: Role;
  nextText: string;
  role: Role;
  canEditDetails: boolean;
  onStart: (a: AvailableAction) => void;
  onEdit: () => void;
  /** Shown instead of the waiting card when the order needs nothing more (e.g. released). */
  done?: ReactNode;
  /** The step card already says what to do; skip the hint line under the buttons. */
  hideHint?: boolean;
  /** Extra items for the ⋯ menu (e.g. Raise exception). */
  extraMenu?: MenuItem[];
  /** Leave out the ⋯ menu entirely (only the main step buttons). */
  hideMenu?: boolean;
}) {
  const primary = actions.find((a) => !a.blocked && !SECONDARY_ONLY.includes(a.id));
  const blocked = !primary ? actions.find((a) => a.blocked && !SECONDARY_ONLY.includes(a.id)) : undefined;
  // The "no" option stays available even when the main step is blocked (e.g. put on hold).
  const main = primary ?? blocked;
  const pairId = main ? PAIR[main.id] : undefined;
  const pair = pairId ? actions.find((a) => a.id === pairId && !a.blocked) : undefined;
  const menu: MenuItem[] = [
    ...actions
      .filter((a) => a !== primary && a !== pair && a !== blocked && !a.blocked)
      .map((a) => ({ key: a.id, label: a.label, danger: DANGER.includes(a.id), onSelect: () => onStart(a) })),
    ...(canEditDetails ? [{ key: "edit", label: "Edit details", icon: <PencilLine className="size-4" />, onSelect: onEdit }] : []),
    ...extraMenu,
  ];
  const mine = nextRole === role;

  if (primary || blocked) {
    return (
      <div className="flex shrink-0 flex-col items-stretch gap-2 sm:items-end">
        <div className="flex items-center gap-2 sm:justify-end">
          {!hideMenu && menu.length > 0 && <MoreMenu items={menu} />}
          {pair && (
            <Button variant="secondary" onClick={() => onStart(pair)} className="max-sm:flex-1">
              {NO_LABEL[pair.id] ?? pair.label}
            </Button>
          )}
          {primary ? (
            <Button onClick={() => onStart(primary)} rightIcon={<ArrowRight />} className="max-sm:flex-1">
              {primary.label}
            </Button>
          ) : (
            <Button disabled leftIcon={<Lock />} className="max-sm:flex-1">
              {blocked!.label}
            </Button>
          )}
        </div>
        {blocked ? (
          <p className="text-[12px] text-red-600 sm:max-w-xs sm:text-right">{blocked.blocked}</p>
        ) : (
          !hideHint && (mine || ACTION_HINT[primary!.id]) && <p className="text-caption sm:max-w-xs sm:text-right">Your next step · {mine ? nextText : ACTION_HINT[primary!.id]}</p>
        )}
      </div>
    );
  }

  return (
    <div className="flex shrink-0 items-start gap-2 sm:justify-end">
      {done ?? (hideHint ? null : (
        <div className="max-w-xs rounded-xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/80 ring-inset">
          <div className="flex items-center gap-2">
            <span className="text-[12px] text-ink-500">Waiting on</span>
            <RoleBadge role={nextRole} />
          </div>
          <p className="mt-1 text-[12.5px] leading-snug text-ink-600">{nextText}</p>
        </div>
      ))}
      {!hideMenu && menu.length > 0 && <MoreMenu items={menu} />}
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
        <div role="menu" className="absolute right-0 bottom-full z-30 mb-2 w-60 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-modal">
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
