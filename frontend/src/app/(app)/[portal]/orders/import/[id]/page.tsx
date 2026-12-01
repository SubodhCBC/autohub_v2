import type { Metadata } from "next";
import { Suspense } from "react";
import { ImportResultPage } from "@/components/pages/ImportOrdersPage";

export const metadata: Metadata = { title: "Upload result" };

/** One bulk upload's result: the rows to fix and the orders it created. */
export default function Page() {
  return (
    <Suspense>
      <ImportResultPage />
    </Suspense>
  );
}
