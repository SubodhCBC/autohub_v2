import Link from "@/components/layout/PortalLink";
import { ClipboardList } from "lucide-react";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { releasedAt } from "@/domain/selectors";
import type { QueueGroup } from "@/domain/queue";
import type { Database } from "@/types/domain";

/** One row of Orders by stage: a work-queue group (or Released), its count and whether any are this role's turn. */
export type StageRow = { id: string; label: string; count: number; mine: number; href: string; done?: boolean };

/** The role's queue groups in flow order, then Released. */
export function queueStageRows(db: Database, groups: QueueGroup[]): StageRow[] {
  return [
    ...groups.map((g) => ({ id: g.id, label: g.label, count: g.orders.length, mine: g.actionable.length, href: `/queue?group=${g.id}` })),
    { id: "released", label: "Released", count: db.orders.filter((o) => !!releasedAt(o)).length, mine: 0, href: "/orders", done: true },
  ];
}

/** "Orders by stage" — the role's queue groups in flow order, the same on every role dashboard. */
export function StageCard({ stages, title = "Orders by stage", href = "/queue", linkLabel = "View queue" }: { stages: StageRow[]; title?: string; href?: string; linkLabel?: string }) {
  const max = Math.max(1, ...stages.map((s) => s.count));
  return (
    <section className={cn(cardSurface, "hover:translate-y-0")}>
      <header className="flex items-center gap-3 border-b border-line px-5 py-4">
        <span className="flex size-9 items-center justify-center rounded-xl bg-slate-50 text-ink-600 ring-1 ring-slate-200 ring-inset">
          <ClipboardList className="size-[18px]" />
        </span>
        <h3 className="flex-1 text-[15px] font-semibold text-ink-900">{title}</h3>
        <Link href={href} className="text-[12.5px] font-semibold text-brand-600 hover:text-brand-700">
          {linkLabel}
        </Link>
      </header>
      <ul className="divide-y divide-line">
        {stages.map((s) => (
          <li key={s.id}>
            <Link href={s.href} className="group flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50/70">
              <span className="w-[132px] shrink-0 truncate text-[13px] font-medium text-ink-800 group-hover:text-brand-700">{s.label}</span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                <span
                  className={cn("block h-full rounded-full", s.done ? "bg-sage-500" : s.mine > 0 ? "bg-brand-500" : "bg-slate-300")}
                  style={{ width: `${s.count ? Math.max(6, (s.count / max) * 100) : 0}%` }}
                />
              </span>
              <span className="w-8 shrink-0 text-right text-[13px] font-semibold text-ink-900 tabular-nums">{s.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
