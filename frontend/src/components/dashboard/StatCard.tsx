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
  red: { tile: "from-red-50 to-red-100/80 text-red-600 ring-red-200/60", glow: "bg-red-200/40" },
} as const;

type StatCardProps = {
  label: string;
  value: ReactNode;
  icon: ReactNode;
  tone?: keyof typeof tones;
  href?: string;
};

/** KPI tile: label + tinted icon tile and a large tabular figure. */
export function StatCard({ label, value, icon, tone = "brand", href }: StatCardProps) {
  const t = tones[tone];
  const body = (
    <>
      {/* Soft tone glow in the corner */}
      <span aria-hidden className={cn("pointer-events-none absolute -top-10 -right-10 size-28 rounded-full blur-2xl", t.glow)} />

      <div className="relative flex items-start justify-between gap-3">
        <p className="pt-0.5 text-[13px] text-ink-500">{label}</p>
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ring-1 ring-inset [&_svg]:size-[18px]",
            t.tile,
          )}
        >
          {icon}
        </span>
      </div>
      <p className="text-figure relative mt-1">{value}</p>
    </>
  );
  const cls = cn("group block p-4 sm:p-5", cardSurface);
  return href ? (
    <Link href={href} className={cls}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
