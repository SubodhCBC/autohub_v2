"use client";

import { EXCEPTION_TYPE_LABEL } from "@/components/domain/badges";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import Link from "@/components/layout/PortalLink";
import { motion } from "framer-motion";
import {
  Activity,
  ArrowRight,
  ChartColumn,
  Wallet,
  BadgeCheck,
  CircleCheck,
  CircleDollarSign,
  CirclePause,
  ClipboardList,
  Clock,
  Lock,
  ScrollText,
  Ship,
  TriangleAlert,
  Truck,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/FormControls";
import { ColumnChart } from "@/components/charts/ColumnChart";
import { Donut } from "@/components/charts/Donut";
import { StatCard } from "./StatCard";
import { Pagination } from "@/components/ui/Pagination";
import { usePaged } from "@/hooks/useWorkspace";
import {
  adminKpis,
  blockedReleases,
  incomingVoyages,
  openExceptions,
  paymentPosition,
  userName,
  vehicleName,
  weeklyThroughput,
} from "@/domain/selectors";
import { date, greeting, money, moneyCompact, relative } from "@/lib/format";
import { ROLE_LABELS, type SessionUser } from "@/types/auth";
import type { Database } from "@/types/domain";

// Validated pair (light surface): booked = blue, delivered = Autohub crimson.
const SERIES = [
  { key: "booked" as const, label: "Booked", color: "#3b6fd4" },
  { key: "delivered" as const, label: "Delivered", color: "#be2a2e" },
];


function Panel({
  title,
  subtitle,
  icon,
  action,
  className,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn(cardSurface, cardPadding, className)}>
      <div className="mb-5 flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {icon && (
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-ink-700 ring-1 ring-slate-200/80 ring-inset [&_svg]:size-[17px]">
              {icon}
            </span>
          )}
          <div className="min-w-0">
            <h2 className="text-section-title truncate">{title}</h2>
            {subtitle && <p className="text-caption truncate">{subtitle}</p>}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function PanelLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="group flex shrink-0 items-center gap-1 text-[13px] font-semibold text-brand-600 transition-colors hover:text-brand-700"
    >
      {children}
      <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

export function AdminDashboard({ user, db }: { user: SessionUser; db: Database }) {
  const k = adminKpis(db);
  const tp = weeklyThroughput(db, 8);
  const pay = paymentPosition(db);
  const exceptions = openExceptions(db);
  const blocked = blockedReleases(db);
  const approvals = db.approvals.filter((a) => a.status === "pending").slice(0, 4);
  const voyages = usePaged(incomingVoyages(db));
  const activity = db.audit.slice(0, 6);
  const order = (id?: string) => db.orders.find((o) => o.id === id);

  const firstName = user.name.split(" ")[0];
  const attention = exceptions.filter((e) => e.blocking).length + db.approvals.filter((a) => a.status === "pending").length;
  const today = new Date().toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "long" });

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
      {/* Greeting */}
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">
            {greeting()}, {firstName}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-sm text-ink-500">
            <span>{today}</span>
            {attention > 0 && (
              <Link
                href="/exceptions"
                className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-0.5 text-[12px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset hover:bg-brand-100"
              >
                <span className="relative flex size-1.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-500 opacity-60" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-brand-600" />
                </span>
                {attention} items need attention
              </Link>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/audit" className={buttonClasses("secondary", "md")}>
            <ScrollText /> Audit trail
          </Link>
          <Link href="/exceptions" className={buttonClasses("primary", "md")}>
            <TriangleAlert /> Review exceptions
          </Link>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5 [&>*:last-child]:col-span-2 lg:[&>*:last-child]:col-span-1">
        <StatCard label="Active orders" value={k.active.value} icon={<ClipboardList />} tone="sky" href="/orders" />
        <StatCard label="Vehicles at sea" value={k.atSea.value} icon={<Ship />} tone="violet" href="/orders" />
        <StatCard label="Awaiting payment" value={moneyCompact(k.awaiting.value)} icon={<CircleDollarSign />} tone="amber" href="/finance" />
        <StatCard label="Open exceptions" value={k.exceptions.value} icon={<TriangleAlert />} tone="red" href="/exceptions" />
        <StatCard label="Delivered · 30 days" value={k.delivered.value} icon={<Truck />} tone="sage" href="/orders" />
      </div>

      {/* Throughput */}
      <div className="mt-5">
        <Panel
          title="Weekly throughput"
          subtitle="Orders booked vs vehicles delivered · last 8 weeks"
          icon={<ChartColumn />}
          action={<Badge variant="success" size="md">{k.delivered.value} delivered this month</Badge>}
        >
          <ColumnChart data={tp} series={SERIES} ariaLabel="Weekly orders booked and vehicles delivered, last 8 weeks" />
        </Panel>
      </div>

      {/* Payments · exceptions · approvals */}
      <div className="mt-5 grid gap-5 lg:grid-cols-2 xl:grid-cols-3">
        <Panel title="Payment position" subtitle="Invoiced orders not yet delivered" icon={<Wallet />} action={<PanelLink href="/finance">Finance</PanelLink>}>
          <div className="flex items-center gap-6">
            <Donut
              ariaLabel={`Payment position: ${pay.clearedPct}% cleared`}
              slices={[
                { key: "cleared", value: pay.cleared, color: "#548264" },
                { key: "awaiting", value: pay.awaiting, color: "#f59e0b" },
                { key: "held", value: pay.held, color: "#dc2626" },
              ]}
            >
              <span className="text-[28px] leading-none font-medium tracking-tight text-ink-900 tabular-nums">{pay.clearedPct}%</span>
              <span className="text-caption mt-1">cleared</span>
            </Donut>
            <ul className="min-w-0 flex-1 space-y-3.5">
              {[
                { label: "Cleared", value: pay.cleared, color: "#548264", icon: CircleCheck },
                { label: "Awaiting", value: pay.awaiting, color: "#f59e0b", icon: Clock },
                { label: "On hold", value: pay.held, color: "#dc2626", icon: CirclePause },
              ].map(({ label, value, color, icon: Icon }) => (
                <li key={label} className="flex items-center gap-2.5">
                  <span className="h-8 w-1 rounded-full" style={{ background: color }} />
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[12px] text-ink-500">
                      <Icon className="size-3.5" /> {label}
                    </p>
                    <p className="text-[15px] font-medium text-ink-800 tabular-nums">{money(value)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Panel>

        <Panel title="Exceptions" subtitle={`${exceptions.length} open across all teams`} icon={<TriangleAlert />} action={<PanelLink href="/exceptions">View all</PanelLink>}>
          {blocked.length > 0 && (
            <div className="mb-4 flex items-start gap-3 rounded-xl border border-red-200 bg-red-50/70 px-3.5 py-3">
              <Lock className="mt-0.5 size-4 shrink-0 text-red-600" />
              <div>
                <p className="text-[13px] font-semibold text-red-700">
                  {blocked.length} release{blocked.length > 1 ? "s" : ""} blocked
                </p>
                <p className="text-[12px] text-red-600/90">Unresolved blocking exceptions or uncleared payment.</p>
              </div>
            </div>
          )}
          <ul className="divide-y divide-line">
            {exceptions.slice(0, 4).map((e) => (
              <li key={e.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                <span
                  className={cn(
                    "flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset",
                    e.blocking ? "bg-red-50 text-red-600 ring-red-100" : "bg-amber-50 text-amber-600 ring-amber-100",
                  )}
                >
                  {e.blocking ? <Lock className="size-3.5" /> : <TriangleAlert className="size-3.5" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-ink-800">{e.reason}</p>
                  <p className="text-caption mt-0.5">
                    {e.orderId} · {EXCEPTION_TYPE_LABEL[e.type]} · {ROLE_LABELS[e.ownerRole]}
                  </p>
                </div>
                <span className="text-caption shrink-0">{relative(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Awaiting approval" subtitle="Maker-checker queue" icon={<BadgeCheck />} action={<PanelLink href="/approvals">Open queue</PanelLink>} className="lg:col-span-2 xl:col-span-1">
          <ul className="divide-y divide-line">
            {approvals.map((a) => {
              const o = order(a.orderId);
              return (
                <li key={a.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <Avatar name={userName(db, a.requestedBy)} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink-800">{o ? vehicleName(o) : a.orderId}</p>
                    <p className="text-caption mt-0.5 truncate">
                      {a.orderId} · requested by {userName(db, a.requestedBy)}
                    </p>
                  </div>
                  <Badge variant={a.kind === "release" ? "brand" : "violet"}>
                    {a.kind === "release" ? "Release" : "Charge override"}
                  </Badge>
                </li>
              );
            })}
          </ul>
        </Panel>
      </div>

      {/* Voyages + activity */}
      <div className="mt-5 grid gap-5 xl:grid-cols-3">
        <Panel title="Incoming voyages" subtitle="Vessels carrying active orders" icon={<Ship />} className="xl:col-span-2">
          <div className="scrollbar-thin -mx-4 overflow-x-auto sm:-mx-5">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="border-y border-line bg-slate-50/70">
                  {["Vessel", "Route", "ETA", "Vehicles", "Status"].map((h, i) => (
                    <th key={h} className={cn("text-overline px-4 py-2.5 sm:px-5", i === 3 ? "text-right" : "text-left")}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {voyages.items.map((v) => (
                  <tr key={v.vessel + v.voyageNo} className="transition-colors hover:bg-slate-50/60">
                    <td className="px-4 py-3 sm:px-5">
                      <div className="flex items-center gap-3">
                        <span className="flex size-8 items-center justify-center rounded-lg bg-slate-100 text-ink-500">
                          <Ship className="size-4" />
                        </span>
                        <div>
                          <p className="font-medium text-ink-800">{v.vessel}</p>
                          <p className="text-caption">Voyage {v.voyageNo}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-ink-700 sm:px-5">
                      {v.origin} → {v.ports.join(", ")}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-ink-700 sm:px-5">
                      {date(v.eta)}
                      <span className="text-caption block">{relative(v.eta)}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-ink-800 tabular-nums sm:px-5">{v.vehicles}</td>
                    <td className="px-4 py-3 sm:px-5">
                      {v.arrived ? (
                        <Badge variant="success" dot>Arrived</Badge>
                      ) : (
                        <Badge variant="info" dot>At sea</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            className="-mx-4 -mb-4 sm:-mx-5 sm:-mb-5"
            page={voyages.page}
            pageSize={voyages.pageSize}
            total={voyages.total}
            onPageChange={voyages.setPage}
            itemLabel="voyages"
          />
        </Panel>

        <Panel title="Recent activity" subtitle="Live from the audit trail" icon={<Activity />} action={<PanelLink href="/audit">Audit trail</PanelLink>}>
          <ol className="relative space-y-4 before:absolute before:top-2 before:bottom-2 before:left-4 before:w-px before:bg-line">
            {activity.map((ev) => (
              <li key={ev.id} className="relative flex gap-3">
                <Avatar name={userName(db, ev.actorId)} size="sm" className="relative" />
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] text-ink-700">
                    <span className="font-medium text-ink-800">{userName(db, ev.actorId)}</span> · {ev.action}
                  </p>
                  <p className="text-caption mt-0.5 truncate">
                    {ev.orderId}
                    {ev.detail ? ` · ${ev.detail}` : ""}
                  </p>
                </div>
                <span className="text-caption shrink-0">{relative(ev.at)}</span>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
    </motion.div>
  );
}
