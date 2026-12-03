"use client";

import { useId } from "react";
import { motion } from "framer-motion";
import { Database, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { toast } from "@/components/ui/Toast";
import { Button } from "@/components/ui/FormControls";
import { datasetOf, loadDataset, useDb, type Dataset } from "@/store/db";
import { useSession } from "@/store/session";

/** Roles that get the with/without data switch. */
const SWITCH_ROLES: readonly string[] = ["admin", "employee", "checker", "finance"];
function canSwitchDataset(role?: string) {
  return !!role && SWITCH_ROLES.includes(role);
}

const OPTIONS = [
  { kind: "sample", label: "With data", icon: Database },
  { kind: "empty", label: "Without data", icon: Sparkles },
] as const;

/** Switch now (local first, then shared) and say so. */
function switchTo(kind: Dataset) {
  loadDataset(kind);
  toast.success(kind === "empty" ? "Switched to without data" : "Switched to with data");
}

/**
 * Page-header switch: the workspace with sample orders, or empty (day-one
 * view). Shown to Admins, Employees, Checkers and Finance. It switches at once — the side being left
 * is parked and comes back as it was on the next switch (store/db loadDataset).
 */
export function DatasetSwitch({ className }: { className?: string }) {
  const user = useSession();
  const db = useDb();
  const id = useId();
  if (!db || !canSwitchDataset(user?.role)) return null;
  const current = datasetOf(db);

  return (
    <div
      role="radiogroup"
      aria-label="Workspace data"
      className={cn("relative inline-flex h-9 items-center gap-0.5 rounded-xl bg-slate-100/80 p-0.5 ring-1 ring-slate-200/80 select-none ring-inset", className)}
    >
      {OPTIONS.map(({ kind, label, icon: Icon }) => {
        const on = current === kind;
        return (
          <button
            key={kind}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => !on && switchTo(kind)}
            className={cn(
              "relative inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 text-xs font-bold whitespace-nowrap transition-colors duration-200 outline-none focus-visible:ring-2 focus-visible:ring-brand-300",
              on ? "text-ink-900" : "cursor-pointer text-ink-500 hover:text-ink-800",
            )}
          >
            {/* One white pill that slides to the selected side */}
            {on && (
              <motion.span
                layoutId={`dataset-pill-${id}`}
                transition={{ type: "spring", stiffness: 500, damping: 38 }}
                className="absolute inset-0 rounded-[10px] bg-white shadow-[0_1px_3px_rgb(16_24_40/0.1)] ring-1 ring-slate-200 ring-inset"
              />
            )}
            <Icon className={cn("relative size-3.5 transition-colors duration-200", on ? "text-brand-600" : "text-ink-400")} />
            <span className="relative">{label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** "View sample data" for day-one empty states: the same switch as one button (Admin, Employee, Checker and Finance). */
export function SampleDataButton({ size = "lg", className }: { size?: "sm" | "md" | "lg"; className?: string }) {
  const user = useSession();
  const db = useDb();
  if (!db || !canSwitchDataset(user?.role) || datasetOf(db) === "sample") return null;
  return (
    <Button variant="secondary" size={size} leftIcon={<Database />} onClick={() => switchTo("sample")} className={className}>
      View sample data
    </Button>
  );
}
