import type { Metadata } from "next";
import { Suspense } from "react";
import { NewOrderPage } from "@/components/pages/NewOrderPage";

export const metadata: Metadata = { title: "Bulk upload (CSV)" };

/** Bulk upload (CSV) — chosen from the Create order modal. */
export default function Page() {
  return (
    <Suspense>
      <NewOrderPage initialMode="bulk" />
    </Suspense>
  );
}
