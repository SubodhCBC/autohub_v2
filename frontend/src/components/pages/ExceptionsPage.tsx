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
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Select, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { FirstRunState } from "@/components/ui/FirstRunState";
import { EXCEPTION_TYPE_LABEL, RoleBadge, SeverityBadge } from "@/components/domain/badges";
import { vehicleName } from "@/domain/selectors";
import { age, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, ExceptionType, OrderException } from "@/types/domain";

type Filter = "open" | "blocking" | "resolved" | "all";
type Run = ReturnType<typeof useWorkspace>["run"];

export function ExceptionsPage() {
  const { db, user, run } = useWorkspace();
  if (!db || !user) return null;
  return <ExceptionsView db={db} user={user} run={run} />;
}

function ExceptionsView({ db, user, run }: { db: Database; user: SessionUser; run: Run }) {
  const live = useRecentlyChanged();
  const [filter, setFilter] = useState<Filter>("open");
  const [type, setType] = useState<ExceptionType | "">("");
  const [q, setQ] = useState("");
  const [resolving, setResolving] = useState<OrderException | null>(null);
  const [note, setNote] = useState("");

  const orderOf = (id: string) => db.orders.find((o) => o.id === id);
  const [raising, setRaising] = useState(false);
  const canRaise = ACTIONS.raise_exception.roles.includes(user.role);
  const view = useSearchParams().get("view");
  const open = db.exceptions.filter((e) => e.status === "open");
  const now = useNow();
  const avgAgeH = open.length
    ? Math.round(open.reduce((s, e) => s + (now - Date.parse(e.createdAt)), 0) / open.length / 3_600_000)
    : 0;
  const resolved7 = db.exceptions.filter((e) => e.resolvedAt && now - Date.parse(e.resolvedAt) < 7 * 86_400_000).length;

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return db.exceptions
      .filter((e) =>
        filter === "open" ? e.status === "open" : filter === "blocking" ? e.status === "open" && e.blocking : filter === "resolved" ? e.status === "resolved" : true,
      )
      .filter((e) => !type || e.type === type)
      .filter((e) => {
        if (!term) return true;
        const o = db.orders.find((x) => x.id === e.orderId);
        return [e.reason, e.orderId, o?.customer.name, o?.vehicle.vin, o && vehicleName(o)].some((v) => v?.toLowerCase().includes(term));
      })
      .sort((a, b) => Number(b.blocking && b.status === "open") - Number(a.blocking && a.status === "open") || b.createdAt.localeCompare(a.createdAt));
  }, [db, filter, type, q]);
  const paged = usePaged(rows);
  // Nothing has ever been raised (e.g. a brand-new workspace).
  const firstRun = db.exceptions.length === 0;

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
          canRaise && (
            <Button leftIcon={<Plus />} onClick={() => setRaising(true)}>
              Raise exception
            </Button>
          )
        }
      />
      {canRaise && <RaiseExceptionModal db={db} open={raising} onClose={() => setRaising(false)} run={run} />}

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Orders affected" value={new Set(open.map((e) => e.orderId)).size} icon={<TriangleAlert />} tone="amber" />
        <StatCard label="Oldest open" value={open.length ? age(Math.max(...open.map((e) => now - Date.parse(e.createdAt)))) : "—"} icon={<Lock />} tone="brand" />
        <StatCard label="Average age" value={open.length ? `${avgAgeH}h` : "—"} icon={<Clock />} tone="neutral" />
        <StatCard label="Resolved · 7 days" value={resolved7} icon={<CircleCheck />} tone="sage" />
      </div>

      <ImportRowsPanel db={db} user={user} highlight={view === "imports"} />

      <TableCard
        tabs={
<StatusTabs
            value={filter}
            onChange={(v) => {
              setFilter(v);
              paged.setPage(1);
            }}
            items={[
              { value: "open", label: "Open", count: open.length },
              { value: "blocking", label: "Blocking", count: open.filter((e) => e.blocking).length },
              { value: "resolved", label: "Resolved", count: db.exceptions.length - open.length },
              { value: "all", label: "All", count: db.exceptions.length },
            ]}
          />
        }
        toolbar={
          <>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select
                aria-label="Exception type"
                className="h-9 rounded-full text-[13px] sm:w-44"
                value={type}
                onChange={(e) => setType(e.target.value as ExceptionType | "")}
                options={[{ label: "All types", value: "" }, ...Object.entries(EXCEPTION_TYPE_LABEL).map(([value, label]) => ({ value, label }))]}
              />
              <TableSearch value={q} onChange={setQ} placeholder="Search reason, order, chassis…" />
            </div>
          </>
        }
        footer={firstRun ? undefined : <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="exceptions" />}
      >
        {firstRun ? (
          <FirstRunState
            icon={<ShieldCheck />}
            title="No exceptions raised"
            description="Missing documents, price disputes and anything that blocks a release are flagged here, with an owner — so nothing slips through."
            points={["Validation", "Missing evidence", "Pricing", "Payment"]}
          />
        ) : paged.items.length === 0 ? (
          <EmptyState icon={<CircleCheck />} title="Nothing here" description="No exceptions match these filters." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Exception</TH>
                <TH>Order</TH>
                <TH>Owner</TH>
                <TH>Severity</TH>
                <TH>Age</TH>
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
                      <Link href={`/orders/${e.orderId}`} className="font-medium text-ink-800 hover:text-brand-600">
                        {e.orderId}
                      </Link>
                      <p className="text-caption">{o ? vehicleName(o) : ""}</p>
                    </TD>
                    <TD>
                      <RoleBadge role={e.ownerRole} />
                    </TD>
                    <TD>
                      <SeverityBadge severity={e.severity} />
                    </TD>
                    <TD className="whitespace-nowrap">
                      {e.status === "resolved" ? (
                        <span className="text-sage-700">Resolved {relative(e.resolvedAt!)}</span>
                      ) : (
                        relative(e.createdAt)
                      )}
                    </TD>
                    <TD align="right">
                      {canResolve(e) ? (
                        <Button size="sm" variant="secondary" onClick={() => setResolving(e)}>
                          Resolve
                        </Button>
                      ) : (
                        <Link href={`/orders/${e.orderId}`} className="text-[13px] font-medium text-brand-600 hover:text-brand-700">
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
