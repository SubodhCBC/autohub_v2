"use client";

import { can } from "@/domain/permissions";
import { actionLabel } from "@/domain/workflow";
import Link from "@/components/layout/PortalLink";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  Check,
  CircleDollarSign,
  ClipboardList,
  Clock,
  FileClock,
  FileUp,
  Inbox,
  Plus,
  ReceiptText,
  TriangleAlert,
  Truck,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { buttonClasses } from "@/components/ui/FormControls";
import { Avatar } from "@/components/ui/Avatar";
import { StatCard } from "./StatCard";
import { ReceivablesAgeing } from "./ReceivablesAgeing";
import { CardTitle } from "./CardTitle";
import { DatasetSwitch } from "@/components/layout/DatasetSwitch";
import { FirstRunState } from "@/components/ui/FirstRunState";
import { StatusBadge } from "@/components/domain/badges";
import { queueCount, queueFor } from "@/domain/queue";
import { useRecentlyChanged } from "@/store/live";
import { deliveredAt, userName, vehicleName } from "@/domain/selectors";
import { useNow } from "@/hooks/useWorkspace";
import { greeting, moneyCompact, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database } from "@/types/domain";

/** Dashboard for Employee, Finance and Maker-Checker — built on the shared queues. */
export function RoleDashboard({ user, db }: { user: SessionUser; db: Database }) {
  const now = useNow();
  const groups = queueFor(db, user.role);
  const queueHref = user.role === "checker" ? "/approvals" : "/queue";
  const firstName = user.name.split(" ")[0];
  const today = new Date().toLocaleDateString("en-NZ", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  // Maker-Checker also shows Queue at a glance in that column, so fewer events keep both columns level.
  const teamEvents = db.audit.slice(0, 8);
  const waiting = queueCount(db, user.role);
  const live = useRecentlyChanged();
  // Day one: nothing has been captured yet.
  const firstRun = db.orders.length === 0;
  const days7 = (iso?: string) => !!iso && now - Date.parse(iso) < 7 * 86_400_000;
  const count = (id: string) => groups.find((g) => g.id === id)?.orders.length ?? 0;
  // Exceptions live on their own page; the tile counts the orders with one this role owns.
  const withExceptions = new Set(db.exceptions.filter((e) => e.status === "open" && e.ownerRole === user.role).map((e) => e.orderId)).size;
  const sum = (ids: string[]) => db.orders.filter((o) => ids.includes(o.id)).reduce((s, o) => s + (o.invoice?.balance ?? 0), 0);

  const kpis =
    user.role === "employee"
      ? [
          {
            label: "New orders",
            value: count("validate"),
            icon: <ClipboardList />,
            tone: "neutral" as const,
          },
          {
            label: "Orders with exceptions",
            value: withExceptions,
            icon: <TriangleAlert />,
            tone: "brand" as const,
          },
          {
            label: "Ready for release",
            value: count("release"),
            icon: <BadgeCheck />,
            tone: "brand" as const,
          },
          {
            label: "Delivered · 7 days",
            value: db.orders.filter((o) => days7(deliveredAt(o))).length,
            icon: <Truck />,
            tone: "sage" as const,
          },
        ]
      : user.role === "finance"
        ? [
            {
              label: "To quote",
              value: count("verify"),
              icon: <ReceiptText />,
              tone: "neutral" as const,
            },
            {
              label: "With customer",
              value: count("po"),
              icon: <FileClock />,
              tone: "neutral" as const,
            },
            {
              label: "Awaiting payment",
              value: moneyCompact(sum(groups.find((g) => g.id === "payment")?.orders.map((o) => o.id) ?? [])),
              icon: <CircleDollarSign />,
              tone: "amber" as const,
            },
            {
              label: "Payment received",
              value: count("dispatch"),
              icon: <BadgeCheck />,
              tone: "sage" as const,
            },
          ]
        : [
            {
              label: "Release approval",
              value: count("release"),
              icon: <BadgeCheck />,
              tone: "brand" as const,
            },
            {
              label: "Price approval",
              value: count("charges"),
              icon: <ReceiptText />,
              tone: "neutral" as const,
            },
            {
              label: "My decisions · 7 days",
              value: db.approvals.filter((a) => a.decidedBy === user.id && days7(a.decidedAt)).length,
              icon: <Activity />,
              tone: "sage" as const,
            },
            {
              label: "Orders with exceptions",
              value: withExceptions,
              icon: <TriangleAlert />,
              tone: "brand" as const,
            },
          ];

  // One row per order (an order can sit in more than one group), most actionable groups first.
  const seen = new Set<string>();
  const focus = groups
    .filter((g) => g.id !== "reconcile")
    .flatMap((g) => g.orders.slice(0, 3).map((o) => ({ o, g })))
    .filter(({ o }) => !seen.has(o.id) && !!seen.add(o.id))
    .slice(0, 8);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">
            {greeting()}, {firstName}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-sm text-ink-500">
            <span>{today}</span>
            {waiting > 0 && (
              <Link
                href={queueHref}
                className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-0.5 text-[12px] font-medium text-brand-700 ring-1 ring-brand-100 ring-inset hover:bg-brand-100"
              >
                <span className="relative flex size-1.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-500 opacity-60" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-brand-600" />
                </span>
                {waiting} {waiting === 1 ? "order" : "orders"} in your queue
              </Link>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DatasetSwitch />
          <Link href={queueHref} className={buttonClasses("secondary", "md")}>
            <Inbox /> {user.role === "checker" ? "Approvals" : "My work queue"}
          </Link>
          {can(user.role, "orders.capture") && (
            <Link href="/orders/new" className={buttonClasses("primary", "md")}>
              <Plus /> Create order
            </Link>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {kpis.map((k) => (
          <StatCard key={k.label} label={k.label} value={k.value} icon={k.icon} tone={k.tone} href={queueHref} />
        ))}
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {/* Needs your action */}
        <section className={cn(cardSurface, "flex h-full flex-col")}>
          <CardTitle
            accent
            icon={<Inbox />}
            title="Needs your action"
          />
          {focus.length === 0 && firstRun ? (
            <div className="flex-1 border-t border-line">
              <FirstRunState
                variant="list"
                icon={<Inbox />}
                title="No orders yet"
                description="Create your first order — it lands here when it needs you."
                actions={
                  can(user.role, "orders.capture") && (
                    <>
                      <Link href="/orders/new" className={buttonClasses("primary", "md")}>
                        <Plus /> Create order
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
            </div>
          ) : focus.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center border-t border-line px-5 py-12 text-center">
              <span className="mb-3 flex size-11 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-1 ring-sage-200 ring-inset">
                <Check className="size-5" />
              </span>
              <p className="text-[14px] font-semibold text-ink-900">You&apos;re all caught up</p>
            </div>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {focus.map(({ o, g }) => {
                const old = now - Date.parse(o.updatedAt) > 86_400_000;
                return (
                  <li key={`${g.id}-${o.id}`}>
                    <Link
                      href={user.role === "checker" ? `/approvals/${o.id}` : `/queue/${o.id}`}
                      className={cn(
                        "group flex items-center gap-3 px-5 py-2.5 transition-[background-color,box-shadow] duration-700 hover:bg-slate-50/70",
                        live.has(o.id) && "bg-sky-50/80 shadow-[inset_3px_0_0_var(--color-sky-400)]",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-semibold text-ink-900">{vehicleName(o)}</span>
                        <span className="block truncate text-[12px] text-ink-500">
                          {o.id} · {o.customer.name}
                        </span>
                      </span>
                      <span className="hidden sm:inline-flex">
                        <StatusBadge order={o} />
                      </span>
                      <span
                        className={cn(
                          "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums ring-1 ring-inset",
                          old ? "bg-amber-50 text-amber-700 ring-amber-200" : "bg-slate-50 text-ink-600 ring-slate-200",
                        )}
                      >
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
              <Link href={queueHref} className="font-semibold text-ink-700 hover:text-brand-600">
                open the queue
              </Link>
            </div>
          )}
        </section>

        <div className="flex flex-col gap-4">
          {/* Team activity */}
          <section className={cn(cardSurface, "flex flex-1 flex-col")}>
            <CardTitle
              icon={<Activity />}
              title="Team activity"
              right={
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-sage-50 px-2.5 py-1 text-[12px] font-medium text-sage-700 ring-1 ring-sage-200 ring-inset">
                  <span className="size-1.5 rounded-full bg-sage-500" /> Live
                </span>
              }
            />
            {teamEvents.length === 0 ? (
              <p className="border-t border-line px-5 py-10 text-center text-[13px] text-ink-500">No activity yet.</p>
            ) : (
              <ol className="divide-y divide-line border-t border-line">
                {teamEvents.map((ev) => {
                  const who = ev.actorId === user.id ? "You" : userName(db, ev.actorId);
                  return (
                    <li key={ev.id} className="flex items-center gap-3 px-5 py-2.5">
                      <Avatar name={userName(db, ev.actorId)} size="sm" />
                      <p className="min-w-0 flex-1 truncate text-[13px] text-ink-700">
                        <span className="font-semibold text-ink-900">{who}</span> · {actionLabel(ev.action)}
                        <span className="text-ink-400"> · {ev.orderId ?? "Workspace"}</span>
                      </p>
                      <span className="text-caption shrink-0">{relative(ev.at).replace(" ago", "")}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      </div>
      {user.role === "finance" && <ReceivablesAgeing db={db} />}
    </motion.div>
  );
}
