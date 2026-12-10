import type { Metadata } from "next";
import { Suspense } from "react";
import { BulkImagesPage } from "@/components/pages/BulkImagesPage";

export const metadata: Metadata = { title: "Bulk upload images" };

/** Dedicated standalone page for bulk vehicle image uploads and missing-photo tracking. */
export default function Page() {
  return (
    <Suspense>
      <BulkImagesPage />
    </Suspense>
  );
}
