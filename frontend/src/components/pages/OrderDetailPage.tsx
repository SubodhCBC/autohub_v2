"use client";

import { RaiseExceptionModal } from "@/components/domain/RaiseException";
import { BreakdownTable, QuoteEditorModal } from "@/components/domain/BillingDocs";
import { EvidenceViewer } from "@/components/domain/EvidenceViewer";
import { docBreakdown } from "@/domain/pricing";
import { useState, type ReactNode } from "react";
import Link from "@/components/layout/PortalLink";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Building2,
  CarFront,
  CircleCheck,
  ClipboardCheck,
  Copy,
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
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses, Field, Input, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { Card } from "@/components/ui/Card";
import { toast } from "@/components/ui/Toast";
import { EXCEPTION_TYPE_LABEL, PaymentBadge, SeverityBadge, StatusBadge } from "@/components/domain/badges";
import { OrderStepper, ownerText } from "@/components/domain/OrderProgress";
import { actionsFor, nextStep, provenanceOf, type AvailableAction } from "@/domain/orders";
import { can } from "@/domain/permissions";
import { BillingPanel, DeliveryPanel, EditOrderModal, EvidenceList, FundingBanner, OrderActions, PaymentFields, PaymentsList, PendingChangeBanner, StockBadge } from "@/components/domain/OrderPanels";
import { ACTIONS, blockingExceptions, catalogueCharges, catalogueRule, isOverride, type ActionId } from "@/domain/workflow";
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
  request_stock_check: { field: "Note for the checker (optional)", required: false, placeholder: "e.g. Not showing in yard stock at Wellington" },
  confirm_stock_unmatched: { field: "What didn't match?", required: true, placeholder: "e.g. Vehicle not found in yard; chassis differs" },
};

/* Sign-off decisions open a short confirm with an optional comment. Everyday status
   changes (check billing, send PO, ready to dispatch, book delivery…) are one click. */
const CONFIRM_ONLY: ActionId[] = ["approve_release", "approve_charges", "approve_funding_exception", "approve_change"];

const SUCCESS: Partial<Record<ActionId, string>> = {
  validate: "Order validated",
  submit_charges: "Charges submitted",
  approve_charges: "Price approved",
  reject_charges: "Charges returned to the employee",
  request_invoice: "Invoice instruction sent to finance",
  post_invoice: "Invoice created",
  create_quote: "Quote saved",
  record_payment: "Payment recorded",
  confirm_delivery: "Delivery confirmed — customer and finance notified",
  request_funding_exception: "Sent to the checker",
  approve_funding_exception: "Release before payment approved",
  reject_funding_exception: "Release before payment declined",
  approve_change: "Order change approved and applied",
  verify_billing: "Billing details verified",
  generate_po: "PO generated and sent to the customer",
  clear_for_dispatch: "Ready for release — the team is notified",
  request_stock_check: "Stock check sent to the checker",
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

export function OrderDetailPage() {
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
  return <OrderView db={db} user={user} order={order} run={run} />;
}

/* ------------------------------------------------------------------ */

function Section({ title, icon, action, children, className }: { title: string; icon: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn(cardSurface, "hover:translate-y-0", cardPadding, "sm:p-6", className)}>
      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-b from-white to-slate-50 text-ink-500 ring-1 ring-slate-200/80 ring-inset [&_svg]:size-4">{icon}</span>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink-900">{title}</h3>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** One line of a spec sheet: quiet label on the left, value on the right. */
function Spec({ label, value, mono, prov, db, createdAt }: { label: string; value: ReactNode; mono?: boolean; prov?: Provenance; db?: Database; createdAt?: string }) {
  const edited = !!prov && !!createdAt && prov.at !== createdAt;
  const title = prov && db ? `${edited ? "Changed" : "Entered"} by ${userName(db, prov.by)} · ${dateTime(prov.at)} · ${prov.source === "import" ? "File import" : "Manual entry"}` : undefined;
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5" title={title}>
      <dt className="flex shrink-0 items-center gap-1.5 text-[13px] text-ink-400">
        {label}
        {edited && <span className="size-1.5 rounded-full bg-sky-400" aria-label="Changed after capture" />}
      </dt>
      <dd className={cn("min-w-0 truncate text-right text-[13.5px] text-ink-800", mono && "font-mono text-[12.5px] tracking-tight")}>{value}</dd>
    </div>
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

/** One labelled status in the status bar under the header. */
function StatusItem({ label, sub, children }: { label: string; sub?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 px-5 py-3.5">
      <dt className="text-overline">{label}</dt>
      <dd className="mt-1.5 flex min-w-0 flex-col items-start gap-1">
        {children}
        {sub && <span className="text-caption truncate">{sub}</span>}
      </dd>
    </div>
  );
}

/** Headline figure card under the header (customs value, route, ETA, vessel). */
function KeySpec({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className={cn(cardSurface, "min-w-0 px-5 py-4 hover:translate-y-0")}>
      <p className="text-overline">{label}</p>
      <p className="mt-1.5 truncate text-[16px] font-medium tracking-[-0.015em] text-ink-900 tabular-nums">{value}</p>
      {sub && <p className="text-caption mt-0.5 truncate">{sub}</p>}
    </div>
  );
}

function OrderView({ db, user, order: o, run }: { db: Database; user: SessionUser; order: Order; run: Run }) {
  const [pending, setPending] = useState<AvailableAction | null>(null);
  const [input, setInput] = useState("");
  const [resolving, setResolving] = useState<OrderException | null>(null);
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState<{ code: string; label: string; amount: string }[] | null>(null);
  const [editingDetails, setEditingDetails] = useState(false);
  const [raising, setRaising] = useState(false);
  const canRaise = ACTIONS.raise_exception.roles.includes(user.role);
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const [quoting, setQuoting] = useState(false);
  const [viewingDoc, setViewingDoc] = useState<Evidence | null>(null);
  const canViewEvidence = can(user.role, "evidence.view");
  const canEditDetails = can(user.role, "orders.edit") && o.stage !== "delivered";
  const p = (field: string) => ({ prov: provenanceOf(o, field), db, createdAt: o.createdAt });
  const threshold = db.settings.overrideThresholdPct;
  const canEditCharges = ACTIONS.edit_charges.roles.includes(user.role) && !!ACTIONS.edit_charges.from?.includes(o.stage);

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
  const captured = events[events.length - 1];
  const next = nextStep(o);
  const unpaid = o.paymentStatus !== "cleared" && !o.fundingException;
  const releaseGate = (o.stage === "paid" || o.stage === "release_review") && (blockers.length > 0 || unpaid);
  const subtotal = o.charges.reduce((s, c) => s + c.amount, 0);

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
      <Link href="/orders" className="group mb-4 inline-flex items-center gap-1.5 text-[13px] text-ink-500 hover:text-ink-900">
        <ArrowLeft className="size-4 transition-transform group-hover:-translate-x-0.5" />
        Orders
      </Link>

      {/* Hero */}
      <section className={cn(cardSurface, "hover:translate-y-0")}>
          <div className="relative flex flex-col gap-6 p-5 sm:p-7 xl:flex-row xl:items-start xl:justify-between">
            <div className="min-w-0">
              <p className="flex items-center gap-2 text-[11px] font-medium tracking-[0.14em] text-ink-400 uppercase">
                <span className="inline-block size-1.5 rounded-full bg-brand-500" />
                {o.id}
                {o.vehicle.colour && o.vehicle.colour !== "Not recorded" && (
                  <>
                    <span className="text-slate-300">/</span>
                    {o.vehicle.colour}
                  </>
                )}
              </p>
              <h2 className="mt-2 text-[30px] leading-[1.15] font-medium tracking-[-0.03em] text-ink-900">{vehicleName(o)}</h2>
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-ink-500">
                <button
                  onClick={() => navigator.clipboard?.writeText(o.vehicle.vin).then(() => toast.success("Chassis number copied", o.vehicle.vin))}
                  className="group/copy inline-flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1 font-mono text-[12px] tracking-tight text-ink-700 ring-1 ring-slate-200 ring-inset hover:bg-slate-100 hover:text-ink-900"
                  title="Copy chassis number"
                >
                  {o.vehicle.vin}
                  <Copy className="size-3 opacity-50 group-hover/copy:opacity-100" />
                </button>
                <span>{o.customer.name}</span>
                <span className="text-slate-300">•</span>
                <span>{o.customer.type === "dealer" ? "Dealer" : "Private buyer"}</span>
              </div>
            </div>

            {/* Actions — one main button for this role's next step; the rest under More */}
            <OrderActions
              actions={actions}
              nextRole={next.role}
              nextText={next.text}
              role={user.role}
              canEditDetails={canEditDetails}
              onStart={start}
              onEdit={() => setEditingDetails(true)}
              done={
                o.stage === "delivered" ? (
                  o.reconciled ? (
                    <Badge variant="success" size="md" icon={<CircleCheck />}>
                      Complete · reconciled
                    </Badge>
                  ) : can(user.role, "reconciliation.run") ? (
                    <Link href="/reconciliation" className={buttonClasses("primary", "md")}>
                      Open reconciliation <ArrowRight />
                    </Link>
                  ) : undefined
                ) : undefined
              }
            />
          </div>
      </section>

      {/* Status bar */}
      <section aria-label="Order status" className={cn(cardSurface, "mt-4 hover:translate-y-0")}>
        <dl className="grid grid-cols-2 divide-slate-100 sm:grid-cols-3 xl:grid-cols-5 xl:divide-x [&>div]:border-slate-100 max-xl:[&>div]:border-b">
          <StatusItem label="Status" sub={ownerText(o)}>
            <StatusBadge order={o} />
          </StatusItem>
          <StatusItem label="Payment">
            {o.fundingException && o.paymentStatus !== "cleared" ? <Badge variant="info">Release before payment</Badge> : <PaymentBadge status={o.paymentStatus} />}
          </StatusItem>
          <StatusItem label="Reconciliation">
            {o.reconciled ? (
              <Badge variant="success" icon={<CircleCheck />}>
                Reconciled
              </Badge>
            ) : (
              <Badge variant="warning">Not yet reconciled</Badge>
            )}
          </StatusItem>
          <StatusItem label="Source" sub={o.sourceRef ? `Ref ${o.sourceRef}` : undefined}>
            <Badge variant="neutral">{o.source === "import" ? "File import" : "Manual entry"}</Badge>
          </StatusItem>
          <StatusItem label="Stock">{o.stage === "delivered" ? <Badge variant="success">Delivered</Badge> : <StockBadge order={o} />}</StatusItem>
        </dl>
      </section>

      {/* Key specs */}
      <div className="mt-4 grid grid-cols-2 gap-4 lg:grid-cols-4">
            <KeySpec label="Customs value" value={money(o.vehicle.valueNzd)} sub="NZD" />
            <KeySpec label="Route" value={`${o.voyage.originPort} → ${o.voyage.destinationPort}`} sub={o.customer.region} />
            <KeySpec
              label={o.voyage.arrivedAt ? "Landed" : "ETA"}
              value={date(o.voyage.arrivedAt ?? o.voyage.eta)}
              sub={o.voyage.arrivedAt ? relative(o.voyage.arrivedAt) : "At sea"}
            />
            <KeySpec label="Vessel" value={o.voyage.vessel.replace("MV ", "")} sub={`Voyage ${o.voyage.voyageNo}`} />
      </div>

      {/* Progress */}
      <section className={cn(cardSurface, "mt-4 px-4 pt-6 pb-5 hover:translate-y-0 sm:px-7")}>
        <OrderStepper order={o} blocked={releaseGate || (o.stage === "captured" && blockers.length > 0)} />
      </section>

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

      <PendingChangeBanner db={db} order={o} user={user} onDecide={(approve) => start({ id: approve ? "approve_change" : "reject_change", label: approve ? "Approve order change" : "Reject order change", blocked: null })} />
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

      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        {/* Main column */}
        <div className="space-y-5 xl:col-span-2">
          <Section title="Vehicle & voyage" icon={<Ship />}>
            <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
              <SpecGroup title="Vehicle">
                <Spec label="Make & model" value={`${o.vehicle.make} ${o.vehicle.model}`} {...p("vehicle.model")} />
                <Spec label="Year" value={o.vehicle.year} {...p("vehicle.year")} />
                <Spec label="Colour" value={o.vehicle.colour} {...p("vehicle.colour")} />
                <Spec label="Odometer" {...p("vehicle.odometerKm")} value={o.vehicle.odometerKm ? `${o.vehicle.odometerKm.toLocaleString("en-NZ")} km` : <span className="text-ink-400">Not recorded</span>} />
                <Spec label="Chassis / VIN" value={o.vehicle.vin} mono {...p("vehicle.vin")} />
                <Spec label="Customs value" value={money(o.vehicle.valueNzd)} {...p("vehicle.valueNzd")} />
              </SpecGroup>
              <SpecGroup title="Voyage">
                <Spec label="Vessel" value={o.voyage.vessel} {...p("voyage.vessel")} />
                <Spec label="Voyage" value={o.voyage.voyageNo} mono {...p("voyage.voyageNo")} />
                <Spec label="Route" value={`${o.voyage.originPort} → ${o.voyage.destinationPort}`} {...p("voyage.destinationPort")} />
                <Spec label="ETA" value={date(o.voyage.eta)} {...p("voyage.eta")} />
                <Spec
                  {...p("voyage.arrivedAt")}
                  label="Arrival"
                  value={o.voyage.arrivedAt ? <span className="text-sage-700">Landed {date(o.voyage.arrivedAt)}</span> : <span className="text-violet-700">At sea</span>}
                />
              </SpecGroup>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-caption">
              <span className="size-1.5 rounded-full bg-sky-400" /> Changed after capture · hover any value to see who entered it and when
            </p>
            <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-slate-50/80 px-3.5 py-2.5 text-[12.5px] ring-1 ring-slate-100 ring-inset">
              <Ship className="size-4 shrink-0 text-ink-400" />
              {db.settings.integrations.hubnet === "disabled" ? (
                <span className="text-ink-400">Hubnet comparison unavailable — adapter disabled until security approval. Manual record is the working copy.</span>
              ) : (
                <span className="text-ink-700">
                  <span className="font-medium text-sage-700">Hubnet (mock): match</span> · vessel, voyage and chassis agree with the operational record. Read-only comparison — nothing is overwritten.
                </span>
              )}
            </div>
          </Section>

          <Section title="Evidence" icon={<FileCheck2 />} action={<Badge variant={(o.evidence?.length ?? 0) > 0 ? "success" : "neutral"}>{o.evidence?.length ?? 0} {(o.evidence?.length ?? 0) === 1 ? "document" : "documents"}</Badge>}>
            <EvidenceList db={db} order={o} user={user} run={run} />
          </Section>

          <Section
            title="Charge package"
            icon={<ReceiptText />}
            action={
              <div className="flex items-center gap-2">
                {o.charges.some((c) => c.overridden) ? <Badge variant="violet">Override · needs approval</Badge> : o.charges.length ? <Badge variant="success">Catalogue rates</Badge> : null}
                {canEditCharges && (
                  <Button size="sm" variant="secondary" onClick={openCharges}>
                    Edit charges
                  </Button>
                )}
              </div>
            }
          >
            {o.charges.length === 0 ? (
              <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">
                Charges are assembled from the confirmed catalogue when the order is submitted for pricing.
              </p>
            ) : (
              <div className="-mx-4 sm:-mx-6">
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
          </Section>

          <Section title="Billing & PO" icon={<ClipboardCheck />}>
            <BillingPanel db={db} order={o} user={user} />
          </Section>

          <Section title="Invoice & payment" icon={<FileText />} action={<PaymentBadge status={o.paymentStatus} />}>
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
              <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">
                No invoice instruction yet. Operations sends it to finance once charges are approved — the invoice itself lives in the interim ledger.
              </p>
            )}
            <PaymentsList db={db} order={o} />
          </Section>

          <Section title="Delivery" icon={<Truck />}>
            <DeliveryPanel db={db} order={o} />
          </Section>
        </div>

        {/* Side column */}
        <div className="space-y-5">
          <Section title="Customer" icon={<Building2 />}>
            <p className="text-[15px] font-medium tracking-[-0.01em] text-ink-900">{o.customer.name}</p>
            <p className="text-caption">{o.customer.type === "dealer" ? "Dealer" : "Private buyer"} · {o.customer.region}</p>
            <ul className="mt-4 space-y-2.5 border-t border-slate-100 pt-4 text-[13px] text-ink-600">
              <li className="flex items-center gap-2.5"><UserRound className="size-4 shrink-0 text-ink-400" strokeWidth={1.75} />{o.customer.contact}</li>
              <li className="flex items-center gap-2.5"><Mail className="size-4 shrink-0 text-ink-400" strokeWidth={1.75} />{o.customer.email}</li>
              <li className="flex items-center gap-2.5"><Phone className="size-4 shrink-0 text-ink-400" strokeWidth={1.75} />{o.customer.phone}</li>
              {o.delivery && (
                <>
                  <li className="flex items-center gap-2.5"><MapPin className="size-4 shrink-0 text-ink-400" strokeWidth={1.75} />{o.delivery.address}</li>
                  <li className="flex items-center gap-2.5"><Truck className="size-4 shrink-0 text-ink-400" strokeWidth={1.75} />{o.delivery.transporter}</li>
                </>
              )}
            </ul>
          </Section>

          <Section
            title="Exceptions"
            icon={<TriangleAlert />}
            action={
              <div className="flex items-center gap-2">
                <Badge variant={exceptions.some((e) => e.status === "open") ? "danger" : "success"}>{exceptions.filter((e) => e.status === "open").length} open</Badge>
                {canRaise && (
                  <Button size="sm" variant="secondary" leftIcon={<Plus />} onClick={() => setRaising(true)}>
                    Raise
                  </Button>
                )}
              </div>
            }
          >
            {exceptions.length === 0 ? (
              <p className="flex items-center gap-2 text-[13px] text-sage-700">
                <BadgeCheck className="size-4" /> No exceptions on this order.
              </p>
            ) : (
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
                      {e.status === "open" && user.role === e.ownerRole && (
                        <Button size="sm" variant="secondary" className="ml-auto" onClick={() => setResolving(e)}>
                          Resolve
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Activity" icon={<ScrollText />}>
            <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-4 before:w-px before:bg-slate-200">
              {events.slice(0, 8).map((ev) => (
                <li key={ev.id} className="relative flex gap-3">
                  <Avatar name={userName(db, ev.actorId)} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-ink-800">{ev.action}</p>
                    <p className="text-caption truncate">
                      {userName(db, ev.actorId)} · {dateTime(ev.at)}
                    </p>
                    {ev.detail && <p className="text-caption break-words">{ev.detail}</p>}
                  </div>
                </li>
              ))}
            </ol>
            {captured && (
              <p className="mt-5 border-t border-slate-100 pt-3.5 text-caption">
                Provenance: {captured.action.toLowerCase()} by {userName(db, captured.actorId)} · {dateTime(captured.at)}
              </p>
            )}
          </Section>
        </div>
      </div>

      {/* Charge editor */}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title="Edit charge package"
        description={`Amounts outside the catalogue range by more than ${threshold}% need maker-checker approval.`}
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

      {canEditDetails && <EditOrderModal key={o.updatedAt} db={db} order={o} user={user} open={editingDetails} onClose={() => setEditingDetails(false)} />}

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
              Cancel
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
