import type { Metadata } from "next";
import { Suspense } from "react";
import { EditOrderPage } from "@/components/pages/EditOrderPage";

export const metadata: Metadata = { title: "Edit order" };

/** Edit an order — the same step-by-step page as Create order. */
export default function Page() {
  return (
    <Suspense>
      <EditOrderPage />
    </Suspense>
  );
}
