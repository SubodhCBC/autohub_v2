"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { usePortalRouter } from "@/hooks/usePortal";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowDown,
  ArrowUp,
  Building2,
  CarFront,
  ClipboardList,
  CornerDownLeft,
  FilePlus2,
  FileSpreadsheet,
  Images,
  LayoutGrid,
  ReceiptText,
  Search,
  Sparkles,
  TrendingUp,
  TriangleAlert,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { useDb } from "@/store/db";
import { useSession } from "@/store/session";
import { navigationFor } from "@/config/navigation";
import { statusOf } from "@/domain/workflow";
import { vehicleName } from "@/domain/selectors";
import { money, plural } from "@/lib/format";
import { ROLE_LABELS } from "@/types/auth";
import { can, type Permission } from "@/domain/permissions";

type Scope = "orders" | "vehicles" | "customers" | "invoices" | "exceptions" | "people" | "pages";

type Result = {
  id: string;
  scope: Scope;
  title: string;
  subtitle: string;
  meta?: string;
  href: string;
};

const SCOPES: { id: Scope; label: string; icon: LucideIcon; chip: string; permission?: Permission }[] = [
  { id: "orders", label: "Orders", icon: ClipboardList, chip: "bg-slate-100 text-ink-700 ring-slate-200 hover:bg-slate-200/70" },
  { id: "vehicles", label: "Vehicles", icon: CarFront, chip: "bg-slate-100 text-ink-700 ring-slate-200 hover:bg-slate-200/70" },
  { id: "customers", label: "Customers", icon: Building2, chip: "bg-slate-100 text-ink-700 ring-slate-200 hover:bg-slate-200/70" },
  { id: "invoices", label: "Invoices", icon: ReceiptText, chip: "bg-slate-100 text-ink-700 ring-slate-200 hover:bg-slate-200/70", permission: "finance.view" },
  { id: "exceptions", label: "Exceptions", icon: TriangleAlert, chip: "bg-brand-50 text-brand-700 ring-brand-100 hover:bg-brand-100" },
  { id: "people", label: "People", icon: UserRound, chip: "bg-slate-100 text-ink-700 ring-slate-200 hover:bg-slate-200/70", permission: "users.manage" },
];

const SCOPE_META: Record<Scope, { label: string; icon: LucideIcon }> = {
  orders: { label: "Orders", icon: ClipboardList },
  vehicles: { label: "Vehicles", icon: CarFront },
  customers: { label: "Customers", icon: Building2 },
  invoices: { label: "Invoices", icon: ReceiptText },
  exceptions: { label: "Exceptions", icon: TriangleAlert },
  people: { label: "People", icon: UserRound },
  pages: { label: "Pages", icon: LayoutGrid },
};

const PER_GROUP = 5;

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-6 min-w-6 items-center justify-center rounded-md border border-line bg-white px-1.5 font-sans text-[11px] font-semibold text-ink-700 shadow-[0_1px_0_rgb(15_23_42/0.06)]">
      {children}
    </kbd>
  );
}

export function CommandSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const db = useDb();
  const user = useSession();
  const router = usePortalRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<Scope | null>(null);
  const [active, setActive] = useState(0);

  const role = user?.role;
  const scopes = SCOPES.filter((s) => !s.permission || can(role, s.permission));

  const quickActions = useMemo(() => {
    if (!role) return [];
    const actions: { id: string; label: string; hint: string; icon: LucideIcon; href: string; permission?: Permission }[] = [
      { id: "qa-new", label: "Create new order", hint: "Manual entry", icon: FilePlus2, href: "/orders/new", permission: "orders.capture" },
      { id: "qa-import", label: "Import CSV orders", hint: "Bulk upload", icon: FileSpreadsheet, href: "/orders/import", permission: "orders.import" },
      { id: "qa-images", label: "Bulk upload images", hint: "Match chassis .zip photos", icon: Images, href: "/orders/images", permission: "orders.import" },
      { id: "qa-queue", label: "Open my work queue", hint: "Actionable items", icon: ClipboardList, href: "/queue", permission: "queue.view" },
      { id: "qa-approvals", label: "Pending approvals", hint: "Checker sign-off", icon: Sparkles, href: "/approvals?group=pending", permission: "approvals.view" },
      { id: "qa-invoices", label: "Invoices & payments", hint: "Finance ledger", icon: ReceiptText, href: "/invoices", permission: "finance.view" },
      { id: "qa-exceptions", label: "Review exceptions", hint: "Open issues", icon: TriangleAlert, href: "/exceptions", permission: "exceptions.view" },
    ];
    return actions.filter((a) => !a.permission || can(role, a.permission));
  }, [role]);

  const suggestions = useMemo(() => {
    if (!db) return [];
    const o = db.orders.find((x) => x.stage === "clearance") ?? db.orders[db.orders.length - 1];
    const blocked = db.exceptions.find((e) => e.status === "open" && e.blocking);
    return [o?.id, "Toyota Aqua", db.orders[db.orders.length - 3]?.customer.name, blocked ? "chassis" : "Tauranga"].filter(Boolean) as string[];
  }, [db]);

  const results = useMemo<Result[]>(() => {
    const term = q.trim().toLowerCase();
    if (!db || !user || (!term && !scope)) return [];
    const has = (...v: (string | undefined)[]) => !term || v.some((x) => x?.toLowerCase().includes(term));
    const want = (s: Scope) => !scope || scope === s;
    const out: Result[] = [];
    const latest = [...db.orders].reverse();

    if (want("pages") && !scope && term) {
      for (const sec of navigationFor(user.role))
        for (const item of sec.items)
          if (has(item.label)) out.push({ id: `page-${item.href}`, scope: "pages", title: item.label, subtitle: sec.title ?? "Workspace", href: item.href });
    }
    if (want("orders")) {
      latest
        .filter((o) => has(o.id, o.customer.name, vehicleName(o)))
        .slice(0, PER_GROUP)
        .forEach((o) => out.push({ id: `o-${o.id}`, scope: "orders", title: o.id, subtitle: `${vehicleName(o)} · ${o.customer.name}`, meta: statusOf(o).label, href: `/orders/${o.id}` }));
    }
    if (want("vehicles")) {
      latest
        .filter((o) => has(o.vehicle.vin, o.vehicle.make, o.vehicle.model, vehicleName(o), o.voyage.vessel))
        .slice(0, PER_GROUP)
        .forEach((o) => out.push({ id: `v-${o.id}`, scope: "vehicles", title: vehicleName(o), subtitle: `${o.vehicle.vin} · ${o.voyage.vessel}`, meta: o.id, href: `/orders/${o.id}` }));
    }
    if (want("customers")) {
      const seen = new Map<string, { name: string; region: string; type: string; n: number }>();
      for (const o of db.orders) {
        const c = seen.get(o.customer.id) ?? { name: o.customer.name, region: o.customer.region, type: o.customer.type, n: 0 };
        c.n++;
        seen.set(o.customer.id, c);
      }
      [...seen.entries()]
        .filter(([, c]) => has(c.name, c.region))
        .slice(0, PER_GROUP)
        .forEach(([id, c]) => out.push({ id: `c-${id}`, scope: "customers", title: c.name, subtitle: `${c.type === "dealer" ? "Dealer" : "Private"} · ${c.region}`, meta: plural(c.n, "order"), href: `/orders?q=${encodeURIComponent(c.name)}` }));
    }
    if (want("invoices") && can(user.role, "finance.view")) {
      latest
        .filter((o) => o.invoice?.invoiceNo && has(o.invoice.invoiceNo, o.invoice.instructionId, o.customer.name))
        .slice(0, PER_GROUP)
        .forEach((o) => out.push({ id: `i-${o.id}`, scope: "invoices", title: o.invoice!.invoiceNo!, subtitle: `${o.customer.name} · ${o.id}`, meta: money(o.invoice!.total), href: `/orders/${o.id}` }));
    }
    if (want("exceptions")) {
      db.exceptions
        .filter((e) => e.status === "open" && has(e.reason, e.orderId, e.type))
        .slice(0, PER_GROUP)
        .forEach((e) => out.push({ id: `e-${e.id}`, scope: "exceptions", title: e.reason, subtitle: `${e.orderId} · ${ROLE_LABELS[e.ownerRole]}`, meta: e.blocking ? "Blocking" : undefined, href: "/exceptions" }));
    }
    if (want("people") && can(user.role, "users.manage")) {
      db.users
        .filter((u) => has(u.name, u.email, u.title))
        .slice(0, PER_GROUP)
        .forEach((u) => out.push({ id: `u-${u.id}`, scope: "people", title: u.name, subtitle: `${u.title} · ${u.email}`, meta: ROLE_LABELS[u.role], href: "/users" }));
    }
    return out;
  }, [db, user, q, scope]);

  // Reset when opened; focus the input.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 20);
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(t);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  function close() {
    onClose();
    setQ("");
    setScope(null);
    setActive(0);
  }

  function go(r: Result) {
    close();
    router.push(r.href);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(results.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter" && results[active]) {
      e.preventDefault();
      go(results[active]);
    } else if (e.key === "Backspace" && !q && scope) {
      setScope(null);
    }
  }

  // Keep the active row in view.
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (typeof document === "undefined") return null;

  const groups = results.reduce<{ scope: Scope; items: { r: Result; i: number }[] }[]>((acc, r, i) => {
    const g = acc.find((x) => x.scope === r.scope);
    if (g) g.items.push({ r, i });
    else acc.push({ scope: r.scope, items: [{ r, i }] });
    return acc;
  }, []);

  const scopeInfo = scope ? SCOPES.find((s) => s.id === scope) : null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center px-3 pt-[4vh] sm:px-4 sm:pt-[9vh]" onKeyDown={onKeyDown}>
          <motion.div
            className="absolute inset-0 bg-ink-900/30 backdrop-blur-[6px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={close}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Search"
            className="relative w-full max-w-[768px] overflow-hidden rounded-2xl border border-white bg-white shadow-[0_24px_64px_-16px_rgb(15_23_42/0.35)] ring-1 ring-slate-900/5"
            initial={{ opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 480, damping: 36 }}
          >
            {/* Input */}
            <div className="flex items-center gap-3 border-b border-line px-5 py-4">
              <Search className="size-[22px] shrink-0 text-brand-700" strokeWidth={2.2} />
              {scopeInfo && (
                <button
                  onClick={() => setScope(null)}
                  className={cn("flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold ring-1", scopeInfo.chip)}
                >
                  <scopeInfo.icon className="size-3.5" />
                  {scopeInfo.label}
                  <X className="size-3" />
                </button>
              )}
              <input
                ref={inputRef}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setActive(0);
                }}
                placeholder="Search orders, chassis numbers, customers, invoices, exceptions…"
                className="h-8 min-w-0 flex-1 bg-transparent text-[16px] text-ink-900 placeholder:text-slate-400 focus:outline-none"
                aria-controls="search-results"
              />
              <button onClick={close} aria-label="Close search" className="rounded-lg p-1 text-ink-500 transition-colors hover:bg-slate-100 hover:text-ink-900">
                <X className="size-5" />
              </button>
            </div>

            {/* Body */}
            <div ref={listRef} id="search-results" className="scrollbar-thin max-h-[68vh] overflow-y-auto sm:max-h-[56vh]">
              {results.length === 0 && !q.trim() ? (
                <div className="space-y-6 px-5 py-5">
                  <div>
                    <p className="text-overline mb-3">Categories</p>
                    <div className="flex flex-wrap gap-2">
                      {scopes.map((s) => (
                        <button
                          key={s.id}
                          onClick={() => {
                            setScope(s.id);
                            setActive(0);
                            inputRef.current?.focus();
                          }}
                          className={cn("flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-medium ring-1 transition-colors", s.chip)}
                        >
                          <s.icon className="size-3.5" />
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-overline mb-3 flex items-center gap-1.5">
                      <Sparkles className="size-3.5 text-brand-600" /> Quick actions
                    </p>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {quickActions.map((a) => (
                        <button
                          key={a.id}
                          onClick={() => {
                            close();
                            router.push(a.href);
                          }}
                          className="group flex items-center gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 px-3.5 py-2.5 text-left transition-all duration-150 hover:border-brand-200 hover:bg-brand-50/40"
                        >
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-ink-600 ring-1 ring-slate-200/80 transition-colors group-hover:text-brand-600 group-hover:ring-brand-200">
                            <a.icon className="size-4" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-semibold text-ink-900 group-hover:text-brand-700">{a.label}</span>
                            <span className="block truncate text-[11.5px] text-ink-400">{a.hint}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-overline mb-3 flex items-center gap-1.5">
                      <TrendingUp className="size-3.5" /> Try searching
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {suggestions.map((s) => (
                        <button
                          key={s}
                          onClick={() => {
                            setQ(s);
                            setActive(0);
                            inputRef.current?.focus();
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-3.5 py-1.5 text-[13px] text-ink-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-ink-900"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : results.length === 0 ? (
                <div className="px-5 py-12 text-center">
                  <p className="text-sm font-semibold text-ink-900">No matches</p>
                  <p className="text-caption mt-1">Try an order number, chassis number, customer or invoice.</p>
                </div>
              ) : (
                <div className="py-2">
                  {groups.map((g) => {
                    const meta = SCOPE_META[g.scope];
                    return (
                      <div key={g.scope} className="px-2 pb-1">
                        <p className="text-overline px-3 pt-2 pb-1.5">{meta.label}</p>
                        {g.items.map(({ r, i }) => (
                          <button
                            key={r.id}
                            data-index={i}
                            onMouseMove={() => setActive(i)}
                            onClick={() => go(r)}
                            className={cn(
                              "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors",
                              i === active ? "bg-brand-50/70" : "hover:bg-slate-50",
                            )}
                          >
                            <span
                              className={cn(
                                "flex size-9 shrink-0 items-center justify-center rounded-lg ring-1",
                                i === active ? "bg-white text-brand-600 ring-brand-100" : "bg-slate-50 text-ink-500 ring-line",
                              )}
                            >
                              <meta.icon className="size-4" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-ink-900">{r.title}</span>
                              <span className="text-caption block truncate">{r.subtitle}</span>
                            </span>
                            {r.meta && <span className="shrink-0 text-xs font-medium text-ink-500">{r.meta}</span>}
                            <CornerDownLeft className={cn("size-4 shrink-0 text-brand-600", i === active ? "opacity-100" : "opacity-0")} />
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center gap-5 border-t border-line bg-slate-50/80 px-5 py-3 text-xs text-ink-500">
              <span className="flex items-center gap-1.5">
                <Kbd>
                  <ArrowUp className="size-3" />
                </Kbd>
                <Kbd>
                  <ArrowDown className="size-3" />
                </Kbd>
                navigate
              </span>
              <span className="flex items-center gap-1.5">
                <Kbd>Enter</Kbd> open
              </span>
              <span className="flex items-center gap-1.5">
                <Kbd>Esc</Kbd> close
              </span>
              {results.length > 0 && <span className="ml-auto">{results.length} results</span>}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
