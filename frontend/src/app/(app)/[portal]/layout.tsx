import { Suspense, type ReactNode } from "react";
import { PortalGuard } from "@/components/auth/PortalGuard";
import { PageTransition } from "@/components/motion/PageTransition";
import { PORTALS } from "@/lib/portal";

/** One portal per role: /admin, /employee, /finance, /checker. */
export function generateStaticParams() {
  return PORTALS.map((portal) => ({ portal }));
}

export default function PortalLayout({ children }: { children: ReactNode }) {
  // The guard and the page transition read the URL (runtime data), so they stream in inside Suspense.
  return (
    <Suspense fallback={null}>
      <PortalGuard>
        <PageTransition>{children}</PageTransition>
      </PortalGuard>
    </Suspense>
  );
}
