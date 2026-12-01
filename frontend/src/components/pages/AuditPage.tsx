"use client";

import { can } from "@/domain/permissions";
import { actionLabel } from "@/domain/workflow";
import { useMemo, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { Download, Fingerprint, ScrollText } from "lucide-react";
import { useWorkspace, usePaged } from "@/hooks/useWorkspace";
import { PageIntro, TableCard, TableSearch } from "@/components/layout/PageSection";
import { StatusTabs } from "@/components/ui/StatusTabs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/FormControls";
import { EmptyState } from "@/components/ui/EmptyState";
import { RoleBadge } from "@/components/domain/badges";
import { NoAccess } from "./NoAccess";
import { userName } from "@/domain/selectors";
import { downloadCsv } from "@/lib/csv";
import { dateTime, relative } from "@/lib/format";
import type { Role } from "@/types/auth";
import type { AuditEvent, Database } from "@/types/domain";

type Filter = Role | "system" | "all";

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
  return <AuditView db={db} />;
}

function AuditView({ db }: { db: Database }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return db.audit
      .filter((e) => filter === "all" || e.actorRole === filter)
      .filter((e) => !term || [e.action, e.detail, e.orderId, userName(db, e.actorId)].some((v) => v?.toLowerCase().includes(term)));
  }, [db, filter, q]);
  const paged = usePaged(rows);
  const countOf = (r: Filter) => db.audit.filter((e) => e.actorRole === r).length;

  function exportCsv() {
    downloadCsv("autohub-audit-trail.csv", [
      ["Event", "Time (ISO)", "Actor", "Role", "Action", "Order", "Detail", "Fingerprint"],
      ...rows.map((e) => [e.id, e.at, userName(db, e.actorId), e.actorRole, e.action, e.orderId, e.detail, fingerprint(e)]),
    ]);
  }

  return (
    <>
      <PageIntro
        title="Audit trail"
        actions={
          <Button variant="secondary" leftIcon={<Download />} onClick={exportCsv}>
            Export CSV
          </Button>
        }
      />

      <TableCard
        tabs={
<StatusTabs
            value={filter}
            onChange={(v) => {
              setFilter(v);
              paged.setPage(1);
            }}
            items={[
              { value: "all", label: "All", count: db.audit.length },
              { value: "employee", label: "Employee", count: countOf("employee") },
              { value: "finance", label: "Finance", count: countOf("finance") },
              { value: "checker", label: "Maker-Checker", count: countOf("checker") },
              { value: "admin", label: "Admin", count: countOf("admin") },
              { value: "system", label: "System", count: countOf("system") },
            ]}
          />
        }
        toolbar={
          <>
            <TableSearch value={q} onChange={setQ} placeholder="Search action, order, person…" />
          </>
        }
        footer={<Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="events" />}
      >
        {paged.items.length === 0 ? (
          <EmptyState icon={<ScrollText />} title="No events" description="Nothing matches these filters." />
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
