import type { Metadata } from "next";
import { Suspense } from "react";
import { ExceptionsPage } from "@/components/pages/ExceptionsPage";

export const metadata: Metadata = { title: "Exceptions" };

export default function Page() {
  return (
    <Suspense>
      <ExceptionsPage />
    </Suspense>
  );
}
