import type { Metadata } from "next";
import { Suspense } from "react";
import { ClearPaymentPage } from "@/components/pages/ClearPaymentPage";

export const metadata: Metadata = { title: "Clear payment" };

/** Finance › Clear payment for one order, on its own page. */
export default function Page() {
  return (
    <Suspense>
      <ClearPaymentPage />
    </Suspense>
  );
}
