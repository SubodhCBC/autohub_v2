"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";

type FirstRunStateProps = {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  /** Small checklist under the copy, e.g. what will appear here. */
  points?: ReactNode[];
  /** Ghost rows drawn behind the message (hint of the table to come). */
  rows?: number;
  /** "table" = wide rows with columns; "list" = compact avatar rows for cards. */
  variant?: "table" | "list";
  className?: string;
};

/**
 * Day-one empty state: shown when a screen has never had data (not when a
 * filter hides it — that's `EmptyState`). Faded ghost rows hint at what will
 * land here; a medallion, short copy and the first action sit on top.
 */
export function FirstRunState({ icon, title, description, actions, points, rows = 5, variant = "table", className }: FirstRunStateProps) {
  return (
    <div className={cn("relative isolate overflow-hidden", variant === "table" ? "min-h-[400px]" : "min-h-[300px]", className)}>
      {/* Ghost rows, fading out towards the bottom */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 [mask-image:linear-gradient(to_bottom,black_0%,rgb(0_0_0/0.55)_45%,transparent_92%)]">
        {Array.from({ length: rows }, (_, i) => (variant === "table" ? <GhostTableRow key={i} i={i} /> : <GhostListRow key={i} i={i} />))}
      </div>
      {/* Soft wash so the copy reads over the rows */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_60%_70%_at_50%_45%,white_35%,rgb(255_255_255/0.75)_60%,transparent_100%)]" />

      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
        className={cn("flex flex-col items-center px-6 text-center", variant === "table" ? "py-16" : "py-12")}
      >
        <Medallion>{icon}</Medallion>
        <h3 className="mt-6 text-[17px] font-semibold tracking-[-0.015em] text-ink-900">{title}</h3>
        {description && <p className="mt-2 max-w-md text-[13.5px] leading-relaxed text-ink-500">{description}</p>}
        {points && points.length > 0 && (
          <ul className="mt-4 flex flex-wrap justify-center gap-2">
            {points.map((p, i) => (
              <li
                key={i}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[12px] font-medium text-ink-600 shadow-[0_1px_2px_rgb(16_24_40/0.04)] ring-1 ring-slate-200 ring-inset"
              >
                <span className="size-1.5 rounded-full bg-brand-500" />
                {p}
              </li>
            ))}
          </ul>
        )}
        {actions && <div className="mt-6 flex flex-wrap items-center justify-center gap-2">{actions}</div>}
      </motion.div>
    </div>
  );
}

/** Icon tile inside soft concentric rings, with a slow red glow. */
export function Medallion({ children, size = "lg" }: { children: ReactNode; size?: "md" | "lg" }) {
  const lg = size === "lg";
  return (
    <span className={cn("relative flex items-center justify-center", lg ? "size-24" : "size-16")}>
      <span aria-hidden className="absolute inset-0 rounded-full border border-dashed border-slate-200" />
      <span aria-hidden className={cn("absolute rounded-full border border-slate-200/80 bg-white/70", lg ? "inset-3" : "inset-2")} />
      <motion.span
        aria-hidden
        className="absolute inset-5 rounded-full bg-brand-400/30 blur-xl"
        animate={{ opacity: [0.45, 0.9, 0.45], scale: [0.9, 1.05, 0.9] }}
        transition={{ duration: 4, repeat: Infinity, ease: "easeInOut" }}
      />
      <span
        className={cn(
          "relative flex items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-[0_10px_24px_-8px_rgb(229_39_26/0.65),inset_0_1px_0_rgb(255_255_255/0.25)]",
          lg ? "size-12 [&_svg]:size-[22px]" : "size-10 [&_svg]:size-[18px]",
        )}
      >
        {children}
      </span>
    </span>
  );
}

const bar = "rounded-full bg-slate-100";

function GhostTableRow({ i }: { i: number }) {
  // Vary widths a little so the rows don't look stamped.
  const w = [[72, 130, 96], [64, 110, 120], [80, 140, 88], [68, 120, 104], [76, 100, 116], [70, 126, 92]][i % 6];
  return (
    <div className="flex items-center gap-6 border-b border-slate-100 px-6 py-4">
      <div className="w-24 shrink-0 space-y-1.5">
        <div className={cn(bar, "h-2.5")} style={{ width: w[0] }} />
        <div className={cn(bar, "h-2 w-12 bg-slate-100/70")} />
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <div className="size-9 shrink-0 rounded-xl bg-slate-100/80" />
        <div className="space-y-1.5">
          <div className={cn(bar, "h-2.5")} style={{ width: w[1] }} />
          <div className={cn(bar, "h-2 w-20 bg-slate-100/70")} />
        </div>
      </div>
      <div className="hidden flex-1 space-y-1.5 md:block">
        <div className={cn(bar, "h-2.5")} style={{ width: w[2] }} />
        <div className={cn(bar, "h-2 w-14 bg-slate-100/70")} />
      </div>
      <div className="hidden h-5 w-20 rounded-full bg-slate-100 lg:block" />
      <div className={cn(bar, "hidden h-2.5 w-14 sm:block")} />
    </div>
  );
}

function GhostListRow({ i }: { i: number }) {
  const w = [150, 190, 130, 170, 140][i % 5];
  return (
    <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-3">
      <div className="size-7 shrink-0 rounded-full bg-slate-100" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className={cn(bar, "h-2.5")} style={{ width: w }} />
        <div className={cn(bar, "h-2 w-16 bg-slate-100/70")} />
      </div>
      <div className={cn(bar, "h-2.5 w-8")} />
    </div>
  );
}
