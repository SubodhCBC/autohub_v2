"use client";

import { can } from "@/domain/permissions";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { usePortalRouter } from "@/hooks/usePortal";
import { ArrowRight, CarFront, CircleCheck, FileUp, Inbox, Info, Plus } from "lucide-react";
import { useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { buttonClasses } from "@/components/ui/FormControls";
import { EmptyState } from "@/components/ui/EmptyState";
import { FirstRunState } from "@/components/ui/FirstRunState";
import { PaymentBadge, StatusBadge } from "@/components/domain/badges";
import { OrderProgress } from "@/components/domain/OrderProgress";
import { NoAccess } from "./NoAccess";
import { queueFor } from "@/domain/queue";
import { blockingExceptions } from "@/domain/workflow";
import { vehicleName } from "@/domain/selectors";
import { money, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database } from "@/types/domain";

export function WorkQueuePage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "queue.view")) return <NoAccess />;
  return <QueueView db={db} user={user} />;
}

function QueueView({ db, user }: { db: Database; user: SessionUser }) {
  const router = usePortalRouter();
  const live = useRecentlyChanged();
  const groups = useMemo(() => queueFor(db, user.role), [db, user.role]);
  const firstWithWork = groups.find((g) => g.orders.length)?.id ?? groups[0]?.id ?? "";
  const [tab, setTab] = useState(firstWithWork);
  const [q, setQ] = useState("");

  const group = groups.find((g) => g.id === tab) ?? groups[0];
  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (group?.orders ?? [])
      .filter((o) => !term || [o.id, o.customer.name, o.vehicle.vin, vehicleName(o)].some((v) => v.toLowerCase().includes(term)))
      .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
  }, [group, q]);
  const paged = usePaged(rows);
  // Day one: no order has been captured, so every queue is empty.
  const firstRun = db.orders.length === 0;

  return (
    <>
      <PageIntro
        title="My work queue"
        actions={
          can(user.role, "orders.capture") && (
            <Link href="/orders/new" className={buttonClasses("primary", "md")}>
              <Plus /> Create order
            </Link>
          )
        }
      />

      <TableCard
        tabs={
<StatusTabs
            value={tab}
            onChange={(v) => {
              setTab(v);
              paged.setPage(1);
            }}
            items={groups.map((g) => ({ value: g.id, label: g.label, count: g.orders.length }))}
          />
        }
        toolbar={
          <>
            <TableSearch value={q} onChange={setQ} placeholder="Search order, chassis, customer…" />
          </>
        }
        footer={firstRun ? undefined : <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="orders" />}
      >
        {group?.hint && (
          <p className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/40 px-6 py-2.5 text-[12.5px] text-ink-500">
            <Info className="size-3.5 shrink-0 text-ink-400" />
            <span>
              <span className="font-medium text-ink-700">{group.label}</span> · {group.hint}
            </span>
          </p>
        )}
        {firstRun ? (
          <FirstRunState
            icon={<Inbox />}
            title="Your queue is empty"
            description="New orders land here the moment they're captured, sorted by the step they need from you — oldest first."
            points={["Validate documents", "Price & invoice", "Request release", "Issue delivery"]}
            actions={
              can(user.role, "orders.capture") && (
                <>
                  <Link href="/orders/new" className={buttonClasses("primary", "md")}>
                    <Plus /> Create first order
                  </Link>
                  {can(user.role, "orders.import") && (
                    <Link href="/orders/import" className={buttonClasses("secondary", "md")}>
                      <FileUp /> Bulk upload
                    </Link>
                  )}
                </>
              )
            }
          />
        ) : paged.items.length === 0 ? (
          <EmptyState icon={<CircleCheck />} title="All clear" description="Nothing waiting in this queue." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Order</TH>
                <TH>Vehicle</TH>
                <TH>Customer</TH>
                <TH>Stage</TH>
                <TH>Payment</TH>
                <TH align="right">Value</TH>
                <TH align="right" />
              </tr>
            </THead>
            <TBody>
              {paged.items.map((o) => {
                const blocked = blockingExceptions(db, o.id).length > 0;
                const total = o.invoice?.total ?? o.charges.reduce((s, c) => s + c.amount, 0);
                return (
                  <TR key={o.id} interactive highlight={live.has(o.id)} onClick={() => router.push(`/queue/${o.id}`)} className="group">
                    <TD className="whitespace-nowrap">
                      <p className="font-medium tracking-[-0.005em] text-ink-800 group-hover:text-brand-700">{o.id}</p>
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
                    <TD>
                      <div className="space-y-1.5">
                        <StatusBadge order={o} />
                        <OrderProgress order={o} blocked={blocked} />
                      </div>
                    </TD>
                    <TD>
                      <PaymentBadge status={o.paymentStatus} />
                      {blocked && <p className="mt-1 text-[11.5px] font-medium text-red-600">Blocked</p>}
                    </TD>
                    <TD align="right" className="text-ink-800">
                      {total ? money(total) : "—"}
                    </TD>
                    <TD align="right">
                      <Link
                        href={`/queue/${o.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-600 hover:text-brand-700"
                      >
                        Open <ArrowRight className="size-3.5" />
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
