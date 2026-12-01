"use client";

import { ledgerDifferences, matchState, type MatchState } from "@/domain/reconciliation";
import { unpaidValue, userName } from "@/domain/selectors";
import { reconcile } from "@/store/db";
import { NoAccess } from "./NoAccess";
import { can } from "@/domain/permissions";
import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "@/components/layout/PortalLink";
import { ArrowRight, CircleCheck, Clock, Database as DbIcon, Download, GitCompareArrows, Play, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, Panel, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Badge, type BadgeVariant } from "@/components/ui/Badge";
import { Button } from "@/components/ui/FormControls";
import { ProgressBar } from "@/components/ui/ProgressBar";
import { AdapterBadge } from "@/components/domain/badges";
import { EmptyState } from "@/components/ui/EmptyState";
import { toast } from "@/components/ui/Toast";
import { downloadCsv } from "@/lib/csv";
import { useRecentlyChanged } from "@/store/live";
import { dateTime, money, moneyCompact } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order } from "@/types/domain";

type Match = MatchState;
const MATCH: Record<Match, [string, BadgeVariant]> = {
  matched: ["Matched", "success"],
  difference: ["Mismatch", "danger"],
  ready: ["Ready to match", "info"],
  awaiting: ["Unpaid", "warning"],
  not_delivered: ["Paid · not delivered", "neutral"],
};

/** Compared on instruction, ledger invoice, balance and payment status — see domain/reconciliation. */
function matchOf(db: Database, o: Order): Match {
  return matchState(db, o);
}

/** One line explaining the result, so every role reads the same story. */
function resultNote(db: Database, o: Order, m: Match) {
  if (m === "difference") {
    // Already with Finance as a payment exception, or routed by a reconciliation run.
    const routed = db.exceptions.some((e) => e.orderId === o.id && (e.type === "reconciliation" || e.type === "payment") && e.ownerRole === "finance" && e.status === "open");
    return `${ledgerDifferences(db, o).join(" · ")}${routed ? " · in the finance queue" : " · routed on the next run"}`;
  }
  if (m === "ready") return "Paid and in agreement — matched on the next run";
  if (m === "awaiting") return `${money(o.invoice?.balance ?? 0)} outstanding`;
  if (m === "not_delivered") return "Paid — matched once the vehicle is delivered";
  const paid = o.invoice?.payments?.at(-1);
  return paid ? `Paid · ref ${paid.reference}` : "Matched to the interim ledger";
}

export function ReconciliationPage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "reconciliation.view")) return <NoAccess />;
  return <ReconciliationView db={db} user={user} />;
}

function ReconciliationView({ db, user }: { db: Database; user: SessionUser }) {
  const [filter, setFilter] = useState<Match | "all">("all");
  // Opened from an order ("?q=AH-…"): start filtered to it.
  const params = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const live = useRecentlyChanged();

  const posted = db.orders.filter((o) => o.invoice?.invoiceNo);
  const withMatch = posted.map((o) => ({ o, m: matchOf(db, o) }));
  const count = (m: Match) => withMatch.filter((x) => x.m === m).length;
  const valueOf = (m: Match, pick: (o: Order) => number) => withMatch.filter((x) => x.m === m).reduce((s, x) => s + pick(x.o), 0);
  const rate = posted.length ? Math.round((count("matched") / posted.length) * 100) : 0;
  const lastRun = db.audit.find((e) => e.action === "Daily reconciliation run");

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return withMatch
      .filter((x) => filter === "all" || x.m === filter)
      .filter(({ o }) => !term || [o.id, o.invoice?.invoiceNo, o.invoice?.instructionId, o.customer.name].some((v) => v?.toLowerCase().includes(term)))
      .sort((a, b) => (a.m === "difference" ? -1 : 0) - (b.m === "difference" ? -1 : 0) || b.o.updatedAt.localeCompare(a.o.updatedAt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, filter, q]);
  const paged = usePaged(rows);

  const canRun = can(user.role, "reconciliation.run");

  function runReconciliation() {
    try {
      const { matched, routed } = reconcile({ id: user.id, role: user.role });
      toast.success("Reconciliation complete", `${matched} matched · ${routed} new difference${routed === 1 ? "" : "s"} routed to the finance queue`);
    } catch (e) {
      toast.error("Not run", e instanceof Error ? e.message : "Please try again.");
    }
  }

  function exportCsv() {
    downloadCsv("autohub-reconciliation.csv", [
      ["Instruction", "Ledger invoice", "Order", "Customer", "Total (NZD)", "Ledger balance (NZD)", "Result"],
      ...rows.map(({ o, m }) => [o.invoice?.instructionId, o.invoice?.invoiceNo, o.id, o.customer.name, o.invoice?.total, o.invoice?.balance, MATCH[m][0]]),
    ]);
  }

  return (
    <>
      <PageIntro
        title="Reconciliation"
        actions={
          <>
            <Button variant="secondary" leftIcon={<Download />} onClick={exportCsv}>
              Export for Exo
            </Button>
            {canRun && (
              <Button leftIcon={<Play />} onClick={runReconciliation}>
                Run daily reconciliation
              </Button>
            )}
          </>
        }
      />

      <div className="mb-5 grid gap-5 xl:grid-cols-3">
        <div className="grid grid-cols-2 gap-4 xl:col-span-2">
          <StatCard label="Match rate" value={`${rate}%`} icon={<GitCompareArrows />} tone="neutral" />
          <StatCard label="Matched value" value={moneyCompact(valueOf("matched", (o) => o.invoice?.total ?? 0))} icon={<CircleCheck />} tone="sage" />
          <StatCard label="Mismatch value" value={moneyCompact(valueOf("difference", (o) => o.invoice?.balance ?? 0))} icon={<TriangleAlert />} tone="brand" />
          <StatCard label="Unpaid value" value={moneyCompact(unpaidValue(db))} icon={<Clock />} tone="amber" />
        </div>
        <Panel title="Ledgers" action={<span className="text-caption shrink-0">{lastRun ? `Last run ${dateTime(lastRun.at)} · ${userName(db, lastRun.actorId)}` : "Not run yet"}</span>}>
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                <DbIcon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink-800">Interim ledger</p>
                <p className="text-caption">System of record for continuity transactions</p>
              </div>
              <AdapterBadge mode={db.settings.integrations.interim_ledger} />
            </div>
            <div className="flex items-center gap-3">
              <span className="flex size-9 items-center justify-center rounded-xl bg-slate-100 text-ink-500">
                <DbIcon className="size-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-ink-800">Exo</p>
                <p className="text-caption">Existing ledger · file export on the CFO-agreed cadence</p>
              </div>
              <Badge variant="neutral">Export</Badge>
            </div>
            <ProgressBar value={rate} tone="success" label="Matched to interim ledger" showValue />
            {lastRun && <p className="text-caption">{lastRun.detail}</p>}
          </div>
        </Panel>
      </div>

      <TableCard
        tabs={
<StatusTabs
            value={filter}
            onChange={(v) => {
              setFilter(v);
              paged.setPage(1);
            }}
            items={[
              { value: "all", label: "All", count: posted.length },
              { value: "difference", label: "Mismatches", count: count("difference") },
              { value: "ready", label: "Ready to match", count: count("ready") },
              { value: "awaiting", label: "Unpaid", count: count("awaiting") },
              { value: "not_delivered", label: "Paid · not delivered", count: count("not_delivered") },
              { value: "matched", label: "Matched", count: count("matched") },
            ]}
          />
        }
        toolbar={
          <>
            <TableSearch value={q} onChange={setQ} placeholder="Search instruction, invoice, order…" />
          </>
        }
        footer={<Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="records" />}
      >
        {paged.items.length === 0 ? (
          <EmptyState icon={<GitCompareArrows />} title="Nothing to show" description="No records in this view." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Instruction → ledger invoice</TH>
                <TH>Order</TH>
                <TH align="right">Instruction total</TH>
                <TH align="right">Ledger balance</TH>
                <TH>Result</TH>
              </tr>
            </THead>
            <TBody>
              {paged.items.map(({ o, m }) => (
                <TR key={o.id} highlight={live.has(o.id)} className={cn(m === "difference" && "bg-red-50/30")}>
                  <TD>
                    <span className="flex items-center gap-2 font-medium text-ink-800">
                      {o.invoice?.instructionId}
                      <ArrowRight className="size-3.5 text-ink-500" />
                      {o.invoice?.invoiceNo}
                    </span>
                  </TD>
                  <TD>
                    <Link href={`/orders/${o.id}`} className="font-medium text-ink-800 hover:text-brand-600">
                      {o.id}
                    </Link>
                    <p className="text-caption">{o.customer.name}</p>
                  </TD>
                  <TD align="right">{money(o.invoice?.total ?? 0)}</TD>
                  <TD align="right" className={cn(m === "difference" && "font-medium text-red-600")}>
                    {money(o.invoice?.balance ?? 0)}
                  </TD>
                  <TD className="max-w-[260px]">
                    <Badge variant={MATCH[m][1]} dot>
                      {MATCH[m][0]}
                    </Badge>
                    <p className="text-caption mt-1 line-clamp-2">{resultNote(db, o, m)}</p>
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
