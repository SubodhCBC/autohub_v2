"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, ChevronDown, ListFilter } from "lucide-react";
import { cn } from "@/lib/cn";
import type { TabItem } from "./Tabs";

type StatusTabsProps<T extends string> = {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
};

const countPill = "min-w-5 rounded-md px-1.5 text-center text-[11px] leading-[18px] font-semibold tabular-nums";

/**
 * Status filter for tables: a pill-shaped dropdown showing the selected status
 * and its live count; the menu lists every status with its count. Same props
 * as Tabs, so any tab row can switch to it. The menu is portalled so card
 * `overflow-hidden` never clips it.
 */
export function StatusTabs<T extends string>({ items, value, onChange, className }: StatusTabsProps<T>) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const reduceMotion = useReducedMotion();

  const selectedIndex = Math.max(0, items.findIndex((t) => t.value === value));
  const selected = items[selectedIndex];

  // Place the menu under the trigger; follow it while the page scrolls or resizes.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.max(r.width, 240);
      const left = Math.min(r.left, window.innerWidth - width - 12);
      setPos({ top: r.bottom + 8, left: Math.max(12, left), minWidth: width });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  // Close on outside press; focus the list when it opens.
  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!triggerRef.current?.contains(t) && !listRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  function openMenu() {
    setActive(selectedIndex);
    setOpen(true);
  }

  function choose(i: number) {
    const item = items[i];
    if (item) onChange(item.value);
    setOpen(false);
    triggerRef.current?.focus();
  }

  function onTriggerKey(e: KeyboardEvent<HTMLButtonElement>) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      openMenu();
    }
  }

  function onListKey(e: KeyboardEvent<HTMLUListElement>) {
    const last = items.length - 1;
    const moves: Record<string, () => number> = {
      ArrowDown: () => (active >= last ? 0 : active + 1),
      ArrowUp: () => (active <= 0 ? last : active - 1),
      Home: () => 0,
      End: () => last,
    };
    if (moves[e.key]) {
      e.preventDefault();
      setActive(moves[e.key]());
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape" || e.key === "Tab") {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onTriggerKey}
        className={cn(
          "group inline-flex h-9 max-w-full items-center gap-2 rounded-lg border bg-white pr-2.5 pl-3 text-[13px] text-ink-900 transition-[border-color,box-shadow]",
          "shadow-[0_1px_2px_rgb(16_24_40/0.05)] hover:border-slate-300 focus-visible:border-brand-500 focus-visible:shadow-focus",
          open ? "border-brand-500 shadow-focus" : "border-slate-200",
          className,
        )}
      >
        <ListFilter className="size-4 shrink-0 text-ink-400" aria-hidden />
        <span className="truncate font-semibold">{selected?.label}</span>
        {selected?.count !== undefined && (
          <span className={cn(countPill, "bg-slate-100 text-ink-700")}>{selected.count}</span>
        )}
        <ChevronDown className={cn("size-4 shrink-0 text-ink-400 transition-transform duration-200", open && "rotate-180")} aria-hidden />
      </button>

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.ul
                ref={listRef}
                id={listId}
                role="listbox"
                tabIndex={-1}
                aria-activedescendant={`${listId}-${active}`}
                onKeyDown={onListKey}
                style={{ top: pos.top, left: pos.left, minWidth: pos.minWidth }}
                className="scrollbar-thin fixed z-[60] max-h-80 overflow-y-auto rounded-xl border border-slate-200/80 bg-white p-1.5 shadow-[0_2px_4px_rgb(16_24_40/0.04),0_16px_40px_-12px_rgb(16_24_40/0.22)] outline-none"
                initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
                animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                {items.map((t, i) => {
                  const isSelected = t.value === value;
                  const empty = t.count === 0 && !isSelected;
                  return (
                    <li
                      key={t.value}
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => choose(i)}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-[13px] transition-colors",
                        i === active && "bg-slate-50",
                        isSelected ? "font-semibold text-ink-900" : "font-medium text-ink-700",
                        empty && "text-ink-400",
                      )}
                    >
                      <span className="flex size-4 shrink-0 items-center justify-center">
                        {isSelected && <Check className="size-4 text-brand-600" strokeWidth={2.5} aria-hidden />}
                      </span>
                      <span className="flex-1 truncate">{t.label}</span>
                      {t.count !== undefined && (
                        <span
                          className={cn(
                            countPill,
                            isSelected ? "bg-brand-50 text-brand-700 ring-1 ring-brand-100 ring-inset" : "bg-slate-100 text-ink-500",
                          )}
                        >
                          {t.count}
                        </span>
                      )}
                    </li>
                  );
                })}
              </motion.ul>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
