"use client";

import { BulkImagesButton, CreateOrderButton } from "@/components/domain/CreateOrderChooser";
import { can } from "@/domain/permissions";
import { useRecentlyChanged } from "@/store/live";
import { useEffect, useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { usePortalRouter } from "@/hooks/usePortal";
import { useSearchParams } from "next/navigation";
import { ArrowRight, CircleCheck, Inbox, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch, EntriesLabel } from "@/components/layout/PageSection";
import { Badge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { DatasetSwitch, SampleDataButton } from "@/components/layout/DatasetSwitch";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/domain/badges";
import { VehicleThumb } from "@/components/domain/VehicleThumb";
import { NoAccess } from "./NoAccess";
import { queueFor, queueGroupSort, type QueueGroup } from "@/domain/queue";
import { STATUS, statusOf } from "@/domain/workflow";
import { createdOf, vehicleName } from "@/domain/selectors";
import { PeopleCells, PeopleHeads } from "@/components/domain/PeopleCells";
import { money } from "@/lib/format";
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
    const found = g.orders.filter((o) => !term || [o.id, o.customer.name, o.vehicle.vin, vehicleName(o), o.billing?.po?.number ?? "", o.invoice?.invoiceNo ?? ""].some((v) => v.toLowerCase().includes(term)));
    // Latest first — by when the order reached this stage, the same order in every portal
    // (Awaiting Checker matches the Checker's Pending approvals; Finance's queues match the Employee's).
    return [...found].sort(queueGroupSort(db, user.role, g.id));
  }, [db, g, q, user.role]);
  const paged = usePaged(rows);
  const firstRun = db.orders.length === 0;
  // Price & PO: everything is the employee's own draft/pricing work, so it skips Status and Value (not priced yet).
  const isPoQueue = g.id === "po";
  // Orders here stopped by an open blocking exception (domain/queue) — listed, but not actionable.
  const blockedIds = useMemo(() => new Set(g.blocked.map((o) => o.id)), [g]);
  // Employee › Awaiting payment / Awaiting Checker / Ready for release and Finance › Generate
  // invoice, Awaiting payment: shows which stage it is at instead of Status and Value
  // (both stay on the order page's card). Every group shows Created by · Requested by · Updated by · Created at · Requested at.
  const isStageQueue = (user.role === "employee" && ["payment", "checker", "ready"].includes(g.id)) || (user.role === "finance" && ["invoice", "payment"].includes(g.id));
  const showStatus = !isPoQueue && !isStageQueue;
  const showValue = !isPoQueue && !isStageQueue;

  return (
    <>
      <PageIntro
        title={g.label}
        actions={
          <>
            <DatasetSwitch />
            <BulkImagesButton />
            <CreateOrderButton />
          </>
        }
      />

      <TableCard
        // No status pills here: the sidebar groups already split the queue.
        toolbar={
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            {/* One plain label instead of filter pills — the sidebar groups already split the queue. */}
            <EntriesLabel count={rows.length} />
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
          user.role === "finance" ? (
            <EmptyState
              icon={<Inbox />}
              title="Nothing has reached Finance yet"
              description="Orders land here once an employee generates their PO — ready to invoice, record payment and clear."
            />
          ) : (
            <EmptyState
              icon={<Inbox />}
              title="Your work queue is empty"
              description="Create your first order — it waits here for pricing and the PO, and comes back to you when it's ready for release."
              action={
                <>
                  <CreateOrderButton />
                  <BulkImagesButton />
                  <SampleDataButton size="md" />
                </>
              }
            />
          )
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
                {showStatus && <TH>Status</TH>}
                {showValue && <TH align="right">Value</TH>}
                <PeopleHeads />
                <TH align="right" />
              </tr>
            </THead>
            <TBody>
              {paged.items.map((o) => {
                const yours = mine(o);
                const total = o.invoice?.total ?? o.charges.reduce((s, c) => s + c.amount, 0);
                return (
                  <TR key={o.id} interactive highlight={live.has(o.id)} onClick={() => router.push(`/queue/${o.id}`)} className={cn("group", !yours && "opacity-75")}>
                    <TD className="whitespace-nowrap">
                      <p className="text-[15px] font-semibold tracking-[-0.01em] whitespace-nowrap text-ink-900 group-hover:text-brand-700">{o.id}</p>
                      {(o.source === "import" || blockedIds.has(o.id)) && (
                        <div className="mt-1 flex flex-wrap items-center gap-1">
                          {o.source === "import" && <Badge variant="neutral">Import</Badge>}
                          {/* Stopped by an exception: still listed, but not work you can take on. */}
                          {blockedIds.has(o.id) && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[10.5px] font-semibold text-red-700 ring-1 ring-red-200 ring-inset">
                              <ShieldAlert className="size-3" />
                              Blocked
                            </span>
                          )}
                        </div>
                      )}
                    </TD>
                    <TD>
                      <div className="flex items-center gap-3 whitespace-nowrap">
                        <VehicleThumb order={o} className="h-9 w-12 shrink-0 rounded-lg" />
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
                        <StatusBadge order={o} />
                        {/* Same tag as the Checker's Pending approvals: put on hold, back with you to fix and resubmit. */}
                        {o.stage === "clearance_hold" && (
                          <span className="mt-1 block w-fit rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700 ring-1 ring-amber-200 ring-inset">On hold · back with you</span>
                        )}
                      </TD>
                    )}
                    {showStatus && (
                    <TD>
                      <div className="space-y-1.5">
                        <StatusBadge order={o} />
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
                    <PeopleCells db={db} created={createdOf(o)} />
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
