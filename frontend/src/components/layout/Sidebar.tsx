"use client";

import { useCallback, useMemo, useSyncExternalStore, type ReactNode } from "react";
import Link from "@/components/layout/PortalLink";
import { stripPortal } from "@/lib/portal";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronDown, ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { navigationFor, type BadgeKey, type NavItem, type NavSection } from "@/config/navigation";
import { useDb } from "@/store/db";
import type { Database } from "@/types/domain";
import type { SessionUser } from "@/types/auth";
import { Logo } from "./Logo";
import { useSidebar } from "./SidebarContext";
import { UserMenu } from "./UserMenu";
import { queueCount } from "@/domain/queue";
import { ROLE_LABELS, type Role } from "@/types/auth";

/**
 * Hairline divider with a soft light drifting slowly along it. The head's line
 * flows left→right, the footer's right→left, offset so they feel connected.
 */
function SweepLine({ edge, reverse, delay = 0 }: { edge: "top" | "bottom"; reverse?: boolean; delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <span aria-hidden className={cn("pointer-events-none absolute inset-x-0 h-px overflow-hidden bg-[#1c2c4a]", edge === "top" ? "top-0" : "bottom-0")}>
      {!reduce && (
        <motion.span
          className="absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-brand-400/90 to-transparent"
          style={{ boxShadow: "0 0 6px rgb(244 66 52 / 0.6)" }}
          initial={{ x: reverse ? "200%" : "-100%" }}
          animate={{ x: reverse ? "-100%" : "200%" }}
          transition={{ duration: 7, ease: "easeInOut", repeat: Infinity, repeatDelay: 2.5, delay }}
        />
      )}
    </span>
  );
}

/**
 * Sidebar head: a darker navy panel that frames the rail (the footer matches).
 * Red stays an accent — a hairline along the top edge and a soft glow behind the mark.
 */
function SidebarHead({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn("relative z-10 flex h-[72px] shrink-0 items-center overflow-hidden bg-[#060e1b] px-5 shadow-[0_10px_20px_-14px_rgb(0_0_0/0.8)]", className)}>
      <SweepLine edge="bottom" />
      <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-brand-600 via-brand-500/70 to-transparent" />
      <span aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-24 -translate-y-1/2 rounded-full bg-brand-600/25 blur-2xl" />
      {children}
    </div>
  );
}

/** "Finance portal", "Admin portal"… under the wordmark. */
function portalCaption(user?: SessionUser) {
  return user ? `${ROLE_LABELS[user.role]} portal` : "Continuity";
}

function badgeCount(db: Database | null, key: BadgeKey | undefined, role?: Role) {
  if (!db || !key) return 0;
  switch (key) {
    case "exceptions":
      // Admin oversees every team; other roles count the exceptions they own.
      return db.exceptions.filter((e) => e.status === "open" && (role === "admin" || e.ownerRole === role)).length;
    case "approvals":
      return db.approvals.filter((a) => a.status === "pending").length;
    case "queue":
      return role ? queueCount(db, role) : 0;
  }
}

function NavLink({
  item,
  collapsed,
  count,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  count: number;
  onNavigate?: () => void;
}) {
  const pathname = stripPortal(usePathname());
  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-11 items-center gap-3 rounded-xl px-3 text-[13.5px] font-medium tracking-[-0.005em] transition-colors",
        active ? "font-semibold text-white" : "text-[#c3cee0] hover:bg-white/[0.05] hover:text-white",
        collapsed && "justify-center px-0",
      )}
    >
      {active && (
        <motion.span
          layoutId="sidebar-active"
          className="absolute inset-0 rounded-xl bg-gradient-to-r from-brand-600 to-brand-700 shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_8px_20px_-8px_rgb(229_39_26/0.7)] ring-1 ring-white/10 ring-inset"
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
        />
      )}
      <Icon className={cn("relative size-[18px] shrink-0 transition-colors", active ? "text-white" : "text-[#8494b2] group-hover:text-[#c3cee0]")} strokeWidth={active ? 2.2 : 1.9} />
      {!collapsed && <span className="relative truncate">{item.label}</span>}
      {!collapsed && count > 0 && (
        <span
          className={cn(
            "relative ml-auto min-w-[22px] rounded-md px-1.5 py-0.5 text-center text-[11px] leading-4 font-bold tabular-nums",
            active ? "bg-white text-brand-700" : "bg-brand-600 text-white shadow-[0_2px_8px_-2px_rgb(229_39_26/0.7)]",
          )}
        >
          {count}
        </span>
      )}
      {collapsed && count > 0 && (
        <span className="absolute top-2 right-2.5 size-2 rounded-full bg-brand-500 ring-2 ring-shell" />
      )}
    </Link>
  );
}

/* Section accordions ----------------------------------------------------- */

/** Titles of the sections the viewer folded away, remembered in this browser. */
const NAV_KEY = "autohub.nav.closed";
const navListeners = new Set<() => void>();

function subscribeNav(listener: () => void) {
  navListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    navListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function readClosed() {
  try {
    return localStorage.getItem(NAV_KEY) ?? "[]";
  } catch {
    return "[]";
  }
}

function useClosedSections() {
  const raw = useSyncExternalStore(subscribeNav, readClosed, () => "[]");
  const closed = useMemo(() => new Set<string>(JSON.parse(raw) as string[]), [raw]);
  const setClosed = useCallback(
    (title: string, close: boolean) => {
      const next = new Set(closed);
      if (close) next.add(title);
      else next.delete(title);
      try {
        localStorage.setItem(NAV_KEY, JSON.stringify([...next]));
      } catch {}
      navListeners.forEach((l) => l());
    },
    [closed],
  );
  return { closed, setClosed };
}

const SLIDE = { duration: 0.32, ease: [0.22, 1, 0.36, 1] as const };

/**
 * A titled group of links that folds open and shut. The group holding the
 * current page always stays open; a folded group shows its live count total.
 */
function NavGroup({
  section,
  collapsed,
  counts,
  closed,
  onToggle,
  onNavigate,
}: {
  section: NavSection;
  collapsed: boolean;
  counts: number[];
  closed: boolean;
  onToggle: (close: boolean) => void;
  onNavigate?: () => void;
}) {
  const pathname = stripPortal(usePathname());
  const reduce = useReducedMotion();
  const holdsCurrent = section.items.some((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  const open = !section.title || collapsed || holdsCurrent || !closed;
  const total = counts.reduce((a, b) => a + b, 0);

  const items = (
    <div className="space-y-1">
      {section.items.map((item, i) => (
        <NavLink key={`${item.href}-${item.label}`} item={item} collapsed={collapsed} count={counts[i]} onNavigate={onNavigate} />
      ))}
    </div>
  );

  if (!section.title) return items;
  if (collapsed)
    return (
      <div>
        <div className="mx-auto mb-3 h-px w-6 bg-[#1c2c4a]" />
        {items}
      </div>
    );

  return (
    <div>
      <button
        type="button"
        onClick={() => !holdsCurrent && onToggle(open)}
        aria-expanded={open}
        title={holdsCurrent ? "Contains the page you're on" : open ? `Collapse ${section.title}` : `Expand ${section.title}`}
        className={cn(
          "group mb-2 flex w-full items-center gap-2 rounded-md px-3 py-0.5 text-left text-[10.5px] font-semibold tracking-[0.14em] uppercase transition-colors",
          holdsCurrent ? "cursor-default text-[#8494b2]" : "text-[#5d6f92] hover:text-[#c3cee0]",
        )}
      >
        <span>{section.title}</span>
        <AnimatePresence initial={false}>
          {!open && total > 0 && (
            <motion.span
              className="rounded-md bg-brand-600 px-1.5 text-[10px] leading-4 font-bold tracking-normal text-white tabular-nums"
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.6 }}
            >
              {total}
            </motion.span>
          )}
        </AnimatePresence>
        <span className="h-px flex-1 bg-[#1c2c4a]" />
        <ChevronDown
          className={cn("size-3.5 shrink-0 transition-transform duration-300 ease-spring", !open && "-rotate-90", holdsCurrent && "opacity-40")}
          strokeWidth={2.4}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="items"
            style={{ overflow: "hidden" }}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } }}
            exit={{ height: 0, opacity: 0, overflow: "hidden" }}
            transition={reduce ? { duration: 0 } : SLIDE}
          >
            {items}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SidebarBody({
  user,
  collapsed,
  onNavigate,
}: {
  user?: SessionUser;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const db = useDb();
  const { closed, setClosed } = useClosedSections();
  return (
    <>
      <nav className="scrollbar-none flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label="Main">
        {navigationFor(user?.role).map((section, i) => (
          <NavGroup
            key={section.title ?? i}
            section={section}
            collapsed={collapsed}
            counts={section.items.map((item) => badgeCount(db, item.badge, user?.role))}
            closed={!!section.title && closed.has(section.title)}
            onToggle={(close) => section.title && setClosed(section.title, close)}
            onNavigate={onNavigate}
          />
        ))}
      </nav>

      {/* Footer panel — matches the head so the menu sits framed between them */}
      <div className="relative z-10 bg-[#060e1b] p-3 shadow-[0_-10px_20px_-14px_rgb(0_0_0/0.8)]">
        <SweepLine edge="top" reverse delay={4.75} />
        {!collapsed && (
          <div className="mb-2.5 flex items-center gap-2 px-2 text-[11.5px] text-[#5d6f92] [@media(max-height:760px)]:hidden">
            <ShieldCheck className="size-3.5 text-brand-400/80" />
            Secure workspace · audited
          </div>
        )}
        {user && <UserMenu user={user} compact={collapsed} />}
      </div>
    </>
  );
}

export function Sidebar({ user }: { user?: SessionUser }) {
  const { collapsed, mobileOpen, setMobileOpen } = useSidebar();

  return (
    <>
      {/* Desktop rail */}
      <motion.aside
        initial={false}
        animate={{ width: collapsed ? 80 : 264 }}
        transition={{ type: "spring", stiffness: 320, damping: 34 }}
        className="sticky top-0 z-20 hidden h-dvh shrink-0 flex-col bg-gradient-to-b from-[#12223d] to-shell lg:flex"
      >
        <SidebarHead className={cn(collapsed && "justify-center px-0")}>
          <Logo className="relative" compact={collapsed} tone="light" size={32} caption={portalCaption(user)} />
        </SidebarHead>
        <SidebarBody user={user} collapsed={collapsed} />
      </motion.aside>

      {/* Mobile / tablet drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <motion.div
              className="absolute inset-0 bg-ink-900/50 backdrop-blur-[2px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col bg-gradient-to-b from-[#12223d] to-shell shadow-modal"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 38 }}
            >
              <SidebarHead className="justify-between">
                <Logo className="relative" tone="light" size={28} caption={portalCaption(user)} />
                <button
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close menu"
                  className="relative flex size-9 items-center justify-center rounded-lg text-[#8494b2] hover:bg-shell-raised hover:text-white"
                >
                  <X className="size-5" />
                </button>
              </SidebarHead>
              <SidebarBody user={user} collapsed={false} onNavigate={() => setMobileOpen(false)} />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
