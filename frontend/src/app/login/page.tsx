import type { Metadata } from "next";
import { AuthFlow } from "@/components/auth/AuthFlow";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return <AuthFlow />;
}
