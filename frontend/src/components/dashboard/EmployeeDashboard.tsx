"use client";

import { AnimatePresence, motion } from "framer-motion";
import { BulkImagesButton, CreateOrderButton } from "@/components/domain/CreateOrderChooser";
import { EASE } from "@/lib/motion";
import { Activity, ArrowRight, BadgeCheck, Check, ClipboardList, Clock, Inbox, Sparkles, TriangleAlert, Truck } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { Avatar } from "@/components/ui/Avatar";
import { VehicleThumb } from "@/components/domain/VehicleThumb";
import { DatasetSwitch } from "@/components/layout/DatasetSwitch";
import { StatCard } from "./StatCard";
import { FirstRunState } from "@/components/ui/FirstRunState";
import { queueCount, queueFor, queueStageLabel } from "@/domain/queue";
import { queueStageRows, StageCard } from "./StageCard";
import { actionLabel } from "@/domain/workflow";
import { exceptionsBadgeCount, myOpenExceptions, releasedAt, userName, vehicleName } from "@/domain/selectors";
import { useRecentlyChanged } from "@/store/live";
import { useNow } from "@/hooks/useWorkspace";
import { greeting, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order, OrderException } from "@/types/domain";

/** A row in Needs your action: an order ready for release, or an open exception you own. */
type Alert = { kind: "ready"; id: string; at: string; o: Order } | { kind: "exception"; id: string; at: string; e: OrderException; o?: Order };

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
  // Distinct orders: one with an open Checker request can also sit in Awaiting payment at the same time.
  const inFlight = new Set(groups.flatMap((g) => g.orders.map((o) => o.id))).size;
  const firstRun = db.orders.length === 0;
  const today = new Date().toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "long" });

  // Needs your action: only orders ready for release and the open exceptions you own — oldest first.
  const ready = groups.find((g) => g.id === "ready");
  const alerts: Alert[] = [
    ...(ready?.actionable ?? []).map((o): Alert => ({ kind: "ready", id: o.id, at: o.updatedAt, o })),
    ...exceptions.map((e): Alert => ({ kind: "exception", id: e.id, at: e.createdAt, e, o: db.orders.find((x) => x.id === e.orderId) })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const focus = alerts.slice(0, 7);
  const alertCount = alerts.length;
  const agingCount = alerts.filter((a) => now - Date.parse(a.at) > 86_400_000).length;
  const blockingCount = exceptions.filter((e) => e.blocking).length;
  const openExceptionCount = exceptionsBadgeCount(db, user.role);
  const team = db.audit.slice(0, 6);

  /** The stage an order is at — the same names as Orders by stage. */
  const stageOf = (o?: Order) => (o ? queueStageLabel(groups, o) : "—");

  return (
    <div className="space-y-5">
      {/* Header — the same simple layout as the other dashboards */}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink-900">
            {greeting()}, {user.name.split(" ")[0]}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-sm text-ink-500">
            <span>{today}</span>
            {waiting > 0 ? (
              <Link
                href="/queue"
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 px-2.5 py-0.5 text-[12px] font-medium text-brand-700 ring-1 ring-brand-100 ring-inset hover:bg-brand-100"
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
            {agingCount > 0 && (
              <Link
                href="/queue"
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-0.5 text-[12px] font-medium text-amber-800 ring-1 ring-amber-200/80 ring-inset hover:bg-amber-100/80"
              >
                <Clock className="size-3 text-amber-600" />
                {agingCount} waiting &gt; 24h
              </Link>
            )}
            {blockingCount > 0 && (
              <Link
                href="/exceptions"
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-50 px-2.5 py-0.5 text-[12px] font-medium text-red-700 ring-1 ring-red-200/80 ring-inset hover:bg-red-100/80"
              >
                <TriangleAlert className="size-3 text-red-600" />
                {blockingCount} blocking {blockingCount === 1 ? "exception" : "exceptions"}
              </Link>
            )}
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto max-sm:*:flex-auto">
          <DatasetSwitch />
          <BulkImagesButton />
          <CreateOrderButton />
        </div>
      </div>

      {/* Four plain stat tiles — the same numbers as the sidebar */}
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard label="Price & PO" value={groups.find((g) => g.id === "po")?.orders.length ?? 0} icon={<ClipboardList />} tone="neutral" href="/queue?group=po" />
        <StatCard label="Open exceptions" value={openExceptionCount} icon={<TriangleAlert />} tone="brand" href="/exceptions" />
        <StatCard label="Ready for release" value={groups.find((g) => g.id === "ready")?.orders.length ?? 0} icon={<BadgeCheck />} tone="brand" href="/queue?group=ready" />
        <StatCard label="Released · 7 days" value={released7} icon={<Truck />} tone="sage" href="/orders" />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Needs your action */}
        <section className={cn(cardSurface, "flex flex-col hover:translate-y-0")}>
          <header className="flex items-center gap-3 border-b border-line bg-slate-50/90 px-5 py-4">
            <span className="flex size-9 items-center justify-center rounded-xl bg-brand-600 text-white shadow-brand">
              <Inbox className="size-[18px]" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-[15px] font-semibold text-ink-900">Needs your action</h3>
            </div>
            <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-[12px] font-semibold text-brand-700 tabular-nums ring-1 ring-brand-100 ring-inset">{alertCount}</span>
          </header>
          {focus.length === 0 && firstRun ? (
            <FirstRunState
              variant="list"
              icon={<Inbox />}
              title="No orders yet"
              description="Create your first order — it lands here when it needs you."
              actions={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <CreateOrderButton />
                  <BulkImagesButton />
                </div>
              }
            />
          ) : focus.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center px-5 py-14 text-center">
              <span className="mb-3 flex size-12 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-1 ring-sage-200 ring-inset">
                <Check className="size-5" />
              </span>
              <p className="text-[14px] font-semibold text-ink-900">You&apos;re all caught up</p>
              <p className="text-caption mt-1">Orders ready for release and exceptions show up here the moment they reach you.</p>
            </div>
          ) : (
            <ul className="divide-y divide-line">
              <AnimatePresence initial={false}>
                {focus.map((a) => {
                  const old = now - Date.parse(a.at) > 86_400_000;
                  const isEx = a.kind === "exception";
                  return (
                    <motion.li
                      key={`${a.kind}-${a.id}`}
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: -12, height: 0 }}
                      transition={{ duration: 0.24, ease: EASE }}
                    >
                      <Link
                        href={isEx ? "/exceptions" : `/queue/${a.id}`}
                        className={cn("group flex items-center gap-3 px-5 py-3 transition-[background-color,box-shadow] duration-700 hover:bg-slate-50/70", a.o && live.has(a.o.id) && "bg-sky-50/80 shadow-[inset_3px_0_0_var(--color-sky-400)]")}
                      >
                        {isEx ? (
                          <span
                            className={cn(
                              "flex size-10 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset",
                              a.e.blocking ? "bg-red-50 text-red-600 ring-red-100" : "bg-amber-50 text-amber-600 ring-amber-100",
                            )}
                          >
                            <TriangleAlert className="size-[18px]" />
                          </span>
                        ) : (
                          <VehicleThumb order={a.o} className="h-10 w-[3.25rem] shrink-0 rounded-xl" />
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-semibold text-ink-900 group-hover:text-brand-700">{isEx ? a.e.reason : vehicleName(a.o)}</span>
                          <span className="block truncate text-[12px] text-ink-500">
                            {isEx
                              ? `${a.e.orderId}${a.o ? ` · ${vehicleName(a.o)}` : ""} · Exception${a.e.blocking ? " · blocking" : ""}`
                              : `${a.o.id} · ${a.o.customer.name}`}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "hidden shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset sm:inline-flex",
                            isEx ? (a.e.blocking ? "bg-red-50 text-red-700 ring-red-100" : "bg-amber-50 text-amber-700 ring-amber-200") : "bg-brand-50 text-brand-700 ring-brand-100",
                          )}
                        >
                          {stageOf(a.o)}
                        </span>
                        <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums ring-1 ring-inset", old ? "bg-amber-50 text-amber-700 ring-amber-200" : "bg-slate-50 text-ink-600 ring-slate-200")}>
                          <Clock className="size-3" />
                          {relative(a.at).replace(" ago", "")}
                        </span>
                        <ArrowRight className="size-4 shrink-0 text-ink-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-600" />
                      </Link>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
            </ul>
          )}
          {alertCount > focus.length && (
            <div className="mt-auto border-t border-line px-5 py-3 text-[12.5px] text-ink-500">
              Showing {focus.length} of {alertCount} ·{" "}
              <Link href="/queue?group=ready" className="font-semibold text-ink-700 hover:text-brand-600">
                Ready for release
              </Link>{" "}
              ·{" "}
              <Link href="/exceptions" className="font-semibold text-ink-700 hover:text-brand-600">
                Exceptions
              </Link>
            </div>
          )}
        </section>

        <div className="flex flex-col gap-5">
          <StageCard stages={queueStageRows(groups)} />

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
    </div>
  );
}
