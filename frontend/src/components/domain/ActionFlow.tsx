"use client";

import { useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, CircleCheck, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";

/** The words for one step's confirmation and success screens. */
export type FlowCopy = {
  /** Confirmation heading, e.g. "Send PO-24985 to Finance?" */
  title: string;
  /** What happens when it's confirmed, in one or two sentences. */
  body: string;
  /** The final button, e.g. "Send to Finance". */
  cta: string;
  /** Who receives it (shown as "Goes to …"). */
  to?: string;
  /** A few facts to check before sending (amount, PO, reference…). */
  facts?: { label: string; value: ReactNode }[];
  tone?: "brand" | "danger" | "success";
  /** Success screen. */
  doneTitle: string;
  doneBody: string;
};

type Stage = "review" | "confirm" | "done";

const TONE: Record<NonNullable<FlowCopy["tone"]>, { tile: string; button: "primary" | "danger" | "success" }> = {
  brand: { tile: "bg-brand-50 text-brand-600 ring-brand-100", button: "primary" },
  danger: { tile: "bg-red-50 text-red-600 ring-red-100", button: "danger" },
  success: { tile: "bg-sage-50 text-sage-600 ring-sage-100", button: "success" },
};

/**
 * Every workflow step, for every role, runs in three screens:
 *   1. Review   — the step's own form or preview (the caller's `children`)
 *   2. Confirm  — one clear question: what happens and who it goes to
 *   3. Done     — confirmation that it happened and where the order is now
 * `onConfirm` performs the step and returns true when it worked.
 */
export function ActionFlow({
  open,
  onClose,
  title,
  description,
  icon,
  size = "md",
  reviewLabel,
  reviewVariant = "primary",
  reviewDisabled,
  onReview,
  copy,
  onConfirm,
  startDone,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  icon: ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "2xl";
  /** Button on the review screen that moves on to the confirmation. */
  reviewLabel: string;
  reviewVariant?: "primary" | "danger" | "success";
  reviewDisabled?: boolean;
  /** Check the review screen before confirming; return false to stay. */
  onReview?: () => boolean;
  copy: FlowCopy | null;
  onConfirm: () => boolean;
  /** One-click steps (e.g. Generate PO): the step already ran — open straight on the success screen. */
  startDone?: boolean;
  children: ReactNode;
}) {
  const [stage, setStage] = useState<Stage>("review");
  // The words are frozen when the review is confirmed, so the success screen still describes
  // what was done after the order has moved on (e.g. a part payment changes the balance).
  const [frozen, setFrozen] = useState<FlowCopy | null>(null);
  const [shownFor, setShownFor] = useState(open);
  // Each time the flow opens it starts again on the review screen.
  if (open !== shownFor) {
    setShownFor(open);
    if (open) {
      setStage(startDone ? "done" : "review");
      if (startDone) setFrozen(copy);
    }
  }
  const words = stage === "review" ? copy : frozen;
  const tone = TONE[words?.tone ?? "brand"];
  const close = () => {
    onClose();
  };

  if (stage === "confirm" && words) {
    const copy = words;
    return (
      <Modal
        open={open}
        onClose={close}
        title="Please confirm"
        description={description}
        icon={<ShieldCheck />}
        size="md"
        footer={
          <>
            <Button variant="secondary" leftIcon={<ArrowLeft />} onClick={() => setStage("review")}>
              Back
            </Button>
            <Button variant={tone.button} rightIcon={<ArrowRight />} onClick={() => onConfirm() && setStage("done")}>
              {copy.cta}
            </Button>
          </>
        }
      >
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="text-center">
          <span className={cn("mx-auto flex size-14 items-center justify-center rounded-2xl ring-1 ring-inset [&_svg]:size-6", tone.tile)}>{icon}</span>
          <h3 className="mt-4 text-[19px] font-semibold tracking-[-0.02em] text-ink-900">{copy.title}</h3>
          <p className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-ink-600">{copy.body}</p>
          {copy.to && (
            <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-3 py-1 text-[12px] font-medium text-ink-600 ring-1 ring-slate-200 ring-inset">
              Goes to <span className="font-semibold text-ink-900">{copy.to}</span>
            </p>
          )}
        </motion.div>
        {copy.facts && copy.facts.length > 0 && (
          <dl className="mt-5 divide-y divide-slate-100 rounded-xl border border-slate-200 text-[13px]">
            {copy.facts.map((f) => (
              <div key={f.label} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
                <dt className="text-ink-500">{f.label}</dt>
                <dd className="min-w-0 truncate text-right font-medium text-ink-900 tabular-nums">{f.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>
    );
  }

  if (stage === "done" && words) {
    const copy = words;
    return (
      <Modal open={open} onClose={close} title={copy.doneTitle} description={description} icon={<CircleCheck />} size="md" footer={<Button onClick={close}>Done</Button>}>
        <div className="py-2 text-center">
          <motion.span
            initial={{ scale: 0.5, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 16 }}
            className="mx-auto flex size-16 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-8 ring-sage-50/60"
          >
            <CircleCheck className="size-8" />
          </motion.span>
          <h3 className="mt-5 text-[20px] font-semibold tracking-[-0.02em] text-ink-900">{copy.doneTitle}</h3>
          <p className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-ink-600">{copy.doneBody}</p>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      description={description}
      icon={icon}
      size={size}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button variant={reviewVariant} disabled={reviewDisabled} rightIcon={<ArrowRight />} onClick={() => {
              if (onReview && !onReview()) return;
              setFrozen(copy);
              setStage("confirm");
            }}>
            {reviewLabel}
          </Button>
        </>
      }
    >
      {children}
    </Modal>
  );
}
