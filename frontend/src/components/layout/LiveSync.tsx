"use client";

import { useEffect, useState } from "react";
import { onRemoteChange } from "@/store/db";
import { markChanged, useLastRemoteAt } from "@/store/live";
import { useSession } from "@/store/session";
import { toast } from "@/components/ui/Toast";
import { userName, vehicleName } from "@/domain/selectors";
import { actionLabel } from "@/domain/workflow";
import { cn } from "@/lib/cn";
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

/** Header pill: shows the workspace is live, and pulses when an update arrives. */
export function LiveIndicator({ className }: { className?: string }) {
  const last = useLastRemoteAt();
  const [freshFor, setFreshFor] = useState(0);
  // Pulse for a few seconds after each update from another session.
  useEffect(() => {
    if (!last) return;
    const show = setTimeout(() => setFreshFor(last), 0);
    const hide = setTimeout(() => setFreshFor(0), 4000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [last]);
  const fresh = freshFor > 0;

  return (
    <span
      title="Synced live with other open sessions"
      className={cn(
        "inline-flex h-8 items-center gap-2 rounded-full border bg-white px-3 text-[12px] text-ink-600 shadow-[0_2px_8px_rgba(0,0,0,0.03)] transition-colors duration-500",
        fresh ? "border-sage-200 bg-sage-50 text-sage-700" : "border-slate-200",
        className,
      )}
    >
      <span className="relative flex size-2">
        <span className={cn("absolute inline-flex size-full rounded-full bg-sage-500 opacity-60", fresh ? "animate-ping" : "hidden")} />
        <span className="relative inline-flex size-2 rounded-full bg-sage-500" />
      </span>
      {fresh ? "Updated just now" : "Live"}
    </span>
  );
}
