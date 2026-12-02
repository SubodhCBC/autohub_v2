import type { Metadata } from "next";
import { Suspense } from "react";
import { NewOrderPage } from "@/components/pages/NewOrderPage";

export const metadata: Metadata = { title: "Create order" };

/** Create order form — chosen from the Create order modal. */
export default function Page() {
  return (
    <Suspense>
      <NewOrderPage />
    </Suspense>
  );
}
