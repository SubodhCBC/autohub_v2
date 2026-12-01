"use client";

import { RoleBadge } from "./badges";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, BellRing, Eye, FileCheck2, FileText, Lock, MoreHorizontal, GitPullRequestArrow, Mail, MessageSquare, PackageSearch, Paperclip, PauseCircle, PencilLine, Truck } from "lucide-react";
import { EvidenceViewer } from "./EvidenceViewer";
import { BillingDocModal, billingDocs } from "./BillingDocs";
import type { BillingDocKind } from "@/domain/pricing";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Select, Textarea } from "@/components/ui/FormControls";
import { FilePickButton, toEvidence } from "./EvidenceSlot";
import type { AvailableAction } from "@/domain/orders";
import { ACTIONS, EVIDENCE_LABEL, pendingApproval, type ActionId } from "@/domain/workflow";
import { can } from "@/domain/permissions";
import { userName } from "@/domain/selectors";
import type { useWorkspace } from "@/hooks/useWorkspace";
import { dateTime, money, moneyExact, relative } from "@/lib/format";
import type { Role, SessionUser } from "@/types/auth";
import type { Database, Evidence, Order } from "@/types/domain";

type Run = ReturnType<typeof useWorkspace>["run"];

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

/** Payment on hold with Finance: the reason given (from the audit trail). */
export function PaymentHoldBanner({ db, order }: { db: Database; order: Order }) {
  if (order.stage !== "awaiting_payment" || order.paymentStatus !== "held") return null;
  const ev = db.audit.find((e) => e.orderId === order.id && e.action === ACTIONS.hold_payment.label);
  return (
    <Banner tone="amber" icon={<PauseCircle />} title="Payment on hold" meta={ev ? `Put on hold by ${userName(db, ev.actorId)} · ${relative(ev.at)}` : "With Finance"}>
      {ev?.detail && <p className="mt-1 text-[13px] text-ink-800">{ev.detail}</p>}
      <p className="mt-1 text-caption">Finance sorts it out and resumes the payment. Nothing else moves until then.</p>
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
export function EvidenceList({ db, order, user, run, readOnly }: { db: Database; order: Order; user: SessionUser; run: Run; readOnly?: boolean }) {
  const [kind, setKind] = useState<Evidence["kind"]>("other");
  const [viewing, setViewing] = useState<Evidence | null>(null);
  const canAttach = !readOnly && ACTIONS.attach_evidence.roles.includes(user.role);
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
      {canAttach && order.stage !== "released" && (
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
              {p.note && <span className="block truncate text-caption">{p.note}</span>}
            </span>
            <span className="shrink-0 text-ink-800 tabular-nums">{money(p.amount)}</span>
          </li>
        ))}
      </ul>
    </div>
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

/** Release details and stakeholder notifications. */
export function ReleasePanel({ db, order }: { db: Database; order: Order }) {
  const notices = (db.notices ?? []).filter((n) => n.orderId === order.id);
  const d = order.delivery;
  return (
    <div>
      <dl className="divide-y divide-slate-100">
        <Row label="Transporter" value={d?.transporter || "—"} />
        <Row label="Delivery address" value={d?.address || "—"} />
        <Row label="Released" value={order.releasedAt ? dateTime(order.releasedAt) : order.stage === "released" ? "Yes" : <span className="text-ink-400">Not yet</span>} />
      </dl>
      <p className="text-overline mt-5 mb-1 flex items-center gap-1.5">
        <BellRing className="size-3" /> Notifications
      </p>
      {notices.length === 0 ? (
        <p className="text-caption">The team and the customer are notified at each hand-off and when the vehicle is released.</p>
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
  const paid = (inv?.payments ?? []).reduce((t, p) => t + p.amount, 0);
  return (
    <div>
      <dl className="divide-y divide-slate-100">
        <Row label="Purchase order" value={<span className="font-mono text-[12.5px]">{po.number}</span>} />
        <Row label="PO amount (incl. GST)" value={moneyExact(po.amount)} />
        <Row label="Generated" value={`${userName(db, po.generatedBy)} · ${dateTime(po.generatedAt)}`} />
        {inv && <Row label="Received" value={moneyExact(paid)} />}
        {inv && <Row label="Balance" value={<span className={inv.balance > 0 ? "text-amber-700" : "text-sage-700"}>{moneyExact(inv.balance)}</span>} />}
        <Row label="Invoice" value={inv?.invoiceNo ? <span className="font-mono text-[12.5px]">{inv.invoiceNo}</span> : <span className="text-ink-400">Generated by Finance from the PO</span>} />
        <Row label="Ledger" value={order.reconciled ? <span className="text-sage-700">Updated</span> : <span className="text-ink-400">Updated when the payment clears</span>} />
      </dl>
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

/* --------------------------------------------------------------- Actions */

/** Decision pairs: the "no" option sits beside the "yes" button. */
const PAIR: Partial<Record<ActionId, ActionId>> = {
  approve_release: "hold_release",
  approve_change: "reject_change",
  record_payment: "hold_payment",
  clear_payment: "hold_payment",
  confirm_stock_found: "confirm_stock_not_found",
};
/** Never the main button — offered as the "no" option or in the More menu. */
const SECONDARY_ONLY: ActionId[] = ["hold_release", "reject_change", "hold_payment", "confirm_stock_not_found"];
const DANGER: ActionId[] = ["hold_release", "reject_change", "hold_payment", "confirm_stock_not_found"];
const NO_LABEL: Partial<Record<ActionId, string>> = { hold_release: "Put on hold", hold_payment: "Put on hold", reject_change: "Return", confirm_stock_not_found: "Not found" };
/** Hint for a role's own step when the order's main next step belongs to someone else (parallel work). */
const ACTION_HINT: Partial<Record<ActionId, string>> = {
  approve_change: "Approve or return the requested order change.",
  confirm_stock_found: "Confirm whether the vehicle is in stock.",
};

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
          {menu.length > 0 && <MoreMenu items={menu} />}
          {pair && (
            <Button variant="secondary" onClick={() => onStart(pair)}>
              {NO_LABEL[pair.id] ?? pair.label}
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
          !hideHint && (mine || ACTION_HINT[primary!.id]) && <p className="max-w-xs text-right text-caption">Your next step · {mine ? nextText : ACTION_HINT[primary!.id]}</p>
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
