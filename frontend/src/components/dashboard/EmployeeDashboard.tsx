"use client";

import { motion } from "framer-motion";
import { Activity, ArrowRight, BadgeCheck, Check, ClipboardList, Clock, Clock3, FilePlus2, FileUp, Inbox, PackageCheck, Plus, ShieldCheck, Sparkles, TriangleAlert, Truck, type LucideIcon } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { buttonClasses } from "@/components/ui/FormControls";
import { Avatar } from "@/components/ui/Avatar";
import { DatasetSwitch } from "@/components/layout/DatasetSwitch";
import { StatCard } from "./StatCard";
import { FirstRunState } from "@/components/ui/FirstRunState";
import { StatusBadge } from "@/components/domain/badges";
import { queueCount, queueFor } from "@/domain/queue";
import { actionLabel } from "@/domain/workflow";
import { myOpenExceptions, releasedAt, userName, vehicleName } from "@/domain/selectors";
import { useRecentlyChanged } from "@/store/live";
import { useNow } from "@/hooks/useWorkspace";
import { greeting, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database } from "@/types/domain";

const STAGE_ICON: Record<string, LucideIcon> = { po: FilePlus2, payment: Clock3, ready: PackageCheck, clearance: ShieldCheck };

/**
 * Employee dashboard: the whole order flow at a glance (a live pipeline of the
 * work-queue groups, ending in Released), what needs you now, exceptions you
 * own and what the team just did. Every number is the same as the sidebar's.
 */
export function EmployeeDashboard({ user, db }: { user: SessionUser; db: Database }) {
  const now = useNow();
  const live = useRecentlyChanged();
  const groups = queueFor(db, user.role);
  const waiting = queueCount(db, user.role);
  const exceptions = myOpenExceptions(db, user.role);
  const released7 = db.orders.filter((o) => {
    const at = releasedAt(o);
    return !!at && now - Date.parse(at) < 7 * 86_400_000;
  }).length;
  const inFlight = groups.reduce((n, g) => n + g.orders.length, 0);
  const firstRun = db.orders.length === 0;
  const today = new Date().toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "long" });

  // One row per order whose turn is yours, in flow order, oldest first.
  const seen = new Set<string>();
  const focus = groups
    .flatMap((g) => [...g.actionable].sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)).map((o) => ({ o, g })))
    .filter(({ o }) => !seen.has(o.id) && !!seen.add(o.id))
    .slice(0, 7);
  const team = db.audit.slice(0, 6);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="space-y-5">
      {/* Header — the same simple layout as the other dashboards */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-[28px] leading-tight font-bold tracking-[-0.035em] text-ink-900">
            {greeting()}, {user.name.split(" ")[0]}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-sm text-ink-500">
            <span>{today}</span>
            {waiting > 0 ? (
              <Link
                href="/queue"
                className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-0.5 text-[12px] font-medium text-brand-700 ring-1 ring-brand-100 ring-inset hover:bg-brand-100"
              >
                <span className="relative flex size-1.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-500 opacity-60" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-brand-600" />
                </span>
                {waiting} {waiting === 1 ? "order needs" : "orders need"} you · {inFlight} in progress
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-sage-700">
                <Sparkles className="size-3.5" /> All caught up
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DatasetSwitch />
          <Link href="/orders/import" className={buttonClasses("secondary", "md")}>
            <FileUp /> Bulk upload
          </Link>
          <Link href="/orders/new" className={buttonClasses("primary", "md")}>
            <Plus /> Create order
          </Link>
        </div>
      </div>

      {/* Four plain stat tiles — the same numbers as the sidebar */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Price & PO" value={groups.find((g) => g.id === "po")?.orders.length ?? 0} icon={<ClipboardList />} tone="neutral" href="/queue?group=po" />
        <StatCard label="Open exceptions" value={exceptions.length} icon={<TriangleAlert />} tone="brand" href="/exceptions" />
        <StatCard label="Ready for release" value={groups.find((g) => g.id === "ready")?.orders.length ?? 0} icon={<BadgeCheck />} tone="brand" href="/queue?group=ready" />
        <StatCard label="Released · 7 days" value={released7} icon={<Truck />} tone="sage" href="/orders" />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Needs your action */}
        <section className={cn(cardSurface, "flex flex-col hover:translate-y-0")}>
          <header className="flex items-center gap-3 border-b border-line bg-gradient-to-b from-slate-50/90 to-white px-5 py-4">
            <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-brand">
              <Inbox className="size-[18px]" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[15px] font-semibold text-ink-900">Needs your action</h3>
              <p className="text-caption">Oldest first · straight to the step</p>
            </div>
            <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[12px] font-semibold text-brand-700 tabular-nums ring-1 ring-brand-100 ring-inset">{waiting}</span>
          </header>
          {focus.length === 0 && firstRun ? (
            <FirstRunState
              variant="list"
              icon={<Inbox />}
              title="No orders yet"
              description="Create your first order — it lands here when it needs you."
              actions={
                <Link href="/orders/new" className={buttonClasses("primary", "md")}>
                  <Plus /> Create order
                </Link>
              }
            />
          ) : focus.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-5 py-14 text-center">
              <span className="mb-3 flex size-12 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-1 ring-sage-200 ring-inset">
                <Check className="size-5" />
              </span>
              <p className="text-[14px] font-semibold text-ink-900">You&apos;re all caught up</p>
              <p className="text-caption mt-1">New work shows up here the moment it reaches you.</p>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              {focus.map(({ o, g }) => {
                const old = now - Date.parse(o.updatedAt) > 86_400_000;
                return (
                  <li key={o.id}>
                    <Link
                      href={`/queue/${o.id}`}
                      className={cn("group flex items-center gap-3 px-5 py-3 transition-[background-color,box-shadow] duration-700 hover:bg-slate-50/70", live.has(o.id) && "bg-sky-50/80 shadow-[inset_3px_0_0_var(--color-sky-400)]")}
                    >
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-ink-500 ring-1 ring-slate-200/80 ring-inset">
                        {(() => {
                          const Icon = STAGE_ICON[g.id] ?? Inbox;
                          return <Icon className="size-[18px]" />;
                        })()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-semibold text-ink-900 group-hover:text-brand-700">{vehicleName(o)}</span>
                        <span className="block truncate text-[12px] text-ink-500">
                          {o.id} · {o.customer.name} · {g.label}
                        </span>
                      </span>
                      <span className="hidden sm:inline-flex">
                        <StatusBadge order={o} />
                      </span>
                      <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums ring-1 ring-inset", old ? "bg-amber-50 text-amber-700 ring-amber-200" : "bg-slate-50 text-ink-600 ring-slate-200")}>
                        <Clock className="size-3" />
                        {relative(o.updatedAt).replace(" ago", "")}
                      </span>
                      <ArrowRight className="size-4 shrink-0 text-ink-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-600" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          {waiting > focus.length && (
            <div className="mt-auto border-t border-line px-5 py-3 text-[12.5px] text-ink-500">
              Showing {focus.length} of {waiting} ·{" "}
              <Link href="/queue" className="font-semibold text-ink-700 hover:text-brand-600">
                open my work queue
              </Link>
            </div>
          )}
        </section>

        <div className="flex flex-col gap-5">
          {/* Exceptions you own */}
          <section className={cn(cardSurface, "hover:translate-y-0")}>
            <header className="flex items-center gap-3 border-b border-line px-5 py-4">
              <span className={cn("flex size-9 items-center justify-center rounded-xl ring-1 ring-inset", exceptions.length ? "bg-red-50 text-red-600 ring-red-100" : "bg-sage-50 text-sage-600 ring-sage-100")}>
                {exceptions.length ? <TriangleAlert className="size-[18px]" /> : <BadgeCheck className="size-[18px]" />}
              </span>
              <h3 className="flex-1 text-[15px] font-semibold text-ink-900">Exceptions</h3>
              <Link href="/exceptions" className="text-[12.5px] font-semibold text-brand-600 hover:text-brand-700">
                View all · {exceptions.length}
              </Link>
            </header>
            {exceptions.length === 0 ? (
              <p className="px-5 py-6 text-center text-[13px] text-ink-500">No open exceptions — nothing is blocked.</p>
            ) : (
              <ul className="divide-y divide-line">
                {exceptions.slice(0, 3).map((e) => (
                  <li key={e.id}>
                    <Link href="/exceptions" className="flex items-start gap-3 px-5 py-3 hover:bg-slate-50/70">
                      <span className={cn("mt-1 size-2 shrink-0 rounded-full", e.blocking ? "bg-red-500" : "bg-amber-400")} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-ink-800">{e.reason}</span>
                        <span className="block text-caption">
                          {e.orderId} · {relative(e.createdAt)}
                          {e.blocking ? " · blocking" : ""}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Team activity */}
          <section className={cn(cardSurface, "flex flex-1 flex-col hover:translate-y-0")}>
            <header className="flex items-center gap-3 border-b border-line px-5 py-4">
              <span className="flex size-9 items-center justify-center rounded-xl bg-slate-50 text-ink-600 ring-1 ring-slate-200 ring-inset">
                <Activity className="size-[18px]" />
              </span>
              <h3 className="flex-1 text-[15px] font-semibold text-ink-900">Team activity</h3>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sage-50 px-2.5 py-1 text-[12px] font-medium text-sage-700 ring-1 ring-sage-200 ring-inset">
                <span className="size-1.5 rounded-full bg-sage-500" /> Live
              </span>
            </header>
            {team.length === 0 ? (
              <p className="px-5 py-8 text-center text-[13px] text-ink-500">No activity yet.</p>
            ) : (
              <ol className="divide-y divide-line">
                {team.map((ev) => (
                  <li key={ev.id} className="flex items-center gap-3 px-5 py-2.5">
                    <Avatar name={userName(db, ev.actorId)} size="sm" />
                    <p className="min-w-0 flex-1 truncate text-[13px] text-ink-700">
                      <span className="font-semibold text-ink-900">{ev.actorId === user.id ? "You" : userName(db, ev.actorId)}</span> · {actionLabel(ev.action)}
                      <span className="text-ink-400"> · {ev.orderId ?? "Workspace"}</span>
                    </p>
                    <span className="text-caption shrink-0">{relative(ev.at).replace(" ago", "")}</span>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </motion.div>
  );
}
