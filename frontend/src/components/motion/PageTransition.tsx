"use client";

import { motion } from "framer-motion";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { fadeUp } from "@/lib/motion";

/**
 * Fade-and-rise entry for the main content on every route change. Keyed on the
 * pathname (not search params), so filters and tabs don't replay it. A Next.js
 * template.tsx can't do this here: templates only remount when their own segment
 * changes, not on navigation between sibling pages inside a portal.
 */
export function PageTransition({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <motion.div key={pathname} initial={fadeUp.initial} animate={fadeUp.animate} transition={fadeUp.transition}>
      {children}
    </motion.div>
  );
}
