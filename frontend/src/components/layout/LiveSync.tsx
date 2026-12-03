"use client";

import { useEffect } from "react";
import { onRemoteChange } from "@/store/db";
import { markChanged } from "@/store/live";
import { useSession } from "@/store/session";
import { toast } from "@/components/ui/Toast";
import { userName, vehicleName } from "@/domain/selectors";
import { actionLabel } from "@/domain/workflow";
import { ROLE_LABELS } from "@/types/auth";
import type { Database } from "@/types/domain";

/** Most toasts shown for one burst of remote changes; the rest are summarised. */
const MAX_TOASTS = 2;

/**
 * Listens for changes made by other people (other open tabs / roles) and
 * surfaces them: a toast naming who did what, and a short row highlight on the
 * affected orders. Every screen already re-renders from the shared store; this
 * makes the change visible. Renders nothing.
 */
export function LiveSync() {
  const me = useSession();
  const myId = me?.id;

  useEffect(() => {
    return onRemoteChange((prev, next) => {
      const seen = new Set(prev.audit.map((e) => e.id));
      const fresh = next.audit.filter((e) => !seen.has(e.id));

      // Orders that moved: anything named in a new audit event or with a newer timestamp.
      const before = new Map(prev.orders.map((o) => [o.id, o.updatedAt]));
      const moved = new Set<string>(fresh.flatMap((e) => (e.orderId ? [e.orderId] : [])));
      next.orders.forEach((o) => {
        if (before.get(o.id) !== o.updatedAt) moved.add(o.id);
      });
      if (moved.size) markChanged([...moved]);

      const others = fresh.filter((e) => e.actorId !== myId);
      others.slice(0, MAX_TOASTS).forEach((e) => {
        const role = e.actorRole === "system" ? "System" : ROLE_LABELS[e.actorRole];
        toast.info(`${userName(next, e.actorId)} · ${actionLabel(e.action)}`, describe(next, e.orderId, role));
      });
      if (others.length > MAX_TOASTS) toast.info(`${others.length - MAX_TOASTS} more updates`, "Lists and statuses are already up to date.");
    });
  }, [myId]);

  return null;
}

function describe(db: Database, orderId: string | undefined, role: string) {
  const order = orderId ? db.orders.find((o) => o.id === orderId) : undefined;
  return order ? `${order.id} · ${vehicleName(order)} · ${role}` : role;
}
