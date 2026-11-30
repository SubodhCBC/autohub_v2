import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/cn";

const variants = {
  neutral: { box: "bg-slate-100 text-slate-700 ring-slate-200", dot: "bg-slate-400" },
  brand: { box: "bg-brand-50 text-brand-700 ring-brand-200", dot: "bg-brand-500" },
  success: { box: "bg-sage-50 text-sage-700 ring-sage-200", dot: "bg-sage-500" },
  warning: { box: "bg-amber-50 text-amber-800 ring-amber-200", dot: "bg-amber-500" },
  danger: { box: "bg-red-50 text-red-700 ring-red-200", dot: "bg-red-500" },
  info: { box: "bg-sky-50 text-sky-700 ring-sky-200", dot: "bg-sky-500" },
  violet: { box: "bg-violet-50 text-violet-700 ring-violet-200", dot: "bg-violet-500" },
} as const;

export type BadgeVariant = keyof typeof variants;

type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  variant?: BadgeVariant;
  /** Show a leading status dot. */
  dot?: boolean;
  /** Pulse the dot — for live / attention states. */
  pulse?: boolean;
  icon?: ReactNode;
  size?: "sm" | "md";
};

export function Badge({ variant = "neutral", dot, pulse, icon, size = "sm", className, children, ...props }: BadgeProps) {
  const v = variants[variant];
  return (
    <span
      className={cn(
        "text-badge inline-flex items-center gap-1.5 rounded-full whitespace-nowrap ring-1 ring-inset",
        size === "sm" ? "h-5.5 px-2" : "h-6.5 px-2.5 text-xs",
        "[&_svg]:size-3",
        v.box,
        className,
      )}
      {...props}
    >
      {dot && (
        <span className="relative flex size-1.5">
          {pulse && <span className={cn("absolute inline-flex size-full animate-ping rounded-full opacity-60", v.dot)} />}
          <span className={cn("relative inline-flex size-1.5 rounded-full", v.dot)} />
        </span>
      )}
      {icon}
      {children}
    </span>
  );
}
