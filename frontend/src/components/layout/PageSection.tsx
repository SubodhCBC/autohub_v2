import { cardPadding, cardSurface } from "@/lib/surfaces";
import type { ReactNode } from "react";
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
    <div className={cn("mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between", className)}>
      <div className="min-w-0">
        <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.03em] text-ink-900">{title}</h2>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** White card that hosts a toolbar + table + pagination footer. */
export function TableCard({ tabs, toolbar, children, footer }: { tabs?: ReactNode; toolbar?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className={cardSurface}>
      {/* One bar: status filters on the left, search and tools on the right */}
      {(tabs || toolbar) && (
        <div className="flex flex-col gap-2.5 border-b border-line px-3 py-2.5 sm:px-4 lg:flex-row lg:items-start lg:justify-between">
          {tabs && <div className="min-w-0 flex-1">{tabs}</div>}
          {toolbar && <div className={cn("flex min-w-0 shrink-0 flex-col gap-2 sm:flex-row sm:items-center lg:justify-end", !tabs && "lg:w-full lg:justify-between")}>{toolbar}</div>}
        </div>
      )}
      {children}
      {footer}
    </section>
  );
}

/** Panel card with a title row. */
export function Panel({
  title,
  action,
  className,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cn(cardSurface, cardPadding, className)}>
      <div className="mb-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-section-title">{title}</h3>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Search box for table toolbars. */
export function TableSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <label className="relative block w-full lg:w-64">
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
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-full border border-line bg-white pr-3 pl-9 text-[13px] text-ink-900 transition-[border-color,box-shadow] placeholder:text-slate-400 hover:border-line-strong focus:border-brand-500 focus:shadow-focus focus:outline-none"
      />
    </label>
  );
}
