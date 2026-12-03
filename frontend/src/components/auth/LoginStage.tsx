"use client";

import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";

const EASE = [0.22, 1, 0.36, 1] as const;

/** Slow, endless drift for the ambient glows (MotionProvider drops it under reduced motion). */
const drift = (d: number) => ({ duration: d, repeat: Infinity, repeatType: "mirror" as const, ease: "easeInOut" as const });

/** Flowing "route" curves sweeping across the stage, in a 1000×1000 box. */
const ROUTES = [
  "M-60 760 C 180 640, 360 820, 560 640 S 900 380, 1080 300",
  "M-60 860 C 220 760, 420 900, 640 760 S 960 560, 1080 520",
  "M-60 220 C 160 300, 380 140, 600 240 S 900 420, 1080 360",
  "M-60 120 C 240 200, 420 40, 660 120 S 940 260, 1080 180",
];
/** The one route in brand red, with a light travelling along it. */
const HERO_ROUTE = "M-60 560 C 200 440, 400 640, 620 500 S 920 300, 1080 260";

function Routes() {
  const reduce = useReducedMotion();
  return (
    <svg className="absolute inset-0 size-full" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="ls-ink" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#0f172a" stopOpacity="0" />
          <stop offset="0.5" stopColor="#0f172a" stopOpacity="0.13" />
          <stop offset="1" stopColor="#0f172a" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="ls-red" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#e5271a" stopOpacity="0" />
          <stop offset="0.5" stopColor="#e5271a" stopOpacity="0.38" />
          <stop offset="1" stopColor="#e5271a" stopOpacity="0" />
        </linearGradient>
      </defs>

      <g fill="none" strokeLinecap="round">
        {ROUTES.map((d) => (
          <path key={d} d={d} stroke="url(#ls-ink)" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
        ))}
        {/* Dotted companions give the lines a cartographic feel */}
        {ROUTES.slice(0, 2).map((d) => (
          <path key={`dot-${d}`} d={d} stroke="url(#ls-ink)" strokeWidth="1" strokeDasharray="1 7" transform="translate(0 22)" vectorEffect="non-scaling-stroke" />
        ))}

        <path d={HERO_ROUTE} stroke="url(#ls-red)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
        {!reduce && (
          <path d={HERO_ROUTE} pathLength={1000} stroke="#e5271a" strokeOpacity="0.55" strokeWidth="2" strokeDasharray="70 1930" vectorEffect="non-scaling-stroke">
            <animate attributeName="stroke-dashoffset" values="70;-1000" dur="9s" repeatCount="indefinite" calcMode="spline" keyTimes="0;1" keySplines="0.45 0 0.55 1" />
          </path>
        )}
      </g>
    </svg>
  );
}

/**
 * Right-hand stage behind the sign-in card (tablet/desktop): warm ivory, a soft drifting
 * mesh of blush, peach and steel, flowing route lines (one in brand red with a travelling
 * light), fine paper grain, and a gentle spotlight where the card sits.
 */
export function LoginBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 hidden overflow-hidden bg-[linear-gradient(160deg,#fbf9f7_0%,#f5f3f1_45%,#eef1f5_100%)] sm:block">
      {/* Mesh glows */}
      <motion.div
        className="absolute -top-40 -right-32 size-[600px] rounded-full bg-[#ffd9d2]/60 blur-[120px]"
        animate={{ x: [0, -50, 0], y: [0, 40, 0] }}
        transition={drift(20)}
      />
      <motion.div
        className="absolute top-1/3 -left-48 size-[520px] rounded-full bg-[#ffe9dc]/70 blur-[120px]"
        animate={{ x: [0, 40, 0], y: [0, -30, 0] }}
        transition={drift(24)}
      />
      <motion.div
        className="absolute -bottom-56 right-0 size-[620px] rounded-full bg-[#dbe4f0]/70 blur-[130px]"
        animate={{ x: [0, -30, 0], y: [0, -40, 0] }}
        transition={drift(26)}
      />

      <Routes />

      {/* Gentle spotlight where the card sits */}
      <div className="absolute top-1/2 left-1/2 size-[820px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(255_255_255/0.7),transparent)]" />

      {/* Fine paper grain */}
      <svg className="absolute inset-0 size-full opacity-[0.045] mix-blend-multiply">
        <filter id="ls-grain">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" />
        </filter>
        <rect width="100%" height="100%" filter="url(#ls-grain)" />
      </svg>

      {/* Soft seam against the brand panel */}
      <div className="absolute inset-y-0 left-0 hidden w-24 bg-gradient-to-r from-slate-900/[0.04] to-transparent lg:block" />
    </div>
  );
}

/**
 * The sign-in card — the first thing the eye lands on. Frosted white glass with a hairline
 * edge, a soft diffuse shadow, a red accent bar along the top and a faint warm glow behind.
 * It enters before the brand panel's lock-up and scene (see BrandPanel delays).
 */
export function LoginCard({ children }: { children: ReactNode }) {
  return (
    <motion.div
      className="relative flex w-full justify-center sm:max-w-[536px]"
      initial={{ opacity: 0, y: 20, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.7, ease: EASE, delay: 0.05 }}
    >
      {/* Faint warm glow behind the card */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute -inset-10 hidden rounded-[48px] bg-[radial-gradient(60%_60%_at_50%_55%,rgb(229_39_26/0.07),transparent_70%)] blur-2xl sm:block"
        animate={{ opacity: [0.7, 1, 0.7] }}
        transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}
      />

      <div
        className={
          "relative flex w-full justify-center overflow-hidden sm:rounded-[24px] sm:border sm:border-white/80 sm:bg-white/85 sm:px-12 sm:py-11 sm:backdrop-blur-xl sm:backdrop-saturate-150 " +
          "sm:ring-1 sm:ring-slate-900/[0.04] " +
          "sm:shadow-[0_1px_2px_rgb(15_23_42/0.03),0_8px_24px_-12px_rgb(15_23_42/0.06),0_32px_72px_-36px_rgb(15_23_42/0.14)]"
        }
      >
        {/* Inner top highlight and brand accent */}
        <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 hidden h-[3px] bg-gradient-to-r from-brand-500 via-brand-600 to-brand-800 sm:block" />
        <span aria-hidden className="pointer-events-none absolute inset-x-8 top-[3px] hidden h-px bg-gradient-to-r from-transparent via-white to-transparent sm:block" />
        {children}
      </div>
    </motion.div>
  );
}
