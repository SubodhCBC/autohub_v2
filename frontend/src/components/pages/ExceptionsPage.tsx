"use client";

import { exceptionContext, STAGE_LABEL } from "@/domain/exceptionContext";
import { FieldChips, StageChip } from "@/components/domain/ExceptionContext";
import { RaiseExceptionModal } from "@/components/domain/RaiseException";
import { ACTIONS, WorkflowError } from "@/domain/workflow";
import { can, PermissionError } from "@/domain/permissions";
import { removeException } from "@/store/db";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { toast } from "@/components/ui/Toast";
import { useSearchParams } from "next/navigation";
import { ImportRowsPanel } from "@/components/domain/ImportRowsPanel";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { CircleCheck, Clock, Lock, Plus, ShieldAlert, ShieldCheck, Trash2, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { PageIntro, TableCard, TableSearch, EntriesLabel } from "@/components/layout/PageSection";
import { StatCard } from "@/components/dashboard/StatCard";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses, Select } from "@/components/ui/FormControls";
import { DatasetSwitch, SampleDataButton } from "@/components/layout/DatasetSwitch";
import { EmptyState } from "@/components/ui/EmptyState";
import { RoleBadge } from "@/components/domain/badges";
import { VehicleThumb } from "@/components/domain/VehicleThumb";
import { exceptionsBadgeCount, vehicleName, myOpenExceptions } from "@/domain/selectors";
import { PeopleCells, PeopleHeads, type PeopleColumns } from "@/components/domain/PeopleCells";
import { age } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, ExceptionStage, OrderException } from "@/types/domain";

type Run = ReturnType<typeof useWorkspace>["run"];

/** Created by / Created at: the row itself — who raised it (System for checks at order entry), and when. */
function exceptionPeople(e: OrderException): PeopleColumns {
  return { created: { by: e.raisedBy ?? "system", at: e.createdAt } };
}

export function ExceptionsPage() {
  const { db, user, run } = useWorkspace();
  if (!db || !user) return null;
  return <ExceptionsView db={db} user={user} run={run} />;
}

function ExceptionsView({ db, user, run }: { db: Database; user: SessionUser; run: Run }) {
  const live = useRecentlyChanged();
  // Teams see their own open exceptions (the sidebar badge); Admin sees every open one.
  const teamView = user.role !== "admin";
  /** Filter: where the exception came from (the order's stage when raised). */
  const [from, setFrom] = useState<ExceptionStage | "">("");
  const [q, setQ] = useState("");
  const router = usePortalRouter();

  const orderOf = (id: string) => db.orders.find((o) => o.id === id);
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
      .filter((e) => !from || exceptionContext(db, e)?.stage === from)
      .filter((e) => {
        if (!term) return true;
        const o = db.orders.find((x) => x.id === e.orderId);
        const ctx = exceptionContext(db, e);
        return [e.reason, e.orderId, o?.customer.name, o?.vehicle.vin, o && vehicleName(o), ctx && STAGE_LABEL[ctx.stage], ...(ctx?.fields.map((f) => f.label) ?? [])].some((v) => v?.toLowerCase().includes(term));
      })
      .sort((a, b) => Number(b.blocking && b.status === "open") - Number(a.blocking && a.status === "open") || b.createdAt.localeCompare(a.createdAt));
  }, [db, from, q, user.role]);
  const paged = usePaged(rows);
  // Nothing has ever been raised (e.g. a brand-new workspace).
  const firstRun = db.exceptions.length === 0;

  // The checker works on orders from Approvals (its decisions live there).
  const orderHref = (id: string) => (user.role === "checker" ? `/approvals/${id}` : `/orders/${id}`);
  const canResolve = (e: OrderException) => e.status === "open" && user.role === e.ownerRole;
  const canDelete = can(user.role, "exceptions.delete");
  const [deleting, setDeleting] = useState<OrderException | null>(null);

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
        <StatCard label={user.role === "checker" ? "Open · on my approvals" : teamView ? "Open" :"Open exceptions"} value={exceptionsBadgeCount(db, user.role)} icon={<TriangleAlert />} tone="amber" />
        <StatCard label="Oldest open" value={mine.length ? age(Math.max(...mine.map((e) => now - Date.parse(e.createdAt)))) : "—"} icon={<Lock />} tone="brand" />
        <StatCard label="Average age" value={mine.length ? `${avgAgeH}h` : "—"} icon={<Clock />} tone="neutral" />
        <StatCard label="Resolved · 7 days" value={resolved7} icon={<CircleCheck />} tone="sage" />
      </div>

      <ImportRowsPanel db={db} user={user} highlight={view === "imports"} />

      <TableCard
        // No filter pills: one list, counted the same as the sidebar's Exceptions badge.
        tabs={
          <EntriesLabel count={rows.length} />
        }
        toolbar={
          <>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select
                aria-label="Raised from"
                className="h-9 rounded-lg border-slate-200 text-[13px] shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-slate-300 sm:w-44"
                value={from}
                onChange={(e) => setFrom(e.target.value as ExceptionStage | "")}
                // Only the stages in this list, so every option finds something.
                options={[
                  { label: "Raised from: all", value: "" },
                  ...(Object.entries(STAGE_LABEL) as [ExceptionStage, string][])
                    .filter(([value]) => mine.some((e) => exceptionContext(db, e)?.stage === value))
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
          <EmptyState icon={<ShieldCheck />} title="No exceptions raised" description="Anything that blocks an order — a pricing issue, a payment on hold or a failed check — shows up here for its owner to resolve." action={<SampleDataButton size="md" />} />
        ) : paged.items.length === 0 ? (
          <EmptyState icon={<CircleCheck />} title="No exceptions found" description="No exceptions match your filter." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Exception</TH>
                <TH>Order</TH>
                <TH>Raised from</TH>
                <TH>Owner</TH>
                <PeopleHeads />
                <TH align="right">Action</TH>
              </tr>
            </THead>
            <TBody>
              {paged.items.map((e) => {
                const o = orderOf(e.orderId);
                const ctx = exceptionContext(db, e);
                return (
                  // The whole row opens the exception's page: full details, the note and a confirmation.
                  <TR key={e.id} interactive highlight={live.has(e.orderId)} onClick={() => router.push(`/exceptions/${e.id}`)} className="group">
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
                          {e.blocking && e.status === "open" && (
                            <p className="mt-0.5">
                              <Badge variant="danger">Blocking</Badge>
                            </p>
                          )}
                          {ctx && <FieldChips ctx={ctx} className="mt-1.5" />}
                        </div>
                      </div>
                    </TD>
                    <TD>
                      <div className="flex items-center gap-2.5">
                        {o && <VehicleThumb order={o} className="h-8 w-11 shrink-0 rounded-lg" />}
                        <div className="min-w-0">
                          <Link href={orderHref(e.orderId)} onClick={(ev) => ev.stopPropagation()} className="font-medium whitespace-nowrap text-ink-800 hover:text-brand-600">
                            {e.orderId}
                          </Link>
                          <p className="text-caption truncate">{o ? vehicleName(o) : ""}</p>
                        </div>
                      </div>
                    </TD>
                    <TD>
                      {ctx && <StageChip stage={ctx.stage} />}
                    </TD>
                    <TD>
                      <RoleBadge role={e.ownerRole} />
                    </TD>
                    <PeopleCells db={db} {...exceptionPeople(e)} />
                    <TD align="right" onClick={(ev) => ev.stopPropagation()}>
                      <div className="flex items-center justify-end gap-2">
                        <Link
                          href={`/exceptions/${e.id}`}
                          className={canResolve(e) ? buttonClasses("secondary", "sm") : "text-[13px] font-medium whitespace-nowrap text-brand-600 hover:text-brand-700"}
                        >
                          {canResolve(e) ? "Resolve" : "View"}
                        </Link>
                        {canDelete && (
                          <Button
                            size="sm"
                            variant="ghost"
                            leftIcon={<Trash2 />}
                            aria-label={`Delete exception ${e.id}`}
                            onClick={() => setDeleting(e)}
                            className="text-red-600 hover:bg-red-50 hover:text-red-700"
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </TD>
                  </TR>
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
          onYes={() => {
            try {
              removeException({ id: user.id, role: user.role }, deleting.id);
              toast.success("Exception deleted", deleting.orderId);
              setDeleting(null);
            } catch (err) {
              toast.error("Couldn't delete exception", err instanceof WorkflowError || err instanceof PermissionError ? err.message : "Please try again.");
            }
          }}
          icon={<Trash2 />}
          tone="danger"
          title="Delete this exception?"
          body={deleting.blocking ? "Removing this blocking exception will also lift the hold it had on the order." : "This permanently removes the exception record."}
          facts={[
            { label: "Order", value: deleting.orderId, mono: true },
            { label: "Reason", value: deleting.reason },
            { label: "Severity", value: deleting.blocking ? "Blocking" : "Non-blocking" },
          ]}
          yesLabel="Delete exception"
        />
      )}

    </>
  );
}
