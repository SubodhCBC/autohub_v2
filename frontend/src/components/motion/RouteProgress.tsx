"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * Thin red progress bar along the top edge while the app moves to another page.
 * Starts on any in-app link click (or startRouteProgress() from usePortalRouter().push),
 * trickles towards 85% and sweeps to 100% when the pathname changes.
 */
const START = "autohub:route-start";

/** Call before a programmatic navigation so the bar shows straight away. */
export function startRouteProgress() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(START));
}

/** True for a plain left-click on a same-origin link to a different path. */
function isInternalNav(e: MouseEvent) {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return false;
  const url = new URL(a.href, window.location.href);
  return url.origin === window.location.origin && url.pathname !== window.location.pathname;
}

export function RouteProgress() {
  const pathname = usePathname();
  const [state, setState] = useState<{ p: number; on: boolean }>({ p: 0, on: false });
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const safety = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const running = useRef(false);

  useEffect(() => {
    const start = () => {
      if (running.current) return;
      running.current = true;
      clearInterval(timer.current);
      setState({ p: 0.08, on: true });
      // Trickle: big steps first, slowing as it approaches 85%.
      timer.current = setInterval(() => setState((s) => ({ ...s, p: s.p + (0.85 - s.p) * 0.12 })), 160);
      // Never hang if the path ends up unchanged (same-page link, cancelled navigation).
      clearTimeout(safety.current);
      safety.current = setTimeout(finish, 8000);
    };
    const onClick = (e: MouseEvent) => isInternalNav(e) && start();
    window.addEventListener(START, start);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener(START, start);
      document.removeEventListener("click", onClick);
      clearInterval(timer.current);
      clearTimeout(safety.current);
    };
  }, []);

  function finish() {
    if (!running.current) return;
    running.current = false;
    clearInterval(timer.current);
    clearTimeout(safety.current);
    setState({ p: 1, on: true });
    safety.current = setTimeout(() => setState({ p: 1, on: false }), 260);
  }

  // The new page has rendered: complete the bar.
  useEffect(finish, [pathname]);

  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2.5px]">
      <div
        className="h-full origin-left bg-gradient-to-r from-brand-500 via-brand-600 to-brand-500 shadow-[0_0_10px_rgb(229_39_26/0.7),0_0_4px_rgb(229_39_26/0.5)]"
        style={{
          transform: `scaleX(${state.p})`,
          opacity: state.on ? 1 : 0,
          transition: state.on
            ? "transform 220ms cubic-bezier(0.22,1,0.36,1), opacity 120ms linear"
            : "opacity 320ms ease 80ms",
        }}
      />
    </div>
  );
}
