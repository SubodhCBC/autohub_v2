"use client";

import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { STEPS, stepIndex } from "@/domain/orders";
import type { OrderStage } from "@/types/domain";

/** Compact segmented bar for table rows. */
export function OrderProgress({ stage, blocked }: { stage: OrderStage; blocked?: boolean }) {
  const idx = stepIndex(stage);
  const done = stage === "delivered";
  return (
    <div className="flex w-28 gap-[3px]" aria-label={`Step ${Math.ceil(idx) + 1} of ${STEPS.length}`}>
      {STEPS.map((s, i) => (
        <span
          key={s.id}
          className={cn(
            "h-1.5 flex-1 rounded-full",
            i < idx || done
              ? done
                ? "bg-sage-500"
                : "bg-brand-600"
              : i === Math.ceil(idx)
                ? blocked
                  ? "bg-red-400"
                  : "bg-brand-300"
                : "bg-slate-200",
          )}
        />
      ))}
    </div>
  );
}

/** Full book-to-deliver stepper for the order detail. */
export function OrderStepper({ stage, blocked }: { stage: OrderStage; blocked?: boolean }) {
  const idx = stepIndex(stage);
  const done = stage === "delivered";
  return (
    <ol className="scrollbar-none flex items-start overflow-x-auto pb-1">
      {STEPS.map((s, i) => {
        const complete = i < idx || done;
        const current = !done && i === Math.ceil(idx);
        return (
          <li key={s.id} className="flex min-w-[92px] flex-1 flex-col items-center text-center">
            <div className="relative flex w-full items-center">
              <span className={cn("h-[2px] flex-1", i === 0 ? "bg-transparent" : i <= idx || done ? "bg-brand-600" : "bg-slate-200")} />
              <span
                className={cn(
                  "relative flex size-8 shrink-0 items-center justify-center rounded-full text-[12px] font-medium ring-4 ring-white",
                  complete && (done ? "bg-sage-500 text-white" : "bg-brand-600 text-white"),
                  current && (blocked ? "bg-red-50 text-red-600 ring-red-100/70" : "bg-white text-brand-700 shadow-[0_0_0_2px_var(--color-brand-600)]"),
                  !complete && !current && "bg-slate-100 text-slate-400",
                )}
              >
                {current && !blocked && (
                  <motion.span
                    className="absolute inset-0 rounded-full bg-brand-500/20"
                    animate={{ scale: [1, 1.6], opacity: [0.6, 0] }}
                    transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }}
                  />
                )}
                {complete ? <Check className="size-4" strokeWidth={3} /> : i + 1}
              </span>
              <span
                className={cn("h-[2px] flex-1", i === STEPS.length - 1 ? "bg-transparent" : i < idx || done ? "bg-brand-600" : "bg-slate-200")}
              />
            </div>
            <span
              className={cn(
                "mt-2 px-1 text-[12px] leading-tight",
                current ? (blocked ? "font-medium text-red-600" : "font-medium text-ink-900") : complete ? "text-ink-600" : "text-ink-400",
              )}
            >
              {s.id === "priced" && stage === "charges_review" ? "Charge review" : s.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
