"use client";

import { motion, useReducedMotion } from "framer-motion";
import { LogoMark } from "@/components/layout/Logo";

const EASE = [0.22, 1, 0.36, 1] as const;

/** A thin route line with a light travelling along it — book → deliver. */
function RouteLine() {
  const reduce = useReducedMotion();
  return (
    <div className="relative mt-14 h-px w-[360px] max-w-full">
      <motion.div
        className="absolute inset-0 bg-gradient-to-r from-transparent via-white/20 to-transparent"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: 1.4, ease: EASE, delay: 0.5 }}
      />
      {/* Start and end points */}
      {["left-[12%]", "right-[12%]"].map((pos, i) => (
        <motion.span
          key={pos}
          className={`absolute top-1/2 ${pos} size-1.5 -translate-y-1/2 rounded-full ${i ? "bg-brand-400" : "bg-white/50"}`}
          initial={{ opacity: 0, scale: 0 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.5, delay: 1 + i * 0.15 }}
        />
      ))}
      {!reduce && (
        <motion.span
          className="absolute top-1/2 left-[12%] h-[3px] w-16 -translate-y-1/2 rounded-full bg-gradient-to-r from-transparent via-brand-400 to-white shadow-[0_0_12px_2px_rgb(226_111_114/0.6)]"
          initial={{ x: "-50%", opacity: 0 }}
          animate={{ x: ["-50%", "390%"], opacity: [0, 1, 1, 0] }}
          transition={{ duration: 3.2, ease: "easeInOut", repeat: Infinity, repeatDelay: 0.8, delay: 1.4, times: [0, 0.15, 0.85, 1] }}
        />
      )}
    </div>
  );
}

/** Left-hand brand panel of the sign-in screen (desktop only). */
export function BrandPanel() {
  return (
    <div className="relative hidden overflow-hidden bg-[#141b2b] lg:flex lg:w-1/2">
      {/* Depth: lit slate-navy base, gently darker towards the bottom */}
      <div className="absolute inset-0 bg-[radial-gradient(130%_90%_at_25%_0%,#2a3550_0%,#1a2236_45%,#111726_100%)]" />
      {/* Soft light behind the lock-up */}
      <div className="absolute top-1/2 left-1/2 size-[560px] -translate-x-1/2 -translate-y-[60%] rounded-full bg-slate-300/[0.07] blur-[110px]" />
      {/* Crimson glow */}
      <motion.div
        className="absolute -right-32 -bottom-56 size-[640px] rounded-full bg-brand-600/30 blur-[140px]"
        animate={{ opacity: [0.6, 0.9, 0.6] }}
        transition={{ duration: 10, repeat: Infinity, ease: "easeInOut" }}
      />
      {/* Fine grain-like dot texture for a premium finish */}
      <div
        className="absolute inset-0 opacity-[0.05] [mask-image:radial-gradient(70%_60%_at_50%_45%,black,transparent)]"
        style={{ backgroundImage: "radial-gradient(white 1px, transparent 1px)", backgroundSize: "22px 22px" }}
      />

      {/* Horizon light sweep */}
      <svg
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[34%] w-full"
        viewBox="0 0 800 400"
        preserveAspectRatio="none"
        aria-hidden
      >
        <defs>
          <linearGradient id="sweep" x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="0.45" stopColor="#e26f72" stopOpacity="0.3" />
            <stop offset="0.85" stopColor="#ffffff" stopOpacity="0.85" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0.55" />
          </linearGradient>
          <linearGradient id="sweep-fill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="#be2a2e" stopOpacity="0.12" />
            <stop offset="1" stopColor="#be2a2e" stopOpacity="0" />
          </linearGradient>
          <filter id="glow" x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>
        <path d="M120 400 C 360 270, 560 205, 800 168 L 800 400 Z" fill="url(#sweep-fill)" />
        {[6, 1.4].map((w) => (
          <motion.path
            key={w}
            d="M120 400 C 360 270, 560 205, 800 168"
            stroke="url(#sweep)"
            strokeWidth={w}
            fill="none"
            filter={w > 2 ? "url(#glow)" : undefined}
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 1.8, ease: EASE, delay: 0.2 }}
          />
        ))}
      </svg>

      {/* Lock-up */}
      <div className="relative flex flex-1 flex-col items-center justify-center px-12 pb-16">
        <motion.div
          className="flex items-center gap-7"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: EASE }}
        >
          <LogoMark className="size-[76px] rounded-[22px] shadow-2xl shadow-brand-600/30" />
          <span className="h-16 w-px bg-white/15" />
          <div>
            <p className="text-[19px] font-medium tracking-wide text-white/70">Autohub</p>
            <p className="mt-1 text-[30px] leading-tight font-bold tracking-tight text-white">Continuity Operations</p>
          </div>
        </motion.div>
        <RouteLine />
      </div>
    </div>
  );
}
