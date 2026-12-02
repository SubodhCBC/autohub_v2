"use client";

import { CreateOrderButton } from "@/components/domain/CreateOrderChooser";
import { can } from "@/domain/permissions";
import { useRecentlyChanged } from "@/store/live";
import { useEffect, useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { usePortalRouter } from "@/hooks/usePortal";
import { useSearchParams } from "next/navigation";
import { ArrowRight, CarFront, CircleCheck, Inbox } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { DatasetSwitch } from "@/components/layout/DatasetSwitch";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/domain/badges";
import { OrderProgress, ownerText } from "@/components/domain/OrderProgress";
import { NoAccess } from "./NoAccess";
import { queueFor, type QueueGroup } from "@/domain/queue";
import { blockingExceptions, STATUS, statusOf } from "@/domain/workflow";
import { employeeIdOf, userName, vehicleName } from "@/domain/selectors";
import { Avatar } from "@/components/ui/Avatar";
import { dateTime, money, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order } from "@/types/domain";

export function WorkQueuePage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "queue.view")) return <NoAccess />;
  return <QueueView db={db} user={user} />;
}

/**
 * My work queue — one page per group (sidebar › My work queue › Price & PO,
 * Awaiting payment…). /queue on its own opens the first group with work.
 * Counts come from the same `queueFor` the sidebar uses, so the page's "All"
 * always matches the sidebar number, and both move live with every status change.
 */
function QueueView({ db, user }: { db: Database; user: SessionUser }) {
  const router = usePortalRouter();
  const groups = useMemo(() => queueFor(db, user.role), [db, user.role]);
  const groupId = useSearchParams().get("group");
  const group = groups.find((g) => g.id === groupId);
  const fallback = (groups.find((g) => g.actionable.length) ?? groups[0])?.id;
  useEffect(() => {
    if (!group && fallback) router.replace(`/queue?group=${fallback}`);
  }, [group, fallback, router]);
  if (!group) return null;
  // Remount per group so filters and paging start fresh.
  return <GroupTable key={group.id} db={db} user={user} group={group} />;
}

function GroupTable({ db, user, group: g }: { db: Database; user: SessionUser; group: QueueGroup }) {
  const router = usePortalRouter();
  const live = useRecentlyChanged();
  const [q, setQ] = useState("");
  const mine = (o: Order) => STATUS[statusOf(o).key].owner === user.role;

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const isMine = (o: Order) => STATUS[statusOf(o).key].owner === user.role;
    return g.orders
      .filter((o) => !term || [o.id, o.customer.name, o.vehicle.vin, vehicleName(o), o.billing?.po?.number ?? "", o.invoice?.invoiceNo ?? ""].some((v) => v.toLowerCase().includes(term)))
      // Your turn first, then in flow order, oldest waiting first.
      .sort((a, b) => Number(isMine(b)) - Number(isMine(a)) || g.statuses.indexOf(statusOf(a).key) - g.statuses.indexOf(statusOf(b).key) || a.updatedAt.localeCompare(b.updatedAt));
  }, [g, q, user.role]);
  const paged = usePaged(rows);
  const firstRun = db.orders.length === 0;
  // Price & PO: everything is the employee's own draft/pricing work, so instead of
  // Status and Value (not priced yet) it shows who created the order.
  const isPoQueue = g.id === "po";
  // Employee › Awaiting payment / Awaiting Checker / Ready for release and Finance › Generate invoice,
  // Awaiting payment, Payment Completed: shows which stage it is at, who created it and when — instead of Status and Value
  // (both stay on the order page's card).
  const isStageQueue = (user.role === "employee" && ["payment", "checker", "ready"].includes(g.id)) || (user.role === "finance" && ["invoice", "payment", "clear"].includes(g.id));
  const showCreatedBy = isPoQueue || isStageQueue;
  const showStatus = !isPoQueue && !isStageQueue;
  const showValue = !isPoQueue && !isStageQueue;

  return (
    <>
      <PageIntro
        title={g.label}
        actions={
          <>
            <DatasetSwitch />
            <CreateOrderButton />
          </>
        }
      />

      <TableCard
        // No status pills here: the sidebar groups already split the queue.
        toolbar={
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            {/* One plain label instead of filter pills — the sidebar groups already split the queue. */}
            <p className="inline-flex items-center gap-2 px-1 text-[13px] font-semibold text-ink-900">
              All entries
              <span className="min-w-5 rounded-md bg-slate-100 px-1.5 text-center text-[11px] leading-[18px] font-semibold text-ink-700 tabular-nums">
                {rows.length}
              </span>
            </p>
          <TableSearch
            value={q}
            onChange={(v) => {
              setQ(v);
              paged.setPage(1);
            }}
            placeholder="Search order, chassis, customer, PO, invoice…"
          />
          </div>
        }
        footer={firstRun || rows.length === 0 ? undefined : <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="orders" />}
      >
        {firstRun ? (
          <EmptyState icon={<Inbox />} title="Your queue is empty" description="New orders show up here." />
        ) : rows.length === 0 ? (
          <EmptyState icon={<CircleCheck />} title="All clear" description={q ? "Nothing matches your search." : g.hint} />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Order</TH>
                <TH>Vehicle</TH>
                <TH>Customer</TH>
                {isStageQueue && <TH>Stage</TH>}
                {showCreatedBy && <TH>Created by</TH>}
                {isStageQueue && <TH>Created at</TH>}
                {showStatus && <TH>Status</TH>}
                {showValue && <TH align="right">Value</TH>}
                <TH align="right" />
              </tr>
            </THead>
            <TBody>
              {paged.items.map((o) => {
                const blocked = blockingExceptions(db, o.id).length > 0;
                const yours = mine(o);
                const total = o.invoice?.total ?? o.charges.reduce((s, c) => s + c.amount, 0);
                return (
                  <TR key={o.id} interactive highlight={live.has(o.id)} onClick={() => router.push(`/queue/${o.id}`)} className={cn("group", !yours && "opacity-75")}>
                    <TD className="whitespace-nowrap">
                      <p className="text-[15px] font-semibold tracking-[-0.01em] whitespace-nowrap text-ink-900 group-hover:text-brand-700">{o.id}</p>
                      <p className="text-caption">waiting {relative(o.updatedAt).replace(" ago", "")}</p>
                    </TD>
                    <TD>
                      <div className="flex items-center gap-3 whitespace-nowrap">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-ink-500 ring-1 ring-slate-200/80 ring-inset">
                          <CarFront className="size-4" />
                        </span>
                        <div>
                          <p className="font-medium text-ink-800">{vehicleName(o)}</p>
                          <p className="font-mono text-[11px] tracking-tight text-ink-400">{o.vehicle.vin}</p>
                        </div>
                      </div>
                    </TD>
                    <TD className="max-w-[200px]">
                      <p className="truncate text-ink-700">{o.customer.name}</p>
                      <p className="text-caption truncate">{o.customer.region}</p>
                    </TD>
                    {isStageQueue && (
                      <TD>
                        <div className="space-y-1">
                          <StatusBadge order={o} />
                          <p className={cn("text-[11.5px]", blocked ? "font-medium text-red-600" : yours ? "font-medium text-brand-700" : "text-ink-400")}>
                            {blocked ? "Blocked by an exception" : yours ? "Your step" : ownerText(o)}
                          </p>
                        </div>
                      </TD>
                    )}
                    {showCreatedBy && (
                      <TD>
                        <div className="flex items-center gap-2.5 whitespace-nowrap">
                          <Avatar name={userName(db, o.ownerId)} size="sm" />
                          <div>
                            <p className="font-medium text-ink-800">{userName(db, o.ownerId)}</p>
                            <p className="font-mono text-[11px] tracking-tight text-ink-400">{employeeIdOf(db, o.ownerId) || "—"}</p>
                          </div>
                        </div>
                      </TD>
                    )}
                    {isStageQueue && (
                      <TD className="whitespace-nowrap">
                        <p className="text-ink-700">{dateTime(o.createdAt)}</p>
                        <p className="text-caption">{relative(o.createdAt)}</p>
                      </TD>
                    )}
                    {showStatus && (
                    <TD>
                      <div className="space-y-1.5">
                        <StatusBadge order={o} />
                        <OrderProgress order={o} blocked={blocked} />
                        <p className={cn("text-[11.5px]", blocked ? "font-medium text-red-600" : yours ? "font-medium text-brand-700" : "text-ink-400")}>
                          {blocked ? "Blocked by an exception" : yours ? "Your step" : ownerText(o)}
                        </p>
                      </div>
                    </TD>
                    )}
                    {showValue && (
                      <TD align="right" className="text-ink-800">
                        {total ? money(total) : "—"}
                        {o.stage === "awaiting_payment" && o.invoice?.invoiceNo && o.invoice.balance > 0.005 && o.invoice.balance < total - 0.005 && (
                          <p className="text-caption text-amber-700">{money(o.invoice.balance)} due</p>
                        )}
                      </TD>
                    )}
                    <TD align="right">
                      <Link
                        href={`/queue/${o.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-600 hover:text-brand-700"
                      >
                        {yours ? "Open" : "View"} <ArrowRight className="size-3.5" />
                      </Link>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </TableCard>
    </>
  );
}
