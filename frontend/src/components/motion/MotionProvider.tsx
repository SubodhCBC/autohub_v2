"use client";

import { MotionConfig } from "framer-motion";
import type { ReactNode } from "react";
import { EASE, DURATION } from "@/lib/motion";

/**
 * App-wide motion defaults: one easing curve, and `reducedMotion="user"` so every
 * framer animation drops transform/layout movement when the OS asks for reduced motion
 * (opacity fades remain, which are safe).
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user" transition={{ duration: DURATION.base, ease: EASE }}>
      {children}
    </MotionConfig>
  );
}
