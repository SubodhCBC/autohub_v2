"use client";

import { useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowRight, FilePlus2, FileSpreadsheet, PencilLine, Plus } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { Modal } from "@/components/ui/Modal";
import { buttonClasses, type ButtonSize, type ButtonVariant } from "@/components/ui/FormControls";
import { useWorkspace } from "@/hooks/useWorkspace";
import { can } from "@/domain/permissions";
import { cn } from "@/lib/cn";

/**
 * "Create order" button. It opens a chooser — one order by form, or many by CSV —
 * and each choice opens its own page (/orders/new or /orders/import). A role that
 * can't bulk upload has only the form, so the button goes straight there.
 */
export function CreateOrderButton({ variant = "primary", size = "md", className }: { variant?: ButtonVariant; size?: ButtonSize; className?: string }) {
  const { db, user } = useWorkspace();
  const [open, setOpen] = useState(false);
  if (!user || !can(user.role, "orders.capture")) return null;

  const label = (
    <>
      <Plus /> Create order
    </>
  );
  if (!can(user.role, "orders.import"))
    return (
      <Link href="/orders/new" className={buttonClasses(variant, size, className)}>
        {label}
      </Link>
    );

  const importOff = db?.settings.integrations.file_import === "disabled";
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={buttonClasses(variant, size, className)} aria-haspopup="dialog">
        {label}
      </button>
      <Modal open={open} onClose={() => setOpen(false)} size="lg" icon={<FilePlus2 />} title="Create order">
        <h3 className="mb-5 text-center text-[17px] font-semibold tracking-[-0.015em] text-ink-900">Choose how to add orders</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <ChoiceCard
            index={0}
            href="/orders/new"
            onPick={() => setOpen(false)}
            icon={<PencilLine />}
            title="Create order"
            subtitle="One order, step by step"
          />
          <ChoiceCard
            index={1}
            href="/orders/import"
            onPick={() => setOpen(false)}
            icon={<FileSpreadsheet />}
            title="Bulk upload (CSV)"
            subtitle="Many orders from one file"
            note={importOff ? "CSV intake is switched off by an admin" : undefined}
          />
        </div>
      </Modal>
    </>
  );
}

function ChoiceCard({ index, href, onPick, icon, title, subtitle, note }: { index: number; href: string; onPick: () => void; icon: ReactNode; title: string; subtitle: string; note?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, delay: 0.05 + 0.06 * index }}>
      <Link
        href={href}
        onClick={onPick}
        className={cn(
          "group relative flex h-full flex-col items-center overflow-hidden rounded-2xl border border-slate-200 bg-white px-6 pt-8 pb-6 text-center",
          "transition-all duration-300 ease-spring",
          "hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-[0_18px_36px_-16px_rgb(229_39_26/0.35)]",
          "focus-visible:shadow-focus focus-visible:outline-none",
        )}
      >
        <span className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-brand-50/0 to-transparent transition-colors duration-500 group-hover:from-brand-50/80" aria-hidden />
        <span className="relative flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-brand transition-transform duration-300 ease-spring group-hover:scale-105 [&_svg]:size-6">
          {icon}
        </span>
        <h3 className="relative mt-5 text-[16px] font-semibold tracking-[-0.015em] text-ink-900">{title}</h3>
        <p className="relative mt-1 text-[13px] text-ink-500">{subtitle}</p>
        {note && <p className="relative mt-3 rounded-lg bg-amber-50 px-2.5 py-1 text-[12px] text-amber-800 ring-1 ring-amber-100 ring-inset">{note}</p>}
        <span className="relative mt-5 flex size-8 items-center justify-center rounded-full bg-slate-100 text-ink-500 transition-colors duration-300 group-hover:bg-brand-600 group-hover:text-white">
          <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" />
        </span>
      </Link>
    </motion.div>
  );
}
