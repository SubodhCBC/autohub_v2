"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { EASE } from "@/lib/motion";

/**
 * "How this works" — the journey as a flowing progress wave with a node per stage, and a strip
 * underneath explaining whichever stage you click.
 *
 * Shared, because both welcome screens tell the same story from different ends: Autohub's staff
 * see the order lifecycle they run, a buyer sees what happens to their vehicle. One component so
 * the two can't drift apart visually — only the stages differ.
 */

export type LifecycleStage = {
  key: string;
  /** Small caps label above the stage name, e.g. "ORDER". */
  eyebrow: string;
  title: string;
  /** One quiet line under the title on the node. */
  short: string;
  /** The longer explanation in the detail strip. */
  body: string;
  icon: ReactNode;
  /** Chip classes for the icon: text / ring / bg. */
  tone: string;
  /** Background for the little numbered badge. */
  dot: string;
  /** Colour this stage contributes to the wave gradient (a CSS colour or var). */
  stroke: string;
  /** Pills under the node — who's involved, or what it means for the reader. */
  tags?: { key: string; label: string; mine?: boolean }[];
  /** Right-hand side of the detail strip, e.g. "Handled by · Employee". */
  aside?: { label: string; value: string };
  /** The reader's own stage: ringed on the node, flagged in the strip. */
  mine?: boolean;
};

/**
 * The wave through the stage nodes. Nodes sit at the centre of equal columns — (i + 0.5)/n of a
 * 1000-wide box — and the curve dips between each pair, passing through their centres (y 40 =
 * 24px down, the middle of a 48px node). Control offsets are a fraction of the gap, so the shape
 * holds whether there are four stages or five.
 */
function wavePath(n: number): string {
  const x = (i: number) => ((i + 0.5) / n) * 1000;
  const gap = 1000 / n;
  let d = `M${x(0)} 40`;
  for (let i = 0; i < n - 1; i++) {
    const a = x(i);
    const b = x(i + 1);
    d += ` C${a + gap * 0.24} 40 ${a + gap * 0.3} 84 ${(a + b) / 2} 84 S${b - gap * 0.24} 40 ${b} 40`;
  }
  return d;
}

function Wave({ stages, id }: { stages: LifecycleStage[]; id: string }) {
  const reduce = useReducedMotion();
  const d = wavePath(stages.length);
  const first = ((0 + 0.5) / stages.length) * 1000;
  const last = ((stages.length - 0.5) / stages.length) * 1000;
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-x-0 -top-4 h-[120px] w-full overflow-visible" viewBox="0 0 1000 120" preserveAspectRatio="none">
      <defs>
        <linearGradient id={`${id}-grad`} x1={first} y1="0" x2={last} y2="0" gradientUnits="userSpaceOnUse">
          {stages.map((s, i) => (
            <stop key={s.key} offset={stages.length === 1 ? 0 : i / (stages.length - 1)} stopColor={s.stroke} />
          ))}
        </linearGradient>
      </defs>
      <path id={`${id}-path`} d={d} fill="none" stroke="var(--color-slate-200)" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      <motion.path
        d={d}
        fill="none"
        stroke={`url(#${id}-grad)`}
        strokeWidth="4"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        initial={{ pathLength: reduce ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.6, ease: [0.22, 1, 0.36, 1], delay: 0.25 }}
      />
      {/* A glowing dot travelling along the wave, like an order moving through */}
      {!reduce && (
        <g>
          <circle r="7" fill="var(--color-brand-500)" opacity="0.18">
            <animateMotion dur="6s" begin="1.9s" repeatCount="indefinite" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines="0.45 0 0.55 1">
              <mpath href={`#${id}-path`} />
            </animateMotion>
          </circle>
          <circle r="3.5" fill="white" stroke="var(--color-brand-500)" strokeWidth="2">
            <animateMotion dur="6s" begin="1.9s" repeatCount="indefinite" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines="0.45 0 0.55 1">
              <mpath href={`#${id}-path`} />
            </animateMotion>
          </circle>
        </g>
      )}
    </svg>
  );
}

function StageNode({ step: s, index: i, selected, onSelect, vertical }: { step: LifecycleStage; index: number; selected: boolean; onSelect: () => void; vertical?: boolean }) {
  return (
    <li className={cn("relative", vertical ? "flex items-start gap-4" : "flex flex-col items-center text-center")}>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={cn("group flex cursor-pointer focus-visible:outline-none", vertical ? "w-full items-start gap-4 text-left" : "flex-col items-center text-center")}
      >
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: selected ? 1.08 : 1, opacity: 1 }}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.96 }}
          transition={{ type: "spring", stiffness: 360, damping: 22, delay: 0.08 + i * 0.12 }}
          className={cn(
            "relative z-10 flex size-12 shrink-0 items-center justify-center rounded-full bg-white ring-4 transition-shadow duration-200",
            selected ? "shadow-[0_10px_24px_-8px_rgb(229_39_26/0.35)] ring-brand-200" : s.mine ? "shadow-[0_4px_14px_-6px_rgb(16_24_40/0.25)] ring-brand-100" : "shadow-[0_4px_14px_-6px_rgb(16_24_40/0.25)] ring-white",
          )}
        >
          <span className={cn("flex size-9 items-center justify-center rounded-full ring-1 ring-inset [&_svg]:size-[17px]", s.tone)}>{s.icon}</span>
          <span className={cn("absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full text-[10px] font-bold text-white ring-2 ring-white tabular-nums", s.dot)}>{i + 1}</span>
        </motion.span>

        <div className={cn("min-w-0", vertical ? "pt-1" : "mt-4")}>
          <p className="text-[10.5px] font-semibold tracking-[0.12em] text-ink-400 uppercase">{s.eyebrow}</p>
          <p className={cn("mt-0.5 text-[14px] font-semibold tracking-[-0.01em] transition-colors", selected ? "text-brand-700" : "text-ink-900 group-hover:text-brand-600")}>{s.title}</p>
          <p className="mt-0.5 text-[12px] text-ink-400">{s.short}</p>
          {!!s.tags?.length && (
            <p className={cn("mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1", !vertical && "justify-center")}>
              {s.tags.map((t) =>
                t.mine ? (
                  <span key={t.key} className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset">
                    {t.label}
                  </span>
                ) : (
                  <span key={t.key} className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-ink-500">
                    <span className="size-1.5 rounded-full bg-slate-300" />
                    {t.label}
                  </span>
                ),
              )}
            </p>
          )}
        </div>
      </button>
    </li>
  );
}

/**
 * The Autohub "A" monogram as a large, tilted, barely-there watermark (decorative). The parent must be
 * `relative overflow-hidden`; content after it should be `relative` to sit on top.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static brand PNG
    <img src="/brand/autohub-mark.png" alt="" aria-hidden draggable={false} className={cn("pointer-events-none absolute -rotate-12 opacity-[0.045] select-none", className)} />
  );
}

/**
 * Brand texture for a section background: fine diagonal "speed lines" in Autohub red, echoing the
 * slanted AUTOHUB wordmark and fading in from the right, plus the "A" watermark in the corner.
 */
export function BrandTexture() {
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_left,black,transparent_70%)]"
        style={{ backgroundImage: "repeating-linear-gradient(118deg, rgb(229 39 26 / 0.05) 0 1.5px, transparent 1.5px 18px)" }}
      />
      <BrandMark className="-top-10 -right-8 w-64" />
    </>
  );
}

export function LifecycleSection({ id, eyebrow, title, hint, note, stages }: { id: string; eyebrow: string; title: string; hint: ReactNode; note?: ReactNode; stages: LifecycleStage[] }) {
  const reduce = useReducedMotion();
  const [selected, setSelected] = useState(() => Math.max(0, stages.findIndex((s) => s.mine)));
  const active = stages[selected] ?? stages[0];
  const cols = { 4: "grid-cols-4", 5: "grid-cols-5" }[stages.length] ?? "grid-cols-4";

  return (
    <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
      <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 px-6 py-5 sm:px-9">
        <div>
          <p className="text-[10.5px] font-semibold tracking-[0.14em] text-ink-400 uppercase">{eyebrow}</p>
          <h3 className="mt-1 text-[17px] font-semibold tracking-[-0.015em] text-ink-900">{title}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-[11.5px] text-ink-400 sm:text-[12px]">{hint}</span>
          {note}
        </div>
      </header>

      <div className="relative overflow-hidden px-6 pt-10 pb-8 sm:px-9">
        <BrandTexture />
        {/* Soft layered waves along the bottom of the section */}
        <svg aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full" viewBox="0 0 1200 120" preserveAspectRatio="none">
          <path d="M0 70 C 200 30, 400 110, 600 70 S 1000 30, 1200 70 L1200 120 L0 120 Z" className="fill-brand-50/60" />
          <path d="M0 92 C 250 60, 450 120, 700 92 S 1050 62, 1200 90 L1200 120 L0 120 Z" className="fill-slate-100/80" />
        </svg>

        {/* Wide screens: the stages on a flowing progress wave */}
        <div className="relative hidden lg:block">
          <Wave stages={stages} id={id} />
          <ol className={cn("relative grid", cols)}>
            {stages.map((s, i) => (
              <StageNode key={s.key} step={s} index={i} selected={selected === i} onSelect={() => setSelected(i)} />
            ))}
          </ol>
        </div>

        {/* Narrow screens: the same stages down a rail */}
        <ol className="relative space-y-6 before:absolute before:top-6 before:bottom-6 before:left-6 before:w-1 before:rounded-full before:bg-slate-200 lg:hidden">
          {stages.map((s, i) => (
            <StageNode key={s.key} step={s} index={i} selected={selected === i} onSelect={() => setSelected(i)} vertical />
          ))}
        </ol>

        {/* Interactive stage detail strip */}
        <div className="relative mt-8">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={active.key}
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: EASE }}
              className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-white/90 px-4 py-3.5 shadow-[0_4px_16px_-10px_rgb(16_24_40/0.12)] backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5"
            >
              <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center sm:gap-3.5">
                <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset [&_svg]:size-4", active.tone)}>{active.icon}</span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] font-semibold text-ink-900">
                    <span>
                      Stage {selected + 1}: {active.title}
                    </span>
                    {active.mine && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset">
                        <Sparkles className="size-3" /> Your part
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-[12.5px] leading-snug text-ink-500">{active.body}</p>
                </div>
              </div>
              {active.aside && (
                <div className="flex shrink-0 items-center gap-2 pl-12 text-[12px] font-medium text-ink-500 sm:pl-0">
                  <span>{active.aside.label}</span>
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-ink-700">{active.aside.value}</span>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
