"use client";

import { motion } from "framer-motion";
import { chartTransition } from "@/lib/motion";

export type DonutSlice = { key: string; value: number; color: string };

type DonutProps = {
  slices: DonutSlice[];
  size?: number;
  thickness?: number;
  children?: React.ReactNode;
  ariaLabel: string;
  activeKey?: string | null;
  onHover?: (key: string | null) => void;
};

/** Ring chart with a 2px surface gap between segments and a centre label slot. */
export function Donut({ slices, size = 168, thickness = 18, children, ariaLabel, activeKey, onHover }: DonutProps) {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const total = slices.reduce((s, x) => s + x.value, 0) || 1;
  const gap = slices.filter((s) => s.value > 0).length > 1 ? 2 : 0;

  // Precompute where each segment starts along the ring.
  const starts = slices.map((_, i) => slices.slice(0, i).reduce((s, x) => s + (x.value / total) * c, 0));
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={ariaLabel}>
      <svg width={size} height={size} className="-rotate-90 overflow-visible">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-slate-100)" strokeWidth={thickness} />
        {slices.map((s, i) => {
          const len = (s.value / total) * c;
          const dash = Math.max(0, len - gap);
          const isActive = activeKey === s.key;
          const isDimmed = activeKey != null && !isActive;
          return (
            <motion.circle
              key={s.key}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={s.color}
              className={onHover ? "cursor-pointer" : undefined}
              onMouseEnter={() => onHover?.(s.key)}
              onMouseLeave={() => onHover?.(null)}
              // Length and start both animate, so segments sweep in on mount and
              // slide/resize smoothly when the underlying data changes.
              initial={{ strokeDasharray: `0 ${c}`, strokeDashoffset: -starts[i], strokeWidth: thickness, opacity: 1 }}
              animate={{
                strokeDasharray: `${dash} ${c - dash}`,
                strokeDashoffset: -starts[i],
                strokeWidth: isActive ? thickness + 3.5 : thickness,
                opacity: isDimmed ? 0.35 : 1,
              }}
              transition={chartTransition(0.05 + i * 0.08)}
            />
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}
