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
 * Compact status filter for tables: one pill per group with its count, in a
 * single row beside the search. Empty groups (count 0) stay hidden unless
 * selected, so a long status list doesn't crowd the bar.
 * Same props as Tabs, so any tab row can switch to it.
 */
export function StatusTabs<T extends string>({ items, value, onChange, className }: StatusTabsProps<T>) {
  const layoutId = useId();
  const visible = items.filter((t, i) => i === 0 || t.value === value || t.count !== 0);
  return (
    <div role="tablist" className={cn("flex flex-wrap items-center gap-1", className)}>
      {visible.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "relative inline-flex h-8 shrink-0 items-center gap-2 rounded-full px-3 text-[13px] font-medium whitespace-nowrap transition-colors duration-200",
              active ? "text-white" : "text-ink-500 hover:bg-slate-100 hover:text-ink-900",
            )}
          >
            {active && <motion.span layoutId={layoutId} className="absolute inset-0 rounded-full bg-ink-900 shadow-sm" transition={{ type: "spring", stiffness: 450, damping: 36 }} />}
            <span className="relative">{t.label}</span>
            {t.count !== undefined && (
              <span
                className={cn(
                  "relative min-w-5 rounded-full px-1.5 text-center text-[11.5px] leading-5 font-semibold tabular-nums",
                  active ? "bg-white/20 text-white" : "bg-slate-100 text-ink-600",
                )}
              >
                {t.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
