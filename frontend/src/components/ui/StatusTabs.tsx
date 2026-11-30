"use client";

import { useId } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";
import type { TabItem } from "./Tabs";

type StatusTabsProps<T extends string> = {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
};

/**
 * Status bar that doubles as the table filter: one labelled cell per group with
 * its count, divided by hairlines. The selected cell is tinted and underlined.
 * Same props as Tabs, so any tab row can switch to it.
 */
export function StatusTabs<T extends string>({ items, value, onChange, className }: StatusTabsProps<T>) {
  const layoutId = useId();
  return (
    <div role="tablist" className={cn("scrollbar-none flex overflow-x-auto", className)}>
      {items.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "group relative min-w-[120px] flex-1 border-r border-slate-100 px-5 py-3.5 text-left transition-colors duration-300 last:border-r-0",
              active ? "bg-brand-50/50" : "hover:bg-slate-50/80",
            )}
          >
            <span
              className={cn(
                // Wraps to two lines on busy bars; the fixed height keeps counts aligned.
                "line-clamp-2 block min-h-[26px] text-[10.5px] leading-[13px] font-medium tracking-[0.08em] uppercase transition-colors duration-300",
                active ? "text-brand-700" : "text-ink-400 group-hover:text-ink-600",
              )}
            >
              {t.label}
            </span>
            <span className={cn("mt-1 block text-[22px] leading-7 font-medium tracking-[-0.02em] tabular-nums", active ? "text-ink-900" : t.count === 0 ? "text-ink-300" : "text-ink-700")}>
              {t.count ?? "—"}
            </span>
            {active && <motion.span layoutId={layoutId} className="absolute inset-x-0 bottom-0 h-0.5 bg-brand-600" transition={{ type: "spring", stiffness: 450, damping: 36 }} />}
          </button>
        );
      })}
    </div>
  );
}
