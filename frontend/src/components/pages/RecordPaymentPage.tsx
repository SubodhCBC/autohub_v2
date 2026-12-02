"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";
import { usePortalRouter } from "@/hooks/usePortal";

/**
 * Record payment no longer has its own page — it opens as one extra-large
 * window on the order (RecordPaymentModal). Old links land on the order.
 */
export function RecordPaymentPage() {
  const { id } = useParams<{ id: string }>();
  const router = usePortalRouter();
  useEffect(() => {
    router.replace(`/queue/${id}`);
  }, [id, router]);
  return null;
}
