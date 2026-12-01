import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderDetailPage } from "@/components/pages/OrderDetailPage";

export const metadata: Metadata = { title: "Approvals" };

/** Work on one order from the approvals list: the order page with its step actions. */
export default function Page() {
  return (
    <Suspense>
      <OrderDetailPage mode="work" />
    </Suspense>
  );
}
