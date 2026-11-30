import type { Metadata } from "next";
import { Suspense } from "react";
import { ActivateForm } from "@/components/auth/ActivateForm";

export const metadata: Metadata = { title: "Activate your account" };

export default function ActivatePage() {
  return (
    <Suspense>
      <ActivateForm />
    </Suspense>
  );
}
