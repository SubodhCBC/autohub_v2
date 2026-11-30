"use client";

import Link from "@/components/layout/PortalLink";
import { stripPortal } from "@/lib/portal";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { navigationFor, type BadgeKey, type NavItem } from "@/config/navigation";
import { useDb } from "@/store/db";
import type { Database } from "@/types/domain";
import type { SessionUser } from "@/types/auth";
import { Logo } from "./Logo";
import { useSidebar } from "./SidebarContext";
import { UserMenu } from "./UserMenu";
import { queueCount } from "@/domain/queue";
import type { Role } from "@/types/auth";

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
        "group relative flex h-10 items-center gap-3 rounded-xl px-3 text-[14px] font-medium transition-colors",
        active ? "text-white" : "text-white/65 hover:bg-white/[0.06] hover:text-white",
        collapsed && "justify-center px-0",
      )}
    >
      {active && (
        <motion.span
          layoutId="sidebar-active"
          className="absolute inset-0 rounded-xl bg-gradient-to-r from-brand-600 to-brand-700 shadow-lg shadow-brand-900/30 ring-1 ring-white/10 ring-inset"
          transition={{ type: "spring", stiffness: 420, damping: 34 }}
        />
      )}
      <Icon className="relative size-[18px] shrink-0" strokeWidth={active ? 2.2 : 1.9} />
      {!collapsed && <span className="relative truncate">{item.label}</span>}
      {!collapsed && count > 0 && (
        <span
          className={cn(
            "text-badge relative ml-auto min-w-5 rounded-full px-1.5 py-0.5 text-center tabular-nums",
            active ? "bg-white/20 text-white" : "bg-brand-500/90 text-white",
          )}
        >
          {count}
        </span>
      )}
      {collapsed && count > 0 && (
        <span className="absolute top-2 right-2.5 size-2 rounded-full bg-brand-500 ring-2 ring-[#141b2b]" />
      )}
    </Link>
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
  return (
    <>
      <nav className="scrollbar-none flex-1 space-y-6 overflow-y-auto px-3 py-4" aria-label="Main">
        {navigationFor(user?.role).map((section, i) => (
          <div key={section.title ?? i}>
            {section.title &&
              (collapsed ? (
                <div className="mx-auto mb-3 h-px w-6 bg-white/10" />
              ) : (
                <p className="mb-2 px-3 text-[11px] font-semibold tracking-[0.08em] text-white/35 uppercase">
                  {section.title}
                </p>
              ))}
            <div className="space-y-1">
              {section.items.map((item) => (
                <NavLink
                  key={`${item.href}-${item.label}`}
                  item={item}
                  collapsed={collapsed}
                  count={badgeCount(db, item.badge, user?.role)}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>

      {!collapsed && (
        <div className="mx-3 mb-3 rounded-2xl border border-white/[0.07] bg-white/[0.04] p-3.5 [@media(max-height:820px)]:hidden">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-white">
            <ShieldCheck className="size-4 text-sage-300" />
            Secure workspace
          </div>
          <p className="mt-1 text-[12px] leading-snug text-white/45">
            Isolated environment with Autohub-owned identity and a tamper-evident audit trail.
          </p>
        </div>
      )}

      {user && (
        <div className="border-t border-white/[0.07] p-3">
          <UserMenu user={user} compact={collapsed} />
        </div>
      )}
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
        className="sticky top-0 hidden h-dvh shrink-0 flex-col bg-[#141b2b] lg:flex"
      >
        <div className={cn("relative flex h-[76px] items-center px-5", collapsed && "justify-center px-0")}>
          <Logo compact={collapsed} tone="light" />
        </div>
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
              className="absolute inset-y-0 left-0 flex w-[280px] max-w-[85vw] flex-col bg-[#141b2b] shadow-modal"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 38 }}
            >
              <div className="flex h-[76px] items-center justify-between px-5">
                <Logo tone="light" />
                <button
                  onClick={() => setMobileOpen(false)}
                  aria-label="Close menu"
                  className="flex size-9 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white"
                >
                  <X className="size-5" />
                </button>
              </div>
              <SidebarBody user={user} collapsed={false} onNavigate={() => setMobileOpen(false)} />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
