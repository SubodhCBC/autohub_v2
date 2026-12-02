import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

type EmptyStateProps = {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
};

/**
 * Quiet empty state for a card or table: a light outlined icon, a short title,
 * one line of help and (optionally) the next action.
 */
export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      <span className="mb-4 flex items-center justify-center text-slate-300 [&_svg]:size-10 [&_svg]:stroke-[1.5]">{icon}</span>
      <h3 className="text-[16px] font-semibold tracking-[-0.01em] text-ink-600">{title}</h3>
      {description && <p className="mt-1.5 max-w-sm text-[13px] text-ink-400">{description}</p>}
      {action && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}
