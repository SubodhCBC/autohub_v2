"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Select } from "./FormControls";

type PaginationProps = {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  className?: string;
};

/** Build a compact page list like [1, "…", 4, 5, 6, "…", 12]. */
export function getPageItems(page: number, pageCount: number): (number | "…")[] {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const items: (number | "…")[] = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(pageCount - 1, page + 1);
  if (start > 2) items.push("…");
  for (let p = start; p <= end; p++) items.push(p);
  if (end < pageCount - 1) items.push("…");
  items.push(pageCount);
  return items;
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [5, 10],
  itemLabel = "records",
  className,
}: PaginationProps) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  const navBtn =
    "inline-flex size-8 items-center justify-center rounded-lg text-ink-700 transition-colors hover:bg-slate-100 disabled:pointer-events-none disabled:opacity-40";

  return (
    <div
      className={cn(
        "flex flex-col gap-3 border-t border-line bg-slate-50/40 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-6",
        className,
      )}
    >
      <div className="flex items-center gap-3">
        <p className="text-caption">
          Showing <span className="font-medium text-ink-700 tabular-nums">{from}</span>–
          <span className="font-medium text-ink-700 tabular-nums">{to}</span> of{" "}
          <span className="font-medium text-ink-700 tabular-nums">{total}</span> {itemLabel}
        </p>
        {onPageSizeChange && (
          <Select
            aria-label="Rows per page"
            className="h-8 w-[4.75rem] text-xs"
            value={String(pageSize)}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            options={pageSizeOptions.map((n) => ({ label: String(n), value: String(n) }))}
          />
        )}
      </div>

      {/* One page: the count is enough, no page buttons. */}
      {pageCount > 1 && (
      <nav aria-label="Pagination" className="flex items-center gap-1">
        <button className={navBtn} onClick={() => onPageChange(page - 1)} disabled={page <= 1} aria-label="Previous page">
          <ChevronLeft className="size-4" />
        </button>
        {getPageItems(page, pageCount).map((item, i) =>
          item === "…" ? (
            <span key={`gap-${i}`} className="w-6 text-center text-sm text-slate-400">
              …
            </span>
          ) : (
            <button
              key={item}
              onClick={() => onPageChange(item)}
              aria-current={item === page ? "page" : undefined}
              className={cn(
                "inline-flex h-8 min-w-8 items-center justify-center rounded-lg px-2 text-[13px] font-medium tabular-nums transition-colors",
                item === page ? "bg-brand-800 text-white shadow-sm shadow-brand-800/25" : "text-ink-700 hover:bg-white hover:shadow-[0_1px_2px_rgb(16_24_40/0.06)] hover:ring-1 hover:ring-slate-200",
              )}
            >
              {item}
            </button>
          ),
        )}
        <button
          className={navBtn}
          onClick={() => onPageChange(page + 1)}
          disabled={page >= pageCount}
          aria-label="Next page"
        >
          <ChevronRight className="size-4" />
        </button>
      </nav>
      )}
    </div>
  );
}
