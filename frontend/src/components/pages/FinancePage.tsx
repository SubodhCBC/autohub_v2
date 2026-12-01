"use client";

import { PaymentFields } from "@/components/domain/OrderPanels";
import { NoAccess } from "./NoAccess";
import { can } from "@/domain/permissions";
import { ACTIONS, billingOf } from "@/domain/workflow";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { CircleCheck, CircleDollarSign, CirclePause, Download, FileText, ReceiptText } from "lucide-react";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Button, Field, Input, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { PaymentBadge } from "@/components/domain/badges";
import { vehicleName } from "@/domain/selectors";
import { downloadCsv } from "@/lib/csv";
import { money, moneyCompact, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order } from "@/types/domain";

type Filter = "to_invoice" | "awaiting" | "held" | "cleared";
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
  const [filter, setFilter] = useState<Filter>("to_invoice");
  const [q, setQ] = useState("");
  const [posting, setPosting] = useState<Order | null>(null);
  const [invoiceNo, setInvoiceNo] = useState("");
  const [holding, setHolding] = useState<Order | null>(null);
  const [paying, setPaying] = useState<Order | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payRef, setPayRef] = useState("");
  const [holdReason, setHoldReason] = useState("");

  // Invoice and payment steps are workflow actions — the same table the order page uses.
  const isFinance = ACTIONS.post_invoice.roles.includes(user.role);
  const groups: Record<Filter, Order[]> = {
    to_invoice: db.orders.filter((o) => o.stage === "invoice_requested"),
    awaiting: db.orders.filter((o) => o.paymentStatus === "awaiting"),
    held: db.orders.filter((o) => o.paymentStatus === "held"),
    cleared: db.orders.filter((o) => o.paymentStatus === "cleared"),
  };
  const sum = (list: Order[]) => list.reduce((s, o) => s + (o.invoice?.balance ?? total(o)), 0);
  const now = useNow();
  const cleared30 = groups.cleared.filter((o) => now - Date.parse(o.updatedAt) < 30 * 86_400_000);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return groups[filter]
      .filter((o) =>
        !term
          ? true
          : [o.id, o.customer.name, o.invoice?.invoiceNo, o.invoice?.instructionId, vehicleName(o)].some((v) => v?.toLowerCase().includes(term)),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, filter, q]);
  const paged = usePaged(rows);

  function openPost(o: Order) {
    setPosting(o);
    setInvoiceNo(`INV-${Number(o.id.slice(3)) + 40000}`);
  }

  function confirmPost() {
    if (posting && run("post_invoice", posting.id, { invoiceNo: invoiceNo.trim() }, "Invoice recorded")) setPosting(null);
  }

  function openPay(o: Order) {
    setPaying(o);
    setPayAmount(String(o.invoice?.balance ?? ""));
    setPayRef("");
  }

  function confirmPay() {
    if (paying && run("record_payment", paying.id, { amount: Number(payAmount), reference: payRef.trim() }, "Payment recorded")) setPaying(null);
  }

  function confirmHold() {
    if (holding && run("hold_payment", holding.id, { reason: holdReason.trim() }, "Payment on hold")) {
      setHolding(null);
      setHoldReason("");
    }
  }

  function exportCsv() {
    downloadCsv(`autohub-invoices-${filter}.csv`, [
      ["Order", "Instruction", "Ledger invoice", "Customer", "Vehicle", "Total (NZD)", "Balance (NZD)", "Payment status"],
      ...rows.map((o) => [o.id, o.invoice?.instructionId, o.invoice?.invoiceNo, o.customer.name, vehicleName(o), total(o), o.invoice?.balance ?? total(o), o.paymentStatus]),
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
        <StatCard label="To invoice" value={moneyCompact(sum(groups.to_invoice))} icon={<FileText />} tone="neutral" />
        <StatCard label="Unpaid" value={moneyCompact(sum(groups.awaiting))} icon={<CircleDollarSign />} tone="amber" />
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
              { value: "to_invoice", label: "To invoice", count: groups.to_invoice.length },
              { value: "awaiting", label: "Unpaid", count: groups.awaiting.length },
              { value: "held", label: "On hold", count: groups.held.length },
              { value: "cleared", label: "Paid", count: groups.cleared.length },
            ]}
          />
        }
        toolbar={
          <>
            <TableSearch value={q} onChange={setQ} placeholder="Search invoice, customer, order…" />
          </>
        }
        footer={<Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="invoices" />}
      >
        {paged.items.length === 0 ? (
          <EmptyState icon={<ReceiptText />} title="Nothing to show" description="No invoices in this view." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Invoice</TH>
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
                    <p className="font-medium text-ink-800">{o.invoice?.invoiceNo ?? "Not yet posted"}</p>
                    <p className="text-caption">{o.invoice?.instructionId}</p>
                  </TD>
                  <TD>
                    <p className="text-ink-700">{o.customer.name}</p>
                    <p className="text-caption">{o.customer.type === "dealer" ? "Dealer" : "Private"} · {o.customer.region}</p>
                  </TD>
                  <TD>
                    <Link href={`/orders/${o.id}`} className="font-medium text-ink-800 hover:text-brand-600">
                      {o.id}
                    </Link>
                    <p className="text-caption">{vehicleName(o)}</p>
                  </TD>
                  <TD align="right" className="font-medium text-ink-800">
                    {money(total(o))}
                  </TD>
                  <TD align="right">{money(o.invoice?.balance ?? total(o))}</TD>
                  <TD><PaymentBadge status={o.paymentStatus} /></TD>
                  <TD align="right">
                    {isFinance && o.stage === "invoice_requested" ? (
                      <Button size="sm" onClick={() => openPost(o)}>
                        Create invoice
                      </Button>
                    ) : isFinance && o.stage === "invoiced" ? (
                      <div className="flex justify-end gap-2">
                        {o.paymentStatus !== "held" && (
                          <Button size="sm" variant="secondary" onClick={() => setHolding(o)}>
                            Put on hold
                          </Button>
                        )}
                        <Button size="sm" variant="success" onClick={() => openPay(o)}>
                          Record payment
                        </Button>
                      </div>
                    ) : isFinance && o.stage === "paid" && billingOf(o).status === "po_approved" ? (
                      <Button size="sm" onClick={() => run("clear_for_dispatch", o.id, undefined, "Ready for release — the team is notified")}>
                        {ACTIONS.clear_for_dispatch.label}
                      </Button>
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

      <Modal
        open={!!posting}
        onClose={() => setPosting(null)}
        title="Record ledger invoice"
        description={posting ? `${posting.invoice?.instructionId} · ${posting.customer.name} · ${money(total(posting))}` : undefined}
        icon={<ReceiptText />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPosting(null)}>
              Cancel
            </Button>
            <Button onClick={confirmPost} disabled={!invoiceNo.trim()}>
              Create invoice
            </Button>
          </>
        }
      >
        <Field label="Interim ledger invoice number" required hint="Entered after the invoice is posted in the interim ledger. Used for daily reconciliation.">
          <Input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
        </Field>
      </Modal>

      <Modal
        open={!!paying}
        onClose={() => setPaying(null)}
        title="Record payment"
        description={paying ? `${paying.invoice?.invoiceNo ?? paying.id} · ${paying.customer.name}` : undefined}
        icon={<ReceiptText />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setPaying(null)}>
              Cancel
            </Button>
            <Button
              variant="success"
              onClick={confirmPay}
              disabled={!(Number(payAmount) > 0) || Number(payAmount) > (paying?.invoice?.balance ?? 0) + 0.005 || !payRef.trim()}
            >
              Record payment
            </Button>
          </>
        }
      >
        {paying && <PaymentFields balance={paying.invoice?.balance ?? 0} amount={payAmount} reference={payRef} onAmount={setPayAmount} onReference={setPayRef} />}
      </Modal>

      <Modal
        open={!!holding}
        onClose={() => setHolding(null)}
        title="Place payment on hold"
        description={holding ? `${holding.id} · ${holding.customer.name} · ${money(holding.invoice?.balance ?? total(holding))}` : undefined}
        icon={<ReceiptText />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setHolding(null)}>
              Cancel
            </Button>
            <Button variant="danger" onClick={confirmHold} disabled={!holdReason.trim()}>
              Place on hold
            </Button>
          </>
        }
      >
        <Field label="Reason" required hint="Recorded in the audit trail with your name and the time. A held payment blocks release.">
          <Textarea value={holdReason} onChange={(e) => setHoldReason(e.target.value)} placeholder="e.g. Payment received short" />
        </Field>
      </Modal>
    </>
  );
}
