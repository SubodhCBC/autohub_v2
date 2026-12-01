"use client";

import { useEffect, useState } from "react";
import { Globe, Menu, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { useSidebar } from "./SidebarContext";
import { CommandSearch } from "./CommandSearch";
import { NotificationsMenu } from "./NotificationsMenu";
import { LiveIndicator } from "./LiveSync";

/** Square icon control — menu toggle and notifications. */
const iconControl =
  "flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200/80 bg-white text-ink-600 shadow-[0_1px_2px_rgb(16_24_40/0.05)] transition-all duration-300 ease-spring hover:border-slate-300 hover:text-ink-900 hover:shadow-[0_4px_12px_-4px_rgb(16_24_40/0.15)] active:scale-95 focus-visible:shadow-focus focus-visible:outline-none";

export function TopBar() {
  const { toggleCollapsed, setMobileOpen } = useSidebar();
  const [searchOpen, setSearchOpen] = useState(false);

  // Ctrl/⌘ + K opens search.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function toggleMenu() {
    if (window.matchMedia("(min-width: 1024px)").matches) toggleCollapsed();
    else setMobileOpen(true);
  }

  return (
    <header className="sticky top-0 z-30 flex h-[72px] shrink-0 items-center gap-3 border-b border-slate-200/70 bg-white/75 px-4 shadow-[0_8px_24px_-20px_rgb(11_22_40/0.35)] backdrop-blur-xl backdrop-saturate-150 sm:px-6 lg:px-8">
      {/* Brand hairline fading out from the sidebar edge */}
      <span aria-hidden className="pointer-events-none absolute inset-x-0 bottom-[-1px] h-px bg-gradient-to-r from-brand-500/70 via-brand-300/30 to-transparent" />
      <button
        onClick={toggleMenu}
        aria-label="Toggle navigation"
        className={iconControl}
      >
        <Menu className="size-5" />
      </button>

      <button
        onClick={() => setSearchOpen(true)}
        aria-label="Search (Ctrl K)"
        className="group relative flex h-10 w-full max-w-[200px] cursor-text items-center rounded-xl border border-slate-200/80 bg-slate-50/80 pr-1.5 pl-3.5 text-left shadow-[inset_0_1px_2px_rgb(16_24_40/0.04)] transition-all duration-300 ease-spring select-none hover:border-slate-300 hover:bg-white hover:shadow-[0_6px_18px_-8px_rgb(16_24_40/0.18)] focus-visible:shadow-focus focus-visible:outline-none xs:max-w-[240px] sm:max-w-[340px] md:max-w-[420px] lg:max-w-[480px]"
      >
        <Search className="size-[18px] shrink-0 text-ink-400 transition-colors duration-300 group-hover:text-brand-600" />
        <span className="min-w-0 flex-1 truncate px-3 text-[13.5px] text-ink-400">Search orders, chassis, customers…</span>
        <span className="hidden items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-bold tracking-[0.08em] text-ink-400 sm:flex">
          <Globe className="size-3" />
          GLOBAL
        </span>
        <kbd className="ml-1 hidden items-center rounded-lg border border-slate-200 bg-white px-2 py-1 font-sans text-[10.5px] font-semibold text-ink-500 shadow-[0_1px_0_rgb(16_24_40/0.08)] sm:flex">
          Ctrl K
        </kbd>
      </button>

      <div className="ml-auto flex items-center gap-3">
        <LiveIndicator className="hidden sm:inline-flex" />
        <span aria-hidden className="hidden h-6 w-px bg-slate-200 sm:block" />
        <NotificationsMenu className={cn(iconControl, "rounded-full")} />
      </div>

      <CommandSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
    </header>
  );
}
