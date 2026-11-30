import type { Metadata } from "next";
import { ReconciliationPage } from "@/components/pages/ReconciliationPage";

export const metadata: Metadata = { title: "Reconciliation" };

export default function Page() {
  return <ReconciliationPage />;
}
