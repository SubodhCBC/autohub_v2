import type { Metadata } from "next";
import { RulesPage } from "@/components/pages/RulesPage";

export const metadata: Metadata = { title: "Business Rules" };

export default function Page() {
  return <RulesPage />;
}
