"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { usePendingUser } from "@/store/session";
import { LoginForm } from "./LoginForm";
import { MfaForm } from "./MfaForm";
import { CustomerSignIn } from "./CustomerSignIn";

const EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Sign-in steps on one route: password, then the second step for who signed in — an
 * authenticator code for Autohub staff, or (for a buyer) choosing their own password in
 * place of the temporary one emailed with their order. Switching steps is instant (no page
 * load); the card glides to the new height while the content slides across.
 */
export function AuthFlow() {
  const pending = usePendingUser();
  const step = !pending ? "password" : pending.role === "customer" ? "customer" : "mfa";

  const innerRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | "auto">("auto");

  // Track content height so the card can animate between steps.
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    // offsetHeight includes the padding (contentRect does not).
    const ro = new ResizeObserver(() => setHeight(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <motion.div
      // Negative margin + padding keeps focus rings and the CTA glow from being clipped.
      className="-m-3 w-[calc(100%+1.5rem)] overflow-hidden"
      animate={{ height }}
      initial={false}
      transition={{ duration: 0.45, ease: EASE }}
    >
      <div ref={innerRef} className="flex justify-center p-3">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            className="flex w-full justify-center"
            initial={{ opacity: 0, x: step === "password" ? -28 : 28 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: step === "password" ? 28 : -28 }}
            transition={{ duration: 0.28, ease: EASE }}
          >
            {step === "mfa" ? <MfaForm /> : step === "customer" ? <CustomerSignIn /> : <LoginForm />}
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
