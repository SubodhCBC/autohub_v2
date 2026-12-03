import type { ReactNode } from "react";
import { BrandPanel } from "@/components/auth/BrandPanel";
import { LoginBackdrop, LoginCard } from "@/components/auth/LoginStage";

/** Shared sign-in shell — the brand panel stays put while steps change. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-white">
      <BrandPanel />
      <main className="relative flex flex-1 flex-col overflow-hidden bg-white">
        <LoginBackdrop />

        <div className="relative flex flex-1 items-center justify-center px-6 py-10 sm:px-10">
          <LoginCard>{children}</LoginCard>
        </div>
        <footer className="relative pb-8 text-center text-xs text-ink-400">Copyright 2026 AUTOHUB All Rights Reserved</footer>
      </main>
    </div>
  );
}
