"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, BadgeCheck, CarFront, ClipboardList, Inbox, Lock, ReceiptText, ScrollText, ShieldCheck, Sparkles, Truck, UserPlus, Users, Wallet } from "lucide-react";
import { EASE } from "@/lib/motion";
import Link from "@/components/layout/PortalLink";
import { CreateOrderButton } from "@/components/domain/CreateOrderChooser";
import { SampleDataButton } from "@/components/layout/DatasetSwitch";
import { buttonClasses } from "@/components/ui/FormControls";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { ROLE_LABELS, type Role } from "@/types/auth";
import type { SessionUser } from "@/types/auth";


/** The welcome hero's main action: taller, a glass icon tile, a trailing arrow that nudges on hover. */
const HERO_PRIMARY =
  "group h-12 gap-3 rounded-xl pr-5 pl-2.5 text-[14.5px] shadow-[0_10px_24px_-10px_rgb(159_28_19/0.7)] hover:-translate-y-px hover:shadow-[0_14px_30px_-10px_rgb(159_28_19/0.75)] active:translate-y-0";
/** The secondary action (View sample data), the same height. */
const HERO_SECONDARY =
  "h-12 rounded-xl px-5 text-[14px] shadow-[0_1px_2px_rgb(16_24_40/0.06)] hover:-translate-y-px hover:shadow-[0_8px_18px_-10px_rgb(16_24_40/0.25)] active:translate-y-0";

function PrimaryAction({ href, icon, label }: { href: string; icon: ReactNode; label: string }) {
  return (
    <Link href={href} className={buttonClasses("primary", "lg", HERO_PRIMARY)}>
      <span className="flex size-8 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/20 ring-inset [&_svg]:size-4">{icon}</span>
      {label}
      <ArrowRight className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" />
    </Link>
  );
}

type Hero = { icon: ReactNode; description: ReactNode; actions: ReactNode };

/** Day-one copy and first actions, per role. */
function heroFor(role: Role): Hero {
  const sample = <SampleDataButton className={HERO_SECONDARY} />;
  switch (role) {
    case "employee":
      return {
        icon: <CarFront />,
        description: "Your order pipeline is empty. Create your first vehicle order — one at a time or as a CSV bulk upload — and Autohub carries it through pricing, PO, payment and release.",
        actions: (
          <>
            <CreateOrderButton size="lg" className={cn(HERO_PRIMARY, "px-6")} />
            {sample}
          </>
        ),
      };
    case "finance":
      return {
        icon: <ReceiptText />,
        description: "Nothing has reached Finance yet. When an employee generates a PO it lands in your work queue, ready to invoice, record payment and clear.",
        actions: (
          <>
            <PrimaryAction href="/queue" icon={<Inbox />} label="Open my work queue" />
            {sample}
          </>
        ),
      };
    case "checker":
      return {
        icon: <ShieldCheck />,
        description: "No clearance requests yet. Highest-risk vehicles come to you for a risk check before their PO, and for release clearance once payment is cleared.",
        actions: (
          <>
            <PrimaryAction href="/approvals?group=pending" icon={<BadgeCheck />} label="Open approvals" />
            {sample}
          </>
        ),
      };
    default:
      return {
        icon: <Users />,
        description: "Your workspace has no orders yet. Invite your team and assign their roles — Employees create orders, Finance clears payments and Checkers sign off highest-risk vehicles.",
        actions: (
          <>
            <PrimaryAction href="/users" icon={<UserPlus />} label="Invite your team" />
            {sample}
          </>
        ),
      };
  }
}

/** The Autohub lifecycle — the same stage names as the order page tabs, for every role. */
const STEPS: { stage: string; title: string; body: string; short: string; bar: string; dot: string; roles: Role[]; icon: ReactNode; tone: string }[] = [
  {
    stage: "Order",
    short: "Buyer, vehicle & shipping",
    bar: "bg-sky-400",
    dot: "bg-sky-500",
    title: "Create the order",
    body: "Capture the buyer, vehicle and shipping details — one by one or by CSV upload.",
    roles: ["employee"],
    icon: <ClipboardList />,
    tone: "text-sky-600 ring-sky-200 bg-sky-50 [--dot:var(--color-sky-600)]",
  },
  {
    stage: "Pricing & PO",
    short: "Risk check for highest-risk",
    bar: "bg-amber-400",
    dot: "bg-amber-500",
    title: "Price it and send the PO",
    body: "Set the price breakdown and generate the PO. Highest-risk vehicles get a Checker risk check first.",
    roles: ["employee", "checker"],
    icon: <ShieldCheck />,
    tone: "text-amber-600 ring-amber-200 bg-amber-50 [--dot:var(--color-amber-600)]",
  },
  {
    stage: "Payment",
    short: "Paid in full, in one go",
    bar: "bg-sage-500",
    dot: "bg-sage-500",
    title: "Invoice and clear payment",
    body: "Finance invoices the buyer, records the payment and clears it — the order moves on by itself.",
    roles: ["finance"],
    icon: <Wallet />,
    tone: "text-sage-600 ring-sage-200 bg-sage-50 [--dot:var(--color-sage-600)]",
  },
  {
    stage: "Release",
    short: "After clearance",
    bar: "bg-brand-500",
    dot: "bg-brand-500",
    title: "Release the vehicle",
    body: "Cleared orders are ready for release — highest-risk ones after the Checker's release clearance.",
    roles: ["employee", "checker"],
    icon: <Truck />,
    tone: "text-brand-600 ring-brand-200 bg-brand-50 [--dot:var(--color-brand-600)]",
  },
];

/** Day-one first steps, per role — what to do to get going. */
const FIRST_STEPS: Record<Role, { title: string; text: string; href?: string }[]> = {
  admin: [
    { title: "Invite your team", text: "Add Employees, Finance and Checkers by email.", href: "/users" },
    { title: "Check roles and access", text: "Each role sees only its own work and audit trail.", href: "/audit" },
    { title: "Explore with sample data", text: "Load a full set of orders to see every stage." },
  ],
  employee: [
    { title: "Create your first order", text: "Buyer, vehicle and shipping — one by one or by CSV.", href: "/orders/new" },
    { title: "Price it and generate the PO", text: "The PO goes straight to Finance.", href: "/queue?group=po" },
    { title: "Release the vehicle", text: "Once Finance has cleared the payment.", href: "/queue?group=ready" },
  ],
  finance: [
    { title: "Generate the invoice", text: "Raised from the employee's PO and emailed to the buyer.", href: "/queue?group=invoice" },
    { title: "Record the payment in full", text: "Confirm the funds and record it — that clears it and updates the ledger.", href: "/queue?group=payment" },
    { title: "Keep payment queries moving", text: "Resolve anything Finance owns so a payment isn't held up.", href: "/exceptions" },
  ],
  checker: [
    { title: "Risk-check highest-risk orders", text: "Approve before the PO is generated.", href: "/approvals?group=pending" },
    { title: "Give release clearance", text: "Every order needs your sign-off once its payment is in.", href: "/approvals?group=pending" },
    { title: "Raise an exception if needed", text: "It goes back to the employee to fix.", href: "/exceptions" },
  ],
  customer: [
    { title: "Follow your orders", text: "Every vehicle placed for you, with where it has got to.", href: "/orders" },
    { title: "Open an order", text: "The vehicle, the shipping and the stage it is at.", href: "/orders" },
    { title: "Keep your account safe", text: "Change the password you were emailed.", href: "/profile" },
  ],
};

/**
 * Day-one dashboard (no orders yet), the same for every portal: a split welcome hero — greeting,
 * the role's first actions and a "Your first steps" checklist — then "How Autohub works", the shared
 * lifecycle as interactive step nodes with the viewer's own stages highlighted.
 */
export function WelcomePanel({ user }: { user: SessionUser }) {
  const hero = heroFor(user.role);
  const firstName = user.name.split(" ")[0];
  const steps = FIRST_STEPS[user.role] ?? FIRST_STEPS.admin;
  const reduce = useReducedMotion();
  const defaultStage = Math.max(0, STEPS.findIndex((s) => s.roles.includes(user.role)));
  const [selectedStage, setSelectedStage] = useState(defaultStage);
  const activeStep = STEPS[selectedStage] ?? STEPS[0];

  return (
    <div className="space-y-5">
      {/* Welcome hero — greeting and actions on the left, first steps on the right */}
      <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div className="relative px-6 py-8 sm:px-9 sm:py-10">
            {/* Soft ambient glow + fine dot texture */}
            <div
              aria-hidden
              className="pointer-events-none absolute -top-20 -left-16 size-72 rounded-full bg-brand-500/[0.06] blur-3xl"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 opacity-40 [mask-image:radial-gradient(70%_80%_at_0%_0%,black,transparent)]"
              style={{ backgroundImage: "radial-gradient(rgb(15 23 42 / 0.10) 1px, transparent 1px)", backgroundSize: "16px 16px" }}
            />
            <div className="relative">
              <span className="inline-flex items-center gap-2 rounded-full bg-white px-2.5 py-1 text-[11.5px] font-semibold text-ink-600 shadow-[0_1px_2px_rgb(16_24_40/0.05)] ring-1 ring-slate-200 ring-inset">
                <span className="flex size-5 items-center justify-center rounded-full bg-brand-50 text-brand-600 [&_svg]:size-3">{hero.icon}</span>
                {ROLE_LABELS[user.role]} portal
              </span>
              <h2 className="mt-5 font-display text-[28px] leading-[1.15] font-bold tracking-[-0.03em] text-balance text-ink-900 sm:text-[32px]">
                Welcome to Autohub, <span className="text-brand-600">{firstName}</span>
              </h2>
              <p className="mt-3 max-w-xl text-[14.5px] leading-relaxed text-pretty text-ink-500">{hero.description}</p>
              <div className="mt-7 flex flex-wrap items-center gap-3">{hero.actions}</div>
              <p className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-ink-400">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="size-3.5" /> Secure workspace
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ScrollText className="size-3.5" /> Every action audited
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="size-3.5" /> MFA sign-in
                </span>
              </p>
            </div>
          </div>

          {/* Your first steps */}
          <div className="relative overflow-hidden border-t border-slate-100 bg-[#f6f7f9] px-6 py-8 sm:px-9 lg:border-t-0 lg:border-l">
            <BrandMark className="-right-10 -bottom-14 w-56" />
            <p className="relative text-[10.5px] font-semibold tracking-[0.14em] text-ink-400 uppercase">Getting started</p>
            <p className="relative mt-1 text-[16px] font-semibold tracking-[-0.01em] text-ink-900">Your first steps</p>
            <ol className="relative mt-5 space-y-3">
              {steps.map((s, i) => {
                const cardClass =
                  "group flex items-center gap-3.5 rounded-xl border border-slate-200/80 bg-white px-4 py-3 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-[0_8px_20px_-10px_rgb(16_24_40/0.18)]";
                const inner = (
                  <>
                    <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-50 text-[12px] font-bold text-ink-700 ring-1 ring-slate-200 ring-inset tabular-nums transition-colors group-hover:bg-brand-50 group-hover:text-brand-600 group-hover:ring-brand-200">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13.5px] font-semibold text-ink-900 group-hover:text-brand-700">{s.title}</p>
                      <p className="text-[12.5px] leading-snug text-ink-500">{s.text}</p>
                    </div>
                    {s.href && <ArrowRight className="size-4 shrink-0 text-ink-300 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-brand-600" />}
                  </>
                );
                return (
                  <motion.li
                    key={s.title}
                    initial={reduce ? false : { opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.35, delay: 0.08 + i * 0.08, ease: EASE }}
                  >
                    {s.href ? (
                      <Link href={s.href} className={cardClass}>
                        {inner}
                      </Link>
                    ) : (
                      <div className={cardClass}>{inner}</div>
                    )}
                  </motion.li>
                );
              })}
            </ol>
          </div>
        </div>
      </section>

      {/* How Autohub works */}
      <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 px-6 py-5 sm:px-9">
          <div>
            <p className="text-[10.5px] font-semibold tracking-[0.14em] text-ink-400 uppercase">The order lifecycle</p>
            <h3 className="mt-1 text-[17px] font-semibold tracking-[-0.015em] text-ink-900">How Autohub works</h3>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-[11.5px] text-ink-400 sm:text-[12px]">
              <span className="sm:hidden">Tap any stage</span>
              <span className="hidden sm:inline">Click any stage to inspect</span>
            </span>
            {STEPS.some((s) => s.roles.includes(user.role)) ? (
              <span className="inline-flex items-center gap-1.5 text-[12px] text-ink-500">
                <span className="size-2 rounded-full bg-brand-500" /> Your part is highlighted
              </span>
            ) : (
              <span className="text-[12px] text-ink-500">Every stage is visible to you, read only</span>
            )}
          </div>
        </header>
        <div className="relative overflow-hidden px-6 pt-10 pb-8 sm:px-9">
          <BrandTexture />
          {/* Soft layered waves along the bottom of the section */}
          <svg aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-28 w-full" viewBox="0 0 1200 120" preserveAspectRatio="none">
            <path d="M0 70 C 200 30, 400 110, 600 70 S 1000 30, 1200 70 L1200 120 L0 120 Z" className="fill-brand-50/60" />
            <path d="M0 92 C 250 60, 450 120, 700 92 S 1050 62, 1200 90 L1200 120 L0 120 Z" className="fill-slate-100/80" />
          </svg>

          {/* Wide screens: the stages on a flowing progress wave */}
          <div className="relative hidden lg:block">
            <LifecycleWave />
            <ol className="relative grid grid-cols-4">
              {STEPS.map((s, i) => (
                <StageNode
                  key={s.stage}
                  step={s}
                  index={i}
                  mine={s.roles.includes(user.role)}
                  selected={selectedStage === i}
                  onSelect={() => setSelectedStage(i)}
                  role={user.role}
                />
              ))}
            </ol>
          </div>

          {/* Narrow screens: the same stages down a rail */}
          <ol className="relative space-y-6 before:absolute before:top-6 before:bottom-6 before:left-6 before:w-1 before:rounded-full before:bg-slate-200 lg:hidden">
            {STEPS.map((s, i) => (
              <StageNode
                key={s.stage}
                step={s}
                index={i}
                mine={s.roles.includes(user.role)}
                selected={selectedStage === i}
                onSelect={() => setSelectedStage(i)}
                role={user.role}
                vertical
              />
            ))}
          </ol>

          {/* Interactive stage detail strip */}
          <div className="relative mt-8">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeStep.stage}
                initial={reduce ? false : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.2, ease: EASE }}
                className="flex flex-col gap-3 rounded-xl border border-slate-200/80 bg-white/90 px-4 py-3.5 shadow-[0_4px_16px_-10px_rgb(16_24_40/0.12)] backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:px-5"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3 sm:items-center sm:gap-3.5">
                  <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset [&_svg]:size-4", activeStep.tone)}>
                    {activeStep.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] font-semibold text-ink-900">
                      <span>Stage {selectedStage + 1}: {activeStep.title}</span>
                      {activeStep.roles.includes(user.role) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset">
                          <Sparkles className="size-3" /> Your part
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 text-[12.5px] leading-snug text-ink-500">{activeStep.body}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 pl-12 text-[12px] font-medium text-ink-500 sm:pl-0">
                  <span>Handled by</span>
                  <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-semibold text-ink-700">
                    {activeStep.roles.map((r) => ROLE_LABELS[r]).join(" & ")}
                  </span>
                </div>
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </section>
    </div>
  );
}

/** One stage on the lifecycle track: a node with the stage icon and number, then a short label. */
function StageNode({
  step: s,
  index: i,
  mine,
  selected,
  onSelect,
  role,
  vertical,
}: {
  step: (typeof STEPS)[number];
  index: number;
  mine: boolean;
  selected: boolean;
  onSelect: () => void;
  role: Role;
  vertical?: boolean;
}) {
  return (
    <li className={cn("relative", vertical ? "flex items-start gap-4" : "flex flex-col items-center text-center")}>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        className={cn(
          "group flex cursor-pointer focus-visible:outline-none",
          vertical ? "w-full items-start gap-4 text-left" : "flex-col items-center text-center",
        )}
      >
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: selected ? 1.08 : 1, opacity: 1 }}
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.96 }}
          transition={{ type: "spring", stiffness: 360, damping: 22, delay: 0.08 + i * 0.12 }}
          className={cn(
            "relative z-10 flex size-12 shrink-0 items-center justify-center rounded-full bg-white transition-shadow duration-200 ring-4",
            selected
              ? "shadow-[0_10px_24px_-8px_rgb(229_39_26/0.35)] ring-brand-200"
              : mine
                ? "shadow-[0_4px_14px_-6px_rgb(16_24_40/0.25)] ring-brand-100"
                : "shadow-[0_4px_14px_-6px_rgb(16_24_40/0.25)] ring-white",
          )}
        >
          <span className={cn("flex size-9 items-center justify-center rounded-full ring-1 ring-inset [&_svg]:size-[17px]", s.tone)}>{s.icon}</span>
          <span className={cn("absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full text-[10px] font-bold text-white ring-2 ring-white tabular-nums", s.dot)}>{i + 1}</span>
        </motion.span>

        <div className={cn("min-w-0", vertical ? "pt-1" : "mt-4")}>
          <p className="text-[10.5px] font-semibold tracking-[0.12em] text-ink-400 uppercase">{s.stage}</p>
          <p className={cn("mt-0.5 text-[14px] font-semibold tracking-[-0.01em] transition-colors", selected ? "text-brand-700" : "text-ink-900 group-hover:text-brand-600")}>{s.title}</p>
          <p className="mt-0.5 text-[12px] text-ink-400">{s.short}</p>
          <p className={cn("mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1", !vertical && "justify-center")}>
            {s.roles.map((r) =>
              r === role ? (
                <span key={r} className="rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-100 ring-inset">
                  Your part
                </span>
              ) : (
                <span key={r} className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-ink-500">
                  <span className="size-1.5 rounded-full bg-slate-300" />
                  {ROLE_LABELS[r]}
                </span>
              ),
            )}
          </p>
        </div>
      </button>
    </li>
  );
}

/**
 * The lifecycle's progress wave (wide screens): a smooth curve through the four stage nodes that
 * draws itself in Autohub's stage colours, with a glowing dot travelling along it like an order.
 * The nodes sit at 12.5 / 37.5 / 62.5 / 87.5% — x 125, 375, 625, 875 in the 1000-wide box — and
 * the wave passes through their centres (y 40 = 24px down, the middle of a 48px node).
 */
const WAVE = "M125 40 C185 40 200 84 250 84 S315 40 375 40 C435 40 450 84 500 84 S565 40 625 40 C685 40 700 84 750 84 S815 40 875 40";

function LifecycleWave() {
  const reduce = useReducedMotion();
  return (
    <svg aria-hidden className="pointer-events-none absolute inset-x-0 -top-4 h-[120px] w-full overflow-visible" viewBox="0 0 1000 120" preserveAspectRatio="none">
      <defs>
        <linearGradient id="lifecycle-wave" x1="125" y1="0" x2="875" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="var(--color-sky-400)" />
          <stop offset="0.36" stopColor="var(--color-amber-400)" />
          <stop offset="0.68" stopColor="var(--color-sage-500)" />
          <stop offset="1" stopColor="var(--color-brand-500)" />
        </linearGradient>
      </defs>
      {/* Faint base wave */}
      <path id="lifecycle-wave-path" d={WAVE} fill="none" stroke="var(--color-slate-200)" strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {/* Colour wave, drawing itself */}
      <motion.path
        d={WAVE}
        fill="none"
        stroke="url(#lifecycle-wave)"
        strokeWidth="4"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
        initial={{ pathLength: reduce ? 1 : 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.6, ease: [0.22, 1, 0.36, 1], delay: 0.25 }}
      />
      {/* A glowing dot travelling along the wave, like an order moving through */}
      {!reduce && (
        <g>
          <circle r="7" fill="var(--color-brand-500)" opacity="0.18">
            <animateMotion dur="6s" begin="1.9s" repeatCount="indefinite" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines="0.45 0 0.55 1">
              <mpath href="#lifecycle-wave-path" />
            </animateMotion>
          </circle>
          <circle r="3.5" fill="white" stroke="var(--color-brand-500)" strokeWidth="2">
            <animateMotion dur="6s" begin="1.9s" repeatCount="indefinite" calcMode="spline" keyPoints="0;1" keyTimes="0;1" keySplines="0.45 0 0.55 1">
              <mpath href="#lifecycle-wave-path" />
            </animateMotion>
          </circle>
        </g>
      )}
    </svg>
  );
}

/**
 * The Autohub "A" monogram as a large, tilted, barely-there watermark (decorative). The parent must be
 * `relative overflow-hidden`; content after it should be `relative` to sit on top.
 */
function BrandMark({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small static brand PNG
    <img src="/brand/autohub-mark.png" alt="" aria-hidden draggable={false} className={cn("pointer-events-none absolute -rotate-12 opacity-[0.045] select-none", className)} />
  );
}

/**
 * Brand texture for a section background: fine diagonal "speed lines" in Autohub red, echoing the
 * slanted AUTOHUB wordmark and fading in from the right, plus the "A" watermark in the corner.
 */
function BrandTexture() {
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 [mask-image:linear-gradient(to_left,black,transparent_70%)]"
        style={{ backgroundImage: "repeating-linear-gradient(118deg, rgb(229 39 26 / 0.05) 0 1.5px, transparent 1.5px 18px)" }}
      />
      <BrandMark className="-top-10 -right-8 w-64" />
    </>
  );
}
