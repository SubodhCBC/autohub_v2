"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronsUpDown, LogOut } from "lucide-react";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { authService } from "@/services/auth";
import { setSession } from "@/store/session";
import { ROLE_LABELS, type SessionUser } from "@/types/auth";

/** Signed-in user card at the foot of the sidebar; opens upwards. */
export function UserMenu({ user, compact }: { user: SessionUser; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Don't restore an open menu when the route is shown again (Activity).
  useLayoutEffect(() => () => setOpen(false), []);

  async function signOut() {
    setOpen(false);
    await authService.signOut();
    setSession(null);
    router.replace("/login");
  }

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl p-2 text-left transition-colors hover:bg-white/[0.06]",
          compact && "justify-center",
        )}
      >
        <Avatar name={user.name} size="md" status="online" className="[&>span]:ring-[#141b2b]" />
        {!compact && (
          <>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-semibold text-white">{user.name}</span>
              <span className="block truncate text-[11px] font-semibold tracking-[0.06em] text-white/45 uppercase">
                {ROLE_LABELS[user.role]}
              </span>
            </span>
            <ChevronsUpDown className="size-4 text-white/40" />
          </>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            className="absolute bottom-[calc(100%+8px)] left-0 z-50 w-64 origin-bottom-left rounded-2xl border border-line bg-white p-1.5 shadow-modal"
            initial={{ opacity: 0, scale: 0.96, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 4 }}
            transition={{ type: "spring", stiffness: 500, damping: 34 }}
          >
            <div className="flex items-center gap-3 px-3 py-3">
              <Avatar name={user.name} size="lg" />
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-ink-900">{user.name}</p>
                <p className="text-caption truncate">{user.email}</p>
                <Badge variant="brand" className="mt-1.5">
                  {user.title}
                </Badge>
              </div>
            </div>
            <div className="my-1 h-px bg-line" />
            <button
              role="menuitem"
              onClick={signOut}
              className="flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-ink-700 transition-colors hover:bg-brand-50 hover:text-brand-700"
            >
              <LogOut className="size-4" />
              Sign out
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
