"use client";

import { motion } from "framer-motion";
import { Check, CircleAlert, Lock } from "lucide-react";
import { cn } from "@/lib/cn";
import { statusOf, STATUS_STEPS } from "@/domain/workflow";
import { ROLE_LABELS } from "@/types/auth";
import type { Order } from "@/types/domain";
import type { OrderTab } from "@/domain/queue";

const isDone = (o: Order) => o.stage === "released";

/** "With Finance", "With Checker"… for the current step. */
export function ownerText(o: Order) {
  const st = statusOf(o);
  if (st.owner === "none") return "Done";
  return `With ${ROLE_LABELS[st.owner]}`;
}

/** Compact 5-segment bar for table rows. */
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

/**
 * The order page's tabs (see `ORDER_TABS`): one Autohub lifecycle for every role,
 * with the order's status under the current tab. Reached tabs open their details;
 * later tabs stay locked.
 * Each tab says what it is at a glance — Done (green tick), Now (brand, or red when
 * blocked), Locked (grey) — and the tab being viewed is the raised white one.
 */
export function OrderStepper({
  order,
  tabs,
  current,
  blocked,
  selected,
  onSelect,
  notes,
}: {
  order: Order;
  tabs: OrderTab[];
  current: number;
  blocked?: boolean;
  selected?: number;
  onSelect?: (tab: number) => void;
  /** Caption for a finished tab instead of "Done" (e.g. "Automatic", "Not needed"). */
  notes?: Partial<Record<number, string>>;
}) {
  const st = statusOf(order);
  const done = isDone(order);
  return (
    <ol role={onSelect ? "tablist" : undefined} aria-label="Order steps" className="scrollbar-none grid auto-cols-[minmax(140px,1fr)] grid-flow-col gap-1.5 overflow-x-auto rounded-2xl bg-slate-100/80 p-1.5">
      {tabs.map(({ label }, i) => {
        const complete = i < current || done;
        const now = !done && i === current;
        const open = i <= current || done;
        const isSel = selected === i;
        const Tag = onSelect ? "button" : "div";
        const owner = ownerText(order);
        const caption = complete ? (notes?.[i] ?? "Done") : now ? (blocked ? `Blocked · ${owner}` : st.label === label ? `Now · ${owner}` : `${st.label} · ${owner}`) : "Locked";
        return (
          <li key={label} className="relative min-w-0">
            {isSel && <motion.span layoutId="order-step-tab" className="absolute inset-0 rounded-xl bg-white shadow-[0_1px_3px_rgb(16_24_40/0.08),0_1px_2px_rgb(16_24_40/0.04)] ring-1 ring-slate-200" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
            <Tag
              {...(onSelect ? { type: "button" as const, role: "tab", "aria-selected": isSel, disabled: !open, onClick: () => onSelect(i) } : {})}
              title={`${label} · ${caption}`}
              className={cn(
                "relative flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors",
                onSelect && open && !isSel && "cursor-pointer hover:bg-white/60",
                onSelect && !open && "cursor-not-allowed",
              )}
            >
              <span
                className={cn(
                  "relative flex size-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold tabular-nums",
                  complete && (done ? "bg-sage-500 text-white" : "bg-sage-100 text-sage-700"),
                  now && (blocked ? "bg-red-600 text-white" : "bg-brand-600 text-white shadow-brand"),
                  !complete && !now && "bg-white text-ink-300 ring-1 ring-slate-200 ring-inset",
                )}
              >
                {now && !blocked && (
                  <motion.span className="absolute inset-0 rounded-full bg-brand-500/30" animate={{ scale: [1, 1.7], opacity: [0.5, 0] }} transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }} />
                )}
                {complete ? <Check className="size-3.5" strokeWidth={3} /> : !now ? <Lock className="size-3" /> : blocked ? <CircleAlert className="size-3.5" /> : i + 1}
              </span>
              <span className="min-w-0">
                <span className={cn("block truncate text-[13px] leading-tight", isSel ? "font-semibold text-ink-900" : open ? "font-medium text-ink-700" : "font-medium text-ink-400")}>{label}</span>
                <span className={cn("mt-0.5 block truncate text-[11.5px] leading-tight", complete ? "text-sage-700" : now ? (blocked ? "font-medium text-red-600" : "font-medium text-brand-700") : "text-ink-400")}>
                  {caption}
                </span>
              </span>
            </Tag>
          </li>
        );
      })}
    </ol>
  );
}
