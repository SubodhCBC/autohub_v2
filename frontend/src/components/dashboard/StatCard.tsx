import type { ReactNode } from "react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";

const tones = {
  brand: { tile: "from-brand-50 to-brand-100/70 text-brand-600 ring-brand-200/60", glow: "bg-brand-200/40" },
  sage: { tile: "from-sage-50 to-sage-100/80 text-sage-600 ring-sage-200/60", glow: "bg-sage-200/40" },
  sky: { tile: "from-sky-50 to-sky-100/80 text-sky-600 ring-sky-200/60", glow: "bg-sky-200/40" },
  amber: { tile: "from-amber-50 to-amber-100/80 text-amber-600 ring-amber-200/60", glow: "bg-amber-200/40" },
  violet: { tile: "from-violet-50 to-violet-100/80 text-violet-600 ring-violet-200/60", glow: "bg-violet-200/40" },
  red: { tile: "from-brand-50 to-brand-100/80 text-brand-600 ring-brand-200/60", glow: "bg-brand-200/40" },
  neutral: { tile: "from-slate-50 to-slate-100/80 text-ink-700 ring-slate-200/60", glow: "bg-slate-200/40" },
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
      {/* Soft tone glow in the corner */}
      <span aria-hidden className={cn("pointer-events-none absolute -top-10 -right-10 size-28 rounded-full blur-2xl", t.glow)} />

      {/* Compact row: icon tile, then label over the figure */}
      {/* Phones: icon above the text so full labels fit the two-up grid. */}
      <div className="relative flex flex-col items-start gap-2.5 sm:flex-row sm:items-center sm:gap-3.5">
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ring-1 ring-inset sm:size-10 [&_svg]:size-[17px] sm:[&_svg]:size-[18px]",
            t.tile,
          )}
        >
          {icon}
        </span>
        <div className="w-full min-w-0">
          <p className="line-clamp-2 text-[12px] leading-4 text-ink-500 sm:truncate sm:text-[12.5px] sm:leading-5">{label}</p>
          <p className="font-display truncate text-[22px] leading-7 font-bold tracking-[-0.025em] text-ink-900 tabular-nums">{value}</p>
          {note && <p className="truncate text-[12px] text-ink-500">{note}</p>}
        </div>
      </div>
    </>
  );
  const cls = cn("group block px-4 py-3.5 sm:px-5 sm:py-4", cardSurface);
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
