import type { HTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/**
 * Table conventions:
 * - Wrap in <Card flush> and put <Pagination> after <Table>.
 * - Use `align="right"` + tabular numbers for money/quantities.
 * - Make rows clickable with `interactive` and navigate via usePortalRouter().push(`/orders/${id}`).
 */

export function Table({ className, ...props }: HTMLAttributes<HTMLTableElement>) {
  return (
    <div className="scrollbar-thin w-full overflow-x-auto">
      {/* data-table: the shared table type scale in globals.css (12px text, 10px sub text & badges). */}
      <table className={cn("data-table w-full border-collapse text-[12px] leading-5", className)} {...props} />
    </div>
  );
}

export function THead({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn("bg-slate-50/70", className)} {...props} />;
}

export function TBody({ className, ...props }: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("divide-y divide-slate-100", className)} {...props} />;
}

/** Soft tint for a row that another user just changed (fades out when removed). */
export const liveRowHighlight = "bg-sky-50/80 shadow-[inset_3px_0_0_var(--color-sky-400)] hover:bg-sky-50";

type TRProps = HTMLAttributes<HTMLTableRowElement> & {
  interactive?: boolean;
  selected?: boolean;
  /** Changed by someone else a moment ago — see store/live. */
  highlight?: boolean;
};

export function TR({ interactive, selected, highlight, className, ...props }: TRProps) {
  return (
    <tr
      className={cn(
        // Hover eases in and out (no on/off flicker): tint and the brand edge glide together.
        "transition-[background-color,box-shadow] duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)] hover:bg-slate-50/60",
        interactive && "cursor-pointer hover:bg-brand-50/40 hover:shadow-[inset_3px_0_0_var(--color-brand-500)]",
        selected && "bg-brand-50/50",
        highlight && liveRowHighlight,
        className,
      )}
      {...props}
    />
  );
}

type Align = { align?: "left" | "center" | "right" };
const alignCls = { left: "text-left", center: "text-center", right: "text-right" };

export function TH({ align = "left", className, ...props }: ThHTMLAttributes<HTMLTableCellElement> & Align) {
  return (
    <th
      scope="col"
      className={cn(
        "text-overline h-11 border-b border-line px-4 py-3 whitespace-nowrap text-ink-400 first:pl-6 last:pr-6",
        alignCls[align],
        className,
      )}
      {...props}
    />
  );
}

export function TD({ align = "left", className, ...props }: TdHTMLAttributes<HTMLTableCellElement> & Align) {
  return (
    <td
      className={cn(
        "px-4 py-3.5 align-middle text-ink-600 first:pl-6 last:pr-6",
        align === "right" && "tabular-nums",
        alignCls[align],
        className,
      )}
      {...props}
    />
  );
}
