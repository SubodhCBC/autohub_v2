"use client";

import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { BadgeCheck, CarFront, ClipboardList, Inbox, ReceiptText, ScrollText, ShieldCheck, Truck, UserPlus, Users, Wallet } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { CreateOrderButton } from "@/components/domain/CreateOrderChooser";
import { SampleDataButton } from "@/components/layout/DatasetSwitch";
import { buttonClasses } from "@/components/ui/FormControls";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { ROLE_LABELS, type Role } from "@/types/auth";
import type { SessionUser } from "@/types/auth";

type Hero = { icon: ReactNode; description: ReactNode; actions: ReactNode };

/** Day-one copy and first actions, per role. */
function heroFor(role: Role): Hero {
  const audit = (
    <Link href="/audit" className={buttonClasses("secondary", "lg")}>
      <ScrollText /> Audit trail
    </Link>
  );
  switch (role) {
    case "employee":
      return {
        icon: <CarFront />,
        description: "Your order pipeline is empty. Create your first vehicle order — one at a time or as a CSV bulk upload — and Autohub carries it through pricing, PO, payment and release.",
        actions: (
          <>
            <CreateOrderButton size="lg" className="shadow-brand" />
            <SampleDataButton />
          </>
        ),
      };
    case "finance":
      return {
        icon: <ReceiptText />,
        description: "Nothing has reached Finance yet. When an employee generates a PO it lands in your work queue, ready to invoice, record payment and clear.",
        actions: (
          <>
            <Link href="/queue" className={buttonClasses("primary", "lg", "shadow-brand")}>
              <Inbox /> Open my work queue
            </Link>
            <SampleDataButton />
            {audit}
          </>
        ),
      };
    case "checker":
      return {
        icon: <ShieldCheck />,
        description: "No clearance requests yet. Highest-risk vehicles come to you for a risk check before their PO, and for release clearance once payment is cleared.",
        actions: (
          <>
            <Link href="/approvals?group=pending" className={buttonClasses("primary", "lg", "shadow-brand")}>
              <BadgeCheck /> Open approvals
            </Link>
            <SampleDataButton />
            {audit}
          </>
        ),
      };
    default:
      return {
        icon: <Users />,
        description: "Your workspace has no orders yet. Invite your team and assign their roles — Employees create orders, Finance clears payments and Checkers sign off highest-risk vehicles.",
        actions: (
          <>
            <Link href="/users" className={buttonClasses("primary", "lg", "shadow-brand")}>
              <UserPlus /> Invite your team
            </Link>
            <SampleDataButton />
            {audit}
          </>
        ),
      };
  }
}

/** The Autohub lifecycle — the same stage names as the order page tabs, for every role. */
const STEPS: { stage: string; title: string; body: string; roles: Role[]; icon: ReactNode; tone: string }[] = [
  {
    stage: "Order",
    title: "Create the order",
    body: "Capture the buyer, vehicle and shipping details — one by one or by CSV upload.",
    roles: ["employee"],
    icon: <ClipboardList />,
    tone: "text-sky-600 ring-sky-200 bg-sky-50 [--dot:var(--color-sky-600)]",
  },
  {
    stage: "Pricing & PO",
    title: "Price it and send the PO",
    body: "Set the price breakdown and generate the PO. Highest-risk vehicles get a Checker risk check first.",
    roles: ["employee", "checker"],
    icon: <ShieldCheck />,
    tone: "text-amber-600 ring-amber-200 bg-amber-50 [--dot:var(--color-amber-600)]",
  },
  {
    stage: "Payment",
    title: "Invoice and clear payment",
    body: "Finance invoices the buyer, records the payment and clears it — the order moves on by itself.",
    roles: ["finance"],
    icon: <Wallet />,
    tone: "text-sage-600 ring-sage-200 bg-sage-50 [--dot:var(--color-sage-600)]",
  },
  {
    stage: "Release",
    title: "Release the vehicle",
    body: "Cleared orders are ready for release — highest-risk ones after the Checker's release clearance.",
    roles: ["employee", "checker"],
    icon: <Truck />,
    tone: "text-brand-600 ring-brand-200 bg-brand-50 [--dot:var(--color-brand-600)]",
  },
];

/**
 * Day-one dashboard (no orders yet): a welcome hero with the role's first
 * action, then "How Autohub works" — the shared lifecycle, with the stages the
 * viewer takes part in marked as theirs.
 */
export function WelcomePanel({ user }: { user: SessionUser }) {
  const hero = heroFor(user.role);
  const firstName = user.name.split(" ")[0];

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }} className="space-y-5">
      {/* Welcome hero */}
      <section className={cn(cardSurface, "isolate hover:translate-y-0")}>
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-40 bg-gradient-to-b from-brand-50 to-transparent" />
        <div className="flex flex-col items-center px-6 py-12 text-center sm:py-14">
          <span className="flex size-20 items-center justify-center rounded-full bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset [&_svg]:size-8">
            {hero.icon}
          </span>
          <h2 className="mt-6 font-display text-[26px] leading-tight font-bold tracking-[-0.03em] text-ink-900 sm:text-[28px]">
            Welcome to your Autohub workspace, {firstName}!
          </h2>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-500">{hero.description}</p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">{hero.actions}</div>
        </div>
      </section>

      {/* How Autohub works */}
      <section className={cn(cardSurface, "px-6 py-8 hover:translate-y-0")}>
        <div className="text-center">
          <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-ink-900">How Autohub works</h3>
          <span aria-hidden className="mx-auto mt-2 block h-0.5 w-8 rounded-full bg-brand-600" />
        </div>
        <ol className="relative mt-8 grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-4">
          {/* Dashed connector behind the step icons (wide screens only) */}
          <span aria-hidden className="absolute top-5 right-[12.5%] left-[12.5%] hidden border-t-2 border-dashed border-slate-200 lg:block" />
          {STEPS.map((s, i) => (
              <li key={s.stage} className="relative flex flex-col items-center text-center">
                <span className={cn("relative flex size-10 items-center justify-center rounded-full bg-white ring-2 ring-inset [&_svg]:size-[18px]", s.tone)}>
                  {s.icon}
                  <span className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full bg-[var(--dot)] text-[10.5px] font-bold text-white ring-2 ring-white">
                    {i + 1}
                  </span>
                </span>
                <p className="mt-3 text-[11px] font-semibold tracking-[0.08em] text-ink-400 uppercase">{s.stage}</p>
                <p className="mt-1 text-[14px] font-semibold text-ink-900">{s.title}</p>
                <p className="mt-1.5 max-w-[240px] text-[12.5px] leading-relaxed text-ink-500">{s.body}</p>
                <span className="mt-3 flex flex-wrap justify-center gap-1">
                  {s.roles.map((r) => (
                    <span
                      key={r}
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset",
                        r === user.role ? "bg-brand-50 text-brand-700 ring-brand-100" : "bg-slate-50 text-ink-500 ring-slate-200",
                      )}
                    >
                      {r === user.role ? "Your step" : ROLE_LABELS[r]}
                    </span>
                  ))}
                </span>
              </li>
          ))}
        </ol>
      </section>
    </motion.div>
  );
}
