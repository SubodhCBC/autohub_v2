"use client";

import { RaiseExceptionModal } from "@/components/domain/RaiseException";
import { ACTIONS } from "@/domain/workflow";
import { useSearchParams } from "next/navigation";
import { ImportRowsPanel } from "@/components/domain/ImportRowsPanel";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { CircleCheck, Clock, Lock, Plus, ShieldAlert, ShieldCheck, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatCard } from "@/components/dashboard/StatCard";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Select, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { DatasetSwitch } from "@/components/layout/DatasetSwitch";
import { EmptyState } from "@/components/ui/EmptyState";
import { EXCEPTION_TYPE_LABEL, RoleBadge, SeverityBadge } from "@/components/domain/badges";
import { employeeIdOf, vehicleName, myOpenExceptions, userName } from "@/domain/selectors";
import { age, dateTime, relative } from "@/lib/format";
import { ROLE_LABELS, type SessionUser } from "@/types/auth";
import type { Database, ExceptionType, OrderException } from "@/types/domain";

type Run = ReturnType<typeof useWorkspace>["run"];

export function ExceptionsPage() {
  const { db, user, run } = useWorkspace();
  if (!db || !user) return null;
  return <ExceptionsView db={db} user={user} run={run} />;
}

function ExceptionsView({ db, user, run }: { db: Database; user: SessionUser; run: Run }) {
  const live = useRecentlyChanged();
  // Teams see their own open exceptions (the sidebar badge); Admin sees every open one.
  const teamView = user.role !== "admin";
  const [type, setType] = useState<ExceptionType | "">("");
  const [q, setQ] = useState("");
  const [resolving, setResolving] = useState<OrderException | null>(null);
  const [note, setNote] = useState("");

  const orderOf = (id: string) => db.orders.find((o) => o.id === id);
  const raiserRole = (id: string) => {
    const r = db.users.find((u) => u.id === id)?.role;
    return r ? ROLE_LABELS[r] : "";
  };
  const [raising, setRaising] = useState(false);
  const canRaise = ACTIONS.raise_exception.roles.includes(user.role);
  const view = useSearchParams().get("view");
  // The KPI cards count the same list as the sidebar badge and the table: your team's open
  // exceptions (every open one for Admin), so all three numbers always agree and move together.
  const mine = myOpenExceptions(db, user.role);
  const now = useNow();
  const avgAgeH = mine.length
    ? Math.round(mine.reduce((s, e) => s + (now - Date.parse(e.createdAt)), 0) / mine.length / 3_600_000)
    : 0;
  const resolved7 = db.exceptions.filter((e) => e.resolvedAt && now - Date.parse(e.resolvedAt) < 7 * 86_400_000).length;

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    // Same list the sidebar badge counts: your team's open exceptions (every open one for Admin).
    return myOpenExceptions(db, user.role)
      .filter((e) => !type || e.type === type)
      .filter((e) => {
        if (!term) return true;
        const o = db.orders.find((x) => x.id === e.orderId);
        return [e.reason, e.orderId, o?.customer.name, o?.vehicle.vin, o && vehicleName(o)].some((v) => v?.toLowerCase().includes(term));
      })
      .sort((a, b) => Number(b.blocking && b.status === "open") - Number(a.blocking && a.status === "open") || b.createdAt.localeCompare(a.createdAt));
  }, [db, type, q, user.role]);
  const paged = usePaged(rows);
  // Nothing has ever been raised (e.g. a brand-new workspace).
  const firstRun = db.exceptions.length === 0;

  // The checker works on orders from Approvals (its decisions live there).
  const orderHref = (id: string) => (user.role === "checker" ? `/approvals/${id}` : `/orders/${id}`);
  const canResolve = (e: OrderException) => e.status === "open" && user.role === e.ownerRole;

  function confirmResolve() {
    if (!resolving) return;
    const ok = run("resolve_exception", resolving.orderId, { exceptionId: resolving.id, reason: note.trim() }, "Exception resolved");
    if (ok) {
      setResolving(null);
      setNote("");
    }
  }

  return (
    <>
      <PageIntro
        title="Exceptions"
        actions={
          <>
            <DatasetSwitch />
            {canRaise && (
              <Button leftIcon={<Plus />} onClick={() => setRaising(true)}>
                Raise exception
              </Button>
            )}
          </>
        }
      />
      {canRaise && <RaiseExceptionModal db={db} open={raising} onClose={() => setRaising(false)} run={run} />}

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label={user.role === "checker" ? "Open · on my approvals" : teamView ? "Open · my team" : "Open exceptions"} value={mine.length} icon={<TriangleAlert />} tone="amber" />
        <StatCard label="Oldest open" value={mine.length ? age(Math.max(...mine.map((e) => now - Date.parse(e.createdAt)))) : "—"} icon={<Lock />} tone="brand" />
        <StatCard label="Average age" value={mine.length ? `${avgAgeH}h` : "—"} icon={<Clock />} tone="neutral" />
        <StatCard label="Resolved · 7 days" value={resolved7} icon={<CircleCheck />} tone="sage" />
      </div>

      <ImportRowsPanel db={db} user={user} highlight={view === "imports"} />

      <TableCard
        // No filter pills: one list, counted the same as the sidebar's Exceptions badge.
        tabs={
          <p className="inline-flex items-center gap-2 px-1 text-[13px] font-semibold text-ink-900">
            All entries
            <span className="min-w-5 rounded-md bg-slate-100 px-1.5 text-center text-[11px] leading-[18px] font-semibold text-ink-700 tabular-nums">
              {rows.length}
            </span>
          </p>
        }
        toolbar={
          <>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select
                aria-label="Exception type"
                className="h-9 rounded-lg border-slate-200 text-[13px] shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-slate-300 sm:w-44"
                value={type}
                onChange={(e) => setType(e.target.value as ExceptionType | "")}
                // Only the types in this list, so every option finds something.
                options={[
                  { label: "All types", value: "" },
                  ...Object.entries(EXCEPTION_TYPE_LABEL)
                    .filter(([value]) => mine.some((e) => e.type === value))
                    .map(([value, label]) => ({ value, label })),
                ]}
              />
              <TableSearch value={q} onChange={setQ} placeholder="Search reason, order, chassis…" />
            </div>
          </>
        }
        footer={firstRun ? undefined : <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="exceptions" />}
      >
        {firstRun ? (
          <EmptyState icon={<ShieldCheck />} title="No exceptions" description="Problems with an order show up here." />
        ) : paged.items.length === 0 ? (
          <EmptyState icon={<CircleCheck />} title="Nothing here" description="No exceptions match these filters." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Exception</TH>
                <TH>Order</TH>
                <TH>Requested by</TH>
                <TH>Owner</TH>
                <TH>Severity</TH>
                <TH>Requested at</TH>
                <TH align="right">Action</TH>
              </tr>
            </THead>
            <TBody>
              {paged.items.map((e) => {
                const o = orderOf(e.orderId);
                return (
                  <TR key={e.id} highlight={live.has(e.orderId)}>
                    <TD className="max-w-[360px]">
                      <div className="flex items-start gap-3">
                        <span
                          className={cn(
                            "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                            e.status === "resolved" ? "bg-sage-50 text-sage-600" : e.blocking ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-600",
                          )}
                        >
                          {e.status === "resolved" ? <CircleCheck className="size-4" /> : e.blocking ? <ShieldAlert className="size-4" /> : <TriangleAlert className="size-4" />}
                        </span>
                        <div className="min-w-0">
                          <p className="font-medium text-ink-800">{e.reason}</p>
                          <p className="text-caption mt-0.5 flex flex-wrap items-center gap-1.5">
                            {EXCEPTION_TYPE_LABEL[e.type]}
                            {e.blocking && e.status === "open" && <Badge variant="danger">Blocking</Badge>}
                          </p>
                        </div>
                      </div>
                    </TD>
                    <TD>
                      <Link href={orderHref(e.orderId)} className="font-medium whitespace-nowrap text-ink-800 hover:text-brand-600">
                        {e.orderId}
                      </Link>
                      <p className="text-caption">{o ? vehicleName(o) : ""}</p>
                    </TD>
                    <TD className="whitespace-nowrap">
                      {e.raisedBy ? (
                        <>
                          <p className="font-medium text-ink-800">{userName(db, e.raisedBy)}</p>
                          <p className="text-caption">{[raiserRole(e.raisedBy), employeeIdOf(db, e.raisedBy)].filter(Boolean).join(" · ")}</p>
                        </>
                      ) : (
                        <>
                          <p className="font-medium text-ink-800">System check</p>
                          <p className="text-caption">At order entry</p>
                        </>
                      )}
                    </TD>
                    <TD>
                      <RoleBadge role={e.ownerRole} />
                    </TD>
                    <TD>
                      <SeverityBadge severity={e.severity} />
                    </TD>
                    <TD className="whitespace-nowrap">
                      <p className="text-ink-700">{dateTime(e.createdAt)}</p>
                      {e.status === "resolved" ? (
                        <p className="text-caption text-sage-700">Resolved {relative(e.resolvedAt!)}</p>
                      ) : (
                        <p className="text-caption">{relative(e.createdAt)}</p>
                      )}
                    </TD>
                    <TD align="right">
                      {canResolve(e) ? (
                        <Button size="sm" variant="secondary" onClick={() => setResolving(e)}>
                          Resolve
                        </Button>
                      ) : (
                        <Link href={orderHref(e.orderId)} className="text-[13px] font-medium text-brand-600 hover:text-brand-700">
                          View order
                        </Link>
                      )}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </TableCard>

      <Modal
        open={!!resolving}
        onClose={() => setResolving(null)}
        title="Resolve exception"
        description={resolving ? `${resolving.orderId} · ${resolving.reason}` : undefined}
        icon={<CircleCheck />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setResolving(null)}>
              Cancel
            </Button>
            <Button onClick={confirmResolve} disabled={!note.trim()}>
              Resolve exception
            </Button>
          </>
        }
      >
        <Field label="Resolution note" required hint="Recorded in the audit trail with your name and the time.">
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was checked or corrected?" />
        </Field>
      </Modal>
    </>
  );
}
