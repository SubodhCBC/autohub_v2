import type { ReactNode } from "react";
import { BrandPanel } from "@/components/auth/BrandPanel";

/** Shared sign-in shell — the brand panel stays put while steps change. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-white">
      <BrandPanel />
      <main className="relative flex flex-1 flex-col overflow-hidden bg-white sm:bg-[#f5f6f9]">
        {/* Depth: soft crimson + cool light glows and a faint dot texture (tablet/desktop) */}
        <div aria-hidden className="pointer-events-none absolute inset-0 hidden sm:block">
          <div className="absolute -top-48 -right-40 size-[560px] rounded-full bg-brand-200/45 blur-[130px]" />
          <div className="absolute -bottom-56 -left-40 size-[520px] rounded-full bg-sky-100/70 blur-[130px]" />
          <div
            className="absolute inset-0 opacity-[0.05] [mask-image:radial-gradient(60%_55%_at_50%_50%,black,transparent)]"
            style={{ backgroundImage: "radial-gradient(#0f172a 1px, transparent 1px)", backgroundSize: "20px 20px" }}
          />
        </div>

        <div className="relative flex flex-1 items-center justify-center px-6 py-10 sm:px-10">
          <div
            className={
              "flex w-full justify-center sm:max-w-[536px] sm:rounded-[24px] sm:border sm:border-slate-200/80 sm:bg-white sm:px-12 sm:py-11 " +
              "sm:shadow-[0_1px_2px_rgb(15_23_42/0.03),0_4px_16px_-8px_rgb(15_23_42/0.06)]"
            }
          >
            {children}
          </div>
        </div>
        <footer className="relative pb-8 text-center text-xs text-ink-500">© 2026 Autohub</footer>
      </main>
    </div>
  );
}
