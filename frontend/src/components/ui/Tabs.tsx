"use client";

import { useId } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";

export type TabItem<T extends string> = { value: T; label: string; count?: number };

type TabsProps<T extends string> = {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
};

/** Segmented pill tabs with optional counts and a sliding active indicator. */
export function Tabs<T extends string>({ items, value, onChange, className }: TabsProps<T>) {
  const layoutId = useId();
  return (
    <div
      role="tablist"
      className={cn("scrollbar-none inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-slate-100/80 p-1", className)}
    >
      {items.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(t.value)}
            className={cn(
              "relative flex h-8 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors",
              active ? "text-ink-900" : "text-ink-500 hover:text-ink-900",
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                className="absolute inset-0 rounded-full bg-white shadow-sm ring-1 ring-slate-900/5"
                transition={{ type: "spring", stiffness: 450, damping: 36 }}
              />
            )}
            <span className="relative">{t.label}</span>
            {t.count !== undefined && (
              <span
                className={cn(
                  "relative min-w-5 rounded-full px-1.5 text-center text-[11px] font-semibold tabular-nums",
                  active ? "bg-brand-50 text-brand-700" : "bg-white/80 text-ink-500",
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
