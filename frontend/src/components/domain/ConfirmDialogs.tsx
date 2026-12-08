"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion, useReducedMotion, type Variants } from "framer-motion";
import { ArrowLeft, Check, Send } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { EASE } from "@/lib/motion";

/**
 * The two popups every workflow step ends with, for every role:
 *   1. ConfirmDialog — "Please confirm": what happens and who it goes to; Cancel goes back, the action button does it.
 *   2. SuccessDialog — the animated check that says it happened and what's next.
 * Autohub styling: a plain off-white hero (the app's own canvas colour) with the icon in layered
 * rings, crisp fact rows and a short staggered entrance. The colour of the step comes from the icon
 * tile and its halo, not from a wash behind them — the background stays quiet so the words lead.
 * All motion drops out under prefers-reduced-motion (MotionProvider).
 */

export type DialogFact = { label: string; value: ReactNode; mono?: boolean };
type Tone = "brand" | "danger" | "success";

const TONE: Record<Tone, { tile: string; halo: string; dot: string; button: "primary" | "danger" | "success" }> = {
  brand: {
    tile: "bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-[0_14px_30px_-10px_rgb(229_39_26/0.6)]",
    halo: "bg-brand-500/25",
    dot: "bg-brand-500",
    button: "primary",
  },
  danger: {
    tile: "bg-gradient-to-br from-red-500 to-red-700 text-white shadow-[0_14px_30px_-10px_rgb(220_38_38/0.6)]",
    halo: "bg-red-500/25",
    dot: "bg-red-500",
    button: "danger",
  },
  success: {
    tile: "bg-gradient-to-br from-sage-500 to-sage-700 text-white shadow-[0_14px_30px_-10px_rgb(3_152_85/0.6)]",
    halo: "bg-sage-500/25",
    dot: "bg-sage-500",
    button: "success",
  },
};

/** Content cascades in: each direct child rises and fades in turn. */
const stack: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.06, delayChildren: 0.12 } } };
const item: Variants = { hidden: { opacity: 0, y: 8 }, show: { opacity: 1, y: 0, transition: { duration: 0.32, ease: EASE } } };

function Facts({ facts }: { facts?: DialogFact[] }) {
  if (!facts?.length) return null;
  return (
    <motion.dl variants={item} className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-[13px] shadow-[0_1px_2px_rgb(16_24_40/0.04)]">
      {facts.map((f, i) => (
        <div key={f.label} className={cn("flex flex-col gap-0.5 px-3.5 py-2.5 transition-colors duration-200 hover:bg-slate-50/80 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4 sm:px-4 sm:py-3", i > 0 && "border-t border-slate-100")}>
          <dt className="flex shrink-0 items-center gap-2 text-[12px] text-ink-500 sm:text-[13px]">
            <span aria-hidden className="size-1 rounded-full bg-slate-300" />
            {f.label}
          </dt>
          <dd className={cn("min-w-0 font-semibold break-words text-ink-900 tabular-nums sm:text-right", f.mono && "font-mono text-[12.5px] tracking-tight")}>{f.value}</dd>
        </div>
      ))}
    </motion.dl>
  );
}

/** Sparks bursting out from the success check. */
function Burst() {
  const reduce = useReducedMotion();
  if (reduce) return null;
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0">
      {Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2;
        const color = i % 3 === 0 ? "bg-brand-500" : i % 3 === 1 ? "bg-sage-500" : "bg-amber-400";
        return (
          <motion.span
            key={i}
            className={cn("absolute top-1/2 left-1/2 size-1.5 rounded-full", color)}
            initial={{ x: 0, y: 0, opacity: 0, scale: 0.6 }}
            animate={{ x: Math.cos(a) * 58, y: Math.sin(a) * 58, opacity: [0, 1, 0], scale: [0.6, 1, 0.4] }}
            transition={{ duration: 0.75, ease: EASE, delay: 0.32 }}
          />
        );
      })}
    </span>
  );
}

/** Off-white hero with a centred icon in layered rings, an eyebrow pill, title and sub-line. */
function Hero({ tone, icon, eyebrow, title, sub, chip, success }: { tone: Tone; icon: ReactNode; eyebrow?: string; title: ReactNode; sub?: ReactNode; chip?: ReactNode; success?: boolean }) {
  const t = TONE[tone];
  const reduce = useReducedMotion();
  return (
    <div className="relative overflow-hidden border-b border-slate-100 bg-canvas px-5 pt-10 pb-6 text-center sm:px-8 sm:pt-11 sm:pb-7">
      <motion.div variants={stack} initial="hidden" animate="show" className="relative">
        <motion.div variants={item} className="relative mx-auto size-[76px]">
          {/* Breathing halo (confirm) / one-off pulse (success) */}
          <motion.span
            aria-hidden
            className={cn("absolute inset-0 rounded-full", t.halo)}
            animate={reduce ? undefined : success ? { scale: [1, 1.9], opacity: [0.6, 0] } : { scale: [1, 1.22, 1], opacity: [0.55, 0.15, 0.55] }}
            transition={success ? { duration: 0.9, ease: EASE, delay: 0.2 } : { duration: 2.6, repeat: Infinity, ease: "easeInOut" }}
          />
          <motion.span
            initial={{ scale: success ? 0.4 : 0.7, rotate: success ? -25 : -8, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: "spring", stiffness: 300, damping: 16, delay: 0.08 }}
            className={cn("absolute inset-[6px] flex items-center justify-center rounded-full ring-[5px] ring-white [&_svg]:size-7", t.tile)}
          >
            {icon}
          </motion.span>
          {success && <Burst />}
        </motion.div>

        {eyebrow && (
          <motion.p variants={item} className="mt-5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[10.5px] font-bold tracking-[0.14em] text-ink-500 uppercase ring-1 ring-slate-200/80 ring-inset">
              <span className={cn("size-1.5 rounded-full", t.dot)} />
              {eyebrow}
            </span>
          </motion.p>
        )}
        <motion.h2 variants={item} className={cn("font-display text-[21px] leading-snug font-bold tracking-[-0.02em] text-balance text-ink-900", eyebrow ? "mt-3" : "mt-5")}>
          {title}
        </motion.h2>
        {sub && (
          <motion.p variants={item} className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-pretty text-ink-500">
            {sub}
          </motion.p>
        )}
        {chip && (
          <motion.span variants={item} className="mt-4 inline-flex items-center rounded-lg border border-brand-100 bg-white px-3 py-1 font-mono text-[13px] font-bold text-brand-700 shadow-[0_1px_2px_rgb(16_24_40/0.05)]">
            {chip}
          </motion.span>
        )}
      </motion.div>
    </div>
  );
}

/** Animated check — the "it's done" mark. */
const DoneCheck = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" className="size-7">
    <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, ease: EASE, delay: 0.3 }} />
  </svg>
);

/** Light sheen that sweeps across a button on hover. */
const Sheen = () => (
  <span
    aria-hidden
    className="pointer-events-none absolute inset-y-0 -left-1/3 w-1/4 -skew-x-12 bg-white/30 opacity-0 transition-[left,opacity] duration-700 ease-spring group-hover:left-[115%] group-hover:opacity-100"
  />
);

/** Cancel + action buttons, cascading in after the content. */
function Actions({ children, single }: { children: ReactNode; single?: boolean }) {
  return (
    <motion.div variants={item} className={cn("grid grid-cols-1 gap-2.5 border-t border-slate-100 pt-4 sm:gap-3 sm:pt-5", !single && "sm:grid-cols-2")}>
      {children}
    </motion.div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onYes,
  icon,
  title,
  body,
  to,
  facts,
  yesLabel,
  tone = "brand",
  loading,
}: {
  open: boolean;
  /** No / close: back to where they were, nothing done. */
  onClose: () => void;
  onYes: () => void;
  icon: ReactNode;
  /** The question, e.g. "Generate the PO and send it to Finance?" */
  title: ReactNode;
  body?: ReactNode;
  /** Who receives it (shown as "Goes to …"). */
  to?: string;
  facts?: DialogFact[];
  /** The action button, e.g. "Send to Finance". */
  yesLabel: string;
  tone?: Tone;
  loading?: boolean;
}) {
  return (
    <Modal open={open} onClose={onClose} title={typeof title === "string" ? title : "Please confirm"} bare dismissible={!loading}>
      <Hero tone={tone} icon={icon} eyebrow="Please confirm" title={title} sub={body} />
      <motion.div variants={stack} initial="hidden" animate="show" className="space-y-4 px-4 pt-1 pb-5 sm:px-7 sm:pb-7">
        {to && (
          <motion.p variants={item} className="flex justify-center">
            <span className="inline-flex max-w-full items-center gap-2 rounded-xl bg-slate-50 px-3 py-1.5 text-[12.5px] text-ink-500 ring-1 ring-slate-200/80 ring-inset">
              <Send className="size-3.5 shrink-0 text-brand-600" />
              <span className="shrink-0">Goes to</span>
              <span className="min-w-0 truncate font-semibold text-ink-900">{to}</span>
            </span>
          </motion.p>
        )}
        <Facts facts={facts} />
        <Actions>
          <Button
            variant="secondary"
            size="lg"
            leftIcon={<ArrowLeft className="transition-transform duration-200 group-hover:-translate-x-0.5" />}
            onClick={onClose}
            disabled={loading}
            className="group w-full justify-center"
          >
            Cancel
          </Button>
          <Button
            variant={TONE[tone].button}
            size="lg"
            leftIcon={<Check className="transition-transform duration-200 group-hover:scale-110" />}
            onClick={onYes}
            loading={loading}
            className="group relative w-full justify-center overflow-hidden"
          >
            <Sheen />
            <span className="relative">{yesLabel}</span>
          </Button>
        </Actions>
      </motion.div>
    </Modal>
  );
}

/** How long a success dialog stays up on its own before closing. */
const AUTO_CLOSE_MS = 1500;

export function SuccessDialog({
  open,
  onClose,
  title,
  body,
  chip,
  facts,
  children,
  actions,
  autoCloseMs,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  body?: ReactNode;
  /** Reference shown as a pill under the title (order ID, PO or invoice number). */
  chip?: ReactNode;
  facts?: DialogFact[];
  /** Extra content between the facts and the buttons (warnings, next step). */
  children?: ReactNode;
  /** The buttons; defaults to a single Done. */
  actions?: ReactNode;
  /**
   * Close on its own after this long. Defaults to 1.5s for a plain "it worked" — a step that
   * only needs acknowledging shouldn't cost a click every time round a long workflow. A dialog
   * with its own `actions` offers a choice, so it waits; pass 0 to hold any dialog open.
   */
  autoCloseMs?: number;
}) {
  const after = autoCloseMs ?? (actions ? 0 : AUTO_CLOSE_MS);
  // Reading it is more important than closing it: hovering or focusing inside stops the clock.
  const [held, setHeld] = useState(false);
  // Each time it opens, start the clock again (the same reset the other dialogs use).
  const [shownFor, setShownFor] = useState(false);
  if (open !== shownFor) {
    setShownFor(open);
    if (open) setHeld(false);
  }
  // Held in a ref so an inline onClose (a new function every render) can't keep restarting it.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!open || !after || held) return;
    const t = setTimeout(() => closeRef.current(), after);
    return () => clearTimeout(t);
  }, [open, after, held]);

  const counting = open && !!after && !held;
  return (
    <Modal open={open} onClose={onClose} title={typeof title === "string" ? title : "Done"} bare>
      <div onMouseEnter={() => setHeld(true)} onFocusCapture={() => setHeld(true)}>
        {/* The clock, so closing on its own is never a surprise. */}
        {!!after && (
          <span aria-hidden className="absolute inset-x-0 top-0 z-10 h-[3px] overflow-hidden bg-sage-100">
            <motion.span
              className="block h-full bg-sage-500"
              initial={{ width: "100%" }}
              animate={{ width: counting ? "0%" : "100%" }}
              transition={counting ? { duration: after / 1000, ease: "linear" } : { duration: 0.2 }}
            />
          </span>
        )}
        <Hero tone="success" icon={<DoneCheck />} title={title} sub={body} chip={chip} success />
        <motion.div variants={stack} initial="hidden" animate="show" className="space-y-4 px-4 pt-1 pb-5 sm:px-7 sm:pb-7">
          <Facts facts={facts} />
          {children && <motion.div variants={item}>{children}</motion.div>}
          <Actions single={!actions}>
            {actions ?? (
              <Button size="lg" onClick={onClose} className="group relative w-full justify-center overflow-hidden">
                <Sheen />
                <span className="relative">Done</span>
              </Button>
            )}
          </Actions>
        </motion.div>
      </div>
    </Modal>
  );
}
