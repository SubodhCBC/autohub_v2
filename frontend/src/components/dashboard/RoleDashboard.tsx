"use client";

import { AnimatePresence, motion } from "framer-motion";
import { BulkImagesButton, CreateOrderButton } from "@/components/domain/CreateOrderChooser";
import { EASE } from "@/lib/motion";
import { actionLabel } from "@/domain/workflow";
import Link from "@/components/layout/PortalLink";
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  Check,
  CircleDollarSign,
  ClipboardList,
  Clock,
  Inbox,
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
import { CheckerRequestBadge, StatusBadge } from "@/components/domain/badges";
import { VehicleThumb } from "@/components/domain/VehicleThumb";
import type { ApprovalKind } from "@/types/domain";
import { approvalGroups, queueCount, queueFor } from "@/domain/queue";
import { queueStageRows, StageCard, type StageRow } from "./StageCard";
import { useRecentlyChanged } from "@/store/live";
import { myOpenExceptions, releasedAt, userName, vehicleName } from "@/domain/selectors";
import { useNow } from "@/hooks/useWorkspace";
import { greeting, relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database } from "@/types/domain";

/** Dashboard for Employee, Finance and Checker — built on the shared queues. */
export function RoleDashboard({ user, db }: { user: SessionUser; db: Database }) {
  const now = useNow();
  const groups = queueFor(db, user.role);
  const queueHref = user.role === "checker" ? "/approvals?group=pending" : "/queue";
  const firstName = user.name.split(" ")[0];
  const today = new Date().toLocaleDateString("en-NZ", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });
  // Orders by stage sits above Team activity in that column, so fewer events keep both columns level.
  const teamEvents = db.audit.slice(0, 6);
  const isChecker = user.role === "checker";
  // Checker: the same Approvals groups as the sidebar (All · Pending · Approved).
  const approvals = approvalGroups(db);
  const pendingApprovals = approvals.find((g) => g.id === "pending")?.approvals ?? [];
  // One row per order with a request waiting for the checker, oldest first (same order as Approvals › Pending).
  const checkerFocus = [...new Map(pendingApprovals.map((a) => [a.orderId, a])).values()]
    .map((a) => ({ a, o: db.orders.find((x) => x.id === a.orderId) }))
    .filter((x): x is { a: (typeof pendingApprovals)[number]; o: NonNullable<typeof x.o> } => !!x.o);
  const waiting = isChecker ? checkerFocus.length : queueCount(db, user.role);
  const live = useRecentlyChanged();
  // Day one: nothing has been captured yet.
  const firstRun = db.orders.length === 0;
  const days7 = (iso?: string) => !!iso && now - Date.parse(iso) < 7 * 86_400_000;
  const count = (id: string) => groups.find((g) => g.id === id)?.orders.length ?? 0;
  // Exceptions live on their own page; the tile counts the orders with one this role owns.
  // Same number as the sidebar's Exceptions badge (open exceptions your team owns).
  const withExceptions = myOpenExceptions(db, user.role).length;

  const kpis =
    user.role === "employee"
      ? [
          { label: "Price & PO", value: count("po"), icon: <ClipboardList />, tone: "neutral" as const },
          { label: "Open exceptions", value: withExceptions, icon: <TriangleAlert />, tone: "brand" as const },
          { label: "Ready for release", value: count("ready"), icon: <BadgeCheck />, tone: "brand" as const },
          { label: "Released · 7 days", value: db.orders.filter((o) => days7(releasedAt(o))).length, icon: <Truck />, tone: "sage" as const },
        ]
      : user.role === "finance"
        ? [
            { label: "Generate invoice", value: count("invoice"), icon: <ReceiptText />, tone: "neutral" as const, href: "/queue?group=invoice" },
            // A count, like the queue, sidebar and Orders page; the money owed is in Receivables ageing below.
            {
              label: "Awaiting payment",
              value: count("payment"),
              icon: <CircleDollarSign />,
              tone: "amber" as const,
              href: "/queue?group=payment",
            },
            { label: "Payment cleared", value: db.orders.filter((o) => o.paymentStatus === "cleared").length, icon: <BadgeCheck />, tone: "brand" as const, href: "/invoices" },
            { label: "Open exceptions", value: withExceptions, icon: <TriangleAlert />, tone: "brand" as const },
          ]
        : [
            { label: "Pending approvals", value: pendingApprovals.length, icon: <Clock />, tone: "brand" as const, href: "/approvals?group=pending" },
            // Open release requests only — an order on hold is back with the employee, not waiting for clearance.
            { label: "Release clearance", value: pendingApprovals.filter((a) => a.kind === "release" && a.status === "pending").length, icon: <BadgeCheck />, tone: "neutral" as const, href: "/approvals?group=pending" },
            { label: "Approved · 7 days", value: (approvals.find((g) => g.id === "approved")?.approvals ?? []).filter((a) => days7(a.decidedAt)).length, icon: <Activity />, tone: "sage" as const, href: "/orders" },
            { label: "Open exceptions", value: withExceptions, icon: <TriangleAlert />, tone: "brand" as const },
          ];

  // Orders by stage — the same card as the Employee dashboard. Checker: what is waiting for a
  // decision, then the vehicles it has approved (Order › Approved vehicles, not an Approvals group).
  const stages: StageRow[] = isChecker
    ? approvals
        .filter((g) => g.id === "pending" || g.id === "approved")
        .map((g) => ({
          id: g.id,
          label: g.id === "approved" ? "Approved vehicles" : g.label,
          count: g.approvals.length,
          mine: g.pending,
          href: g.id === "approved" ? "/orders" : `/approvals?group=${g.id}`,
          done: g.id === "approved",
        }))
    : queueStageRows(groups);

  // One row per order whose turn is this role's, in queue order.
  const seen = new Set<string>();
  const focus = (
    isChecker
      ? checkerFocus.map(({ a, o }) => ({ o, key: a.id, kind: a.kind as ApprovalKind | undefined, at: a.requestedAt }))
      : groups.flatMap((g) => g.actionable.slice(0, 3).map((o) => ({ o, key: `${g.id}-${o.id}`, kind: undefined as ApprovalKind | undefined, at: o.updatedAt })))
  )
    .filter(({ o }) => !seen.has(o.id) && !!seen.add(o.id))
    .slice(0, 8);
  const agingCount = focus.filter(({ at }) => now - Date.parse(at) > 86_400_000).length;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink-900">
            {greeting()}, {firstName}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5 text-sm text-ink-500">
            <span>{today}</span>
            {waiting > 0 && (
              <Link
                href={queueHref}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-50 px-2.5 py-0.5 text-[12px] font-medium text-brand-700 ring-1 ring-brand-100 ring-inset hover:bg-brand-100"
              >
                <span className="relative flex size-1.5">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-500 opacity-60" />
                  <span className="relative inline-flex size-1.5 rounded-full bg-brand-600" />
                </span>
                {waiting} {waiting === 1 ? "order needs" : "orders need"} you
              </Link>
            )}
            {agingCount > 0 && (
              <Link
                href={queueHref}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-0.5 text-[12px] font-medium text-amber-800 ring-1 ring-amber-200/80 ring-inset hover:bg-amber-100/80"
              >
                <Clock className="size-3 text-amber-600" />
                {agingCount} waiting &gt; 24h
              </Link>
            )}
          </div>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto max-sm:*:flex-auto">
          <DatasetSwitch />
          <Link href={queueHref} className={buttonClasses("secondary", "md")}>
            <Inbox /> {user.role === "checker" ? "Approvals" : "My work queue"}
          </Link>
          <BulkImagesButton />
          <CreateOrderButton />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {kpis.map((k) => (
          <StatCard key={k.label} label={k.label} value={k.value} icon={k.icon} tone={k.tone} href={k.label === "Open exceptions" ? "/exceptions" : "href" in k && k.href ? k.href : queueHref} />
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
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
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <CreateOrderButton />
                    <BulkImagesButton />
                  </div>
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
              <AnimatePresence initial={false}>
                {focus.map(({ o, key, kind, at }) => {
                  const old = now - Date.parse(at) > 86_400_000;
                  return (
                    <motion.li
                      key={key}
                      layout
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: -12, height: 0 }}
                      transition={{ duration: 0.24, ease: EASE }}
                    >
                      <Link
                        href={isChecker ? `/approvals/${o.id}` : `/queue/${o.id}`}
                        className={cn(
                          "group flex items-center gap-3 px-5 py-2.5 transition-[background-color,box-shadow] duration-700 hover:bg-slate-50/70",
                          live.has(o.id) && "bg-sky-50/80 shadow-[inset_3px_0_0_var(--color-sky-400)]",
                        )}
                      >
                        <VehicleThumb order={o} className="h-9 w-12 shrink-0 rounded-lg" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-semibold text-ink-900">{vehicleName(o)}</span>
                          <span className="block truncate text-[12px] text-ink-500">
                            {o.id} · {o.customer.name}
                          </span>
                        </span>
                        <span className="hidden sm:inline-flex">
                          {kind ? <CheckerRequestBadge kind={kind} /> : <StatusBadge order={o} />}
                        </span>
                        <span
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium tabular-nums ring-1 ring-inset",
                            old ? "bg-amber-50 text-amber-700 ring-amber-200" : "bg-slate-50 text-ink-600 ring-slate-200",
                          )}
                        >
                          <Clock className="size-3" />
                          {relative(at).replace(" ago", "")}
                        </span>
                        <ArrowRight className="size-4 shrink-0 text-ink-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-600" />
                      </Link>
                    </motion.li>
                  );
                })}
              </AnimatePresence>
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
          <StageCard stages={stages} title={isChecker ? "Approvals by stage" : "Orders by stage"} href={queueHref} linkLabel={isChecker ? "View approvals" : "View queue"} />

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
    </div>
  );
}
