"use client";

import { CreateOrderButton } from "@/components/domain/CreateOrderChooser";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { useSearchParams } from "next/navigation";
import { usePortalRouter } from "@/hooks/usePortal";
import { motion } from "framer-motion";
import { CarFront, CircleDollarSign, ClipboardList, Clock3, Download, FileWarning, Hourglass, Truck, UserPlus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { liveRowHighlight, Table, TBody, TD, TH, THead } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses, Select } from "@/components/ui/FormControls";
import { DatasetSwitch, SampleDataButton } from "@/components/layout/DatasetSwitch";
import { EmptyState } from "@/components/ui/EmptyState";
import { PaymentBadge, StatusBadge } from "@/components/domain/badges";
import { ownerText } from "@/components/domain/OrderProgress";
import { blockingExceptions, STAGE_INDEX, stageMeta, STATUS, STATUS_ORDER, statusOf, type StatusKey } from "@/domain/workflow";
import { createdOf, isActive, isProcurementOrder, unpaidValue, vehicleName, releasedAt } from "@/domain/selectors";
import { PeopleCells, PeopleHeads } from "@/components/domain/PeopleCells";
import { ORDER_TABS, ordersPageTabs, queueFor, queueStageLabel } from "@/domain/queue";
import { downloadCsv } from "@/lib/csv";
import { date, moneyCompact } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order, OrderStage } from "@/types/domain";

type Filter = string;

/** The register's step tabs: the order lifecycle (Pricing & PO · Payment · Release request · Clearance · Release). */
const LIFECYCLE_TABS = ORDER_TABS.filter((t) => t.statuses.length);
const inLifecycle = (o: Order, id: string) => !!LIFECYCLE_TABS.find((t) => t.id === id)?.statuses.includes(statusOf(o).key);

/** Blocked by an exception, or on hold (payment or clearance). */
function needsAttention(o: Order, blockedIds: Set<string>) {
  const k = statusOf(o).key;
  return blockedIds.has(o.id) || k === "payment_hold" || k === "clearance_hold";
}

export function OrdersPage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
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
  const [status, setStatus] = useState<StatusKey | "">("");

  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [port, setPort] = useState("");

  // Employee and Finance: the orders in their work-queue groups plus finished ones, filtered by
  // those groups (see ordersPageTabs). Other roles: procurement orders only. Admin: the full register.
  const pageTabs = useMemo(() => ordersPageTabs(user.role), [user.role]);
  const tabOf = (o: Order) => pageTabs?.find((t) => t.statuses.includes(statusOf(o).key));
  const employeeView = !!pageTabs;
  const procurementOnly = user.role !== "admin" && !employeeView;
  const orders = useMemo(
    () => (pageTabs ? db.orders.filter((o) => pageTabs.some((t) => t.statuses.includes(statusOf(o).key))) : procurementOnly ? db.orders.filter(isProcurementOrder) : db.orders),
    [db, procurementOnly, pageTabs],
  );

  // Stage names follow the viewer's own work queue (e.g. Employee: "Awaiting payment").
  const queueGroups = useMemo(() => queueFor(db, user.role), [db, user.role]);

  const blockedIds = useMemo(
    () => new Set(db.exceptions.filter((e) => e.status === "open" && e.blocking).map((e) => e.orderId)),
    [db],
  );
  const ports = useMemo(() => [...new Set(orders.map((o) => o.voyage.destinationPort))].sort(), [orders]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return [...orders]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .filter((o) => (stageParam ? o.stage === stageParam : true))
      .filter((o) =>
        filter === "all" ? true : filter === "attention" ? needsAttention(o, blockedIds) : employeeView ? tabOf(o)?.id === filter : inLifecycle(o, filter),
      )
      .filter((o) => !status || statusOf(o).key === status)
      .filter((o) => !port || o.voyage.destinationPort === port)
      .filter(
        (o) =>
          !term ||
          [o.id, o.customer.name, o.vehicle.vin, vehicleName(o), o.voyage.vessel, o.invoice?.invoiceNo].some((v) => v?.toLowerCase().includes(term)),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orders, filter, q, port, status, stageParam, blockedIds, employeeView, pageTabs]);
  const paged = usePaged(rows);

  const count = (f: Filter) =>
    f === "all"
      ? orders.length
      : f === "attention"
        ? orders.filter((o) => needsAttention(o, blockedIds)).length
        : employeeView
          ? orders.filter((o) => tabOf(o)?.id === f).length
          : orders.filter((o) => inLifecycle(o, f)).length;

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

  return (
    <>
      <PageIntro
        title={
          user.role === "admin" ? (
            // Admin oversees orders: it can open and read every order, but takes no action on them.
            <span className="inline-flex items-center gap-3">
              Orders
              <span className="rounded-full bg-slate-100 px-2.5 py-1 align-middle font-sans text-[12px] font-semibold tracking-normal text-ink-600 ring-1 ring-slate-200 ring-inset">View only</span>
            </span>
          ) : (
            "Orders"
          )
        }
        actions={
          <>
            <DatasetSwitch />
            <Button variant="secondary" leftIcon={<Download />} onClick={exportCsv}>
              Export CSV
            </Button>
            <CreateOrderButton />
          </>
        }
      />

      {/* Finance, employee and procurement views have four cards; the overview (Admin) has three. */}
      <div className={cn("mb-5 grid gap-4", user.role === "finance" || employeeView || procurementOnly ? "grid-cols-2 lg:grid-cols-4" : "grid-cols-2 sm:grid-cols-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1")}>
        {user.role === "finance" ? (
          <>
            <StatCard label="Generate invoice" value={count("invoice")} icon={<ClipboardList />} tone="brand" />
            <StatCard label="Awaiting payment" value={count("payment")} icon={<Clock3 />} tone="neutral" />
            <StatCard label="Payment Completed" value={count("clear")} icon={<CircleDollarSign />} tone="neutral" />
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
            <div className="flex min-w-0 flex-wrap items-center gap-2 empty:hidden">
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
                    { value: "all" as Filter, label: "All", count: count("all") },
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
                    { value: "all" as Filter, label: "All steps", count: count("all") },
                    { value: "attention" as Filter, label: "Needs attention", count: count("attention") },
                    ...LIFECYCLE_TABS.map((t) => ({ value: t.id as Filter, label: t.label, count: count(t.id) })),
                  ]}
                />
              )}
              {!procurementOnly && !employeeView && <Select
                aria-label="Status"
                className="h-9 rounded-lg border-slate-200 text-[13px] shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-slate-300 sm:w-48"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value as StatusKey | "");
                  paged.setPage(1);
                }}
                options={[{ label: "All statuses", value: "" }, ...STATUS_ORDER.map((k) => ({ label: STATUS[k].label, value: k }))]}
              />}
              <Select
                aria-label="Destination port"
                className="h-9 rounded-lg border-slate-200 text-[13px] shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-slate-300 sm:w-40"
                value={port}
                onChange={(e) => {
                  setPort(e.target.value);
                  paged.setPage(1);
                }}
                options={[{ label: "All ports", value: "" }, ...ports.map((p) => ({ label: p, value: p }))]}
              />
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
            title={procurementOnly ? "No procurement orders yet" : user.role === "finance" ? "No orders with Finance yet" : "No active orders yet"}
            description={
              procurementOnly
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
                  <CreateOrderButton />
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
                <TH>Vehicle</TH>
                <TH>Customer</TH>
                <TH className="hidden 2xl:table-cell">Voyage</TH>
                <TH>Stage</TH>
                <TH>Payment</TH>
                <PeopleHeads />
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
                    <TD>
                      <div className="flex items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-ink-500 ring-1 ring-slate-200/80 ring-inset">
                          <CarFront className="size-4" />
                        </span>
                        <div className="min-w-0 whitespace-nowrap">
                          <p className="truncate font-medium text-ink-800">{vehicleName(o)}</p>
                          <p className="truncate font-mono text-[11px] tracking-tight text-ink-400">{o.vehicle.vin}</p>
                        </div>
                      </div>
                    </TD>
                    <TD className="max-w-[200px]">
                      <p className="truncate text-ink-700">{o.customer.name}</p>
                      <p className="text-caption truncate">
                        {o.customer.type === "dealer" ? "Dealer" : "Private"} · {o.customer.region}
                      </p>
                    </TD>
                    <TD className="hidden whitespace-nowrap 2xl:table-cell">
                      <p className="text-ink-700">{o.voyage.vessel.replace("MV ", "")}</p>
                      <p className="text-caption">
                        {o.voyage.originPort} → {o.voyage.destinationPort} · {o.voyage.arrivedAt ? "landed" : `ETA ${date(o.voyage.eta)}`}
                      </p>
                    </TD>
                    <TD>
                      <StatusBadge order={o} label={queueStageLabel(queueGroups, o)} />
                    </TD>
                    <TD>
                      <PaymentBadge status={o.paymentStatus} />
                      {blocked && <p className={cn("mt-1 text-[11.5px] font-medium text-red-600")}>Blocked</p>}
                    </TD>
                    <PeopleCells db={db} created={createdOf(o)} />
                  </motion.tr>
                );
              })}
            </TBody>
          </Table>
        )}
      </TableCard>
    </>
  );
}
