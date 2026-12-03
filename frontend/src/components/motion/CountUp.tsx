"use client";

import { animate, useReducedMotion } from "framer-motion";
import { useLayoutEffect, useRef, type ReactNode } from "react";
/** Long, soft landing for dashboard figures (expo-out): quick start, slow settle. */
const COUNT_EASE = [0.16, 1, 0.3, 1] as const;
/** Small whole numbers (a handful of steps): an even ease-in-out, so each step gets its moment. */
const STEP_EASE = [0.45, 0.05, 0.3, 1] as const;
/** First reveal: counts once the figure is on screen, after its card has started fading in. */
const ENTRY = { duration: 1.6, delay: 0.32 };
/** Live changes (another user updated the data): a shorter roll from the old value. */
const CHANGE_DURATION = 0.9;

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
  /** Seconds for the first count-up. Defaults to 1.6s; later changes roll in 0.9s. */
  duration?: number;
};

/**
 * Rolling number, dashboard style: on first view it fades and lifts in, then counts up from 0 with a long
 * ease-out (started lazily, when the figure scrolls into view). Later changes roll from the previous value.
 * Writes straight to the DOM (no re-render per frame). Text without a number, or a change of unit
 * ("$950K" → "$1.2M"), is shown as-is.
 */
export function CountUp({ value, className, duration = ENTRY.duration }: CountUpProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef<Parsed | null>(null);
  /** The number currently on screen, so an interrupted roll continues from where it is. */
  const shown = useRef(0);
  /** Entry count: when it started (ms), and whether it finished. Until it finishes, a new value continues the entry. */
  const entryAt = useRef<number | null>(null);
  const entryDone = useRef(false);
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
    // Still the entry until it has finished (e.g. the live data arrived just after the cached copy):
    // it carries on from where it is, over what's left of the entry time, instead of a quick roll.
    const first = !entryDone.current;
    let controls: ReturnType<typeof animate> | undefined;
    const run = () => {
      const started = entryAt.current;
      if (first && started === null) {
        entryAt.current = performance.now();
        // The figure itself eases in (fade, lift, un-blur) while it starts counting.
        el.animate(
          [
            { opacity: 0, translate: "0 0.4em", filter: "blur(3px)" },
            { opacity: 1, translate: "0 0", filter: "blur(0)" },
          ],
          { duration: 700, delay: ENTRY.delay * 1000, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "backwards" },
        );
      }
      const left = started === null ? duration : Math.max(CHANGE_DURATION, duration + ENTRY.delay - (performance.now() - started) / 1000);
      controls = animate(from, next.num, {
        duration: first ? left : CHANGE_DURATION,
        delay: first && started === null ? ENTRY.delay : 0,
        ease: next.decimals === 0 && Math.abs(next.num - from) <= 40 ? STEP_EASE : COUNT_EASE,
        onUpdate: (v) => {
          shown.current = v;
          set(format(next, v));
        },
        onComplete: () => {
          shown.current = next.num;
          if (first) entryDone.current = true;
          set(text);
        },
      });
    };
    // First count waits until the figure is on screen (lazy); changes roll straight away.
    if (!first || entryAt.current !== null || typeof IntersectionObserver === "undefined") {
      run();
      return () => controls?.stop();
    }
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      run();
    });
    io.observe(el);
    return () => {
      io.disconnect();
      controls?.stop();
    };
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
