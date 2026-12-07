"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useDb } from "@/store/db";
import { fadeUp } from "@/lib/motion";
import { useSession } from "@/store/session";
import { AdminDashboard } from "./AdminDashboard";
import { RoleDashboard } from "./RoleDashboard";
import { EmployeeDashboard } from "./EmployeeDashboard";
import { WelcomePanel } from "./WelcomePanel";
import { CustomerDashboard } from "./CustomerDashboard";

/** Picks the dashboard for the signed-in role. Every role reads the same shared data. */
export function DashboardView() {
  const user = useSession();
  const db = useDb();
  if (!user || !db) return null;

  // The buyer's dashboard is their own orders — it has its own empty state, so it comes first.
  if (user.role === "customer") return <CustomerDashboard user={user} db={db} />;

  // Day one (no orders yet): every role gets the welcome panel instead of empty tiles.
  const welcome = db.orders.length === 0;
  const view = welcome ? (
    <WelcomePanel user={user} />
  ) : user.role === "admin" ? (
    <AdminDashboard user={user} db={db} />
  ) : user.role === "employee" ? (
    <EmployeeDashboard user={user} db={db} />
  ) : (
    <RoleDashboard user={user} db={db} />
  );

  // The route transition covers first entry; this only animates the welcome ⇄ data swap.
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={welcome ? "welcome" : "data"} {...fadeUp} exit={{ opacity: 0, transition: { duration: 0.15 } }}>
        {view}
      </motion.div>
    </AnimatePresence>
  );
}
