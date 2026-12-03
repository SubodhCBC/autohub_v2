import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";

/**
 * Back button above a page heading, the same in every portal: a white button (rounded-xl, like <Button>) with
 * a soft outline and shadow that lifts on hover while the arrow nudges left.
 */
export function BackLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "group mb-4 inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white pr-4 pl-3 text-[13px] font-medium text-ink-600 shadow-[0_1px_2px_rgb(17_19_24/0.04),0_4px_12px_-6px_rgb(17_19_24/0.08)]",
        "transition-all duration-200 ease-spring hover:-translate-y-0.5 hover:border-slate-300 hover:text-ink-900 hover:shadow-[0_2px_4px_rgb(17_19_24/0.05),0_10px_24px_-10px_rgb(17_19_24/0.18)] active:translate-y-0 active:scale-[0.98]",
        "focus-visible:shadow-focus focus-visible:outline-none",
        className,
      )}
    >
      <ArrowLeft className="size-4 transition-transform duration-300 ease-spring group-hover:-translate-x-1" />
      {children}
    </Link>
  );
}
