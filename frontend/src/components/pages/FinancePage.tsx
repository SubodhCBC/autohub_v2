"use client";

import { PaymentReview } from "@/components/domain/PaymentReview";
import { ActionFlow } from "@/components/domain/ActionFlow";
import { stepCopy } from "@/components/domain/stepCopy";
import { NoAccess } from "./NoAccess";
import { can } from "@/domain/permissions";
import { ACTIONS, statusOf } from "@/domain/workflow";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { ArrowRight, CircleCheck, CircleDollarSign, CirclePause, Download, ReceiptText } from "lucide-react";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Button, buttonClasses, Field, Textarea } from "@/components/ui/FormControls";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/domain/badges";
import { unpaidValue, vehicleName } from "@/domain/selectors";
import { downloadCsv } from "@/lib/csv";
import { money, moneyCompact, moneyExact, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order } from "@/types/domain";

type Filter = "awaiting" | "held" | "cleared";
type Run = ReturnType<typeof useWorkspace>["run"];

const total = (o: Order) => o.invoice?.total ?? o.charges.reduce((s, c) => s + c.amount, 0);

export function FinancePage() {
  const { db, user, run } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "finance.view")) return <NoAccess />;
  return <FinanceView db={db} user={user} run={run} />;
}

function FinanceView({ db, user, run }: { db: Database; user: SessionUser; run: Run }) {
  const live = useRecentlyChanged();
  const [filter, setFilter] = useState<Filter>("awaiting");
  const [q, setQ] = useState("");
  const [holding, setHolding] = useState<Order | null>(null);
  const [paying, setPaying] = useState<Order | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const [payNote, setPayNote] = useState("");
  const [holdReason, setHoldReason] = useState("");
  const [resuming, setResuming] = useState<Order | null>(null);

  // Payment steps are workflow actions — the same table the order page uses.
  const isFinance = ACTIONS.record_payment.roles.includes(user.role);
  const groups: Record<Filter, Order[]> = {
    // With Finance and not on hold: invoice to raise, payment to record, or payment to clear.
    awaiting: db.orders.filter((o) => o.stage === "awaiting_payment" && o.paymentStatus !== "held"),
    held: db.orders.filter((o) => o.paymentStatus === "held"),
    cleared: db.orders.filter((o) => o.paymentStatus === "cleared"),
  };
  const sum = (list: Order[]) => list.reduce((s, o) => s + (o.invoice?.balance ?? total(o)), 0);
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

  function openPay(o: Order) {
    setPaying(o);
    setPayAmount(String(o.invoice?.balance ?? ""));
    setPayRef("");
    setPayNote("");
  }

  // Each step runs review → confirm → done (ActionFlow); the success screen replaces the toast.
  const confirmPay = () => !!paying && run("record_payment", paying.id, { amount: Number(payAmount), reference: payRef.trim(), reason: payNote.trim() || undefined });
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
          <Button variant="secondary" leftIcon={<Download />} onClick={exportCsv}>
            Export CSV
          </Button>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Awaiting payment" value={groups.awaiting.length} icon={<ReceiptText />} tone="neutral" />
        <StatCard label="Unpaid" value={moneyCompact(unpaidValue(db))} icon={<CircleDollarSign />} tone="amber" />
        <StatCard label="On hold" value={moneyCompact(sum(groups.held))} icon={<CirclePause />} tone="brand" />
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
              { value: "awaiting", label: "Awaiting payment", count: groups.awaiting.length },
              { value: "held", label: "Payment on hold", count: groups.held.length },
              { value: "cleared", label: "Payment cleared", count: groups.cleared.length },
            ]}
          />
        }
        toolbar={
          <>
            <TableSearch value={q} onChange={setQ} placeholder="Search PO, invoice, customer, order…" />
          </>
        }
        footer={<Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="POs" />}
      >
        {paged.items.length === 0 ? (
          <EmptyState icon={<ReceiptText />} title="Nothing to show" description="No POs in this view." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>PO / invoice</TH>
                <TH>Customer</TH>
                <TH>Order</TH>
                <TH align="right">Total</TH>
                <TH align="right">Balance</TH>
                <TH>Status</TH>
                <TH align="right">{isFinance ? "Action" : "Updated"}</TH>
              </tr>
            </THead>
            <TBody>
              {paged.items.map((o) => (
                <TR key={o.id} highlight={live.has(o.id)}>
                  <TD>
                    <p className="font-medium text-ink-800">{o.billing?.po?.number ?? o.invoice?.instructionId}</p>
                    <p className="text-caption">{o.invoice?.invoiceNo ?? "Invoice not generated yet"}</p>
                  </TD>
                  <TD>
                    <p className="text-ink-700">{o.customer.name}</p>
                    <p className="text-caption">{o.customer.type === "dealer" ? "Dealer" : "Private"} · {o.customer.region}</p>
                  </TD>
                  <TD>
                    <Link href={`/orders/${o.id}`} className="font-medium whitespace-nowrap text-ink-800 hover:text-brand-600">
                      {o.id}
                    </Link>
                    <p className="text-caption">{vehicleName(o)}</p>
                  </TD>
                  <TD align="right" className="font-medium text-ink-800">
                    {moneyExact(total(o))}
                  </TD>
                  <TD align="right">{moneyExact(o.invoice?.balance ?? total(o))}</TD>
                  <TD><StatusBadge order={o} /></TD>
                  <TD align="right">
                    {isFinance && o.stage === "awaiting_payment" && statusOf(o).key !== "awaiting_payment" && o.paymentStatus !== "held" ? (
                      <Link href={`/queue/${o.id}/${statusOf(o).key === "invoice_pending" ? "invoice" : "clear"}`} className={buttonClasses("primary", "sm")}>
                        {statusOf(o).key === "invoice_pending" ? ACTIONS.generate_invoice.label : ACTIONS.clear_payment.label} <ArrowRight />
                      </Link>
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
                      <span className="text-caption">{relative(o.updatedAt)}</span>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </TableCard>

      <ActionFlow
        open={!!paying}
        onClose={() => setPaying(null)}
        title="Record payment"
        size="xl"
        description={paying ? `${paying.billing?.po?.number ?? paying.id} · ${paying.customer.name}` : undefined}
        icon={<ReceiptText />}
        reviewLabel="Record payment"
        reviewVariant="success"
        reviewDisabled={!(Number(payAmount) > 0) || Number(payAmount) > (paying?.invoice?.balance ?? 0) + 0.005 || !payRef.trim()}
        copy={paying ? stepCopy("record_payment", paying, { amount: Number(payAmount) || 0, reference: payRef }) : null}
        onConfirm={confirmPay}
      >
        {paying && <PaymentReview db={db} order={paying} amount={payAmount} reference={payRef} onAmount={setPayAmount} onReference={setPayRef} note={payNote} onNote={setPayNote} />}
      </ActionFlow>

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
