"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { setPendingUser, setSession, useSession } from "@/store/session";
import { useDb } from "@/store/db";

/**
 * Wraps the signed-in area. The page is always rendered (Next.js needs the
 * segment in the prerendered shell for instant navigation); until the session
 * is confirmed a full-screen loader covers it, and signed-out users are sent
 * to /login.
 */
export function AuthGate({ children }: { children: ReactNode }) {
  const session = useSession();
  const db = useDb();
  const router = useRouter();
  const suspended = !!session && db?.users.find((u) => u.id === session.id)?.status === "suspended";

  // Access withdrawn by an administrator → end the session.
  useEffect(() => {
    if (suspended) setSession(null);
  }, [suspended]);

  // Role / name / title changed by an administrator → apply to the open session.
  const record = session ? db?.users.find((u) => u.id === session.id) : undefined;
  const stale = !!record && !!session && (record.role !== session.role || record.name !== session.name || record.title !== session.title);
  useEffect(() => {
    if (stale && record) setSession({ id: record.id, name: record.name, email: record.email, role: record.role, title: record.title });
  }, [stale, record]);

  useEffect(() => {
    if (session === null) router.replace("/login");
    if (session) setPendingUser(null);
  }, [session, router]);

  return (
    <>
      <AppLayout user={session ?? undefined}>{children}</AppLayout>
      {!session && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-canvas" aria-busy="true">
          <LoaderCircle className="size-6 animate-spin text-brand-600" aria-label="Loading" />
        </div>
      )}
    </>
  );
}
