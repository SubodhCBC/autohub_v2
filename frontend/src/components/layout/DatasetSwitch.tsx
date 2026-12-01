"use client";

import { useState } from "react";
import { Database, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { toast } from "@/components/ui/Toast";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/FormControls";
import { datasetOf, loadDataset, useDb, type Dataset } from "@/store/db";
import { useSession } from "@/store/session";

const OPTIONS = [
  { kind: "sample", label: "With data", icon: Database },
  { kind: "empty", label: "Without data", icon: Sparkles },
] as const;

/**
 * Page-header switch: load the workspace with sample orders, or start it empty
 * (day-one view). Shown to Employees for now. It switches the shared data for
 * everyone, so it asks first; the data being left is kept and comes back on
 * the next switch (store/db loadDataset).
 */
export function DatasetSwitch({ className }: { className?: string }) {
  const user = useSession();
  const db = useDb();
  const [pending, setPending] = useState<Dataset | null>(null);
  if (!db || user?.role !== "employee") return null;
  const current = datasetOf(db);
  const toEmpty = pending === "empty";

  function confirm() {
    if (!pending) return;
    loadDataset(pending);
    setPending(null);
    toast.success(
      toEmpty ? "Switched to without data" : "Switched to with data",
    );
  }

  return (
    <>
      <div
        role="radiogroup"
        aria-label="Workspace data"
        className={cn(
          "inline-flex h-9 items-center gap-0.5 rounded-xl bg-slate-100/80 p-0.5 ring-1 ring-slate-200/80 ring-inset",
          className,
        )}
      >
        {OPTIONS.map(({ kind, label, icon: Icon }) => {
          const on = current === kind;
          return (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => kind !== current && setPending(kind)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-xs font-bold whitespace-nowrap transition-all",
                on
                  ? "bg-white text-ink-900 shadow-[0_1px_3px_rgb(16_24_40/0.1)] ring-1 ring-slate-200 ring-inset"
                  : "text-ink-500 hover:text-ink-800",
              )}
            >
              <Icon
                className={cn(
                  "size-3.5",
                  on ? "text-brand-600" : "text-ink-400",
                )}
              />
              {label}
            </button>
          );
        })}
      </div>
      <Modal
        open={!!pending}
        onClose={() => setPending(null)}
        size="sm"
        icon={toEmpty ? <Sparkles /> : <Database />}
        title={toEmpty ? "Switch to without data?" : "Switch to with data?"}
        description={
          toEmpty
            ? "Everyone signed in will see an empty workspace. The current orders are kept and come back when you switch to With data."
            : "Everyone signed in will see the orders again. Anything added without data is kept and comes back when you switch to Without data."
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button onClick={confirm}>Switch</Button>
          </>
        }
      />
    </>
  );
}
