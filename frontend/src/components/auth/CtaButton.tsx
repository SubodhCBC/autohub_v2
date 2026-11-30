"use client";

import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/FormControls";

type CtaButtonProps = {
  children: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
  onClick?: () => void;
  className?: string;
};

/**
 * Hero call-to-action: crimson gradient with a soft layered shadow. Hover is
 * deliberately quiet — a light tint fades in over the face and the shadow
 * deepens a touch, both on a slow ease-out. No lift, sweep or motion.
 */
export function CtaButton({ children, loading, disabled, type = "submit", onClick, className }: CtaButtonProps) {
  return (
    <Button
      type={type}
      size="lg"
      fullWidth
      loading={loading}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "group relative h-12 overflow-hidden rounded-xl text-[15px] font-semibold",
        "bg-gradient-to-r from-brand-600 via-brand-600 to-brand-700 ring-1 ring-white/10 ring-inset",
        "shadow-[0_10px_28px_-10px_rgb(190_42_46/0.45),0_2px_6px_-2px_rgb(190_42_46/0.18)]",
        "transition-shadow duration-300 ease-out active:scale-100",
        "hover:shadow-[0_12px_30px_-10px_rgb(190_42_46/0.5),0_3px_8px_-3px_rgb(190_42_46/0.2)]",
        loading ? "disabled:opacity-100" : "disabled:opacity-55 disabled:shadow-none",
        className,
      )}
      rightIcon={<ArrowRight className="relative" />}
    >
      {/* Soft tint that fades in on hover (gradients themselves can't animate) */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-white/0 transition-colors duration-300 ease-out group-hover:bg-white/[0.07] group-active:bg-black/[0.06] group-disabled:bg-white/0"
      />
      {/* Top highlight for depth */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/12 to-transparent"
      />
      <span className="relative">{children}</span>
    </Button>
  );
}
