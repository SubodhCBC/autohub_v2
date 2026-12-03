import { CircleDollarSign, Clock3, FilePen, FilePlus2, Hourglass, PackageCheck, PencilLine, ReceiptText, Truck, type LucideIcon } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { exceptionContext, STAGE_LABEL, type ExceptionContext } from "@/domain/exceptionContext";
import type { Database, ExceptionStage, OrderException } from "@/types/domain";

/** Same icons as the sidebar's queue groups. */
const STAGE_ICON: Record<ExceptionStage, LucideIcon> = {
  create: FilePen,
  po: FilePlus2,
  invoice: ReceiptText,
  payment: Clock3,
  paid: CircleDollarSign,
  checker: Hourglass,
  ready: PackageCheck,
  released: Truck,
};

/** Where an exception came from — the order's stage when raised — as a small chip, e.g. [⏱ Awaiting payment]. */
export function StageChip({ stage, muted, className }: { stage?: ExceptionStage; muted?: boolean; className?: string }) {
  if (!stage) return null;
  const Icon = STAGE_ICON[stage];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12px] font-medium ring-1 ring-inset",
        muted ? "bg-white text-ink-500 ring-slate-200" : "bg-indigo-50 text-indigo-700 ring-indigo-100",
        className,
      )}
    >
      <Icon className="size-3.5" />
      {STAGE_LABEL[stage]}
    </span>
  );
}

/** Compact related-field chips for list rows: "Chassis no. · Make · +2". */
export function FieldChips({ ctx, max = 3, className }: { ctx: ExceptionContext; max?: number; className?: string }) {
  if (!ctx.fields.length) return null;
  const shown = ctx.fields.slice(0, max);
  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      {shown.map((f) => (
        <span key={f.key} className="rounded-md bg-slate-100 px-1.5 py-px text-[11px] font-medium text-ink-600" title={`${f.step} › ${f.group}`}>
          {f.label}
        </span>
      ))}
      {ctx.fields.length > max && <span className="text-[11px] text-ink-400">+{ctx.fields.length - max}</span>}
    </span>
  );
}

/**
 * The Create order fields an exception is about, grouped as on the form (Vehicle › Identification),
 * each with the order's current value — read live, so it always matches the order. `editHref(stepIndex)`
 * adds an "Edit" link that opens Edit order at that step.
 */
export function RelatedFields({ ctx, editHref }: { ctx: ExceptionContext; editHref?: (stepIndex: number) => string }) {
  if (!ctx.groups.length) return null;
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
      {ctx.groups.map((g, gi) => {
        // A group alone on its row (the only one, or the last of an odd number) takes the full width,
        // with its fields side by side.
        const full = gi === ctx.groups.length - 1 && ctx.groups.length % 2 === 1;
        const cols = full && g.fields.length > 1;
        return (
        <div key={g.title} className={cn("rounded-xl border border-slate-200 bg-white", full && "md:col-span-2")}>
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-3.5 py-2.5">
            <p className="text-[12.5px] font-semibold text-ink-900">
              <span className="text-ink-400">{g.step} › </span>
              {g.title.split(" › ")[1]}
            </p>
            {editHref && (
              <Link href={editHref(g.stepIndex)} className="inline-flex items-center gap-1 rounded-md px-1.5 text-[12px] font-medium text-brand-600 hover:text-brand-700">
                <PencilLine className="size-3.5" /> Edit
              </Link>
            )}
          </div>
          <dl className={cn(cols ? "grid grid-cols-1 md:grid-cols-2 md:gap-x-6 [&>div]:border-b [&>div]:border-slate-100 md:[&>div:nth-last-child(-n+2):nth-child(odd)]:border-b-0 [&>div:last-child]:border-b-0" : "divide-y divide-slate-100")}>
            {g.fields.map((f) => (
              <div key={f.key} className="flex items-baseline justify-between gap-3 px-3.5 py-2 text-[13px]">
                <dt className="shrink-0 text-ink-500">{f.label}</dt>
                <dd className={cn("min-w-0 truncate text-right font-medium", f.value ? "text-ink-900" : "text-red-600", f.key === "vin" && "font-mono text-[12.5px]")}>
                  {f.value || "Empty"}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        );
      })}
    </div>
  );
}

/** One compact line for exception lists: where it came from, and the Create order fields it's about (if any). */
export function ExceptionMeta({ db, exception, className }: { db: Database; exception: OrderException; className?: string }) {
  const ctx = exceptionContext(db, exception);
  if (!ctx) return null;
  return (
    <div className={cn("flex flex-wrap items-center gap-1.5", className)}>
      <StageChip stage={ctx.stage} className="py-px text-[11px]" />
      <FieldChips ctx={ctx} />
    </div>
  );
}
