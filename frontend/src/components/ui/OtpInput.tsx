"use client";

import { useRef, type ClipboardEvent, type KeyboardEvent } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";

type OtpInputProps = {
  value: string;
  onChange: (value: string) => void;
  /** Called once all digits are entered. */
  onComplete?: (value: string) => void;
  length?: number;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Change this number to replay the shake animation. */
  shakeKey?: number;
  "aria-label"?: string;
};

/** Segmented one-time-code input: auto-advance, backspace, arrows and paste. */
export function OtpInput({
  value,
  onChange,
  onComplete,
  length = 6,
  invalid,
  disabled,
  autoFocus,
  shakeKey = 0,
  "aria-label": ariaLabel = "One-time code",
}: OtpInputProps) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? "");

  const focus = (i: number) => refs.current[Math.max(0, Math.min(length - 1, i))]?.focus();

  function update(next: string) {
    const clean = next.replace(/\D/g, "").slice(0, length);
    onChange(clean);
    if (clean.length === length) onComplete?.(clean);
  }

  function handleInput(i: number, raw: string) {
    const d = raw.replace(/\D/g, "");
    if (!d) return;
    if (d.length > 1) {
      // Autofill / fast typing — treat as paste from this position.
      update(value.slice(0, i) + d);
      focus(i + d.length);
      return;
    }
    const arr = digits.slice();
    arr[i] = d;
    update(arr.join("").slice(0, length));
    focus(i + 1);
  }

  function handleKey(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace") {
      e.preventDefault();
      if (digits[i]) {
        update(value.slice(0, i) + value.slice(i + 1));
      } else if (i > 0) {
        update(value.slice(0, i - 1) + value.slice(i));
        focus(i - 1);
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      focus(i - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      focus(i + 1);
    }
  }

  function handlePaste(e: ClipboardEvent<HTMLInputElement>) {
    e.preventDefault();
    const d = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
    if (!d) return;
    update(d);
    focus(d.length);
  }

  const half = Math.ceil(length / 2);

  return (
    <motion.div
      key={shakeKey}
      role="group"
      aria-label={ariaLabel}
      className="flex items-center justify-between gap-2 sm:gap-2.5"
      animate={shakeKey ? { x: [0, -8, 8, -6, 6, -3, 0] } : undefined}
      transition={{ duration: 0.45 }}
    >
      {digits.map((d, i) => [
        i === half && <span key="sep" className="h-px w-2.5 shrink-0 bg-line-strong" aria-hidden />,
        <div key={i} className="flex min-w-0 flex-1">
          <input
            ref={(el) => {
              refs.current[i] = el;
            }}
            value={d}
            inputMode="numeric"
            autoComplete={i === 0 ? "one-time-code" : "off"}
            pattern="\d*"
            maxLength={length}
            disabled={disabled}
            autoFocus={autoFocus && i === 0}
            aria-label={`Digit ${i + 1}`}
            aria-invalid={invalid || undefined}
            onChange={(e) => handleInput(i, e.target.value)}
            onKeyDown={(e) => handleKey(i, e)}
            onPaste={handlePaste}
            onFocus={(e) => e.target.select()}
            className={cn(
              "h-14 w-full min-w-0 rounded-xl border bg-white text-center text-[22px] font-semibold text-ink-900 tabular-nums caret-brand-600",
              "transition-[border-color,box-shadow,background-color] duration-200 outline-none",
              "focus:border-brand-500 focus:shadow-focus",
              d ? "border-slate-300 bg-slate-50/60" : "border-line-strong",
              invalid && "border-red-400 bg-red-50/40 focus:border-red-500 focus:shadow-[0_0_0_4px_rgb(220_38_38/0.12)]",
              "disabled:opacity-60",
            )}
          />
        </div>,
      ])}
    </motion.div>
  );
}
