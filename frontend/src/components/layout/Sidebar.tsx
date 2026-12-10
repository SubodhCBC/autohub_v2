"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "@/components/layout/PortalLink";
import { stripPortal } from "@/lib/portal";
import { usePathname, useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { BadgeCheck, ChevronDown, CircleCheck, CircleDollarSign, Clock3, Hourglass, FileClock, FilePlus2, ListChecks, PackageCheck, ReceiptText, ShieldCheck, X, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { navigationFor, type BadgeKey, type NavItem, type NavSection } from "@/config/navigation";
import { useDb } from "@/store/db";
import type { Database } from "@/types/domain";
import type { SessionUser } from "@/types/auth";
import { Logo } from "./Logo";
import { useSidebar } from "./SidebarContext";
import { UserMenu } from "./UserMenu";
import { approvalGroupOf, checkerApprovalGroups, queueCount, queueFor, withCheckerIds, type ApprovalGroupId } from "@/domain/queue";
import { hasVehicleImages, myOpenExceptions } from "@/domain/selectors";
import { ROLE_LABELS, type Role } from "@/types/auth";

/**
 * Sidebar head: a darker navy panel that frames the rail (the footer matches).
 * Red stays an accent — a hairline along the top edge and a soft glow behind the mark.
 */
function SidebarHead({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "relative z-10 flex h-[72px] shrink-0 items-center border-b border-white/[0.07] bg-[#08111f]/85 px-5 shadow-[0_10px_22px_-14px_rgb(0_0_0/0.9)] backdrop-blur-sm",
        className,
      )}
    >
      <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-brand-600" />
      {/* Faint highlight along the header's lower edge, so it reads as its own band */}
      <span aria-hidden className="pointer-events-none absolute inset-x-5 -bottom-px h-px bg-gradient-to-r from-transparent via-white/[0.14] to-transparent" />
      {children}
    </div>
  );
}

function badgeCount(db: Database | null, key: BadgeKey | undefined, role?: Role) {
  if (!db || !key) return 0;
  switch (key) {
    case "exceptions":
      // Same list as the Exceptions page's first tab.
      return role ? myOpenExceptions(db, role).length : 0;
    case "approvals":
      // Orders with the Checker — the same number as Pending approvals and Employee › Awaiting Checker.
      return withCheckerIds(db).size;
    case "queue":
      return role ? queueCount(db, role) : 0;
    case "missing_images":
      return db.orders.filter((o) => !hasVehicleImages(o)).length;
    case "covered_images":
      return db.orders.filter((o) => hasVehicleImages(o)).length;
  }
}

function matchesNavHref(pathname: string, search: URLSearchParams, href: string) {
  const [targetPath, query] = href.split("?");
  if (query) {
    if (pathname !== targetPath) return false;
    const params = new URLSearchParams(query);
    for (const [k, v] of params.entries()) {
      if (search.get(k) !== v) return false;
    }
    return true;
  }
  return pathname === targetPath || pathname.startsWith(`${targetPath}/`);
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
    "group relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] tracking-[-0.005em] transition-colors duration-200",
    nested && "pl-2.5",
    active ? "font-semibold text-white" : "font-medium text-[#a3b0c8] hover:text-white",
  );
}

/**
 * Selected-item highlight: a frosted glass pill with a glowing red edge on the
 * left. It glides between items (shared layoutId) as you navigate.
 */
function ActivePill({ nested = false }: { nested?: boolean }) {
  return (
    <motion.span
      layoutId="sidebar-active"
      className={cn(
        "absolute inset-0 rounded-lg bg-brand-500/[0.2] shadow-[inset_0_1px_0_rgb(255_255_255/0.07),0_8px_20px_-12px_rgb(229_39_26/0.55)]",
        // Inside a sub-menu panel the panel already draws the outline, so no second ring.
        !nested && "ring-1 ring-brand-400/[0.35] ring-inset",
      )}
      transition={{ type: "spring", stiffness: 420, damping: 34 }}
    >
      {/* Red edge: on the rail's left edge at the top level, on the sub-menu panel's border inside a section. */}
      <span className={cn("absolute top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-brand-500 shadow-[0_0_12px_2px_rgb(244_66_52/0.6)]", nested ? "-left-1" : "-left-3")} />
    </motion.span>
  );
}

/** Line icon: brightens and nudges on hover; glows red on the active page. */
function NavIcon({ icon: Icon, active }: { icon: LucideIcon; active: boolean; nested?: boolean }) {
  return (
    <span className="relative flex size-5 shrink-0 items-center justify-center">
      <Icon
        className={cn(
          "size-[17px] transition-[color,transform,filter] duration-300 ease-spring",
          active ? "text-brand-400 drop-shadow-[0_0_6px_rgb(244_66_52/0.55)]" : "text-[#6f80a3] group-hover:translate-x-[1px] group-hover:scale-110 group-hover:text-[#dbe3f0]",
        )}
        strokeWidth={active ? 2.2 : 1.85}
      />
    </span>
  );
}

const countBase = "relative ml-auto min-w-[20px] rounded-md px-1.5 text-center text-[11px] leading-[18px] font-semibold tabular-nums transition-colors";

/** Icon per work-queue group. */
const GROUP_ICON: Record<string, LucideIcon> = {
  po: FilePlus2,
  invoice: ReceiptText,
  payment: Clock3,
  paid: CircleDollarSign,
  clear: BadgeCheck,
  confirm: CircleDollarSign,
  checker: Hourglass,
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
        {active && <ActivePill nested />}
        <NavIcon icon={Icon} active={active} nested />
        <span className="relative truncate">{label}</span>
        {count !== undefined && (
          <LiveCount
            value={count}
            className={cn(
              countBase,
              hot ? "bg-brand-500/15 text-brand-300 ring-1 ring-brand-500/30 ring-inset" : active ? "text-white/80" : "text-[#5f7092]",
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
function SectionHeader({ label, open, total, hot, current, onToggle }: { label: string; open: boolean; total: number; hot: boolean; current: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-expanded={open}
      title={open ? `Collapse ${label}` : `Expand ${label}`}
      className="group/sec flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left transition-colors duration-200 hover:bg-white/[0.04]"
    >
      <span className={cn("truncate text-[10.5px] font-bold tracking-[0.16em] uppercase transition-colors duration-200", current ? "text-white" : "text-[#e3e9f3] group-hover/sec:text-white")}>{label}</span>
      {current && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-brand-500 shadow-[0_0_8px_rgb(244_66_52/0.8)]" />}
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
      <ChevronDown
        className={cn("ml-auto size-4 shrink-0 text-[#e3e9f3] transition-[transform,color] duration-300 ease-spring group-hover/sec:text-white", !open && "-rotate-90", current && "text-white")}
        strokeWidth={2.4}
      />
    </button>
  );
}

/** Sub-items of a section: grouped in a faint raised panel with a hairline outline, so they read as children of the header. */
const SECTION_RAIL =
  "relative mt-1 space-y-px rounded-xl bg-white/[0.03] p-1 ring-1 ring-white/[0.07] ring-inset shadow-[inset_0_1px_0_rgb(255_255_255/0.03)]";

/**
 * Divider above each titled section — the same in every portal: a hairline inset to line up with
 * the items, with equal space above (the nav's gap-4 / mt-4) and below (pt-4).
 */
const SECTION_WRAP = "relative pt-3";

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
    <div className={cn("mt-4", SECTION_WRAP)}>
      <SectionHeader label={label} open={open} total={total} hot={hot} current={holdsCurrent} onToggle={() => setClosed(label, open)} />
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="groups"
            style={{ overflow: "hidden" }}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1, transitionEnd: { overflow: "visible" } }}
            exit={{ height: 0, opacity: 0, overflow: "hidden" }}
            transition={reduce ? { duration: 0 } : SLIDE}
          >
            {/* The panel sits inside the folding wrapper so its padding folds away smoothly too. */}
            <ul aria-label={label} className={SECTION_RAIL}>
              {children}
            </ul>
          </motion.div>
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
  // Folded, the title shows the orders in the groups below, each once (an order with an open Checker
  // request can sit in Awaiting payment and Awaiting Checker at the same time).
  const total = new Set(groups.flatMap((g) => g.orders.map((o) => o.id))).size;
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

const APPROVAL_ICON: Record<ApprovalGroupId, LucideIcon> = { all: ListChecks, pending: Clock3, approved: CircleCheck, declined: ListChecks };

/**
 * The checker's Approvals as a folding section — Pending approvals · Approved, each
 * with its live request count (the same number as the page). Pending is red while
 * anything waits for a decision; a decision moves the count across instantly.
 */
function ApprovalsNavSection({ db, label, onNavigate }: { db: Database; label: string; onNavigate?: () => void }) {
  const pathname = stripPortal(usePathname());
  const current = useSearchParams().get("group");
  const groups = checkerApprovalGroups(db);
  const pendingGroup = groups.find((g) => g.id === "pending");
  // Red while anything waits for a decision; the folded total is the whole Pending list (incl. on hold).
  const pending = pendingGroup?.pending ?? 0;
  const pendingTotal = pendingGroup?.approvals.length ?? 0;
  const holdsCurrent = pathname === "/approvals" || pathname.startsWith("/approvals/");
  // On a request opened from Approvals (/approvals/AH-…), the group holding it now stays lit.
  const orderId = pathname.startsWith("/approvals/") ? pathname.slice("/approvals/".length) : null;
  const holding = orderId ? approvalGroupOf(db, orderId)?.id : undefined;
  return (
    <FoldingNavSection label={label} holdsCurrent={holdsCurrent} total={pendingTotal} hot={pending > 0}>
      {groups.map((g) => (
        <SectionLink
          key={g.id}
          href={`/approvals?group=${g.id}`}
          label={g.label}
          title={g.hint}
          icon={APPROVAL_ICON[g.id]}
          active={pathname === "/approvals" ? current === g.id : holding === g.id}
          count={g.approvals.length}
          hot={g.pending > 0}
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
  hasDb,
  nested = false,
  onNavigate,
}: {
  item: NavItem;
  collapsed: boolean;
  count: number;
  hasDb: boolean;
  /** Sits inside a titled section — smaller row on the section's guide rail. */
  nested?: boolean;
  onNavigate?: () => void;
}) {
  const pathname = stripPortal(usePathname());
  const search = useSearchParams();
  const active = matchesNavHref(pathname, search, item.href);
  const Icon = item.icon;
  const isImageStat = item.badge === "missing_images" || item.badge === "covered_images";
  const isHot = item.badge === "missing_images" ? count > 0 : item.badge !== "covered_images" && count > 0;
  const showCount = item.badge ? (isImageStat ? hasDb : count > 0) : false;

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      title={collapsed ? item.label : undefined}
      aria-current={active ? "page" : undefined}
      className={cn(navItemClass(active, nested), collapsed && "justify-center px-0")}
    >
      {active && <ActivePill nested={nested} />}
      <NavIcon icon={Icon} active={active} nested={nested} />
      {!collapsed && <span className="relative truncate">{item.label}</span>}
      {!collapsed && showCount && (
        <LiveCount
          value={count}
          className={cn(
            countBase,
            isHot
              ? "bg-brand-500/15 text-brand-300 ring-1 ring-brand-500/30 ring-inset"
              : item.badge === "missing_images" && count === 0
                ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/25 ring-inset"
                : "bg-white/[0.08] text-[#9eb0ce]",
          )}
        />
      )}
      {collapsed && isHot && (
        <span className="absolute top-1.5 right-3 size-2 rounded-full bg-brand-500 shadow-[0_0_8px_rgb(244_66_52/0.8)] ring-2 ring-shell" />
      )}
      {collapsed && (
        <span
          role="tooltip"
          className="pointer-events-none absolute left-full z-50 ml-3 flex -translate-x-1 items-center gap-2 rounded-lg bg-[#08111f] px-2.5 py-1.5 text-[12px] font-medium whitespace-nowrap text-white opacity-0 shadow-lg ring-1 ring-white/10 transition-all duration-150 group-hover:translate-x-0 group-hover:opacity-100"
        >
          {item.label}
          {showCount && (
            <span
              className={cn(
                "rounded px-1.5 text-[10.5px] font-semibold tabular-nums",
                isHot ? "bg-brand-500/25 text-brand-300" : "bg-white/10 text-slate-200",
              )}
            >
              {count}
            </span>
          )}
        </span>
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
  const holdsCurrent = section.items.some((i) => {
    const base = i.href.split("?")[0];
    return pathname === base || pathname.startsWith(`${base}/`);
  });
  const open = !section.title || collapsed || !closed;
  useReopenOnEnter(holdsCurrent, closed, () => onToggle(false));
  const total = section.items.reduce((sum, item, idx) => (item.badge === "covered_images" ? sum : sum + counts[idx]), 0);

  const items = (
    <div className={section.title && !collapsed ? SECTION_RAIL : "space-y-1"}>
      {section.items.map((item, i) => (
        // The work queue is its own folding section of groups (the icon rail keeps one link).
        item.badge === "queue" && !collapsed && db && role ? (
          <QueueNavSection key={`${item.href}-${item.label}`} db={db} role={role} label={item.label} onNavigate={onNavigate} />
        ) : item.badge === "approvals" && role === "checker" && !collapsed && db ? (
          <ApprovalsNavSection key={`${item.href}-${item.label}`} db={db} label={item.label} onNavigate={onNavigate} />
        ) : (
          <NavLink key={`${item.href}-${item.label}`} item={item} collapsed={collapsed} count={counts[i]} hasDb={!!db} nested={!!section.title && !collapsed} onNavigate={onNavigate} />
        )
      ))}
    </div>
  );

  if (!section.title) return items;
  if (collapsed)
    return (
      <div>
        <div className="mx-auto mb-4 h-px w-6 bg-white/[0.07]" />
        {items}
      </div>
    );

  return (
    <div className={SECTION_WRAP}>
      <SectionHeader label={section.title} open={open} total={total} hot current={holdsCurrent} onToggle={() => onToggle(open)} />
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
      <nav className="scrollbar-none relative flex-1 space-y-3 overflow-y-auto px-3 pt-5 pb-5" aria-label="Main">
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
      <div className="relative z-10 border-t border-white/[0.07] bg-[#08111f]/85 p-3 shadow-[0_-10px_22px_-14px_rgb(0_0_0/0.9)] backdrop-blur-sm">
        <span aria-hidden className="pointer-events-none absolute inset-x-5 -top-px h-px bg-gradient-to-r from-transparent via-white/[0.14] to-transparent" />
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


/** Flat navy rail with a hairline right edge (shared by desktop rail and mobile drawer). */
const railSurface =
  "overflow-hidden bg-[linear-gradient(180deg,#111f38_0%,#0d1a30_55%,#0a1528_100%)] shadow-[inset_-1px_0_0_rgb(255_255_255/0.06)]";

/** Texture behind the rail: fine dots fading down, and a soft red glow behind the logo. */
function RailTexture() {
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_55%)]"
        style={{ backgroundImage: "radial-gradient(rgb(255 255 255 / 0.05) 1px, transparent 1px)", backgroundSize: "14px 14px" }}
      />
      <div aria-hidden className="pointer-events-none absolute -top-24 -left-16 size-64 rounded-full bg-brand-600/[0.12] blur-3xl" />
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
        className={cn("sticky top-0 z-20 hidden h-dvh shrink-0 flex-col lg:flex", railSurface)}
      >
        <RailTexture />
        <SidebarHead className={cn(collapsed && "justify-center px-0")}>
          <Logo className="relative" compact={collapsed} tone="light" size={32} caption={user ? `${ROLE_LABELS[user.role]} portal` : "Continuity"} />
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
              <RailTexture />
              <SidebarHead className="justify-between">
                <Logo className="relative" tone="light" size={28} caption={user ? `${ROLE_LABELS[user.role]} portal` : "Continuity"} />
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
