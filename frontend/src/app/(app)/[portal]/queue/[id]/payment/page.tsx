import type { Metadata } from "next";
import { Suspense } from "react";
import { RecordPaymentPage } from "@/components/pages/RecordPaymentPage";

export const metadata: Metadata = { title: "Record payment" };

/** Finance › Record payment for one order, on its own page. */
export default function Page() {
  return (
    <Suspense>
      <RecordPaymentPage />
    </Suspense>
  );
}
