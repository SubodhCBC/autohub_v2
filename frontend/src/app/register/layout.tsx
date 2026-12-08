import type { ReactNode } from "react";
import { Logo } from "@/components/layout/Logo";
import { LoginBackdrop } from "@/components/auth/LoginStage";

/**
 * Registration shell — the same stage as the sign-in screen (ivory backdrop, drifting routes,
 * the brand mark), but a wide column: the importer registration form is five steps of real
 * fields and needs the room the sign-in card doesn't have.
 */
export default function RegisterLayout({ children }: { children: ReactNode }) {
  return (
    <main className="relative flex min-h-dvh flex-col overflow-hidden bg-white">
      <LoginBackdrop />

      <div className="relative flex flex-1 flex-col items-center px-4 py-8 sm:px-8 sm:py-12">
        <header className="mb-7 w-full max-w-[960px]">
          <Logo size={26} caption="Customer registration" />
        </header>
        <div className="w-full max-w-[960px]">{children}</div>
      </div>

      <footer className="relative pb-8 text-center text-xs text-ink-400">Copyright 2026 AUTOHUB All Rights Reserved</footer>
    </main>
  );
}
