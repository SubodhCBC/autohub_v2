import type { Metadata } from "next";
import { Suspense } from "react";
import { InvoiceDetailPage } from "@/components/pages/InvoiceDetailPage";

export const metadata: Metadata = { title: "Invoices & payments" };

/** One PO / invoice from Invoices & payments: amounts, payments and payment activity (read-only). */
export default function Page() {
  return (
    <Suspense>
      <InvoiceDetailPage />
    </Suspense>
  );
}
