/* eslint-disable @next/next/no-img-element -- small static brand PNGs; next/image adds nothing here */
import { cn } from "@/lib/cn";

/**
 * Autohub brand artwork (public/brand):
 * - autohub-logo(-white).png — the AUTOHUB wordmark with the arrow, 668×99
 * - autohub-mark(-white).png — the italic "A" from the wordmark, used where the
 *   full wordmark can't fit (collapsed sidebar, app tiles), 90×52
 */
const LOGO = { red: "/brand/autohub-logo.png", white: "/brand/autohub-logo-white.png", ratio: 668 / 99 };
const MARK = { red: "/brand/autohub-mark.png", white: "/brand/autohub-mark-white.png" };

/** The "A" monogram on a rounded tile. brand = white A on red; white = red A on white. */
export function LogoMark({ className, tone = "brand" }: { className?: string; tone?: "brand" | "white" }) {
  return (
    <span
      className={cn(
        "relative flex size-9 shrink-0 items-center justify-center rounded-xl",
        tone === "brand" ? "bg-brand-600 shadow-brand" : "bg-white shadow-[0_4px_12px_-2px_rgb(0_0_0/0.18)]",
        className,
      )}
    >
      <img src={tone === "brand" ? MARK.white : MARK.red} alt="" aria-hidden className="w-[62%] select-none" draggable={false} />
    </span>
  );
}

type LogoProps = {
  compact?: boolean;
  /** dark = on white (red wordmark), light = on navy (red wordmark), brand = on red (white wordmark). */
  tone?: "dark" | "light" | "brand";
  /** Caption under the wordmark, e.g. "Admin portal". */
  caption?: string;
  /** Wordmark height in px. */
  size?: number;
  className?: string;
};

export function Logo({ compact, tone = "dark", caption, size = 22, className }: LogoProps) {
  if (compact) return <LogoMark className={className} />;
  return (
    <div className={cn("flex min-w-0 flex-col items-start", className)}>
      <img
        src={tone === "brand" ? LOGO.white : LOGO.red}
        alt="Autohub"
        width={Math.round(size * LOGO.ratio)}
        height={size}
        className="block h-auto max-w-full select-none"
        style={{ width: Math.round(size * LOGO.ratio) }}
        draggable={false}
      />
      {caption && (
        <span
          className={cn(
            "mt-1.5 pl-[3px] text-[10px] leading-none font-bold tracking-[0.16em] uppercase",
            tone === "dark" ? "text-ink-500" : tone === "brand" ? "text-white/85" : "text-[#8494b2]",
          )}
        >
          {caption}
        </span>
      )}
    </div>
  );
}
