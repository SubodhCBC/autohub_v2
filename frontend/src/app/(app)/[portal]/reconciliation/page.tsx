import type { Metadata } from "next";
import { Suspense } from "react";
import { ReconciliationPage } from "@/components/pages/ReconciliationPage";

export const metadata: Metadata = { title: "Reconciliation" };

/** Reads `?q=` (opened from an order), so it streams in Suspense. */
export default function Page() {
  return (
    <Suspense>
      <ReconciliationPage />
    </Suspense>
  );
}
