import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderDetailPage } from "@/components/pages/OrderDetailPage";

export const metadata: Metadata = { title: "My work queue" };

/** Work on one order from the work queue: the order page with its step actions. */
export default function Page() {
  return (
    <Suspense>
      <OrderDetailPage mode="work" />
    </Suspense>
  );
}
