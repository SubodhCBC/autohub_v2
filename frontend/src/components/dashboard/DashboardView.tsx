"use client";

import { useDb } from "@/store/db";
import { useSession } from "@/store/session";
import { AdminDashboard } from "./AdminDashboard";
import { RoleDashboard } from "./RoleDashboard";

/** Picks the dashboard for the signed-in role. Every role reads the same shared data. */
export function DashboardView() {
  const user = useSession();
  const db = useDb();
  if (!user || !db) return null;

  if (user.role === "admin") return <AdminDashboard user={user} db={db} />;
  return <RoleDashboard user={user} db={db} />;
}
