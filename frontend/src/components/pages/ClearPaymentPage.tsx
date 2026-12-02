"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";
import { usePortalRouter } from "@/hooks/usePortal";

/**
 * Clear payment no longer has its own page — it opens as one window on the
 * order (ClearPaymentModal), and a payment paid in full is cleared right in
 * Record payment. Old links land on the order.
 */
export function ClearPaymentPage() {
  const { id } = useParams<{ id: string }>();
  const router = usePortalRouter();
  useEffect(() => {
    router.replace(`/queue/${id}`);
  }, [id, router]);
  return null;
}
