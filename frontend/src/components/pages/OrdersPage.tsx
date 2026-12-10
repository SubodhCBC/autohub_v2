"use client";

import { BulkImagesButton, CreateOrderButton } from "@/components/domain/CreateOrderChooser";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { useSearchParams } from "next/navigation";
import { usePortalRouter } from "@/hooks/usePortal";
import { motion } from "framer-motion";
import { BadgeCheck, CarFront, CircleDollarSign, ClipboardList, Clock3, Download, FileWarning, Hourglass, Trash2, Truck, UserPlus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { EntriesLabel, PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { liveRowHighlight, Table, TBody, TD, TH, THead } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/FormControls";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { toast } from "@/components/ui/Toast";
import { DatasetSwitch, SampleDataButton } from "@/components/layout/DatasetSwitch";
import { EmptyState } from "@/components/ui/EmptyState";
import { PaymentBadge, StatusBadge } from "@/components/domain/badges";
import { ownerText } from "@/components/domain/OrderProgress";
import { can, PermissionError } from "@/domain/permissions";
import { removeOrder } from "@/store/db";
import { blockingExceptions, FILTER_STATUSES, STAGE_INDEX, stageMeta, STATUS, statusOf, WorkflowError } from "@/domain/workflow";
import { createdOf, isActive, isProcurementOrder, unpaidValue, vehicleName, releasedAt } from "@/domain/selectors";
import { VehicleThumb } from "@/components/domain/VehicleThumb";
import { PeopleCells, PeopleHeads } from "@/components/domain/PeopleCells";
import { ordersPageTabs, queueFor, withCheckerIds } from "@/domain/queue";
import { showsColumn, type OrderColumnId } from "@/domain/orderView";
import { CustomerOrdersPage } from "./CustomerOrdersPage";
import { downloadCsv } from "@/lib/csv";
import { date, moneyCompact, moneyExact } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order, OrderStage } from "@/types/domain";

type Filter = string;


export function OrdersPage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  // The buyer gets their own list — only the orders placed for them (domain/customers).
  if (user.role === "customer") return <CustomerOrdersPage />;
  return <OrdersView db={db} user={user} />;
}

function OrdersView({ db, user }: { db: Database; user: SessionUser }) {
  const params = useSearchParams();
  const router = usePortalRouter();
  const live = useRecentlyChanged();
  const now = useNow();
  // Ignore stage links from an older build (unknown stage ids).
  const rawStage = params.get("stage") as OrderStage | null;
  const stageParam = rawStage && rawStage in STAGE_INDEX ? rawStage : null;

  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [deleting, setDeleting] = useState<Order | null>(null);
  const canDelete = can(user.role, "orders.delete");

  // Employee and Finance: the orders in their work-queue groups plus finished ones, filtered by
  // those groups (see ordersPageTabs). Other roles: procurement orders only. Admin: the full register.
  const pageTabs = useMemo(() => ordersPageTabs(user.role), [user.role]);
  // Employee › Awaiting Checker is the same list as My work queue › Awaiting Checker and the Checker's
  // Pending approvals (`withCheckerIds`) — incl. a risk check before the PO and an order change on a paid order.
  const withChecker = useMemo(() => (user.role === "employee" ? withCheckerIds(db) : new Set<string>()), [db, user.role]);
  const tabOf = (o: Order) => (withChecker.has(o.id) ? pageTabs?.find((t) => t.id === "checker") : undefined) ?? pageTabs?.find((t) => t.statuses.includes(statusOf(o).key));
  // Checker › Order · Approved vehicles: a read-only list of the vehicles it has cleared, showing
  // where each one has got to — Cleared for release, then Released once the employee releases it.
  const checkerView = user.role === "checker";
  const employeeView = !!pageTabs && !checkerView;
  const procurementOnly = user.role !== "admin" && !pageTabs;
  const orders = useMemo(
    () => (pageTabs ? db.orders.filter((o) => !!tabOf(o)) : procurementOnly ? db.orders.filter(isProcurementOrder) : db.orders),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db, procurementOnly, pageTabs, withChecker],
  );
  // Approved by the Checker, still to be released — the half of the list the employee is working on.
  const awaitingRelease = checkerView ? orders.filter((o) => o.stage === "cleared") : [];

  // Stage names follow the viewer's own work queue (e.g. Employee: "Awaiting payment").
  const queueGroups = useMemo(() => queueFor(db, user.role), [db, user.role]);
  // Columns this role gets (domain/orderView): Finance trades the voyage for the money, the
  // Checker carries neither. Every role keeps the order number, so it isn't listed there.
  const col = (id: OrderColumnId) => showsColumn(user.role, id);

  const blockedIds = useMemo(
    () => new Set(db.exceptions.filter((e) => e.status === "open" && e.blocking).map((e) => e.orderId)),
    [db],
  );

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return [...orders]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .filter((o) => (stageParam ? o.stage === stageParam : true))
      // Admin: one Stage filter — the same stage names as the table's Stage column.
      .filter((o) => (filter === "all" ? true : employeeView ? tabOf(o)?.id === filter : statusOf(o).key === filter))
      .filter(
        (o) =>
          !term ||
          [o.id, o.customer.name, o.vehicle.vin, vehicleName(o), o.voyage.vessel, o.invoice?.invoiceNo].some((v) => v?.toLowerCase().includes(term)),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, filter, q, stageParam, employeeView, pageTabs]);
  const paged = usePaged(rows);

  const count = (f: Filter) =>
    f === "all" ? orders.length : employeeView ? orders.filter((o) => tabOf(o)?.id === f).length : orders.filter((o) => statusOf(o).key === f).length;

  const queueTotal = (id: string) => queueGroups.find((g) => g.id === id)?.orders.length ?? 0;
  const active = orders.filter(isActive);
  const releasedWithin = (days: number) =>
    orders.filter((o) => {
      const at = releasedAt(o);
      return !!at && now - Date.parse(at) < days * 86_400_000;
    }).length;
  const released7 = releasedWithin(7);
  const procuredValue = orders.reduce((s, o) => s + (o.invoice?.total ?? 0), 0);
  // Day one: nothing captured yet.
  const firstRun = orders.length === 0;

  function exportCsv() {
    downloadCsv("autohub-orders.csv", [
      ["Order", "Created", "Status", "With", "Customer", "Vehicle", "Chassis / VIN", "Vessel", "Voyage", "Destination", "ETA", "Payment", "Reconciled"],
      ...rows.map((o) => [o.id, o.createdAt, statusOf(o).label, ownerText(o), o.customer.name, vehicleName(o), o.vehicle.vin, o.voyage.vessel, o.voyage.voyageNo, o.voyage.destinationPort, o.voyage.eta, o.paymentStatus, o.reconciled ? "Yes" : "No"]),
    ]);
  }

  function confirmDelete() {
    if (!deleting) return;
    try {
      removeOrder({ id: user.id, role: user.role }, deleting.id);
      toast.success("Order deleted", `${deleting.id} · ${vehicleName(deleting)}`);
      setDeleting(null);
    } catch (e) {
      toast.error("Couldn't delete order", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
    }
  }

  return (
    <>
      <PageIntro
        title={checkerView ? "Approved vehicles" : "Orders"}
        actions={
          <>
            <DatasetSwitch />
            <Button variant="secondary" leftIcon={<Download />} onClick={exportCsv}>
              Export CSV
            </Button>
            <BulkImagesButton />
            <CreateOrderButton />
          </>
        }
      />

      {/* Finance, employee and procurement views have four cards; the overview (Admin) and the Checker have three. */}
      <div className={cn("mb-5 grid gap-4", user.role === "finance" || employeeView || procurementOnly ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2 sm:grid-cols-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1")}>
        {checkerView ? (
          <>
            <StatCard label="Approved vehicles" value={orders.length} icon={<BadgeCheck />} tone="brand" />
            <StatCard label="Awaiting release" value={awaitingRelease.length} icon={<ClipboardList />} tone="neutral" />
            <StatCard label="Released · 7 days" value={released7} icon={<Truck />} tone="sage" />
          </>
        ) : user.role === "finance" ? (
          <>
            <StatCard label="Generate invoice" value={count("invoice")} icon={<ClipboardList />} tone="brand" />
            <StatCard label="Awaiting payment" value={count("payment")} icon={<Clock3 />} tone="neutral" />
            <StatCard label="Payment cleared" value={orders.filter((o) => o.paymentStatus === "cleared").length} icon={<CircleDollarSign />} tone="neutral" />
            <StatCard label="Released · 7 days" value={released7} icon={<Truck />} tone="sage" />
          </>
        ) : employeeView ? (
          <>
            {/* Same groups as My work queue and the sidebar, so the numbers match everywhere. */}
            <StatCard label="Awaiting payment" value={queueTotal("payment")} icon={<Clock3 />} tone="neutral" />
            <StatCard label="Ready for release" value={queueTotal("ready")} icon={<CircleDollarSign />} tone="brand" />
            <StatCard label="Awaiting checker" value={queueTotal("checker")} icon={<Hourglass />} tone="neutral" />
            <StatCard label="Released · 7 days" value={released7} icon={<Truck />} tone="sage" />
          </>
        ) : procurementOnly ? (
          <>
            <StatCard label="Procurement orders" value={orders.length} icon={<ClipboardList />} tone="neutral" />
            <StatCard label="Released · 7 days" value={released7} icon={<Truck />} tone="sage" />
            <StatCard label="Released · 30 days" value={releasedWithin(30)} icon={<Truck />} tone="neutral" />
            <StatCard label="Procured value" value={moneyCompact(procuredValue)} icon={<FileWarning />} tone="brand" />
          </>
        ) : (
          <>
            <StatCard label="Active orders" value={active.length} icon={<ClipboardList />} tone="neutral" />
            <StatCard label="Awaiting Payment" value={moneyCompact(unpaidValue(db))} icon={<FileWarning />} tone="brand" />
            <StatCard label="Released · 7 days" value={released7} icon={<Truck />} tone="sage" />
          </>
        )}
      </div>

      <TableCard
        toolbar={
          <div className="flex w-full flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <EntriesLabel count={rows.length} />
              {stageParam && (
                <button
                  onClick={() => router.replace("/orders")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md bg-brand-50 px-2.5 text-[12px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset hover:bg-brand-100"
                >
                  Stage: {stageMeta(stageParam).label}
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row lg:ml-auto">
              {/* Released orders have no further steps, so the step filter only makes sense on the full register. */}
              {employeeView && (
                <StatusTabs
                  value={filter}
                  onChange={(v) => {
                    setFilter(v);
                    paged.setPage(1);
                  }}
                  items={[
                    { value: "all" as Filter, label: "All stages", count: count("all") },
                    ...(pageTabs ?? []).map((t) => ({ value: t.id as Filter, label: t.label, count: count(t.id) })),
                  ]}
                />
              )}
              {!procurementOnly && !employeeView && (
                <StatusTabs
                  value={filter}
                  onChange={(v) => {
                    setFilter(v);
                    paged.setPage(1);
                  }}
                  items={[
                    { value: "all" as Filter, label: "All stages", count: count("all") },
                    ...FILTER_STATUSES.map((k) => ({ value: k as Filter, label: STATUS[k].label, count: count(k) })),
                  ]}
                />
              )}
              <TableSearch
                value={q}
                onChange={(v) => {
                  setQ(v);
                  paged.setPage(1);
                }}
                placeholder="Search order, chassis, customer…"
              />
            </div>
          </div>
        }
        footer={firstRun ? undefined : <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="orders" />}
      >
        {firstRun ? (
          <EmptyState
            icon={<CarFront />}
            title={checkerView ? "No approved vehicles yet" : procurementOnly ? "No procurement orders yet" : user.role === "finance" ? "No orders with Finance yet" : "No active orders yet"}
            description={
              checkerView
                ? "Vehicles show up here once you approve their release clearance — with where each one has got to."
                : procurementOnly
                  ? "Orders show up here once their vehicle is released."
                  : user.role === "finance"
                    ? "Orders show up here once an employee sends the PO to Finance."
                    : employeeView
                      ? "Orders show up here once their PO is generated. Create an order to get started."
                      : "Orders your employees create or upload show up here, with their stage and payment."
            }
            action={
              <>
                {user.role === "employee" ? (
                  <>
                    <CreateOrderButton />
                    <BulkImagesButton />
                  </>
                ) : user.role === "admin" ? (
                  <Link href="/users" className={buttonClasses("primary", "md")}>
                    <UserPlus /> Invite your team
                  </Link>
                ) : null}
                <SampleDataButton size="md" />
              </>
            }
          />
        ) : paged.items.length === 0 ? (
          <EmptyState icon={<CarFront />} title="No orders found" description="No orders match your filter or search." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Order</TH>
                {col("vehicle") && <TH>Vehicle</TH>}
                {col("customer") && <TH>Customer</TH>}
                {col("voyage") && <TH className="hidden 2xl:table-cell">Voyage</TH>}
                {col("money") && <TH>Invoice</TH>}
                {col("stage") && <TH>Stage</TH>}
                {col("payment") && <TH>Payment</TH>}
                {col("people") && <PeopleHeads />}
                {canDelete && <TH align="right">Action</TH>}
              </tr>
            </THead>
            <TBody>
              {paged.items.map((o, i) => {
                const blocked = blockedIds.has(o.id) || blockingExceptions(db, o.id).length > 0;
                return (
                  <motion.tr
                    key={o.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.25, delay: i * 0.02 }}
                    onClick={() => router.push(`/orders/${o.id}`)}
                    className={cn("group cursor-pointer transition-[background-color,box-shadow] duration-700 hover:bg-slate-50/80", live.has(o.id) && liveRowHighlight)}
                  >
                    <TD className="whitespace-nowrap">
                      <Link href={`/orders/${o.id}`} className="font-medium tracking-[-0.005em] whitespace-nowrap text-ink-800 group-hover:text-brand-700" onClick={(e) => e.stopPropagation()}>
                        {o.id}
                      </Link>
                      {o.source === "import" && (
                        <p className="mt-0.5">
                          <Badge variant="neutral">Import</Badge>
                        </p>
                      )}
                    </TD>
                    {col("vehicle") && (
                      <TD>
                        <div className="flex items-center gap-3">
                          <VehicleThumb order={o} className="h-9 w-12 shrink-0 rounded-lg" />
                          <div className="min-w-0 whitespace-nowrap">
                            <p className="truncate font-medium text-ink-800">{vehicleName(o)}</p>
                            <p className="truncate font-mono text-[11px] tracking-tight text-ink-400">{o.vehicle.vin}</p>
                          </div>
                        </div>
                      </TD>
                    )}
                    {col("customer") && (
                      <TD className="max-w-[200px]">
                        <p className="truncate text-ink-700">{o.customer.name}</p>
                        <p className="text-caption truncate">
                          {o.customer.type === "dealer" ? "Dealer" : "Private"} · {o.customer.region}
                        </p>
                      </TD>
                    )}
                    {col("voyage") && (
                      <TD className="hidden whitespace-nowrap 2xl:table-cell">
                        <p className="text-ink-700">{o.voyage.vessel.replace("MV ", "")}</p>
                        <p className="text-caption">
                          {o.voyage.originPort} → {o.voyage.destinationPort} · {o.voyage.arrivedAt ? "landed" : `ETA ${date(o.voyage.eta)}`}
                        </p>
                      </TD>
                    )}
                    {/* What is billed and what is still owed — the PO amount until the invoice is raised. */}
                    {col("money") && (
                      <TD className="whitespace-nowrap">
                        {o.invoice?.invoiceNo ? (
                          <>
                            <p className="font-mono text-[12px] tracking-tight text-ink-700">{o.invoice.invoiceNo}</p>
                            <p className="text-[12.5px] font-medium text-ink-800 tabular-nums">
                              {moneyExact(o.invoice.total)}
                              {o.invoice.balance > 0.005 && <span className="font-normal text-amber-700"> · {moneyExact(o.invoice.balance)} due</span>}
                            </p>
                          </>
                        ) : o.billing?.po ? (
                          <>
                            <p className="font-mono text-[12px] tracking-tight text-ink-400">{o.billing.po.number}</p>
                            <p className="text-[12.5px] text-ink-500 tabular-nums">{moneyExact(o.billing.po.amount)} · PO</p>
                          </>
                        ) : (
                          <p className="text-ink-400">—</p>
                        )}
                      </TD>
                    )}
                    {col("stage") && (
                      <TD>
                        <StatusBadge order={o} />
                      </TD>
                    )}
                    {col("payment") && (
                      <TD>
                        <PaymentBadge status={o.paymentStatus} />
                        {blocked && <p className={cn("mt-1 text-[11.5px] font-medium text-red-600")}>Blocked</p>}
                      </TD>
                    )}
                    {col("people") && <PeopleCells db={db} created={createdOf(o)} />}
                    {canDelete && (
                      <TD align="right" onClick={(e) => e.stopPropagation()}>
                        <Button
                          size="sm"
                          variant="ghost"
                          leftIcon={<Trash2 />}
                          aria-label={`Delete order ${o.id}`}
                          onClick={() => setDeleting(o)}
                          className="text-red-600 hover:bg-red-50 hover:text-red-700"
                        >
                          Delete
                        </Button>
                      </TD>
                    )}
                  </motion.tr>
                );
              })}
            </TBody>
          </Table>
        )}
      </TableCard>

      {deleting && (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onYes={confirmDelete}
          icon={<Trash2 />}
          tone="danger"
          title={`Delete order ${deleting.id}?`}
          body="This permanently removes the order and its linked exceptions, approvals, billing records and notifications."
          facts={[
            { label: "Order", value: deleting.id, mono: true },
            { label: "Customer", value: deleting.customer.name },
            { label: "Vehicle", value: `${vehicleName(deleting)} · ${deleting.vehicle.vin}` },
            { label: "Stage", value: statusOf(deleting).label },
          ]}
          yesLabel="Delete order"
        />
      )}
    </>
  );
}
