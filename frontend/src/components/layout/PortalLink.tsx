"use client";

import Link from "next/link";
import type { ComponentProps } from "react";
import { usePortalHref } from "@/hooks/usePortal";

/**
 * Drop-in for next/link inside the signed-in app: in-app paths are written
 * without a portal ("/orders/AH-1") and resolve to the viewer's portal
 * ("/employee/orders/AH-1"). Public paths (/login) and external links pass through.
 */
export default function PortalLink({ href, ...props }: ComponentProps<typeof Link>) {
  const to = usePortalHref();
  return <Link href={typeof href === "string" ? to(href) : href} {...props} />;
}
