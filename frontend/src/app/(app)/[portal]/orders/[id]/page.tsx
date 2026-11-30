import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderDetailPage } from "@/components/pages/OrderDetailPage";

export const metadata: Metadata = { title: "Order" };

export default function Page() {
  return (
    <Suspense>
      <OrderDetailPage />
    </Suspense>
  );
}
