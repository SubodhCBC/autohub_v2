"use client";

import { RecordPaymentModal } from "@/components/domain/RecordPaymentModal";
import { ClearPaymentModal, clearToast } from "@/components/domain/ClearPaymentModal";
import { toast } from "@/components/ui/Toast";
import { ActionFlow } from "@/components/domain/ActionFlow";
import { stepCopy } from "@/components/domain/stepCopy";
import { NoAccess } from "./NoAccess";
import { can } from "@/domain/permissions";
import { ACTIONS, statusOf } from "@/domain/workflow";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { usePortalRouter } from "@/hooks/usePortal";
import { cn } from "@/lib/cn";
import { ArrowRight, CircleCheck, CircleDollarSign, Download, ReceiptText } from "lucide-react";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { DatasetSwitch, SampleDataButton } from "@/components/layout/DatasetSwitch";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Button, buttonClasses, Field, Textarea } from "@/components/ui/FormControls";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/domain/badges";
import { createdOf, unpaidValue, vehicleName } from "@/domain/selectors";
import { PeopleCells, PeopleHeads, TimeCell } from "@/components/domain/PeopleCells";
import { downloadCsv } from "@/lib/csv";
import { money, moneyCompact, moneyExact } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order } from "@/types/domain";

type Filter = "invoice" | "awaiting" | "completed" | "cleared";
type Run = ReturnType<typeof useWorkspace>["run"];

const total = (o: Order) => o.invoice?.total ?? o.charges.reduce((s, c) => s + c.amount, 0);

export function FinancePage() {
  const { db, user, run } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "finance.view")) return <NoAccess />;
  return <FinanceView db={db} user={user} run={run} />;
}

function FinanceView({ db, user, run }: { db: Database; user: SessionUser; run: Run }) {
  const router = usePortalRouter();
  const live = useRecentlyChanged();
  const [filter, setFilter] = useState<Filter>("awaiting");
  const [q, setQ] = useState("");
  const [holding, setHolding] = useState<Order | null>(null);
  const [holdReason, setHoldReason] = useState("");
  const [resuming, setResuming] = useState<Order | null>(null);

  // Payment steps are workflow actions — the same table the order page uses.
  const isFinance = ACTIONS.record_payment.roles.includes(user.role);
  // The same groups as Finance's work queue (domain/queue): Generate invoice · Awaiting payment
  // (on-hold POs included, as in the queue, sidebar and dashboards) · Payment Completed, then cleared.
  const groups: Record<Filter, Order[]> = {
    invoice: db.orders.filter((o) => statusOf(o).key === "invoice_pending"),
    awaiting: db.orders.filter((o) => statusOf(o).key === "awaiting_payment" || statusOf(o).key === "payment_hold"),
    completed: db.orders.filter((o) => statusOf(o).key === "payment_received"),
    cleared: db.orders.filter((o) => o.paymentStatus === "cleared"),
  };
  const now = useNow();
  const paidAt = (o: Order) => o.invoice?.payments?.at(-1)?.at ?? o.updatedAt;
  const cleared30 = groups.cleared.filter((o) => now - Date.parse(paidAt(o)) < 30 * 86_400_000);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return groups[filter]
      .filter((o) =>
        !term
          ? true
          : [o.id, o.customer.name, o.invoice?.invoiceNo, o.billing?.po?.number, vehicleName(o)].some((v) => v?.toLowerCase().includes(term)),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, filter, q]);
  const paged = usePaged(rows);

  // Record payment: one extra-large window over the list.
  const [payingId, setPayingId] = useState<string | null>(null);
  const paying = payingId ? db?.orders.find((x) => x.id === payingId) : undefined;
  const openPay = (o: Order) => setPayingId(o.id);
  // Clear payment: one window over the list too.
  const [clearingId, setClearingId] = useState<string | null>(null);
  const clearing = clearingId ? db.orders.find((x) => x.id === clearingId) : undefined;

  // Each step runs review → confirm → done (ActionFlow); the success screen replaces the toast.
  const confirmHold = () => !!holding && run("hold_payment", holding.id, { reason: holdReason.trim() });
  const confirmResume = () => !!resuming && run("resume_payment", resuming.id);

  function exportCsv() {
    downloadCsv(`autohub-invoices-${filter}.csv`, [
      ["Order", "PO", "Invoice", "Customer", "Vehicle", "Total (NZD)", "Balance (NZD)", "Status"],
      ...rows.map((o) => [o.id, o.billing?.po?.number, o.invoice?.invoiceNo, o.customer.name, vehicleName(o), total(o), o.invoice?.balance ?? total(o), o.paymentStatus]),
    ]);
  }

  return (
    <>
      <PageIntro
        title="Invoices & payments"
        actions={
          <>
            <DatasetSwitch />
            <Button variant="secondary" leftIcon={<Download />} onClick={exportCsv}>
              Export CSV
            </Button>
          </>
        }
      />

      <div className="mb-5 grid gap-4 grid-cols-2 sm:grid-cols-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <StatCard label="Awaiting payment" value={groups.awaiting.length} icon={<ReceiptText />} tone="neutral" />
        <StatCard label="Amount awaiting" value={moneyCompact(unpaidValue(db))} icon={<CircleDollarSign />} tone="amber" />
        <StatCard label="Paid · 30 days" value={moneyCompact(cleared30.reduce((s, o) => s + total(o), 0))} icon={<CircleCheck />} tone="sage" />
      </div>

      <TableCard
        tabs={
<StatusTabs
            value={filter}
            onChange={(v) => {
              setFilter(v);
              paged.setPage(1);
            }}
            items={[
              { value: "invoice", label: "Generate invoice", count: groups.invoice.length },
              { value: "awaiting", label: "Awaiting payment", count: groups.awaiting.length },
              { value: "completed", label: "Payment Completed", count: groups.completed.length },
              { value: "cleared", label: "Payment cleared", count: groups.cleared.length },
            ]}
          />
        }
        toolbar={
          <>
            <TableSearch value={q} onChange={setQ} placeholder="Search PO, invoice, customer, order…" />
          </>
        }
        footer={paged.total === 0 ? undefined : <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="POs" />}
      >
        {paged.items.length === 0 ? (
          <EmptyState icon={<ReceiptText />} title={db.orders.length === 0 ? "No POs yet" : "No POs found"} description={db.orders.length === 0 ? "POs show up here once employees send them to Finance, with their invoice and payment." : "No POs match this view or search."} action={db.orders.length === 0 ? <SampleDataButton size="md" /> : undefined} />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>PO / invoice</TH>
                <TH>Customer</TH>
                <TH>Order</TH>
                <TH align="right">Total</TH>
                <TH>Status</TH>
                <PeopleHeads />
                <TH>Updated at</TH>
                <TH align="right">{isFinance ? "Action" : ""}</TH>
              </tr>
            </THead>
            <TBody>
              {paged.items.map((o) => (
                <TR
                  key={o.id}
                  highlight={live.has(o.id)}
                  interactive={!isFinance}
                  onClick={isFinance ? undefined : () => router.push(`/invoices/${o.id}`)}
                  className={cn(!isFinance && "group")}
                >
                  <TD>
                    <p className={cn("font-medium text-ink-800", !isFinance && "group-hover:text-brand-700")}>{o.billing?.po?.number ?? o.invoice?.instructionId}</p>
                    <p className="text-caption">{o.invoice?.invoiceNo ?? "Invoice not generated yet"}</p>
                  </TD>
                  <TD>
                    <p className="text-ink-700">{o.customer.name}</p>
                    <p className="text-caption">{o.customer.type === "dealer" ? "Dealer" : "Private"} · {o.customer.region}</p>
                  </TD>
                  <TD>
                    <Link href={`/orders/${o.id}`} onClick={(e) => e.stopPropagation()} className="font-medium whitespace-nowrap text-ink-800 hover:text-brand-600">
                      {o.id}
                    </Link>
                    <p className="text-caption">{vehicleName(o)}</p>
                  </TD>
                  <TD align="right" className="font-medium text-ink-800">
                    {moneyExact(total(o))}
                  </TD>
                  <TD><StatusBadge order={o} /></TD>
                  <PeopleCells db={db} created={createdOf(o)} />
                  <TimeCell at={o.updatedAt} />
                  <TD align="right">
                    {isFinance && o.stage === "awaiting_payment" && statusOf(o).key === "invoice_pending" && o.paymentStatus !== "held" ? (
                      <Link href={`/queue/${o.id}/invoice`} className={buttonClasses("primary", "sm")}>
                        {ACTIONS.generate_invoice.label} <ArrowRight />
                      </Link>
                    ) : isFinance && o.stage === "awaiting_payment" && statusOf(o).key !== "awaiting_payment" && o.paymentStatus !== "held" ? (
                      <Button size="sm" rightIcon={<ArrowRight />} onClick={() => setClearingId(o.id)}>
                        {ACTIONS.clear_payment.label}
                      </Button>
                    ) : isFinance && o.stage === "awaiting_payment" && o.paymentStatus === "held" ? (
                      <Button size="sm" onClick={() => setResuming(o)}>
                        {ACTIONS.resume_payment.label}
                      </Button>
                    ) : isFinance && o.stage === "awaiting_payment" ? (
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="secondary" onClick={() => setHolding(o)}>
                          Put on hold
                        </Button>
                        <Button size="sm" variant="success" onClick={() => openPay(o)}>
                          Record payment
                        </Button>
                      </div>
                    ) : (
                      // Admin (read-only oversight): the PO / invoice's own details page.
                      <Link href={`/invoices/${o.id}`} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-600 hover:text-brand-700">
                        View <ArrowRight className="size-3.5" />
                      </Link>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </TableCard>

      {paying && db && (
        <RecordPaymentModal
          db={db}
          order={paying}
          open={!!payingId}
          onClose={() => setPayingId(null)}
          run={(a, id, payload) => run(a, id, payload)}
          onRecorded={() => {
            setPayingId(null);
          }}
        />
      )}

      {clearing && (
        <ClearPaymentModal
          db={db}
          order={clearing}
          open={!!clearingId}
          onClose={() => setClearingId(null)}
          run={(a, id, payload) => run(a, id, payload)}
          onCleared={(r) => {
            toast.success(...clearToast(clearing.id, r));
            setClearingId(null);
          }}
        />
      )}

      <ActionFlow
        open={!!resuming}
        onClose={() => setResuming(null)}
        title="Resume payment"
        description={resuming ? `${resuming.billing?.po?.number ?? resuming.id} · ${resuming.customer.name} · ${money(resuming.invoice?.balance ?? total(resuming))} outstanding` : undefined}
        icon={<ReceiptText />}
        reviewLabel="Resume payment"
        copy={resuming ? stepCopy("resume_payment", resuming) : null}
        onConfirm={confirmResume}
      >
        <p className="text-[13.5px] text-ink-700">The hold is lifted and the PO is back in Awaiting payment, ready to record the payment.</p>
      </ActionFlow>

      <ActionFlow
        open={!!holding}
        onClose={() => {
          setHolding(null);
          setHoldReason("");
        }}
        title="Put payment on hold"
        description={holding ? `${holding.id} · ${holding.customer.name} · ${money(holding.invoice?.balance ?? total(holding))}` : undefined}
        icon={<ReceiptText />}
        reviewLabel="Put on hold"
        reviewVariant="danger"
        reviewDisabled={!holdReason.trim()}
        copy={holding ? stepCopy("hold_payment", holding, { reason: holdReason }) : null}
        onConfirm={confirmHold}
      >
        <Field label="Reason" required hint="Recorded in the audit trail with your name and the time. Resume the payment once it is sorted out.">
          <Textarea value={holdReason} onChange={(e) => setHoldReason(e.target.value)} placeholder="e.g. Payment received short" />
        </Field>
      </ActionFlow>
    </>
  );
}
