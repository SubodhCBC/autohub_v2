import type { Metadata } from "next";
import { Suspense } from "react";
import { GenerateInvoicePage } from "@/components/pages/GenerateInvoicePage";

export const metadata: Metadata = { title: "Generate invoice" };

/** Finance › Generate invoice for one order, on its own page. */
export default function Page() {
  return (
    <Suspense>
      <GenerateInvoicePage />
    </Suspense>
  );
}
