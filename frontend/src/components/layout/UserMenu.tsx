"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, ChevronsUpDown, LogOut, UserRound } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { authService } from "@/services/auth";
import { setSession } from "@/store/session";
import { ROLE_LABELS, type SessionUser } from "@/types/auth";

const MENU_WIDTH = 280;

/**
 * Signed-in user card at the foot of the sidebar; the menu opens upwards.
 * The menu is rendered in a portal with fixed positioning, so the sidebar's
 * overflow never clips it (expanded or collapsed).
 */
export function UserMenu({ user, compact }: { user: SessionUser; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; bottom: number; width: number; maxHeight: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  /**
   * Anchor the menu above the card — or beside it when the sidebar is collapsed and there's room —
   * always inside the window: narrower on small phones, scrolling if the window is short.
   */
  function place() {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(MENU_WIDTH, vw - 16);
    const beside = compact && r.right + 10 + width <= vw - 8;
    const left = Math.max(8, Math.min(beside ? r.right + 10 : r.left, vw - width - 8));
    const bottom = beside ? Math.max(8, vh - r.bottom) : vh - r.top + 10;
    setPos({ left, bottom, width, maxHeight: Math.max(160, vh - bottom - 8) });
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!buttonRef.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", place);
    // The sidebar drawer can scroll on phones — keep the menu on its card.
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, compact]);

  // Don't restore an open menu when the route is shown again (Activity).
  useLayoutEffect(() => () => setOpen(false), []);

  async function signOut() {
    setOpen(false);
    await authService.signOut();
    setSession(null);
    router.replace("/login");
  }

  const menu = (
    <AnimatePresence>
      {open && pos && (
        <motion.div
          ref={menuRef}
          role="menu"
          style={{ position: "fixed", left: pos.left, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxHeight }}
          className="z-[80] origin-bottom-left overflow-x-hidden overflow-y-auto overscroll-contain rounded-2xl border border-slate-200/80 bg-white shadow-[0_24px_48px_-16px_rgb(16_24_40/0.28),0_4px_12px_-4px_rgb(16_24_40/0.08)]"
          initial={{ opacity: 0, scale: 0.96, y: 6 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 6 }}
          transition={{ type: "spring", stiffness: 500, damping: 34 }}
        >
          {/* Who's signed in */}
          <div className="relative bg-gradient-to-b from-slate-50 to-white px-4 pt-4 pb-3.5">
            <span aria-hidden className="absolute inset-x-0 top-0 h-[3px] bg-gradient-to-r from-brand-600 via-brand-500 to-brand-600" />
            <div className="flex items-center gap-3">
              <Avatar name={user.name} size="lg" status="online" />
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-ink-900">{user.name}</p>
                <p className="mt-0.5 truncate text-[12px] text-ink-500">{user.email}</p>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-slate-200/80 ring-inset">
              <span className="min-w-0 truncate text-[12px] text-ink-600">{user.title || "Team member"}</span>
              <span className="shrink-0 rounded-md bg-brand-50 px-1.5 py-0.5 text-[10.5px] font-semibold tracking-[0.04em] text-brand-700 uppercase">{ROLE_LABELS[user.role]}</span>
            </div>
          </div>

          <div className="border-t border-slate-100 p-1.5">
            <Link
              href="/profile#profile"
              role="menuitem"
              onClick={() => setOpen(false)}
              className="group flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition-colors hover:bg-slate-50 sm:py-2"
            >
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100/80 text-ink-500 transition-colors group-hover:bg-brand-50 group-hover:text-brand-600">
                <UserRound className="size-4" />
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block text-[13px] font-medium text-ink-800">Profile settings</span>
                <span className="block text-[11.5px] text-ink-400">Your details and password</span>
              </span>
              <ChevronRight className="size-4 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-500" />
            </Link>
          </div>

          <div className="border-t border-slate-100 p-1.5">
            <button role="menuitem" onClick={signOut} className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-red-50 sm:py-2">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100/80 text-ink-500 transition-colors group-hover:bg-red-100 group-hover:text-red-600">
                <LogOut className="size-4" />
              </span>
              <span className="text-[13px] font-medium text-ink-800 group-hover:text-red-700">Sign out</span>
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        onClick={() => {
          place();
          setOpen((o) => !o);
        }}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl bg-[#16274a] p-2.5 text-left shadow-[inset_0_1px_0_rgb(255_255_255/0.06),0_4px_12px_-6px_rgb(0_0_0/0.6)] ring-1 ring-[#2a3f66] transition-colors ring-inset hover:bg-[#1b2e55]",
          compact && "justify-center",
        )}
      >
        <Avatar name={user.name} size="md" status="online" className="[&>span]:ring-[#14243f]" />
        {!compact && (
          <>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-semibold text-white">{user.name}</span>
              <span className="block truncate text-[11.5px] font-medium text-[#8494b2]">{ROLE_LABELS[user.role]}</span>
            </span>
            <ChevronsUpDown className="size-4 text-[#5d6f92]" />
          </>
        )}
      </button>
      {typeof document !== "undefined" && createPortal(menu, document.body)}
    </div>
  );
}
