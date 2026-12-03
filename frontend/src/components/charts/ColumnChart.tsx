"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { DURATION, EASE, chartTransition } from "@/lib/motion";
import { cn } from "@/lib/cn";

export type ColumnSeries<K extends string> = { key: K; label: string; color: string };

type ColumnChartProps<K extends string> = {
  data: ({ label: string } & Record<K, number>)[];
  series: ColumnSeries<K>[];
  height?: number;
  /** Accessible summary of what the chart shows. */
  ariaLabel: string;
};

function niceMax(v: number) {
  if (v <= 5) return 5;
  const step = v <= 20 ? 5 : v <= 50 ? 10 : v <= 200 ? 25 : 50;
  return Math.ceil(v / step) * step;
}

/**
 * Grouped column chart — thin columns (≤24px) with 4px rounded tops, a 2px gap
 * between neighbours, hairline grid, legend above, and a per-group hover tooltip.
 */
export function ColumnChart<K extends string>({ data, series, height = 300, ariaLabel }: ColumnChartProps<K>) {
  const [hover, setHover] = useState<number | null>(null);
  const max = niceMax(Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key]))));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));

  return (
    <div>
      {/* Legend */}
      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 sm:mb-6">
        {series.map((s) => (
          <span key={s.key} className="flex items-center gap-2 text-[13px] text-ink-700">
            <span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>

      <div className="flex gap-3" role="img" aria-label={ariaLabel}>
        {/* Y axis */}
        <div className="relative w-7 shrink-0" style={{ height }}>
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute right-0 -translate-y-1/2 text-[11px] text-ink-500 tabular-nums"
              style={{ bottom: `${(t / max) * 100}%` }}
            >
              {t}
            </span>
          ))}
        </div>

        <div className="min-w-0 flex-1">
          <div className="relative" style={{ height }}>
            {/* Grid */}
            {ticks.map((t) => (
              <div
                key={t}
                className={cn("absolute inset-x-0 h-px", t === 0 ? "bg-line-strong" : "bg-line/70")}
                style={{ bottom: `${(t / max) * 100}%` }}
              />
            ))}

            {/* Columns */}
            <div className="absolute inset-0 flex">
              {data.map((d, i) => (
                <div
                  key={d.label}
                  className="relative flex flex-1 items-end justify-center gap-1"
                  onMouseEnter={() => setHover(i)}
                  onMouseLeave={() => setHover(null)}
                >
                  <div className={cn("absolute inset-x-1 inset-y-0 rounded-lg bg-slate-100/70 transition-opacity duration-200", hover === i ? "opacity-100" : "opacity-0")} />
                  {series.map((s, si) => (
                    <motion.div
                      key={s.key}
                      className="relative w-full max-w-5 rounded-t-md transition-opacity duration-200"
                      style={{ background: s.color, opacity: hover === null || hover === i ? 1 : 0.45 }}
                      initial={{ height: 0 }}
                      animate={{ height: `${(d[s.key] / max) * 100}%` }}
                      transition={chartTransition(i * 0.03 + si * 0.02)}
                    />
                  ))}

                  <AnimatePresence>
                  {hover === i && (() => {
                    // First / last columns: pin the tooltip to that side so it stays on screen.
                    const edge = i < 2 ? "start" : i >= data.length - 2 ? "end" : "mid";
                    const shift = edge === "mid" ? "-50%" : "0%";
                    return (
                    <motion.div
                      className={cn(
                        "pointer-events-none absolute bottom-full z-10 mb-2 w-max rounded-xl border border-line bg-white px-3 py-2.5 shadow-modal",
                        edge === "start" ? "left-0" : edge === "end" ? "right-0" : "left-1/2",
                      )}
                      initial={{ opacity: 0, x: shift, y: 4, scale: 0.97 }}
                      animate={{ opacity: 1, x: shift, y: 0, scale: 1 }}
                      exit={{ opacity: 0, x: shift, y: 2, transition: { duration: DURATION.fast } }}
                      transition={{ duration: DURATION.fast, ease: EASE }}
                    >
                      <p className="text-[12px] font-semibold text-ink-900">Week of {d.label}</p>
                      {series.map((s) => (
                        <p key={s.key} className="mt-1 flex items-center gap-2 text-[12px] text-ink-700">
                          <span className="size-2 rounded-[2px]" style={{ background: s.color }} />
                          {s.label}
                          <span className="ml-auto pl-4 font-semibold text-ink-900 tabular-nums">{d[s.key]}</span>
                        </p>
                      ))}
                    </motion.div>
                    );
                  })()}
                  </AnimatePresence>
                </div>
              ))}
            </div>
          </div>

          {/* X axis */}
          <div className="mt-2.5 flex">
            {/* Phones: every other week, so the dates never wrap. */}
            {data.map((d, i) => (
              <span key={d.label} className={cn("min-w-0 flex-1 text-center text-[11px] whitespace-nowrap text-ink-500", data.length > 6 && i % 2 === 1 && "max-sm:invisible")}>
                {d.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
