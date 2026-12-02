"use client";

import { useDb } from "@/store/db";
import { useSession } from "@/store/session";
import { AdminDashboard } from "./AdminDashboard";
import { RoleDashboard } from "./RoleDashboard";
import { EmployeeDashboard } from "./EmployeeDashboard";
import { WelcomePanel } from "./WelcomePanel";

/** Picks the dashboard for the signed-in role. Every role reads the same shared data. */
export function DashboardView() {
  const user = useSession();
  const db = useDb();
  if (!user || !db) return null;

  // Day one (no orders yet): every role gets the welcome panel instead of empty tiles.
  if (db.orders.length === 0) return <WelcomePanel user={user} />;

  if (user.role === "admin") return <AdminDashboard user={user} db={db} />;
  if (user.role === "employee") return <EmployeeDashboard user={user} db={db} />;
  return <RoleDashboard user={user} db={db} />;
}
