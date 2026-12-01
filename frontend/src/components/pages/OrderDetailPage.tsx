"use client";

import { RaiseExceptionModal } from "@/components/domain/RaiseException";
import { BreakdownTable, QuoteEditorModal } from "@/components/domain/BillingDocs";
import { EvidenceViewer } from "@/components/domain/EvidenceViewer";
import { docBreakdown } from "@/domain/pricing";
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
  CircleX,
  ClipboardCheck,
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
  Truck,
  UserRound,
  Workflow,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses, Field, Input, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { Card } from "@/components/ui/Card";
import { toast } from "@/components/ui/Toast";
import { EXCEPTION_TYPE_LABEL, PaymentBadge, SeverityBadge } from "@/components/domain/badges";
import { OrderStepper } from "@/components/domain/OrderProgress";
import { actionsFor, nextStep, provenanceOf, type AvailableAction } from "@/domain/orders";
import { can } from "@/domain/permissions";
import { usePortalRouter } from "@/hooks/usePortal";
import { BillingPanel, DeliveryPanel, EvidenceList, FundingBanner, OrderActions, PaymentFields, PaymentsList, PendingChangeBanner, StockBadge } from "@/components/domain/OrderPanels";
import { ACTIONS, actionLabel, blockingExceptions, catalogueCharges, catalogueRule, isOverride, statusOf, STATUS_STEPS, type ActionId } from "@/domain/workflow";
import { matchState } from "@/domain/reconciliation";
import { columnOf, ORDER_FIELDS, SECTION_LABEL, type OrderFieldSection } from "@/domain/imports";
import { userName, vehicleName } from "@/domain/selectors";
import { date, dateTime, money, relative } from "@/lib/format";
import { ROLE_LABELS, type SessionUser } from "@/types/auth";
import type { Database, Evidence, Order, OrderException, Provenance } from "@/types/domain";

type Run = ReturnType<typeof useWorkspace>["run"];

const GST = 0.15;

/* Actions that ask for input before running. */
const NEEDS_INPUT: Partial<Record<ActionId, { field: string; required: boolean; placeholder: string }>> = {
  post_invoice: { field: "Interim ledger invoice number", required: true, placeholder: "INV-…" },
  reject_release: { field: "Reason", required: true, placeholder: "Why is the release being returned?" },
  reject_charges: { field: "Reason", required: true, placeholder: "What needs to change in the charge package?" },
  hold_payment: { field: "Reason", required: true, placeholder: "e.g. Payment received short" },
  request_funding_exception: { field: "Why release before payment clears?", required: true, placeholder: "e.g. Dealer floor-plan funding confirmed by finance director" },
  reject_funding_exception: { field: "Reason", required: true, placeholder: "Why not release before payment?" },
  reject_change: { field: "Reason", required: true, placeholder: "Why is this change being rejected?" },
  request_stock_check: { field: "Note for the Maker-Checker (optional)", required: false, placeholder: "e.g. Not showing in yard stock at Wellington" },
  confirm_stock_unmatched: { field: "What didn't match?", required: true, placeholder: "e.g. Vehicle not found in yard; chassis differs" },
  cancel_order: { field: "Why is this order being cancelled?", required: true, placeholder: "e.g. Customer withdrew the purchase" },
  request_cancellation: { field: "Why should this order be cancelled?", required: true, placeholder: "e.g. Customer withdrew — refund agreed with finance" },
  reject_cancellation: { field: "Reason", required: true, placeholder: "Why does the order go ahead?" },
};

/* Sign-off decisions open a short confirm with an optional comment. Everyday status
   changes (check billing, send PO, ready to dispatch, book delivery…) are one click. */
const CONFIRM_ONLY: ActionId[] = ["approve_cancellation", "approve_release", "approve_charges", "approve_funding_exception", "approve_change"];

const SUCCESS: Partial<Record<ActionId, string>> = {
  cancel_order: "Order cancelled",
  request_cancellation: "Cancellation sent to the Maker-Checker",
  approve_cancellation: "Order cancelled",
  reject_cancellation: "Cancellation returned — the order goes ahead",
  validate: "Order validated",
  submit_charges: "Charges submitted",
  approve_charges: "Price approved",
  reject_charges: "Charges returned to the employee",
  request_invoice: "Invoice instruction sent to finance",
  post_invoice: "Invoice created",
  create_quote: "Quote saved",
  record_payment: "Payment recorded",
  confirm_delivery: "Delivery confirmed — customer and finance notified",
  request_funding_exception: "Sent to the Maker-Checker",
  approve_funding_exception: "Release before payment approved",
  reject_funding_exception: "Release before payment declined",
  approve_change: "Order change approved and applied",
  verify_billing: "Billing details verified",
  generate_po: "PO generated and sent to the customer",
  clear_for_dispatch: "Ready for release — the team is notified",
  request_stock_check: "Stock check sent to the Maker-Checker",
  confirm_stock_matched: "Stock found — the team is notified",
  confirm_stock_unmatched: "Stock not found — the team is notified",
  reject_change: "Order change rejected",
  hold_payment: "Payment placed on hold",
  request_release: "Release requested — awaiting approver",
  approve_release: "Release approved",
  reject_release: "Release rejected",
  issue_delivery: "Delivery instruction issued — transporter and customer notified",
  edit_charges: "Charges saved",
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

/** Icon for each of the six steps (tabs). */
const STEP_ICON: ReactNode[] = [<ClipboardList key="0" />, <ReceiptText key="1" />, <ClipboardCheck key="2" />, <FileText key="3" />, <ShieldCheck key="4" />, <Truck key="5" />];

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
      <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-3">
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


function OrderView({ db, user, order: o, run, work }: { db: Database; user: SessionUser; order: Order; run: Run; work: boolean }) {
  const [pending, setPending] = useState<AvailableAction | null>(null);
  const [input, setInput] = useState("");
  const [resolving, setResolving] = useState<OrderException | null>(null);
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState<{ code: string; label: string; amount: string }[] | null>(null);
  const router = usePortalRouter();
  const [raising, setRaising] = useState(false);
  const canRaise = ACTIONS.raise_exception.roles.includes(user.role);
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [viewingDoc, setViewingDoc] = useState<Evidence | null>(null);
  const canViewEvidence = can(user.role, "evidence.view");
  const canEditDetails = work && can(user.role, "orders.edit") && o.stage !== "delivered";
  const p = (field: string) => ({ prov: provenanceOf(o, field), db, createdAt: o.createdAt });
  const threshold = db.settings.overrideThresholdPct;
  const canEditCharges = work && ACTIONS.edit_charges.roles.includes(user.role) && !!ACTIONS.edit_charges.from?.includes(o.stage);

  function openCharges() {
    const base = o.charges.length ? o.charges : catalogueCharges();
    setEditing(base.map((c) => ({ code: c.code, label: c.label, amount: String(c.amount) })));
  }

  function saveCharges() {
    if (!editing) return;
    const charges = editing.map((c) => ({ code: c.code, label: c.label, amount: Number(c.amount) || 0 }));
    const changed = charges.filter((c) => isOverride(c.code, c.amount, threshold)).map((c) => c.label);
    const reason = changed.length ? `Override: ${changed.join(", ")}` : "Charges set from catalogue";
    if (run("edit_charges", o.id, { charges, reason }, changed.length ? "Charges saved — override needs approval" : "Charges saved")) setEditing(null);
  }

  const actor = { id: user.id, role: user.role };
  const actions = actionsFor(db, actor, o);
  const blockers = blockingExceptions(db, o.id);
  const exceptions = db.exceptions.filter((e) => e.orderId === o.id);
  const events = db.audit.filter((e) => e.orderId === o.id);
  const next = nextStep(o);
  const unpaid = o.paymentStatus !== "cleared" && !o.fundingException;
  const releaseGate = (o.stage === "paid" || o.stage === "release_review") && (blockers.length > 0 || unpaid);
  const subtotal = o.charges.reduce((s, c) => s + c.amount, 0);
  const st = statusOf(o);
  // Tabs follow the order: they open on the current step, and move on when it does.
  const [pick, setPick] = useState<{ step: number; from: number } | null>(null);
  const sel = pick && pick.from === st.step ? pick.step : st.step;
  const pickStep = (i: number) => setPick({ step: i, from: st.step });
  const isCurrent = sel === st.step;
  const stepDone = sel < st.step || o.stage === "delivered";
  // Whose turn it is on the current step: yours, or the team's that holds it.
  const turnChip = o.cancelled ? "Cancelled" : st.owner === user.role ? "Your step" : st.owner === "customer" ? "With the customer" : st.owner === "none" ? "Current step" : `With ${ROLE_LABELS[st.owner]}`;
  // Where this role works on the order, when it has something to do now.
  const workHref = actions.some((a) => !a.blocked) ? (user.role === "checker" ? `/approvals/${o.id}` : can(user.role, "queue.view") ? `/queue/${o.id}` : undefined) : undefined;
  const cancelReq = o.cancelled ? undefined : db.approvals.find((a) => a.orderId === o.id && a.kind === "cancellation" && a.status === "pending");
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
    if (a.id === "create_quote") {
      setQuoting(true);
      return;
    }
    if (NEEDS_INPUT[a.id] || CONFIRM_ONLY.includes(a.id) || a.id === "record_payment") {
      setInput(a.id === "post_invoice" ? `INV-${Number(o.id.slice(3)) + 40000}` : "");
      if (a.id === "record_payment") {
        setPayAmount(String(o.invoice?.balance ?? ""));
        setPayRef("");
      }
      setPending(a);
      return;
    }
    run(a.id, o.id, undefined, SUCCESS[a.id]);
  }

  function confirm() {
    if (!pending) return;
    const payload =
      pending.id === "post_invoice"
        ? { invoiceNo: input.trim() }
        : pending.id === "record_payment"
          ? { amount: Number(payAmount), reference: payRef.trim() }
          : input.trim()
            ? { reason: input.trim() }
            : undefined;
    if (run(pending.id, o.id, payload, SUCCESS[pending.id])) setPending(null);
  }

  function resolve() {
    if (resolving && run("resolve_exception", o.id, { exceptionId: resolving.id, reason: note.trim() }, "Exception resolved")) {
      setResolving(null);
      setNote("");
    }
  }

  const need = pending ? NEEDS_INPUT[pending.id] : undefined;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <BackLink href={!work ? "/orders" : user.role === "checker" ? "/approvals" : "/queue"} className="mb-0">
          {!work ? "Orders" : user.role === "checker" ? "Approvals" : "My work queue"}
        </BackLink>
        <p className="min-w-0 truncate text-[13px] text-ink-500">
          <span className="font-semibold text-ink-900">{o.id}</span> · {vehicleName(o)} · {o.customer.name}
        </p>
        {/* Read-only here; if it's this role's turn, the work happens from the queue. */}
        {!work && workHref && (
          <Link href={workHref} className="group ml-auto inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-600 hover:text-brand-700">
            Open in {user.role === "checker" ? "Approvals" : "my work queue"}
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        )}
      </div>

      {/* Header: only the six steps (tabs) */}
      <section aria-label="Order progress" className={cn(cardSurface, "px-2 pt-4 hover:translate-y-0 sm:px-4")}>
          <OrderStepper order={o} blocked={releaseGate || (o.stage === "captured" && blockers.length > 0)} selected={sel} onSelect={pickStep} />
      </section>

      <div className="mt-5">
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
              isCurrent && o.stage !== "delivered" && "border-brand-200 shadow-[0_0_0_4px_rgb(229_39_26/0.05),0_12px_32px_-18px_rgb(229_39_26/0.3)] hover:border-brand-200",
            )}
          >
            {/* Simple header: step name and whose turn it is */}
            <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 sm:px-7">
              <span
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-[18px]",
                  isCurrent && o.stage !== "delivered" ? "bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-brand" : "bg-slate-50 text-ink-600 ring-1 ring-slate-200/80 ring-inset",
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

            {/* Cancelled, or a cancellation waiting for the Maker-Checker */}
            {(o.cancelled || cancelReq) && (
              <div className="px-5 pt-4 sm:px-7">
                <div className={cn("flex items-start gap-3 rounded-xl border px-4 py-3 text-[13px]", o.cancelled ? "border-slate-200 bg-slate-50 text-ink-700" : "border-amber-200 bg-amber-50/70 text-amber-800")}>
                  <CircleX className="mt-px size-4 shrink-0" />
                  {o.cancelled ? (
                    <span>
                      <span className="font-semibold">Cancelled</span> by {userName(db, o.cancelled.by)} · {dateTime(o.cancelled.at)}
                      {o.cancelled.reason && <span className="block text-ink-500">{o.cancelled.reason}</span>}
                    </span>
                  ) : (
                    <span>
                      <span className="font-semibold">Cancellation requested</span> by {userName(db, cancelReq!.requestedBy)} · waiting for the {ROLE_LABELS.checker}
                      {cancelReq!.requestNote && <span className="block">{cancelReq!.requestNote}</span>}
                    </span>
                  )}
                </div>
              </div>
            )}
            {isCurrent && !o.cancelled && (
              <div className="space-y-3 px-5 pt-4 empty:hidden sm:px-7 [&>*]:mt-0">
              {/* Release gate / blockers */}
              {(releaseGate || blockers.length > 0) && o.stage !== "delivered" && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-4 flex items-start gap-3 rounded-2xl border border-red-200 bg-gradient-to-r from-red-50 to-white px-4 py-3.5"
                >
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
                    <ShieldAlert className="size-[18px]" />
                  </span>
                  <div>
                    <p className="text-sm font-medium text-red-700">{releaseGate ? "Release gate closed" : "Progress blocked"}</p>
                    <ul className="mt-0.5 space-y-0.5 text-[13px] text-red-600/90">
                      {unpaid && releaseGate && <li>Payment is not cleared — unpaid vehicles can&apos;t be released without an approved funding exception.</li>}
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
              <FundingBanner db={db} order={o} />
              {o.stock && o.stock.status !== "requested" && o.stage !== "delivered" && (
                <p
                  className={cn(
                    "mt-4 rounded-2xl border px-4 py-3 text-[13px]",
                    o.stock.status === "matched" ? "border-sage-200 bg-sage-50/60 text-sage-800" : "border-red-200 bg-red-50/60 text-red-700",
                  )}
                >
                  Stock {o.stock.status} by {userName(db, o.stock.checkedBy!)} · {relative(o.stock.checkedAt!)}
                  {o.stock.note ? ` — ${o.stock.note}` : ""}
                </p>
              )}
              </div>
            )}
            {isCurrent && exceptions.length > 0 && (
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
              <div className="grid gap-4 bg-slate-50/50 p-4 sm:p-6 lg:grid-cols-3">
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

            {sel === 1 && (
              <Sub
                action={
              <div className="flex items-center gap-2">
                {o.charges.some((c) => c.overridden) ? <Badge variant="violet">Override · needs approval</Badge> : o.charges.length ? <Badge variant="success">Catalogue rates</Badge> : null}
                {canEditCharges && o.charges.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={openCharges}>
                    Edit price
                  </Button>
                )}
              </div>
                }
              >
            {o.charges.length === 0 ? (
              canEditCharges ? (
                <div className="flex flex-col items-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/50 px-6 py-8 text-center">
                  <p className="text-[13.5px] text-ink-600">Start from the price list, change any amount, then submit the price.</p>
                  <Button className="mt-4" onClick={openCharges}>
                    Set price
                  </Button>
                </div>
              ) : (
                <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">The price is set after the order details are confirmed.</p>
              )
            ) : (
              <div className="-mx-5 sm:-mx-7">
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-slate-100">
                    {o.charges.map((c) => (
                      <tr key={c.code}>
                        <td className="px-4 py-3 sm:px-6">
                          <span className="mr-2.5 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-ink-500">{c.code}</span>
                          <span className="text-ink-700">{c.label}</span>
                          {c.overridden && <Badge variant="violet" className="ml-2">Override</Badge>}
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
              <BillingPanel db={db} order={o} user={user} />
              </Sub>
            )}

            {sel === 3 && (
              <Sub>
            {o.invoice ? (
              <div className="grid gap-x-10 md:grid-cols-2">
                <SpecGroup>
                  <Spec label="Instruction" value={o.invoice.instructionId} mono />
                  <Spec label="Ledger invoice" value={o.invoice.invoiceNo ?? <span className="text-ink-400">Awaiting finance</span>} mono={!!o.invoice.invoiceNo} />
                </SpecGroup>
                <SpecGroup>
                  <Spec label="Instruction total" value={money(o.invoice.total)} />
                  <Spec label="Ledger balance" value={<span className={o.invoice.balance > 0 ? "text-amber-700" : "text-sage-700"}>{money(o.invoice.balance)}</span>} />
                </SpecGroup>
              </div>
            ) : (
              <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">The invoice shows here once Finance creates it.</p>
            )}
            <PaymentsList db={db} order={o} />
              </Sub>
            )}

            {sel === 4 && (
              <Sub>
                <SpecGroup>
                  <Spec label="Payment" value={o.fundingException && o.paymentStatus !== "cleared" ? <Badge variant="info">Release before payment</Badge> : <PaymentBadge status={o.paymentStatus} />} />
                  <Spec label="Blocking exceptions" value={blockers.length ? <Badge variant="danger">{blockers.length} open</Badge> : <span className="text-sage-700">None</span>} />
                  <Spec label="Stock" value={<StockBadge order={o} />} />
                  <Spec
                    label="Release approval"
                    value={
                      !release ? (
                        <span className="text-ink-400">Not requested yet</span>
                      ) : release.status === "pending" ? (
                        <Badge variant="violet">Waiting for {ROLE_LABELS.checker}</Badge>
                      ) : release.status === "approved" ? (
                        `Approved · ${userName(db, release.decidedBy!)} · ${dateTime(release.decidedAt!)}`
                      ) : (
                        <Badge variant="warning">Returned</Badge>
                      )
                    }
                  />
                </SpecGroup>
              </Sub>
            )}

            {sel === 5 && (
              <Sub>
                <DeliveryPanel db={db} order={o} />
                {o.stage === "delivered" && (
                  <SpecGroup>
                    <Spec
                      label="Reconciliation"
                      value={
                        o.reconciled ? (
                          <Badge variant="success" icon={<CircleCheck />}>
                            Reconciled
                          </Badge>
                        ) : matchState(db, o) === "difference" ? (
                          <Badge variant="danger">Mismatch</Badge>
                        ) : (
                          <Badge variant="info">Ready to match</Badge>
                        )
                      }
                    />
                  </SpecGroup>
                )}
              </Sub>
            )}
            {work && isCurrent && !o.cancelled && (
              <footer className="flex flex-col gap-3 rounded-b-2xl border-t border-slate-100 bg-slate-50/60 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
                <p className="text-[13px] text-ink-600">
                  {st.owner === user.role || st.owner === "none" ? st.todo : (
                    <>
                      <span className="font-medium text-ink-800">Waiting for {st.owner === "customer" ? "the customer" : ROLE_LABELS[st.owner]}</span> · {st.todo}
                    </>
                  )}
                </p>
                <OrderActions
                  hideHint
                  extraMenu={canRaise ? [{ key: "raise", label: "Raise exception", icon: <Plus className="size-4" />, onSelect: () => setRaising(true) }] : []}
                  actions={actions}
                  nextRole={next.role}
                  nextText={next.text}
                  role={user.role}
                  canEditDetails={canEditDetails}
                  onStart={start}
                  onEdit={() => router.push(`/orders/${o.id}/edit`)}
                  done={
                    o.stage === "delivered" ? (
                      o.reconciled ? (
                        <Badge variant="success" size="md" icon={<CircleCheck />}>
                          Completed
                        </Badge>
                      ) : can(user.role, "reconciliation.run") ? (
                        <Link href={`/reconciliation?q=${o.id}`} className={buttonClasses("primary", "md")}>
                          Open reconciliation <ArrowRight />
                        </Link>
                      ) : undefined
                    ) : undefined
                  }
                />
                  </footer>
            )}
          </motion.section>
        </div>

      </div>

      {/* Charge editor */}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title="Edit charge package"
        description={`Amounts outside the catalogue range by more than ${threshold}% need Maker-Checker approval.`}
        icon={<ReceiptText />}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button onClick={saveCharges}>Save charges</Button>
          </>
        }
      >
        <ul className="divide-y divide-slate-100">
          {editing?.map((c, i) => {
            const rule = catalogueRule(c.code);
            const over = isOverride(c.code, Number(c.amount) || 0, threshold);
            return (
              <li key={c.code} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-medium text-ink-800">{c.label}</p>
                  <p className="text-caption">
                    Catalogue {rule ? (rule.min === rule.max ? money(rule.min) : `${money(rule.min)} – ${money(rule.max)}`) : "—"}
                  </p>
                </div>
                {over && <Badge variant="violet">Needs approval</Badge>}
                <div className="w-full sm:w-36">
                  <Input
                    inputMode="decimal"
                    value={c.amount}
                    invalid={over}
                    leftIcon={<span className="text-[13px] font-medium">$</span>}
                    onChange={(e) => setEditing(editing.map((x, j) => (j === i ? { ...x, amount: e.target.value.replace(/[^\d.]/g, "") } : x)))}
                    className="text-right tabular-nums"
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </Modal>


      {canRaise && <RaiseExceptionModal db={db} open={raising} onClose={() => setRaising(false)} run={run} orderId={o.id} />}

      {ACTIONS.create_quote.roles.includes(user.role) && <QuoteEditorModal key={`${o.billing?.quote?.number ?? "new"}-${quoting}`} order={o} open={quoting} onClose={() => setQuoting(false)} run={run} />}
      {canViewEvidence && <EvidenceViewer db={db} evidence={viewingDoc} onClose={() => setViewingDoc(null)} />}

      {/* Action confirmation */}
      <Modal
        open={!!pending}
        onClose={() => setPending(null)}
        title={pending?.label ?? ""}
        description={`${o.id} · ${vehicleName(o)}`}
        icon={<Workflow />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPending(null)}>
              {pending?.id === "cancel_order" || pending?.id === "request_cancellation" ? "Keep order" : "Cancel"}
            </Button>
            <Button
              variant={pending?.id.startsWith("reject") ? "danger" : pending?.id.startsWith("approve") ? "success" : "primary"}
              onClick={confirm}
              disabled={
                pending?.id === "record_payment"
                  ? !(Number(payAmount) > 0) || Number(payAmount) > (o.invoice?.balance ?? 0) + 0.005 || !payRef.trim()
                  : !!need?.required && !input.trim()
              }
            >
              {pending?.label}
            </Button>
          </>
        }
      >
        {pending?.id === "record_payment" ? (
          <PaymentFields balance={o.invoice?.balance ?? 0} amount={payAmount} reference={payRef} onAmount={setPayAmount} onReference={setPayRef} />
        ) : need ? (
          <div className="space-y-4">
          {pending?.id === "post_invoice" && (() => {
            const bd = docBreakdown({ ...o, invoice: o.invoice ? { ...o.invoice, breakdown: o.invoice.breakdown ?? o.billing?.po?.breakdown } : undefined }, "invoice");
            return bd ? (
              <div>
                <p className="text-overline mb-1.5">Invoice lines{o.billing?.po ? ` · from ${o.billing.po.number}` : ""}</p>
                <div className="rounded-xl ring-1 ring-slate-200 ring-inset">
                  <BreakdownTable breakdown={bd} />
                </div>
              </div>
            ) : null;
          })()}
          <Field
            label={need.field}
            required={need.required}
            hint={
              pending?.id === "post_invoice"
                ? db.settings.integrations.interim_ledger === "disabled"
                  ? "Manual fallback: the finance team posts in the interim ledger, then enters the invoice number here."
                  : "Returned by the interim ledger adapter (mock). Check it before recording."
                : "Recorded in the audit trail with your name and the time."
            }
          >
            {pending?.id === "post_invoice" ? (
              <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder={need.placeholder} />
            ) : (
              <Textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder={need.placeholder} />
            )}
          </Field>
          </div>
        ) : (
          <div className="space-y-4">
            {pending?.id === "approve_release" && (
              <ul className="space-y-2 rounded-xl bg-slate-50 p-3.5 text-[13px]">
                <li className="flex items-center gap-2 text-sage-700"><CircleCheck className="size-4" /> Paid</li>
                <li className="flex items-center gap-2 text-sage-700"><CircleCheck className="size-4" /> No blocking exceptions</li>
                <li className="flex items-center gap-2 text-sage-700"><CircleCheck className="size-4" /> Requested by {userName(db, db.approvals.find((a) => a.orderId === o.id && a.status === "pending")?.requestedBy ?? "")}, not you</li>
              </ul>
            )}
            <Field label="Comment (optional)" hint="Recorded in the audit trail with your name and the time.">
              <Textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder="Anything the team should know?" />
            </Field>
          </div>
        )}
      </Modal>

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
