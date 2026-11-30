"use client";

import type { ReactNode } from "react";
import type { SessionUser } from "@/types/auth";
import { Sidebar } from "./Sidebar";
import { SidebarProvider } from "./SidebarContext";
import { TopBar } from "./TopBar";
import { Toaster } from "@/components/ui/Toast";
import { LiveSync } from "./LiveSync";

type AppLayoutProps = {
  user?: SessionUser;
  children: ReactNode;
};

/** Signed-in app shell: dark collapsible sidebar + sticky glass header + scrollable content. */
export function AppLayout({ user, children }: AppLayoutProps) {
  return (
    <SidebarProvider>
      <div className="flex min-h-dvh bg-canvas">
        <Sidebar user={user} />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-7">
            <div className="mx-auto w-full max-w-[1600px]">{children}</div>
          </main>
        </div>
      </div>
      <Toaster />
      <LiveSync />
    </SidebarProvider>
  );
}
