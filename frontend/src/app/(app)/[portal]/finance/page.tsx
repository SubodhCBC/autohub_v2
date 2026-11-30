import type { Metadata } from "next";
import { FinancePage } from "@/components/pages/FinancePage";

export const metadata: Metadata = { title: "Invoices & Payments" };

export default function Page() {
  return <FinancePage />;
}
