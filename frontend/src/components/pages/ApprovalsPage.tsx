"use client";

import { NoAccess } from "./NoAccess";
import { can } from "@/domain/permissions";
import { useRecentlyChanged } from "@/store/live";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { BadgeCheck, CircleCheck, CircleX, Clock, ListChecks, ShieldCheck, Timer } from "lucide-react";
import { GST_RATE } from "@/domain/pricing";
import { useNow, useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatCard } from "@/components/dashboard/StatCard";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { EmptyState } from "@/components/ui/EmptyState";
import { ApprovalKindBadge, PaymentBadge } from "@/components/domain/badges";
import { blockingExceptions, canRun, type ActionId } from "@/domain/workflow";
import { userName, vehicleName } from "@/domain/selectors";
import { age, date, money, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Approval, Database } from "@/types/domain";

type Filter = "pending" | "approved" | "rejected" | "all";
type Run = ReturnType<typeof useWorkspace>["run"];

export function ApprovalsPage() {
  const { db, user, run } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "approvals.view")) return <NoAccess />;
  return <ApprovalsView db={db} user={user} run={run} />;
}

function ApprovalsView({ db, user, run }: { db: Database; user: SessionUser; run: Run }) {
  const live = useRecentlyChanged();
  const [filter, setFilter] = useState<Filter>("pending");
  const [q, setQ] = useState("");
  const [deciding, setDeciding] = useState<{ approval: Approval; approve: boolean } | null>(null);
  const [reason, setReason] = useState("");

  const actor = { id: user.id, role: user.role };
  const orderOf = (id: string) => db.orders.find((o) => o.id === id);
  const pending = db.approvals.filter((a) => a.status === "pending");
  const decided = db.approvals.filter((a) => a.decidedAt);
  const now = useNow();
  const recent = decided.filter((a) => now - Date.parse(a.decidedAt!) < 30 * 86_400_000);
  const approvalRate = recent.length ? `${Math.round((recent.filter((a) => a.status === "approved").length / recent.length) * 100)}%` : "—";
  const avgHrs = decided.length
    ? (decided.reduce((s, a) => s + (Date.parse(a.decidedAt!) - Date.parse(a.requestedAt)), 0) / decided.length / 3_600_000).toFixed(1)
    : "0";

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return db.approvals
      .filter((a) => filter === "all" || a.status === filter)
      .filter((a) => {
        if (!term) return true;
        const o = db.orders.find((x) => x.id === a.orderId);
        return [a.orderId, o?.customer.name, o && vehicleName(o), userName(db, a.requestedBy)].some((v) => v?.toLowerCase().includes(term));
      });
  }, [db, filter, q]);
  const paged = usePaged(rows);

  const DECISIONS: Record<Approval["kind"], [ActionId, ActionId]> = {
    release: ["approve_release", "reject_release"],
    charge_override: ["approve_charges", "reject_charges"],
    exception_override: ["approve_funding_exception", "reject_funding_exception"],
    order_change: ["approve_change", "reject_change"],
    stock_check: ["confirm_stock_matched", "confirm_stock_unmatched"],
    cancellation: ["approve_cancellation", "reject_cancellation"],
  };
  const actionFor = (a: Approval, approve: boolean): ActionId | null => DECISIONS[a.kind]?.[approve ? 0 : 1] ?? null;

  /** Reason the current user can't decide, or null when they can. */
  function blockedReason(a: Approval) {
    const action = actionFor(a, true);
    if (!action) return "Not available";
    return canRun(db, actor, action, orderOf(a.orderId));
  }

  function confirm() {
    if (!deciding) return;
    const action = actionFor(deciding.approval, deciding.approve);
    if (!action) return;
    const ok = run(action, deciding.approval.orderId, { reason: reason.trim() || undefined }, deciding.approve ? "Approved" : "Returned");
    if (ok) {
      setDeciding(null);
      setReason("");
    }
  }

  const isChecker = can(user.role, "approvals.decide");

  return (
    <>
      <PageIntro
        title="Approvals"
      />

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Oldest waiting" value={pending.length ? age(Math.max(...pending.map((a) => now - Date.parse(a.requestedAt)))) : "—"} icon={<BadgeCheck />} tone="brand" />
        <StatCard label="Approval rate · 30 days" value={approvalRate} icon={<CircleCheck />} tone="sage" />
        <StatCard label="Decided · 7 days" value={decided.filter((a) => now - Date.parse(a.decidedAt!) < 7 * 86_400_000).length} icon={<ListChecks />} tone="neutral" />
        <StatCard label="Avg. decision time" value={`${avgHrs}h`} icon={<Timer />} tone="neutral" />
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
              { value: "pending", label: "Pending", count: pending.length },
              { value: "approved", label: "Approved", count: db.approvals.filter((a) => a.status === "approved").length },
              { value: "rejected", label: "Returned", count: db.approvals.filter((a) => a.status === "rejected").length },
              { value: "all", label: "All", count: db.approvals.length },
            ]}
          />
        }
        toolbar={
          <>
            <TableSearch value={q} onChange={setQ} placeholder="Search order, customer, requester…" />
          </>
        }
        footer={<Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="requests" />}
      >
        {paged.items.length === 0 ? (
          <EmptyState icon={<ShieldCheck />} title="All clear" description="No approval requests match these filters." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Request</TH>
                <TH>Order</TH>
                <TH>Requested by</TH>
                <TH>Checks</TH>
                <TH>Status</TH>
                <TH align="right">Decision</TH>
              </tr>
            </THead>
            <TBody>
              {paged.items.map((a) => {
                const o = orderOf(a.orderId);
                const blocked = a.status === "pending" ? blockedReason(a) : null;
                const blockers = o ? blockingExceptions(db, o.id).length : 0;
                // Same total the order page shows: charges incl. GST.
                const total = (o?.charges.reduce((s, c) => s + c.amount, 0) ?? 0) * (1 + GST_RATE);
                const overridden = o?.charges.filter((c) => c.overridden).map((c) => c.label) ?? [];
                return (
                  <TR key={a.id} highlight={live.has(a.orderId)}>
                    <TD>
                      <ApprovalKindBadge kind={a.kind} />
                      <p className="text-caption mt-1.5 flex items-center gap-1">
                        <Clock className="size-3" /> {relative(a.requestedAt)}
                      </p>
                    </TD>
                    <TD>
                      <Link href={`/approvals/${a.orderId}`} className="font-medium text-ink-800 hover:text-brand-600">
                        {a.orderId}
                      </Link>
                      <p className="text-caption">{o ? `${vehicleName(o)} · ${o.customer.name}` : ""}</p>
                    </TD>
                    <TD>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={userName(db, a.requestedBy)} size="sm" />
                        <span className="text-ink-700">{userName(db, a.requestedBy)}</span>
                      </div>
                    </TD>
                    <TD>
                      {a.kind === "release" && o ? (
                        <div className="flex flex-wrap gap-1.5">
                          {o.fundingException ? <Badge variant="info">Release before payment</Badge> : <PaymentBadge status={o.paymentStatus} />}
                          {blockers > 0 ? <Badge variant="danger">{blockers} blocking</Badge> : <Badge variant="success">No blockers</Badge>}
                        </div>
                      ) : a.kind === "exception_override" && o ? (
                        <div className="max-w-[280px]">
                          <div className="flex flex-wrap gap-1.5">
                            <PaymentBadge status={o.paymentStatus} />
                            <Badge variant="neutral">Balance {money(o.invoice?.balance ?? 0)}</Badge>
                          </div>
                          {a.requestNote && <p className="text-caption mt-1 line-clamp-2">{a.requestNote}</p>}
                        </div>
                      ) : a.kind === "stock_check" && o ? (
                        <div className="text-[12.5px] text-ink-600">
                          <span className="font-mono text-[12px] text-ink-700">{o.vehicle.vin}</span>
                          <p className="text-caption">
                            {o.voyage.vessel} · {o.voyage.arrivedAt ? "landed" : `ETA ${date(o.voyage.eta)}`}
                          </p>
                          {a.requestNote && <p className="text-caption line-clamp-2">{a.requestNote}</p>}
                        </div>
                      ) : a.kind === "cancellation" ? (
                        <span className="block max-w-[300px] text-[13px] text-ink-700">
                          Cancel order
                          {a.requestNote && <span className="text-caption line-clamp-2 block">{a.requestNote}</span>}
                        </span>
                      ) : a.kind === "order_change" ? (
                        <ul className="max-w-[300px] space-y-0.5 text-[12.5px]">
                          {(a.changes ?? []).map((c) => (
                            <li key={c.field} className="truncate">
                              <span className="text-ink-500">{c.label}:</span> <span className="text-ink-400 line-through">{c.before || "—"}</span> → <span className="text-ink-800">{c.after || "—"}</span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-[13px] text-ink-700">
                          {money(total)} incl. GST
                          {overridden.length > 0 && <span className="text-caption block">Override: {overridden.join(", ")}</span>}
                          {a.reason && <span className="text-caption block">{a.reason}</span>}
                        </span>
                      )}
                    </TD>
                    <TD>
                      {a.status === "pending" ? (
                        <Badge variant="warning" dot pulse>
                          Pending
                        </Badge>
                      ) : (
                        <div>
                          <Badge variant={a.status === "approved" ? "success" : "danger"} dot>
                            {a.status === "approved" ? "Approved" : "Returned"}
                          </Badge>
                          <p className="text-caption mt-1">by {userName(db, a.decidedBy!)}</p>
                        </div>
                      )}
                    </TD>
                    <TD align="right">
                      {a.status === "pending" && isChecker ? (
                        blocked ? (
                          <span className="inline-block max-w-[220px] text-right text-[12px] text-ink-500">{blocked}</span>
                        ) : (
                          <div className="flex justify-end gap-2">
                            <Button size="sm" variant="secondary" onClick={() => setDeciding({ approval: a, approve: false })}>
                              {a.kind === "stock_check" ? "Not found" : "Return"}
                            </Button>
                            <Button size="sm" variant="success" onClick={() => setDeciding({ approval: a, approve: true })}>
                              {a.kind === "stock_check" ? "Found" : "Approve"}
                            </Button>
                          </div>
                        )
                      ) : (
                        <span className="text-caption">{a.decidedAt ? relative(a.decidedAt) : "Awaiting approver"}</span>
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
        open={!!deciding}
        onClose={() => setDeciding(null)}
        title={deciding?.approval.kind === "stock_check" ? (deciding.approve ? "Stock found" : "Stock not found") : deciding?.approve ? "Approve request" : "Return request"}
        description={deciding ? `${deciding.approval.orderId} · requested by ${userName(db, deciding.approval.requestedBy)}` : undefined}
        icon={deciding?.approve ? <CircleCheck /> : <CircleX />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeciding(null)}>
              Cancel
            </Button>
            <Button variant={deciding?.approve ? "success" : "danger"} onClick={confirm} disabled={!deciding?.approve && !reason.trim()}>
              {deciding?.approval.kind === "stock_check" ? (deciding.approve ? "Stock found" : "Stock not found") : deciding?.approve ? "Approve" : "Return"}
            </Button>
          </>
        }
      >
        <Field
          label={deciding?.approve ? "Comment (optional)" : "Reason"}
          required={!deciding?.approve}
          hint="Your decision, name and time are written to the audit trail."
        >
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder={deciding?.approve ? "Anything the team should know?" : "Why is this being returned?"} />
        </Field>
      </Modal>
    </>
  );
}
