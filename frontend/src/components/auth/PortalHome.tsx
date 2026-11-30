"use client";

import { useEffect } from "react";
import { useParams, useRouter } from "next/navigation";
import { CircleHelp } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { isPortal, portalHome } from "@/lib/portal";

/** `/employee` → `/employee/dashboard`. */
export function PortalHome() {
  const { portal } = useParams<{ portal: string }>();
  const router = useRouter();
  useEffect(() => {
    if (isPortal(portal)) router.replace(portalHome(portal));
  }, [portal, router]);
  return null;
}

/** Unknown page inside a portal. */
export function PortalNotFound() {
  return (
    <Card>
      <EmptyState
        icon={<CircleHelp />}
        title="Page not found"
        description="This page doesn't exist in your workspace."
        action={
          <Link href="/dashboard" className="text-sm font-medium text-brand-600 hover:text-brand-700">
            Back to dashboard
          </Link>
        }
      />
    </Card>
  );
}
