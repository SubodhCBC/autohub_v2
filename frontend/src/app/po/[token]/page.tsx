import type { Metadata } from "next";
import { Suspense } from "react";
import { PoApproval } from "@/components/public/PoApproval";

export const metadata: Metadata = { title: "Purchase order approval" };

/** Customer PO approval — opened from the secure link Finance sends (no sign-in). */
export default function Page() {
  return (
    <Suspense>
      <PoApproval />
    </Suspense>
  );
}
