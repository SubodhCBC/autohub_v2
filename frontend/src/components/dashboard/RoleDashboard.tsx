"use client";

import { can } from "@/domain/permissions";
import Link from "@/components/layout/PortalLink";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  CarFront,
  CircleDollarSign,
  ClipboardList,
  FileClock,
  Inbox,
  Plus,
  ReceiptText,
  TriangleAlert,
  Truck,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { buttonClasses } from "@/components/ui/FormControls";
import { Avatar } from "@/components/ui/Avatar";
import { StatCard } from "./StatCard";
import { ReceivablesAgeing } from "./ReceivablesAgeing";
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
  const teamEvents = db.audit.slice(0, 6);
  const waiting = queueCount(db, user.role);
  const live = useRecentlyChanged();
  const days7 = (iso?: string) => !!iso && now - Date.parse(iso) < 7 * 86_400_000;
  const count = (id: string) => groups.find((g) => g.id === id)?.orders.length ?? 0;
  const sum = (ids: string[]) => db.orders.filter((o) => ids.includes(o.id)).reduce((s, o) => s + (o.invoice?.balance ?? 0), 0);

  const kpis =
    user.role === "employee"
      ? [
          {
            label: "New orders",
            value: count("validate"),
            icon: <ClipboardList />,
            tone: "sky" as const,
          },
          {
            label: "Open exceptions",
            value: count("exceptions"),
            icon: <TriangleAlert />,
            tone: "red" as const,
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
              tone: "sky" as const,
            },
            {
              label: "With customer",
              value: count("po"),
              icon: <FileClock />,
              tone: "violet" as const,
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
              tone: "violet" as const,
            },
            {
              label: "Decided · 7 days",
              value: db.approvals.filter((a) => a.decidedBy === user.id && days7(a.decidedAt)).length,
              icon: <Activity />,
              tone: "sage" as const,
            },
            {
              label: "Pricing issues",
              value: count("exceptions"),
              icon: <TriangleAlert />,
              tone: "red" as const,
            },
          ];

  // One row per order (an order can sit in more than one group), most actionable groups first.
  const seen = new Set<string>();
  const focus = groups
    .filter((g) => g.id !== "reconcile")
    .flatMap((g) => g.orders.slice(0, 3).map((o) => ({ o, g })))
    .filter(({ o }) => !seen.has(o.id) && !!seen.add(o.id))
    .slice(0, 7);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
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

      <div className="mt-5 grid gap-5 xl:grid-cols-3 xl:items-start">
        <section className={cn(cardSurface, cardPadding, "xl:col-span-2")}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-section-title">Needs your action</h3>
            <Link href={queueHref} className="group flex items-center gap-1 text-[13px] font-semibold text-brand-600 hover:text-brand-700">
              Open queue <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
          {focus.length === 0 ? (
            <p className="rounded-xl bg-slate-50 px-4 py-8 text-center text-[13px] text-ink-500">You&apos;re all caught up.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {focus.map(({ o, g }) => (
                <li key={`${g.id}-${o.id}`}>
                  <Link
                    href={`/orders/${o.id}`}
                    className={cn(
                      "group -mx-2 flex items-center gap-3 rounded-xl px-2 py-3 transition-[background-color,box-shadow] duration-700 hover:bg-slate-50",
                      live.has(o.id) && "bg-sky-50/80 shadow-[inset_3px_0_0_var(--color-sky-400)]",
                    )}
                  >
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-ink-500 ring-1 ring-slate-200/80 ring-inset">
                      <CarFront className="size-[18px]" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-medium text-ink-800">
                        {o.id} · {vehicleName(o)}
                      </span>
                      <span className="text-caption block truncate">
                        {g.label} · {o.customer.name} · waiting {relative(o.updatedAt).replace(" ago", "")}
                      </span>
                    </span>
                    <StatusBadge order={o} />
                    <ArrowRight className="size-4 shrink-0 text-ink-400 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-5">
          {user.role !== "employee" && user.role !== "finance" && (
          <section className={cn(cardSurface, cardPadding)}>
            <h3 className="text-section-title mb-4">Queue at a glance</h3>
            <ul className="space-y-3">
              {groups.map((g) => {
                const max = Math.max(1, ...groups.map((x) => x.orders.length));
                return (
                  <li key={g.id}>
                    <div className="mb-1.5 flex items-center justify-between text-[13px]">
                      <span className="text-ink-600">{g.label}</span>
                      <span className="font-medium text-ink-800 tabular-nums">{g.orders.length}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                      <motion.div
                        className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-700"
                        initial={{ width: 0 }}
                        animate={{ width: `${(g.orders.length / max) * 100}%` }}
                        transition={{
                          type: "spring",
                          stiffness: 90,
                          damping: 20,
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
          )}

          <section className={cn(cardSurface, cardPadding)}>
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-section-title">Team activity</h3>
              <span className="inline-flex items-center gap-1.5 text-[12px] text-sage-700">
                <span className="size-1.5 rounded-full bg-sage-500" /> Live
              </span>
            </div>
            {teamEvents.length === 0 ? (
              <p className="text-caption">No activity yet.</p>
            ) : (
              <ol className="space-y-3.5">
                {teamEvents.map((ev) => (
                  <li key={ev.id} className="flex gap-3">
                    <Avatar name={userName(db, ev.actorId)} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] text-ink-600">
                        <span className="font-medium text-ink-800">{ev.actorId === user.id ? "You" : userName(db, ev.actorId)}</span> · {ev.action}
                      </p>
                      <p className="text-caption truncate">
                        {ev.orderId ?? "Workspace"} · {relative(ev.at)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
      {user.role === "finance" && <ReceivablesAgeing db={db} />}
    </motion.div>
  );
}
