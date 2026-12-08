"use client";

import { motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Banknote, CarFront, Lock, Mail, Phone, ReceiptText, Ship, ShieldCheck, Truck, UserRound } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { buttonClasses } from "@/components/ui/FormControls";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { EASE } from "@/lib/motion";
import { CUSTOMER_STEPS } from "@/domain/customers";
import { LifecycleSection, type LifecycleStage } from "./LifecycleSection";
import type { SessionUser } from "@/types/auth";

/**
 * Customer portal, day one: the buyer has an account but Autohub hasn't placed an order for
 * them yet (or they've just registered). The other portals get WelcomePanel; this is the same
 * welcome written from the other side of the counter — a buyer doesn't run a queue, they wait
 * for a car, so it answers their questions instead of ours: is anything wrong, what happens
 * next, when do I pay, and who do I ask.
 *
 * The milestones are CUSTOMER_STEPS (domain/customers), the same five the portal shows on a
 * real order — so what they learn here is what they'll see later.
 */

/**
 * The buyer's five milestones (CUSTOMER_STEPS), as lifecycle stages. Same colours as the staff
 * lifecycle so one Autohub journey is being told, just from the other end: what it means for the
 * person waiting for the car, and what they have to do (only one stage asks anything of them).
 */
const JOURNEY: LifecycleStage[] = [
  {
    key: "received",
    eyebrow: CUSTOMER_STEPS[0],
    title: "We book your vehicle",
    short: "Nothing for you to do",
    body: "Autohub books your vehicle and starts the paperwork. It appears here the moment the order is placed.",
    icon: <CarFront />,
    tone: "text-sky-600 ring-sky-200 bg-sky-50",
    dot: "bg-sky-500",
    stroke: "var(--color-sky-400)",
    tags: [{ key: "a", label: "Autohub" }],
    aside: { label: "With", value: "Autohub" },
  },
  {
    key: "invoice",
    eyebrow: CUSTOMER_STEPS[1],
    title: "Your invoice arrives",
    short: "Emailed, and shown here",
    body: "We raise your invoice from the agreed price and email it to you. You'll also find it on the order itself.",
    icon: <ReceiptText />,
    tone: "text-amber-600 ring-amber-200 bg-amber-50",
    dot: "bg-amber-500",
    stroke: "var(--color-amber-400)",
    tags: [{ key: "a", label: "Autohub" }],
    aside: { label: "With", value: "Autohub" },
  },
  {
    key: "payment",
    eyebrow: CUSTOMER_STEPS[2],
    title: "You pay in full",
    short: "The one step that's yours",
    body: "Pay the invoice in full, quoting the reference on it. Your order shows the amount and the due date until it's settled.",
    icon: <Banknote />,
    tone: "text-sage-600 ring-sage-200 bg-sage-50",
    dot: "bg-sage-500",
    stroke: "var(--color-sage-500)",
    tags: [{ key: "you", label: "Your part", mine: true }],
    aside: { label: "With", value: "You" },
    mine: true,
  },
  {
    key: "checks",
    eyebrow: CUSTOMER_STEPS[3],
    title: "We complete the checks",
    short: "Compliance and clearance",
    body: "Once your payment is in, we finish the compliance and release checks on the vehicle. No action needed from you.",
    icon: <ShieldCheck />,
    tone: "text-violet-600 ring-violet-200 bg-violet-50",
    dot: "bg-violet-500",
    stroke: "var(--color-violet-500)",
    tags: [{ key: "a", label: "Autohub" }],
    aside: { label: "With", value: "Autohub" },
  },
  {
    key: "released",
    eyebrow: CUSTOMER_STEPS[4],
    title: "Your vehicle is released",
    short: "To your delivery address",
    body: "The vehicle is released to the delivery address on your account, and the export certificate follows it.",
    icon: <Truck />,
    tone: "text-brand-600 ring-brand-200 bg-brand-50",
    dot: "bg-brand-500",
    stroke: "var(--color-brand-500)",
    tags: [{ key: "a", label: "Autohub" }],
    aside: { label: "Delivered", value: "To you" },
  },
];

const FIRST_STEPS = [
  { title: "Check your details", text: "Make sure your company and delivery address are right before a vehicle ships.", href: "/profile" },
  { title: "Set a password you'll remember", text: "Replace the temporary one we emailed you.", href: "/profile#security" },
  { title: "Watch for your first order", text: "It appears under My orders as soon as Autohub places it.", href: "/orders" },
];

export function CustomerWelcome({ user }: { user: SessionUser }) {
  const reduce = useReducedMotion();
  const firstName = user.name.split(" ")[0];

  return (
    <div className="space-y-5">
      {/* Welcome hero — greeting and actions on the left, first steps on the right */}
      <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="relative px-6 py-8 sm:px-9 sm:py-10">
            <div aria-hidden className="pointer-events-none absolute -top-20 -left-16 size-72 rounded-full bg-brand-500/[0.06] blur-3xl" />
            <div className="relative">
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-2.5 py-1 text-[11.5px] font-semibold text-ink-600 shadow-[0_1px_2px_rgb(16_24_40/0.05)] ring-1 ring-slate-200 ring-inset">
                <span className="flex size-5 items-center justify-center rounded-full bg-brand-50 text-brand-600 [&_svg]:size-3">
                  <UserRound />
                </span>
                Customer portal
              </span>
              <h2 className="mt-5 font-display text-[28px] leading-[1.15] font-bold tracking-[-0.03em] text-balance text-ink-900 sm:text-[32px]">
                Welcome to Autohub, <span className="text-brand-600">{firstName}</span>
              </h2>
              <p className="mt-3 max-w-xl text-[14.5px] leading-relaxed text-pretty text-ink-500">
                Your account for <span className="font-medium text-ink-700">{user.title}</span> is open. Nothing is on its way yet — your vehicles appear here the moment Autohub places an
                order for you, and you can follow each one from the shipping line to your door.
              </p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <Link href="/orders" className={buttonClasses("primary", "lg", "group h-12 gap-3 rounded-xl pr-5 pl-2.5 text-[14.5px] shadow-[0_10px_24px_-10px_rgb(159_28_19/0.7)] hover:-translate-y-px active:translate-y-0")}>
                  <span className="flex size-8 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/20 ring-inset [&_svg]:size-4">
                    <CarFront />
                  </span>
                  See my orders
                  <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
                </Link>
                <Link href="/profile" className={buttonClasses("secondary", "lg", "h-12 rounded-xl px-5 text-[14px] hover:-translate-y-px active:translate-y-0")}>
                  Check my details
                </Link>
              </div>
              <p className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-ink-400">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="size-3.5" /> Your orders only
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Ship className="size-3.5" /> Live shipping updates
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5" /> Secure sign-in
                </span>
              </p>
            </div>
          </div>

          {/* Your first steps */}
          <div className="relative overflow-hidden border-t border-slate-100 bg-[#f6f7f9] px-6 py-8 sm:px-9 lg:border-t-0 lg:border-l">
            <p className="relative text-[10.5px] font-semibold tracking-[0.14em] text-ink-400 uppercase">Getting started</p>
            <p className="relative mt-1 text-[16px] font-semibold tracking-[-0.01em] text-ink-900">Your first steps</p>
            <ol className="relative mt-5 space-y-3">
              {FIRST_STEPS.map((s, i) => (
                <motion.li key={s.title} initial={reduce ? false : { opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, delay: 0.08 + i * 0.08, ease: EASE }}>
                  <Link
                    href={s.href}
                    className="group flex items-center gap-3.5 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_8px_20px_-10px_rgb(16_24_40/0.18)]"
                  >
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-50 text-[12px] font-bold text-ink-700 ring-1 ring-slate-200 ring-inset tabular-nums transition-colors group-hover:bg-brand-50 group-hover:text-brand-600 group-hover:ring-brand-200">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-semibold text-ink-900 group-hover:text-brand-700">{s.title}</p>
                      <p className="text-[12.5px] leading-snug text-ink-500">{s.text}</p>
                    </div>
                    <ArrowRight className="size-4 shrink-0 text-ink-300 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-brand-600" />
                  </Link>
                </motion.li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* The same wave the staff portals use — told as what happens to the buyer's vehicle. */}
      <LifecycleSection
        id="customer-journey"
        eyebrow="From the yard to your door"
        title="What happens to your vehicle"
        hint={
          <>
            <span className="sm:hidden">Tap any stage</span>
            <span className="hidden sm:inline">Click any stage to see what it means</span>
          </>
        }
        note={
          <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-500">
            <span className="size-2 rounded-full bg-brand-500" /> You pay at stage 3
          </span>
        }
        stages={JOURNEY}
      />

      {/* Who to ask */}
      <section className={cn(cardSurface, "flex flex-col gap-3 px-6 py-5 hover:translate-y-0 sm:flex-row sm:items-center sm:justify-between sm:px-9")}>
        <div>
          <p className="text-[13.5px] font-semibold text-ink-900">Something not right?</p>
          <p className="text-[12.5px] text-ink-500">Our Customer Services team can change your delivery address or chase an order.</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[12.5px] font-medium text-ink-700">
          <span className="inline-flex items-center gap-1.5">
            <Phone className="size-3.5 text-brand-600" /> 09 411 7425
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Mail className="size-3.5 text-brand-600" /> customerservices@autohub.co.nz
          </span>
        </div>
      </section>
    </div>
  );
}
