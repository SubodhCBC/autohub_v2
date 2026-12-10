"use client";

import { ExceptionMeta } from "@/components/domain/ExceptionContext";
import { CustomerOrderPage } from "./CustomerOrderPage";
import { RaiseExceptionModal } from "@/components/domain/RaiseException";
import { InvoiceSteps, type InvoiceSent } from "@/components/domain/InvoiceSteps";
import { ConfirmDialog, SuccessDialog } from "@/components/domain/ConfirmDialogs";
import { RecordPaymentModal } from "@/components/domain/RecordPaymentModal";
import { ActionFlow, type FlowCopy } from "@/components/domain/ActionFlow";
import { LaterFieldsForm, laterValues } from "@/components/domain/LaterFieldsForm";
import { stepCopy } from "@/components/domain/stepCopy";
import { BillingDocModal } from "@/components/domain/BillingDocs";
import { chargesOnlyBreakdown, type BillingDocKind } from "@/domain/pricing";
import { useRef, useState, type ReactNode } from "react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { useParams } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  CalendarDays,
  Gavel,
  Hourglass,
  MapPin,
  Route,
  UserRound,
  ChevronDown,
  History,
  Images,
  Layers,
  Lock,
  ClipboardList,
  ShieldCheck,
  BadgeCheck,
  CircleDollarSign,
  FilePlus2,
  Building2,
  CarFront,
  CircleCheck,
  FileText,
  ReceiptText,
  ScrollText,
  Ship,
  ShieldAlert,
  TriangleAlert,
  Info,
  PencilLine,
  Trash2,
  Truck,
  Workflow,
  Plus,
  X,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses, Checkbox, Field, Input, Textarea } from "@/components/ui/FormControls";
import { FilePickButton } from "@/components/domain/FilePickButton";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { Card } from "@/components/ui/Card";
import { toast } from "@/components/ui/Toast";
import { ApprovalKindBadge, CheckerRequestBadge, PaymentBadge } from "@/components/domain/badges";
import { OrderStepper } from "@/components/domain/OrderProgress";
import { StatusBadge } from "@/components/domain/badges";
import { approvalGroupOf, currentTab, ORDER_TABS, queueFor, queueStageLabel, tabStep, type QueueGroup } from "@/domain/queue";
import { actionsFor, EDIT_STEPS, nextStep, provenanceOf, type AvailableAction, type EditStepField } from "@/domain/orders";
import { can, PermissionError } from "@/domain/permissions";
import { orderGroupKeys, orderViewPolicy, showsBanner, type OrderSectionId } from "@/domain/orderView";
import { usePortalRouter } from "@/hooks/usePortal";
import { removeOrder, removeOrderEvidence, removeOrderImages, removePayment } from "@/store/db";
import { ClearanceHoldBanner, PaymentHoldBanner, RiskInspectionBanner, StockCheckBanner, OrderActions, PaymentsList, PendingChangeBanner, PoPanel, ReleasePanel } from "@/components/domain/OrderPanels";
import { VehicleImagesGallery } from "@/components/domain/VehicleImagesGallery";
import { ACTIONS, actionLabel, blockingExceptions, canRun, catalogueCharges, isOverride, pendingApproval, statusOf, WorkflowError, type ActionId } from "@/domain/workflow";
import { columnOf, CREATE_FIELDS, ORDER_FIELDS, SECTION_LABEL, type OrderFieldSection } from "@/domain/imports";
import { groupFields, INSPECTION_FIELDS, laterFieldsFor } from "@/domain/orderFields";
import { employeeIdOf, requestedOf, updatedOf, userName, vehicleName } from "@/domain/selectors";
import { Avatar } from "@/components/ui/Avatar";
import { date, dateTime, money, moneyExact, plural, relative } from "@/lib/format";
import { ROLE_LABELS, type Role, type SessionUser } from "@/types/auth";
import type { Approval, Database, Order, Provenance } from "@/types/domain";
import { CreatedMeta } from "@/components/domain/CreatedMeta";

type Run = ReturnType<typeof useWorkspace>["run"];


/* Actions that ask for input before running. */
const NEEDS_INPUT: Partial<Record<ActionId, { field: string; required: boolean; placeholder: string }>> = {
  hold_payment: { field: "Why is the payment on hold?", required: true, placeholder: "e.g. Payment received short" },
  hold_release: { field: "Why is the clearance on hold?", required: true, placeholder: "e.g. Chassis number doesn't match the vehicle" },
  resubmit_release: { field: "What was fixed? (optional)", required: false, placeholder: "e.g. Chassis number corrected" },
  reject_change: { field: "Reason", required: true, placeholder: "Why is this change being returned?" },
  confirm_stock_not_found: { field: "What didn't match?", required: true, placeholder: "e.g. Vehicle not in the yard; chassis differs" },
  fail_inspection: { field: "Why did it fail?", required: true, placeholder: "e.g. Asbestos found in the brake pads; rust on the chassis rails" },
};

/* Sign-offs and hand-offs open a short confirm with an optional comment. */
/** Steps where the role fills its after-creation fields: shipping (employee) or inspection (checker). */
const RECORD_STEPS: ActionId[] = ["resubmit_release", "approve_release", "pass_inspection", "fail_inspection"];
/** Highest-risk inspection: the checker fills only the inspection fields. */
const INSPECTION_STEPS: ActionId[] = ["pass_inspection", "fail_inspection"];

const CONFIRM_ONLY: ActionId[] = ["validate", "generate_po", "resume_payment", "approve_release", "approve_change", "release_vehicle", "confirm_stock_found", "pass_inspection"];

/** What happens when the step is confirmed — shown at the top of every step's confirmation. */
const CONFIRM_TEXT: Partial<Record<ActionId, string>> = {
  validate: "The order details are confirmed. The order moves to Pricing, where you set the price breakdown.",
  generate_po: "The PO is generated from this price breakdown and sent to Finance, who raise the invoice.",
  generate_invoice: "The invoice is raised from the PO, posted to the ledger and emailed to the customer. The order moves to Awaiting payment.",
  record_payment:
    "Finance confirms the funds are in the bank, records the payment against the invoice and clears it in the one step. The vehicle is marked paid, the ledger is updated and the order goes to the Checker for release clearance.",
  hold_payment: "The payment goes on hold. Nothing moves until Finance resumes it.",
  resume_payment: "The hold is lifted and the order goes back to where it was with Finance.",
  approve_release: "The vehicle is cleared for release. The employee is notified to release it.",
  hold_release: "The clearance goes on hold and the order goes back to the employee with your reason.",
  resubmit_release: "The order goes back to the Checker for release clearance.",
  release_vehicle: "The vehicle is released and the customer is notified. This completes the order.",
  approve_change: "The requested change is applied to the order.",
  reject_change: "The requested change is returned and nothing on the order changes.",
  confirm_stock_found: "The vehicle is confirmed in stock and the employee is notified.",
  confirm_stock_not_found: "The vehicle is marked not found and the employee is notified with your note.",
  pass_inspection: "The inspection is saved and passed. The employee is notified and can generate the PO.",
  fail_inspection: "The inspection is saved and failed. A blocking exception goes to the employee with your note.",
};

const SUCCESS: Partial<Record<ActionId, string>> = {
  validate: "Details confirmed — set the price breakdown",
  edit_charges: "Price breakdown saved",
  generate_po: "PO generated and sent to Finance",
  generate_invoice: "Invoice generated and sent to the customer",
  record_payment: "Payment recorded",
  hold_payment: "Payment placed on hold",
  resume_payment: "Payment resumed",
  approve_release: "Clearance approved — the employee can release the vehicle",
  hold_release: "Clearance on hold — sent back to the employee",
  resubmit_release: "Resubmitted for clearance",
  release_vehicle: "Vehicle released — customer notified",
  approve_change: "Order change approved and applied",
  confirm_stock_found: "Stock found — the employee is notified",
  confirm_stock_not_found: "Stock not found — the employee is notified",
  pass_inspection: "Inspection passed — the employee is notified",
  fail_inspection: "Inspection failed — blocking exception sent to the employee",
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
  // The buyer's own copy of their order — and only if it is theirs (domain/customers).
  if (user.role === "customer") return <CustomerOrderPage />;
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
  // /orders/AH-… (every role) and Admin everywhere: the read-only overview — hero card, timeline & logs, details by stage.
  if (mode === "view" || user.role === "admin") return <OrderOverview db={db} user={user} order={order} />;
  // Checker › High Risk or Release approval: the request page — details up to that stage, then approve or raise an exception.
  const request = user.role === "checker" ? checkerRequestOf(db, order.id) : undefined;
  if (request) return <CheckerRequestView key={request.id} db={db} user={user} order={order} request={request} run={run} />;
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


/**
 * The price breakdown, the same in Pricing & PO (amounts editable) and everywhere
 * else (read-only): fixed items, one total worked out by `breakdownOf`
 * (subtotal, GST 15%, PO total — exact to the cent, as on the PO).
 */
function PriceBreakdownCard({
  items,
  breakdown,
  threshold,
  fixedCodes,
  compact = false,
  onAmount,
  onLabel,
  onRemove,
  onAdd,
}: {
  items: { code: string; label: string; amount: string }[];
  breakdown: { subtotal: number; gst: number; total: number };
  threshold: number;
  /** Editable mode: items already on the order — amount only; everything else was just added. */
  fixedCodes?: Set<string>;
  compact?: boolean;
  onAmount?: (index: number, amount: string) => void;
  onLabel?: (index: number, label: string) => void;
  onRemove?: (index: number) => void;
  onAdd?: () => void;
}) {
  return (
    <div className={cn(!compact && "p-3.5 sm:p-5")}>
      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
        {/* Card header */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/90 px-3.5 py-2 sm:px-4">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <h4 className="text-[13px] font-semibold tracking-[-0.01em] text-ink-900">Price breakdown</h4>
            <span className="hidden text-[11px] text-ink-400 sm:inline">· Price list (NZD)</span>
          </div>
          <span className="shrink-0 rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-ink-600 ring-1 ring-slate-200/80 tabular-nums">
            {items.length} items
          </span>
        </div>

        {/* Column strip */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-1.5 text-[10px] font-semibold tracking-[0.06em] text-ink-400 uppercase sm:px-4">
          <span>Item</span>
          <span className={cn("text-right sm:w-36", onAmount && "max-sm:hidden", onRemove && "sm:mr-9")}>Amount</span>
        </div>

        {/* Line items */}
        <ul className="divide-y divide-slate-100">
          {items.map((c, i) => {
            const off = c.amount !== "" && isOverride(c.code, Number(c.amount) || 0, threshold);
            const added = !!onAmount && !!fixedCodes && !fixedCodes.has(c.code);
            return (
              <li
                key={c.code}
                className={cn(
                  "flex items-center justify-between gap-2.5 px-3.5 transition-colors sm:px-4",
                  onAmount ? "py-1.5 focus-within:bg-brand-50/30 hover:bg-slate-50/60" : "py-2 hover:bg-slate-50/50",
                  onAmount && "max-sm:flex-wrap max-sm:gap-y-1.5",
                  added && "bg-brand-50/20",
                )}
              >
                <div className={cn("flex min-w-0 flex-1 items-center gap-2.5", onAmount && "max-sm:basis-full")}>
                  <span
                    className={cn(
                      "flex size-5 shrink-0 items-center justify-center rounded-md text-[10.5px] font-semibold tabular-nums",
                      added ? "bg-brand-50 text-brand-700" : "bg-slate-100 text-ink-500",
                    )}
                  >
                    {i + 1}
                  </span>
                  {added ? (
                    <Input
                      aria-label={`Item ${i + 1} description`}
                      value={c.label}
                      autoFocus={!c.label && !c.amount}
                      placeholder="Item description, e.g. Extra cleaning"
                      onChange={(e) => onLabel?.(i, e.target.value)}
                      invalid={!c.label.trim() && c.amount !== ""}
                      className="h-8 text-[13px] font-medium"
                    />
                  ) : (
                    <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] font-medium break-words text-ink-800 sm:flex-nowrap sm:truncate">
                      {c.label}
                      {off && <Badge variant="violet">Off price list</Badge>}
                    </p>
                  )}
                </div>
                <div className={cn("shrink-0 sm:w-36", onAmount && "max-sm:ml-7.5 max-sm:flex-1")}>
                  {onAmount ? (
                    <Input
                      aria-label={`${c.label} amount`}
                      inputMode="decimal"
                      value={c.amount}
                      placeholder="0.00"
                      leftIcon={<span className="text-[12px] font-medium text-ink-400">$</span>}
                      onChange={(e) => onAmount(i, e.target.value.replace(/[^\d.]/g, ""))}
                      className={cn("h-8 text-right text-[13px] font-medium text-ink-900 tabular-nums", off && "border-violet-300")}
                    />
                  ) : (
                    <p className="text-right text-[13px] font-semibold whitespace-nowrap text-ink-900 tabular-nums">
                      {moneyExact(Number(c.amount) || 0)}
                    </p>
                  )}
                </div>
                {onRemove && (
                  <span className="flex w-7 shrink-0 justify-center">
                    {added && (
                      <button
                        type="button"
                        aria-label={`Remove ${c.label || `item ${i + 1}`}`}
                        title="Remove — only items you just added, before saving"
                        onClick={() => onRemove(i)}
                        className="flex size-7 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>

        {onAdd && (
          <div className="border-t border-slate-100 px-3.5 py-1.5 sm:px-4">
            <button
              type="button"
              onClick={onAdd}
              className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[12px] font-semibold text-brand-700 transition-colors hover:bg-brand-50"
            >
              <Plus className="size-3.5" /> Add item
            </button>
          </div>
        )}

        {/* Balanced compact totals bar */}
        <div className="flex flex-col gap-2 border-t border-slate-200 bg-slate-50/80 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
          <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]">
            <div className="flex items-baseline gap-1.5">
              <dt className="text-ink-500">Subtotal</dt>
              <dd className="font-semibold text-ink-800 tabular-nums">{moneyExact(breakdown.subtotal)}</dd>
            </div>
            <span className="text-ink-300">·</span>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-ink-500">GST 15%</dt>
              <dd className="font-semibold text-ink-800 tabular-nums">{moneyExact(breakdown.gst)}</dd>
            </div>
          </dl>
          <div className="flex items-baseline justify-between gap-2.5 sm:justify-end">
            <span className="text-[12px] font-semibold text-ink-700">
              PO total <span className="font-normal text-ink-400">NZD</span>
            </span>
            <span className="text-[17px] font-semibold tracking-[-0.02em] text-ink-900 tabular-nums">
              {moneyExact(breakdown.total)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Release request: the payment cleared and the order moved on by itself — no request to send.
 * The employee keeps the shipping details here (forwarder, B/L, container…), any time until release.
 */
function ShippingPanel({ db, order: o, user, work, run }: { db: Database; order: Order; user: SessionUser; work: boolean; run: ReturnType<typeof useWorkspace>["run"] }) {
  const canSave = work && ACTIONS.save_shipping.roles.includes(user.role) && !!ACTIONS.save_shipping.from?.includes(o.stage);
  const saved = laterValues(o, "employee");
  const [values, setValues] = useState<Record<string, string>>(saved);
  const changed = Object.keys(saved).some((k) => (values[k] ?? "").trim() !== saved[k]);
  // Recording the payment clears it, so that is the event to credit; older orders have their own
  // Clear payment entry.
  const cleared = db.audit.find((e) => e.orderId === o.id && (e.action === ACTIONS.record_payment.label || e.action === ACTIONS.clear_payment.label));
  const filled = laterFieldsFor("employee").filter((f) => saved[columnOf(f)]);
  return (
    <Sub>
      <div className="mb-5 flex items-start gap-3 rounded-xl border border-sage-200 bg-sage-50/60 px-4 py-3">
        <CircleCheck className="mt-px size-4 shrink-0 text-sage-600" />
        <p className="text-[13px] text-sage-800">
          <span className="font-semibold">Payment confirmed{cleared ? ` by ${userName(db, cleared.actorId)} · ${dateTime(cleared.at)}` : ""}.</span>{" "}
          Sent to the Checker for release clearance automatically{o.highRisk ? " (highest risk)" : ""} — the vehicle can be released once it&apos;s approved.
        </p>
      </div>
      {canSave ? (
        <div className="space-y-3">
          <LaterFieldsForm role="employee" values={values} onChange={setValues} />
          <div className="flex justify-end">
            <Button variant="secondary" disabled={!changed} onClick={() => run("save_shipping", o.id, { record: values }, "Shipping details saved")}>
              Save shipping details
            </Button>
          </div>
        </div>
      ) : filled.length ? (
        <SpecGroup title="Shipping details">
          {filled.map((f) => (
            <Spec key={f.key} label={f.label} value={f.options?.find((x) => x.value === saved[columnOf(f)])?.label ?? saved[columnOf(f)]} />
          ))}
        </SpecGroup>
      ) : (
        <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">No shipping details yet — the employee adds them here.</p>
      )}
    </Sub>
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
      <dd className={cn("min-w-0 text-right text-[13.5px] [overflow-wrap:anywhere] text-ink-800 sm:truncate", mono && "font-mono text-[12.5px] tracking-tight")}>{value}</dd>
    </div>
  );
}

const RECORD_SECTIONS: OrderFieldSection[] = ["order", "customer", "vehicle", "freight", "inspection"];

const CREATE_KEYS = new Set(CREATE_FIELDS.map((f) => f.key));
const STEP_CARD_ICON: Partial<Record<OrderFieldSection, ReactNode>> = { customer: <Building2 />, vehicle: <CarFront />, freight: <Ship /> };

/**
 * Order tab: the Create order fields as three cards — Buyer · Vehicle · Shipping — with the same
 * groups, labels and order as Create order and Edit order (one list: EDIT_STEPS + STEP_GROUPS).
 */
/** One Create order step's fields (Buyer, Vehicle or Shipping) as spec groups — inside a card or an accordion. */
/** A Create order field's value as shown on the order: option labels, dates and numbers formatted, "—" when empty. */
function fieldShown(o: Order, f: EditStepField): ReactNode {
  const raw = f.get(o).trim();
  if (!raw) return <span className="text-ink-300">—</span>;
  if (f.options) return f.options.find((x) => x.value === raw)?.label ?? raw;
  if (f.type === "date" && !Number.isNaN(Date.parse(raw))) return date(raw);
  if (f.type === "number" && f.column.key !== "year" && !Number.isNaN(Number(raw))) return Number(raw).toLocaleString("en-NZ");
  return raw;
}

function StepFieldsBody({ db, order: o, step, filledOnly, columns, uniform }: { db: Database; order: Order; step: (typeof EDIT_STEPS)[number]; filledOnly?: boolean; columns?: boolean; uniform?: boolean }) {
  const show = (f: EditStepField) => fieldShown(o, f);
  return (
    <div className={cn(columns ? "grid grid-cols-1 gap-4 md:grid-cols-2" : "space-y-4")}>
      {groupFields(step.section, filledOnly ? step.fields.filter((f) => f.get(o).trim()) : step.fields, (f) => f.column.key).map((g) => (
        // No heading when the group is named like its card (Buyer › Buyer).
        <SpecGroup key={g.title} card={columns} title={!uniform && g.title === SECTION_LABEL[step.section] ? undefined : g.title}>
          {g.fields.map((f) => (
            <Spec
              dense
              key={f.key}
              label={f.label}
              value={show(f)}
              mono={f.column.key === "vin" || f.column.key === "voyage_no" || f.column.key === "booking_no"}
              prov={f.key.startsWith("record.") ? undefined : provenanceOf(o, f.key)}
              db={db}
              createdAt={o.createdAt}
            />
          ))}
          {/* Worked out from the price — not entered, so shown under it. */}
          {g.title === "Price" && <Spec dense label="Customs value (NZD)" value={<span className="font-semibold">{money(o.vehicle.valueNzd)}</span>} prov={provenanceOf(o, "vehicle.valueNzd")} db={db} createdAt={o.createdAt} />}
          {g.title === "Route & dates" && <Spec dense label="Arrival" value={o.voyage.arrivedAt ? date(o.voyage.arrivedAt) : <span className="text-ink-400">Not yet</span>} prov={provenanceOf(o, "voyage.arrivedAt")} db={db} createdAt={o.createdAt} />}
        </SpecGroup>
      ))}
      {!uniform && step.section === "freight" && db.settings.integrations.hubnet !== "disabled" && <p className="text-[12px] font-medium text-sage-700">Hubnet: vessel, voyage and chassis match</p>}
    </div>
  );
}

/** Buyer / Vehicle / Shipping tags: dealer or private, landed or at sea. */
function stepTag(o: Order, section: OrderFieldSection): ReactNode {
  if (section === "customer") return <Badge variant="neutral">{o.customer.type === "dealer" ? "Dealer" : "Private buyer"}</Badge>;
  if (section === "freight") return o.voyage.arrivedAt ? <Badge variant="success">Landed</Badge> : <Badge variant="violet">At sea</Badge>;
  return undefined;
}

/**
 * Order tab: the Create order fields as three cards — Buyer · Vehicle · Shipping — with the same
 * groups, labels and order as Create order and Edit order (one list: EDIT_STEPS + STEP_GROUPS).
 */
function OrderFieldsCards({ db, order: o, filledOnly }: { db: Database; order: Order; filledOnly?: boolean }) {
  return (
    <>
      {EDIT_STEPS.map((step) => (
        <InfoCard key={step.section} icon={STEP_CARD_ICON[step.section]} title={SECTION_LABEL[step.section]} action={stepTag(o, step.section)}>
          <StepFieldsBody db={db} order={o} step={step} filledOnly={filledOnly} />
        </InfoCard>
      ))}
    </>
  );
}

/** Source-record fields filled after creation (system refs, logistics, inspection…). Hidden when there are none. */
function recordGroups(record?: Record<string, string>) {
  if (!record || !Object.keys(record).length) return [];
  return RECORD_SECTIONS.map((sec) => ({
    sec,
    fields: ORDER_FIELDS.filter((f) => f.section === sec && !CREATE_KEYS.has(f.key) && record[columnOf(f)]).map((f) => ({
      label: f.label,
      value: f.options?.find((o) => o.value === record[columnOf(f)])?.label ?? record[columnOf(f)],
    })),
  })).filter((g) => g.fields.length);
}

function RecordBody({ groups, cards }: { groups: ReturnType<typeof recordGroups>; cards?: boolean }) {
  return (
      <div className={cn("grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3", cards ? "gap-4" : "gap-x-8 gap-y-4")}>
        {groups.map((g) => (
          <SpecGroup key={g.sec} card={cards} title={SECTION_LABEL[g.sec]}>
            {g.fields.map((f) => (
              <Spec dense key={f.label} label={f.label} value={f.value} />
            ))}
          </SpecGroup>
        ))}
      </div>
  );
}

function RecordCard({ record }: { record?: Record<string, string> }) {
  const groups = recordGroups(record);
  if (!groups.length) return null;
  return (
    <InfoCard className="lg:col-span-3" icon={<ClipboardList />} title="Added after creation">
      <RecordBody groups={groups} />
    </InfoCard>
  );
}

function SpecGroup({ title, children, card }: { title?: string; children: ReactNode; card?: boolean }) {
  return (
    <div className={cn("min-w-0", card && "rounded-xl border border-slate-200 bg-white px-4 pt-3 pb-1 shadow-[0_1px_2px_rgb(16_24_40/0.04)]")}>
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
    // Sized by its container (it opens in a popup), not the screen.
    <div className="@container">
    <div className="grid grid-cols-1 gap-5 @3xl:grid-cols-[minmax(0,1fr)_280px]">
      <section className={cn(cardSurface, "min-w-0 overflow-hidden")}>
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

      <aside className="grid grid-cols-1 content-start gap-4 @xl:grid-cols-2 @3xl:grid-cols-1">
        <div className="rounded-2xl bg-brand-700 p-5 text-white shadow-[0_12px_30px_-12px_rgb(229_39_26/0.6)]">
          <p className="text-[11px] font-semibold tracking-[0.14em] text-white/70 uppercase">PO total</p>
          <p className="mt-1 text-[28px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{moneyExact(breakdown.total)}</p>
          <p className="mt-2 text-[12.5px] text-white/80">
            Incl. {moneyExact(breakdown.gst)} GST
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
        <div className="@xl:col-span-2 @3xl:col-span-1">
          <Field label="Comment (optional)" hint="Kept in the audit trail.">
            <Textarea rows={3} value={comment} onChange={(e) => onComment(e.target.value)} placeholder="Anything Finance should know?" />
          </Field>
        </div>
      </aside>
    </div>
    </div>
  );
}

/** Why a request was raised: the requester's note, else what the request kind means. */
function requestReason(a: Approval, o: Order): string {
  if (a.requestNote) return a.requestNote;
  switch (a.kind) {
    case "release":
      return o.highRisk ? "Highest risk — sent for release clearance when the payment cleared" : "Payment cleared — verify the vehicle before release";
    case "inspection":
      return "Marked highest risk — risk check (inspection) before the PO is generated";
    case "stock_check":
      return "Confirm the vehicle is physically in stock";
    case "order_change":
      return `High-risk field change${(a.changes?.length ?? 0) === 1 ? "" : "s"} — needs a second person's sign-off`;
  }
}

/**
 * Checker › request page: the request(s) on this order in full — what was asked, who asked and when,
 * why (the requester's note, failed checks, missing fields or other exceptions) and the facts to decide on.
 */
function RequestCard({ db, order: o, wide }: { db: Database; order: Order; wide?: boolean }) {
  const mine = db.approvals.filter((a) => a.orderId === o.id);
  // Open requests first (oldest first), else the latest decided one.
  const open = mine.filter((a) => a.status === "pending").sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
  const latest = mine.filter((a) => a.status !== "pending").sort((a, b) => (b.decidedAt ?? b.requestedAt).localeCompare(a.decidedAt ?? a.requestedAt))[0];
  const list = open.length ? open : latest ? [latest] : [];
  const roleOf = (id: string) => {
    const r = db.users.find((u) => u.id === id)?.role;
    return r ? ROLE_LABELS[r] : "";
  };
  if (!list.length) return null;
  const row = (label: string, value: ReactNode, mono?: boolean) => (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <dt className="shrink-0 text-[12px] text-ink-400">{label}</dt>
      <dd className={cn("min-w-0 text-right text-[12.5px] break-words text-ink-800", mono && "font-mono text-[12px] tracking-tight")}>{value}</dd>
    </div>
  );
  return (
    <section aria-label="Request" className={cn(cardSurface, "hover:translate-y-0")}>
      <header className="flex items-center justify-between gap-2 border-b border-line px-5 py-3">
        <h3 className="text-[11.5px] font-bold tracking-[0.08em] text-ink-500 uppercase">Request</h3>
        {open.length > 1 && <span className="text-[11.5px] font-medium text-ink-400">{open.length} open</span>}
      </header>
      {/* Wide (Checker request page, full layout): request · exceptions · extra information side by side. */}
      <div className={cn("divide-y divide-slate-100", wide && "lg:grid lg:divide-x lg:divide-y-0", wide && (list.length + 1 >= 3 ? "lg:grid-cols-3" : "lg:grid-cols-2"))}>
        {list.map((a) => (
          <div key={a.id} className="px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <ApprovalKindBadge kind={a.kind} />
              {a.status === "pending" ? (
                <Badge variant="warning" dot pulse>
                  Pending
                </Badge>
              ) : (
                <Badge variant={a.status === "approved" ? "success" : "danger"} dot>
                  {a.status === "approved" ? "Approved" : "Not approved"}
                </Badge>
              )}
            </div>
            <p className="mt-2 text-[13px] leading-snug font-medium text-ink-900">{requestReason(a, o)}</p>
            <dl className="mt-2 divide-y divide-slate-100">
              {row(
                "Requested by",
                <>
                  {userName(db, a.requestedBy)}
                  <span className="block text-[11px] text-ink-400">{[roleOf(a.requestedBy), employeeIdOf(db, a.requestedBy)].filter(Boolean).join(" · ")}</span>
                </>,
              )}
              {row(
                "Requested at",
                <>
                  {dateTime(a.requestedAt)}
                  <span className="block text-[11px] text-ink-400">{relative(a.requestedAt)}</span>
                </>,
              )}
              {a.kind === "release" && o.clearanceHold && row("Was on hold", o.clearanceHold.reason)}
              {a.status !== "pending" && a.decidedBy && row("Decided", `${userName(db, a.decidedBy)} · ${dateTime(a.decidedAt!)}`)}
              {a.status !== "pending" && a.reason && row("Decision note", a.reason)}
            </dl>
            {a.kind === "order_change" && !!a.changes?.length && (
              <ul className="mt-2 space-y-1 rounded-lg bg-slate-50/80 px-3 py-2 text-[12px] ring-1 ring-slate-100 ring-inset">
                {a.changes.map((c) => (
                  <li key={c.field}>
                    <span className="text-ink-500">{c.label}:</span> <span className="text-ink-400 line-through">{c.before || "—"}</span> → <span className="font-medium text-ink-900">{c.after || "—"}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}


        {/* Extra information to decide on. */}
        <dl className="px-5 py-3">
          {row("Highest risk", o.highRisk ? "Yes" : "No")}
          {row("Chassis no.", o.vehicle.vin, true)}
          {row("Voyage", `${o.voyage.vessel} · ${o.voyage.arrivedAt ? `landed ${o.voyage.destinationPort}` : `ETA ${date(o.voyage.eta)}`}`)}
          {row("Payment", <PaymentBadge status={o.paymentStatus} />)}
          {o.billing?.po && row("PO", o.billing.po.number, true)}
          {o.invoice?.invoiceNo && row("Invoice", o.invoice.invoiceNo, true)}
        </dl>
      </div>
    </section>
  );
}

/** Top card when an order is opened from a work-queue group: the group, the status and the order in brief. */
function QueueOrderCard({ db, group, order: o, mine, blocked, wide }: { db: Database; group: Pick<QueueGroup, "label">; order: Order; mine: boolean; blocked: boolean; wide?: boolean }) {
  const facts: { label: string; value: ReactNode; sub?: ReactNode; mono?: boolean }[] = [
    { label: "Order", value: o.id, sub: o.source === "import" ? "File import" : "Manual entry" },
    { label: "Vehicle", value: vehicleName(o), sub: <span className="font-mono text-[11.5px] tracking-tight">{o.vehicle.vin}</span> },
    { label: "Customer", value: o.customer.name, sub: o.customer.region },
    { label: "Created by", value: userName(db, o.ownerId), sub: employeeIdOf(db, o.ownerId) || undefined },
    { label: "Created at", value: dateTime(o.createdAt), sub: relative(o.createdAt) },
  ];
  // Value: the invoice once there is one, else the PO (not shown before the PO).
  const value = o.invoice?.invoiceNo ? o.invoice.total : o.billing?.po?.amount;
  if (value)
    facts.push({
      label: "Value",
      value: moneyExact(value),
      sub: o.invoice?.invoiceNo ? (o.invoice.balance > 0.005 && o.invoice.balance < value - 0.005 ? `Invoice · ${moneyExact(o.invoice.balance)} due` : "Invoice total") : "PO total",
    });
  return (
    <section aria-label={group.label} className={cn(cardSurface, "hover:translate-y-0", mine && !blocked && "border-brand-200")}>
      <div className="border-b border-line bg-slate-50/90 px-5 py-4">
        <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink-900">{group.label}</h2>
      </div>
      <dl className={cn("grid grid-cols-2 gap-x-4 gap-y-4 px-5 py-4 sm:gap-x-6", wide ? "lg:grid-cols-3 xl:grid-cols-6" : "lg:grid-cols-1")}>
        {facts.map((f) => (
          <div key={f.label} className={cn("min-w-0", f.label === "Order" && "col-span-2 sm:col-span-1", f.label === "Order" && !wide && "lg:col-span-1")}>
            <dt className="text-[10.5px] font-medium tracking-[0.04em] text-ink-400 uppercase sm:text-[11.5px]">{f.label}</dt>
            {/* The order ID is the focus of the card: larger than the other facts. */}
            <dd className={cn("mt-1 font-semibold break-words text-ink-900 sm:truncate", f.label === "Order" ? "text-[24px] leading-tight tracking-[-0.02em]" : "text-[13.5px] leading-snug sm:text-[14px]")}>{f.value}</dd>
            {f.sub && <dd className="text-caption truncate">{f.sub}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}

/** One finished step in the order's story: one short line. */
type StoryEntry = { key: string; icon: ReactNode; title: string; text: ReactNode; by?: string; at: string; value?: string };

const monoText = (v: string) => <span className="font-mono text-[11.5px] tracking-tight">{v}</span>;

/** The earlier steps of an order, oldest first — what happened, who did it, when, and its key figure. */
function storyOf(db: Database, o: Order): StoryEntry[] {
  const lastBy = (label: string) => db.audit.find((e) => e.orderId === o.id && e.action === label);
  const out: StoryEntry[] = [{ key: "created", icon: <ClipboardList />, title: "Order created", text: `${vehicleName(o)} · ${o.customer.name}`, by: userName(db, o.ownerId), at: o.createdAt }];
  const ri = o.riskInspection;
  if (ri?.status === "passed" && ri.checkedAt) out.push({ key: "risk", icon: <ShieldCheck />, title: "Risk check passed", text: "Inspected by the Checker", by: ri.checkedBy && userName(db, ri.checkedBy), at: ri.checkedAt });
  const po = o.billing?.po;
  if (po) out.push({ key: "po", icon: <FilePlus2 />, title: "PO generated", text: monoText(po.number), by: userName(db, po.generatedBy), at: po.generatedAt, value: moneyExact(po.amount) });
  const inv = o.invoice;
  if (inv?.invoiceNo && inv.postedAt) out.push({ key: "invoice", icon: <ReceiptText />, title: "Invoice sent", text: monoText(inv.invoiceNo), by: inv.postedBy && userName(db, inv.postedBy), at: inv.postedAt, value: moneyExact(inv.total) });
  const pays = inv?.payments ?? [];
  if (inv && pays.length) {
    const last = pays[pays.length - 1];
    out.push({ key: "paid", icon: <CircleDollarSign />, title: "Payment received", text: "Paid in full", by: userName(db, last.by), at: last.at, value: moneyExact(pays.reduce((n, x) => n + x.amount, 0)) });
  }
  if (o.paymentStatus === "cleared") {
    const ev = lastBy(ACTIONS.clear_payment.label) ?? lastBy(ACTIONS.record_payment.label);
    out.push({ key: "cleared", icon: <BadgeCheck />, title: "Payment cleared", text: "Ledger updated", by: ev && userName(db, ev.actorId), at: ev?.at ?? o.updatedAt });
  }
  const shipEv = lastBy(ACTIONS.save_shipping.label);
  if (shipEv) out.push({ key: "shipping", icon: <Ship />, title: "Shipping details saved", text: "For the release", by: userName(db, shipEv.actorId), at: shipEv.at });
  const rel = db.approvals.filter((a) => a.orderId === o.id && a.kind === "release" && a.status === "approved").sort((a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? ""))[0];
  if (rel?.decidedAt) out.push({ key: "clearance", icon: <ShieldCheck />, title: "Cleared for release", text: "Verified by the Checker", by: rel.decidedBy && userName(db, rel.decidedBy), at: rel.decidedAt });
  if (o.releasedAt) {
    const relEv = lastBy(ACTIONS.release_vehicle.label);
    out.push({ key: "released", icon: <Truck />, title: "Vehicle released", text: o.delivery?.transporter ?? "Handed over", by: relEv && userName(db, relEv.actorId), at: o.releasedAt });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Everything about the order in one window (from Order journey › View order file): the Create order
 * fields, what was added after creation, the PO, the invoice and payments, and the release.
 */
function FullDetailsModal({ db, order: o, open, onClose }: { db: Database; order: Order; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} size="2xl" title={`${o.id} · Order file`} description={`${vehicleName(o)} · ${o.customer.name}`} icon={<ClipboardList />}>
      <OrderFile db={db} order={o} />
    </Modal>
  );
}

/** The order file: the Create order fields, what was added after creation, the PO, payment and release. */
function OrderFile({ db, order: o, asCards, canDeleteFinance, onDeletePayment }: { db: Database; order: Order; asCards?: boolean; canDeleteFinance?: boolean; onDeletePayment?: (index: number) => void }) {
  const po = o.billing?.po;
  const ship = laterFieldsFor("employee").filter((f) => o.record?.[columnOf(f)]);
  const rel = db.approvals.filter((a) => a.orderId === o.id && a.kind === "release").sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0];
  const block = (title: string, icon: ReactNode, children: ReactNode) =>
    asCards ? (
      <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
        <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-3.5 sm:px-6">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-ink-600 ring-1 ring-slate-200/80 ring-inset [&_svg]:size-4">{icon}</span>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink-900">{title}</h3>
        </header>
        <div className="bg-slate-50/40 p-4 sm:p-5 [&>.plain]:-m-4 [&>.plain]:bg-white sm:[&>.plain]:-m-5">{children}</div>
      </section>
    ) : (
      <section className="space-y-3">
        <p className="flex items-center gap-2 text-[13.5px] font-semibold text-ink-900 [&_svg]:size-4 [&_svg]:text-ink-400">
          {icon}
          {title}
        </p>
        {children}
      </section>
    );
  return (
      <div className="space-y-7">
        {block(
          asCards ? "Order details" : "Order",
          <ClipboardList />,
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            <OrderFieldsCards db={db} order={o} filledOnly={asCards} />
            <RecordCard record={o.record} />
          </div>,
        )}
        {po &&
          block(
            "Pricing & PO",
            <ReceiptText />,
            <div className={asCards ? "plain [&>div]:rounded-none [&>div]:border-0 [&>div]:shadow-none" : undefined}>
              <PriceBreakdownCard compact items={po.breakdown.lines.map((l) => ({ code: l.code, label: l.label, amount: String(l.amount) }))} breakdown={po.breakdown} threshold={db.settings.overrideThresholdPct} />
            </div>,
          )}
        {(po || o.invoice) &&
          block(
            "Payment",
            <FileText />,
            <div className={cn(asCards ? "plain p-5 sm:p-6" : "rounded-xl border border-slate-200 p-4 sm:p-5")}>
              <PoPanel db={db} order={o} />
              <PaymentsList db={db} order={o} canDelete={canDeleteFinance} onDeletePayment={onDeletePayment} />
            </div>,
          )}
        {(ship.length > 0 || rel || o.releasedAt) &&
          block(
            "Release",
            <Truck />,
            <div className={cn(asCards ? "plain p-5 sm:p-6" : "rounded-xl border border-slate-200 p-4 sm:p-5")}>
              <SpecGroup>
                {ship.map((f) => (
                  <Spec dense key={f.key} label={f.label} value={f.options?.find((x) => x.value === o.record?.[columnOf(f)])?.label ?? o.record?.[columnOf(f)]} />
                ))}
                {rel && (
                  <Spec
                    dense
                    label="Release clearance"
                    value={rel.status === "approved" ? `Approved · ${userName(db, rel.decidedBy!)} · ${dateTime(rel.decidedAt!)}` : rel.status === "pending" ? "With the Checker" : "On hold"}
                  />
                )}
                {o.clearanceHold && <Spec dense label="Hold reason" value={o.clearanceHold.reason} />}
                {o.releasedAt && <Spec dense label="Released" value={dateTime(o.releasedAt)} />}
              </SpecGroup>
            </div>,
          )}
      </div>
  );
}

/** "Order journey": one short card under the current step — a line per milestone reached. */
function OrderStory({ db, order: o, fileInline, className = "mt-5" }: { db: Database; order: Order; fileInline?: boolean; className?: string }) {
  const entries = storyOf(db, o);
  const [full, setFull] = useState(false);
  if (!entries.length) return null;
  return (
    <section aria-label="Order journey" className={cn(cardSurface, className, "hover:translate-y-0")}>
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 sm:px-6">
        <h3 className="min-w-0 truncate text-[11.5px] font-bold tracking-[0.08em] text-ink-500 uppercase">
          Order journey{" "}
          <span className="ml-1 font-medium tracking-normal text-ink-400 normal-case tabular-nums">
            · {entries.length}
            <span className="max-sm:hidden"> milestone{entries.length === 1 ? "" : "s"} reached</span>
          </span>
        </h3>
        {!fileInline && (
          <button type="button" onClick={() => setFull(true)} className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-semibold whitespace-nowrap text-brand-600 hover:text-brand-700">
            View order file <ArrowRight className="size-3.5" />
          </button>
        )}
      </header>
      <FullDetailsModal db={db} order={o} open={full} onClose={() => setFull(false)} />
      <ol className="divide-y divide-slate-100">
        {entries.map((e) => (
          <li key={e.key} className="flex items-center gap-3 px-5 py-2.5 sm:px-6">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-sage-50 text-sage-700 ring-1 ring-sage-200/80 ring-inset [&_svg]:size-3.5">{e.icon}</span>
            <p className="min-w-0 flex-1 truncate text-[13px]">
              <span className="font-semibold text-ink-900">{e.title}</span>
              <span className="text-ink-300"> · </span>
              <span className="text-ink-500">{e.text}</span>
            </p>
            {e.value && <span className="shrink-0 text-[13px] font-semibold text-ink-900 tabular-nums">{e.value}</span>}
            <span className="hidden w-40 shrink-0 truncate text-right text-[12px] text-ink-400 sm:block" title={dateTime(e.at)}>
              {e.by ? `${e.by} · ` : ""}
              {relative(e.at)}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function OrderView({ db, user, order: o, run, work }: { db: Database; user: SessionUser; order: Order; run: Run; work: boolean }) {
  const [pending, setPending] = useState<AvailableAction | null>(null);
  const [input, setInput] = useState("");
  /** Shipping (employee) or inspection (checker) fields filled on this step. */
  const [recordInput, setRecordInput] = useState<Record<string, string>>({});
  /** Generate PO ran (one click): its success screen. */
  const [poSent, setPoSent] = useState<FlowCopy | null>(null);
  // Price & PO › Pricing: the existing items are fixed (no role removes or renames them) — only each amount is
  // entered. New items can be added; until saved, an added item can still be taken out again.
  // Saved with "Save draft" or "Generate PO".
  const [priceDraft, setPriceDraft] = useState<{ code: string; label: string; amount: string }[]>(() =>
    (o.charges.length ? o.charges : catalogueCharges()).map((c) => ({ code: c.code, label: c.label, amount: String(c.amount) })),
  );
  const router = usePortalRouter();
  const [raising, setRaising] = useState(false);
  /** Finance › Generate invoice on this page: what was sent (keeps the "Sent" step after the order moves on). */
  const [invoiceSent, setInvoiceSent] = useState<InvoiceSent | null>(null);
  /** The "Invoice sent" confirmation popup. */
  const [invoiceDone, setInvoiceDone] = useState(false);
  /** Awaiting payment › Record payment window. */
  const [recording, setRecording] = useState(false);
  const canRaise = ACTIONS.raise_exception.roles.includes(user.role);
  const canEditDetails = work && can(user.role, "orders.edit") && o.stage !== "released";
  const threshold = db.settings.overrideThresholdPct;
  // Employee › Awaiting Checker: a highest-risk order waiting for the Checker's risk check. Pricing & PO
  // stays closed until it passes — the page shows the order and the risk check instead.
  const riskWait = work && user.role === "employee" && !!pendingApproval(db, o.id, "inspection");
  const canEditCharges = work && !riskWait && ACTIONS.edit_charges.roles.includes(user.role) && !!ACTIONS.edit_charges.from?.includes(o.stage);

  const draftCharges = priceDraft.map((c) => ({ code: c.code, label: c.label.trim(), amount: Number(c.amount) || 0 }));
  /** Items already on the order (or the price list, for a new breakdown): fixed — amount only. */
  const fixedCodes = new Set((o.charges.length ? o.charges : catalogueCharges()).map((c) => c.code));
  const draftBreakdown = chargesOnlyBreakdown({ ...o, charges: draftCharges });
  const draftChanged =
    draftCharges.length !== o.charges.length || draftCharges.some((c, i) => o.charges[i]?.code !== c.code || o.charges[i]?.amount !== c.amount || o.charges[i]?.label !== c.label);

  /** Save the inline breakdown (only when it changed). Returns false if saving failed. */
  function savePriceDraft(quiet = false) {
    if (!draftChanged) return true;
    if (priceDraft.some((c) => !c.label.trim())) {
      toast.error("Add a description", "Every added item needs a description.");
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
  const events = db.audit.filter((e) => e.orderId === o.id);
  const next = nextStep(o);
  const st = statusOf(o);
  // Tabs follow the order: they open on the current step, and move on when it does.
  const [pick, setPick] = useState<{ tab: number; from: string } | null>(null);
  // Price & PO (Draft or Pricing, nothing blocking): only the price breakdown — no order tabs, banners or exceptions.
  const pricingView = canEditCharges && blockingExceptions(db, o.id).length === 0;
  // One lifecycle for every role (see ORDER_TABS); the status shows under the tab.
  const tabs = ORDER_TABS;
  const curTab = currentTab(tabs, o);
  const selTab = pricingView ? Math.max(0, tabs.findIndex((t) => t.statuses.includes("pricing"))) : pick && pick.from === st.key ? pick.tab : riskWait ? 0 : curTab;
  // Which step's details to show (0 Order … 4 Release) for the selected tab.
  const sel = pricingView ? 1 : tabStep(tabs[selTab], o);
  const pickStep = (i: number) => setPick({ tab: i, from: st.key });
  const tabId = tabs[selTab].id;
  /** Payment tab for anyone but Finance: read-only, no footer actions. */
  const paymentWatchOnly = tabId === "payment" && user.role !== "finance";
  // Finance › Generate invoice runs right here as steps (Review invoice · Confirm & send · Sent).
  const invoiceFlow = work && user.role === "finance" && tabId === "payment" && (!!invoiceSent || (st.key === "invoice_pending" && !canRun(db, actor, "generate_invoice", o)));
  const releaseIdx = tabs.findIndex((t) => t.id === "release");
  // Release request is passed through automatically; Clearance only happens for highest-risk orders.
  const tabNotes: Partial<Record<number, string>> =
    curTab > tabs.findIndex((t) => t.id === "release_request")
      ? {
          [tabs.findIndex((t) => t.id === "release_request")]: "Automatic",
          ...(curTab >= releaseIdx && !db.approvals.some((a) => a.orderId === o.id && a.kind === "release") ? { [tabs.findIndex((t) => t.id === "clearance")]: "Not needed" } : {}),
        }
      : {};
  const isCurrent = pricingView || selTab === curTab || (riskWait && selTab === 0);
  // Waiting for the risk check: the order is with the Checker — never shown as "Done".
  const stepDone = !(riskWait && selTab === 0) && (selTab < curTab || o.stage === "released");
  // Whose turn it is on the current step: yours, or the team's that holds it.
  // Order changes and stock checks wait for the checker at any stage — while one is open it's
  // the checker's decision, even though the order itself is with another team.
  const sideRequests = user.role === "checker" ? db.approvals.filter((a) => a.orderId === o.id && a.status === "pending" && a.kind !== "release") : [];
  const sideTask = sideRequests.some((a) => a.kind === "order_change")
    ? "Approve or return the requested order change."
    : sideRequests.some((a) => a.kind === "inspection")
      ? "Risk check on a highest-risk vehicle — fill the inspection, then pass or fail it."
      : sideRequests.some((a) => a.kind === "stock_check")
        ? "Confirm the vehicle is in stock — or mark it not found with a note."
        : null;
  const turnChip = sideTask ? "Your decision" : riskWait ? `With ${ROLE_LABELS.checker}` : st.owner === user.role ? "Your step" : st.owner === "none" ? st.label : `With ${ROLE_LABELS[st.owner]}`;
  // Where this role works on the order, when it has something to do now.
  const workHref = actions.some((a) => !a.blocked) ? (user.role === "checker" ? `/approvals/${o.id}` : can(user.role, "queue.view") ? `/queue/${o.id}` : undefined) : undefined;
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
    // Generate invoice has its own page (too big for a modal). Record payment — which also
    // verifies the funds and clears the payment — opens in one extra-large window on this page.
    if (a.id === "record_payment") {
      setRecording(true);
      return;
    }
    const PAGE: Partial<Record<ActionId, string>> = { generate_invoice: "invoice" };
    if (PAGE[a.id]) {
      router.push(`/queue/${o.id}/${PAGE[a.id]}`);
      return;
    }
    // Generate PO: the breakdown is reviewed on the page — confirm, then "PO sent to Finance".
    if (a.id === "generate_po") {
      if (!priceOk()) return;
      setPoSent(flowCopy("generate_po"));
      return;
    }
    if (NEEDS_INPUT[a.id] || CONFIRM_ONLY.includes(a.id)) {
      setInput("");
      if (RECORD_STEPS.includes(a.id)) setRecordInput(laterValues(o, user.role, INSPECTION_STEPS.includes(a.id) ? INSPECTION_FIELDS : undefined));
      setPending(a);
      return;
    }
    if (run(a.id, o.id, undefined, SUCCESS[a.id])) backToQueue();
  }

  /** The price breakdown is ready to become a PO. */
  function priceOk() {
    if (priceDraft.some((c) => !c.label.trim())) {
      toast.error("Add a description", "Every added item needs a description.");
      return false;
    }
    if (draftBreakdown.total <= 0) {
      toast.error("Set the price breakdown", "The PO total must be more than zero.");
      return false;
    }
    return true;
  }

  /** Review screen check before the confirmation. */
  function reviewOk() {
    return pending?.id === "generate_po" ? priceOk() : true;
  }

  /** Final confirmation: perform the step. The success screen replaces the toast. */
  function confirm() {
    if (!pending) return false;
    if (pending.id === "generate_po" && !savePriceDraft(true)) return false;
    const payload =
      RECORD_STEPS.includes(pending.id)
            ? { reason: input.trim() || undefined, record: recordInput }
            : input.trim()
              ? { reason: input.trim() }
              : undefined;
    const ok = run(pending.id, o.id, payload);
    if (ok) finished.current = true;
    return ok;
  }

  /** Confirmation + success words for each step (shared with Invoices & payments and Approvals). */
  const flowCopy = (id: ActionId) =>
    stepCopy(id, o, { total: draftBreakdown.total, reason: input });

  const need = pending ? NEEDS_INPUT[pending.id] : undefined;
  // Opened from My work queue: the group the order sits in now (Price & PO, Awaiting payment…).
  // It follows the live status, so the card renames itself when the order moves on.
  // The checker's counterpart: the Approvals group the request sits in now (Pending → Approved…).
  const approvalGroup = work && user.role === "checker" ? approvalGroupOf(db, o.id) : undefined;
  const workGroup = work && can(user.role, "queue.view") ? queueFor(db, user.role).find((g) => g.orders.some((x) => x.id === o.id)) : undefined;
  // The Checker always works from the request page layout (even when the last request was returned / on hold).
  const queueGroup: Pick<QueueGroup, "label"> | undefined = workGroup ?? approvalGroup ?? (work && user.role === "checker" ? { label: "Approvals" } : undefined);
  const queueHref = approvalGroup ? `/approvals?group=${approvalGroup.id}` : workGroup ? `/queue?group=${workGroup.id}` : "/queue";
  // The queue list this job was opened from — kept when the order moves on, so finishing a step
  // goes back to that list (to take the next job) rather than following the order to its next queue.
  const [origin] = useState(() =>
    user.role === "checker"
      ? { href: approvalGroup ? queueHref : "/approvals", label: approvalGroup ? approvalGroup.title : "Approvals" }
      : { href: !work ? "/orders" : queueHref, label: !work ? "Orders" : (queueGroup?.label ?? "My work queue") },
  );
  /** A step finished in a confirm window: leave for the queue list when the window closes. */
  const finished = useRef(false);
  function backToQueue() {
    finished.current = false;
    if (work) router.push(origin.href);
  }
  // A request waiting on the checker is their turn, whatever stage the order is at (order changes, stock checks).
  const decisionMine = approvalGroup?.id === "pending";
  // Checker › Pending approvals and Approved: the cards take the full width, one under another.
  const fullView = user.role === "checker" && work;
  // Employee › Price & PO, Awaiting payment, Awaiting Checker: only the step's
  // own buttons — no ⋯ menu. Raise exception only on Ready for release.
  // Employee › Awaiting Checker: one dedicated panel — what the Checker has (risk check or release
  // clearance), its status, the hold reason and blockers — instead of the step tabs' details and banners.
  const checkerView = user.role === "employee" && workGroup?.id === "checker";
  const plainActions = user.role === "employee" && !!workGroup && ["po", "payment", "checker"].includes(workGroup.id);
  // Checker › Approved: nothing left to decide, so no Raise exception (and no ⋯ menu, below) either.
  // Finance › Awaiting payment: Raise exception instead of Put on hold, beside Record payment.
  const financeAwaiting = user.role === "finance" && workGroup?.id === "payment" && o.stage === "awaiting_payment";
  const employeeCanRaise = user.role === "employee" ? workGroup?.id === "ready" : user.role === "checker" ? approvalGroup?.id !== "approved" : true;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        {/* The checker has no Orders list: its way back is always Approvals. */}
        <BackLink href={origin.href} className="mb-0">
          {origin.label}
        </BackLink>
        {!queueGroup && (
          <div className="min-w-0">
            <p className="truncate text-[13px] text-ink-500">
              <span className="font-semibold text-ink-900">{o.id}</span> · {vehicleName(o)} · {o.customer.name}
            </p>
            <CreatedMeta db={db} order={o} className="mt-1" />
          </div>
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
      <div className={cn(queueGroup && (fullView ? "space-y-5" : "grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)] lg:items-start 2xl:grid-cols-[300px_minmax(0,1fr)]"))}>
      {queueGroup ? (
        <div className={cn("space-y-5", !fullView && "lg:sticky lg:top-24")}>
          <QueueOrderCard db={db} wide={fullView} group={queueGroup} order={o} mine={decisionMine || st.owner === user.role} blocked={blockers.length > 0 && !sideTask} />
          {user.role === "checker" && <RequestCard wide={fullView} db={db} order={o} />}
        </div>
      ) : (
        <section aria-label="Order progress" className={cn(cardSurface, "p-2 hover:translate-y-0")}>
          <OrderStepper order={o} blocked={o.stage === "clearance_hold" || st.key === "payment_hold"} tabs={tabs} current={curTab} selected={selTab} onSelect={pickStep} notes={tabNotes} />
        </section>
      )}

      <div className={cn(!queueGroup && "mt-5", "min-w-0")}>
        {/* The selected step: its details, and its action when it is the current step */}
        <div className="min-w-0">
          <motion.section
            key={selTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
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
                {checkerView ? <ShieldCheck /> : STEP_ICON[sel]}
              </span>
              <h3 className="text-[17px] font-semibold tracking-[-0.02em] text-ink-900">{checkerView ? "Awaiting Checker" : tabs[selTab].label}</h3>
              {stepDone ? (
                <Badge variant="success" icon={<CircleCheck />}>
                  Done
                </Badge>
              ) : (
                <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset">{turnChip}</span>
              )}
            </header>

            {/* Queue pages show the job only: exceptions, holds and check results (blocked, risk check passed…)
                live on the full order page (/orders/AH-…). The Checker's order-change decision stays — it's their job here. */}
            {isCurrent && user.role === "checker" && (
              <div className="space-y-3 px-5 pt-4 empty:hidden sm:px-7 [&>*]:mt-0">
                <PendingChangeBanner db={db} order={o} user={user} readOnly={!work} onDecide={(approve) => start({ id: approve ? "approve_change" : "reject_change", label: approve ? "Approve order change" : "Return order change", blocked: null })} />
              </div>
            )}

            {checkerView && <AwaitingCheckerPanel db={db} order={o} onEdit={canEditDetails ? () => router.push(`/orders/${o.id}/edit?back=queue`) : undefined} />}

            {!checkerView && sel === 0 && (
              <div className="grid grid-cols-1 gap-4 bg-slate-50/50 p-4 sm:p-6 lg:grid-cols-3">
                {user.role !== "finance" && <VehicleImagesGallery order={o} canUpload={can(user.role, "orders.import")} className="lg:col-span-3" />}

                {/* Buyer · Vehicle · Shipping: the Create order fields, in the same steps and groups. */}
                <OrderFieldsCards db={db} order={o} />

                {/* Everything filled in after creation (refs, logistics, inspection…). */}
                <RecordCard record={o.record} />

                {/* Activity */}
                <InfoCard className="lg:col-span-3" icon={<ScrollText />} title="Activity">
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

            {!checkerView && sel === 1 && canEditCharges && (
              <PriceBreakdownCard
                items={priceDraft}
                breakdown={draftBreakdown}
                threshold={threshold}
                fixedCodes={fixedCodes}
                onAmount={(i, amount) => setPriceDraft(priceDraft.map((x, j) => (j === i ? { ...x, amount } : x)))}
                onLabel={(i, label) => setPriceDraft(priceDraft.map((x, j) => (j === i ? { ...x, label } : x)))}
                onRemove={(i) => setPriceDraft(priceDraft.filter((_, j) => j !== i))}
                onAdd={() => setPriceDraft([...priceDraft, { code: `ITEM-${Date.now().toString(36).toUpperCase()}`, label: "", amount: "" }])}
              />
            )}

            {/* Read-only: the same card as Price & PO, showing what the PO was generated with. */}
            {!checkerView && sel === 1 && !canEditCharges &&
              (o.charges.length === 0 && !o.billing?.po ? (
                <Sub>
                  <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">The price breakdown is set in Pricing &amp; PO.</p>
                </Sub>
              ) : (
                (() => {
                  const b = o.billing?.po?.breakdown ?? chargesOnlyBreakdown(o);
                  return <PriceBreakdownCard items={b.lines.map((l) => ({ code: l.code, label: l.label, amount: String(l.amount) }))} breakdown={b} threshold={threshold} />;
                })()
              ))}

            {!checkerView && sel === 2 &&
              (invoiceFlow ? (
                <InvoiceSteps
                  order={o}
                  run={(a, id, payload) => run(a, id, payload)}
                  onSent={(sent) => {
                    // Sent: show the "Invoice sent" popup; closing it goes back to the list.
                    setInvoiceSent(sent);
                    setInvoiceDone(true);
                  }}
                />
              ) : (
                <Sub>
                  <PoPanel db={db} order={o} />
                  <PaymentsList db={db} order={o} />
                </Sub>
              ))}

            {!checkerView && tabId === "release_request" && <ShippingPanel db={db} order={o} user={user} work={work} run={run} />}

            {!checkerView && sel === 3 && tabId === "clearance" && (
              <Sub>
                <SpecGroup>
                  <Spec label="Payment" value={<PaymentBadge status={o.paymentStatus} />} />
                  {o.billing?.po && <Spec label="Purchase order" value={`${o.billing.po.number} · ${moneyExact(o.billing.po.amount)}`} mono />}
                  {o.invoice?.invoiceNo && <Spec label="Invoice" value={o.invoice.invoiceNo} mono />}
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

            {/* On hold: fix it right here — edit the details, then resubmit. */}
            {!checkerView && tabId === "clearance" && o.stage === "clearance_hold" && work && (
              <Sub
                title="Fix and resubmit"
                icon={<PencilLine />}
                action={
                  canEditDetails ? (
                    <Button size="sm" variant="secondary" leftIcon={<PencilLine />} onClick={() => router.push(`/orders/${o.id}/edit${work ? "?back=queue" : ""}`)}>
                      Edit order details
                    </Button>
                  ) : undefined
                }
              >
                {o.clearanceHold && (
                  <p className="mb-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-[13px] text-ink-800 ring-1 ring-slate-200 ring-inset">
                    <span className="font-semibold">Checker&apos;s note:</span> {o.clearanceHold.reason}
                  </p>
                )}
                <p className="text-[13px] text-ink-600">Fix what the Checker flagged — edit the order details if needed — then resubmit for clearance.</p>
              </Sub>
            )}

            {!checkerView && sel === 4 && (
              <Sub>
                <ReleasePanel db={db} order={o} />
              </Sub>
            )}
            {/* The invoice steps carry their own buttons. */}
            {/* Awaiting Checker: buttons only while it's back with you (clearance on hold → resubmit). */}
            {work && isCurrent && !invoiceFlow && (!checkerView || o.stage === "clearance_hold") && (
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
                {/* Payment is Finance's step: everyone else just sees who it's waiting for — no actions. */}
                {!paymentWatchOnly && (
                <div className="flex shrink-0 flex-col-reverse items-stretch gap-2 sm:flex-row sm:items-start">
                {/* Not on Price & PO (only the price breakdown and the PO) and not on Payment, for any role. */}
                {canRaise && employeeCanRaise && !(sel === 1 && canEditCharges) && (tabId !== "payment" || financeAwaiting) && (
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
                  hideMenu={plainActions || (user.role === "checker" && approvalGroup?.id === "approved")}
                  actions={financeAwaiting ? actions.filter((a) => a.id !== "hold_payment") : actions}
                  nextRole={next.role}
                  nextText={next.text}
                  role={user.role}
                  // No Edit details on Price & PO (only the price breakdown and the PO) or on Release.
                  canEditDetails={canEditDetails && !(sel === 1 && canEditCharges) && tabId !== "release" && tabs[curTab].id !== "release" && workGroup?.id !== "ready"}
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
                )}
                  </footer>
            )}
          </motion.section>

          {/* From the work queue: every finished step, in full, under the step to work on. */}
          {queueGroup && (user.role === "employee" || user.role === "finance") && <OrderStory db={db} order={o} />}
        </div>

      </div>
      </div>



      {user.role === "finance" && (
        <RecordPaymentModal
          db={db}
          order={o}
          open={recording}
          onClose={() => setRecording(false)}
          run={(a, id, payload) => run(a, id, payload)}
          onRecorded={() => {
            backToQueue();
          }}
        />
      )}

      {canRaise && <RaiseExceptionModal db={db} open={raising} onClose={() => setRaising(false)} onRaised={backToQueue} run={run} orderId={o.id} />}


      {/* Generate PO: confirm, then "PO sent to Finance". */}
      <ActionFlow
        open={!!poSent}
        onClose={() => {
          setPoSent(null);
          if (finished.current) backToQueue();
        }}
        startConfirm
        title="Generate PO"
        description={`${o.id} · ${vehicleName(o)}`}
        icon={<FilePlus2 />}
        reviewLabel=""
        copy={poSent}
        onConfirm={() => {
          const ok = savePriceDraft(true) && run("generate_po", o.id);
          if (ok) finished.current = true;
          return ok;
        }}
      >
        {null}
      </ActionFlow>

      {/* Finance › Generate invoice: confirmation once it's sent. */}
      <SuccessDialog
        open={invoiceDone && !!invoiceSent}
        onClose={() => {
          setInvoiceDone(false);
          backToQueue();
        }}
        title="Invoice sent"
        body={`Posted to the ledger and emailed to ${o.customer.name}. ${o.id} is now in Awaiting payment.`}
        chip={invoiceSent?.invoiceNo}
        facts={
          invoiceSent
            ? [
                { label: "Order", value: `${o.id} · ${vehicleName(o)}` },
                { label: "Emailed to", value: o.customer.email },
                { label: "Amount due", value: moneyExact(invoiceSent.total) },
                { label: "Payment due", value: date(invoiceSent.dueAt) },
              ]
            : undefined
        }
      />

      {/* Every other step: review → confirm → done (see ActionFlow). */}
      <ActionFlow
        open={!!pending}
        onClose={() => {
          setPending(null);
          if (finished.current) backToQueue();
        }}
        title={pending?.label ?? ""}
        description={`${o.id} · ${vehicleName(o)}`}
        icon={<Workflow />}
        size={pending?.id === "generate_po" || (pending && RECORD_STEPS.includes(pending.id)) ? "xl" : "md"}
        reviewLabel={pending?.label ?? "Continue"}
        reviewVariant={pending?.id.startsWith("reject") || pending?.id.startsWith("hold") || pending?.id === "confirm_stock_not_found" || pending?.id === "fail_inspection" ? "danger" : pending?.id.startsWith("approve") || pending?.id === "pass_inspection" ? "success" : "primary"}
        reviewDisabled={!!need?.required && !input.trim()}
        onReview={reviewOk}
        copy={pending ? flowCopy(pending.id) : null}
        onConfirm={confirm}
      >
        {/* The PO preview has its own "what happens next" panel. */}
        {pending && pending.id !== "generate_po" && CONFIRM_TEXT[pending.id] && (
          <p className="mb-4 flex items-start gap-2.5 rounded-xl border border-sky-100 bg-sky-50/60 px-3.5 py-3 text-[13px] leading-snug text-sky-900">
            <Info className="mt-px size-4 shrink-0 text-sky-600" />
            {CONFIRM_TEXT[pending.id]}
          </p>
        )}
        {need ? (
          <div className="space-y-4">
          {pending && RECORD_STEPS.includes(pending.id) && (
            <LaterFieldsForm role={INSPECTION_STEPS.includes(pending.id) ? "checker" : "employee"} only={INSPECTION_STEPS.includes(pending.id) ? INSPECTION_FIELDS : undefined} values={recordInput} onChange={setRecordInput} />
          )}
          <Field
            label={need.field}
            required={need.required}
            hint="Recorded in the audit trail with your name and the time."
          >
            <Textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder={need.placeholder} />
          </Field>
          </div>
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
              <LaterFieldsForm
                role={pending.id === "approve_release" || INSPECTION_STEPS.includes(pending.id) ? "checker" : "employee"}
                only={INSPECTION_STEPS.includes(pending.id) ? INSPECTION_FIELDS : undefined}
                values={recordInput}
                onChange={setRecordInput}
              />
            )}
            <Field label="Comment (optional)" hint="Recorded in the audit trail with your name and the time.">
              <Textarea value={input} onChange={(e) => setInput(e.target.value)} placeholder="Anything the team should know?" />
            </Field>
          </div>
        )}
      </ActionFlow>

    </div>
  );
}

/* ------------------------------------------------------------------
 * Order overview (/orders/AH-…, and Admin everywhere): read-only, for every role.
 *   Hero card — the order, its stage for this role, whose turn it is, the lifecycle and the people.
 *   Below, one row: Timeline / Logs on the left, the details by stage as an accordion on the right.
 * Stages follow ORDER_TABS: reached ones open, the current one (and this role's own) starts expanded,
 * later ones stay locked until the order gets there.
 * ------------------------------------------------------------------ */

type TabId = (typeof ORDER_TABS)[number]["id"];
type SectionState = "done" | "current" | "upcoming" | "skipped";

const STATE_CHIP: Record<SectionState, { label: string; cls: string }> = {
  done: { label: "Done", cls: "bg-sage-50 text-sage-700 ring-sage-200" },
  current: { label: "Current", cls: "bg-brand-50 text-brand-700 ring-brand-100" },
  upcoming: { label: "Upcoming", cls: "bg-slate-50 text-ink-400 ring-slate-200" },
  skipped: { label: "Not needed", cls: "bg-slate-50 text-ink-400 ring-slate-200" },
};

/** Who owns each lifecycle stage. */
const TAB_OWNER: Record<TabId, Role> = {
  order: "employee",
  pricing: "employee",
  payment: "finance",
  release_request: "employee",
  clearance: "checker",
  release: "employee",
};

function OrderOverview({ db, user, order: o }: { db: Database; user: SessionUser; order: Order }) {
  const router = usePortalRouter();
  const [deletingOrder, setDeletingOrder] = useState(false);
  const st = statusOf(o);
  const isAdmin = user.role === "admin";
  const canDeleteOrder = can(user.role, "orders.delete");
  const released = o.stage === "released";
  const blockers = blockingExceptions(db, o.id);
  const blocked = blockers.length > 0 && !released;
  const tabs = ORDER_TABS;
  const cur = released ? tabs.length - 1 : currentTab(tabs, o);
  const hadClearance = o.highRisk || db.approvals.some((a) => a.orderId === o.id && a.kind === "release");
  const stateOf = (id: TabId): SectionState => {
    const i = tabs.findIndex((t) => t.id === id);
    if (id === "order") return "done";
    if (id === "clearance" && !hadClearance && (cur > i || released)) return "skipped";
    if (released || i < cur) return "done";
    return i === cur ? "current" : "upcoming";
  };

  // The stage named the way this role's work queue names it; Admin sees the status.
  const stageLabel = isAdmin ? st.label : queueStageLabel(queueFor(db, user.role), o);
  const mine = st.owner === user.role;
  // No chip when it's this role's turn ("Your step" isn't shown on the overview).
  const turn = isAdmin ? (canDeleteOrder ? "Admin oversight" : "View only") : released ? "Completed" : mine ? null : st.owner === "none" ? st.label : `With ${ROLE_LABELS[st.owner]}`;
  const actor = { id: user.id, role: user.role };
  // What this role may do from the overview (domain/orderView): Admin oversees and acts on nothing.
  const policy = orderViewPolicy(user.role);
  const workHref =
    policy.controls.work && actionsFor(db, actor, o).some((a) => !a.blocked) ? (user.role === "checker" ? `/approvals/${o.id}` : can(user.role, "queue.view") ? `/queue/${o.id}` : undefined) : undefined;
  const editHref = policy.controls.edit && can(user.role, "orders.edit") && !released ? `/orders/${o.id}/edit` : undefined;
  const value = o.invoice?.invoiceNo ? o.invoice.total : o.billing?.po?.amount;
  const requested = requestedOf(db, o);
  const updated = updatedOf(db, o);

  const people: { label: string; id?: string; at: string; sub: string }[] = [
    { label: "Created by", id: o.ownerId, at: o.createdAt, sub: employeeIdOf(db, o.ownerId) || relative(o.createdAt) },
    { label: "Created at", at: o.createdAt, sub: relative(o.createdAt) },
    { label: "Requested by", id: requested.by, at: requested.at, sub: relative(requested.at) },
    { label: "Updated by", id: updated.by, at: updated.at, sub: relative(updated.at) },
  ];

  return (
    <div className="space-y-5">
      <BackLink href={user.role === "checker" ? "/approvals" : "/orders"}>
        {user.role === "checker" ? "Approvals" : "Orders"}
      </BackLink>

      {/* Hero */}
      <section className="relative overflow-hidden rounded-[22px] border border-slate-200/80 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_24px_48px_-32px_rgb(16_24_40/0.28)]">

        <div className="relative flex flex-col gap-5 px-5 pt-6 pb-5 sm:px-7 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-ink-900 text-white shadow-[0_10px_24px_-12px_rgb(17_19_24/0.6)] [&_svg]:size-6">
              <CarFront />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink-900">{o.id}</h1>
                <StatusBadge order={o} label={stageLabel} />
                {(blocked || turn) && (
                  <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ring-1 ring-inset", blocked ? "bg-red-50 text-red-700 ring-red-100" : "bg-white/80 text-ink-600 ring-slate-200")}>
                    {blocked ? "Blocked by an exception" : turn}
                  </span>
                )}
                {o.highRisk && (
                  <Badge variant="danger" icon={<ShieldAlert />}>
                    Highest risk
                  </Badge>
                )}
                {o.source === "import" && <Badge variant="neutral">Import</Badge>}
              </div>
              <p className="mt-2 truncate text-[15px] font-medium text-ink-800">{vehicleName(o)}</p>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-start gap-3 lg:items-end">
            <div className="lg:text-right">
              <p className="text-overline">{o.invoice?.invoiceNo ? "Invoice total" : value ? "PO total" : "Value"}</p>
              <p className="mt-1 text-[26px] leading-none font-semibold tracking-[-0.03em] text-ink-900 tabular-nums">{value ? moneyExact(value) : "—"}</p>
              <div className="mt-2 flex items-center gap-2 lg:justify-end">
                <PaymentBadge status={o.paymentStatus} />
                {o.invoice?.invoiceNo && o.invoice.balance > 0.005 && <span className="text-[12px] font-medium text-amber-700">{moneyExact(o.invoice.balance)} due</span>}
              </div>
            </div>
            {(workHref || editHref || canDeleteOrder) && (
              <div className="flex flex-wrap items-center gap-2">
                {editHref && (
                  <Link href={editHref} className={buttonClasses("secondary", "md")}>
                    <PencilLine className="size-4" />
                    Edit order
                  </Link>
                )}
                {workHref && (
                  <Link href={workHref} className={buttonClasses("primary", "md", "group")}>
                    Open in {user.role === "checker" ? "Approvals" : "my work queue"}
                    <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </Link>
                )}
                {canDeleteOrder && (
                  <Button
                    variant="secondary"
                    leftIcon={<Trash2 />}
                    onClick={() => setDeletingOrder(true)}
                    className="text-red-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                  >
                    Delete order
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Lifecycle: the five stages after the order is created */}
        <div className="relative px-5 pb-5 sm:px-7">
          <ol className="grid grid-cols-5 gap-2">
            {tabs.slice(1).map((t) => {
              const s = stateOf(t.id);
              const held = s === "current" && (blocked || st.key === "payment_hold" || st.key === "clearance_hold");
              return (
                <li key={t.id} className="min-w-0">
                  <span
                    className={cn(
                      "block h-1.5 rounded-full",
                      s === "done" ? (released ? "bg-sage-500" : "bg-brand-600") : s === "current" ? (held ? "bg-red-400" : "bg-brand-300") : "bg-slate-200",
                      s === "skipped" && "opacity-50",
                    )}
                  />
                  <p className={cn("mt-2 truncate text-[12px] font-semibold max-sm:hidden", s === "current" ? (held ? "text-red-700" : "text-brand-700") : s === "done" ? "text-ink-800" : "text-ink-400")}>{t.label}</p>
                  <p className="truncate text-[11px] text-ink-400 max-sm:hidden">{s === "current" ? st.label : s === "skipped" ? "Not needed" : s === "done" ? "Done" : ROLE_LABELS[TAB_OWNER[t.id]]}</p>
                </li>
              );
            })}
          </ol>
          {/* Phones: five captions don't fit — name the current stage once instead. */}
          {(() => {
            const cur = tabs.slice(1).find((t) => stateOf(t.id) === "current");
            return cur ? (
              <p className="mt-2.5 text-[12px] text-ink-500 sm:hidden">
                <span className="font-semibold text-ink-800">{cur.label}</span> · {st.label}
              </p>
            ) : null;
          })()}
        </div>

        {/* People & times */}
        <dl className="relative grid grid-cols-2 border-t border-slate-100 bg-slate-50/50 lg:grid-cols-4">
          {people.map((p) => (
            <div
              key={p.label}
              className="flex min-w-0 items-center gap-2 border-slate-100 px-3.5 py-3 odd:border-r max-lg:[&:nth-child(-n+2)]:border-b sm:gap-2.5 sm:px-6 sm:py-3.5 lg:border-r lg:last:border-r-0"
            >
              {p.id ? (
                <Avatar name={userName(db, p.id)} size="sm" />
              ) : (
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white text-ink-500 ring-1 ring-slate-200 ring-inset">
                  <CalendarDays className="size-4" />
                </span>
              )}
              <div className="min-w-0">
                <dt className="text-[10px] leading-4 font-medium tracking-[0.04em] text-ink-400 uppercase sm:text-[11px]">{p.label}</dt>
                <dd className="text-[12.5px] leading-snug font-semibold break-words text-ink-900 sm:truncate sm:text-[13px]">{p.id ? userName(db, p.id) : dateTime(p.at)}</dd>
                <dd className="truncate text-[11px] text-ink-400 sm:text-[11.5px]">{p.sub}</dd>
              </div>
            </div>
          ))}
        </dl>
      </section>

      {/* Holds, open requests and blockers — the same banners as the step page, read-only. */}
      <div className="space-y-3 empty:hidden">
        {blocked && showsBanner(user.role, "blockers") && (
          <div className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
              <ShieldAlert className="size-[18px]" />
            </span>
            <div>
              <p className="text-sm font-medium text-red-700">Progress blocked</p>
              <p className="mt-0.5 text-[13px] text-red-600/90">
                {blockers.length} blocking exception{blockers.length === 1 ? "" : "s"} · with {[...new Set(blockers.map((b) => ROLE_LABELS[b.ownerRole]))].join(", ")}
              </p>
            </div>
          </div>
        )}
        {showsBanner(user.role, "change") && <PendingChangeBanner db={db} order={o} user={user} readOnly onDecide={() => undefined} />}
        {showsBanner(user.role, "clearance_hold") && <ClearanceHoldBanner db={db} order={o} />}
        {showsBanner(user.role, "payment_hold") && <PaymentHoldBanner db={db} order={o} />}
        {showsBanner(user.role, "risk") && <RiskInspectionBanner db={db} order={o} />}
        {showsBanner(user.role, "stock") && <StockCheckBanner db={db} order={o} />}
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)] lg:items-start">
        <div className="lg:sticky lg:top-24">
          <TimelineCard db={db} order={o} stateOf={stateOf} />
        </div>
        <DetailsAccordion db={db} user={user} order={o} stateOf={stateOf} cur={tabs[cur].id} />
      </div>

      <ConfirmDialog
        open={deletingOrder}
        onClose={() => setDeletingOrder(false)}
        onYes={() => {
          try {
            removeOrder(actor, o.id);
            toast.success("Order deleted", `${o.id} · ${vehicleName(o)}`);
            setDeletingOrder(false);
            router.push("/orders");
          } catch (e) {
            toast.error("Couldn't delete order", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
          }
        }}
        icon={<Trash2 />}
        tone="danger"
        title={`Delete order ${o.id}?`}
        body="This permanently removes the order and its linked exceptions, approvals, billing records and notifications."
        facts={[
          { label: "Order", value: o.id, mono: true },
          { label: "Customer", value: o.customer.name },
          { label: "Vehicle", value: `${vehicleName(o)} · ${o.vehicle.vin}` },
          { label: "Stage", value: st.label },
        ]}
        yesLabel="Delete order"
      />
    </div>
  );
}

/** Left column: Timeline (milestones, the current step and what's next) and Logs (every audit event). */
function TimelineCard({ db, order: o, stateOf }: { db: Database; order: Order; stateOf: (id: TabId) => SectionState }) {
  const [tab, setTab] = useState<"timeline" | "logs">("timeline");
  const st = statusOf(o);
  const story = storyOf(db, o);
  const logs = db.audit.filter((e) => e.orderId === o.id);
  const upcoming = ORDER_TABS.slice(1).filter((t) => stateOf(t.id) === "upcoming");
  return (
    <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-ink-900">
          <span className="flex size-7 items-center justify-center rounded-lg bg-slate-50 text-ink-600 ring-1 ring-slate-200/80 ring-inset">
            <History className="size-[15px]" />
          </span>
          Activity
        </h3>
        <div role="tablist" className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[12px] font-semibold">
          {(["timeline", "logs"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              type="button"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cn("rounded-md px-2.5 py-1 transition-colors", tab === t ? "bg-white text-ink-900 shadow-[0_1px_2px_rgb(16_24_40/0.08)]" : "text-ink-500 hover:text-ink-800")}
            >
              {t === "timeline" ? "Timeline" : `Logs · ${logs.length}`}
            </button>
          ))}
        </div>
      </header>

      <div className="scrollbar-thin max-h-[560px] overflow-y-auto px-4 py-4">
        {tab === "timeline" ? (
          <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-[13px] before:w-px before:bg-slate-200">
            {story.map((e) => (
              <li key={e.key} className="relative flex gap-3">
                <span className="relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full bg-sage-50 text-sage-700 ring-4 ring-white [&_svg]:size-3.5">{e.icon}</span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-[13px] font-semibold text-ink-900">{e.title}</p>
                    {e.value && <span className="shrink-0 text-[12.5px] font-semibold text-ink-900 tabular-nums">{e.value}</span>}
                  </div>
                  <p className="truncate text-[12px] text-ink-500">{e.text}</p>
                  <p className="text-[11.5px] text-ink-400" title={dateTime(e.at)}>
                    {e.by ? `${e.by} · ` : ""}
                    {relative(e.at)}
                  </p>
                </div>
              </li>
            ))}
            {o.stage !== "released" && (
              <li className="relative flex gap-3">
                <span className="relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-white shadow-brand ring-4 ring-white">
                  <span className="size-2 animate-pulse rounded-full bg-white" />
                </span>
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="text-[13px] font-semibold text-brand-700">{st.label}</p>
                  <p className="text-[12px] leading-snug text-ink-500">{st.todo}</p>
                  {st.owner !== "none" && <p className="text-[11.5px] text-ink-400">With {ROLE_LABELS[st.owner]}</p>}
                </div>
              </li>
            )}
            {upcoming.map((t) => (
              <li key={t.id} className="relative flex gap-3 opacity-70">
                <span className="relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border border-dashed border-slate-300 bg-white text-ink-300 ring-4 ring-white">
                  <Lock className="size-3" />
                </span>
                <div className="min-w-0 flex-1 pt-1">
                  <p className="text-[13px] font-medium text-ink-500">{t.label}</p>
                  <p className="text-[11.5px] text-ink-400">{ROLE_LABELS[TAB_OWNER[t.id]]}</p>
                </div>
              </li>
            ))}
          </ol>
        ) : logs.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-ink-400">No activity logged yet.</p>
        ) : (
          <ol className="space-y-1">
            {logs.map((ev) => (
              <li key={ev.id} className="flex gap-3 rounded-xl px-2 py-2 hover:bg-slate-50/80">
                <Avatar name={userName(db, ev.actorId)} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="truncate text-[13px] font-semibold text-ink-900">{actionLabel(ev.action)}</p>
                    <span className="shrink-0 text-[11px] text-ink-400 tabular-nums" title={dateTime(ev.at)}>
                      {relative(ev.at)}
                    </span>
                  </div>
                  <p className="truncate text-[12px] text-ink-500">
                    {userName(db, ev.actorId)}
                    {ev.actorRole !== "system" && <span className="text-ink-400"> · {ROLE_LABELS[ev.actorRole]}</span>}
                  </p>
                  {ev.detail && <p className="mt-0.5 line-clamp-2 text-[12px] text-ink-400">{ev.detail}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

/** One card of the details accordion. `state` overrides the stage's own state (Requests, Order file). */
type AccSection = { id: OrderSectionId | "images"; tab: TabId; state?: SectionState; stateLabel?: string; icon: ReactNode; title: string; meta?: ReactNode; tag?: ReactNode; body: ReactNode };

const emptyNote = (text: string) => <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-400 ring-1 ring-slate-100 ring-inset">{text}</p>;

/**
 * Right column: the order's details, one card per lifecycle stage, as an accordion.
 *
 * Which stages a reader gets, and how deep each one goes, is that role's brief
 * (`orderViewPolicy` in domain/orderView): the Order stage carries only the groups
 * the role needs, Finance's payment records stay with Finance, and Admin gets the
 * complete file as a single section. Everything is read off `db` as it renders, so a
 * change made in another portal shows here as soon as it lands.
 */
function DetailsAccordion({ db, user, order: o, stateOf, cur }: { db: Database; user: SessionUser; order: Order; stateOf: (id: TabId) => SectionState; cur: TabId }) {
  const actor = { id: user.id, role: user.role };
  const canDeleteOrder = can(user.role, "orders.delete");
  const canDeleteFinance = can(user.role, "finance.delete");
  const policy = orderViewPolicy(user.role);
  const po = o.billing?.po;
  const record = recordGroups(o.record);
  const ship = laterFieldsFor("employee").filter((f) => o.record?.[columnOf(f)]);
  const release = db.approvals.filter((a) => a.orderId === o.id && a.kind === "release").sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0];
  const requests = db.approvals.filter((a) => a.orderId === o.id).sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  const exceptions = db.exceptions.filter((e) => e.orderId === o.id);
  const openEx = exceptions.filter((e) => e.status === "open");
  const pendingReq = requests.filter((a) => a.status === "pending");
  const shipLabel = (f: (typeof ship)[number]) => f.options?.find((x) => x.value === o.record?.[columnOf(f)])?.label ?? o.record?.[columnOf(f)];
  const breakdown = po?.breakdown ?? chargesOnlyBreakdown(o);
  // The Create order groups this role is shown, narrowed to the ones in its brief and kept
  // in Create order's own order. A step with nothing left in it drops out.
  const steps = EDIT_STEPS.flatMap((s) => {
    const keys = orderGroupKeys(user.role, s.section);
    if (!keys) return [s];
    const fields = s.fields.filter((f) => keys.has(f.column.key));
    return fields.length ? [{ ...s, fields }] : [];
  });
  const hasStep = (sec: OrderFieldSection) => steps.some((s) => s.section === sec);
  const recordShown = policy.record ? record : [];
  // One group and nothing after it needs no heading — the section header already names it.
  const headGroups = steps.length > 1 || recordShown.length > 0;

  /** Every section the overview can show. The role's brief picks from these, in its own order. */
  const available: Partial<Record<OrderSectionId, AccSection>> = {
    ...(requests.length || exceptions.length
      ? {
          requests: {
            id: "requests",
            tab: cur,
            state: pendingReq.length || openEx.length ? ("current" as const) : ("done" as const),
            icon: <TriangleAlert />,
            title: "Requests & exceptions",
            meta: [pendingReq.length && `${pendingReq.length} pending`, openEx.length && `${openEx.length} open exception${openEx.length === 1 ? "" : "s"}`].filter(Boolean).join(" · ") || "All settled",
            body: (
              <div className="space-y-2">
                {requests.map((a) => (
                  <div key={a.id} className="rounded-xl border border-slate-200 bg-white px-3.5 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <ApprovalKindBadge kind={a.kind} />
                      {a.status === "pending" ? (
                        <Badge variant="warning" dot pulse>
                          Pending
                        </Badge>
                      ) : (
                        <Badge variant={a.status === "approved" ? "success" : "danger"} dot>
                          {a.status === "approved" ? "Approved" : "Not approved"}
                        </Badge>
                      )}
                      <span className="ml-auto text-[11.5px] text-ink-400">{relative(a.requestedAt)}</span>
                    </div>
                    <p className="mt-1.5 text-[13px] font-medium text-ink-900">{requestReason(a, o)}</p>
                    <p className="mt-0.5 text-[12px] text-ink-500">
                      Requested by {userName(db, a.requestedBy)}
                      {a.decidedBy && ` · decided by ${userName(db, a.decidedBy)}`}
                      {a.reason && ` · ${a.reason}`}
                    </p>
                  </div>
                ))}
                {exceptions.map((e) => (
                  <div key={e.id} className={cn("rounded-xl border px-3.5 py-3", e.status === "open" ? (e.blocking ? "border-red-200 bg-red-50/50" : "border-amber-200 bg-amber-50/40") : "border-slate-200 bg-slate-50/60")}>
                    <p className={cn("text-[13px] font-medium", e.status === "resolved" ? "text-ink-400 line-through" : "text-ink-800")}>{e.reason}</p>
                    <ExceptionMeta db={db} exception={e} className="mt-1.5" />
                    {e.resolution && <p className="text-caption mt-1">Resolved: {e.resolution}</p>}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge variant="neutral">Owner · {ROLE_LABELS[e.ownerRole]}</Badge>
                      {e.status === "resolved" ? <Badge variant="success">Resolved</Badge> : e.blocking && <Badge variant="danger">Blocking</Badge>}
                    </div>
                  </div>
                ))}
              </div>
            ),
          },
        }
      : {}),
    ...(steps.length || recordShown.length
      ? {
          order: {
            id: "order",
            tab: "order" as const,
            icon: <ClipboardList />,
            title: ORDER_TABS[0].label,
            tag: steps.length === 1 ? stepTag(o, steps[0].section) : undefined,
            // The facts this role came for: who the buyer is and what the vehicle is.
            meta:
              [hasStep("customer") && o.customer.name, hasStep("vehicle") && `${vehicleName(o)} · ${o.vehicle.vin}`].filter(Boolean).join(" · ") ||
              (hasStep("freight") ? o.voyage.vessel : undefined),
            body: (
              <div className="space-y-5">
                {steps.map((step) => {
                  // One group already titled like its step (Buyer) needs no heading above it;
                  // "Shipping › Documents" does, so the narrowed group says where it comes from.
                  const groups = groupFields(step.section, step.fields, (f) => f.column.key);
                  const head = headGroups && !(groups.length === 1 && groups[0].title === SECTION_LABEL[step.section]);
                  return (
                    <div key={step.section}>
                      {head && (
                        <p className="mb-2 flex items-center gap-2 px-0.5 text-[12.5px] font-semibold text-ink-700 [&_svg]:size-3.5 [&_svg]:text-ink-400">
                          {STEP_CARD_ICON[step.section]}
                          {SECTION_LABEL[step.section]}
                          {stepTag(o, step.section)}
                        </p>
                      )}
                      <StepFieldsBody db={db} order={o} step={step} columns uniform />
                    </div>
                  );
                })}
                {recordShown.length > 0 && (
                  <div>
                    <p className="mb-2 flex items-center gap-2 px-0.5 text-[12.5px] font-semibold text-ink-700 [&_svg]:size-3.5 [&_svg]:text-ink-400">
                      <ScrollText />
                      Added after creation
                    </p>
                    <RecordBody groups={recordShown} cards />
                  </div>
                )}
              </div>
            ),
          },
        }
      : {}),
    documents: {
      id: "documents",
      tab: "order" as const,
      state: "done" as const,
      icon: <FileText />,
      title: "Documents",
      meta: documentsSummaryMeta(o),
      body: (
        <OrderDocumentsPanel
          db={db}
          order={o}
          canDelete={canDeleteOrder}
          onDeleteDoc={(docId) => {
            try {
              removeOrderEvidence(actor, o.id, docId);
              toast.success("Document deleted", o.id);
            } catch (e) {
              toast.error("Couldn't delete document", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
            }
          }}
        />
      ),
    },
    pricing: {
      id: "pricing",
      tab: "pricing" as const,
      icon: <ReceiptText />,
      title: "Pricing & PO",
      meta: po ? `${po.number} · ${moneyExact(po.amount)}` : o.charges.length ? "Draft breakdown" : undefined,
      body:
        o.charges.length === 0 && !po ? (
          emptyNote("The price breakdown is set in Pricing & PO.")
        ) : (
          <PriceBreakdownCard compact items={breakdown.lines.map((l) => ({ code: l.code, label: l.label, amount: String(l.amount) }))} breakdown={breakdown} threshold={db.settings.overrideThresholdPct} />
        ),
    },
    payment: {
      id: "payment",
      tab: "payment" as const,
      icon: <CircleDollarSign />,
      title: "Payment",
      meta: o.invoice?.invoiceNo ? `${o.invoice.invoiceNo} · ${moneyExact(o.invoice.total)}` : po ? "Invoice not generated yet" : undefined,
      tag: po || o.invoice ? <PaymentBadge status={o.paymentStatus} /> : undefined,
      body: (
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-[0_1px_2px_rgb(16_24_40/0.04)] sm:p-5">
          <PoPanel db={db} order={o} />
          {/* Every payment taken, with its reference and proof — Finance's own record. */}
          {policy.ledger && (
            <PaymentsList
              db={db}
              order={o}
              canDelete={canDeleteFinance}
              onDeletePayment={(idx) => {
                try {
                  removePayment(actor, o.id, idx);
                  toast.success("Payment deleted", o.invoice?.invoiceNo ?? o.id);
                } catch (e) {
                  toast.error("Couldn't delete payment", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
                }
              }}
            />
          )}
        </div>
      ),
    },
    release_request: {
      id: "release_request",
      tab: "release_request" as const,
      icon: <Ship />,
      title: "Release request",
      meta: ship.length ? `${ship.length} shipping details` : undefined,
      body: ship.length ? (
        <SpecGroup card title="Shipping details">
          {ship.map((f) => (
            <Spec dense key={f.key} label={f.label} value={shipLabel(f)} />
          ))}
        </SpecGroup>
      ) : (
        emptyNote("No shipping details yet — the employee adds them on the release request.")
      ),
    },
    clearance: {
      id: "clearance",
      tab: "clearance" as const,
      icon: <ShieldCheck />,
      title: "Clearance",
      meta: release ? (release.status === "approved" ? "Approved" : release.status === "pending" ? "With the Checker" : "On hold") : undefined,
      body: (
        <SpecGroup card>
          <Spec dense label="Highest risk" value={o.highRisk ? "Yes" : "No"} />
          {o.riskInspection && <Spec dense label="Risk check" value={o.riskInspection.status === "passed" ? "Passed" : o.riskInspection.status === "failed" ? "Failed" : "With the Checker"} />}
          {o.highRiskNote && <Spec dense label="Highest-risk note" value={o.highRiskNote} />}
          <Spec
            dense
            label="Release clearance"
            value={
              !release ? (
                <span className="text-ink-400">Not requested</span>
              ) : release.status === "approved" ? (
                `Approved · ${userName(db, release.decidedBy!)} · ${dateTime(release.decidedAt!)}`
              ) : release.status === "pending" ? (
                <Badge variant="violet">With the {ROLE_LABELS.checker}</Badge>
              ) : (
                <Badge variant="danger">On hold</Badge>
              )
            }
          />
          {o.clearanceHold && <Spec dense label="Hold reason" value={o.clearanceHold.reason} />}
        </SpecGroup>
      ),
    },
    release: { id: "release", tab: "release" as const, icon: <Truck />, title: "Release", meta: o.releasedAt ? `Released ${date(o.releasedAt)}` : undefined, body: <ReleasePanel db={db} order={o} /> },
    // Admin only: the whole record in one place, so oversight never has to go looking.
    file: {
      id: "file",
      tab: "order" as const,
      state: "done" as const,
      icon: <ScrollText />,
      title: "Order file",
      meta: "Every field, the PO, payments and the release",
      body: (
        <OrderFile
          db={db}
          order={o}
          canDeleteFinance={canDeleteFinance}
          onDeletePayment={(idx) => {
            try {
              removePayment(actor, o.id, idx);
              toast.success("Payment deleted", o.invoice?.invoiceNo ?? o.id);
            } catch (e) {
              toast.error("Couldn't delete payment", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
            }
          }}
        />
      ),
    },
  };

  const baseSections = policy.sections.flatMap((id) => available[id] ?? []);
  const imageCount = o.vehicle.images?.length ?? 0;
  const imagesSection: AccSection = {
    id: "images",
    tab: "order",
    state: "done",
    stateLabel: imageCount > 0 ? undefined : "Missing",
    icon: <Images />,
    title: "Vehicle images",
    tag: (
      <Badge variant={imageCount > 0 ? "success" : "warning"}>
        {imageCount > 0 ? plural(imageCount, "photo") : "No photos"}
      </Badge>
    ),
    meta: o.vehicle.vin,
    body: (
      <VehicleImagesGallery
        order={o}
        embedded
        canUpload={can(user.role, "orders.import")}
        canDelete={canDeleteOrder}
        onDeleteImage={(imgId) => {
          try {
            removeOrderImages(actor, o.id, imgId);
            toast.success("Vehicle photo deleted", o.id);
          } catch (e) {
            toast.error("Couldn't delete photo", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
          }
        }}
        onClearAll={() => {
          try {
            removeOrderImages(actor, o.id);
            toast.success("Vehicle images cleared", o.id);
          } catch (e) {
            toast.error("Couldn't clear images", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
          }
        }}
        className="py-0"
      />
    ),
  };

  const anchorIdx =
    user.role === "finance"
      ? -1
      : baseSections.findIndex((x) => x.id === "pricing") >= 0
        ? baseSections.findIndex((x) => x.id === "pricing")
        : baseSections.findIndex((x) => x.id === "order") >= 0
          ? baseSections.findIndex((x) => x.id === "order")
          : baseSections.length - 1;

  const sections: AccSection[] =
    anchorIdx >= 0
      ? [...baseSections.slice(0, anchorIdx + 1), imagesSection, ...baseSections.slice(anchorIdx + 1)]
      : baseSections;

  const stateFor = (s: AccSection): SectionState => s.state ?? stateOf(s.tab);
  const openable = sections.filter((s) => stateFor(s) !== "upcoming");
  /**
   * Open only the current stage queue by default; keep past, auxiliary (Vehicle images, Order)
   * and locked upcoming accordions closed until expanded.
   */
  const defaultOpen = (s: AccSection) => s.tab !== "order" && s.id !== "requests" && s.tab === cur;
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const isOpen = (s: AccSection) => toggled[s.id] ?? defaultOpen(s);
  const toggle = (s: AccSection) => setToggled((prev) => ({ ...prev, [s.id]: !isOpen(s) }));
  const allOpen = openable.length > 0 && openable.every(isOpen);

  return (
    <section aria-label="Order details" className="min-w-0">
      <header className="mb-3 flex items-center justify-between gap-3 px-1">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-ink-900">
          <span className="flex size-7 items-center justify-center rounded-lg bg-white text-ink-600 ring-1 ring-slate-200/80 ring-inset">
            <Layers className="size-[15px]" />
          </span>
          Order details
          <span className="text-[12px] font-medium text-ink-400">· by stage</span>
        </h3>
        <button type="button" onClick={() => setToggled(Object.fromEntries(openable.map((s) => [s.id, !allOpen])))} className="text-[12.5px] font-semibold text-brand-600 hover:text-brand-700">
          {allOpen ? "Collapse all" : "Expand all"}
        </button>
      </header>
      {/* One card per section, collapsible; the current stage is the outlined one. */}
      <ul className="space-y-3">
        {sections.map((s) => {
          const state = stateFor(s);
          const locked = state === "upcoming";
          const open = !locked && isOpen(s);
          const chip = s.stateLabel
            ? { label: s.stateLabel, cls: "bg-amber-50 text-amber-800 ring-amber-200" }
            : STATE_CHIP[state];
          const owner = s.id === "requests" || s.id === "file" || s.id === "images" ? undefined : TAB_OWNER[s.tab];
          const highlightActive = state === "current";
          return (
            <li
              key={s.id}
              className={cn(
                cardSurface,
                "overflow-hidden transition-[border-color,box-shadow] hover:translate-y-0",
                highlightActive && "border-brand-200 shadow-[0_0_0_3px_rgb(229_39_26/0.05)]",
                locked && "bg-slate-50/60 shadow-none",
              )}
            >
              <button
                type="button"
                disabled={locked}
                aria-expanded={open}
                onClick={() => toggle(s)}
                className={cn("group flex w-full items-center gap-3 px-5 py-3 text-left transition-colors", locked ? "cursor-not-allowed opacity-60" : "hover:bg-slate-50/80")}
              >
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset [&_svg]:size-4",
                    highlightActive ? "bg-brand-600 text-white shadow-brand ring-brand-600" : state === "done" ? "bg-white text-ink-700 ring-slate-200" : "bg-slate-50 text-ink-300 ring-slate-200",
                  )}
                >
                  {locked ? <Lock /> : s.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-[13.5px] font-semibold text-ink-900">{s.title}</span>
                    {s.tag}
                  </span>
                  {locked && owner ? (
                    <span className="block truncate text-[12px] text-ink-400">Opens when the order gets here · {ROLE_LABELS[owner]}</span>
                  ) : (
                    s.meta && <span className="block truncate text-[12px] text-ink-500">{s.meta}</span>
                  )}
                </span>
                {/* Another role's stage: who owns it. Your own stages carry no label. */}
                {owner && !locked && owner !== user.role && <span className="hidden shrink-0 text-[11.5px] font-medium text-ink-400 sm:inline">{ROLE_LABELS[owner]}</span>}
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset", chip.cls)}>{chip.label}</span>
                <ChevronDown className={cn("size-4 shrink-0 text-ink-300 transition-transform duration-200", open && "rotate-180 text-ink-600", locked && "invisible")} />
              </button>
              <AnimatePresence initial={false}>
                {open && (
                  <motion.div key="body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
                    <div className="border-t border-slate-100 bg-slate-50/50 p-4 sm:p-5">{s.body}</div>
                  </motion.div>
                )}
              </AnimatePresence>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * Employee › Awaiting Checker: what the Checker has on this order, and nothing else.
 *   - Risk check (highest risk, before the PO): Pricing & PO opens once it passes.
 *   - Release clearance (after the payment cleared): the Checker verifies the vehicle.
 *   - Clearance on hold: back with you — the reason, then fix and resubmit.
 */
function AwaitingCheckerPanel({ db, order: o, onEdit }: { db: Database; order: Order; onEdit?: () => void }) {
  const risk = pendingApproval(db, o.id, "inspection");
  const release = db.approvals.filter((a) => a.orderId === o.id && a.kind === "release").sort((a, b) => b.requestedAt.localeCompare(a.requestedAt))[0];
  const hold = o.stage === "clearance_hold" ? o.clearanceHold : undefined;
  const request = risk ?? release;
  const kind = risk ? "risk" : hold ? "hold" : "clearance";
  const head = {
    risk: { title: "Risk check · highest risk", text: "The Checker inspects the vehicle before the PO. Pricing & PO opens once it passes.", badge: <Badge variant="violet" dot pulse>With the Checker</Badge> },
    clearance: { title: "Release clearance", text: "Payment is cleared. The Checker verifies the vehicle details before it can be released.", badge: <Badge variant="violet" dot pulse>With the Checker</Badge> },
    hold: { title: "Clearance on hold", text: "The Checker sent it back to you. Fix what was flagged, then resubmit.", badge: <Badge variant="danger" dot>Back with you</Badge> },
  }[kind];
  const next =
    kind === "risk"
      ? ["Checker passes it → back to Price & PO to generate the PO", "Checker fails it → a blocking exception comes to you"]
      : kind === "clearance"
        ? ["Checker approves → Ready for release", "Checker puts it on hold → back to you with the reason"]
        : ["Edit the order if needed", "Resubmit → back to the Checker for clearance"];
  const cell = (label: string, value: ReactNode, sub?: ReactNode) => (
    <div className="min-w-0 px-5 py-3.5 sm:px-6">
      <dt className="text-[11px] font-medium tracking-[0.04em] text-ink-400 uppercase">{label}</dt>
      <dd className="mt-1 truncate text-[13px] font-semibold text-ink-900">{value}</dd>
      {sub && <dd className="truncate text-[11.5px] text-ink-400">{sub}</dd>}
    </div>
  );

  return (
    <div className="divide-y divide-slate-100">
      {/* What the Checker has */}
      <div className="px-5 py-5 sm:px-7">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[15px] font-semibold text-ink-900">{head.title}</p>
          {head.badge}
        </div>
        <p className="mt-1 text-[13px] text-ink-600">{head.text}</p>
        {/* Your note to the Checker (from Mark highest risk) — with the risk check, and with the release clearance it led to. */}
        {(() => {
          const note = kind === "risk" ? risk?.requestNote : kind === "clearance" ? o.highRiskNote : undefined;
          if (!note) return null;
          const by = risk?.requestedBy ?? o.riskInspection?.requestedBy;
          const at = risk?.requestedAt ?? o.riskInspection?.requestedAt;
          return (
            <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
              <p className="text-overline text-ink-500">Note to the Checker</p>
              <p className="mt-1 text-[13.5px] font-medium whitespace-pre-line text-ink-900">{note}</p>
              {by && at && (
                <p className="text-caption mt-0.5">
                  {userName(db, by)} · {dateTime(at)} · {relative(at)}
                </p>
              )}
            </div>
          );
        })()}
        {hold && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50/60 px-4 py-3">
            <p className="text-overline text-red-700">Hold reason</p>
            <p className="mt-1 text-[13.5px] font-medium text-ink-900">{hold.reason}</p>
            <p className="text-caption mt-0.5">
              {userName(db, hold.by)} · {dateTime(hold.at)} · {relative(hold.at)}
            </p>
          </div>
        )}
      </div>

      {/* The request */}
      <dl className="grid grid-cols-2 sm:grid-cols-3 sm:divide-x sm:divide-slate-100">
        {cell("Requested by", request ? userName(db, request.requestedBy) : "—", request ? employeeIdOf(db, request.requestedBy) || undefined : undefined)}
        {cell("Requested at", request ? dateTime(request.requestedAt) : "—", request ? relative(request.requestedAt) : undefined)}
        {/* Where the order is now — the Checker's step. Payment was an earlier step, so it's only a note here. */}
        {cell(
          "Status",
          hold ? (
            <Badge variant="danger" dot>
              Back with you
            </Badge>
          ) : (
            <Badge variant="violet" dot>
              Awaiting Checker
            </Badge>
          ),
          kind === "risk" ? "Before the PO · no invoice yet" : o.paymentStatus === "cleared" ? `Earlier step: payment cleared${o.invoice?.invoiceNo ? ` · ${o.invoice.invoiceNo}` : ""}` : undefined,
        )}
      </dl>


      {/* What happens next */}
      <div className="flex flex-col gap-4 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
        <ol className="space-y-1.5">
          {next.map((t, i) => (
            <li key={t} className="flex items-center gap-2.5 text-[13px] text-ink-700">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-semibold text-ink-600">{i + 1}</span>
              {t}
            </li>
          ))}
        </ol>
        {hold && onEdit && (
          <Button variant="secondary" leftIcon={<PencilLine />} onClick={onEdit} className="shrink-0">
            Edit order details
          </Button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Checker › request page (High Risk · Release approval)               */

/**
 * The High Risk or Release approval request on this order the Checker works on: the oldest open one,
 * else the latest decided one. While another request (order change, stock check) is open, the step page stays.
 */
function checkerRequestOf(db: Database, orderId: string): Approval | undefined {
  const mine = db.approvals.filter((a) => a.orderId === orderId && (a.kind === "inspection" || a.kind === "release"));
  const open = mine.filter((a) => a.status === "pending").sort((a, b) => a.requestedAt.localeCompare(b.requestedAt));
  if (open.length) return open[0];
  if (db.approvals.some((a) => a.orderId === orderId && a.status === "pending")) return undefined;
  return [...mine].sort((a, b) => (b.decidedAt ?? b.requestedAt).localeCompare(a.decidedAt ?? a.requestedAt))[0];
}

/** The stage each request is raised from — the page shows the order up to (and including) that stage. */
const REQUEST_ORIGIN: Record<"inspection" | "release", string> = {
  inspection: "Price & PO",
  release: "Payment confirmed",
};

const EVIDENCE_NAME: Record<string, string> = { export_certificate: "Export certificate", biosecurity: "Biosecurity", remittance: "Remittance", other: "Document" };

/** A numbered section of the order, as it stood at that stage — brand number chip, icon tile, title and a short caption. */
function RequestSection({ n, title, sub, icon, aside, children }: { n: number; title: string; sub?: string; icon: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
      <header className="flex items-center gap-3.5 border-b border-slate-100 px-5 py-4 sm:px-6">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[12px] font-bold text-ink-700 ring-1 ring-slate-200 ring-inset tabular-nums">{n}</span>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-ink-600 ring-1 ring-slate-200 ring-inset [&_svg]:size-[18px]">{icon}</span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink-900">{title}</h3>
          {sub && <p className="text-caption">{sub}</p>}
        </div>
        {aside && <span className="shrink-0">{aside}</span>}
      </header>
      {children}
    </section>
  );
}

/** A fact tile in the request hero's band: icon chip + label, value, quiet sub-line. */
function HeroFact({ icon, label, value, sub }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 shadow-[0_1px_2px_rgb(16_24_40/0.04)] sm:px-4 sm:py-3 transition-[border-color,box-shadow] duration-200 hover:border-slate-300/80 hover:shadow-[0_6px_16px_-10px_rgb(16_24_40/0.18)]">
      <p className="flex items-center gap-2 text-[10.5px] font-semibold tracking-[0.08em] text-ink-400 uppercase">
        <span className="flex size-6 items-center justify-center rounded-md bg-slate-50 text-ink-500 ring-1 ring-slate-200 ring-inset [&_svg]:size-3.5">{icon}</span>
        {label}
      </p>
      <p className="mt-2 text-[13px] leading-snug font-semibold break-words text-ink-900 sm:truncate sm:text-[14px]">{value}</p>
      {sub && <p className="text-[11.5px] leading-snug text-ink-400 sm:truncate sm:text-[12px]">{sub}</p>}
    </div>
  );
}

/** A white card on the grey canvas with an icon header — no cards nested inside it. */
function DetailCard({ icon, title, tag, children }: { icon: ReactNode; title: string; tag?: ReactNode; children: ReactNode }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_12px_-8px_rgb(16_24_40/0.08)]">
      <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-ink-600 ring-1 ring-slate-200 ring-inset [&_svg]:size-4">{icon}</span>
        <p className="min-w-0 flex-1 text-[14px] font-semibold text-ink-900">{title}</p>
        {tag}
      </div>
      <div className="px-4 py-2 sm:px-5">{children}</div>
    </div>
  );
}

/** Groups side by side, divided by a hairline; a single group spreads its lines over two columns. */
function GroupColumns({ groups }: { groups: { title?: string; rows: { key: string; label: string; value: ReactNode; mono?: boolean }[] }[] }) {
  const single = groups.length === 1;
  return (
    <div className={cn("grid grid-cols-1 md:grid-cols-2", !single && "md:divide-x md:divide-slate-100")}>
      {single
        ? [groups[0].rows.slice(0, Math.ceil(groups[0].rows.length / 2)), groups[0].rows.slice(Math.ceil(groups[0].rows.length / 2))].map((rows, i) => (
            <dl key={i} className={cn("divide-y divide-slate-100", i === 1 && "md:pl-8", i === 0 && "md:pr-8")}>
              {rows.map((r) => (
                <Spec dense key={r.key} label={r.label} value={r.value} mono={r.mono} />
              ))}
            </dl>
          ))
        : groups.map((g, i) => (
            <div key={g.title ?? i} className={cn("min-w-0 py-1", i % 2 === 0 ? "md:pr-8" : "md:pl-8", i > 1 && "border-t border-slate-100 pt-3 md:mt-1")}>
              {g.title && <p className="pt-1 text-[10.5px] font-semibold tracking-[0.12em] text-ink-400 uppercase">{g.title}</p>}
              <dl className="divide-y divide-slate-100">
                {g.rows.map((r) => (
                  <Spec dense key={r.key} label={r.label} value={r.value} mono={r.mono} />
                ))}
              </dl>
            </div>
          ))}
    </div>
  );
}

/** Short summary of documents on the order for the overview accordion. */
function documentsSummaryMeta(o: Order): string {
  const parts: string[] = [];
  if (o.billing?.po) parts.push("PO");
  if (o.invoice?.invoiceNo) parts.push("Invoice");
  const ev = o.evidence?.length ?? 0;
  if (ev) parts.push(`${ev} vehicle ${ev === 1 ? "doc" : "docs"}`);
  return parts.length ? parts.join(" · ") : "No documents yet";
}

/** PO, Invoices, and vehicle-related export certificate / supporting documents. */
function OrderDocumentsPanel({
  db,
  order: o,
  canDelete = false,
  onDeleteDoc,
}: {
  db: Database;
  order: Order;
  canDelete?: boolean;
  onDeleteDoc?: (docId: string) => void;
}) {
  const [doc, setDoc] = useState<BillingDocKind | null>(null);
  const [confirmDoc, setConfirmDoc] = useState<{ id: string; fileName: string } | null>(null);
  const po = o.billing?.po;
  const inv = o.invoice;
  const docs = o.evidence ?? [];

  return (
    <div className="space-y-4">
      <DetailCard icon={<ReceiptText />} title="PO & Invoices">
        <div className="divide-y divide-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-ink-900">Purchase Order (PO)</p>
              <p className="text-[12px] text-ink-500">
                {po ? (
                  <>
                    <span className="font-mono font-medium text-ink-700">{po.number}</span> · Generated {date(po.generatedAt)} by {userName(db, po.generatedBy)}
                  </>
                ) : (
                  "Not generated yet"
                )}
              </p>
            </div>
            {po ? (
              <Button size="sm" variant="secondary" leftIcon={<FileText />} onClick={() => setDoc("po")}>
                View PO
              </Button>
            ) : (
              <Badge variant="neutral">Pending</Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="text-[13px] font-medium text-ink-900">Invoice</p>
              <p className="text-[12px] text-ink-500">
                {inv?.invoiceNo ? (
                  <>
                    <span className="font-mono font-medium text-ink-700">{inv.invoiceNo}</span>
                    {inv.postedAt ? ` · Issued ${date(inv.postedAt)}` : ""}
                    {inv.postedBy ? ` by ${userName(db, inv.postedBy)}` : ""}
                  </>
                ) : (
                  "Not issued yet"
                )}
              </p>
            </div>
            {inv?.invoiceNo ? (
              <Button size="sm" variant="secondary" leftIcon={<FileText />} onClick={() => setDoc("invoice")}>
                View Invoice
              </Button>
            ) : (
              <Badge variant="neutral">Pending</Badge>
            )}
          </div>
        </div>
      </DetailCard>

      <DetailCard icon={<FileText />} title="Export certificate & vehicle documents" tag={<Badge variant={docs.length ? "info" : "neutral"}>{docs.length}</Badge>}>
        {docs.length ? (
          <ul className="divide-y divide-slate-100">
            {docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-ink-500 ring-1 ring-slate-200/80 ring-inset">
                    <FileText className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-ink-900">{d.fileName}</p>
                    <p className="text-[11.5px] text-ink-400">
                      {EVIDENCE_NAME[d.kind] ?? "Document"} · {d.sizeKb} KB · {userName(db, d.by)} · {date(d.at)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={d.kind === "export_certificate" ? "info" : "neutral"}>{EVIDENCE_NAME[d.kind] ?? "Document"}</Badge>
                  {canDelete && onDeleteDoc && (
                    <button
                      type="button"
                      onClick={() => setConfirmDoc({ id: d.id, fileName: d.fileName })}
                      aria-label={`Delete ${d.fileName}`}
                      title="Delete document"
                      className="flex size-7 items-center justify-center rounded-lg text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="py-3 text-[13px] text-ink-400">No export certificate or vehicle documents uploaded yet.</p>
        )}
      </DetailCard>

      <BillingDocModal db={db} order={o} kind={doc} onClose={() => setDoc(null)} />

      {confirmDoc && (
        <ConfirmDialog
          open
          onClose={() => setConfirmDoc(null)}
          onYes={() => {
            onDeleteDoc?.(confirmDoc.id);
            setConfirmDoc(null);
          }}
          icon={<Trash2 />}
          tone="danger"
          title={`Delete ${confirmDoc.fileName}?`}
          body="This removes the attached document from the order record."
          facts={[
            { label: "Order", value: o.id, mono: true },
            { label: "File", value: confirmDoc.fileName },
          ]}
          yesLabel="Delete document"
        />
      )}
    </div>
  );
}

/**
 * Checker › High Risk (raised at Price & PO, before the PO) or Release approval (raised at Payment confirmed):
 * the order (accordion) and documents (PO, invoices, export certificate / vehicle documents) on the left;
 * on the right, acknowledge and decide — approve with a note and documents, or raise an exception back to the employee.
 */
function CheckerRequestView({ db, user, order: o, request: a, run }: { db: Database; user: SessionUser; order: Order; request: Approval; run: Run }) {
  const kind = a.kind as "inspection" | "release";
  const origin = REQUEST_ORIGIN[kind];
  const group = approvalGroupOf(db, o.id);
  const approveId: ActionId = kind === "inspection" ? "pass_inspection" : "approve_release";
  const waiting = a.status === "pending";
  const blocked = waiting ? canRun(db, { id: user.id, role: user.role }, approveId, o) : null;
  const ownRequest = a.requestedBy === user.id;

  const [ack, setAck] = useState(false);
  const [note, setNote] = useState("");
  const [files, setFiles] = useState<{ fileName: string; sizeKb: number; mime?: string }[]>([]);
  const [raising, setRaising] = useState(false);
  const router = usePortalRouter();
  // The Approvals list this request was opened from: after deciding, go back there for the next one.
  const [backTo] = useState(() => (group ? { href: `/approvals?group=${group.id}`, label: group.title } : { href: "/approvals", label: "Approvals" }));

  const roleOf = (id: string) => {
    const r = db.users.find((u) => u.id === id)?.role;
    return r ? ROLE_LABELS[r] : "";
  };

  function approve() {
    if (!ack) {
      toast.error("Acknowledge the order first", "Tick that you've reviewed the order details and documents.");
      return;
    }
    const ok = run(
      approveId,
      o.id,
      { reason: note.trim() || undefined, attachments: files },
      kind === "inspection" ? "High Risk approved — the employee can generate the PO" : "Release approved — the employee can release the vehicle",
    );
    if (ok) router.push(backTo.href);
  }

  // One decision for both request types: no inspection fields or figures on this page.
  const inspectionCols = new Set(INSPECTION_FIELDS.map(columnOf));
  const recordWithoutInspection = o.record && Object.fromEntries(Object.entries(o.record).filter(([k]) => !inspectionCols.has(k)));
  const added = recordGroups(recordWithoutInspection);
  const orderSections = [
    ...EDIT_STEPS.map((step) => ({
      id: step.section as string,
      icon: STEP_CARD_ICON[step.section],
      title: SECTION_LABEL[step.section],
      tag: stepTag(o, step.section),
      body: (
        <GroupColumns
          groups={groupFields(step.section, step.fields, (f) => f.column.key).map((g) => ({
            title: groupFields(step.section, step.fields, (f) => f.column.key).length > 1 ? g.title : undefined,
            rows: [
              ...g.fields.map((f) => ({ key: f.key, label: f.label, value: fieldShown(o, f), mono: f.column.key === "vin" || f.column.key === "voyage_no" || f.column.key === "booking_no" })),
              // Arrival is worked out from the voyage, not entered — shown under the route.
              ...(g.title === "Route & dates" ? [{ key: "arrival", label: "Arrival", value: o.voyage.arrivedAt ? date(o.voyage.arrivedAt) : <span className="text-ink-400">Not yet</span> }] : []),
            ],
          }))}
        />
      ),
    })),
    ...(added.length > 0
      ? [
          {
            id: "added",
            icon: <ScrollText />,
            title: "Added after creation",
            tag: undefined,
            body: <GroupColumns groups={added.map((g) => ({ title: SECTION_LABEL[g.sec], rows: g.fields.map((f) => ({ key: f.label, label: f.label, value: f.value })) }))} />,
          },
        ]
      : []),
  ];
  const [openOrder, setOpenOrder] = useState<Record<string, boolean>>({ vehicle: true });
  const allOrderOpen = orderSections.every((s) => !!openOrder[s.id]);
  const nowAt = ORDER_TABS[currentTab(ORDER_TABS, o)].label;
  const approved = a.status === "approved";
  // Put on hold: back with the employee, waiting to be fixed and resubmitted (still in Pending approvals).
  const onHold = !approved && o.stage === "clearance_hold";
  const decisionBadge = (
    <Badge variant={approved ? "success" : onHold ? "warning" : "danger"} dot>
      {approved ? "Approved" : onHold ? "On hold · waiting for resubmit" : "Not approved"}
    </Badge>
  );
  const reason = kind === "inspection" ? (a.requestNote ?? "Marked highest risk — needs your approval before the PO is generated") : requestReason(a, o);

  return (
    <div>
      <BackLink href={backTo.href}>{backTo.label}</BackLink>

      {/* The request at a glance */}
      <section className={cn(cardSurface, "mb-5 hover:translate-y-0")}>
        <div className="flex flex-col gap-4 px-5 py-5 sm:flex-row sm:items-start sm:px-6">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset [&_svg]:size-[22px]">
            {kind === "inspection" ? <ShieldAlert /> : <ShieldCheck />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10.5px] font-semibold tracking-[0.14em] text-ink-400 uppercase">Checker request · raised from {origin}</p>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink-900">{o.id}</h2>
              <CheckerRequestBadge kind={a.kind} />
              {waiting ? (
                <Badge variant="warning" dot pulse>
                  Pending
                </Badge>
              ) : (
                decisionBadge
              )}
            </div>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-500">
              <span className="inline-flex items-center gap-1.5">
                <CarFront className="size-4 text-ink-400" />
                <span className="font-medium text-ink-800">{vehicleName(o)}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="size-4 text-ink-400" />
                {o.customer.name}
              </span>
              <span className="rounded-md bg-slate-100 px-1.5 py-px font-mono text-[11.5px] font-semibold text-ink-600">{o.vehicle.vin}</span>
            </p>
            <p className="mt-3 rounded-lg border-l-[3px] border-slate-300 bg-slate-50 px-3 py-2 text-[13px] text-ink-700">
              {kind === "inspection" && a.requestNote && (
                <span className="mb-0.5 block text-[10.5px] font-semibold tracking-[0.08em] text-ink-400 uppercase">Note from {userName(db, a.requestedBy)}</span>
              )}
              {reason}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 bg-[#f6f7f9] p-3 sm:gap-3 sm:p-4 sm:px-6 xl:grid-cols-4">
          <HeroFact icon={<UserRound />} label="Raised by" value={userName(db, a.requestedBy)} sub={[roleOf(a.requestedBy), relative(a.requestedAt)].filter(Boolean).join(" · ")} />
          <HeroFact icon={<Route />} label="Raised from" value={origin} sub={dateTime(a.requestedAt)} />
          {waiting ? (
            <>
              <HeroFact icon={<MapPin />} label="Now at" value={nowAt} sub={statusOf(o).label} />
              <HeroFact icon={<Hourglass />} label="Status" value="Awaiting your decision" sub={`Open for ${relative(a.requestedAt).replace(" ago", "")}`} />
            </>
          ) : (
            <>
              <HeroFact icon={<MapPin />} label="Now at" value={nowAt} sub={statusOf(o).label} />
              <HeroFact
                icon={approved ? <CircleCheck /> : <TriangleAlert />}
                label={approved ? "Approved" : "Decided"}
                value={a.decidedBy ? (a.decidedBy === user.id ? "You" : userName(db, a.decidedBy)) : "—"}
                sub={a.decidedAt ? dateTime(a.decidedAt) : undefined}
              />
            </>
          )}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        {/* Left: the order (accordion) and documents */}
        <div className="min-w-0 space-y-5">
          <div className="flex items-center gap-3 px-1">
            <p className="text-[11px] font-bold tracking-[0.12em] text-ink-500 uppercase">Order &amp; documents</p>
            <span aria-hidden className="h-px flex-1 bg-slate-200" />
          </div>

          <RequestSection
            n={1}
            title="Order"
            sub="Buyer · Vehicle · Shipping — as captured at Create order"
            icon={<ClipboardList />}
            aside={
              <button
                type="button"
                onClick={() => setOpenOrder(Object.fromEntries(orderSections.map((s) => [s.id, !allOrderOpen])))}
                className="text-[12.5px] font-semibold text-brand-600 hover:text-brand-700"
              >
                {allOrderOpen ? "Collapse all" : "Expand all"}
              </button>
            }
          >
            <div className="space-y-2.5 bg-[#f2f4f7] p-4 sm:p-5">
              {orderSections.map((s) => {
                const open = !!openOrder[s.id];
                return (
                  <div key={s.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
                    <button
                      type="button"
                      aria-expanded={open}
                      onClick={() => setOpenOrder((prev) => ({ ...prev, [s.id]: !open }))}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50/80 sm:px-5"
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-ink-600 ring-1 ring-slate-200 ring-inset [&_svg]:size-4">{s.icon}</span>
                      <span className="min-w-0 flex-1 text-[14px] font-semibold text-ink-900">{s.title}</span>
                      {s.tag}
                      <ChevronDown className={cn("size-4 shrink-0 text-ink-400 transition-transform duration-200", open && "rotate-180 text-ink-700")} />
                    </button>
                    <AnimatePresence initial={false}>
                      {open && (
                        <motion.div
                          key="body"
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="border-t border-slate-100 px-4 py-2 sm:px-5">{s.body}</div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                );
              })}
            </div>
          </RequestSection>

          <RequestSection
            n={2}
            title="Vehicle images"
            sub="Matched chassis photos — click any thumbnail to launch showroom slider"
            icon={<Images />}
            aside={
              <Badge variant={(o.vehicle.images?.length ?? 0) > 0 ? "success" : "warning"}>
                {(o.vehicle.images?.length ?? 0) > 0 ? `${o.vehicle.images!.length} photos` : "No photos"}
              </Badge>
            }
          >
            <div className="px-4 py-2 sm:px-5">
              <VehicleImagesGallery order={o} embedded />
            </div>
          </RequestSection>

          <RequestSection n={3} title="Documents" sub="PO, invoices and vehicle export documents" icon={<FileText />}>
            <div className="bg-[#f2f4f7] p-4 sm:p-5">
              <OrderDocumentsPanel db={db} order={o} />
            </div>
          </RequestSection>
        </div>

        {/* Right: the decision */}
        <aside className={cn(cardSurface, "overflow-hidden hover:translate-y-0 lg:sticky lg:top-24")}>
          <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-ink-600 ring-1 ring-slate-200 ring-inset [&_svg]:size-5">
              <Gavel />
            </span>
            <div className="min-w-0">
              <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-ink-900">{waiting ? "Your decision" : "Decision"}</h3>
              <p className="text-caption">{waiting ? "Approve, or raise an exception back to the employee." : "Signed off — read only."}</p>
            </div>
          </header>

          {!waiting ? (
            <div className="space-y-5 px-5 py-5 text-[13px]">
              {/* Who approved it and when */}
              <div className={cn("flex items-start gap-3 rounded-xl px-4 py-3.5 ring-1 ring-inset", approved ? "bg-sage-50/70 ring-sage-200" : "bg-red-50/70 ring-red-200")}>
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", approved ? "bg-sage-500 text-white" : "bg-red-500 text-white")}>
                  {approved ? <CircleCheck className="size-[18px]" /> : <TriangleAlert className="size-[18px]" />}
                </span>
                <div className="min-w-0">
                  <p className={cn("text-[14px] font-semibold", approved ? "text-sage-800" : "text-red-700")}>
                    {approved ? (kind === "inspection" ? "High Risk approved" : "Release approved") : onHold ? "On hold — back with the employee" : "Not approved"}
                  </p>
                  <p className="text-caption mt-0.5">
                    {a.decidedBy ? (a.decidedBy === user.id ? "By you" : `By ${userName(db, a.decidedBy)}`) : ""}
                    {a.decidedAt ? ` · ${dateTime(a.decidedAt)} · ${relative(a.decidedAt)}` : ""}
                  </p>
                </div>
              </div>

              <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200/80">
                <div className="px-4 py-3">
                  <dt className="text-[10.5px] font-semibold tracking-[0.1em] text-ink-400 uppercase">Note</dt>
                  <dd className="mt-1 text-ink-800">{a.reason || <span className="text-ink-400">No note</span>}</dd>
                </div>
                <div className="px-4 py-3">
                  <dt className="text-[10.5px] font-semibold tracking-[0.1em] text-ink-400 uppercase">Documents</dt>
                  <dd className="mt-1">
                    {a.attachments?.length ? (
                      <ul className="space-y-1.5">
                        {a.attachments.map((f, i) => (
                          <li key={i} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-[12.5px]">
                            <FileText className="size-4 shrink-0 text-ink-400" />
                            <span className="min-w-0 flex-1 truncate text-ink-800">{f.fileName}</span>
                            <span className="shrink-0 text-ink-400 tabular-nums">{f.sizeKb} KB</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="text-ink-400">None attached</span>
                    )}
                  </dd>
                </div>
              </dl>

              {/* Where the order went after the sign-off */}
              <div>
                <p className="text-[10.5px] font-semibold tracking-[0.1em] text-ink-400 uppercase">What happened next</p>
                <ol className="mt-2 space-y-2.5 border-l-2 border-slate-100 pl-4">
                  <li className="relative">
                    <span className="absolute top-1 -left-[21px] size-2.5 rounded-full bg-sage-500 ring-2 ring-white" />
                    <p className="text-[12.5px] font-medium text-ink-800">{approved ? "Signed off" : "Sent back"}</p>
                  </li>
                  <li className="relative">
                    <span className={cn("absolute top-1 -left-[21px] size-2.5 rounded-full ring-2 ring-white", o.stage === "released" ? "bg-sage-500" : "bg-slate-400")} />
                    <p className="flex flex-wrap items-center gap-2 text-[12.5px] font-medium text-ink-800">
                      {nowAt}
                      <Badge variant={o.stage === "released" ? "success" : "info"} dot>
                        {statusOf(o).label}
                      </Badge>
                    </p>
                    <p className="text-caption mt-0.5">{statusOf(o).todo}</p>
                  </li>
                </ol>
              </div>
            </div>
          ) : ownRequest ? (
            <p className="px-5 py-5 text-[13px] text-ink-600">You raised this request — another Checker must decide it.</p>
          ) : (
            <div className="space-y-5 px-5 py-5">
              <Field label="Note" hint="Optional · kept with the decision and in the audit trail.">
                <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Order details verified, no issues found" />
              </Field>

              <div>
                <p className="mb-1.5 text-[13px] font-medium text-ink-800">Documents</p>
                {files.length > 0 && (
                  <ul className="mb-2 space-y-1.5">
                    {files.map((f, i) => (
                      <li key={i} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-[12.5px]">
                        <FileText className="size-4 shrink-0 text-ink-400" />
                        <span className="min-w-0 flex-1 truncate text-ink-800">{f.fileName}</span>
                        <span className="shrink-0 text-ink-400 tabular-nums">{f.sizeKb} KB</span>
                        <button type="button" aria-label={`Remove ${f.fileName}`} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="shrink-0 rounded-md text-ink-400 hover:text-red-600">
                          <X className="size-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <FilePickButton
                  onPick={(file) => setFiles([...files, { fileName: file.name, sizeKb: Math.max(1, Math.round(file.size / 1024)), mime: file.type || undefined }])}
                  className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 text-[13px] font-medium text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-700"
                >
                  <FilePlus2 className="size-4" /> {files.length ? "Attach another file" : "Attach a file"}
                </FilePickButton>
              </div>

              <div className={cn("rounded-xl border px-3.5 py-3 transition-colors duration-200", ack ? "border-sage-200 bg-sage-50/60" : "border-slate-200 bg-white")}>
                <Checkbox checked={ack} onChange={(e) => setAck(e.target.checked)} label="I've reviewed this order" description="The order details and documents are correct." />
              </div>

              {blocked && <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-[12.5px] text-amber-800 ring-1 ring-amber-200 ring-inset">{blocked}</p>}

              <div className="space-y-2.5 border-t border-slate-100 pt-4">
                <Button size="lg" className="w-full" leftIcon={<CircleCheck />} disabled={!ack || !!blocked} onClick={approve}>
                  Approve
                </Button>
                <Button size="lg" className="w-full" variant="secondary" leftIcon={<TriangleAlert />} onClick={() => setRaising(true)}>
                  Raise exception
                </Button>
                <p className="text-caption text-center">Something missing? Send it back to the employee — the request stays open until it is fixed.</p>
              </div>
            </div>
          )}
        </aside>
      </div>

      <RaiseExceptionModal db={db} open={raising} onClose={() => setRaising(false)} onRaised={() => router.push(backTo.href)} run={run} orderId={o.id} />
    </div>
  );
}

