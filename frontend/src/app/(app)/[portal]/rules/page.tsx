import type { Metadata } from "next";
import { RulesPage } from "@/components/pages/RulesPage";

export const metadata: Metadata = { title: "Business rules" };

export default function Page() {
  return <RulesPage />;
}
