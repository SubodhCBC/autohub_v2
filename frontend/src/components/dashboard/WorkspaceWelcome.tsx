"use client";

import { motion } from "framer-motion";
import { ArrowRight, BadgeCheck, ClipboardCheck, FilePlus2, FileUp, Plus, Truck } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { buttonClasses } from "@/components/ui/FormControls";

const STEPS = [
  { icon: FilePlus2, title: "Capture", text: "Add the vehicle, voyage and customer" },
  { icon: ClipboardCheck, title: "Validate & price", text: "Check documents, build the charges" },
  { icon: BadgeCheck, title: "Release", text: "Request sign-off once payment clears" },
  { icon: Truck, title: "Deliver", text: "Issue delivery to the transporter" },
];

/**
 * Day-one dashboard hero for an Employee: the workspace has no orders yet, so
 * the page leads with the first action and the path every order takes.
 */
export function WorkspaceWelcome({ canImport }: { canImport: boolean }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="relative isolate overflow-hidden rounded-2xl bg-gradient-to-br from-[#16274a] via-[#122140] to-[#0b1628] text-white shadow-[0_20px_45px_-24px_rgb(11_22_40/0.75)] ring-1 ring-[#24385d] ring-inset"
    >
      {/* Red hairline, glows and a faint grid */}
      <span aria-hidden className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-brand-600 via-brand-500/60 to-transparent" />
      <span aria-hidden className="pointer-events-none absolute -top-24 -right-16 -z-10 size-72 rounded-full bg-brand-600/25 blur-3xl" />
      <span aria-hidden className="pointer-events-none absolute -bottom-28 left-1/4 -z-10 size-72 rounded-full bg-sky-500/10 blur-3xl" />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 opacity-[0.07] [background-image:linear-gradient(to_right,white_1px,transparent_1px),linear-gradient(to_bottom,white_1px,transparent_1px)] [background-size:36px_36px] [mask-image:radial-gradient(ellipse_70%_80%_at_80%_20%,black,transparent)]"
      />

      <div className="grid gap-8 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:items-center lg:gap-10">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full bg-white/[0.07] px-3 py-1 text-[12px] font-medium text-[#c3cde0] ring-1 ring-white/10 ring-inset">
            <span className="relative flex size-1.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-sage-400 opacity-70" />
              <span className="relative inline-flex size-1.5 rounded-full bg-sage-400" />
            </span>
            Workspace ready
          </span>
          <h3 className="mt-4 text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] sm:text-[30px]">Start with your first order</h3>
          <p className="mt-3 max-w-md text-[14px] leading-relaxed text-[#a9b5cc]">
            Capture a vehicle import and Autohub takes it from there — queues, checks, approvals and the audit trail fill in as the order moves.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-2.5">
            <Link href="/orders/new" className={buttonClasses("primary", "md", "shadow-[0_10px_24px_-10px_rgb(229_39_26/0.8)]")}>
              <Plus /> Create order
            </Link>
            {canImport && (
              <Link
                href="/orders/import"
                className="inline-flex h-9 items-center gap-2 rounded-xl bg-white/[0.08] px-4 text-xs font-bold text-white ring-1 ring-white/15 transition-colors ring-inset hover:bg-white/[0.14] [&_svg]:size-4"
              >
                <FileUp /> Bulk upload CSV
              </Link>
            )}
          </div>
        </div>

        {/* The path every order takes */}
        <ol className="relative grid gap-3 sm:grid-cols-2">
          {STEPS.map((s, i) => {
            const first = i === 0;
            return (
              <motion.li
                key={s.title}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, delay: 0.15 + i * 0.08 }}
                className={cn(
                  "group relative flex gap-3 rounded-xl p-3.5 ring-1 ring-inset",
                  first ? "bg-white/[0.09] ring-white/20" : "bg-white/[0.035] ring-white/[0.07]",
                )}
              >
                <span
                  className={cn(
                    "flex size-9 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4",
                    first
                      ? "bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-[0_8px_18px_-8px_rgb(229_39_26/0.9)]"
                      : "bg-white/[0.06] text-[#8fa0bf] ring-1 ring-white/10 ring-inset",
                  )}
                >
                  <s.icon />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold text-[#6f82a6] tabular-nums">0{i + 1}</span>
                    <span className={cn("text-[13.5px] font-semibold", first ? "text-white" : "text-[#d5dcea]")}>{s.title}</span>
                    {first && (
                      <span className="rounded-full bg-brand-600 px-1.5 py-px text-[10px] font-semibold tracking-wide text-white uppercase">Start here</span>
                    )}
                  </span>
                  <span className="mt-0.5 block text-[12.5px] leading-snug text-[#8c9bb8]">{s.text}</span>
                </span>
                {i % 2 === 0 && (
                  <ArrowRight aria-hidden className="absolute top-1/2 -right-[11px] z-10 hidden size-3.5 -translate-y-1/2 text-[#4a5f88] sm:block" />
                )}
              </motion.li>
            );
          })}
        </ol>
      </div>
    </motion.section>
  );
}
