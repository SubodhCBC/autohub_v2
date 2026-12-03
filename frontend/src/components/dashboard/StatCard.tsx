import type { ReactNode } from "react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardInteractive, cardSurface } from "@/lib/surfaces";
import { maybeCountUp } from "@/components/motion/CountUp";

const tones = {
  brand: { tile: "bg-brand-50 text-brand-600 ring-brand-200/60" },
  sage: { tile: "bg-sage-50 text-sage-600 ring-sage-200/60" },
  sky: { tile: "bg-sky-50 text-sky-600 ring-sky-200/60" },
  amber: { tile: "bg-amber-50 text-amber-600 ring-amber-200/60" },
  violet: { tile: "bg-violet-50 text-violet-600 ring-violet-200/60" },
  red: { tile: "bg-brand-50 text-brand-600 ring-brand-200/60" },
  neutral: { tile: "bg-slate-50 text-ink-700 ring-slate-200/60" },
} as const;

type StatCardProps = {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  tone?: keyof typeof tones;
  href?: string;
  /** Short context under the figure, e.g. "+3 this week". */
  note?: ReactNode;
};

/** KPI tile: label + tinted icon tile and a large tabular figure. */
export function StatCard({ label, value, icon, tone = "brand", href, note }: StatCardProps) {
  const t = tones[tone];
  const body = (
    <>

      {/* Compact row: icon tile, then label over the figure */}
      {/* Phones: icon above the text so full labels fit the two-up grid. */}
      <div className="relative flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:gap-3.5">
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset sm:size-10 [&_svg]:size-[17px] sm:[&_svg]:size-[18px]",
            // Icon tile pops and tilts on hover; the glyph settles a beat later.
            "transition-[scale,rotate,box-shadow] duration-300 ease-spring group-hover:scale-110 group-hover:-rotate-6 group-hover:shadow-[0_6px_14px_-6px_currentColor]",
            "[&_svg]:transition-transform [&_svg]:duration-500 [&_svg]:ease-spring group-hover:[&_svg]:rotate-6",
            t.tile,
          )}
        >
          {icon}
        </span>
        <div className="w-full min-w-0">
          <p className="line-clamp-2 text-[12px] leading-4 text-ink-500 sm:truncate sm:text-[12.5px] sm:leading-5">{label}</p>
          <p className="font-display truncate text-[22px] leading-7 font-bold tracking-[-0.025em] text-ink-900 tabular-nums">{maybeCountUp(value)}</p>
          {note && <p className="truncate text-[12px] text-ink-500">{note}</p>}
        </div>
      </div>
    </>
  );
  const cls = cn("group block px-4 py-3.5 sm:px-5 sm:py-4", cardSurface, href && cardInteractive);
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
