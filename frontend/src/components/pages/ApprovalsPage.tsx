"use client";

import { NoAccess } from "./NoAccess";
import { can } from "@/domain/permissions";
import { useRecentlyChanged } from "@/store/live";
import { useEffect, useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { usePortalRouter } from "@/hooks/usePortal";
import { useSearchParams } from "next/navigation";
import { ArrowRight, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch, EntriesLabel } from "@/components/layout/PageSection";
import { DatasetSwitch, SampleDataButton } from "@/components/layout/DatasetSwitch";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { CheckerRequestBadge } from "@/components/domain/badges";
import { VehicleThumb } from "@/components/domain/VehicleThumb";
import { statusOf } from "@/domain/workflow";
import { checkerApprovalGroups, currentTab, ORDER_TABS, type ApprovalGroup, type ApprovalGroupId } from "@/domain/queue";
import { userName, vehicleName } from "@/domain/selectors";
import { PeopleCells, PeopleHeads, PersonCell, TimeCell, type PeopleColumns } from "@/components/domain/PeopleCells";
import type { SessionUser } from "@/types/auth";
import type { Approval, Database, Order } from "@/types/domain";

/** Created by / Created at: the row itself — who asked for it, and when. */
function approvalPeople(a: Approval): PeopleColumns {
  return { created: { by: a.requestedBy, at: a.requestedAt } };
}

export function ApprovalsPage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "approvals.view")) return <NoAccess />;
  return <ApprovalsView db={db} user={user} />;
}

/**
 * Approvals — the Checker's work queue, one page per group (sidebar › Approvals ›
 * Pending approvals · Approved). /approvals on its own opens Pending approvals.
 * Counts come from the same `approvalGroups` the sidebar uses, so both move live the
 * moment a request is raised or decided — in any tab or browser.
 * Decisions are taken on the request's page (/approvals/AH-…), like the queue's steps.
 */
function ApprovalsView({ db, user }: { db: Database; user: SessionUser }) {
  const router = usePortalRouter();
  const groups = useMemo(() => checkerApprovalGroups(db), [db]);
  const groupId = useSearchParams().get("group");
  const group = groups.find((g) => g.id === groupId);
  const fallback: ApprovalGroupId = "pending";
  useEffect(() => {
    if (!group) router.replace(`/approvals?group=${fallback}`);
  }, [group, fallback, router]);
  if (!group) return null;
  // Remount per group so search and paging start fresh.
  return <GroupTable key={group.id} db={db} user={user} group={group} />;
}

function GroupTable({ db, user, group: g }: { db: Database; user: SessionUser; group: ApprovalGroup }) {
  const router = usePortalRouter();
  const live = useRecentlyChanged();
  const [q, setQ] = useState("");
  // The request page shows the order's latest request; an older one (e.g. the High Risk check
  // before a Release approval) opens the order's record instead of the newer request.
  const hrefOf = (a: Approval) =>
    db.approvals.some((b) => b.orderId === a.orderId && b.id !== a.id && b.requestedAt > a.requestedAt) ? `/orders/${a.orderId}` : `/approvals/${a.orderId}`;
  const orderOf = (id: string) => db.orders.find((o) => o.id === id);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return g.approvals;
    return g.approvals.filter((a) => {
      const o = db.orders.find((x) => x.id === a.orderId);
      return [a.orderId, o?.customer.name, o && vehicleName(o), o?.vehicle.vin, userName(db, a.requestedBy)].some((v) => v?.toLowerCase().includes(term));
    });
  }, [db, g, q]);
  const paged = usePaged(rows);
  // Approved: who raised and who approved it, and where the vehicle is now.
  const approvedView = g.id === "approved";
  /** The order's lifecycle step now (Order · Pricing & PO · Payment · Release request · Clearance · Release), status as caption. */
  const stageOf = (o: Order) => {
    const st = statusOf(o);
    return (
      <div className="whitespace-nowrap">
        <Badge variant={o.stage === "released" ? "success" : "info"} dot>
          {ORDER_TABS[currentTab(ORDER_TABS, o)].label}
        </Badge>
        <p className="text-caption mt-1">{st.label}</p>
      </div>
    );
  };

  return (
    <>
      <PageIntro title={g.title} actions={<DatasetSwitch />} />

      <TableCard
        toolbar={
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            {/* One plain label instead of filter pills — the sidebar groups already split Approvals. */}
            <EntriesLabel count={rows.length} />
            <TableSearch
              value={q}
              onChange={(v) => {
                setQ(v);
                paged.setPage(1);
              }}
              placeholder="Search order, chassis, customer, requester…"
            />
          </div>
        }
        footer={rows.length === 0 ? undefined : <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="requests" />}
      >
        {rows.length === 0 ? (
          db.approvals.length === 0 && !q ? (
          <EmptyState
            icon={<ShieldCheck />}
            title="No clearance requests yet"
            description="Highest-risk vehicles come here for a risk check before their PO, and for release clearance once payment is cleared."
            action={<SampleDataButton size="md" />}
          />
        ) : (
          <EmptyState icon={<ShieldCheck />} title={q ? "No requests found" : "All clear"} description={q ? "No requests match your search." : g.hint} />
        )
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Order</TH>
                <TH>Clearance type</TH>
                {approvedView ? (
                  <>
                    <TH>Raised by</TH>
                    <TH>Approved by</TH>
                    <TH>Approved at</TH>
                    <TH>Stage</TH>
                  </>
                ) : (
                  <PeopleHeads />
                )}
                <TH align="right" />
              </tr>
            </THead>
            <TBody>
              {paged.items.map((a) => {
                const o = orderOf(a.orderId);
                const waiting = a.status === "pending";
                return (
                  <TR key={a.id} interactive highlight={live.has(a.orderId)} onClick={() => router.push(hrefOf(a))} className={cn("group", !waiting && "opacity-90")}>
                    <TD>
                      <div className="flex items-center gap-3">
                        {o && <VehicleThumb order={o} className="h-9 w-12 shrink-0 rounded-lg" />}
                        <div className="min-w-0">
                          <p className="font-medium whitespace-nowrap text-ink-800 group-hover:text-brand-700">{a.orderId}</p>
                          <p className="text-caption truncate">{o ? `${vehicleName(o)} · ${o.customer.name}` : ""}</p>
                        </div>
                      </div>
                    </TD>
                    <TD>
                      {/* The Checker's stage — same pill as the dashboard's "Needs your action". */}
                      <CheckerRequestBadge kind={a.kind} />
                      {!waiting && o?.stage === "clearance_hold" && (
                        <span className="mt-1 block w-fit rounded-full bg-amber-50 px-2 py-0.5 text-[10.5px] font-semibold text-amber-700 ring-1 ring-amber-200 ring-inset">On hold · waiting for resubmit</span>
                      )}
                    </TD>
                    {approvedView ? (
                      <>
                        <PersonCell db={db} id={a.requestedBy} />
                        <PersonCell db={db} id={a.decidedBy} sub={a.decidedBy === user.id ? "You" : undefined} />
                        <TimeCell at={a.decidedAt} />
                        <TD>{o ? stageOf(o) : <span className="text-ink-300">—</span>}</TD>
                      </>
                    ) : (
                      <PeopleCells db={db} {...approvalPeople(a)} />
                    )}
                    <TD align="right">
                      <Link
                        href={hrefOf(a)}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[13px] font-medium whitespace-nowrap text-brand-600 hover:text-brand-700"
                      >
                        {waiting ? "Review" : "View"} <ArrowRight className="size-3.5" />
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
