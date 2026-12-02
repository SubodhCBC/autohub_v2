"use client";

import { NoAccess } from "./NoAccess";
import { can } from "@/domain/permissions";
import { useRecentlyChanged } from "@/store/live";
import { useEffect, useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { usePortalRouter } from "@/hooks/usePortal";
import { useSearchParams } from "next/navigation";
import { ArrowRight, BadgeCheck, CircleCheck, Clock, ListChecks, ShieldCheck, Timer } from "lucide-react";
import { cn } from "@/lib/cn";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { DatasetSwitch } from "@/components/layout/DatasetSwitch";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { EmptyState } from "@/components/ui/EmptyState";
import { ApprovalKindBadge, PaymentBadge, StatusBadge } from "@/components/domain/badges";
import { blockingExceptions } from "@/domain/workflow";
import { approvalGroups, checkerApprovalGroups, type ApprovalGroup, type ApprovalGroupId } from "@/domain/queue";
import { employeeIdOf, userName, vehicleName } from "@/domain/selectors";
import { age, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Approval, Database } from "@/types/domain";

export function ApprovalsPage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "approvals.view")) return <NoAccess />;
  return <ApprovalsView db={db} user={user} />;
}

/**
 * Approvals — the checker's work queue, one page per group (sidebar › Approvals ›
 * All, Pending, Approved). /approvals on its own opens Pending when something
 * waits, else All. Counts come from the same `approvalGroups` the sidebar uses, so
 * both move live the moment a request is raised or decided — in any tab or browser.
 * Decisions are taken on the request's page (/approvals/AH-…), like the queue's steps.
 */
function ApprovalsView({ db, user }: { db: Database; user: SessionUser }) {
  const router = usePortalRouter();
  // The Checker has Pending approvals and Approved; Admin's overview keeps All too.
  const isChecker = can(user.role, "approvals.decide");
  const groups = useMemo(() => (isChecker ? checkerApprovalGroups(db) : approvalGroups(db)), [db, isChecker]);
  const groupId = useSearchParams().get("group");
  const group = groups.find((g) => g.id === groupId);
  const fallback: ApprovalGroupId = isChecker || groups.find((g) => g.id === "pending")?.pending ? "pending" : "all";
  useEffect(() => {
    if (!group) router.replace(`/approvals?group=${fallback}`);
  }, [group, fallback, router]);
  if (!group) return null;
  // Remount per group so search and paging start fresh.
  return <GroupTable key={group.id} db={db} user={user} group={group} groups={groups} />;
}

function GroupTable({ db, user, group: g, groups }: { db: Database; user: SessionUser; group: ApprovalGroup; groups: ApprovalGroup[] }) {
  const router = usePortalRouter();
  const live = useRecentlyChanged();
  const now = useNow();
  const [q, setQ] = useState("");
  const isChecker = can(user.role, "approvals.decide");
  // The checker works on the request's page; admin (read-only) opens the order.
  const hrefOf = (a: Approval) => (isChecker ? `/approvals/${a.orderId}` : `/orders/${a.orderId}`);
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
  // Pending: the order's stage and who asked, instead of the checks and the request status.
  const stageView = g.id === "pending";
  // Approved: no Checks column (the decision and who made it are what matter there).
  const showChecks = !stageView && g.id !== "approved";

  const decidedLabel = (a: Approval) =>
    a.kind === "stock_check"
      ? a.status === "approved"
        ? "Found"
        : "Not found"
      : a.kind === "inspection"
        ? a.status === "approved"
          ? "Passed"
          : "Failed"
        : a.status === "approved"
          ? "Approved"
          : a.kind === "release"
            ? "On hold"
            : "Returned";

  // Admin has no Approvals groups in the sidebar: oversight figures and a group switch here instead.
  const pending = groups.find((x) => x.id === "pending")?.approvals ?? [];
  const decided = db.approvals.filter((a) => a.decidedAt);
  const recent = decided.filter((a) => now - Date.parse(a.decidedAt!) < 30 * 86_400_000);
  const approvalRate = recent.length ? `${Math.round((recent.filter((a) => a.status === "approved").length / recent.length) * 100)}%` : "—";
  const avgHrs = decided.length
    ? (decided.reduce((s, a) => s + (Date.parse(a.decidedAt!) - Date.parse(a.requestedAt)), 0) / decided.length / 3_600_000).toFixed(1)
    : null;

  return (
    <>
      <PageIntro title={isChecker ? g.title : "Approvals"} actions={<DatasetSwitch />} />

      {!isChecker && (
        <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard label="Oldest waiting" value={pending.length ? age(Math.max(...pending.map((a) => now - Date.parse(a.requestedAt)))) : "—"} icon={<BadgeCheck />} tone="brand" />
          <StatCard label="Approval rate · 30 days" value={approvalRate} icon={<CircleCheck />} tone="sage" />
          <StatCard label="Decided · 7 days" value={decided.filter((a) => now - Date.parse(a.decidedAt!) < 7 * 86_400_000).length} icon={<ListChecks />} tone="neutral" />
          <StatCard label="Avg. decision time" value={avgHrs ? `${avgHrs}h` : "—"} icon={<Timer />} tone="neutral" />
        </div>
      )}

      <TableCard
        tabs={
          isChecker ? undefined : (
            <StatusTabs
              value={g.id}
              onChange={(v) => router.replace(`/approvals?group=${v}`)}
              items={groups.map((x) => ({ value: x.id, label: x.label, count: x.approvals.length }))}
            />
          )
        }
        toolbar={
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            {/* One plain label instead of filter pills — the sidebar groups already split Approvals. */}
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
              placeholder="Search order, chassis, customer, requester…"
            />
          </div>
        }
        footer={rows.length === 0 ? undefined : <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="requests" />}
      >
        {rows.length === 0 ? (
          <EmptyState icon={<ShieldCheck />} title="All clear" description={q ? "Nothing matches your search." : isChecker ? g.hint : g.id === "pending" ? "No requests waiting for the Checker's decision." : "Nothing here yet."} />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Request</TH>
                <TH>Order</TH>
                {stageView && <TH>Stage</TH>}
                <TH>Requested by</TH>
                {showChecks && <TH>Checks</TH>}
                {!stageView && <TH>Status</TH>}
                <TH align="right" />
              </tr>
            </THead>
            <TBody>
              {paged.items.map((a) => {
                const o = orderOf(a.orderId);
                const blockers = o ? blockingExceptions(db, o.id).length : 0;
                const waiting = a.status === "pending";
                const yours = waiting && isChecker;
                return (
                  <TR key={a.id} interactive highlight={live.has(a.orderId)} onClick={() => router.push(hrefOf(a))} className={cn("group", !waiting && "opacity-90")}>
                    <TD>
                      <ApprovalKindBadge kind={a.kind} />
                      <p className="text-caption mt-1.5 flex items-center gap-1">
                        <Clock className="size-3" /> {waiting ? `waiting ${relative(a.requestedAt).replace(" ago", "")}` : relative(a.requestedAt)}
                      </p>
                    </TD>
                    <TD>
                      <p className="font-medium whitespace-nowrap text-ink-800 group-hover:text-brand-700">{a.orderId}</p>
                      <p className="text-caption">{o ? `${vehicleName(o)} · ${o.customer.name}` : ""}</p>
                    </TD>
                    {stageView && (
                      <TD>
                        {o ? (
                          <div className="space-y-1">
                            <StatusBadge order={o} />
                            <p className={cn("text-[11.5px]", blockers > 0 ? "font-medium text-red-600" : yours ? "font-medium text-brand-700" : "text-ink-400")}>
                              {blockers > 0 ? `${blockers} blocking exception${blockers === 1 ? "" : "s"}` : yours ? "Your decision" : "With the Checker"}
                            </p>
                          </div>
                        ) : (
                          <span className="text-ink-300">—</span>
                        )}
                      </TD>
                    )}
                    <TD>
                      <div className="flex items-center gap-2.5 whitespace-nowrap">
                        <Avatar name={userName(db, a.requestedBy)} size="sm" />
                        <div>
                          <p className="font-medium text-ink-800">{userName(db, a.requestedBy)}</p>
                          <p className="font-mono text-[11px] tracking-tight text-ink-400">{employeeIdOf(db, a.requestedBy) || "—"}</p>
                        </div>
                      </div>
                    </TD>
                    {showChecks && (
                    <TD>
                      {a.kind === "release" && o ? (
                        <div className="max-w-[300px]">
                          <div className="flex flex-wrap gap-1.5">
                            <PaymentBadge status={o.paymentStatus} />
                            {blockers > 0 ? <Badge variant="danger">{blockers} blocking</Badge> : <Badge variant="success">No blockers</Badge>}
                          </div>
                          {a.status === "rejected" && a.reason && <p className="text-caption mt-1 line-clamp-2">On hold: {a.reason}</p>}
                          {a.requestNote && <p className="text-caption mt-1 line-clamp-2">{a.requestNote}</p>}
                        </div>
                      ) : (a.kind === "stock_check" || a.kind === "inspection") && o ? (
                        <div className="text-[12.5px] text-ink-600">
                          <span className="font-mono text-[12px] text-ink-700">{o.vehicle.vin}</span>
                          <p className="text-caption">
                            {o.voyage.vessel} · {o.voyage.arrivedAt ? `landed ${o.voyage.destinationPort}` : `ETA ${o.voyage.destinationPort}`}
                          </p>
                          {a.kind === "inspection" && <p className="text-caption">Marked highest risk</p>}
                          {a.reason && <p className="text-caption line-clamp-2">{a.reason}</p>}
                        </div>
                      ) : (
                        <ul className="max-w-[300px] space-y-0.5 text-[12.5px]">
                          {(a.changes ?? []).map((c) => (
                            <li key={c.field} className="truncate">
                              <span className="text-ink-500">{c.label}:</span> <span className="text-ink-400 line-through">{c.before || "—"}</span> → <span className="text-ink-800">{c.after || "—"}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </TD>
                    )}
                    {!stageView && (
                    <TD>
                      {waiting ? (
                        <div>
                          <Badge variant="warning" dot pulse>
                            Pending
                          </Badge>
                          <p className={cn("mt-1 text-[11.5px]", yours ? "font-medium text-brand-700" : "text-ink-400")}>{yours ? "Your decision" : "With the Checker"}</p>
                        </div>
                      ) : (
                        <div>
                          <Badge variant={a.status === "approved" ? "success" : "danger"} dot>
                            {decidedLabel(a)}
                          </Badge>
                          <p className="text-caption mt-1">
                            {a.decidedBy === user.id ? "by you" : `by ${userName(db, a.decidedBy!)}`}
                            {a.decidedAt ? ` · ${relative(a.decidedAt)}` : ""}
                          </p>
                        </div>
                      )}
                    </TD>
                    )}
                    <TD align="right">
                      <Link
                        href={hrefOf(a)}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[13px] font-medium whitespace-nowrap text-brand-600 hover:text-brand-700"
                      >
                        {yours ? "Review" : "View"} <ArrowRight className="size-3.5" />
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
