import { Suspense, type ReactNode } from "react";
import { PortalGuard } from "@/components/auth/PortalGuard";
import { PORTALS } from "@/lib/portal";

/** One portal per role: /admin, /employee, /finance, /checker. */
export function generateStaticParams() {
  return PORTALS.map((portal) => ({ portal }));
}

export default function PortalLayout({ children }: { children: ReactNode }) {
  // The guard reads the URL's portal (runtime data), so it streams in inside Suspense.
  return (
    <Suspense fallback={null}>
      <PortalGuard>{children}</PortalGuard>
    </Suspense>
  );
}
