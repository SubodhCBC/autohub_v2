"use client";

import { useState } from "react";
import { APPROVAL_LABEL } from "@/components/domain/badges";
import { cardSurface } from "@/lib/surfaces";
import Link from "@/components/layout/PortalLink";
import { motion } from "framer-motion";
import {
  AlarmClock,
  CalendarClock,
  HandCoins,
  Timer,
  ArrowRight,
  BadgeCheck,
  ChartColumn,
  CircleCheck,
  Check,
  CircleDollarSign,
  ClipboardList,
  Clock,
  FilePen,
  PackageSearch,
  KeyRound,
  ScrollText,
  TriangleAlert,
  Truck,
  Wallet,
  ShieldAlert,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/FormControls";
import { ColumnChart } from "@/components/charts/ColumnChart";
import { Donut } from "@/components/charts/Donut";
import { StatCard } from "./StatCard";
import { AlertChip, CardTitle } from "./CardTitle";
import { useNow } from "@/hooks/useWorkspace";
import { adminKpis, collections, paymentPosition, userName, vehicleName, weeklyThroughput } from "@/domain/selectors";
import { date, greeting, money, moneyCompact, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { ApprovalKind, Database } from "@/types/domain";

// Low-colour pair (light surface): booked = soft grey context, released = Autohub red.
const SERIES = [
  { key: "booked" as const, label: "Booked", color: "#cfd2d9" },
  { key: "released" as const, label: "Released", color: "#e5271a" },
];

type PendingApproval = {
  id: string;
  kind: ApprovalKind;
  orderId: string;
  vehicle: string;
  note?: string;
  requester: string;
  at: string;
};

/** Approvals still waiting for a maker-checker decision, oldest first. */
function pendingApprovals(db: Database): PendingApproval[] {
  return db.approvals
    .filter((a) => a.status === "pending")
    .sort((a, b) => a.requestedAt.localeCompare(b.requestedAt))
    .map((a) => {
      const o = db.orders.find((x) => x.id === a.orderId);
      return {
        id: a.id,
        kind: a.kind,
        orderId: a.orderId,
        vehicle: o ? vehicleName(o) : a.orderId,
        note: a.requestNote,
        requester: userName(db, a.requestedBy),
        at: a.requestedAt,
      };
    });
}

/** Icon + tint per approval kind — release (the key gate) carries the brand colour. */
const APPROVAL_STYLE: Record<ApprovalKind, { icon: typeof BadgeCheck; tile: string }> = {
  release: { icon: KeyRound, tile: "bg-brand-50 text-brand-600 ring-brand-100" },
  order_change: { icon: FilePen, tile: "bg-slate-50 text-ink-600 ring-slate-200" },
  stock_check: { icon: PackageSearch, tile: "bg-slate-50 text-ink-600 ring-slate-200" },
  inspection: { icon: ShieldAlert, tile: "bg-amber-50 text-amber-700 ring-amber-100" },
};

const ROWS = 5;

/** The same payment names as Invoices & payments and the work queues. */
const PAY = [
  { key: "cleared", label: "Payment cleared", color: "#12b76a", icon: CircleCheck },
  { key: "completed", label: "Payment Completed", color: "#0ea5e9", icon: BadgeCheck },
  { key: "awaiting", label: "Awaiting payment", color: "#f59e0b", icon: Clock },
] as const;

/** Orders with a PO, not yet released, split by payment state. */
function PaymentPosition({ db }: { db: Database }) {
  const pos = paymentPosition(db);
  // No separate "on hold" row: a held balance is still owed, so it counts as awaiting payment here.
  const pay = {
    ...pos,
    awaiting: pos.awaiting + pos.held,
    count: { ...pos.count, awaiting: pos.count.awaiting + pos.count.held },
  };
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
        >
          <span className="text-[20px] leading-none font-semibold tracking-tight text-ink-900 tabular-nums">{pay.clearedPct}%</span>
          <span className="text-caption mt-1">cleared</span>
        </Donut>
        <ul className="w-full min-w-0 flex-1 divide-y divide-line">
          {PAY.map(({ key, label, color, icon: Icon }) => (
            <li key={key} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
              <span className="h-6 w-1 shrink-0 rounded-full" style={{ background: color }} />
              <span className="flex flex-1 items-center gap-1.5 text-[13px] text-ink-600">
                <Icon className="size-4" style={{ color }} /> {label}
                <span className="rounded-md bg-slate-100 px-1.5 text-[11px] leading-[18px] font-semibold text-ink-500 tabular-nums" title="Orders">
                  {pay.count[key]}
                </span>
              </span>
              <span className="text-[15px] font-semibold text-ink-900 tabular-nums">{money(pay[key])}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="mt-auto border-t border-line px-5 py-3">
        <div className="mb-2 flex items-baseline justify-between text-[12.5px] text-ink-500">
          <span>Total invoiced</span>
          <span className="text-[15px] font-semibold text-ink-900 tabular-nums">{money(pay.total)}</span>
        </div>
        <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-slate-100">
          {PAY.map(({ key, color }) =>
            pay[key] > 0 ? <span key={key} className="h-full" style={{ width: `${(pay[key] / Math.max(1, pay.total)) * 100}%`, background: color }} /> : null,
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
  const shown = c.overdue.slice(0, 5);
  return (
    <section className={cn(cardSurface, "mt-4 flex flex-col")}>
      <CardTitle
        icon={<AlarmClock />}
        title="Overdue & collections"
        right={
          <Link href="/invoices" className="group flex shrink-0 items-center gap-1 text-[13px] font-semibold text-brand-600 hover:text-brand-700">
            Invoices &amp; payments <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        }
      />
      <div className="grid grid-cols-2 divide-line border-t border-line lg:grid-cols-4 lg:divide-x">
        {tiles.map(({ label, value, sub, tone, icon: Icon }) => (
          <div key={label} className="px-5 py-4">
            <p className="flex items-center gap-1.5 text-[12px] font-medium text-ink-500">
              <Icon className="size-3.5 text-ink-400" /> {label}
            </p>
            <p className={cn("mt-1.5 text-[22px] leading-none font-semibold tracking-[-0.02em] tabular-nums", tone)}>{value}</p>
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
          <ul className="divide-y divide-line">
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

/** Sign-offs waiting on the maker-checker, oldest first. */
function AwaitingApproval({ items }: { items: PendingApproval[] }) {
  const now = useNow();
  // Admin has no Approvals page, so the full list opens here rather than behind a "see all" link.
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, ROWS);

  return (
    <section id="attention" className={cn(cardSurface, "flex h-full scroll-mt-24 flex-col")}>
      <CardTitle
        accent
        icon={<BadgeCheck />}
        title="Awaiting approval"
        right={
          items.length > 0 && (
            <AlertChip>{items.length}</AlertChip>
          )
        }
      />

      {shown.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center border-t border-line px-5 py-12 text-center">
          <span className="mb-3 flex size-11 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-1 ring-sage-200 ring-inset">
            <Check className="size-5" />
          </span>
          <p className="text-[14px] font-semibold text-ink-900">Nothing awaiting approval</p>
        </div>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {shown.map((a) => {
            const style = APPROVAL_STYLE[a.kind];
            const Icon = style.icon;
            const old = now - Date.parse(a.at) > 86_400_000;
            return (
              <li key={a.id}>
                <Link href={`/orders/${a.orderId}`} className="group flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-slate-50/70">
                  <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset", style.tile)}>
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-semibold text-ink-900">{a.vehicle}</p>
                    <p className="flex min-w-0 items-center gap-1.5 text-[12px] text-ink-500">
                      <span className="shrink-0 font-medium text-ink-700">{APPROVAL_LABEL[a.kind]}</span>
                      <span className="shrink-0">· {a.orderId} ·</span>
                      <Avatar name={a.requester} size="xs" className="shrink-0 [&>span]:ring-0" />
                      <span className="truncate">{a.requester}</span>
                    </p>
                  </div>
                  <span
                    className={cn(
                      "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums ring-1 ring-inset",
                      old ? "bg-amber-50 text-amber-700 ring-amber-200" : "bg-slate-50 text-ink-600 ring-slate-200",
                    )}
                  >
                    <Clock className="size-3" />
                    {relative(a.at).replace(" ago", "")}
                  </span>
                  <ArrowRight className="size-4 shrink-0 text-ink-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-600" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      {items.length > ROWS && (
        <div className="mt-auto border-t border-line px-5 py-3 text-[12.5px] text-ink-500">
          {all ? `Showing all ${items.length}` : `Showing ${ROWS} of ${items.length}`} ·{" "}
          <button type="button" onClick={() => setAll((v) => !v)} className="font-semibold text-ink-700 hover:text-brand-600">
            {all ? "show less" : "see all"}
          </button>
        </div>
      )}
    </section>
  );
}

export function AdminDashboard({ user, db }: { user: SessionUser; db: Database }) {
  const k = adminKpis(db);
  const tp = weeklyThroughput(db, 8);
  const pending = pendingApprovals(db);

  const firstName = user.name.split(" ")[0];
  const today = new Date().toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "long" });

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
      {/* Greeting */}
      <div className="mb-5 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-[28px] leading-tight font-bold tracking-[-0.035em] text-ink-900">
            {greeting()}, {firstName}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-sm text-ink-500">
            <span>{today}</span>
            {pending.length > 0 && (
              <a
                href="#attention"
                className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 px-2.5 py-0.5 text-[12px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset hover:bg-brand-100"
              >
                <span className="relative flex size-1.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-500 opacity-60" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-brand-600" />
                </span>
                {pending.length} pending {pending.length === 1 ? "approval" : "approvals"}
              </a>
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
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Active orders" value={k.active.value} icon={<ClipboardList />} tone="neutral" href="/orders" />
        <StatCard label="Awaiting Payment" value={moneyCompact(k.awaiting.value)} icon={<CircleDollarSign />} tone="amber" href="/invoices" />
        <StatCard label="Open exceptions" value={k.exceptions.value} icon={<TriangleAlert />} tone="red" href="/exceptions" />
        <StatCard label="Released · 30 days" value={k.released.value} icon={<Truck />} tone="sage" href="/orders?stage=released" />
      </div>

      {/* Sign-offs on the left; money and throughput stacked on the right — one screen */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <AwaitingApproval items={pending} />
        <div className="flex flex-col gap-4">
          <PaymentPosition db={db} />
          <section className={cn(cardSurface, "flex-1")}>
            <CardTitle icon={<ChartColumn />} title="Weekly throughput" right={<Badge variant="success">{k.released.value} released · 30 days</Badge>} />
            <div className="border-t border-line px-5 pt-3 pb-4">
              <ColumnChart data={tp} series={SERIES} height={130} ariaLabel="Weekly orders booked and vehicles released, last 8 weeks" />
            </div>
          </section>
        </div>
      </div>

      {/* Money owed past its due date, and money coming in */}
      <OverdueCollections db={db} />
    </motion.div>
  );
}
