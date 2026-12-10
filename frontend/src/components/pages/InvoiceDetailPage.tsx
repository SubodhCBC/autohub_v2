"use client";

import { useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { ArrowRight, Banknote, Building2, CalendarClock, CarFront, CircleCheck, Clock3, FilePlus2, FileText, PauseCircle, PlayCircle, ReceiptText, Trash2, Users } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { Panel } from "@/components/layout/PageSection";
import { NoAccess } from "./NoAccess";
import { Card } from "@/components/ui/Card";
import { Badge } from "@/components/ui/Badge";
import { Avatar } from "@/components/ui/Avatar";
import { Button, buttonClasses } from "@/components/ui/FormControls";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/domain/badges";
import { BillingDocModal, billingDocs } from "@/components/domain/BillingDocs";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { toast } from "@/components/ui/Toast";
import { PaymentHoldBanner, PaymentsList, PoPanel } from "@/components/domain/OrderPanels";
import { can, PermissionError } from "@/domain/permissions";
import { ACTIONS, WorkflowError } from "@/domain/workflow";
import { removeBillingEntry, removePayment } from "@/store/db";
import { usePortalRouter } from "@/hooks/usePortal";
import { docBreakdown, invoiceDueAt, type BillingDocKind } from "@/domain/pricing";
import { userName, vehicleName } from "@/domain/selectors";
import { useNow, useWorkspace } from "@/hooks/useWorkspace";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { date, dateTime, moneyExact, plural, relative } from "@/lib/format";
import { ROLE_LABELS, type SessionUser } from "@/types/auth";
import type { Database, Order, PriceBreakdown } from "@/types/domain";

const DAY = 86_400_000;

/** The payment steps, as the audit trail names them, with their icon. */
const PAYMENT_EVENTS: { label: string; icon: typeof Banknote; tone: string }[] = [
  { label: ACTIONS.generate_po.label, icon: FilePlus2, tone: "bg-slate-50 text-ink-600 ring-slate-200" },
  { label: ACTIONS.generate_invoice.label, icon: ReceiptText, tone: "bg-sky-50 text-sky-700 ring-sky-100" },
  { label: ACTIONS.record_payment.label, icon: Banknote, tone: "bg-sage-50 text-sage-700 ring-sage-100" },
  { label: ACTIONS.hold_payment.label, icon: PauseCircle, tone: "bg-brand-50 text-brand-700 ring-brand-100" },
  { label: ACTIONS.resume_payment.label, icon: PlayCircle, tone: "bg-amber-50 text-amber-700 ring-amber-100" },
];

const DOC_LABEL: Record<BillingDocKind, string> = { po: "View PO", invoice: "View invoice" };

/**
 * Invoices & payments › one PO / invoice (/invoices/AH-…): Admin's read-only view of the money on
 * an order — amounts, the price invoiced, every payment, who did each payment step and when, and
 * whether it is due or overdue. The order itself is one click away.
 */
export function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "finance.view")) return <NoAccess />;

  const o = db.orders.find((x) => x.id === id);
  if (!o || !o.billing?.po) {
    return (
      <Card>
        <EmptyState
          icon={<ReceiptText />}
          title="Invoice not found"
          description={o ? `${o.id} has no PO yet — billing starts once the employee generates it.` : `We couldn't find ${id}.`}
          action={
            <Link href="/invoices" className="text-sm font-semibold text-brand-600">
              Back to invoices &amp; payments
            </Link>
          }
        />
      </Card>
    );
  }
  return <InvoiceDetail db={db} user={user} order={o} />;
}

function InvoiceDetail({ db, user, order: o }: { db: Database; user: SessionUser; order: Order }) {
  const now = useNow();
  const router = usePortalRouter();
  const [doc, setDoc] = useState<BillingDocKind | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canDelete = can(user.role, "finance.delete");
  const actor = { id: user.id, role: user.role };
  const po = o.billing!.po!;
  const inv = o.invoice;
  const docs = billingDocs(o);
  const breakdown = docBreakdown(o, inv?.invoiceNo ? "invoice" : "po");

  const dueAt = inv?.dueAt ?? (inv?.postedAt ? invoiceDueAt(inv.postedAt) : undefined);
  const owing = !!inv?.invoiceNo && inv.balance > 0.005 && o.paymentStatus !== "cleared";
  const overdueDays = owing && dueAt && Date.parse(dueAt) < now ? Math.floor((now - Date.parse(dueAt)) / DAY) : 0;
  const lastPayment = inv?.payments?.at(-1);
  // Payments are taken in full: paid once a payment clears the balance.
  const paidUp = !!inv?.invoiceNo && !!lastPayment && inv.balance <= 0.005;
  const activity = db.audit
    .filter((e) => e.orderId === o.id && PAYMENT_EVENTS.some((p) => p.label === e.action))
    .sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div className="space-y-5">
      <BackLink href="/invoices">
        Invoices &amp; payments
      </BackLink>

      {/* Hero: which PO / invoice, for whom, and where the money stands */}
      <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
        <div className="flex flex-col gap-5 px-5 py-5 sm:px-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset">
              <ReceiptText className="size-6" />
            </span>
            <div className="min-w-0">
              <p className="text-[10.5px] font-semibold tracking-[0.14em] text-ink-400 uppercase">{inv?.invoiceNo ? "Tax invoice" : "Purchase order"}</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink-900">{inv?.invoiceNo ?? po.number}</h2>
                <StatusBadge order={o} />
                {overdueDays > 0 && (
                  <Badge variant="danger" dot>
                    {plural(overdueDays, "day")} overdue
                  </Badge>
                )}
              </div>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-ink-500">
                {inv?.invoiceNo && <span className="rounded-md bg-slate-100 px-1.5 py-px font-mono text-[11.5px] font-semibold text-ink-600">{po.number}</span>}
                <span className="inline-flex items-center gap-1.5">
                  <Building2 className="size-4 text-ink-400" />
                  <span className="font-medium text-ink-800">{o.customer.name}</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CarFront className="size-4 text-ink-400" />
                  {vehicleName(o)}
                </span>
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {docs.map((k) => (
              <Button key={k} variant="secondary" leftIcon={<FileText />} onClick={() => setDoc(k)}>
                {DOC_LABEL[k]}
              </Button>
            ))}
            {canDelete && (
              <Button
                variant="secondary"
                leftIcon={<Trash2 />}
                onClick={() => setConfirmDelete(true)}
                className="text-red-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
              >
                {inv ? "Delete invoice" : "Delete PO"}
              </Button>
            )}
            <Link href={`/orders/${o.id}`} className={buttonClasses("primary", "md")}>
              Open order <ArrowRight />
            </Link>
          </div>
        </div>

        {/* The money at a glance */}
        <dl className="grid grid-cols-1 gap-3 border-t border-slate-100 bg-[#f6f7f9] p-4 sm:grid-cols-2 sm:px-6 xl:grid-cols-4">
          <HeroFact icon={<Banknote />} label="Amount" value={moneyExact(inv?.total ?? po.amount)} sub="NZD · incl. GST" />
          <HeroFact
            icon={paidUp ? <CircleCheck /> : <Clock3 />}
            label="Payment"
            value={o.paymentStatus === "cleared" ? "Paid & cleared" : paidUp ? "Paid in full" : inv?.invoiceNo ? "Awaiting payment" : "Invoice not raised"}
            sub={lastPayment ? `Ref ${lastPayment.reference} · ${dateTime(lastPayment.at)}` : inv?.invoiceNo ? "Payment in full, in one go" : "Finance raises it from the PO"}
            tone={paidUp ? "good" : undefined}
          />
          <HeroFact icon={<ReceiptText />} label="Issued" value={inv?.postedAt ? date(inv.postedAt) : "Not yet"} sub={inv?.postedBy ? `by ${userName(db, inv.postedBy)}` : `PO ${date(po.generatedAt)}`} />
          <HeroFact
            icon={<CalendarClock />}
            label="Due"
            value={dueAt ? date(dueAt) : "—"}
            sub={dueAt ? (!owing ? "Settled" : overdueDays > 0 ? `${plural(overdueDays, "day")} overdue` : `due ${relative(dueAt, now)}`) : "Set when the invoice is issued"}
            tone={overdueDays > 0 ? "bad" : undefined}
          />
        </dl>
      </section>

      <PaymentHoldBanner db={db} order={o} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div className="min-w-0 space-y-5">
          <Panel title="Payment summary">
            <PoPanel db={db} order={o} />
            <PaymentsList
              db={db}
              order={o}
              canDelete={canDelete}
              onDeletePayment={(idx) => {
                try {
                  removePayment(actor, o.id, idx);
                  toast.success("Payment deleted", inv?.invoiceNo ?? o.id);
                } catch (e) {
                  toast.error("Couldn't delete payment", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
                }
              }}
            />
          </Panel>

          <Panel
            title={inv?.invoiceNo ? "Price invoiced" : "Price on the PO"}
            action={breakdown ? <span className="rounded-md bg-white px-2 py-0.5 text-[11.5px] font-medium text-ink-500 ring-1 ring-slate-200 ring-inset">NZD</span> : undefined}
            flush
          >
            {breakdown ? <PriceInvoiced breakdown={breakdown} /> : <p className="px-5 py-4 text-[13px] text-ink-400">No price breakdown recorded.</p>}
          </Panel>
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title="Details">
            <div className="-my-1 space-y-4 text-[13px]">
              {/* Customer */}
              <DetailBlock icon={<Building2 />} title="Customer">
                <div className="flex items-start gap-3">
                  <Avatar name={o.customer.name} size="sm" />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 font-semibold text-ink-900">
                      {o.customer.name}
                      <Badge variant="neutral">{o.customer.type === "dealer" ? "Dealer" : "Private"}</Badge>
                    </p>
                    <p className="text-caption">{o.customer.region}</p>
                    {o.customer.email && <p className="text-caption truncate">{o.customer.email}</p>}
                  </div>
                </div>
              </DetailBlock>

              {/* Order */}
              <DetailBlock icon={<CarFront />} title="Order">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink-900">{vehicleName(o)}</p>
                    <p className="mt-0.5">
                      <span className="rounded-md bg-slate-100 px-1.5 py-px font-mono text-[11.5px] font-semibold text-ink-600">{o.vehicle.vin}</span>
                    </p>
                  </div>
                  <Link href={`/orders/${o.id}`} className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[12px] font-semibold text-ink-800 shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-slate-300">
                    {o.id} <ArrowRight className="size-3.5" />
                  </Link>
                </div>
              </DetailBlock>

              {/* Who did each money step */}
              <DetailBlock icon={<Users />} title="People">
                <ul className="divide-y divide-slate-100">
                  <PersonRow db={db} label="PO raised" id={po.generatedBy} at={po.generatedAt} />
                  {inv?.invoiceNo && inv.postedAt ? <PersonRow db={db} label="Invoice issued" id={inv.postedBy} at={inv.postedAt} /> : <EmptyRow label="Invoice issued" text="Not yet — Finance raises it from the PO" />}
                  {lastPayment ? <PersonRow db={db} label="Payment recorded" id={lastPayment.by} at={lastPayment.at} /> : <EmptyRow label="Payment recorded" text="None yet" />}
                </ul>
              </DetailBlock>
            </div>
          </Panel>

          <Panel title="Payment activity">
            {activity.length === 0 ? (
              <p className="text-[13px] text-ink-400">No payment steps recorded yet.</p>
            ) : (
              <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-4 before:w-px before:bg-slate-200">
                {activity.map((e) => {
                  const kind = PAYMENT_EVENTS.find((p) => p.label === e.action)!;
                  const Icon = kind.icon;
                  return (
                    <li key={e.id} className="relative flex gap-3">
                      <span className={cn("relative flex size-8 shrink-0 items-center justify-center rounded-full bg-white ring-1 ring-inset", kind.tone)}>
                        <Icon className="size-4" />
                      </span>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <p className="text-[13px] font-semibold text-ink-900">{e.action}</p>
                        {e.detail && <p className="text-[12.5px] break-words text-ink-600">{e.detail}</p>}
                        <p className="text-caption mt-0.5">
                          {userName(db, e.actorId)} · {dateTime(e.at)}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>
        </div>
      </div>

      <BillingDocModal db={db} order={o} kind={doc} onClose={() => setDoc(null)} />

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onYes={() => {
          try {
            const res = removeBillingEntry(actor, o.id);
            toast.success(res.kind === "invoice" ? "Invoice deleted" : "Purchase order deleted", res.ref);
            setConfirmDelete(false);
            if (res.kind === "po") router.push("/invoices");
          } catch (e) {
            toast.error("Couldn't delete entry", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
          }
        }}
        icon={<Trash2 />}
        tone="danger"
        title={inv ? `Delete invoice ${inv.invoiceNo ?? po.number}?` : `Delete purchase order ${po.number}?`}
        body={
          inv
            ? "This permanently removes the invoice and any recorded payments, returning the PO to un-invoiced status."
            : "This removes the purchase order and returns the order to Pricing & PO."
        }
        facts={[
          { label: inv ? "Invoice" : "PO", value: inv?.invoiceNo ?? po.number, mono: true },
          { label: "Order", value: `${o.id} · ${vehicleName(o)}` },
          { label: "Customer", value: o.customer.name },
          { label: "Amount", value: moneyExact(inv?.total ?? po.amount) },
        ]}
        yesLabel={inv ? "Delete invoice" : "Delete PO"}
      />
    </div>
  );
}

/** A fact tile in the hero band: icon chip + label, value, quiet sub-line. */
function HeroFact({ icon, label, value, sub, tone }: { icon: ReactNode; label: string; value: ReactNode; sub?: ReactNode; tone?: "good" | "bad" }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-[border-color,box-shadow] duration-200 hover:border-slate-300/80 hover:shadow-[0_6px_16px_-10px_rgb(16_24_40/0.18)]">
      <dt className="flex items-center gap-2 text-[10.5px] font-semibold tracking-[0.08em] text-ink-400 uppercase">
        <span className="flex size-6 items-center justify-center rounded-md bg-slate-50 text-ink-500 ring-1 ring-slate-200 ring-inset [&_svg]:size-3.5">{icon}</span>
        {label}
      </dt>
      <dd className={cn("mt-2 truncate text-[15px] font-semibold tabular-nums", tone === "good" ? "text-sage-700" : tone === "bad" ? "text-red-600" : "text-ink-900")}>{value}</dd>
      {sub && <dd className={cn("truncate text-[12px]", tone === "bad" ? "text-red-500" : "text-ink-400")}>{sub}</dd>}
    </div>
  );
}

/** A titled block in Details: small icon chip + label, then its content. */
function DetailBlock({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-3">
      <p className="mb-2.5 flex items-center gap-2 text-[10.5px] font-semibold tracking-[0.1em] text-ink-400 uppercase">
        <span className="flex size-6 items-center justify-center rounded-md bg-slate-50 text-ink-500 ring-1 ring-slate-200 ring-inset [&_svg]:size-3.5">{icon}</span>
        {title}
      </p>
      {children}
    </section>
  );
}

/** Who did a money step, with their role and when. */
function PersonRow({ db, label, id, at }: { db: Database; label: string; id?: string; at: string }) {
  const name = id ? userName(db, id) : "—";
  const role = id ? db.users.find((u) => u.id === id)?.role : undefined;
  return (
    <li className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
      <Avatar name={name} size="xs" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-ink-800">{name}</p>
        <p className="text-caption truncate">
          {label}
          {role ? ` · ${ROLE_LABELS[role]}` : ""}
        </p>
      </div>
      <span className="shrink-0 text-right text-[11.5px] text-ink-400 tabular-nums">{dateTime(at)}</span>
    </li>
  );
}

function EmptyRow({ label, text }: { label: string; text: string }) {
  return (
    <li className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
      <span className="size-6 shrink-0 rounded-full border border-dashed border-slate-300" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-ink-400">{text}</p>
        <p className="text-caption">{label}</p>
      </div>
    </li>
  );
}

const LINE_GROUPS: { kind: PriceBreakdown["lines"][number]["kind"]; label: string }[] = [
  { kind: "vehicle", label: "Vehicle" },
  { kind: "charge", label: "Shipping, compliance & delivery" },
  { kind: "adjustment", label: "Adjustments" },
];

/** The price invoiced: lines by group (code chip, amount), then subtotal, GST and the total. */
function PriceInvoiced({ breakdown }: { breakdown: PriceBreakdown }) {
  return (
    <div>
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-slate-100 text-[10.5px] font-semibold tracking-[0.1em] text-ink-400 uppercase">
            <th className="px-5 py-2.5 text-left font-semibold sm:px-6">Item</th>
            <th className="hidden px-3 py-2.5 text-left font-semibold sm:table-cell">Code</th>
            <th className="px-5 py-2.5 text-right font-semibold sm:px-6">Amount</th>
          </tr>
        </thead>
        {LINE_GROUPS.map((g) => {
          const lines = breakdown.lines.filter((l) => l.kind === g.kind);
          if (!lines.length) return null;
          const sum = lines.reduce((t, l) => t + l.amount, 0);
          return (
            <tbody key={g.kind}>
              <tr className="bg-slate-50/70">
                <td colSpan={2} className="px-5 py-2 text-[11px] font-semibold tracking-[0.06em] text-ink-500 uppercase sm:px-6">
                  {g.label}
                </td>
                <td className="px-5 py-2 text-right text-[11.5px] font-medium text-ink-500 tabular-nums sm:px-6">{lines.length > 1 ? moneyExact(sum) : ""}</td>
              </tr>
              {lines.map((l) => (
                <tr key={l.code} className="border-b border-slate-100 transition-colors duration-150 last:border-b-0 hover:bg-slate-50/60">
                  <td className="px-5 py-2.5 font-medium text-ink-900 sm:px-6">{l.label}</td>
                  <td className="hidden px-3 py-2.5 sm:table-cell">
                    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tracking-wide text-ink-500">{l.code}</span>
                  </td>
                  <td className={cn("px-5 py-2.5 text-right font-semibold tabular-nums sm:px-6", l.amount < 0 ? "text-sage-700" : "text-ink-900")}>{moneyExact(l.amount)}</td>
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>

      {/* Totals */}
      <div className="flex justify-end border-t border-slate-100 px-5 py-4 sm:px-6">
        <dl className="w-full max-w-xs space-y-1.5 text-[13px]">
          <div className="flex justify-between">
            <dt className="text-ink-500">Subtotal (excl. GST)</dt>
            <dd className="font-medium text-ink-800 tabular-nums">{moneyExact(breakdown.subtotal)}</dd>
          </div>
          {breakdown.gstRate > 0 && (
            <div className="flex justify-between">
              <dt className="text-ink-500">GST {Math.round(breakdown.gstRate * 100)}%</dt>
              <dd className="font-medium text-ink-800 tabular-nums">{moneyExact(breakdown.gst)}</dd>
            </div>
          )}
          <div className="mt-2 flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 ring-1 ring-slate-200/80 ring-inset">
            <dt className="text-[12px] font-semibold text-ink-700">
              Total <span className="font-normal text-ink-400">NZD{breakdown.gstRate > 0 ? " · incl. GST" : ""}</span>
            </dt>
            <dd className="font-display text-[20px] leading-none font-bold tracking-[-0.02em] text-ink-900 tabular-nums">{moneyExact(breakdown.total)}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
