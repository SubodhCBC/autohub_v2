import { cn } from "@/lib/cn";

/** Autohub mark: a stylised hub — route lines converging on a central node. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 via-brand-600 to-brand-800 text-white shadow-md shadow-brand-900/25 ring-1 ring-white/10 ring-inset",
        className,
      )}
    >
      <svg viewBox="0 0 24 24" fill="none" className="size-[58%]" aria-hidden>
        <path
          d="M4 18.5 12 5.5l8 13"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M7.4 13.2h9.2" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" opacity="0.55" />
        <circle cx="12" cy="13.2" r="2.1" fill="currentColor" />
      </svg>
    </span>
  );
}

type LogoProps = {
  compact?: boolean;
  tone?: "dark" | "light";
  className?: string;
};

export function Logo({ compact, tone = "dark", className }: LogoProps) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <LogoMark />
      {!compact && (
        <span className="flex min-w-0 flex-col leading-none">
          <span className={cn("text-[15px] font-bold tracking-tight", tone === "dark" ? "text-ink-900" : "text-white")}>
            Autohub
          </span>
          <span
            className={cn(
              "mt-1 text-[10px] font-semibold tracking-[0.14em] uppercase",
              tone === "dark" ? "text-ink-500" : "text-white/55",
            )}
          >
            Continuity
          </span>
        </span>
      )}
    </div>
  );
}
