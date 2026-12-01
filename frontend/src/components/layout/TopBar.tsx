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
  "flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-[0_2px_8px_rgba(0,0,0,0.03)] transition-all duration-300 ease-spring hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:scale-95 focus-visible:ring-2 focus-visible:ring-brand-600/30 focus-visible:outline-none";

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
    <header className="sticky top-0 z-30 flex h-[72px] shrink-0 items-center gap-3 border-b border-line bg-white/95 px-4 shadow-[0_1px_2px_rgb(17_19_24/0.03),0_10px_24px_-18px_rgb(17_19_24/0.18)] backdrop-blur-xl sm:px-6 lg:px-8">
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
        className="group relative flex h-10 w-full max-w-[200px] cursor-text items-center rounded-xl border border-slate-200 bg-slate-50 pr-2 pl-3.5 text-left hover:bg-white transition-all duration-300 ease-spring select-none hover:border-slate-300 hover:shadow-[0_4px_14px_rgba(0,0,0,0.06)] focus-visible:ring-2 focus-visible:ring-brand-600/30 focus-visible:outline-none xs:max-w-[240px] sm:max-w-[340px] md:max-w-[420px] lg:max-w-[480px]"
      >
        <Search className="size-[18px] shrink-0 text-slate-400 transition-colors duration-300 group-hover:text-brand-600" />
        <span className="min-w-0 flex-1 truncate px-3 text-sm text-slate-400">Search…</span>
        <span className="hidden items-center gap-1 rounded-md bg-brand-50 px-2 py-1 text-[10px] font-bold tracking-[0.06em] text-brand-700 sm:flex">
          <Globe className="size-3" />
          GLOBAL
        </span>
        <kbd className="ml-1.5 hidden rounded-md border border-line bg-slate-50 px-1.5 py-1 font-sans text-[10px] font-semibold text-ink-500 sm:block">
          Ctrl K
        </kbd>
      </button>

      <div className="ml-auto flex items-center gap-3">
        <LiveIndicator className="hidden sm:inline-flex" />
        <NotificationsMenu className={cn(iconControl, "rounded-full")} />
      </div>

      <CommandSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
    </header>
  );
}
