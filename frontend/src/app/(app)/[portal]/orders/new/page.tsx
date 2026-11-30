import type { Metadata } from "next";
import { Suspense } from "react";
import { NewOrderPage } from "@/components/pages/NewOrderPage";

export const metadata: Metadata = { title: "Create order" };

/** Choice screen; `?type=manual` opens the form (reads the URL, so it streams in Suspense). */
export default function Page() {
  return (
    <Suspense>
      <NewOrderPage />
    </Suspense>
  );
}
