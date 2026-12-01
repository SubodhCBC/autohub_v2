"use client";

import { can } from "@/domain/permissions";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { useSearchParams } from "next/navigation";
import { usePortalRouter } from "@/hooks/usePortal";
import { motion } from "framer-motion";
import { CarFront, ClipboardList, Download, FileWarning, Plus, Ship, Truck, X, FileUp } from "lucide-react";
import { cn } from "@/lib/cn";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { liveRowHighlight, Table, TBody, TD, TH, THead } from "@/components/ui/Table";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button, Select, buttonClasses } from "@/components/ui/FormControls";
import { EmptyState } from "@/components/ui/EmptyState";
import { FirstRunState } from "@/components/ui/FirstRunState";
import { PaymentBadge, StatusBadge } from "@/components/domain/badges";
import { OrderProgress, ownerText } from "@/components/domain/OrderProgress";
import { inPhase, PHASES, type Phase } from "@/domain/orders";
import { blockingExceptions, stageMeta, statusOf } from "@/domain/workflow";
import { isActive, unpaidValue, userName, vehicleName, deliveredAt } from "@/domain/selectors";
import { downloadCsv } from "@/lib/csv";
import { date, moneyCompact, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, OrderStage } from "@/types/domain";

type Filter = "all" | "attention" | "cancelled" | Phase;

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
  const stageParam = params.get("stage") as OrderStage | null;

  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState(params.get("q") ?? "");
  const [port, setPort] = useState("");

  const blockedIds = useMemo(
    () => new Set(db.exceptions.filter((e) => e.status === "open" && e.blocking).map((e) => e.orderId)),
    [db],
  );
  const ports = useMemo(() => [...new Set(db.orders.map((o) => o.voyage.destinationPort))].sort(), [db]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return [...db.orders]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .filter((o) => (stageParam ? o.stage === stageParam : true))
      .filter((o) =>
        filter === "all" ? true : filter === "attention" ? !o.cancelled && (blockedIds.has(o.id) || o.paymentStatus === "held") : filter === "cancelled" ? !!o.cancelled : inPhase(o, filter),
      )
      .filter((o) => !port || o.voyage.destinationPort === port)
      .filter(
        (o) =>
          !term ||
          [o.id, o.customer.name, o.vehicle.vin, vehicleName(o), o.voyage.vessel, o.invoice?.invoiceNo].some((v) => v?.toLowerCase().includes(term)),
      );
  }, [db, filter, q, port, stageParam, blockedIds]);
  const paged = usePaged(rows);

  const count = (f: Filter) =>
    f === "all"
      ? db.orders.length
      : f === "attention"
        ? db.orders.filter((o) => !o.cancelled && (blockedIds.has(o.id) || o.paymentStatus === "held")).length
        : f === "cancelled"
          ? db.orders.filter((o) => !!o.cancelled).length
          : db.orders.filter((o) => inPhase(o, f)).length;

  const active = db.orders.filter(isActive);
  const atSea = active.filter((o) => !o.voyage.arrivedAt).length;
  const delivered7 = db.orders.filter((o) => {
    const at = deliveredAt(o);
    return !!at && now - Date.parse(at) < 7 * 86_400_000;
  }).length;
  const canCapture = can(user.role, "orders.capture");
  // Day one: nothing captured yet.
  const firstRun = db.orders.length === 0;

  function exportCsv() {
    downloadCsv("autohub-orders.csv", [
      ["Order", "Created", "Status", "With", "Customer", "Vehicle", "Chassis / VIN", "Vessel", "Voyage", "Destination", "ETA", "Payment", "Reconciled"],
      ...rows.map((o) => [o.id, o.createdAt, statusOf(o).label, ownerText(o), o.customer.name, vehicleName(o), o.vehicle.vin, o.voyage.vessel, o.voyage.voyageNo, o.voyage.destinationPort, o.voyage.eta, o.paymentStatus, o.reconciled ? "Yes" : "No"]),
    ]);
  }

  return (
    <>
      <PageIntro
        title="Orders"
        actions={
          <>
            <Button variant="secondary" leftIcon={<Download />} onClick={exportCsv}>
              Export CSV
            </Button>
            {can(user.role, "orders.import") && (
              <Link href="/orders/import" className={buttonClasses("secondary", "md")}>
                <FileUp /> Bulk upload
              </Link>
            )}
            {canCapture && (
              <Link href="/orders/new" className={buttonClasses("primary", "md")}>
                <Plus /> Create order
              </Link>
            )}
          </>
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Active orders" value={active.length} icon={<ClipboardList />} tone="neutral" />
        <StatCard label="Vehicles at sea" value={atSea} icon={<Ship />} tone="neutral" />
        <StatCard label="Unpaid value" value={moneyCompact(unpaidValue(db))} icon={<FileWarning />} tone="brand" />
        <StatCard label="Delivered · 7 days" value={delivered7} icon={<Truck />} tone="sage" />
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
              { value: "all", label: "All", count: count("all") },
              { value: "attention", label: "Needs attention", count: count("attention") },
              ...PHASES.map((p) => ({ value: p.id, label: p.label, count: count(p.id) })),
              { value: "cancelled", label: "Cancelled", count: count("cancelled") },
            ]}
          />
        }
        toolbar={
          <div className="flex w-full flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-2 empty:hidden">
              {stageParam && (
                <button
                  onClick={() => router.replace("/orders")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-brand-50 px-3 text-[12px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset hover:bg-brand-100"
                >
                  Stage: {stageMeta(stageParam).label}
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <div className="flex flex-col gap-2 sm:flex-row lg:ml-auto">
              <Select
                aria-label="Destination port"
                className="h-9 rounded-full text-[13px] sm:w-40"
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
          <FirstRunState
            icon={<CarFront />}
            title="No orders yet"
            description="Every vehicle import lives here — from capture through validation, pricing and release to delivery. Add one by hand or upload a batch."
            points={["Chassis & vehicle", "Vessel & voyage", "Customer", "Charges & payment"]}
            actions={
              <>
                {canCapture && (
                  <Link href="/orders/new" className={buttonClasses("primary", "md")}>
                    <Plus /> Create first order
                  </Link>
                )}
                {can(user.role, "orders.import") && (
                  <Link href="/orders/import" className={buttonClasses("secondary", "md")}>
                    <FileUp /> Bulk upload CSV
                  </Link>
                )}
              </>
            }
          />
        ) : paged.items.length === 0 ? (
          <EmptyState icon={<CarFront />} title="No orders found" description="Try a different filter or search term." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Order</TH>
                <TH>Vehicle</TH>
                <TH>Customer</TH>
                <TH className="hidden 2xl:table-cell">Voyage</TH>
                <TH>Progress</TH>
                <TH>Payment</TH>
                <TH>Owner</TH>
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
                      <Link href={`/orders/${o.id}`} className="font-medium tracking-[-0.005em] text-ink-800 group-hover:text-brand-700" onClick={(e) => e.stopPropagation()}>
                        {o.id}
                      </Link>
                      <p className="text-caption mt-0.5 flex items-center gap-1.5">
                        {relative(o.createdAt)}
                        {o.source === "import" && <Badge variant="neutral">Import</Badge>}
                      </p>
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
                      <div className="space-y-1.5">
                        <StatusBadge order={o} />
                        <OrderProgress order={o} blocked={blocked} />
                      </div>
                    </TD>
                    <TD>
                      <PaymentBadge status={o.paymentStatus} />
                      {blocked && <p className={cn("mt-1 text-[11.5px] font-medium text-red-600")}>Blocked</p>}
                    </TD>
                    <TD>
                      <div className="flex items-center gap-2" title={userName(db, o.ownerId)}>
                        <Avatar name={userName(db, o.ownerId)} size="sm" />
                        <span className="hidden text-[13px] text-ink-700 2xl:inline">{userName(db, o.ownerId).split(" ")[0]}</span>
                      </div>
                    </TD>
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
