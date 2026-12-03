"use client";

import { motion, useReducedMotion } from "framer-motion";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { fadeUp } from "@/lib/motion";

/** How long after a route change newly mounted cards still join the entry cascade. */
const SCAN_MS = 1200;
/** Gap between cards that enter together, and the cap so long pages don't lag. */
const STAGGER_MS = 55;
const MAX_STAGGER = 8;

/**
 * Cards (`.card-surface`, i.e. every cardSurface) cascade in when a page opens, and
 * cards further down reveal lazily as they scroll into view. Only top-level cards
 * animate; nested ones ride along. Uses the `translate` property, so it never
 * fights framer's `transform`.
 */
function useCardReveal(root: RefObject<HTMLElement | null>, key: string, off: boolean) {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || off || typeof IntersectionObserver === "undefined") return;
    const seen = new WeakSet<Element>();
    const pending = new Set<HTMLElement>();

    const reveal = (card: HTMLElement, i: number) => {
      pending.delete(card);
      card.removeAttribute("data-reveal");
      card.animate(
        [
          { opacity: 0, translate: "0 14px", scale: "0.985" },
          { opacity: 1, translate: "0 0", scale: "1" },
        ],
        { duration: 560, delay: Math.min(i, MAX_STAGGER) * STAGGER_MS, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "backwards" },
      );
    };

    const io = new IntersectionObserver(
      (entries) => {
        let i = 0;
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          io.unobserve(e.target);
          reveal(e.target as HTMLElement, i++);
        }
      },
      { rootMargin: "0px 0px -4% 0px" },
    );

    const scan = () => {
      el.querySelectorAll<HTMLElement>(".card-surface").forEach((card) => {
        if (seen.has(card)) return;
        seen.add(card);
        if (card.parentElement?.closest(".card-surface")) return;
        card.setAttribute("data-reveal", "");
        pending.add(card);
        io.observe(card);
      });
    };

    scan();
    const mo = new MutationObserver(scan);
    mo.observe(el, { childList: true, subtree: true });
    const stopScan = setTimeout(() => mo.disconnect(), SCAN_MS);

    return () => {
      clearTimeout(stopScan);
      mo.disconnect();
      io.disconnect();
      // Never leave anything hidden behind.
      pending.forEach((c) => c.removeAttribute("data-reveal"));
    };
  }, [root, key, off]);
}

/**
 * Fade-and-rise entry for the main content on every route change, plus the card
 * cascade above. Keyed on the pathname (not search params), so filters and tabs
 * don't replay it. A Next.js template.tsx can't do this here: templates only remount
 * when their own segment changes, not on navigation between sibling pages inside a portal.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  useCardReveal(ref, pathname, !!reduce);
  return (
    <motion.div ref={ref} key={pathname} initial={fadeUp.initial} animate={fadeUp.animate} transition={fadeUp.transition}>
      {children}
    </motion.div>
  );
}
