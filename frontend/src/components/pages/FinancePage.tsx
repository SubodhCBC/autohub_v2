"use client";

import { RecordPaymentModal } from "@/components/domain/RecordPaymentModal";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { toast } from "@/components/ui/Toast";
import { NoAccess } from "./NoAccess";
import { can, PermissionError } from "@/domain/permissions";
import { ACTIONS, statusOf, WorkflowError } from "@/domain/workflow";
import { removeBillingEntry } from "@/store/db";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { usePortalRouter } from "@/hooks/usePortal";
import { cn } from "@/lib/cn";
import { ArrowRight, CircleCheck, CircleDollarSign, Download, ReceiptText, Trash2 } from "lucide-react";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { DatasetSwitch, SampleDataButton } from "@/components/layout/DatasetSwitch";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Button, buttonClasses } from "@/components/ui/FormControls";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/domain/badges";
import { createdOf, unpaidValue, vehicleName } from "@/domain/selectors";
import { latestInStage } from "@/domain/queue";
import { PeopleCells, PeopleHeads, TimeCell } from "@/components/domain/PeopleCells";
import { downloadCsv } from "@/lib/csv";
import { moneyCompact, moneyExact } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order } from "@/types/domain";

type Filter = "invoice" | "awaiting" | "cleared";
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

  // Payment steps are workflow actions — the same table the order page uses.
  const isFinance = ACTIONS.record_payment.roles.includes(user.role);
  const canDelete = can(user.role, "finance.delete");
  const [deleting, setDeleting] = useState<Order | null>(null);
  // The same groups as Finance's work queue (domain/queue): Generate invoice · Awaiting payment
  // (on-hold POs included, as in the queue, sidebar and dashboards), then cleared. Recording a
  // payment clears it, so there is no "paid but not cleared" group in between.
  const groups: Record<Filter, Order[]> = {
    invoice: db.orders.filter((o) => statusOf(o).key === "invoice_pending"),
    awaiting: db.orders.filter((o) => ["awaiting_payment", "payment_hold", "payment_received"].includes(statusOf(o).key)),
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
      // Latest first, by when the order reached this stage — the same order as the work queues.
      .sort(latestInStage(db));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, filter, q]);
  const paged = usePaged(rows);

  // Record payment: one extra-large window over the list.
  const [payingId, setPayingId] = useState<string | null>(null);
  const paying = payingId ? db?.orders.find((x) => x.id === payingId) : undefined;
  const openPay = (o: Order) => setPayingId(o.id);

  // Each step runs review → confirm → done (ActionFlow); the success screen replaces the toast.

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
                <TH align="right">{isFinance || canDelete ? "Action" : ""}</TH>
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
                  <TD align="right" onClick={(e) => e.stopPropagation()}>
                    {isFinance && o.stage === "awaiting_payment" && statusOf(o).key === "invoice_pending" && o.paymentStatus !== "held" ? (
                      <Link href={`/queue/${o.id}/invoice`} className={buttonClasses("primary", "sm")}>
                        {ACTIONS.generate_invoice.label} <ArrowRight />
                      </Link>
                    ) : isFinance && o.stage === "awaiting_payment" ? (
                      <div className="flex justify-end gap-2">
                        <Button size="sm" variant="success" onClick={() => openPay(o)}>
                          Record payment
                        </Button>
                      </div>
                    ) : (
                      // Admin oversight: view details or remove invoice/PO entry.
                      <div className="flex items-center justify-end gap-2">
                        <Link href={`/invoices/${o.id}`} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-600 hover:text-brand-700">
                          View <ArrowRight className="size-3.5" />
                        </Link>
                        {canDelete && (
                          <Button
                            size="sm"
                            variant="ghost"
                            leftIcon={<Trash2 />}
                            aria-label={`Delete ${o.invoice ? `invoice ${o.invoice.invoiceNo ?? o.id}` : `PO ${o.billing?.po?.number ?? o.id}`}`}
                            onClick={() => setDeleting(o)}
                            className="text-red-600 hover:bg-red-50 hover:text-red-700"
                          >
                            Delete
                          </Button>
                        )}
                      </div>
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

      {deleting && (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onYes={() => {
            try {
              const res = removeBillingEntry({ id: user.id, role: user.role }, deleting.id);
              toast.success(res.kind === "invoice" ? "Invoice deleted" : "Purchase order deleted", res.ref);
              setDeleting(null);
            } catch (e) {
              toast.error("Couldn't delete entry", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
            }
          }}
          icon={<Trash2 />}
          tone="danger"
          title={deleting.invoice ? `Delete invoice ${deleting.invoice.invoiceNo ?? deleting.billing?.po?.number ?? deleting.id}?` : `Delete purchase order ${deleting.billing?.po?.number ?? deleting.id}?`}
          body={
            deleting.invoice
              ? "This permanently removes the invoice and any recorded payments, returning the PO to un-invoiced status."
              : "This removes the purchase order from Invoices & payments and returns the order to Pricing & PO."
          }
          facts={[
            { label: deleting.invoice ? "Invoice" : "PO", value: deleting.invoice?.invoiceNo ?? deleting.billing?.po?.number ?? "—", mono: true },
            { label: "Order", value: `${deleting.id} · ${vehicleName(deleting)}` },
            { label: "Customer", value: deleting.customer.name },
            { label: "Total", value: moneyExact(total(deleting)) },
          ]}
          yesLabel={deleting.invoice ? "Delete invoice" : "Delete PO"}
        />
      )}

    </>
  );
}
