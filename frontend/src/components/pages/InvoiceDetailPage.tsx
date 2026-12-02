"use client";

import { useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowRight, Banknote, CalendarClock, CircleCheck, FilePlus2, FileText, PauseCircle, PlayCircle, ReceiptText } from "lucide-react";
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
import { BillingDocModal, BreakdownTable, billingDocs } from "@/components/domain/BillingDocs";
import { PaymentHoldBanner, PaymentsList, PoPanel } from "@/components/domain/OrderPanels";
import { can } from "@/domain/permissions";
import { ACTIONS } from "@/domain/workflow";
import { docBreakdown, invoiceDueAt, type BillingDocKind } from "@/domain/pricing";
import { userName, vehicleName } from "@/domain/selectors";
import { useNow, useWorkspace } from "@/hooks/useWorkspace";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { date, dateTime, plural, relative } from "@/lib/format";
import type { Database, Order } from "@/types/domain";

const DAY = 86_400_000;

/** The payment steps, as the audit trail names them, with their icon. */
const PAYMENT_EVENTS: { label: string; icon: typeof Banknote; tone: string }[] = [
  { label: ACTIONS.generate_po.label, icon: FilePlus2, tone: "bg-slate-50 text-ink-600 ring-slate-200" },
  { label: ACTIONS.generate_invoice.label, icon: ReceiptText, tone: "bg-sky-50 text-sky-700 ring-sky-100" },
  { label: ACTIONS.record_payment.label, icon: Banknote, tone: "bg-sage-50 text-sage-700 ring-sage-100" },
  { label: ACTIONS.hold_payment.label, icon: PauseCircle, tone: "bg-brand-50 text-brand-700 ring-brand-100" },
  { label: ACTIONS.resume_payment.label, icon: PlayCircle, tone: "bg-amber-50 text-amber-700 ring-amber-100" },
  { label: ACTIONS.clear_payment.label, icon: CircleCheck, tone: "bg-sage-50 text-sage-700 ring-sage-100" },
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
  return <InvoiceDetail db={db} order={o} />;
}

function InvoiceDetail({ db, order: o }: { db: Database; order: Order }) {
  const now = useNow();
  const [doc, setDoc] = useState<BillingDocKind | null>(null);
  const po = o.billing!.po!;
  const inv = o.invoice;
  const docs = billingDocs(o);
  const breakdown = docBreakdown(o, inv?.invoiceNo ? "invoice" : "po");

  const dueAt = inv?.dueAt ?? (inv?.postedAt ? invoiceDueAt(inv.postedAt) : undefined);
  const owing = !!inv?.invoiceNo && inv.balance > 0.005 && o.paymentStatus !== "cleared";
  const overdueDays = owing && dueAt && Date.parse(dueAt) < now ? Math.floor((now - Date.parse(dueAt)) / DAY) : 0;
  const lastPayment = inv?.payments?.at(-1);
  const activity = db.audit
    .filter((e) => e.orderId === o.id && PAYMENT_EVENTS.some((p) => p.label === e.action))
    .sort((a, b) => a.at.localeCompare(b.at));

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="space-y-5">
      <BackLink href="/invoices" className="mb-0">
        Invoices &amp; payments
      </BackLink>

      {/* Hero: which PO / invoice, for whom, and where the money stands */}
      <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
        <div className="flex flex-col gap-5 px-5 py-5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset">
              <ReceiptText className="size-6" />
            </span>
            <div className="min-w-0">
              <p className="text-[11.5px] font-semibold tracking-[0.08em] text-ink-400 uppercase">{inv?.invoiceNo ? "Tax invoice" : "Purchase order"}</p>
              <h2 className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 font-mono text-[22px] font-semibold tracking-[-0.02em] text-ink-900">
                {inv?.invoiceNo ?? po.number}
                <StatusBadge order={o} />
                {overdueDays > 0 && (
                  <Badge variant="danger" dot>
                    {plural(overdueDays, "day")} overdue
                  </Badge>
                )}
              </h2>
              <p className="mt-1 text-[13px] text-ink-500">
                {inv?.invoiceNo && <span className="font-mono">{po.number} · </span>}
                {o.customer.name} · {vehicleName(o)}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {docs.map((k) => (
              <Button key={k} variant="secondary" leftIcon={<FileText />} onClick={() => setDoc(k)}>
                {DOC_LABEL[k]}
              </Button>
            ))}
            <Link href={`/orders/${o.id}`} className={buttonClasses("primary", "md")}>
              Open order <ArrowRight />
            </Link>
          </div>
        </div>
      </section>

      <PaymentHoldBanner db={db} order={o} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div className="min-w-0 space-y-5">
          <Panel title="Payment summary">
            <PoPanel db={db} order={o} />
            <PaymentsList db={db} order={o} />
          </Panel>

          <Panel title={inv?.invoiceNo ? "Price invoiced" : "Price on the PO"} flush>
            {breakdown ? <BreakdownTable breakdown={breakdown} /> : <p className="px-5 py-4 text-[13px] text-ink-400">No price breakdown recorded.</p>}
          </Panel>
        </div>

        <div className="min-w-0 space-y-5">
          <Panel title="Details">
            <dl className="-my-1 divide-y divide-line text-[13px]">
              <Row label="Customer">
                <p className="font-medium text-ink-800">{o.customer.name}</p>
                <p className="text-caption">
                  {o.customer.type === "dealer" ? "Dealer" : "Private"} · {o.customer.region}
                </p>
                {o.customer.email && <p className="text-caption truncate">{o.customer.email}</p>}
              </Row>
              <Row label="Order">
                <Link href={`/orders/${o.id}`} className="font-medium text-ink-800 hover:text-brand-600">
                  {o.id}
                </Link>
                <p className="text-caption">{vehicleName(o)}</p>
                <p className="text-caption font-mono">{o.vehicle.vin}</p>
              </Row>
              <Row label="PO raised">
                <Person db={db} id={po.generatedBy} at={po.generatedAt} />
              </Row>
              <Row label="Invoice issued">
                {inv?.invoiceNo && inv.postedAt ? <Person db={db} id={inv.postedBy} at={inv.postedAt} /> : <span className="text-ink-400">Not yet — Finance raises it from the PO</span>}
              </Row>
              <Row label="Due date">
                {dueAt ? (
                  <span className={cn("inline-flex items-center gap-1.5", overdueDays > 0 ? "font-medium text-brand-700" : "text-ink-800")}>
                    <CalendarClock className="size-3.5" />
                    {date(dueAt)}
                    <span className="text-caption">
                      · {!owing ? "settled" : overdueDays > 0 ? `${plural(overdueDays, "day")} overdue` : `due ${relative(dueAt, now)}`}
                    </span>
                  </span>
                ) : (
                  <span className="text-ink-400">Set when the invoice is issued</span>
                )}
              </Row>
              <Row label="Last payment">{lastPayment ? <Person db={db} id={lastPayment.by} at={lastPayment.at} /> : <span className="text-ink-400">None yet</span>}</Row>
            </dl>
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
    </motion.div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-3 py-2.5">
      <dt className="text-ink-400">{label}</dt>
      <dd className="min-w-0 text-ink-800">{children}</dd>
    </div>
  );
}

function Person({ db, id, at }: { db: Database; id?: string; at: string }) {
  const name = id ? userName(db, id) : "—";
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar name={name} size="xs" />
      <span className="min-w-0">
        <span className="block truncate text-ink-800">{name}</span>
        <span className="text-caption block">{dateTime(at)}</span>
      </span>
    </span>
  );
}
