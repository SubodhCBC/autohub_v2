"use client";

import { createContext, useCallback, useContext, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";

type SidebarState = {
  /** Desktop: icon-only rail. */
  collapsed: boolean;
  toggleCollapsed: () => void;
  /** Mobile/tablet: off-canvas drawer. */
  mobileOpen: boolean;
  setMobileOpen: (open: boolean) => void;
};

const SidebarContext = createContext<SidebarState | null>(null);

/* Collapsed preference lives in localStorage (per viewer), saved separately
   for small screens (< 1440px, e.g. 1366px laptops) and large screens, so a
   choice made on a big monitor never pins the laptop open (or vice versa).
   With no saved choice, small screens start on the icon rail and large
   screens start expanded. Storage can be unavailable (private mode, blocked
   site data) — then the width default applies. */
const COMPACT_QUERY = "(max-width: 1439.98px)";
const STORAGE_KEYS = { compact: "autohub.sidebar.collapsed.compact", wide: "autohub.sidebar.collapsed.wide" } as const;
const listeners = new Set<() => void>();

function isCompact() {
  return window.matchMedia(COMPACT_QUERY).matches;
}

function storageKey() {
  return isCompact() ? STORAGE_KEYS.compact : STORAGE_KEYS.wide;
}

function readCollapsed() {
  try {
    const saved = localStorage.getItem(storageKey());
    if (saved === "1") return true;
    if (saved === "0") return false;
  } catch {}
  return isCompact();
}

function writeCollapsed(value: boolean) {
  try {
    localStorage.setItem(storageKey(), value ? "1" : "0");
  } catch {}
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  const media = window.matchMedia(COMPACT_QUERY);
  listeners.add(listener);
  window.addEventListener("storage", listener);
  media.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
    media.removeEventListener("change", listener);
  };
}

export function SidebarProvider({ children }: { children: ReactNode }) {
  const collapsed = useSyncExternalStore(subscribe, readCollapsed, () => false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const toggleCollapsed = useCallback(() => writeCollapsed(!readCollapsed()), []);

  const value = useMemo(
    () => ({ collapsed, toggleCollapsed, mobileOpen, setMobileOpen }),
    [collapsed, toggleCollapsed, mobileOpen],
  );

  return <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>;
}

export function useSidebar() {
  const ctx = useContext(SidebarContext);
  if (!ctx) throw new Error("useSidebar must be used inside <SidebarProvider>");
  return ctx;
}
