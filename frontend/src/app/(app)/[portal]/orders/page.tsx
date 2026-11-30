import type { Metadata } from "next";
import { Suspense } from "react";
import { OrdersPage } from "@/components/pages/OrdersPage";

export const metadata: Metadata = { title: "Orders" };

export default function Page() {
  return (
    <Suspense>
      <OrdersPage />
    </Suspense>
  );
}
