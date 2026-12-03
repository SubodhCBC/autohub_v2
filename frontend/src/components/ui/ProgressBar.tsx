"use client";

import { motion, useReducedMotion } from "framer-motion";
import { CountUp } from "@/components/motion/CountUp";
import { cn } from "@/lib/cn";
import { chartTransition } from "@/lib/motion";

const tones = {
  brand: "bg-brand-600",
  success: "bg-sage-500",
  warning: "bg-amber-500",
  danger: "bg-red-500",
  info: "bg-sky-500",
  neutral: "bg-slate-400",
} as const;

type ProgressBarProps = {
  value: number;
  max?: number;
  tone?: keyof typeof tones;
  size?: "xs" | "sm" | "md";
  label?: string;
  /** Show the percentage to the right of the label. */
  showValue?: boolean;
  className?: string;
};

export function ProgressBar({
  value,
  max = 100,
  tone = "brand",
  size = "sm",
  label,
  showValue,
  className,
}: ProgressBarProps) {
  const reduceMotion = useReducedMotion();
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  const height = { xs: "h-1", sm: "h-1.5", md: "h-2.5" }[size];

  return (
    <div className={cn("w-full", className)}>
      {(label || showValue) && (
        <div className="mb-1.5 flex items-center justify-between gap-2">
          {label && <span className="text-label">{label}</span>}
          {showValue && <span className="text-xs font-semibold text-ink-900 tabular-nums"><CountUp value={`${Math.round(pct)}%`} duration={0.45} /></span>}
        </div>
      )}
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-label={label}
        className={cn("w-full overflow-hidden rounded-full bg-slate-100", height)}
      >
        <motion.div
          className={cn("h-full rounded-full", tones[tone])}
          initial={{ width: reduceMotion ? `${pct}%` : 0 }}
          animate={{ width: `${pct}%` }}
          transition={chartTransition()}
        />
      </div>
    </div>
  );
}
