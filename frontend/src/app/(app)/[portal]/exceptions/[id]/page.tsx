import type { Metadata } from "next";
import { Suspense } from "react";
import { ResolveExceptionPage } from "@/components/pages/ResolveExceptionPage";

export const metadata: Metadata = { title: "Resolve exception" };

/** Exceptions › one exception in full, with its resolution note and confirmation. */
export default function Page() {
  return (
    <Suspense>
      <ResolveExceptionPage />
    </Suspense>
  );
}
