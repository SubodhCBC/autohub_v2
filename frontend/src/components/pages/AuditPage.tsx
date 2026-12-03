"use client";

import { can } from "@/domain/permissions";
import { actionLabel } from "@/domain/workflow";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { Download, Fingerprint, ScrollText } from "lucide-react";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { DatasetSwitch, SampleDataButton } from "@/components/layout/DatasetSwitch";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";

import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button, Select } from "@/components/ui/FormControls";
import { EmptyState } from "@/components/ui/EmptyState";
import { RoleBadge } from "@/components/domain/badges";
import { NoAccess } from "./NoAccess";
import { userName } from "@/domain/selectors";
import { downloadCsv } from "@/lib/csv";
import { dateTime, relative } from "@/lib/format";
import { ROLE_LABELS, type Role } from "@/types/auth";
import type { AuditEvent, Database } from "@/types/domain";

type Filter = Role | "system" | "all";
type Period = "today" | "7d" | "30d" | "all";

/** Shown by default: the last 7 days, so the page opens on recent work, not the whole history. */
const PERIODS: { value: Period; label: string; days: number }[] = [
  { value: "today", label: "Today", days: 1 },
  { value: "7d", label: "Last 7 days", days: 7 },
  { value: "30d", label: "Last 30 days", days: 30 },
  { value: "all", label: "All time", days: Infinity },
];

/** Short, stable fingerprint shown per event (the MVP stores a chained hash). */
function fingerprint(e: AuditEvent) {
  let h = 2166136261;
  for (const ch of e.id + e.at + e.action) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h.toString(16).padStart(8, "0");
}

export function AuditPage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "audit.view")) return <NoAccess />;
  return <AuditView db={db} role={user.role} />;
}

/**
 * Each portal's audit trail shows its own role's entries: Employee, Finance and Checker see the actions
 * their team took. Admin (governance) sees the whole trail and can filter by role.
 */
function AuditView({ db, role }: { db: Database; role: Role }) {
  const isAdmin = role === "admin";
  // The role's own entries (Admin: everything).
  const scoped = useMemo(() => (isAdmin ? db.audit : db.audit.filter((e) => e.actorRole === role)), [db, role, isAdmin]);
  const [filter, setFilter] = useState<Filter>("all");
  const [period, setPeriod] = useState<Period>("7d");
  const [q, setQ] = useState("");
  const now = useNow();
  // Events in the chosen period (role counts in the dropdown follow it too).
  const inPeriod = useMemo(() => {
    const days = PERIODS.find((p) => p.value === period)!.days;
    if (!Number.isFinite(days)) return scoped;
    const from = period === "today" ? new Date(now).setHours(0, 0, 0, 0) : now - days * 86_400_000;
    return scoped.filter((e) => Date.parse(e.at) >= from);
  }, [scoped, period, now]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return inPeriod
      .filter((e) => !isAdmin || filter === "all" || e.actorRole === filter)
      .filter((e) => !term || [e.action, e.detail, e.orderId, userName(db, e.actorId)].some((v) => v?.toLowerCase().includes(term)));
  }, [db, inPeriod, filter, q, isAdmin]);
  const paged = usePaged(rows);
  const countOf = (r: Filter) => (r === "all" ? inPeriod.length : inPeriod.filter((e) => e.actorRole === r).length);
  const ROLE_OPTIONS: { value: Filter; label: string }[] = [
    { value: "all", label: "All roles" },
    { value: "employee", label: ROLE_LABELS.employee },
    { value: "finance", label: ROLE_LABELS.finance },
    { value: "checker", label: ROLE_LABELS.checker },
    { value: "admin", label: ROLE_LABELS.admin },
    { value: "system", label: "System" },
  ];

  function exportCsv() {
    downloadCsv(isAdmin ? "autohub-audit-trail.csv" : `autohub-audit-trail-${role}.csv`, [
      ["Event", "Time (ISO)", "Actor", "Role", "Action", "Order", "Detail", "Fingerprint"],
      ...rows.map((e) => [e.id, e.at, userName(db, e.actorId), e.actorRole, e.action, e.orderId, e.detail, fingerprint(e)]),
    ]);
  }

  return (
    <>
      <PageIntro
        title="Audit trail"
        actions={
          <>
            <DatasetSwitch />
            <Button variant="secondary" leftIcon={<Download />} onClick={exportCsv}>
              Export CSV
            </Button>
          </>
        }
      />

      <TableCard
        // Dropdowns instead of pills: role and period, with the count of what's shown.
        tabs={
          <p className="inline-flex items-center gap-2 px-1 text-[13px] font-semibold text-ink-900">
            {isAdmin ? "All entries" : `${ROLE_LABELS[role]} entries`}
            <span className="min-w-5 rounded-md bg-slate-100 px-1.5 text-center text-[11px] leading-[18px] font-semibold text-ink-700 tabular-nums">
              {rows.length}
            </span>
          </p>
        }
        toolbar={
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            {isAdmin ? (
            <Select
              aria-label="Role"
              className="h-9 rounded-lg border-slate-200 text-[13px] shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-slate-300 sm:w-44"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value as Filter);
                paged.setPage(1);
              }}
              options={ROLE_OPTIONS.filter((o) => o.value === "all" || o.value === filter || countOf(o.value) > 0).map((o) => ({ value: o.value, label: `${o.label} (${countOf(o.value)})` }))}
            />
            ) : (
              <span className="inline-flex h-9 items-center gap-2 rounded-lg bg-slate-50 px-3 text-[13px] text-ink-600 ring-1 ring-slate-200 ring-inset">
                <RoleBadge role={role} />
                <span>{ROLE_LABELS[role]} team actions</span>
              </span>
            )}
            <Select
              aria-label="Period"
              className="h-9 rounded-lg border-slate-200 text-[13px] shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-slate-300 sm:w-40"
              value={period}
              onChange={(e) => {
                setPeriod(e.target.value as Period);
                paged.setPage(1);
              }}
              options={PERIODS.map((p) => ({ value: p.value, label: p.label }))}
            />
            <TableSearch value={q} onChange={setQ} placeholder="Search action, order, person…" />
          </div>
        }
        footer={paged.total === 0 ? undefined : <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="events" />}
      >
        {paged.items.length === 0 ? (
          <EmptyState
            icon={<ScrollText />}
            title={scoped.length === 0 ? "No activity yet" : "No events found"}
            description={
              scoped.length === 0
                ? isAdmin
                  ? "Every action on an order — created, priced, invoiced, cleared, released — is recorded here."
                  : `Every action your ${ROLE_LABELS[role]} team takes on an order is recorded here.`
                : period === "all"
                  ? "No events match your filter."
                  : "Nothing in this period — try a longer one."
            }
            action={db.audit.length === 0 ? <SampleDataButton size="md" /> : undefined}
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>When</TH>
                <TH>Actor</TH>
                <TH>Action</TH>
                <TH>Order</TH>
                <TH>Fingerprint</TH>
              </tr>
            </THead>
            <TBody>
              {paged.items.map((e) => (
                <TR key={e.id}>
                  <TD className="whitespace-nowrap">
                    <p className="text-ink-700">{dateTime(e.at)}</p>
                    <p className="text-caption">{relative(e.at)}</p>
                  </TD>
                  <TD>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={userName(db, e.actorId)} size="sm" />
                      <div>
                        <p className="text-ink-700">{userName(db, e.actorId)}</p>
                        {e.actorRole === "system" ? <Badge variant="neutral">System</Badge> : <RoleBadge role={e.actorRole} />}
                      </div>
                    </div>
                  </TD>
                  <TD className="max-w-[380px]">
                    <p className="font-medium text-ink-800">{actionLabel(e.action)}</p>
                    {e.detail && <p className="text-caption mt-0.5">{e.detail}</p>}
                  </TD>
                  <TD>
                    {e.orderId ? (
                      <Link href={`/orders/${e.orderId}`} className="font-medium text-ink-800 hover:text-brand-600">
                        {e.orderId}
                      </Link>
                    ) : (
                      <span className="text-caption">Workspace</span>
                    )}
                  </TD>
                  <TD>
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-slate-50 px-2 py-1 font-mono text-[11.5px] text-ink-500 ring-1 ring-line">
                      <Fingerprint className="size-3" />
                      {fingerprint(e)}
                    </span>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </TableCard>
    </>
  );
}
