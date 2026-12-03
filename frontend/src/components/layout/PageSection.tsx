"use client";

import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Intro row under the header: heading and actions. */
export function PageIntro({
  title,
  actions,
  className,
}: {
  title: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4", className)}>
      <div className="min-w-0">
        <h2 className="font-display text-[28px] leading-tight font-bold tracking-[-0.035em] text-ink-900">{title}</h2>
        <span className="mt-2 block h-[3px] w-10 rounded-full bg-brand-500" aria-hidden />
      </div>
      {actions && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto max-sm:*:flex-auto">{actions}</div>}
    </div>
  );
}

/**
 * White card that hosts a filter bar + table + pagination footer. Every table
 * page uses it, so they share one header: status filters (segmented) on the
 * left, search and tools on the right, on a soft tinted bar.
 */
export function TableCard({ tabs, toolbar, children, footer }: { tabs?: ReactNode; toolbar?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className={cardSurface}>
      {(tabs || toolbar) && (
        <div className="relative flex flex-col gap-3 border-b border-slate-200/80 bg-white px-5 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          {tabs && <div className="min-w-0 flex-1">{tabs}</div>}
          {toolbar && <div className={cn("flex min-w-0 shrink-0 flex-col gap-2 sm:flex-row sm:items-center lg:justify-end", !tabs && "lg:w-full lg:justify-between")}>{toolbar}</div>}
        </div>
      )}
      {children}
      {footer}
    </section>
  );
}

/** The table's entry count — "All entries 6" — the same on every list page (left of the toolbar). */
export function EntriesLabel({ count, label = "All entries" }: { count: number; label?: ReactNode }) {
  return (
    <p className="inline-flex shrink-0 items-center gap-2 px-1 text-[13px] font-semibold whitespace-nowrap text-ink-900">
      {label}
      <span className="min-w-5 rounded-md bg-slate-100 px-1.5 text-center text-[11px] leading-[18px] font-semibold text-ink-700 tabular-nums">{count}</span>
    </p>
  );
}

/**
 * Panel card: a tinted title bar (with a small brand accent) above the body.
 * `flush` drops the body padding for edge-to-edge content such as tables.
 */
export function Panel({
  title,
  action,
  flush,
  className,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn(cardSurface, "flex flex-col", className)}>
      <div className="flex min-h-14 items-center justify-between gap-4 border-b border-line bg-slate-50/80 px-5 py-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="h-4 w-1 shrink-0 rounded-full bg-brand-500" aria-hidden />
          <h3 className="text-section-title line-clamp-2 sm:truncate">{title}</h3>
        </div>
        {action}
      </div>
      <div className={cn("flex-1", !flush && cardPadding)}>{children}</div>
    </section>
  );
}

/** Search box for table toolbars: press "/" to jump into it, × to clear. */
export function TableSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      e.preventDefault();
      ref.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return (
    <label className="group/search relative block w-full lg:w-72">
      <span className="sr-only">{placeholder}</span>
      <svg
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        aria-hidden
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref={ref}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && (value ? onChange("") : e.currentTarget.blur())}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-slate-200 bg-white pr-10 pl-9 text-[13px] text-ink-900 shadow-[0_1px_2px_rgb(16_24_40/0.05)] transition-[border-color,box-shadow] placeholder:text-slate-400 hover:border-slate-300 focus:border-brand-500 focus:shadow-focus focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            onChange("");
            ref.current?.focus();
          }}
          className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-ink-700"
        >
          <svg className="size-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      ) : (
        <kbd className="pointer-events-none absolute top-1/2 right-2.5 hidden -translate-y-1/2 rounded border border-slate-200 bg-slate-50 px-1.5 text-[10.5px] leading-[18px] font-medium text-slate-400 group-focus-within/search:hidden sm:block">
          /
        </kbd>
      )}
    </label>
  );
}
