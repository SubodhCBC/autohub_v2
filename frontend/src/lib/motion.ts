import type { Transition } from "framer-motion";

/**
 * Shared motion language. One easing curve and a small set of durations so every
 * interaction feels like the same product:
 *  - interactions (hover, press, menus, toasts): 150–300ms
 *  - page entry and charts: 400–600ms
 * Reduced motion is handled globally by <MotionProvider> (framer) and globals.css (CSS).
 */

/** Natural deceleration — fast start, soft landing. Mirrors --ease-spring in globals.css. */
export const EASE = [0.22, 1, 0.36, 1] as const;

export const DURATION = {
  fast: 0.15,
  base: 0.22,
  slow: 0.3,
  page: 0.45,
  chart: 0.6,
} as const;

/** Snappy spring for small UI (toasts, dialogs, pills). Settles in ~250ms. */
export const SPRING_UI: Transition = { type: "spring", stiffness: 420, damping: 34, mass: 0.8 };

/** Ease-based transition helper. */
export const ease = (duration: number = DURATION.base, delay = 0): Transition => ({ duration, delay, ease: EASE });

/** Chart / data transition — used for bars, rings and counters. */
export const chartTransition = (delay = 0): Transition => ({ duration: DURATION.chart, delay, ease: EASE });

/** Fade + slide-up entry for page content and mounted sections. */
export const fadeUp = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0 },
  transition: ease(DURATION.page),
} as const;

/** Inline alerts / banners: slide down into place, collapse on exit. */
export const alertMotion = {
  initial: { opacity: 0, y: -6, height: 0 },
  animate: { opacity: 1, y: 0, height: "auto" },
  exit: { opacity: 0, y: -4, height: 0 },
  transition: ease(DURATION.base),
} as const;
