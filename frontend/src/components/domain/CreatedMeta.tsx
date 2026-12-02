import { CalendarDays, UserRound } from "lucide-react";
import { cn } from "@/lib/cn";
import { employeeIdOf, userName } from "@/domain/selectors";
import { dateTime, relative } from "@/lib/format";
import type { Database, Order } from "@/types/domain";

/**
 * "Created by · Created at" for an order — the same line on every order details page
 * (order page, Edit order, Generate invoice, Record payment, Clear payment).
 */
export function CreatedMeta({ db, order: o, className }: { db: Database; order: Order; className?: string }) {
  const id = employeeIdOf(db, o.ownerId);
  return (
    <p className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-ink-500", className)}>
      <span className="inline-flex items-center gap-1.5">
        <UserRound className="size-3.5 text-ink-400" />
        <span className="text-ink-400">Created by</span>
        <span className="font-medium text-ink-800">{userName(db, o.ownerId)}</span>
        {id && <span className="font-mono text-[11.5px] tracking-tight text-ink-400">{id}</span>}
      </span>
      <span className="inline-flex items-center gap-1.5" title={relative(o.createdAt)}>
        <CalendarDays className="size-3.5 text-ink-400" />
        <span className="text-ink-400">Created at</span>
        <span className="font-medium text-ink-800">{dateTime(o.createdAt)}</span>
      </span>
    </p>
  );
}
