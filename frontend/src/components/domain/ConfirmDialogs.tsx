"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, Check } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";

/**
 * The two popups every workflow step ends with, for every role:
 *   1. ConfirmDialog — "Please confirm": what happens and who it goes to; Cancel goes back, the action button does it.
 *   2. SuccessDialog — the animated check that says it happened and what's next.
 */

export type DialogFact = { label: string; value: ReactNode; mono?: boolean };
type Tone = "brand" | "danger" | "success";

const TONE: Record<Tone, { tile: string; glow: string; button: "primary" | "danger" | "success" }> = {
  brand: { tile: "bg-brand-600 text-white shadow-[0_10px_24px_-8px_rgb(229_39_26/0.55)]", glow: "from-brand-50 via-brand-50/40", button: "primary" },
  danger: { tile: "bg-red-600 text-white shadow-[0_10px_24px_-8px_rgb(220_38_38/0.55)]", glow: "from-red-50 via-red-50/40", button: "danger" },
  success: { tile: "bg-sage-600 text-white shadow-[0_10px_24px_-8px_rgb(3_152_85/0.55)]", glow: "from-sage-50 via-sage-50/40", button: "success" },
};

function Facts({ facts }: { facts?: DialogFact[] }) {
  if (!facts?.length) return null;
  return (
    <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50 text-[13px]">
      {facts.map((f) => (
        <div key={f.label} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
          <dt className="shrink-0 text-ink-400">{f.label}</dt>
          <dd className={cn("min-w-0 text-right font-medium text-ink-900 tabular-nums", f.mono && "font-mono text-[12.5px]")}>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Coloured top band with a centred icon, title and sub-line. */
function Hero({ tone, icon, eyebrow, title, sub, chip, animate }: { tone: Tone; icon: ReactNode; eyebrow?: string; title: ReactNode; sub?: ReactNode; chip?: ReactNode; animate?: boolean }) {
  const t = TONE[tone];
  return (
    <div className={cn("relative overflow-hidden bg-gradient-to-b to-white px-6 pt-9 pb-5 text-center sm:px-8", t.glow)}>
      <motion.span
        initial={animate ? { scale: 0.4, opacity: 0, rotate: -20 } : { scale: 0.85, opacity: 0 }}
        animate={{ scale: 1, opacity: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 260, damping: 15, delay: 0.05 }}
        className={cn("relative mx-auto flex size-16 items-center justify-center rounded-full ring-[6px] ring-white [&_svg]:size-7", t.tile)}
      >
        {animate && (
          <motion.span
            aria-hidden
            className="absolute inset-0 rounded-full bg-sage-400"
            initial={{ scale: 1, opacity: 0.45 }}
            animate={{ scale: 1.9, opacity: 0 }}
            transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1], delay: 0.2 }}
          />
        )}
        <span className="relative">{icon}</span>
      </motion.span>
      {eyebrow && <p className="relative mt-4 text-[11.5px] font-bold tracking-[0.08em] text-ink-400 uppercase">{eyebrow}</p>}
      <h2 className={cn("relative font-display text-[20px] leading-tight font-bold tracking-[-0.02em] text-ink-900", eyebrow ? "mt-1" : "mt-4")}>{title}</h2>
      {sub && <p className="relative mx-auto mt-1.5 max-w-sm text-[13.5px] leading-relaxed text-ink-500">{sub}</p>}
      {chip && <span className="relative mt-3 inline-flex items-center rounded-full border border-slate-200 bg-white px-3 py-1 font-mono text-[13px] font-semibold text-brand-700 shadow-sm">{chip}</span>}
    </div>
  );
}

/** Animated check — the "it's done" mark. */
const DoneCheck = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" className="size-7">
    <motion.path d="M5 12.5l4.5 4.5L19 7.5" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], delay: 0.25 }} />
  </svg>
);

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
      <div className="space-y-3 px-6 pb-6 sm:px-8">
        {to && (
          <p className="text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1 text-[12px] font-medium text-ink-600 ring-1 ring-slate-200 ring-inset">
              Goes to <span className="font-semibold text-ink-900">{to}</span>
            </span>
          </p>
        )}
        <Facts facts={facts} />
        <div className="grid grid-cols-1 gap-2.5 pt-2 sm:grid-cols-2">
          <Button variant="secondary" size="lg" leftIcon={<ArrowLeft />} onClick={onClose} disabled={loading} className="w-full justify-center">
            Cancel
          </Button>
          <Button variant={TONE[tone].button} size="lg" leftIcon={<Check />} onClick={onYes} loading={loading} className="w-full justify-center">
            {yesLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function SuccessDialog({
  open,
  onClose,
  title,
  body,
  chip,
  facts,
  children,
  actions,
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
}) {
  return (
    <Modal open={open} onClose={onClose} title={typeof title === "string" ? title : "Done"} bare>
      <Hero tone="success" icon={<DoneCheck />} title={title} sub={body} chip={chip} animate />
      <div className="space-y-3 px-6 pb-6 sm:px-8">
        <Facts facts={facts} />
        {children}
        <div className={cn("grid grid-cols-1 gap-2.5 pt-2", actions ? "sm:grid-cols-2" : "")}>
          {actions ?? (
            <Button size="lg" onClick={onClose} className="w-full justify-center">
              Done
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
