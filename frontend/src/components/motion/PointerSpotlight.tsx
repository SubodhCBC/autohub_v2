"use client";

import { useEffect } from "react";

/**
 * Feeds the pointer position into the card under it (--mx / --my), which the
 * `.card-surface` hover glow in globals.css follows. One listener for the whole app,
 * throttled to one write per frame; mouse / pen only.
 */
export function PointerSpotlight() {
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    let frame = 0;
    let last: PointerEvent | null = null;
    const write = () => {
      frame = 0;
      const e = last;
      const card = (e?.target as Element | null)?.closest?.(".card-surface") as HTMLElement | null;
      if (!e || !card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - r.left}px`);
      card.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    const onMove = (e: PointerEvent) => {
      last = e;
      if (!frame) frame = requestAnimationFrame(write);
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
