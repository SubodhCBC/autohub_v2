"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronRight, ChevronsUpDown, Database, LogOut, Sparkles, UserRound } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { Avatar } from "@/components/ui/Avatar";
import { authService } from "@/services/auth";
import { setSession } from "@/store/session";
import { datasetOf, loadDataset, useDb, type Dataset } from "@/store/db";
import { toast } from "@/components/ui/Toast";
import { ROLE_LABELS, type SessionUser } from "@/types/auth";

/** Signed-in user card at the foot of the sidebar; opens upwards. */
export function UserMenu({ user, compact }: { user: SessionUser; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const db = useDb();
  const dataset = db ? datasetOf(db) : "sample";

  function switchDataset(kind: Dataset) {
    if (kind === dataset) return;
    loadDataset(kind);
    setOpen(false);
    toast.success(kind === "empty" ? "Workspace started empty" : "Sample orders loaded");
  }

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
          "flex w-full items-center gap-3 rounded-xl bg-gradient-to-b from-[#16274a] to-[#112038] p-2.5 text-left shadow-[inset_0_1px_0_rgb(255_255_255/0.06),0_4px_12px_-6px_rgb(0_0_0/0.6)] ring-1 ring-[#2a3f66] transition-colors ring-inset hover:from-[#1b2e55] hover:to-[#142543]",
          compact && "justify-center",
        )}
      >
        <Avatar name={user.name} size="md" status="online" className="[&>span]:ring-[#14243f]" />
        {!compact && (
          <>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-sm font-semibold text-white">{user.name}</span>
              <span className="block truncate text-[11.5px] font-medium text-[#8494b2]">
                {ROLE_LABELS[user.role]}
              </span>
            </span>
            <ChevronsUpDown className="size-4 text-[#5d6f92]" />
          </>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            className="absolute bottom-[calc(100%+10px)] left-0 z-50 w-[288px] origin-bottom-left overflow-hidden rounded-2xl border border-line bg-white p-1.5 shadow-modal"
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: "spring", stiffness: 500, damping: 34 }}
          >
            {/* Identity band — the sidebar's navy, with a red hairline and soft glow */}
            <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-[#16274a] to-[#0b1628] px-4 pt-4 pb-3.5">
              <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-brand-600 via-brand-500/60 to-transparent" />
              <span aria-hidden className="pointer-events-none absolute -top-10 -right-8 size-28 rounded-full bg-brand-600/25 blur-2xl" />
              <div className="relative flex items-center gap-3">
                <Avatar name={user.name} size="lg" status="online" className="[&>span]:ring-[#16274a]" />
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold text-white">{user.name}</p>
                  <p className="truncate text-[12px] text-[#8494b2]">{user.email}</p>
                </div>
              </div>
              <div className="relative mt-3 flex flex-wrap gap-1.5">
                <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-white ring-1 ring-white/10 ring-inset">{user.title}</span>
                <span className="rounded-md bg-brand-600/90 px-2 py-0.5 text-[11px] font-semibold text-white">{ROLE_LABELS[user.role]}</span>
              </div>
            </div>

            {/* Profile settings shortcuts */}
            <nav className="px-1 pt-2 pb-1.5" aria-label="Profile settings">
              {[
                { href: "/profile#profile", icon: UserRound, label: "Profile settings" },
              ].map(({ href, icon: Icon, label }) => (
                <Link
                  key={href}
                  href={href}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="group flex items-center gap-2.5 rounded-xl px-2 py-2 transition-colors hover:bg-slate-50"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-ink-500 ring-1 ring-slate-200/70 transition-colors ring-inset group-hover:bg-white group-hover:text-brand-600 group-hover:ring-brand-100">
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-semibold text-ink-800">{label}</span>
                  </span>
                  <ChevronRight className="size-4 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-ink-500" />
                </Link>
              ))}
            </nav>

            <div className="mx-1.5 h-px bg-line" />

            {/* Workspace data: sample orders, or an empty day-one workspace */}
            <div className="px-2.5 pt-2.5 pb-2">
              <p className="mb-2 text-[11px] font-semibold tracking-wide text-ink-400 uppercase">Workspace data</p>
              <div role="radiogroup" aria-label="Workspace data" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100/80 p-1 ring-1 ring-slate-200/70 ring-inset">
                {(
                  [
                    { kind: "sample", label: "Sample orders", icon: Database },
                    { kind: "empty", label: "Fresh start", icon: Sparkles },
                  ] as const
                ).map(({ kind, label, icon: Icon }) => {
                  const on = dataset === kind;
                  return (
                    <button
                      key={kind}
                      role="radio"
                      aria-checked={on}
                      onClick={() => switchDataset(kind)}
                      className={cn(
                        "flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] font-semibold transition-all",
                        on ? "bg-white text-ink-900 shadow-[0_1px_3px_rgb(16_24_40/0.1)] ring-1 ring-slate-200 ring-inset" : "text-ink-500 hover:text-ink-800",
                      )}
                    >
                      <Icon className={cn("size-3.5", on && "text-brand-600")} />
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mx-1.5 h-px bg-line" />

            <button
              role="menuitem"
              onClick={signOut}
              className="group mt-1.5 flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-brand-50"
            >
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset transition-colors group-hover:bg-brand-600 group-hover:text-white">
                <LogOut className="size-3.5" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-ink-800 group-hover:text-brand-700">Sign out</span>
              </span>
              <ChevronRight className="size-4 text-ink-400 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
