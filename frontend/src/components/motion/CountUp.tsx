"use client";

import { animate, useReducedMotion } from "framer-motion";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { DURATION, EASE } from "@/lib/motion";

type Parsed = { prefix: string; num: number; suffix: string; decimals: number; grouped: boolean };

/** Split "$1,234.5K" into prefix "$", number 1234.5, suffix "K" (keeping its format). */
function parse(text: string): Parsed | null {
  const m = /^(\D*?)(-?\d[\d,]*(?:\.\d+)?)([^]*)$/.exec(text);
  if (!m) return null;
  const raw = m[2];
  const num = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(num)) return null;
  return { prefix: m[1], num, suffix: m[3], decimals: raw.split(".")[1]?.length ?? 0, grouped: raw.includes(",") };
}

function format(p: Parsed, n: number) {
  const body = n.toLocaleString("en-NZ", {
    minimumFractionDigits: p.decimals,
    maximumFractionDigits: p.decimals,
    useGrouping: p.grouped || Math.abs(p.num) >= 10_000,
  });
  return `${p.prefix}${body}${p.suffix}`;
}

type CountUpProps = {
  /** A number, or a formatted string with one number in it ("$1.2M", "14h", "3 of 5"). */
  value: number | string;
  className?: string;
  /** Seconds. Defaults to the chart duration (0.6s). */
  duration?: number;
};

/**
 * Rolling number: counts up from 0 on mount and from the previous value on change.
 * Writes straight to the DOM (no re-render per frame). Text without a number, or a
 * change of unit ("$950K" → "$1.2M"), is shown as-is.
 */
export function CountUp({ value, className, duration = DURATION.chart }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef<Parsed | null>(null);
  /** The number currently on screen, so an interrupted roll continues from where it is. */
  const shown = useRef(0);
  const reduce = useReducedMotion();
  const text = String(value);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Write into React's own text node so reconciliation keeps working.
    const set = (s: string) => {
      if (el.firstChild) el.firstChild.nodeValue = s;
      else el.textContent = s;
    };
    const next = parse(text);
    const last = prev.current;
    prev.current = next;
    if (!next || reduce) {
      if (next) shown.current = next.num;
      set(text);
      return;
    }
    const sameUnit = !last || (last.prefix === next.prefix && last.suffix === next.suffix);
    const from = last && sameUnit ? shown.current : 0;
    if (!sameUnit || from === next.num) {
      shown.current = next.num;
      set(text);
      return;
    }
    set(format(next, from));
    const controls = animate(from, next.num, {
      duration,
      ease: EASE,
      onUpdate: (v) => {
        shown.current = v;
        set(format(next, v));
      },
      onComplete: () => {
        shown.current = next.num;
        set(text);
      },
    });
    return () => controls.stop();
  }, [text, reduce, duration]);

  // Server / first paint render the final text; the layout effect swaps in the start value before paint.
  return (
    <span ref={ref} className={className}>
      {text}
    </span>
  );
}

/** Wrap a ReactNode value in <CountUp> when it is plain text or a number. */
export function maybeCountUp(value: ReactNode, className?: string): ReactNode {
  return typeof value === "number" || typeof value === "string" ? <CountUp value={value} className={className} /> : value;
}
