import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/cn";

type FieldGroupCardProps = {
  /** 1-based position within the step, shown in the number chip. */
  index: number;
  title: string;
  /** Right-hand status, e.g. "3 of 5 filled" or "2 edited". */
  status?: ReactNode;
  /** Every field in the group is done — the chip turns into a green check. */
  complete?: boolean;
  children: ReactNode;
};

/**
 * One headed group of fields on the Create / Edit order steps (Buyer · Identification,
 * Price · Carrier…), as a contained pure-white inner card (header and body) on the step's
 * cool-grey canvas, with a number chip and progress in the header. The group you're typing in lifts with a faint brand
 * ring, so attention follows the cursor.
 */
export function FieldGroupCard({ index, title, status, complete, children }: FieldGroupCardProps) {
  return (
    <fieldset
      className={cn(
        "group/fg relative min-w-0 rounded-2xl border border-slate-200 bg-white",
        "shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_12px_-8px_rgb(16_24_40/0.08)]",
        "transition-[border-color,box-shadow] duration-200 ease-spring",
        "hover:border-slate-300/80",
        "focus-within:border-brand-200 focus-within:shadow-[0_0_0_4px_rgb(229_39_26/0.06),0_12px_28px_-14px_rgb(16_24_40/0.18)]",
      )}
    >
      <legend className="sr-only">{title}</legend>

      <div className="flex items-center gap-3 rounded-t-2xl border-b border-slate-100 bg-white px-4 py-3 sm:px-5">
        <span
          aria-hidden
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold tabular-nums ring-1 ring-inset transition-colors duration-200",
            complete
              ? "bg-sage-500 text-white ring-sage-500"
              : "bg-white text-ink-500 ring-slate-200 shadow-[0_1px_2px_rgb(16_24_40/0.06)] group-focus-within/fg:bg-brand-600 group-focus-within/fg:text-white group-focus-within/fg:ring-brand-600",
          )}
        >
          {complete ? <Check className="size-3.5" strokeWidth={3} /> : index}
        </span>
        <p aria-hidden className="min-w-0 flex-1 truncate text-[13.5px] font-semibold tracking-[-0.01em] text-ink-900">
          {title}
        </p>
        {status && <span className="shrink-0 text-[11.5px] font-medium text-ink-400 tabular-nums">{status}</span>}
      </div>

      <div className="grid grid-cols-1 gap-x-5 gap-y-5 px-4 py-5 sm:grid-cols-2 sm:px-5 xl:grid-cols-3">{children}</div>
    </fieldset>
  );
}
