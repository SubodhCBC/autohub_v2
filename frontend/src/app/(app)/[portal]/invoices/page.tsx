import type { Metadata } from "next";
import { FinancePage } from "@/components/pages/FinancePage";

export const metadata: Metadata = { title: "Invoices & payments" };

export default function Page() {
  return <FinancePage />;
}
