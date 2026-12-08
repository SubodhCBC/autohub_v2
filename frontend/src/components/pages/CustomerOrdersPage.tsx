"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { CarFront, CircleCheck, Clock3, Ship, Truck } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { useNow, usePaged, useWorkspace } from "@/hooks/useWorkspace";
import { useRecentlyChanged } from "@/store/live";
import { EntriesLabel, PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatCard } from "@/components/dashboard/StatCard";
import { Pagination } from "@/components/ui/Pagination";
import { liveRowHighlight, Table, TBody, TD, TH, THead } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { usePortalRouter } from "@/hooks/usePortal";
import { customerStage, ordersForCustomer } from "@/domain/customers";
import { VehicleThumb } from "@/components/domain/VehicleThumb";
import { statusOf } from "@/domain/workflow";
import { vehicleName } from "@/domain/selectors";
import { date, moneyExact } from "@/lib/format";
import { NoAccess } from "./NoAccess";

/**
 * Customer portal › My orders — every vehicle Autohub has on order for this buyer, and how
 * far each one has got. The list comes from `ordersForCustomer`, which matches on the email
 * they sign in with, so another buyer's order can never appear here.
 *
 * Same furniture as the staff Orders page (stat cards, TableCard, search, paging) so the two
 * portals read as one product; the content is the buyer's half of it — no queues, no prices
 * before they are invoiced, no internal stages.
 */
export function CustomerOrdersPage() {
  const { db, user } = useWorkspace();
  const router = usePortalRouter();
  const live = useRecentlyChanged();
  const now = useNow();
  const [q, setQ] = useState("");

  const orders = useMemo(() => (db && user ? ordersForCustomer(db, user.email) : []), [db, user]);
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return orders;
    return orders.filter((o) => [o.id, vehicleName(o), o.vehicle.vin, o.voyage.vessel].some((v) => v.toLowerCase().includes(term)));
  }, [orders, q]);
  const paged = usePaged(rows);

  if (!db || !user) return null;
  if (user.role !== "customer") return <NoAccess />;

  const released = orders.filter((o) => o.stage === "released");
  const arriving = orders.filter((o) => o.stage !== "released" && !!o.voyage.eta && Date.parse(o.voyage.eta) > now).length;

  return (
    <>
      <PageIntro title="My orders" />

      <div className="mb-5 grid grid-cols-2 gap-4 sm:grid-cols-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <StatCard label="Orders with Autohub" value={orders.length - released.length} icon={<CarFront />} tone="brand" />
        <StatCard label="On the water" value={arriving} icon={<Ship />} tone="neutral" />
        <StatCard label="Released to you" value={released.length} icon={<Truck />} tone="sage" />
      </div>

      <TableCard
        toolbar={
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <EntriesLabel count={rows.length} />
            <TableSearch
              value={q}
              onChange={(v) => {
                setQ(v);
                paged.setPage(1);
              }}
              placeholder="Search order, vehicle, chassis…"
            />
          </div>
        }
        footer={orders.length === 0 ? undefined : <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="orders" />}
      >
        {orders.length === 0 ? (
          <EmptyState icon={<CarFront />} title="No orders yet" description="Your vehicles will show up here as soon as Autohub places an order for you." />
        ) : paged.items.length === 0 ? (
          <EmptyState icon={<CarFront />} title="No orders found" description="No orders match your search." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Order</TH>
                <TH>Vehicle</TH>
                <TH>Shipping</TH>
                <TH>Stage</TH>
                <TH>Invoice</TH>
              </tr>
            </THead>
            <TBody>
              {paged.items.map((o, i) => {
                const stage = customerStage(statusOf(o).key);
                const inv = o.invoice;
                const paid = o.paymentStatus === "cleared";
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
                      <p className="text-caption">{date(o.createdAt)}</p>
                    </TD>
                    <TD>
                      <div className="flex items-center gap-3">
                        {/* The buyer's own car, in progress or released — a photo reads faster than a chassis number. */}
                        <VehicleThumb order={o} className="h-11 w-[4.25rem]" />
                        <div className="min-w-0 whitespace-nowrap">
                          <p className="truncate font-medium text-ink-800">{vehicleName(o)}</p>
                          <p className="truncate font-mono text-[11px] tracking-tight text-ink-400">{o.vehicle.vin}</p>
                        </div>
                      </div>
                    </TD>
                    <TD className="whitespace-nowrap">
                      <p className="text-ink-700">{o.voyage.vessel.replace("MV ", "")}</p>
                      <p className="text-caption">{o.voyage.arrivedAt ? `Landed ${o.voyage.destinationPort}` : `${o.voyage.destinationPort} · ETA ${date(o.voyage.eta)}`}</p>
                    </TD>
                    <TD>
                      <Badge variant={stage.tone === "success" ? "success" : stage.tone === "warning" ? "warning" : stage.tone === "violet" ? "violet" : stage.tone === "info" ? "info" : "neutral"} dot>
                        {stage.label}
                      </Badge>
                    </TD>
                    <TD className="whitespace-nowrap">
                      {inv?.invoiceNo ? (
                        <>
                          <p className="font-medium text-ink-800 tabular-nums">{moneyExact(inv.total)}</p>
                          <p className={cn("text-[12px] font-medium", paid ? "text-sage-700" : "text-amber-700")}>
                            {paid ? (
                              <span className="inline-flex items-center gap-1">
                                <CircleCheck className="size-3.5" /> Paid
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1">
                                <Clock3 className="size-3.5" /> Due {inv.dueAt ? date(inv.dueAt) : "on receipt"}
                              </span>
                            )}
                          </p>
                        </>
                      ) : (
                        <p className="text-ink-400">Not invoiced yet</p>
                      )}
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
