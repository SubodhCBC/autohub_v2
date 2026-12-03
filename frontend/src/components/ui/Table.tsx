"use client";

import { useEffect, useRef, useState, type HTMLAttributes, type TdHTMLAttributes, type ThHTMLAttributes } from "react";
import { cn } from "@/lib/cn";

/**
 * Table conventions:
 * - Wrap in <Card flush> and put <Pagination> after <Table>.
 * - Use `align="right"` + tabular numbers for money/quantities.
 * - Make rows clickable with `interactive` and navigate via usePortalRouter().push(`/orders/${id}`).
 * - On phones (< 640px) rows become stacked cards: the first cell is the card heading and
 *   every other cell shows its column header as a label (copied from <TH> into `data-label`).
 *   Pass `stack={false}` to keep a sideways-scrolling table instead.
 */

export function Table({ className, stack = true, ...props }: HTMLAttributes<HTMLTableElement> & { stack?: boolean }) {
  const ref = useRef<HTMLTableElement>(null);

  // Copy each column's header text onto its body cells so the phone card layout can label them.
  useEffect(() => {
    const table = ref.current;
    if (!table || !stack) return;
    const label = () => {
      const heads = Array.from(table.tHead?.rows[0]?.cells ?? [], (th) => th.textContent?.trim() ?? "");
      for (const body of Array.from(table.tBodies))
        for (const row of Array.from(body.rows))
          Array.from(row.cells).forEach((td, i) => {
            const text = heads[i];
            if (text) {
              if (td.dataset.label !== text) td.dataset.label = text;
            } else if (td.dataset.label !== undefined) delete td.dataset.label;
            // Nothing to show (no text, no control or image) → the card skips the line.
            const empty = !td.textContent?.trim() && !td.querySelector("img, svg, button, input, select, a, [role='img']");
            if (empty !== td.hasAttribute("data-empty")) td.toggleAttribute("data-empty", empty);
            // Long prose (descriptions, notes) reads better under its label than squeezed to the right.
            const wide = (td.textContent?.trim().length ?? 0) > 56;
            if (wide !== td.hasAttribute("data-wide")) td.toggleAttribute("data-wide", wide);
          });
    };
    label();
    const observer = new MutationObserver(label);
    observer.observe(table, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, [stack]);

  // Soft fades on the left / right edges while the table can scroll further that way (tablets).
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => {
      const start = el.scrollLeft > 2;
      const end = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setEdges((e) => (e.start === start && e.end === end ? e : { start, end }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (ref.current) ro.observe(ref.current);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, []);

  const fade = "pointer-events-none absolute inset-y-0 z-[1] w-10 from-white to-transparent transition-opacity duration-300";
  return (
    <div className="relative">
      <div ref={scroller} className="scrollbar-thin w-full overflow-x-auto overscroll-x-contain">
        {/* data-table: the shared table type scale in globals.css (12px text, 10px sub text & badges). */}
        <table ref={ref} className={cn("data-table w-full border-collapse text-[12px] leading-5", stack && "data-table--stack", className)} {...props} />
      </div>
      <span aria-hidden className={cn(fade, "left-0 bg-gradient-to-r", edges.start ? "opacity-100" : "opacity-0")} />
      <span aria-hidden className={cn(fade, "right-0 bg-gradient-to-l", edges.end ? "opacity-100" : "opacity-0")} />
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
