"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/store/session";
import { portalHref } from "@/lib/portal";
import { startRouteProgress } from "@/components/motion/RouteProgress";
import type { Role } from "@/types/auth"; 

/**
 * The viewer's portal. PortalGuard keeps the URL's portal equal to the signed-in
 * role, so the session is the source — reading the URL here (useParams) would make
 * the shared header/sidebar block prerendering.
 */
export function usePortal(): Role | undefined {
  return useSession()?.role;
}

/** `to("/orders/AH-1")` → "/employee/orders/AH-1" for the current portal. */
export function usePortalHref() {
  const portal = usePortal();
  return useMemo(() => (path: string) => portalHref(path, portal), [portal]);
}

/** `useRouter()` whose push / replace / prefetch stay inside the current portal. */
export function usePortalRouter() {
  const router = useRouter();
  const portal = usePortal();
  return useMemo(
    () => ({
      ...router,
      push: (href: string, options?: Parameters<typeof router.push>[1]) => {
        startRouteProgress();
        router.push(portalHref(href, portal), options);
      },
      replace: (href: string, options?: Parameters<typeof router.replace>[1]) => router.replace(portalHref(href, portal), options),
      prefetch: (href: string, options?: Parameters<typeof router.prefetch>[1]) => router.prefetch(portalHref(href, portal), options),
    }),
    [router, portal],
  );
}
