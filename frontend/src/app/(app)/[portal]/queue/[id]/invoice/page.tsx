import type { Metadata } from "next";
import { Suspense } from "react";
import { ActionGate } from "@/components/auth/ActionGate";
import { GenerateInvoicePage } from "@/components/pages/GenerateInvoicePage";

export const metadata: Metadata = { title: "Generate invoice" };

/** Finance › Generate invoice for one order, on its own page (Finance only). */
export default function Page() {
  return (
    <Suspense>
      <ActionGate action="generate_invoice">
        <GenerateInvoicePage />
      </ActionGate>
    </Suspense>
  );
}
