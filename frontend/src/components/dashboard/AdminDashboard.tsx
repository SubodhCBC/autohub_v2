"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { CountUp, maybeCountUp } from "@/components/motion/CountUp";
import { chartTransition } from "@/lib/motion";
import { cardSurface } from "@/lib/surfaces";
import Link from "@/components/layout/PortalLink";
import {
  AlarmClock,
  CalendarClock,
  HandCoins,
  Timer,
  ArrowRight,
  ChartColumn,
  CircleCheck,
  CircleDollarSign,
  ClipboardList,
  Clock,
  ImageOff,
  TriangleAlert,
  Truck,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/FormControls";
import { ColumnChart } from "@/components/charts/ColumnChart";
import { Donut } from "@/components/charts/Donut";
import { StatCard } from "./StatCard";
import { CardTitle } from "./CardTitle";
import { DatasetSwitch } from "@/components/layout/DatasetSwitch";
import { useNow } from "@/hooks/useWorkspace";
import { adminKpis, collections, exceptionsBadgeCount, hasVehicleImages, paymentPosition, vehicleName, weeklyThroughput } from "@/domain/selectors";
import { date, greeting, money, moneyCompact } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database } from "@/types/domain";

// Low-colour pair (light surface): booked = soft grey context, released = Autohub red.
const SERIES = [
  { key: "booked" as const, label: "Booked", color: "#cfd2d9" },
  { key: "released" as const, label: "Released", color: "#e5271a" },
];

/**
 * The same payment names as Invoices & payments and the work queues. Two states only:
 * recording a payment clears it, so nothing sits "paid but not cleared".
 */
const PAY = [
  { key: "cleared", label: "Payment cleared", color: "#12b76a", icon: CircleCheck },
  { key: "awaiting", label: "Awaiting payment", color: "#f59e0b", icon: Clock },
] as const;

/** Invoiced orders split by payment state — the same names and counts as the queues and Invoices & payments. */
function PaymentPosition({ db }: { db: Database }) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const pos = paymentPosition(db);
  // No separate "on hold" row: a held balance is still owed, so it counts as awaiting payment here.
  const pay = {
    ...pos,
    awaiting: pos.awaiting + pos.held,
    count: { ...pos.count, awaiting: pos.count.awaiting + pos.count.held },
  };
  const activeSlice = activeKey ? PAY.find((p) => p.key === activeKey) : undefined;
  const centerPct = activeSlice
    ? Math.round((pay[activeSlice.key] / Math.max(1, pay.total)) * 100)
    : pay.clearedPct;
  const centerLabel = activeSlice ? `${pay.count[activeSlice.key]} orders` : "cleared";

  return (
    <section className={cn(cardSurface, "flex flex-col")}>
      <CardTitle
        icon={<Wallet />}
        title="Payment position"
        right={
          <Link href="/invoices" className="group flex shrink-0 items-center gap-1 text-[13px] font-semibold text-brand-600 hover:text-brand-700">
            Invoices &amp; payments <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        }
      />
      <div className="flex flex-col items-center gap-5 border-t border-line px-5 py-4 sm:flex-row sm:gap-6">
        <Donut
          size={112}
          thickness={13}
          ariaLabel={`Payment position: ${pay.clearedPct}% cleared`}
          slices={PAY.map((p) => ({ key: p.key, value: pay[p.key], color: p.color }))}
          activeKey={activeKey}
          onHover={setActiveKey}
        >
          <span className="text-[20px] leading-none font-semibold tracking-tight text-ink-900 tabular-nums"><CountUp value={`${centerPct}%`} /></span>
          <span className="text-caption mt-1 max-w-[72px] truncate">{centerLabel}</span>
        </Donut>
        <ul className="w-full min-w-0 flex-1 divide-y divide-line">
          {PAY.map(({ key, label, color, icon: Icon }) => {
            const isActive = activeKey === key;
            return (
              <li
                key={key}
                onMouseEnter={() => setActiveKey(key)}
                onMouseLeave={() => setActiveKey(null)}
                className={cn(
                  "flex cursor-default items-center gap-3 rounded-lg px-2 py-2 transition-colors first:pt-2 last:pb-2",
                  isActive && "bg-slate-50",
                )}
              >
                <span className="h-6 w-1 shrink-0 rounded-full transition-transform duration-200" style={{ background: color, transform: isActive ? "scaleY(1.15)" : undefined }} />
                <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-ink-600">
                  <Icon className="size-4 shrink-0" style={{ color }} />
                  <span className="truncate">{label}</span>
                  <span className="shrink-0 rounded-md bg-slate-100 px-1.5 text-[11px] leading-[18px] font-semibold text-ink-500 tabular-nums" title="Orders">
                    {pay.count[key]}
                  </span>
                </span>
                <span className="shrink-0 text-[15px] font-semibold text-ink-900 tabular-nums"><CountUp value={money(pay[key])} /></span>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="mt-auto border-t border-line px-5 py-3">
        <div className="mb-2 flex items-baseline justify-between text-[12.5px] text-ink-500">
          <span>Total invoiced</span>
          <span className="text-[15px] font-semibold text-ink-900 tabular-nums">{money(pay.total)}</span>
        </div>
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-slate-100">
          {PAY.map(({ key, color }, i) =>
            pay[key] > 0 ? (
              <motion.span
                key={key}
                className="h-full"
                style={{ background: color }}
                initial={{ width: 0 }}
                animate={{ width: `${(pay[key] / Math.max(1, pay.total)) * 100}%` }}
                transition={chartTransition(0.15 + i * 0.08)}
              />
            ) : null,
          )}
        </div>
      </div>
    </section>
  );
}

/**
 * Overdue & collections: invoices past their due date, what falls due this week, how long customers
 * take to pay and what came in this month — then the most overdue invoices, oldest first.
 */
function OverdueCollections({ db }: { db: Database }) {
  const now = useNow();
  const c = collections(db, now);
  const tiles = [
    { label: "Overdue", value: moneyCompact(c.overdueValue), sub: `${c.overdue.length} invoice${c.overdue.length === 1 ? "" : "s"} past due`, tone: c.overdue.length ? "text-red-600" : "text-ink-900", icon: AlarmClock },
    { label: "Due in 7 days", value: moneyCompact(c.dueSoon.value), sub: `${c.dueSoon.count} invoice${c.dueSoon.count === 1 ? "" : "s"}`, tone: "text-ink-900", icon: CalendarClock },
    { label: "Avg. days to pay", value: c.avgDaysToPay === null ? "—" : `${c.avgDaysToPay.toFixed(1)}d`, sub: c.paidCount ? `${c.paidCount} paid in full · 90 days` : "Nothing paid in 90 days", tone: "text-ink-900", icon: Timer },
    { label: "Collected this month", value: moneyCompact(c.collected.value), sub: `${c.collected.count} payment${c.collected.count === 1 ? "" : "s"} recorded`, tone: "text-sage-700", icon: HandCoins },
  ];
  // Every overdue invoice is listed; the list scrolls inside the card at about five rows, so a
  // long tail stays reachable instead of being cut off, and the card keeps its place on the page.
  const shown = c.overdue;
  return (
    <section className={cn(cardSurface, "mt-4 flex flex-col")}>
      <CardTitle
        icon={<AlarmClock />}
        title="Overdue & collections"
        right={
          <div className="flex shrink-0 items-center gap-2.5">
            {shown.length > 0 && (
              <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11.5px] font-semibold text-red-700 ring-1 ring-red-100 ring-inset tabular-nums">
                {shown.length} overdue
              </span>
            )}
            <Link href="/invoices" className="group flex shrink-0 items-center gap-1 text-[13px] font-semibold text-brand-600 hover:text-brand-700">
              Invoices &amp; payments <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
        }
      />
      <div className="grid grid-cols-2 divide-line border-t border-line lg:grid-cols-4 lg:divide-x">
        {tiles.map(({ label, value, sub, tone, icon: Icon }) => (
          <div key={label} className="px-5 py-4">
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink-500">
              <Icon className="size-3.5 text-ink-400" /> {label}
            </p>
            <p className={cn("mt-1.5 text-[22px] leading-none font-semibold tracking-[-0.02em] tabular-nums", tone)}>{maybeCountUp(value)}</p>
            <p className="text-caption mt-1.5">{sub}</p>
          </div>
        ))}
      </div>
      <div className="border-t border-line">
        {shown.length === 0 ? (
          <p className="flex items-center gap-2 px-5 py-4 text-[13px] text-sage-700">
            <CircleCheck className="size-4" /> No overdue invoices — every customer is within terms.
          </p>
        ) : (
          <ul className="scrollbar-thin max-h-[17.5rem] divide-y divide-line overflow-y-auto overscroll-contain">
            {shown.map(({ order: o, dueAt, days, balance }) => (
              <li key={o.id}>
                <Link href={`/orders/${o.id}`} className="group flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-slate-50/70">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 ring-1 ring-red-100 ring-inset">
                    <AlarmClock className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium text-ink-800 group-hover:text-brand-700">
                      {o.invoice?.invoiceNo} · {o.customer.name}
                    </p>
                    <p className="text-caption truncate">
                      {o.id} · {vehicleName(o)} · due {date(dueAt)}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-red-50 px-2 py-0.5 text-[11.5px] font-semibold text-red-700 ring-1 ring-red-100 ring-inset tabular-nums">
                    {days === 0 ? "due today" : `${days}d overdue`}
                  </span>
                  <span className="w-24 shrink-0 text-right text-[14px] font-semibold text-ink-900 tabular-nums">{money(balance)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function AdminDashboard({ user, db }: { user: SessionUser; db: Database }) {
  const k = adminKpis(db);
  const tp = weeklyThroughput(db, 8);
  const missingImages = db.orders.filter((o) => !hasVehicleImages(o)).length;

  const firstName = user.name.split(" ")[0];
  const today = new Date().toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "long" });

  return (
    <div>
      {/* Greeting */}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink-900">
            {greeting()}, {firstName}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-sm text-ink-500">
            <span>{today}</span>
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto max-sm:*:flex-auto">
          <DatasetSwitch />
          {missingImages > 0 && (
            <Link href="/orders/images" className={buttonClasses("secondary", "md")}>
              <ImageOff className="size-4 text-amber-600" />
              <span>Missing images</span>
              <span className="rounded-full bg-amber-100 px-1.5 py-px text-[11px] font-semibold text-amber-800 tabular-nums">{missingImages.toLocaleString()}</span>
            </Link>
          )}
          <Link href="/exceptions" className={buttonClasses("primary", "md")}>
            <TriangleAlert /> Review exceptions
          </Link>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Active orders" value={k.active.value} icon={<ClipboardList />} tone="neutral" href="/orders" />
        <StatCard label="Awaiting Payment" value={moneyCompact(k.awaiting.value)} icon={<CircleDollarSign />} tone="amber" href="/invoices" />
        <StatCard label="Open exceptions" value={exceptionsBadgeCount(db, user.role)} icon={<TriangleAlert />} tone="red" href="/exceptions" />
        <StatCard label="Released · 30 days" value={k.released.value} icon={<Truck />} tone="sage" href="/orders?stage=released" />
      </div>

      {/* Money and throughput side by side */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <PaymentPosition db={db} />
        <section className={cn(cardSurface, "flex flex-col")}>
          <CardTitle icon={<ChartColumn />} title="Weekly throughput" right={<Badge variant="success">{k.released.value} released · 30 days</Badge>} />
          <div className="flex-1 border-t border-line px-5 pt-3 pb-4">
            <ColumnChart data={tp} series={SERIES} height={180} ariaLabel="Weekly orders booked and vehicles released, last 8 weeks" />
          </div>
        </section>
      </div>

      {/* Money owed past its due date, and money coming in */}
      <OverdueCollections db={db} />
    </div>
  );
}
