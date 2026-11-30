"use client";

import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { statusOf, STATUS_STEPS } from "@/domain/workflow";
import { ROLE_LABELS } from "@/types/auth";
import type { Order } from "@/types/domain";

const isDone = (o: Order) => o.stage === "delivered";

/** "With Finance", "With the customer"… for the current step. */
export function ownerText(o: Order) {
  const st = statusOf(o);
  if (st.owner === "none") return "Done";
  if (st.owner === "customer") return "With the customer";
  return `With ${ROLE_LABELS[st.owner]}`;
}

/** Compact 6-segment bar for table rows. */
export function OrderProgress({ order, blocked }: { order: Order; blocked?: boolean }) {
  const st = statusOf(order);
  const done = isDone(order);
  return (
    <div className="flex w-28 gap-[3px]" aria-label={`Step ${st.step + 1} of ${STATUS_STEPS.length} · ${st.label}`} title={`${STATUS_STEPS[st.step]} · ${st.label}`}>
      {STATUS_STEPS.map((s, i) => (
        <span
          key={s}
          className={cn(
            "h-1.5 flex-1 rounded-full",
            i < st.step || done ? (done ? "bg-sage-500" : "bg-brand-600") : i === st.step ? (blocked ? "bg-red-400" : "bg-brand-300") : "bg-slate-200",
          )}
        />
      ))}
    </div>
  );
}

/** The 6-step progress for the order detail: Order · Price · Quote · Payment · Release · Delivery. */
export function OrderStepper({ order, blocked }: { order: Order; blocked?: boolean }) {
  const st = statusOf(order);
  const done = isDone(order);
  const idx = st.step;
  return (
    <ol className="scrollbar-none flex items-start overflow-x-auto pb-1">
      {STATUS_STEPS.map((label, i) => {
        const complete = i < idx || done;
        const current = !done && i === idx;
        return (
          <li key={label} className="flex min-w-[104px] flex-1 flex-col items-center text-center">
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
              <span className={cn("h-[2px] flex-1", i === STATUS_STEPS.length - 1 ? "bg-transparent" : i < idx || done ? "bg-brand-600" : "bg-slate-200")} />
            </div>
            <span
              className={cn(
                "mt-2 px-1 text-[12.5px] leading-tight",
                current ? (blocked ? "font-medium text-red-600" : "font-medium text-ink-900") : complete ? "text-ink-600" : "text-ink-400",
              )}
            >
              {label}
            </span>
            {current && (
              <span className="mt-0.5 px-1 text-[11.5px] leading-tight text-ink-500">
                {st.label} · {ownerText(order)}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
