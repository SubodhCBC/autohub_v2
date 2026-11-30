import type { Metadata } from "next";
import { Suspense } from "react";
import { NewOrderPage } from "@/components/pages/NewOrderPage";

export const metadata: Metadata = { title: "Bulk upload (CSV)" };

/** Same page as /orders/new, opened on Bulk upload (CSV). */
export default function Page() {
  return (
    <Suspense>
      <NewOrderPage initialMode="bulk" />
    </Suspense>
  );
}
