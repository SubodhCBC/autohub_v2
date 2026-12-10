"use client";

import { DURATION, EASE } from "@/lib/motion";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { IconButton } from "./FormControls";

const sizes = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-4xl",
  "2xl": "max-w-6xl",
} as const;

type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  size?: keyof typeof sizes;
  footer?: ReactNode;
  /** Prevent closing via backdrop click / Escape (e.g. while saving). */
  dismissible?: boolean;
  children?: ReactNode;
  /** No header or footer chrome: the children draw the whole panel (title is used as the dialog's label). */
  bare?: boolean;
  /** Optional class overrides for the dialog panel container. */
  panelClassName?: string;
};

export function Modal({
  open,
  onClose,
  title,
  description,
  icon,
  size = "md",
  footer,
  dismissible = true,
  children,
  bare = false,
  panelClassName,
}: ModalProps) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();

  // Latest onClose, read at call time. Callers usually pass a new inline function
  // on every render; depending on it would re-run the effect below on each
  // keystroke and pull focus out of the input being typed in.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Escape to close, lock page scroll, move focus into the dialog — once per open.
  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && dismissible) onCloseRef.current();
    };
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      document.removeEventListener("keydown", onKey);
      previouslyFocused?.focus?.();
    };
  }, [open, dismissible]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6">
          <motion.div
            className="absolute inset-0 bg-shell/45 backdrop-blur-[6px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: DURATION.base } }}
            transition={{ duration: DURATION.base, ease: EASE }}
            onClick={dismissible ? onClose : undefined}
            aria-hidden
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={bare ? undefined : titleId}
            aria-label={bare && typeof title === "string" ? title : undefined}
            aria-describedby={description && !bare ? descId : undefined}
            tabIndex={-1}
            className={cn(
              "relative flex max-h-[92dvh] w-full flex-col overflow-hidden bg-surface outline-none",
              "shadow-[0_0_0_1px_rgb(16_24_40/0.06),0_32px_64px_-16px_rgb(11_22_40/0.35)]",
              "rounded-t-3xl sm:rounded-3xl",
              sizes[size],
              panelClassName,
            )}
            initial={
              reduceMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.97 }
            }
            animate={
              reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              reduceMotion
                ? { opacity: 0, transition: { duration: DURATION.fast } }
                : { opacity: 0, y: 16, scale: 0.98, transition: { duration: DURATION.base, ease: EASE } }
            }
            transition={{
              type: "spring",
              stiffness: 380,
              damping: 32,
              mass: 0.8,
            }}
          >
            {bare ? (
              <>
                {dismissible && (
                  <IconButton
                    icon={<X />}
                    label="Close"
                    size="sm"
                    variant="secondary"
                    onClick={onClose}
                    className="absolute top-4 right-4 z-10"
                  />
                )}
                <div className="scrollbar-thin flex-1 overflow-y-auto">
                  {children}
                </div>
              </>
            ) : (
              <>
                {/* Phones: grab handle on the bottom sheet */}
                <span className="pointer-events-none absolute top-2 left-1/2 z-10 h-1 w-10 -translate-x-1/2 rounded-full bg-ink-300/70 sm:hidden" aria-hidden />
                {/* Brand hairline across the top edge */}
                <span
                  className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-brand-600"
                  aria-hidden
                />

                <header className="relative flex items-center gap-3.5 border-b border-line bg-slate-50/80 px-5 pt-5 pb-4 sm:px-7">
                  {icon && (
                    <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset shadow-[0_4px_12px_-4px_rgb(229_39_26/0.35)] [&_svg]:size-5">
                      {icon}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <h2
                      id={titleId}
                      className="font-display text-[18px] leading-6 font-bold tracking-[-0.02em] text-ink-900"
                    >
                      {title}
                    </h2>
                    {description && (
                      <p
                        id={descId}
                        className="mt-0.5 text-[13px] leading-5 text-ink-500"
                      >
                        {description}
                      </p>
                    )}
                  </div>
                  {dismissible && (
                    <IconButton
                      icon={<X />}
                      label="Close"
                      size="sm"
                      variant="secondary"
                      onClick={onClose}
                      className="self-start"
                    />
                  )}
                </header>

                {children != null && (
                  <div className={cn("scrollbar-thin flex-1 overflow-y-auto px-5 py-6 sm:px-7", !footer && "pb-[max(1.5rem,env(safe-area-inset-bottom))]")}>
                    {children}
                  </div>
                )}

                {footer && (
                  <footer className="flex flex-col-reverse gap-2.5 border-t border-line bg-slate-50/70 px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:flex-row sm:justify-end sm:px-7 sm:pb-4">
                    {footer}
                  </footer>
                )}
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
