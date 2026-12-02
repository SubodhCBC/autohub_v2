"use client";

import { useState, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog, SuccessDialog } from "./ConfirmDialogs";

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

/**
 * Every workflow step, for every role, runs in three screens:
 *   1. Review   — the step's own form or preview (the caller's `children`)
 *   2. Confirm  — one clear question: what happens and who it goes to (ConfirmDialog)
 *   3. Done     — the animated check: it happened and where the order is now (SuccessDialog)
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
  startConfirm,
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
  /** The step already ran — open straight on the success screen. */
  startDone?: boolean;
  /** No review screen (e.g. Generate PO, reviewed on the page): open straight on the confirmation. */
  startConfirm?: boolean;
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
      setStage(startDone ? "done" : startConfirm ? "confirm" : "review");
      if (startDone || startConfirm) setFrozen(copy);
    }
  }
  const words = stage === "review" ? copy : frozen;
  const close = () => {
    onClose();
  };

  if (stage === "confirm" && words) {
    return (
      <ConfirmDialog
        open={open}
        onClose={startConfirm ? close : () => setStage("review")}
        onYes={() => onConfirm() && setStage("done")}
        icon={icon}
        title={words.title}
        body={words.body}
        to={words.to}
        facts={words.facts?.map((f) => ({ label: f.label, value: f.value }))}
        yesLabel={words.cta}
        tone={words.tone ?? "brand"}
      />
    );
  }

  if (stage === "done" && words) {
    return <SuccessDialog open={open} onClose={close} title={words.doneTitle} body={words.doneBody} chip={description?.split(" · ")[0]} />;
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
