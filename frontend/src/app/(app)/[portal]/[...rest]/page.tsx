import type { Metadata } from "next";
import { PortalNotFound } from "@/components/auth/PortalHome";

export const metadata: Metadata = { title: "Page not found" };

/** Anything else inside a portal. (Links without a portal are redirected by the portal layout first.) */
export default function Page() {
  return <PortalNotFound />;
}
