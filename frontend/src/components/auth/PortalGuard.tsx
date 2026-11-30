"use client";

import { useEffect, type ReactNode } from "react";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useSession } from "@/store/session";
import { isPortal, stripPortal } from "@/lib/portal";
import { canOpen } from "@/domain/permissions";
import { NoAccess } from "@/components/pages/NoAccess";

/**
 * Keeps each user inside their own portal (/admin, /employee, /finance, /checker).
 * - Another role's portal (an employee opening /admin/orders) → same page in their portal.
 * - Old or bare links without a portal (/orders/AH-1) → prefixed with the viewer's portal.
 * - A page the role has no permission for (domain/permissions) → "No access".
 * Once the session is known, nothing renders until the URL matches the signed-in role, so no
 * screen flashes for the wrong role (AuthGate's loader covers the screen before that).
 */
export function PortalGuard({ children }: { children: ReactNode }) {
  const { portal } = useParams<{ portal: string }>();
  const pathname = usePathname();
  const session = useSession();
  const router = useRouter();
  const role = session?.role;
  const matches = !!role && portal === role;

  useEffect(() => {
    if (!role || portal === role) return;
    const rest = isPortal(portal) ? stripPortal(pathname) : pathname;
    router.replace(`/${role}${rest === "/" ? "/dashboard" : rest}${window.location.search}`);
  }, [role, portal, pathname, router]);

  // Session not known yet (prerender / hydration): render the page like AuthGate does —
  // its loader covers the screen — so Next.js keeps the segment in the prerendered shell.
  if (session === undefined) return children;
  if (!matches) return null;
  // Same rule as the menu: a page outside the role's permissions shows "No access", even by direct URL.
  if (!canOpen(role, stripPortal(pathname))) return <NoAccess />;
  return children;
}
