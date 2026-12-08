import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth/RegisterForm";

export const metadata: Metadata = { title: "Register with Autohub" };

/** Public: a buyer registering themselves, outside any portal. */
export default function RegisterPage() {
  return <RegisterForm />;
}
