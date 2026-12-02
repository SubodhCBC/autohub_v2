"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "@/components/layout/PortalLink";
import { stripPortal } from "@/lib/portal";
import { usePathname, useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { BadgeCheck, ChevronDown, CircleCheck, CirclePause, Clock3, FileClock, FilePlus2, ListChecks, PackageCheck, ReceiptText, ShieldCheck, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { navigationFor, type BadgeKey, type NavItem, type NavSection } from "@/config/navigation";
import { useDb } from "@/store/db";
import type { Database } from "@/types/domain";
import type { SessionUser } from "@/types/auth";
import { Logo } from "./Logo";
import { useSidebar } from "./SidebarContext";
import { UserMenu } from "./UserMenu";
import { approvalGroupOf, approvalGroups, queueCount, queueFor, type ApprovalGroupId } from "@/domain/queue";
import { myOpenExceptions } from "@/domain/selectors";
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
      // Same list as the Exceptions page's first tab.
      return role ? myOpenExceptions(db, role).length : 0;
    case "approvals":
      return db.approvals.filter((a) => a.status === "pending").length;
    case "queue":
      return role ? queueCount(db, role) : 0;
  }
}

/**
 * A count that pops (and briefly glows) when it changes — e.g. another user
 * clears a payment and the order moves between queue groups live.
 */
function LiveCount({ value, className, title }: { value: number; className: string; title?: string }) {
  const reduce = useReducedMotion();
  const prev = useRef(value);
  const [bump, setBump] = useState(0);
  useEffect(() => {
    if (prev.current !== value) {
      prev.current = value;
      setBump((b) => b + 1);
    }
  }, [value]);
  return (
    <motion.span
      key={bump}
      title={title}
      className={className}
      initial={bump && !reduce ? { scale: 1.45, boxShadow: "0 0 0 4px rgb(244 66 52 / 0.35)" } : false}
      animate={{ scale: 1, boxShadow: "0 0 0 0px rgb(244 66 52 / 0)" }}
      transition={{ type: "spring", stiffness: 500, damping: 18, boxShadow: { duration: 0.9 } }}
    >
      {value}
    </motion.span>
  );
}

/* Shared nav-item styling ------------------------------------------------- */

/** Row classes for every sidebar link (top-level and inside folding sections). */
function navItemClass(active: boolean, nested = false) {
  return cn(
    "group relative flex items-center rounded-xl tracking-[-0.005em] transition-colors",
    nested ? "h-10 gap-2.5 px-2 text-[13px]" : "h-11 gap-3 px-2.5 text-[13.5px]",
    active ? "font-semibold text-white" : "font-medium text-[#b7c3d9] hover:bg-white/[0.04] hover:text-white",
  );
}

/**
 * Selected-item highlight: a frosted glass pill with a glowing red edge on the
 * left. It glides between items (shared layoutId) as you navigate.
 */
function ActivePill() {
  return (
    <motion.span
      layoutId="sidebar-active"
      className="absolute inset-0 rounded-xl bg-gradient-to-r from-white/[0.11] via-white/[0.06] to-white/[0.02] shadow-[inset_0_1px_0_rgb(255_255_255/0.08),0_10px_24px_-12px_rgb(0_0_0/0.6)] ring-1 ring-white/[0.08] ring-inset"
      transition={{ type: "spring", stiffness: 420, damping: 34 }}
    >
      <span className="absolute top-1/2 -left-3 h-6 w-[3px] -translate-y-1/2 rounded-r-full bg-brand-500 shadow-[0_0_12px_2px_rgb(244_66_52/0.55)]" />
    </motion.span>
  );
}

/** Icon in a small tile — tinted red when its item is selected. */
function NavIcon({ icon: Icon, active, nested = false }: { icon: LucideIcon; active: boolean; nested?: boolean }) {
  return (
    <span
      className={cn(
        "relative flex shrink-0 items-center justify-center rounded-lg transition-colors duration-300",
        nested ? "size-6" : "size-7",
        active
          ? "bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25),0_4px_12px_-2px_rgb(229_39_26/0.6)]"
          : "text-[#7d8db0] group-hover:bg-white/[0.06] group-hover:text-[#d4dcea]",
      )}
    >
      <Icon className={nested ? "size-[15px]" : "size-[17px]"} strokeWidth={active ? 2.2 : 1.9} />
    </span>
  );
}

const countBase = "relative ml-auto min-w-[22px] rounded-full px-1.5 py-0.5 text-center text-[11px] leading-4 font-bold tabular-nums transition-colors";

/** Icon per work-queue group. */
const GROUP_ICON: Record<string, LucideIcon> = {
  po: FilePlus2,
  invoice: ReceiptText,
  payment: Clock3,
  clear: BadgeCheck,
  hold: CirclePause,
  ready: PackageCheck,
  cleared: CircleCheck,
  clearance: ShieldCheck,
};

/** One menu item inside a folding section (a queue group, an approvals group…). */
function SectionLink({
  href,
  label,
  title,
  icon: Icon,
  active,
  count,
  hot,
  countTitle,
  onNavigate,
}: {
  href: string;
  label: string;
  title?: string;
  icon: LucideIcon;
  active: boolean;
  /** Live count; omitted for plain links (Create order). */
  count?: number;
  /** Red count: some of these need you. */
  hot?: boolean;
  countTitle?: string;
  onNavigate?: () => void;
}) {
  return (
    <li>
      <Link
        href={href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        title={title}
        className={navItemClass(active, true)}
      >
        {active && <ActivePill />}
        <NavIcon icon={Icon} active={active} nested />
        <span className="relative truncate">{label}</span>
        {count !== undefined && (
          <LiveCount
            value={count}
            className={cn(
              countBase,
              hot ? "bg-brand-600 text-white shadow-[0_2px_8px_-2px_rgb(229_39_26/0.7)]" : active ? "bg-white/[0.14] text-white" : "bg-white/[0.06] text-[#8494b2]",
            )}
            title={countTitle}
          />
        )}
      </Link>
    </li>
  );
}

/**
 * Header row of a folding section (My work queue, Operations…): a clear,
 * clickable title with its folded count and a chevron tile.
 */
function SectionHeader({ label, open, total, hot, onToggle }: { label: string; open: boolean; total: number; hot: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      title={open ? `Collapse ${label}` : `Expand ${label}`}
      className="group/sec flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left transition-colors hover:bg-white/[0.05]"
    >
      <span className={cn("h-3.5 w-[3px] shrink-0 rounded-full transition-colors", open ? "bg-brand-500/90" : "bg-[#3a4c70] group-hover/sec:bg-[#5d6f92]")} />
      <span className={cn("truncate text-[11.5px] font-bold tracking-[0.1em] uppercase transition-colors", open ? "text-[#e3e9f3]" : "text-[#9aa8c2] group-hover/sec:text-[#e3e9f3]")}>{label}</span>
      <AnimatePresence initial={false}>
        {!open && total > 0 && (
          <motion.span
            className={cn("rounded-md px-1.5 text-[10px] leading-4 font-bold tabular-nums", hot ? "bg-brand-600 text-white" : "bg-white/[0.08] text-[#8494b2]")}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
          >
            {total}
          </motion.span>
        )}
      </AnimatePresence>
      <span className="ml-auto flex size-6 shrink-0 items-center justify-center rounded-md bg-white/[0.04] text-[#8494b2] ring-1 ring-white/[0.06] transition-colors ring-inset group-hover/sec:bg-white/[0.08] group-hover/sec:text-white">
        <ChevronDown className={cn("size-3.5 transition-transform duration-300 ease-spring", !open && "-rotate-90")} strokeWidth={2.4} />
      </span>
    </button>
  );
}

/** Sub-items of a section: indented on a thin guide rail, so they read as children of the header. */
const SECTION_RAIL = "relative mt-1 ml-[15px] space-y-0.5 pl-3 before:absolute before:top-1 before:bottom-1 before:left-0 before:w-px before:rounded-full before:bg-white/[0.09]";

/** Divider above each titled section. */
const SECTION_WRAP = "border-t border-white/[0.06] pt-3";

/**
 * A folding menu section whose items are work groups (My work queue, Approvals).
 * It can always be folded; it reopens when you navigate into it. Folded, it
 * shows `total` (red when some of it needs you).
 */
function FoldingNavSection({ label, holdsCurrent, total, hot, children }: { label: string; holdsCurrent: boolean; total: number; hot: boolean; children: ReactNode }) {
  const reduce = useReducedMotion();
  const { closed, setClosed } = useClosedSections();
  const isClosed = closed.has(label);
  const open = !isClosed;
  useReopenOnEnter(holdsCurrent, isClosed, () => setClosed(label, false));
  return (
    <div className={cn("mt-3", SECTION_WRAP)}>
      <SectionHeader label={label} open={open} total={total} hot={hot} onToggle={() => setClosed(label, open)} />
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul
            key="groups"
            aria-label={label}
            className={SECTION_RAIL}
            style={{ overflow: "hidden" }}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } }}
            exit={{ height: 0, opacity: 0, overflow: "hidden" }}
            transition={reduce ? { duration: 0 } : SLIDE}
          >
            {children}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * "My work queue" as a folding section, like Operations: its groups (Price & PO,
 * Awaiting payment…) are the menu items, each with its live order count (the
 * same number as the group page's "All") — red when some of them need you.
 */
function QueueNavSection({ db, role, label, onNavigate }: { db: Database; role: Role; label: string; onNavigate?: () => void }) {
  const pathname = stripPortal(usePathname());
  const current = useSearchParams().get("group");
  const groups = queueFor(db, role);
  // Folded, the title shows the sum of the group counts below (each = its page's "All").
  const total = groups.reduce((n, g) => n + g.orders.length, 0);
  const anyMine = groups.some((g) => g.actionable.length > 0);
  const holdsCurrent = pathname === "/queue" || pathname.startsWith("/queue/");
  // On an order opened from the queue (/queue/AH-…), the group holding it stays lit.
  const orderId = pathname.startsWith("/queue/") ? pathname.slice("/queue/".length) : null;
  if (!groups.length) return null;
  return (
    <FoldingNavSection label={label} holdsCurrent={holdsCurrent} total={total} hot={anyMine}>
      {groups.map((g) => (
        <SectionLink
          key={g.id}
          href={`/queue?group=${g.id}`}
          label={g.label}
          title={g.hint}
          icon={GROUP_ICON[g.id] ?? FileClock}
          active={pathname === "/queue" ? current === g.id : !!orderId && g.orders.some((o) => o.id === orderId)}
          count={g.orders.length}
          hot={g.actionable.length > 0}
          countTitle={g.actionable.length > 0 ? `${g.actionable.length} need you` : "Waiting on others"}
          onNavigate={onNavigate}
        />
      ))}
    </FoldingNavSection>
  );
}

const APPROVAL_ICON: Record<ApprovalGroupId, LucideIcon> = { all: ListChecks, pending: Clock3, approved: CircleCheck };

/**
 * The checker's Approvals as a folding section — All · Pending · Approved, each
 * with its live request count (the same number as the page). Pending is red while
 * anything waits for a decision; a decision moves the count across instantly.
 */
function ApprovalsNavSection({ db, label, onNavigate }: { db: Database; label: string; onNavigate?: () => void }) {
  const pathname = stripPortal(usePathname());
  const current = useSearchParams().get("group");
  const groups = approvalGroups(db);
  const pending = groups.find((g) => g.id === "pending")?.pending ?? 0;
  const holdsCurrent = pathname === "/approvals" || pathname.startsWith("/approvals/");
  // On a request opened from Approvals (/approvals/AH-…), the group holding it now stays lit.
  const orderId = pathname.startsWith("/approvals/") ? pathname.slice("/approvals/".length) : null;
  const holding = orderId ? approvalGroupOf(db, orderId)?.id : undefined;
  return (
    <FoldingNavSection label={label} holdsCurrent={holdsCurrent} total={pending} hot={pending > 0}>
      {groups.map((g) => (
        <SectionLink
          key={g.id}
          href={`/approvals?group=${g.id}`}
          label={g.label}
          title={g.hint}
          icon={APPROVAL_ICON[g.id]}
          active={pathname === "/approvals" ? current === g.id : holding === g.id}
          count={g.approvals.length}
          hot={g.id !== "all" && g.pending > 0}
          countTitle={g.pending > 0 ? `${g.pending} waiting for your decision` : undefined}
          onNavigate={onNavigate}
        />
      ))}
    </FoldingNavSection>
  );
}

function NavLink({
  item,
  collapsed,
  count,
  nested = false,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  count: number;
  /** Sits inside a titled section — smaller row on the section's guide rail. */
  nested?: boolean;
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
      className={cn(navItemClass(active, nested), collapsed && "justify-center px-0")}
    >
      {active && <ActivePill />}
      <NavIcon icon={Icon} active={active} nested={nested} />
      {!collapsed && <span className="relative truncate">{item.label}</span>}
      {!collapsed && count > 0 && (
        <LiveCount value={count} className={cn(countBase, "bg-brand-600 text-white shadow-[0_2px_8px_-2px_rgb(229_39_26/0.7)]")} />
      )}
      {collapsed && count > 0 && (
        <span className="absolute top-1.5 right-3 size-2 rounded-full bg-brand-500 shadow-[0_0_8px_rgb(244_66_52/0.8)] ring-2 ring-shell" />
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

/**
 * Reopens a folded section when navigation moves the current page into it.
 * Folding a section while you're on one of its pages is left alone.
 */
function useReopenOnEnter(holdsCurrent: boolean, isClosed: boolean, reopen: () => void) {
  const was = useRef(holdsCurrent);
  useEffect(() => {
    if (holdsCurrent && !was.current && isClosed) reopen();
    was.current = holdsCurrent;
    // Only an entry (holdsCurrent false -> true) should reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdsCurrent]);
}

const SLIDE = { duration: 0.32, ease: [0.22, 1, 0.36, 1] as const };

/**
 * A titled group of links that folds open and shut. It reopens when you
 * navigate into it; a folded group shows its live count total.
 */
function NavGroup({
  section,
  collapsed,
  counts,
  closed,
  onToggle,
  onNavigate,
  db,
  role,
}: {
  section: NavSection;
  collapsed: boolean;
  counts: number[];
  closed: boolean;
  onToggle: (close: boolean) => void;
  onNavigate?: () => void;
  db: Database | null;
  role?: Role;
}) {
  const pathname = stripPortal(usePathname());
  const reduce = useReducedMotion();
  const holdsCurrent = section.items.some((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
  const open = !section.title || collapsed || !closed;
  useReopenOnEnter(holdsCurrent, closed, () => onToggle(false));
  const total = counts.reduce((a, b) => a + b, 0);

  const items = (
    <div className={section.title && !collapsed ? SECTION_RAIL : "space-y-1"}>
      {section.items.map((item, i) => (
        // The work queue is its own folding section of groups (the icon rail keeps one link).
        item.badge === "queue" && !collapsed && db && role ? (
          <QueueNavSection key={`${item.href}-${item.label}`} db={db} role={role} label={item.label} onNavigate={onNavigate} />
        ) : item.badge === "approvals" && role === "checker" && !collapsed && db ? (
          <ApprovalsNavSection key={`${item.href}-${item.label}`} db={db} label={item.label} onNavigate={onNavigate} />
        ) : (
          <NavLink key={`${item.href}-${item.label}`} item={item} collapsed={collapsed} count={counts[i]} nested={!!section.title && !collapsed} onNavigate={onNavigate} />
        )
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
    <div className={SECTION_WRAP}>
      <SectionHeader label={section.title} open={open} total={total} hot onToggle={() => onToggle(open)} />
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
      <nav className="scrollbar-none relative flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label="Main">
        {navigationFor(user?.role).map((section, i) => (
          <NavGroup
            key={section.title ?? i}
            section={section}
            collapsed={collapsed}
            counts={section.items.map((item) => badgeCount(db, item.badge, user?.role))}
            closed={!!section.title && closed.has(section.title)}
            onToggle={(close) => section.title && setClosed(section.title, close)}
            onNavigate={onNavigate}
            db={db}
            role={user?.role}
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

/** Deep navy rail with a hairline right edge (shared by desktop rail and mobile drawer). */
const railSurface =
  "overflow-hidden bg-[linear-gradient(180deg,#13233f_0%,#0d1a30_45%,#0a1526_100%)] shadow-[inset_-1px_0_0_rgb(255_255_255/0.06)]";

/** Soft light pools behind the menu so the navy has depth. */
function RailGlow() {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      <span className="absolute -top-24 -left-20 size-72 rounded-full bg-brand-600/[0.10] blur-3xl" />
      <span className="absolute -right-24 bottom-24 size-64 rounded-full bg-sky-400/[0.06] blur-3xl" />
    </span>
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
        className={cn("sticky top-0 z-20 hidden h-dvh shrink-0 flex-col lg:flex", railSurface)}
      >
        <RailGlow />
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
              className="absolute inset-0 bg-shell/45 backdrop-blur-[6px]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              className={cn("absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col shadow-modal", railSurface)}
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 38 }}
            >
              <RailGlow />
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
