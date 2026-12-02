"use client";

import { RaiseExceptionModal } from "@/components/domain/RaiseException";
import { ActionFlow } from "@/components/domain/ActionFlow";
import { LaterFieldsForm, laterValues } from "@/components/domain/LaterFieldsForm";
import { stepCopy } from "@/components/domain/stepCopy";
import { EvidenceViewer } from "@/components/domain/EvidenceViewer";
import { chargesOnlyBreakdown, DEFAULT_TERMS } from "@/domain/pricing";
import { InvoicePreview } from "@/components/domain/TaxInvoice";
import { PaymentReview } from "@/components/domain/PaymentReview";
import { ClearPaymentReview } from "@/components/domain/ClearPaymentReview";
import { useState, type ReactNode } from "react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  ClipboardList,
  ShieldCheck,
  Building2,
  CarFront,
  CircleCheck,
  Plus,
  FileCheck2,
  FileText,
  Mail,
  MapPin,
  Phone,
  ReceiptText,
  ScrollText,
  Ship,
  ShieldAlert,
  TriangleAlert,
  Check,
  Info,
  PencilLine,
  Trash2,
  Truck,
  UserRound,
  Workflow,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { Card } from "@/components/ui/Card";
import { toast } from "@/components/ui/Toast";
import { EXCEPTION_TYPE_LABEL, PaymentBadge, SeverityBadge } from "@/components/domain/badges";
import { OrderProgress, OrderStepper } from "@/components/domain/OrderProgress";
import { StatusBadge } from "@/components/domain/badges";
import { approvalGroupOf, queueFor, type QueueGroup } from "@/domain/queue";
import { actionsFor, nextStep, provenanceOf, type AvailableAction } from "@/domain/orders";
import { can } from "@/domain/permissions";
import { usePortalRouter } from "@/hooks/usePortal";
import { ClearanceHoldBanner, PaymentHoldBanner, StockCheckBanner, EvidenceList, OrderActions, PaymentsList, PendingChangeBanner, PoPanel, ReleasePanel } from "@/components/domain/OrderPanels";
import { ACTIONS, actionLabel, blockingExceptions, catalogueCharges, invoiceNoFor, isOverride, statusOf, STATUS_STEPS, type ActionId } from "@/domain/workflow";
import { columnOf, ORDER_FIELDS, SECTION_LABEL, type OrderFieldSection } from "@/domain/imports";
import { userName, vehicleName } from "@/domain/selectors";
import { date, dateTime, money, moneyExact, relative } from "@/lib/format";
import { ROLE_LABELS, type SessionUser } from "@/types/auth";
import type { Database, Evidence, Order, OrderException, Provenance } from "@/types/domain";

type Run = ReturnType<typeof useWorkspace>["run"];

const GST = 0.15;

/* Actions that ask for input before running. */
const NEEDS_INPUT: Partial<Record<ActionId, { field: string; required: boolean; placeholder: string }>> = {
  hold_payment: { field: "Why is the payment on hold?", required: true, placeholder: "e.g. Payment received short" },
  hold_release: { field: "Why is the clearance on hold?", required: true, placeholder: "e.g. Biosecurity certificate doesn't match the chassis number" },
  resubmit_release: { field: "What was fixed? (optional)", required: false, placeholder: "e.g. Correct biosecurity certificate attached" },
  reject_change: { field: "Reason", required: true, placeholder: "Why is this change being returned?" },
  confirm_stock_not_found: { field: "What didn't match?", required: true, placeholder: "e.g. Vehicle not in the yard; chassis differs" },
};

/* Sign-offs and hand-offs open a short confirm with an optional comment. */
/** Steps where the role fills its after-creation fields: shipping (employee) or inspection (checker). */
const RECORD_STEPS: ActionId[] = ["request_release", "resubmit_release", "approve_release"];

const CONFIRM_ONLY: ActionId[] = ["validate", "generate_po", "generate_invoice", "clear_payment", "resume_payment", "request_release", "approve_release", "approve_change", "release_vehicle", "confirm_stock_found"];

/** What happens when the step is confirmed — shown at the top of every step's confirmation. */
const CONFIRM_TEXT: Partial<Record<ActionId, string>> = {
  validate: "The order details are confirmed. The order moves to Pricing, where you set the price breakdown.",
  generate_po: "The PO is generated from this price breakdown and sent to Finance, who raise the invoice.",
  generate_invoice: "The invoice is raised from the PO, posted to the ledger and emailed to the customer. The order moves to Awaiting payment.",
  record_payment: "The payment is recorded against the invoice. Once the balance is paid in full, the order moves to Clear payment.",
  clear_payment: "The payment is cleared and the ledger is updated. The employee is told to request the release.",
  hold_payment: "The payment goes on hold. Nothing moves until Finance resumes it.",
  resume_payment: "The hold is lifted and the order goes back to where it was with Finance.",
  request_release: "The order is sent to the Checker for release clearance.",
  approve_release: "The vehicle is cleared for release. The employee is notified to release it.",
  hold_release: "The clearance goes on hold and the order goes back to the employee with your reason.",
  resubmit_release: "The order goes back to the Checker for release clearance.",
  release_vehicle: "The vehicle is released and the customer is notified. This completes the order.",
  approve_change: "The requested change is applied to the order.",
  reject_change: "The requested change is returned and nothing on the order changes.",
  confirm_stock_found: "The vehicle is confirmed in stock and the employee is notified.",
  confirm_stock_not_found: "The vehicle is marked not found and the employee is notified with your note.",
};

const SUCCESS: Partial<Record<ActionId, string>> = {
  validate: "Details confirmed — set the price breakdown",
  edit_charges: "Price breakdown saved",
  generate_po: "PO generated and sent to Finance",
  generate_invoice: "Invoice generated and sent to the customer",
  record_payment: "Payment recorded",
  clear_payment: "Payment cleared — the employee can request the release",
  hold_payment: "Payment placed on hold",
  resume_payment: "Payment resumed",
  request_release: "Release requested — sent to the Checker",
  approve_release: "Clearance approved — the employee can release the vehicle",
  hold_release: "Clearance on hold — sent back to the employee",
  resubmit_release: "Resubmitted for clearance",
  release_vehicle: "Vehicle released — customer notified",
  approve_change: "Order change approved and applied",
  confirm_stock_found: "Stock found — the employee is notified",
  confirm_stock_not_found: "Stock not found — the employee is notified",
  reject_change: "Order change returned",
};

/**
 * One order, in two modes:
 * - "view" (/orders/AH-…): read-only — the order's record, no status actions.
 * - "work" (/queue/AH-…, /approvals/AH-…): the same page with the step's actions.
 */
export function OrderDetailPage({ mode = "view" }: { mode?: "view" | "work" }) {
  const { id } = useParams<{ id: string }>();
  const { db, user, run } = useWorkspace();
  if (!db || !user) return null;
  const order = db.orders.find((o) => o.id === id);
  if (!order) {
    return (
      <Card>
        <EmptyState
          icon={<CarFront />}
          title="Order not found"
          description={`We couldn't find ${id}.`}
          action={
            <Link href="/orders" className="text-sm font-semibold text-brand-600">
              Back to orders
            </Link>
          }
        />
      </Card>
    );
  }
  return <OrderView db={db} user={user} order={order} run={run} work={mode === "work"} />;
}

/* ------------------------------------------------------------------ */

/** Icon for each of the five steps (tabs): Order · Price · Payment · Clearance · Release. */
const STEP_ICON: ReactNode[] = [<ClipboardList key="0" />, <ReceiptText key="1" />, <FileText key="2" />, <ShieldCheck key="3" />, <Truck key="4" />];

/** A small white card inside a step (e.g. Vehicle, Voyage, Customer on the Order tab). */
function InfoCard({ icon, title, action, className, children }: { icon: ReactNode; title: string; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cn("min-w-0 rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgb(17_19_24/0.04)] transition-shadow hover:shadow-[0_6px_20px_-10px_rgb(17_19_24/0.15)] sm:p-5", className)}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[11.5px] font-semibold tracking-[0.06em] text-ink-400 uppercase">
          <span className="flex size-7 items-center justify-center rounded-lg bg-slate-50 text-ink-600 ring-1 ring-slate-200/80 ring-inset [&_svg]:size-[15px]">{icon}</span>
          {title}
        </p>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A block inside the step card, with an optional title row. */
function Sub({ title, icon, action, children }: { title?: string; icon?: ReactNode; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="border-t border-slate-100 px-5 py-5 first-of-type:border-t-0 sm:px-7 sm:py-6">
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title ? (
            <p className="flex items-center gap-2 text-[14px] font-semibold text-ink-900 [&_svg]:size-4 [&_svg]:text-ink-400">
              {icon}
              {title}
            </p>
          ) : (
            <span />
          )}
          {action}
        </div>
      )}
      {children}
    </div>
  );
}


/** One line of a spec sheet: quiet label on the left, value on the right. */
function Spec({ label, value, mono, prov, db, createdAt, dense }: { label: string; value: ReactNode; mono?: boolean; prov?: Provenance; db?: Database; createdAt?: string; dense?: boolean }) {
  const edited = !!prov && !!createdAt && prov.at !== createdAt;
  const title = prov && db ? `${edited ? "Changed" : "Entered"} by ${userName(db, prov.by)} · ${dateTime(prov.at)} · ${prov.source === "import" ? "File import" : "Manual entry"}` : undefined;
  return (
    <div className={cn("flex items-baseline justify-between gap-4", dense ? "py-2" : "py-2.5")} title={title}>
      <dt className="flex shrink-0 items-center gap-1.5 text-[13px] text-ink-400">
        {label}
        {edited && <span className="size-1.5 rounded-full bg-sky-400" aria-label="Changed after capture" />}
      </dt>
      <dd className={cn("min-w-0 truncate text-right text-[13.5px] text-ink-800", mono && "font-mono text-[12.5px] tracking-tight")}>{value}</dd>
    </div>
  );
}

const RECORD_SECTIONS: OrderFieldSection[] = ["order", "customer", "vehicle", "freight", "inspection"];

/** The order's other source-record fields, grouped like the Create order form. Hidden when there are none. */
function RecordCard({ record }: { record?: Record<string, string> }) {
  if (!record || !Object.keys(record).length) return null;
  const groups = RECORD_SECTIONS.map((sec) => ({
    sec,
    fields: ORDER_FIELDS.filter((f) => f.section === sec && record[columnOf(f)]).map((f) => ({
      label: f.label,
      value: f.options?.find((o) => o.value === record[columnOf(f)])?.label ?? record[columnOf(f)],
    })),
  })).filter((g) => g.fields.length);
  return (
    <InfoCard className="lg:col-span-3" icon={<ClipboardList />} title="Order record">
      <div className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
        {groups.map((g) => (
          <SpecGroup key={g.sec} title={SECTION_LABEL[g.sec]}>
            {g.fields.map((f) => (
              <Spec dense key={f.label} label={f.label} value={f.value} />
            ))}
          </SpecGroup>
        ))}
      </div>
    </InfoCard>
  );
}

function SpecGroup({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      {title && <p className="text-overline mb-1">{title}</p>}
      <dl className="divide-y divide-slate-100">{children}</dl>
    </div>
  );
}


/**
 * Generate PO confirmation: the purchase order as Finance will receive it —
 * buyer, vehicle and every line — beside the total and where it goes next.
 * Figures are the same breakdown the page shows, to the cent.
 */
function PoPreview({ order: o, breakdown, by, comment, onComment }: { order: Order; breakdown: ReturnType<typeof chargesOnlyBreakdown>; by: string; comment: string; onComment: (v: string) => void }) {
  const lines = breakdown.lines;
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
        <header className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50 px-5 py-4">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.14em] text-ink-400 uppercase">Purchase order</p>
            <p className="mt-0.5 font-mono text-[17px] font-semibold text-ink-900">PO-{o.id.slice(3)}</p>
          </div>
          <div className="text-right text-[12px] text-ink-500">
            <p>{date(new Date().toISOString())}</p>
            <p>Prepared by {by}</p>
          </div>
        </header>
        <div className="grid grid-cols-1 gap-4 border-b border-slate-100 px-5 py-4 text-[13px] sm:grid-cols-2">
          <div className="min-w-0">
            <p className="text-overline mb-1">Bill to</p>
            <p className="truncate font-semibold text-ink-900">{o.customer.name}</p>
            <p className="truncate text-ink-600">{o.customer.contact}</p>
            <p className="truncate text-ink-500">{o.customer.email}</p>
          </div>
          <div className="min-w-0">
            <p className="text-overline mb-1">Vehicle</p>
            <p className="truncate font-semibold text-ink-900">{vehicleName(o)}</p>
            <p className="truncate font-mono text-[12px] text-ink-600">{o.vehicle.vin}</p>
            <p className="truncate text-ink-500">
              {o.voyage.vessel} · {o.voyage.originPort} → {o.voyage.destinationPort}
            </p>
          </div>
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-slate-100 text-[11px] font-semibold tracking-[0.06em] text-ink-400 uppercase">
              <th className="w-10 px-5 py-2.5 text-left font-semibold">#</th>
              <th className="py-2.5 text-left font-semibold">Description</th>
              <th className="px-5 py-2.5 text-right font-semibold">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {lines.map((l, i) => (
              <tr key={l.code}>
                <td className="px-5 py-2.5 text-ink-400 tabular-nums">{i + 1}</td>
                <td className="py-2.5 text-ink-800">{l.label}</td>
                <td className="px-5 py-2.5 text-right text-ink-900 tabular-nums">{moneyExact(l.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="space-y-1.5 border-t border-slate-200 bg-slate-50/60 px-5 py-4 text-[13px]">
          <div className="flex justify-between">
            <dt className="text-ink-500">Subtotal (excl. GST)</dt>
            <dd className="text-ink-800 tabular-nums">{moneyExact(breakdown.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-500">GST {Math.round(breakdown.gstRate * 100)}%</dt>
            <dd className="text-ink-800 tabular-nums">{moneyExact(breakdown.gst)}</dd>
          </div>
          <div className="flex items-baseline justify-between border-t border-slate-200 pt-2.5">
            <dt className="font-semibold text-ink-900">Total (NZD, incl. GST)</dt>
            <dd className="text-[20px] font-semibold tracking-[-0.02em] text-ink-900 tabular-nums">{moneyExact(breakdown.total)}</dd>
          </div>
        </dl>
      </section>

      <aside className="flex flex-col gap-4">
        <div className="rounded-2xl bg-brand-700 p-5 text-white shadow-[0_12px_30px_-12px_rgb(229_39_26/0.6)]">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-white/70 uppercase">PO total</p>
          <p className="mt-1 text-[28px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{moneyExact(breakdown.total)}</p>
          <p className="mt-2 text-[12.5px] text-white/80">
            {lines.length} {lines.length === 1 ? "line" : "lines"} · incl. {moneyExact(breakdown.gst)} GST
          </p>
        </div>
        <ol className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-[13px]">
          {[
            ["Sent to", "Finance team"],
            ["Order moves to", "Invoice pending"],
            ["Then", "Finance raises the invoice, records the payment and clears it"],
          ].map(([k, v], i) => (
            <li key={k} className="flex gap-3">
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-ink-600">{i + 1}</span>
              <span className="min-w-0">
                <span className="block text-[11.5px] text-ink-400">{k}</span>
                <span className="block font-medium text-ink-800">{v}</span>
              </span>
            </li>
          ))}
        </ol>
        <Field label="Comment (optional)" hint="Kept in the audit trail.">
          <Textarea rows={3} value={comment} onChange={(e) => onComment(e.target.value)} placeholder="Anything Finance should know?" />
        </Field>
      </aside>
    </div>
  );
}

/** Top card when an order is opened from a work-queue group: the group, the status and the order in brief. */
function QueueOrderCard({ group, order: o, turn, mine, blocked }: { group: Pick<QueueGroup, "label">; order: Order; turn: string; mine: boolean; blocked: boolean }) {
  const facts: { label: string; value: ReactNode; sub?: ReactNode; mono?: boolean }[] = [
    { label: "Order", value: o.id, sub: `Created ${relative(o.createdAt)}` },
    { label: "Vehicle", value: vehicleName(o), sub: <span className="font-mono text-[11.5px] tracking-tight">{o.vehicle.vin}</span> },
    { label: "Customer", value: o.customer.name, sub: o.customer.region },
  ];
  return (
    <section aria-label={group.label} className={cn(cardSurface, "hover:translate-y-0 lg:sticky lg:top-24", mine && !blocked && "border-brand-200")}>
      <div className="flex flex-col gap-3 border-b border-line bg-slate-50/90 px-5 py-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink-900">{group.label}</h2>
          <StatusBadge order={o} />
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset",
              blocked ? "bg-red-50 text-red-700 ring-red-100" : mine ? "bg-brand-50 text-brand-700 ring-brand-100" : "bg-slate-50 text-ink-500 ring-slate-200",
            )}
          >
            {blocked ? "Blocked by an exception" : turn}
          </span>
        </div>
        <OrderProgress order={o} blocked={blocked} />
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-3 lg:grid-cols-1">
        {facts.map((f) => (
          <div key={f.label} className="min-w-0">
            <dt className="text-[11.5px] font-medium tracking-[0.04em] text-ink-400 uppercase">{f.label}</dt>
            <dd className="mt-1 truncate text-[14px] font-semibold text-ink-900">{f.value}</dd>
            {f.sub && <dd className="text-caption truncate">{f.sub}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}

function OrderView({ db, user, order: o, run, work }: { db: Database; user: SessionUser; order: Order; run: Run; work: boolean }) {
  const [pending, setPending] = useState<AvailableAction | null>(null);
  const [input, setInput] = useState("");
  /** Shipping (employee) or inspection (checker) fields filled on this step. */
  const [recordInput, setRecordInput] = useState<Record<string, string>>({});
  const [resolving, setResolving] = useState<OrderException | null>(null);
  const [note, setNote] = useState("");
  // Price & PO › Pricing: the price breakdown is edited inline and saved with "Generate PO".
  // Shown as a read-only list first; "Edit" turns the lines into inputs.
  const [priceEditing, setPriceEditing] = useState(false);
  const [priceDraft, setPriceDraft] = useState<{ code: string; label: string; amount: string }[]>(() =>
    (o.charges.length ? o.charges : catalogueCharges()).map((c) => ({ code: c.code, label: c.label, amount: String(c.amount) })),
  );
  const router = usePortalRouter();
  const [raising, setRaising] = useState(false);
  const canRaise = ACTIONS.raise_exception.roles.includes(user.role);
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const [dueDays, setDueDays] = useState<number>(DEFAULT_TERMS);
  const [fundsChecked, setFundsChecked] = useState(false);
  const [viewingDoc, setViewingDoc] = useState<Evidence | null>(null);
  const canViewEvidence = can(user.role, "evidence.view");
  const canEditDetails = work && can(user.role, "orders.edit") && o.stage !== "released";
  const p = (field: string) => ({ prov: provenanceOf(o, field), db, createdAt: o.createdAt });
  const threshold = db.settings.overrideThresholdPct;
  const canEditCharges = work && ACTIONS.edit_charges.roles.includes(user.role) && !!ACTIONS.edit_charges.from?.includes(o.stage);

  const draftCharges = priceDraft.map((c) => ({ code: c.code, label: c.label.trim(), amount: Number(c.amount) || 0 }));
  const draftBreakdown = chargesOnlyBreakdown({ ...o, charges: draftCharges });
  const draftChanged = draftCharges.length !== o.charges.length || draftCharges.some((c, i) => o.charges[i]?.code !== c.code || o.charges[i]?.amount !== c.amount);

  /** Save the inline breakdown (only when it changed). Returns false if saving failed. */
  function savePriceDraft(quiet = false) {
    if (!draftChanged) return true;
    if (priceDraft.some((c) => !c.label.trim())) {
      toast.error("Add a description", "Every item in the price breakdown needs a description.");
      return false;
    }
    const changed = draftCharges.filter((c) => isOverride(c.code, c.amount, threshold)).map((c) => c.label);
    const reason = changed.length ? `Off price list: ${changed.join(", ")}` : "Charges set from the price list";
    return run("edit_charges", o.id, { charges: draftCharges, reason }, quiet ? undefined : "Price breakdown saved");
  }

  const actor = { id: user.id, role: user.role };
  const actions = actionsFor(db, actor, o).map((a) =>
    a.id === "generate_po" && canEditCharges && draftBreakdown.total > 0 && a.blocked === "Set the price breakdown first." ? { ...a, blocked: null } : a,
  );
  const blockers = blockingExceptions(db, o.id);
  const exceptions = db.exceptions.filter((e) => e.orderId === o.id);
  const events = db.audit.filter((e) => e.orderId === o.id);
  const next = nextStep(o);
  const releaseGate = (o.stage === "payment_cleared" || o.stage === "clearance" || o.stage === "clearance_hold") && blockers.length > 0;
  const subtotal = o.charges.reduce((s, c) => s + c.amount, 0);
  const st = statusOf(o);
  // Tabs follow the order: they open on the current step, and move on when it does.
  const [pick, setPick] = useState<{ step: number; from: number } | null>(null);
  // Price & PO (Draft or Pricing, nothing blocking): only the price breakdown — no order tabs, banners or exceptions.
  const pricingView = canEditCharges && blockingExceptions(db, o.id).length === 0;
  const sel = pricingView ? 1 : pick && pick.from === st.step ? pick.step : st.step;
  const pickStep = (i: number) => setPick({ step: i, from: st.step });
  const isCurrent = pricingView || sel === st.step;
  const stepDone = sel < st.step || o.stage === "released";
  // Whose turn it is on the current step: yours, or the team's that holds it.
  // Order changes and stock checks wait for the checker at any stage — while one is open it's
  // the checker's decision, even though the order itself is with another team.
  const sideRequests = user.role === "checker" ? db.approvals.filter((a) => a.orderId === o.id && a.status === "pending" && a.kind !== "release") : [];
  const sideTask = sideRequests.some((a) => a.kind === "order_change")
    ? "Approve or return the requested order change."
    : sideRequests.some((a) => a.kind === "stock_check")
      ? "Confirm the vehicle is in stock — or mark it not found with a note."
      : null;
  const turnChip = sideTask ? "Your decision" : st.owner === user.role ? "Your step" : st.owner === "none" ? st.label : `With ${ROLE_LABELS[st.owner]}`;
  // Where this role works on the order, when it has something to do now.
  const workHref = actions.some((a) => !a.blocked) ? (user.role === "checker" ? `/approvals/${o.id}` : can(user.role, "queue.view") ? `/queue/${o.id}` : undefined) : undefined;
  const openEx = exceptions.filter((e) => e.status === "open");
  const release = db.approvals.filter((a) => a.orderId === o.id && a.kind === "release").sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0];
  const edited = ["vehicle.model", "vehicle.year", "vehicle.colour", "vehicle.odometerKm", "vehicle.vin", "vehicle.valueNzd", "voyage.vessel", "voyage.voyageNo", "voyage.destinationPort", "voyage.eta", "voyage.arrivedAt"].some((f) => {
    const pr = provenanceOf(o, f);
    return !!pr && pr.at !== o.createdAt;
  });

  function start(a: AvailableAction) {
    if (a.blocked) {
      toast.error("Not available", a.blocked);
      return;
    }
    if (NEEDS_INPUT[a.id] || CONFIRM_ONLY.includes(a.id) || a.id === "record_payment") {
      setInput("");
      if (a.id === "record_payment") {
        setPayAmount(String(o.invoice?.balance ?? ""));
        setPayRef("");
      }
      if (a.id === "generate_invoice") setDueDays(DEFAULT_TERMS);
      if (a.id === "clear_payment") setFundsChecked(false);
      if (RECORD_STEPS.includes(a.id)) setRecordInput(laterValues(o, user.role));
      setPending(a);
      return;
    }
    run(a.id, o.id, undefined, SUCCESS[a.id]);
  }

  /** Review screen check before the confirmation. */
  function reviewOk() {
    if (pending?.id === "generate_po") {
      if (priceDraft.some((c) => !c.label.trim())) {
        toast.error("Add a description", "Every item in the price breakdown needs a description.");
        return false;
      }
      if (draftBreakdown.total <= 0) {
        toast.error("Set the price breakdown", "The PO total must be more than zero.");
        return false;
      }
    }
    return true;
  }

  /** Final confirmation: perform the step. The success screen replaces the toast. */
  function confirm() {
    if (!pending) return false;
    if (pending.id === "generate_po" && !savePriceDraft(true)) return false;
    const payload =
      pending.id === "record_payment"
        ? { amount: Number(payAmount), reference: payRef.trim(), reason: input.trim() || undefined }
        : pending.id === "generate_invoice"
          ? { dueDays, reason: input.trim() || undefined }
          : RECORD_STEPS.includes(pending.id)
            ? { reason: input.trim() || undefined, record: recordInput }
            : input.trim()
              ? { reason: input.trim() }
              : undefined;
    return run(pending.id, o.id, payload);
  }

  /** Confirmation + success words for each step (shared with Invoices & payments and Approvals). */
  const flowCopy = (id: ActionId) =>
    stepCopy(id, o, { total: draftBreakdown.total, lines: draftBreakdown.lines.length, amount: Number(payAmount) || 0, reference: payRef, reason: input, dueDays });

  function resolve() {
    if (resolving && run("resolve_exception", o.id, { exceptionId: resolving.id, reason: note.trim() }, "Exception resolved")) {
      setResolving(null);
      setNote("");
    }
  }

  const need = pending ? NEEDS_INPUT[pending.id] : undefined;
  // Opened from My work queue: the group the order sits in now (Price & PO, Awaiting payment…).
  // It follows the live status, so the card renames itself when the order moves on.
  // The checker's counterpart: the Approvals group the request sits in now (Pending → Approved…).
  const approvalGroup = work && user.role === "checker" ? approvalGroupOf(db, o.id) : undefined;
  const workGroup = work && can(user.role, "queue.view") ? queueFor(db, user.role).find((g) => g.orders.some((x) => x.id === o.id)) : undefined;
  const queueGroup: Pick<QueueGroup, "label"> | undefined = workGroup ?? approvalGroup;
  const queueHref = approvalGroup ? `/approvals?group=${approvalGroup.id}` : workGroup ? `/queue?group=${workGroup.id}` : "/queue";
  // A request waiting on the checker is their turn, whatever stage the order is at (order changes, stock checks).
  const decisionMine = approvalGroup?.id === "pending";

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* The checker has no Orders list: its way back is always Approvals. */}
        <BackLink href={user.role === "checker" ? (approvalGroup ? queueHref : "/approvals") : !work ? "/orders" : queueHref} className="mb-0">
          {user.role === "checker" ? (approvalGroup ? approvalGroup.title : "Approvals") : !work ? "Orders" : (queueGroup?.label ?? "My work queue")}
        </BackLink>
        {!queueGroup && (
          <p className="min-w-0 truncate text-[13px] text-ink-500">
            <span className="font-semibold text-ink-900">{o.id}</span> · {vehicleName(o)} · {o.customer.name}
          </p>
        )}
        {/* Read-only here; if it's this role's turn, the work happens from the queue. */}
        {!work && workHref && (
          <Link href={workHref} className="group ml-auto inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-600 hover:text-brand-700">
            Open in {user.role === "checker" ? "Approvals" : "my work queue"}
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        )}
      </div>

      {/* From the work queue: the queue card beside the step (one row). Elsewhere: the step tabs on top. */}
      <div className={cn(queueGroup && "grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)] lg:items-start")}>
      {queueGroup ? (
        <QueueOrderCard group={queueGroup} order={o} turn={decisionMine ? "Your decision" : turnChip} mine={decisionMine || st.owner === user.role} blocked={blockers.length > 0 && !sideTask} />
      ) : (
        <section aria-label="Order progress" className={cn(cardSurface, "px-2 pt-4 hover:translate-y-0 sm:px-4")}>
          <OrderStepper order={o} blocked={releaseGate || o.stage === "clearance_hold" || st.key === "payment_hold" || (o.stage === "draft" && blockers.length > 0)} selected={sel} onSelect={pickStep} />
        </section>
      )}

      <div className={cn(!queueGroup && "mt-5", "min-w-0")}>
        {/* The selected step: its details, and its action when it is the current step */}
        <div className="min-w-0">
          <motion.section
            key={sel}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: "easeOut" }}
            className={cn(
              cardSurface,
              // Visible overflow so the footer's ⋯ menu isn't clipped by the card.
              "overflow-visible hover:translate-y-0",
              isCurrent && o.stage !== "released" && "border-brand-200 shadow-[0_0_0_4px_rgb(229_39_26/0.05),0_12px_32px_-18px_rgb(229_39_26/0.3)] hover:border-brand-200",
            )}
          >
            {/* Simple header: step name and whose turn it is */}
            <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 sm:px-7">
              <span
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-[18px]",
                  isCurrent && o.stage !== "released" ? "bg-brand-600 text-white shadow-brand" : "bg-slate-50 text-ink-600 ring-1 ring-slate-200/80 ring-inset",
                )}
              >
                {STEP_ICON[sel]}
              </span>
              <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-ink-900">{STATUS_STEPS[sel]}</h3>
              {stepDone ? (
                <Badge variant="success" icon={<CircleCheck />}>
                  Done
                </Badge>
              ) : (
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset">{turnChip}</span>
              )}
            </header>

            {isCurrent && !pricingView && (
              <div className="space-y-3 px-5 pt-4 empty:hidden sm:px-7 [&>*]:mt-0">
              {/* Release gate / blockers */}
              {(releaseGate || blockers.length > 0) && o.stage !== "released" && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-4 flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
                    <ShieldAlert className="size-[18px]" />
                  </span>
                  <div>
                    <p className="text-sm font-medium text-red-700">{releaseGate ? "Release clearance blocked" : "Progress blocked"}</p>
                    <ul className="mt-0.5 space-y-0.5 text-[13px] text-red-600/90">
                      {blockers.map((b) => (
                        <li key={b.id}>
                          {b.reason} · owner {ROLE_LABELS[b.ownerRole]}
                        </li>
                      ))}
                    </ul>
                  </div>
                </motion.div>
              )}
        
              <PendingChangeBanner db={db} order={o} user={user} readOnly={!work} onDecide={(approve) => start({ id: approve ? "approve_change" : "reject_change", label: approve ? "Approve order change" : "Return order change", blocked: null })} />
              <ClearanceHoldBanner db={db} order={o} />
              <PaymentHoldBanner db={db} order={o} />
              <StockCheckBanner db={db} order={o} />
              </div>
            )}
            {isCurrent && !pricingView && exceptions.length > 0 && (
              <Sub title="Exceptions" icon={<TriangleAlert />} action={<Badge variant={openEx.length ? "danger" : "success"}>{openEx.length} open</Badge>}>
              <ul className="space-y-3">
                {exceptions.map((e) => (
                  <li key={e.id} className={cn("rounded-xl border p-3", e.status === "open" ? (e.blocking ? "border-red-200 bg-red-50/50" : "border-amber-200 bg-amber-50/40") : "border-slate-200 bg-slate-50/60")}>
                    <p className={cn("text-[13px] font-medium", e.status === "resolved" ? "text-ink-400 line-through" : "text-ink-800")}>{e.reason}</p>
                    {e.resolution && <p className="text-caption mt-1">Resolved: {e.resolution}</p>}
                    {(e.evidenceIds?.length ?? 0) > 0 && (
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-sage-700">
                        <FileCheck2 className="size-3.5" />
                        {(o.evidence ?? [])
                          .filter((x) => e.evidenceIds!.includes(x.id))
                          .map((x) =>
                            canViewEvidence ? (
                              <button key={x.id} type="button" onClick={() => setViewingDoc(x)} className="underline decoration-sage-300 underline-offset-2 hover:text-sage-800" title="Open document">
                                {x.fileName}
                              </button>
                            ) : (
                              <span key={x.id}>{x.fileName}</span>
                            ),
                          )}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral">{EXCEPTION_TYPE_LABEL[e.type]}</Badge>
                      <SeverityBadge severity={e.severity} />
                      {e.status === "resolved" ? <Badge variant="success">Resolved</Badge> : e.blocking && <Badge variant="danger">Blocking</Badge>}
                      {work && e.status === "open" && user.role === e.ownerRole && (
                        <Button size="sm" variant="secondary" className="ml-auto" onClick={() => setResolving(e)}>
                          Resolve
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
              </Sub>
            )}

            {sel === 0 && (
              <div className="grid grid-cols-1 gap-4 bg-slate-50/50 p-4 sm:p-6 lg:grid-cols-3">
                {/* Vehicle */}
                <InfoCard icon={<CarFront />} title="Vehicle">
                  <p className="text-[16px] font-semibold tracking-[-0.015em] text-ink-900">{vehicleName(o)}</p>
                  <p className="mt-1.5 inline-flex rounded-md bg-slate-50 px-2 py-0.5 font-mono text-[12px] tracking-tight text-ink-700 ring-1 ring-slate-200 ring-inset">
                    {o.vehicle.vin}
                  </p>
                  <SpecGroup>
                    <Spec dense label="Colour" value={o.vehicle.colour} {...p("vehicle.colour")} />
                    <Spec dense label="Odometer" {...p("vehicle.odometerKm")} value={o.vehicle.odometerKm ? `${o.vehicle.odometerKm.toLocaleString("en-NZ")} km` : <span className="text-ink-400">Not recorded</span>} />
                    <Spec dense label="Customs value" value={<span className="font-semibold">{money(o.vehicle.valueNzd)}</span>} {...p("vehicle.valueNzd")} />
                  </SpecGroup>
                </InfoCard>

                {/* Voyage */}
                <InfoCard
                  icon={<Ship />}
                  title="Voyage"
                  action={o.voyage.arrivedAt ? <Badge variant="success">Landed</Badge> : <Badge variant="violet">At sea</Badge>}
                >
                  <p className="text-[16px] font-semibold tracking-[-0.015em] text-ink-900">
                    {o.voyage.originPort} <span className="text-ink-300">→</span> {o.voyage.destinationPort}
                  </p>
                  <p className="mt-1 text-[12.5px] text-ink-500">{o.voyage.vessel}</p>
                  <SpecGroup>
                    <Spec dense label="Voyage" value={o.voyage.voyageNo} mono {...p("voyage.voyageNo")} />
                    <Spec dense label="ETA" value={date(o.voyage.eta)} {...p("voyage.eta")} />
                    <Spec dense label="Arrival" {...p("voyage.arrivedAt")} value={o.voyage.arrivedAt ? date(o.voyage.arrivedAt) : <span className="text-ink-400">Not yet</span>} />
                  </SpecGroup>
                  {db.settings.integrations.hubnet !== "disabled" && <p className="mt-2 text-[12px] font-medium text-sage-700">Hubnet: vessel, voyage and chassis match</p>}
                </InfoCard>

                {/* Customer */}
                <InfoCard icon={<Building2 />} title="Customer" action={<Badge variant="neutral">{o.customer.type === "dealer" ? "Dealer" : "Private buyer"}</Badge>}>
                  <p className="text-[16px] font-semibold tracking-[-0.015em] text-ink-900">{o.customer.name}</p>
                  <p className="mt-1 text-[12.5px] text-ink-500">{o.customer.region}</p>
                  <ul className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-[13px] text-ink-600 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-400">
                    <li className="flex items-center gap-2.5 truncate"><UserRound strokeWidth={1.75} />{o.customer.contact}</li>
                    <li className="flex items-center gap-2.5 truncate"><Mail strokeWidth={1.75} />{o.customer.email}</li>
                    {o.customer.phone && <li className="flex items-center gap-2.5 truncate"><Phone strokeWidth={1.75} />{o.customer.phone}</li>}
                    {o.delivery && <li className="flex items-center gap-2.5 truncate"><MapPin strokeWidth={1.75} />{o.delivery.address}</li>}
                  </ul>
                </InfoCard>

                {/* Source-record details (agent, B/L, inspection…) */}
                <RecordCard record={o.record} />

                {/* Evidence */}
                <InfoCard
                  className="lg:col-span-2"
                  icon={<FileCheck2 />}
                  title="Evidence"
                  action={<Badge variant={(o.evidence?.length ?? 0) > 0 ? "success" : "neutral"}>{o.evidence?.length ?? 0} {(o.evidence?.length ?? 0) === 1 ? "document" : "documents"}</Badge>}
                >
                  <EvidenceList db={db} order={o} user={user} run={run} readOnly={!work} />
                </InfoCard>

                {/* Activity */}
                <InfoCard icon={<ScrollText />} title="Activity">
                  <ol className="relative space-y-3 before:absolute before:top-1.5 before:bottom-1.5 before:left-[5px] before:w-px before:bg-slate-200">
                    {events.slice(0, 6).map((ev, i) => (
                      <li key={ev.id} className="relative flex gap-3 pl-5">
                        <span className={cn("absolute top-1.5 left-0 size-[11px] rounded-full ring-2 ring-white", i === 0 ? "bg-brand-600" : "bg-slate-300")} />
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-ink-800">{actionLabel(ev.action)}</p>
                          <p className="truncate text-[12px] text-ink-400">
                            {userName(db, ev.actorId)} · {relative(ev.at)}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </InfoCard>

                {edited && (
                  <p className="flex items-center gap-1.5 text-caption lg:col-span-3">
                    <span className="size-1.5 rounded-full bg-sky-400" /> Changed after capture · hover a value to see who changed it and when
                  </p>
                )}
              </div>
            )}

            {sel === 1 && canEditCharges && !priceEditing && (
              <Sub
                title="Price breakdown"
                action={
                  <Button size="sm" variant="secondary" leftIcon={<PencilLine />} onClick={() => setPriceEditing(true)}>
                    Edit
                  </Button>
                }
              >
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {priceDraft.map((c, i) => (
                    <li key={c.code} className="flex items-baseline justify-between gap-4 px-4 py-3">
                      <span className={cn("min-w-0 truncate text-[14px]", c.label.trim() ? "text-ink-800" : "text-ink-400 italic")}>{c.label.trim() || `Item ${i + 1} — no description`}</span>
                      <span className="shrink-0 text-[14px] font-medium text-ink-900 tabular-nums">{moneyExact(Number(c.amount) || 0)}</span>
                    </li>
                  ))}
                  {priceDraft.length === 0 && <li className="px-4 py-6 text-center text-[13px] text-ink-400">No items yet — press Edit to add the price breakdown.</li>}
                </ul>
                <dl className="mt-4 ml-auto max-w-xs space-y-1 text-[13px]">
                  <div className="flex justify-between">
                    <dt className="text-ink-400">Subtotal</dt>
                    <dd className="text-ink-700 tabular-nums">{moneyExact(draftBreakdown.subtotal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-400">GST 15%</dt>
                    <dd className="text-ink-700 tabular-nums">{moneyExact(draftBreakdown.gst)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2">
                    <dt className="font-medium text-ink-800">PO total (NZD)</dt>
                    <dd className="text-[18px] font-semibold tracking-[-0.02em] text-ink-900 tabular-nums">{moneyExact(draftBreakdown.total)}</dd>
                  </div>
                </dl>
              </Sub>
            )}

            {sel === 1 && canEditCharges && priceEditing && (
              <Sub
                title="Price breakdown"
                action={
                  <Button size="sm" variant="secondary" leftIcon={<Check />} onClick={() => setPriceEditing(false)}>
                    Done
                  </Button>
                }
              >
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                  {priceDraft.map((c, i) => {
                    const setLine = (patch: Partial<(typeof priceDraft)[number]>) => setPriceDraft(priceDraft.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                    return (
                      <li key={c.code} className="flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4">
                        <div className="min-w-0 flex-1">
                          <Input
                            aria-label={`Item ${i + 1} description`}
                            value={c.label}
                            placeholder="Item description"
                            onChange={(e) => setLine({ label: e.target.value })}
                            className="font-medium"
                          />
                        </div>
                        <div className="w-32 shrink-0 sm:w-36">
                          <Input
                            aria-label={`${c.label || `Item ${i + 1}`} amount`}
                            inputMode="decimal"
                            value={c.amount}
                            placeholder="0"
                            leftIcon={<span className="text-[13px] font-medium">$</span>}
                            onChange={(e) => setLine({ amount: e.target.value.replace(/[^\d.]/g, "") })}
                            className="text-right tabular-nums"
                          />
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${c.label || `item ${i + 1}`}`}
                          onClick={() => setPriceDraft(priceDraft.filter((_, j) => j !== i))}
                          className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </li>
                    );
                  })}
                  <li className="px-3 py-2.5 sm:px-4">
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<Plus />}
                      onClick={() => setPriceDraft([...priceDraft, { code: `ITEM-${Date.now().toString(36)}`, label: "", amount: "" }])}
                    >
                      Add item
                    </Button>
                  </li>
                </ul>
                <dl className="mt-4 ml-auto max-w-xs space-y-1 text-[13px]">
                  <div className="flex justify-between">
                    <dt className="text-ink-400">Subtotal</dt>
                    <dd className="text-ink-700 tabular-nums">{moneyExact(draftBreakdown.subtotal)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-ink-400">GST 15%</dt>
                    <dd className="text-ink-700 tabular-nums">{moneyExact(draftBreakdown.gst)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-2">
                    <dt className="font-medium text-ink-800">PO total (NZD)</dt>
                    <dd className="text-[18px] font-semibold tracking-[-0.02em] text-ink-900 tabular-nums">{moneyExact(draftBreakdown.total)}</dd>
                  </div>
                </dl>
              </Sub>
            )}

            {sel === 1 && !canEditCharges && (
              <Sub action={o.charges.some((c) => c.overridden) ? <Badge variant="violet">Off price list</Badge> : o.charges.length ? <Badge variant="success">Price list rates</Badge> : null}>
                {o.charges.length === 0 ? (
                  <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">The price breakdown is set in Price & PO.</p>
                ) : (
                  <div className="-mx-5 sm:-mx-7">
                    <table className="w-full text-sm">
                      <tbody className="divide-y divide-slate-100">
                        {o.charges.map((c) => (
                          <tr key={c.code}>
                            <td className="px-4 py-3 sm:px-6">
                              <span className="mr-2.5 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-ink-500">{c.code}</span>
                              <span className="text-ink-700">{c.label}</span>
                              {c.overridden && <Badge variant="violet" className="ml-2">Off price list</Badge>}
                            </td>
                            <td className="px-4 py-3 text-right text-ink-800 tabular-nums sm:px-6">{money(c.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="border-t border-slate-200 text-[13px]">
                        <tr>
                          <td className="px-4 pt-3.5 text-ink-400 sm:px-6">Subtotal</td>
                          <td className="px-4 pt-3.5 text-right text-ink-700 tabular-nums sm:px-6">{money(subtotal)}</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-1 text-ink-400 sm:px-6">GST 15%</td>
                          <td className="px-4 py-1 text-right text-ink-700 tabular-nums sm:px-6">{money(subtotal * GST)}</td>
                        </tr>
                        <tr>
                          <td className="px-4 pt-2 text-[13.5px] font-medium text-ink-800 sm:px-6">Total (NZD)</td>
                          <td className="px-4 pt-2 text-right text-[20px] font-medium tracking-[-0.02em] text-ink-900 tabular-nums sm:px-6">{money(subtotal * (1 + GST))}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </Sub>
            )}

            {sel === 2 && (
              <Sub>
                <PoPanel db={db} order={o} />
                <PaymentsList db={db} order={o} />
              </Sub>
            )}

            {sel === 3 && (
              <Sub>
                <SpecGroup>
                  <Spec label="Payment" value={<PaymentBadge status={o.paymentStatus} />} />
                  {o.billing?.po && <Spec label="Purchase order" value={`${o.billing.po.number} · ${moneyExact(o.billing.po.amount)}`} mono />}
                  {o.invoice?.invoiceNo && <Spec label="Invoice" value={o.invoice.invoiceNo} mono />}
                  <Spec label="Blocking exceptions" value={blockers.length ? <Badge variant="danger">{blockers.length} open</Badge> : <span className="text-sage-700">None</span>} />
                  <Spec
                    label="Release clearance"
                    value={
                      !release ? (
                        <span className="text-ink-400">Not requested yet</span>
                      ) : release.status === "pending" ? (
                        <Badge variant="violet">With the {ROLE_LABELS.checker}</Badge>
                      ) : release.status === "approved" ? (
                        `Approved · ${userName(db, release.decidedBy!)} · ${dateTime(release.decidedAt!)}`
                      ) : o.stage === "clearance_hold" ? (
                        <Badge variant="danger">On hold</Badge>
                      ) : (
                        <span className="text-ink-500">Was on hold · resubmitted</span>
                      )
                    }
                  />
                  {o.clearanceHold && <Spec label="Hold reason" value={o.clearanceHold.reason} />}
                </SpecGroup>
              </Sub>
            )}

            {/* On hold: fix it right here — edit the details or attach the missing document, then resubmit. */}
            {sel === 3 && o.stage === "clearance_hold" && work && (
              <Sub
                title="Fix and resubmit"
                icon={<FileCheck2 />}
                action={
                  canEditDetails ? (
                    <Button size="sm" variant="secondary" leftIcon={<PencilLine />} onClick={() => router.push(`/orders/${o.id}/edit${work ? "?back=queue" : ""}`)}>
                      Edit order details
                    </Button>
                  ) : undefined
                }
              >
                <EvidenceList db={db} order={o} user={user} run={run} />
              </Sub>
            )}

            {sel === 4 && (
              <Sub>
                <ReleasePanel db={db} order={o} />
              </Sub>
            )}
            {work && isCurrent && (
              <footer className="flex flex-col gap-3 rounded-b-2xl border-t border-slate-100 bg-slate-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
                <p className="text-[13px] text-ink-600">
                  {sideTask ? (
                    <>
                      <span className="font-medium text-ink-800">Your decision</span> · {sideTask}
                    </>
                  ) : st.owner === user.role || st.owner === "none" ? st.todo : (
                    <>
                      <span className="font-medium text-ink-800">Waiting for {ROLE_LABELS[st.owner]}</span> · {st.todo}
                    </>
                  )}
                </p>
                <div className="flex shrink-0 flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-start">
                {canRaise && (
                  <Button variant="secondary" leftIcon={<TriangleAlert />} onClick={() => setRaising(true)} className="text-red-600 hover:text-red-700">
                    Raise exception
                  </Button>
                )}
                {/* Pricing: save the breakdown without sending it, beside Generate PO. */}
                {sel === 1 && canEditCharges && (
                  <Button variant="secondary" onClick={() => savePriceDraft()} disabled={!draftChanged} title={draftChanged ? undefined : "No unsaved changes"}>
                    Save draft
                  </Button>
                )}
                <OrderActions
                  hideHint
                  actions={actions}
                  nextRole={next.role}
                  nextText={next.text}
                  role={user.role}
                  canEditDetails={canEditDetails}
                  onStart={start}
                  onEdit={() => router.push(`/orders/${o.id}/edit${work ? "?back=queue" : ""}`)}
                  done={
                    o.stage === "released" ? (
                      <Badge variant="success" size="md" icon={<CircleCheck />}>
                        Released
                      </Badge>
                    ) : undefined
                  }
                />
                </div>
                  </footer>
            )}
          </motion.section>
        </div>

      </div>
      </div>



      {canRaise && <RaiseExceptionModal db={db} open={raising} onClose={() => setRaising(false)} run={run} orderId={o.id} actorId={user.id} />}

      {canViewEvidence && <EvidenceViewer db={db} evidence={viewingDoc} onClose={() => setViewingDoc(null)} />}

      {/* Every step: review → confirm → done (see ActionFlow). */}
      <ActionFlow
        open={!!pending}
        onClose={() => setPending(null)}
        title={pending?.label ?? ""}
        description={`${o.id} · ${vehicleName(o)}`}
        icon={<Workflow />}
        size={pending?.id === "generate_invoice" ? "2xl" : pending?.id === "generate_po" || pending?.id === "record_payment" || pending?.id === "clear_payment" || (pending && RECORD_STEPS.includes(pending.id)) ? "xl" : "md"}
        reviewLabel={pending?.label ?? "Continue"}
        reviewVariant={pending?.id.startsWith("reject") || pending?.id.startsWith("hold") || pending?.id === "confirm_stock_not_found" ? "danger" : pending?.id.startsWith("approve") || pending?.id === "clear_payment" ? "success" : "primary"}
        reviewDisabled={
          pending?.id === "record_payment"
            ? !(Number(payAmount) > 0) || Number(payAmount) > (o.invoice?.balance ?? 0) + 0.005 || !payRef.trim()
            : pending?.id === "clear_payment"
              ? !fundsChecked
              : !!need?.required && !input.trim()
        }
        onReview={reviewOk}
        copy={pending ? flowCopy(pending.id) : null}
        onConfirm={confirm}
      >
        {/* The PO preview has its own "what happens next" panel. */}
        {pending && pending.id !== "generate_po" && pending.id !== "generate_invoice" && pending.id !== "record_payment" && pending.id !== "clear_payment" && CONFIRM_TEXT[pending.id] && (
          <p className="mb-4 flex items-start gap-2.5 rounded-xl border border-sky-100 bg-sky-50/60 px-3.5 py-3 text-[13px] leading-snug text-sky-900">
            <Info className="mt-px size-4 shrink-0 text-sky-600" />
            {CONFIRM_TEXT[pending.id]}
          </p>
        )}
        {pending?.id === "record_payment" ? (
          <PaymentReview db={db} order={o} amount={payAmount} reference={payRef} onAmount={setPayAmount} onReference={setPayRef} note={input} onNote={setInput} />
        ) : need ? (
          <div className="space-y-4">
          {pending && RECORD_STEPS.includes(pending.id) && <LaterFieldsForm role="employee" values={recordInput} onChange={setRecordInput} />}
          <Field
            label={need.field}
            required={need.required}
            hint="Recorded in the audit trail with your name and the time."
          >
            <Textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder={need.placeholder} />
          </Field>
          </div>
        ) : pending?.id === "clear_payment" ? (
          <ClearPaymentReview db={db} order={o} fundsChecked={fundsChecked} onFundsChecked={setFundsChecked} note={input} onNote={setInput} />
        ) : pending?.id === "generate_invoice" ? (
          <InvoicePreview
            order={o}
            breakdown={o.billing?.po?.breakdown ?? chargesOnlyBreakdown(o)}
            invoiceNo={invoiceNoFor(o.id)}
            dueDays={dueDays}
            onDueDays={setDueDays}
            comment={input}
            onComment={setInput}
          />
        ) : pending?.id === "generate_po" ? (
          <PoPreview order={o} breakdown={canEditCharges ? draftBreakdown : chargesOnlyBreakdown(o)} by={userName(db, user.id)} comment={input} onComment={setInput} />
        ) : (
          <div className="space-y-4">
            {pending?.id === "approve_release" && (
              <ul className="space-y-2 rounded-xl bg-slate-50 p-3.5 text-[13px]">
                <li className="flex items-center gap-2 text-sage-700"><CircleCheck className="size-4" /> Paid · invoice {o.invoice?.invoiceNo}</li>
                <li className="flex items-center gap-2 text-sage-700"><CircleCheck className="size-4" /> No blocking exceptions</li>
                <li className="flex items-center gap-2 text-sage-700"><CircleCheck className="size-4" /> Requested by {userName(db, db.approvals.find((a) => a.orderId === o.id && a.kind === "release" && a.status === "pending")?.requestedBy ?? "")}, not you</li>
              </ul>
            )}
            {pending && RECORD_STEPS.includes(pending.id) && (
              <LaterFieldsForm role={pending.id === "approve_release" ? "checker" : "employee"} values={recordInput} onChange={setRecordInput} />
            )}
            <Field label="Comment (optional)" hint="Recorded in the audit trail with your name and the time.">
              <Textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder="Anything the team should know?" />
            </Field>
          </div>
        )}
      </ActionFlow>

      <Modal
        open={!!resolving}
        onClose={() => setResolving(null)}
        title="Resolve exception"
        description={resolving?.reason}
        icon={<CircleCheck />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setResolving(null)}>
              Cancel
            </Button>
            <Button onClick={resolve} disabled={!note.trim()}>
              Resolve exception
            </Button>
          </>
        }
      >
        <Field label="Resolution note" required hint="What was checked or corrected? Recorded in the audit trail.">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} />
        </Field>
      </Modal>
    </motion.div>
  );
}
