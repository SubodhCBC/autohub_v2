"use client";

import { APPROVAL_LABEL } from "@/components/domain/badges";
import { can } from "@/domain/permissions";
import { statusOf } from "@/domain/workflow";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "@/components/layout/PortalLink";
import { AnimatePresence, motion } from "framer-motion";
import { BadgeCheck, Bell, ReceiptText, ScrollText, TriangleAlert, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { useDb } from "@/store/db";
import { useSession } from "@/store/session";
import { userName, vehicleName } from "@/domain/selectors";
import { relative } from "@/lib/format";
import type { Database } from "@/types/domain";
import type { SessionUser } from "@/types/auth";

type Item = { id: string; icon: LucideIcon; tone: string; title: string; detail: string; at: string; href: string };

/** What needs this role's attention, newest first. */
function itemsFor(db: Database, user: SessionUser): Item[] {
  const order = (id: string) => db.orders.find((o) => o.id === id);
  const exceptions = (role: SessionUser["role"]) =>
    db.exceptions
      .filter((e) => e.status === "open" && (role === "admin" || e.ownerRole === role))
      .map<Item>((e) => ({
        id: e.id,
        icon: TriangleAlert,
        tone: e.blocking ? "bg-brand-50 text-brand-600" : "bg-amber-50 text-amber-600",
        title: e.reason,
        detail: `${e.orderId}${e.blocking ? " · blocks release" : ""}`,
        at: e.createdAt,
        // Straight to the exception, where it can be reviewed and resolved.
        href: `/exceptions/${e.id}`,
      }));

  let list: Item[] = [];
  if (user.role === "checker" || user.role === "admin") {
    list = list.concat(
      db.approvals
        .filter((a) => a.status === "pending")
        .map((a) => {
          const o = order(a.orderId);
          return {
            id: a.id,
            icon: BadgeCheck,
            tone: "bg-slate-100 text-ink-700",
            title: `${APPROVAL_LABEL[a.kind]} waiting for approval`,
            detail: `${a.orderId} · ${o ? vehicleName(o) : ""} · ${userName(db, a.requestedBy)}`,
            at: a.requestedAt,
            href: user.role === "checker" ? `/approvals/${a.orderId}` : `/orders/${a.orderId}`,
          };
        }),
    );
  }
  if (user.role === "finance") {
    list = list.concat(
      db.orders
        .filter((o) => statusOf(o).key === "invoice_pending")
        .map((o) => ({
          id: `po-${o.id}`,
          icon: ReceiptText,
          tone: "bg-slate-100 text-ink-700",
          title: `PO received${o.billing?.po ? ` · ${o.billing.po.number}` : ""}`,
          detail: `${o.id} · ${o.customer.name}`,
          at: o.updatedAt,
          href: `/queue/${o.id}`,
        })),
    );
  }
  if (user.role !== "admin") list = list.concat(exceptions(user.role));
  else list = list.concat(exceptions("admin").sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4));
  return list.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
}

export function NotificationsMenu({ className }: { className: string }) {
  const db = useDb();
  const user = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const items = useMemo(() => (db && user ? itemsFor(db, user) : []), [db, user]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  useLayoutEffect(() => () => setOpen(false), []);

  return (
    <div ref={ref} className="relative ml-auto">
      <button aria-label={`Notifications (${items.length})`} aria-expanded={open} onClick={() => setOpen((o) => !o)} className={cn(className, "relative")}>
        <Bell className="size-[18px]" />
        {items.length > 0 && (
          <span className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
            {items.length}
          </span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            className="absolute top-[calc(100%+10px)] right-0 z-50 w-[380px] max-w-[calc(100vw-2rem)] origin-top-right overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_48px_-16px_rgb(15_23_42/0.25)]"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 480, damping: 34 }}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
              <p className="text-[15px] font-semibold text-ink-900">Notifications</p>
              <span className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700">{items.length} need attention</span>
            </div>
            <ul className="scrollbar-thin max-h-[380px] overflow-y-auto p-1.5">
              {items.length === 0 && <li className="px-3 py-8 text-center text-[13px] text-ink-500">You&apos;re all caught up.</li>}
              {items.map((n) => (
                <li key={n.id}>
                  <Link href={n.href} onClick={() => setOpen(false)} className="flex items-start gap-3 rounded-xl px-3 py-2.5 hover:bg-slate-50">
                    <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg", n.tone)}>
                      <n.icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink-900">{n.title}</span>
                      <span className="text-caption block truncate">{n.detail}</span>
                    </span>
                    <span className="text-caption shrink-0">{relative(n.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {can(user?.role, "audit.view") && (
              <Link href="/audit" onClick={() => setOpen(false)} className="flex items-center justify-center gap-1.5 border-t border-slate-100 py-3 text-[13px] font-semibold text-brand-600 hover:bg-slate-50">
                <ScrollText className="size-4" /> View audit trail
              </Link>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
