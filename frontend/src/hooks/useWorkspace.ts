"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { WorkflowError, type ActionId } from "@/domain/workflow";
import { dispatch, useDb } from "@/store/db";
import { useSession } from "@/store/session";
import { toast } from "@/components/ui/Toast"; 

/** Signed-in user as a workflow actor + a safe action runner with feedback. */
export function useActor() {
  const user = useSession();
  const actor = useMemo(() => (user ? { id: user.id, role: user.role } : null), [user]);

  function run(action: ActionId, orderId: string, payload?: Parameters<typeof dispatch>[3], success?: string) {
    if (!actor) return false;
    try {
      dispatch(actor, action, orderId, payload);
      if (success) toast.success(success, orderId);
      return true;
    } catch (e) {
      toast.error("Action not allowed", e instanceof WorkflowError ? e.message : "Please try again.");
      return false;
    }
  }

  return { user, actor, run };
}

/** Every table shows at most this many rows per page. */
export const MAX_PAGE_SIZE = 10;

/** Client-side pagination over an in-memory list (never more than MAX_PAGE_SIZE rows a page). */
export function usePaged<T>(rows: readonly T[], initialSize = MAX_PAGE_SIZE) {
  const [page, setPage] = useState(1);
  const [size, setPageSize] = useState(Math.min(initialSize, MAX_PAGE_SIZE));
  const pageSize = Math.min(size, MAX_PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(page, pageCount);
  return {
    page: current,
    pageSize,
    total: rows.length,
    items: rows.slice((current - 1) * pageSize, current * pageSize),
    setPage,
    setPageSize: (n: number) => {
      setPageSize(Math.min(n, MAX_PAGE_SIZE));
      setPage(1);
    },
  };
}

/** Everything a workspace page needs: shared data, signed-in user and the action runner. */
export function useWorkspace() {
  const db = useDb();
  const { user, actor, run } = useActor();
  return { db, user, actor, run };
}

/* Shared minute clock — keeps "x ago" labels and time windows pure during render. */
let clock = typeof window === "undefined" ? 0 : Date.now();
const clockListeners = new Set<() => void>();
if (typeof window !== "undefined") {
  setInterval(() => {
    clock = Date.now();
    clockListeners.forEach((l) => l());
  }, 60_000);
}
function subscribeClock(l: () => void) {
  clockListeners.add(l);
  return () => clockListeners.delete(l);
}

/** Current time (updates every minute). */
export function useNow() {
  return useSyncExternalStore(subscribeClock, () => clock, () => 0);
}
