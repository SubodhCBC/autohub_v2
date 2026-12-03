import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Dashboard card header: icon tile + title, with an optional right-hand slot
 * (a chip or a link). No subheading by design. `accent` gives the icon the red
 * brand tile — used for the one card that asks the viewer to act.
 */
export function CardTitle({ icon, title, right, accent }: { icon: ReactNode; title: string; right?: ReactNode; accent?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 px-5 py-3.5">
      <div className="flex min-w-0 items-center gap-3">
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4",
            // Pops and tilts while the card it heads is hovered.
            "transition-[scale,rotate] duration-300 ease-spring [.card-surface:hover_&]:scale-110 [.card-surface:hover_&]:-rotate-6",
            accent
              ? "bg-brand-600 text-white shadow-[0_6px_16px_-6px_rgb(229_39_26/0.6)]"
              : "bg-slate-50 text-ink-700 ring-1 ring-slate-200/80 ring-inset",
          )}
        >
          {icon}
        </span>
        <h2 className="line-clamp-2 text-[15px] leading-snug font-semibold tracking-[-0.01em] text-ink-900 sm:truncate">{title}</h2>
      </div>
      {right}
    </div>
  );
}

/** Pulsing red count chip for a card header, e.g. "5 waiting · oldest 5d". */
export function AlertChip({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-[12px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset">
      <span className="relative flex size-1.5">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand-500 opacity-60" />
        <span className="relative inline-flex size-1.5 rounded-full bg-brand-600" />
      </span>
      {children}
    </span>
  );
}
