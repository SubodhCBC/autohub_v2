"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Building2, Check, CircleAlert, ClipboardCheck, KeyRound, ReceiptText, ShieldCheck, Sparkles, Truck, UserRound } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button, Checkbox, Field, Input, Select, Textarea } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { CtaButton } from "./CtaButton";
import { update, useDb } from "@/store/db";
import { setPendingUser } from "@/store/session";
import { registerCustomer } from "@/domain/customers";
import { sampleRegistration } from "@/mocks/sampleRegistration";
import {
  addressMirror,
  addressOf,
  fieldShown,
  REG_SECTIONS,
  regErrors,
  SAME_AS_PHYSICAL,
  sectionErrors,
  type RegField,
  type RegValues,
} from "@/domain/registration";
import type { CustomerRegistration, StaffUser } from "@/types/domain";

const EASE = [0.22, 1, 0.36, 1] as const;

const STEP_ICON: ReactNode[] = [<UserRound key="0" />, <Building2 key="1" />, <Truck key="2" />, <ReceiptText key="3" />, <ClipboardCheck key="4" />];

/** Defaults worth having: Autohub's customers are overwhelmingly in New Zealand. */
const DEFAULTS: RegValues = { physicalCountry: "New Zealand", deliveryCountry: "New Zealand", billingCountry: "New Zealand", deliverySameAsPhysical: "yes", billingSameAsPhysical: "yes" };

/** The company's physical address copied onto a delivery or billing address. */
function mirrorPhysical(values: RegValues): RegValues {
  const next = { ...values };
  for (const prefix of ["delivery", "billing"] as const) {
    if (next[SAME_AS_PHYSICAL[prefix].key] !== "yes") continue;
    for (const [from, to] of addressMirror(prefix)) next[to] = next[from] ?? "";
  }
  return next;
}

/**
 * Register with Autohub — the importer registration form, as the five steps of the published
 * form: contact details, company and physical address, car delivery address, billing address,
 * then the terms of trade.
 *
 * The fields come from domain/registration, so the form, its checks and the record kept on the
 * account stay in step. Registering with the address Autohub already has on your orders puts
 * those orders in the portal from the first sign-in; the password is chosen immediately after,
 * on the sign-in screen's own step.
 */
export function RegisterForm() {
  const db = useDb();
  const router = useRouter();
  const [values, setValues] = useState<RegValues>(DEFAULTS);
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<Set<string>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [terms, setTerms] = useState(false);
  const [human, setHuman] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const [done, setDone] = useState<{ account: StaffUser; existingOrders: number } | null>(null);

  const errors = regErrors(values);
  const section = REG_SECTIONS[step];
  const last = step === REG_SECTIONS.length - 1;
  // Car delivery and billing can be taken from the company's physical address; held as a value
  // so the tick's handler keeps it (narrowing `section.id` wouldn't survive the callback).
  const sameAs = section.id === "delivery" || section.id === "billing" ? SAME_AS_PHYSICAL[section.id] : undefined;

  const set = (key: string, value: string) => {
    setValues((v) => mirrorPhysical({ ...v, [key]: value }));
    setRefused(null);
  };
  const err = (key: string) => (submitted || touched.has(section.id) ? errors[key] : undefined);

  function go(i: number) {
    setStep(i);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /** Fill every step with a fresh, valid registration (never the same as the last press). */
  function autoFill() {
    setValues(mirrorPhysical({ ...DEFAULTS, ...sampleRegistration() }));
    setTouched(new Set());
    setSubmitted(false);
    setRefused(null);
    setTerms(true);
    setHuman(true);
  }

  function next() {
    const n = sectionErrors(section, errors);
    if (n) {
      setTouched((t) => new Set(t).add(section.id));
      return;
    }
    go(step + 1);
  }

  function submit() {
    setSubmitted(true);
    const firstBad = REG_SECTIONS.findIndex((s) => sectionErrors(s, errors) > 0);
    if (firstBad >= 0) {
      setTouched((t) => new Set(t).add(REG_SECTIONS[firstBad].id));
      go(firstBad);
      return;
    }
    if (!terms || !human) return;
    setSaving(true);
    const now = new Date().toISOString();
    const v = (k: string) => (values[k] ?? "").trim() || undefined;
    const registration: CustomerRegistration = {
      firstName: v("firstName")!,
      lastName: v("lastName")!,
      jobTitle: v("jobTitle"),
      email: v("email")!,
      mobile: v("mobile")!,
      phone: v("phone")!,
      fax: v("fax"),
      importerType: v("importerType")!,
      motorTraderRef: v("motorTraderRef"),
      company: v("company")!,
      physical: addressOf(values, "physical"),
      delivery: { company: v("deliveryCompany"), sameAsPhysical: values.deliverySameAsPhysical === "yes", address: addressOf(values, "delivery") },
      billing: { sameAsPhysical: values.billingSameAsPhysical === "yes", address: addressOf(values, "billing") },
      website: v("website"),
      co2Number: v("co2Number"),
      heardFrom: v("heardFrom"),
      agreedTermsAt: now,
      registeredAt: now,
    };

    let outcome: { account: StaffUser; existingOrders: number } | null = null;
    let message: string | null = null;
    // The registrant has no account yet, so this is audited against the account it creates.
    update({ id: "system", role: "customer" }, "Customer registered", `${registration.company} · ${registration.email}`, (d) => {
      const r = registerCustomer(d, registration);
      if ("reason" in r) {
        message = r.message;
        return;
      }
      outcome = r;
    });
    setSaving(false);
    if (message) {
      setRefused(message);
      return;
    }
    if (outcome) setDone(outcome);
  }

  /** Straight on to choosing a password — the sign-in screen's own step picks this up. */
  function choosePassword() {
    if (!done) return;
    const a = done.account;
    setPendingUser({ id: a.id, name: a.name, email: a.email, role: "customer", title: a.title });
    router.push("/login");
  }

  if (!db) return <div className="h-[640px] w-full" aria-busy="true" />;
  if (done) return <Registered account={done.account} existingOrders={done.existingOrders} onContinue={choosePassword} />;

  return (
    <div className="w-full">
      {/* Stepper */}
      <nav aria-label="Registration steps" className="rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-4 shadow-[0_1px_2px_rgb(16_24_40/0.04)] sm:px-6">
        <div className="sm:hidden">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-[14px] font-semibold text-ink-900">{section.title}</p>
            <span className="text-[12px] text-ink-400 tabular-nums">
              Step {step + 1} of {REG_SECTIONS.length}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <motion.div className="h-full rounded-full bg-brand-600" initial={false} animate={{ width: `${((step + 1) / REG_SECTIONS.length) * 100}%` }} transition={{ duration: 0.45, ease: EASE }} />
          </div>
        </div>

        <ol className="hidden items-center sm:flex">
          {REG_SECTIONS.map((s, i) => {
            const current = i === step;
            const bad = (submitted || touched.has(s.id)) && sectionErrors(s, errors) > 0;
            const done2 = i < step && !bad;
            return (
              <li key={s.id} className={cn("flex items-center", i < REG_SECTIONS.length - 1 && "flex-1")}>
                <button type="button" onClick={() => go(i)} aria-current={current ? "step" : undefined} className="group flex shrink-0 items-center gap-2.5 rounded-full focus-visible:shadow-focus focus-visible:outline-none">
                  <span
                    className={cn(
                      "flex size-9 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums ring-1 transition-all duration-200 ring-inset",
                      current ? "bg-brand-600 text-white shadow-brand ring-brand-600" : bad ? "bg-red-50 text-red-600 ring-red-200" : done2 ? "bg-sage-50 text-sage-700 ring-sage-200" : "bg-white text-ink-700 ring-slate-300 group-hover:ring-ink-400",
                    )}
                  >
                    {done2 ? <Check className="size-4" strokeWidth={3} /> : i + 1}
                  </span>
                  <span className={cn("hidden text-[13px] whitespace-nowrap lg:inline", current ? "font-semibold text-ink-900" : bad ? "font-medium text-red-600" : "font-medium text-ink-600")}>{s.title}</span>
                </button>
                {i < REG_SECTIONS.length - 1 && (
                  <span aria-hidden className="mx-3 h-0.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                    <motion.span className="block h-full bg-brand-500" initial={false} animate={{ width: i < step ? "100%" : "0%" }} transition={{ duration: 0.4, ease: EASE }} />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Step */}
      <motion.section key={section.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: EASE }} className="mt-4 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_18px_40px_-28px_rgb(16_24_40/0.25)]">
        <header className="flex items-center gap-4 border-b border-slate-100 px-5 py-5 sm:px-7">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-brand [&_svg]:size-[22px]">{STEP_ICON[step]}</span>
          <div className="min-w-0">
            <h2 className="truncate text-[19px] font-semibold tracking-[-0.02em] text-ink-900">{section.heading}</h2>
            <p className="mt-0.5 truncate text-[13px] text-ink-500">{section.caption}</p>
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-3">
            <span className="hidden text-[12px] font-medium whitespace-nowrap text-ink-400 tabular-nums sm:inline">
              Step {step + 1} of {REG_SECTIONS.length}
            </span>
            <Button variant="secondary" size="sm" leftIcon={<Sparkles />} onClick={autoFill}>
              Auto-fill
            </Button>
          </div>
        </header>

        <div className="space-y-4 bg-[#f2f4f7] px-4 py-5 sm:px-6 sm:py-6">
          {sameAs && (
            <SameAsPhysical label={sameAs.label} on={values[sameAs.key] === "yes"} onChange={(on) => set(sameAs.key, on ? "yes" : "no")} address={addressOf(values, "physical")} />
          )}

          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-5 sm:px-5">
            <div className="grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2">
              {section.fields.map((f) => (
                <FieldControl key={f.key} field={f} values={values} error={err(f.key)} onChange={set} />
              ))}
            </div>

            {section.id === "delivery" && (
              <p className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-600">
                The de-reg (export certificate), when Autohub receives it, is couriered to this address. To change it later, contact{" "}
                <span className="font-medium text-brand-600">customerservices@autohub.co.nz</span>.
              </p>
            )}
            {section.id === "company" && (
              <p className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-600">
                Have a deferred account with NZ Customs? Contact Customer Services on <span className="font-medium text-brand-600">09 411 7425</span> or{" "}
                <span className="font-medium text-brand-600">customerservices@autohub.co.nz</span>.
              </p>
            )}
          </div>

          {last && <FinishBlock terms={terms} onTerms={setTerms} human={human} onHuman={setHuman} submitted={submitted} />}

          <AnimatePresence>
            {refused && (
              <motion.p role="alert" className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-[13px] text-red-700" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <CircleAlert className="mt-px size-4 shrink-0" />
                {refused}
              </motion.p>
            )}
          </AnimatePresence>
        </div>

        <footer className="flex flex-col-reverse gap-2.5 border-t border-slate-100 bg-slate-50/60 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
          <Button variant="secondary" leftIcon={<ArrowLeft />} onClick={() => go(step - 1)} disabled={step === 0} className="w-full sm:w-auto">
            Back
          </Button>
          <div className="flex w-full items-center gap-3 sm:w-auto">
            {!last && <span className="hidden text-caption sm:inline">Next: {REG_SECTIONS[step + 1].title}</span>}
            {last ? (
              <Button size="lg" loading={saving} disabled={!terms || !human} onClick={submit} className="w-full sm:w-auto">
                Submit registration
              </Button>
            ) : (
              <Button size="lg" rightIcon={<ArrowRight />} onClick={next} className="w-full sm:w-auto">
                Continue
              </Button>
            )}
          </div>
        </footer>
      </motion.section>

      <p className="mt-6 text-center text-[13px] text-ink-500">
        Already registered?{" "}
        <Link href="/login" className="font-semibold text-brand-600 hover:text-brand-700">
          Sign in
        </Link>
      </p>
    </div>
  );
}

/* ----------------------------------------------------------------- Pieces */

function FieldControl({ field: f, values, error, onChange }: { field: RegField; values: RegValues; error?: string; onChange: (key: string, value: string) => void }) {
  const shown = fieldShown(f.key, values);
  if (!shown) return null;
  const id = `reg-${f.key}`;
  const value = values[f.key] ?? "";
  const control =
    f.type === "select" ? (
      <Select id={id} value={value} placeholder={f.placeholder} invalid={!!error} onChange={(e) => onChange(f.key, e.target.value)} options={(f.options ?? []).map((o) => ({ value: o, label: o }))} />
    ) : f.type === "textarea" ? (
      <Textarea id={id} rows={2} value={value} invalid={!!error} placeholder={f.placeholder} onChange={(e) => onChange(f.key, e.target.value)} />
    ) : (
      <Input
        id={id}
        type={f.type === "email" ? "email" : f.type === "tel" ? "tel" : f.type === "url" ? "url" : "text"}
        value={value}
        invalid={!!error}
        placeholder={f.placeholder}
        autoComplete="off"
        onChange={(e) => onChange(f.key, e.target.value)}
      />
    );
  return (
    <Field htmlFor={id} label={f.label} required={f.required} error={error} hint={error ? undefined : f.hint} className={cn(f.full && "sm:col-span-2")}>
      {control}
    </Field>
  );
}

/**
 * The tick that takes this address from the company's physical address — the same interaction as
 * Create order's document consignee: on, the fields aren't asked for at all and the address is
 * shown back instead.
 */
function SameAsPhysical({ label, on, onChange, address }: { label: string; on: boolean; onChange: (on: boolean) => void; address: { street: string; suburb?: string; city: string; postcode: string; country: string } }) {
  const line = [address.street, address.suburb, address.city, address.postcode, address.country].filter(Boolean).join(", ");
  return (
    <div className={cn("rounded-2xl border px-4 py-3.5 transition-colors duration-200", on ? "border-sage-200 bg-sage-50/60" : "border-slate-200 bg-white")}>
      <Checkbox id={`same-${label}`} checked={on} onChange={(e) => onChange(e.target.checked)} label={label} description={on ? (line ? `Using ${line}` : "Fill in your physical address on the previous step and it will be used here.") : "Untick to enter a different address below."} />
    </div>
  );
}

function FinishBlock({ terms, onTerms, human, onHuman, submitted }: { terms: boolean; onTerms: (v: boolean) => void; human: boolean; onHuman: (v: boolean) => void; submitted: boolean }) {
  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white px-4 py-5 sm:px-5">
      <div className={cn("rounded-xl border px-3.5 py-3 transition-colors", terms ? "border-sage-200 bg-sage-50/60" : submitted ? "border-red-200 bg-red-50/60" : "border-slate-200 bg-slate-50/60")}>
        <Checkbox
          id="reg-terms"
          checked={terms}
          onChange={(e) => onTerms(e.target.checked)}
          label={
            <>
              I agree to the Autohub <span className="font-semibold text-brand-600">Terms of Trade</span>
            </>
          }
          description="Required before we can open your account."
        />
      </div>

      {/* Prototype stand-in: the live site puts a real challenge here before the form is accepted. */}
      <div className={cn("flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 transition-colors", human ? "border-sage-200 bg-sage-50/60" : submitted ? "border-red-200 bg-red-50/60" : "border-slate-200 bg-slate-50/60")}>
        <Checkbox id="reg-human" checked={human} onChange={(e) => onHuman(e.target.checked)} label="I'm not a robot" description="A full verification check runs here on the live site." />
        <ShieldCheck className={cn("size-6 shrink-0", human ? "text-sage-600" : "text-ink-300")} />
      </div>
    </div>
  );
}

/** Registered: the account reference, anything Autohub already has for them, and what's next. */
function Registered({ account, existingOrders, onContinue }: { account: StaffUser; existingOrders: number; onContinue: () => void }) {
  return (
    <motion.div className="mx-auto w-full max-w-[560px] text-center" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE }}>
      <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-sage-50 text-sage-700 ring-1 ring-sage-200 ring-inset">
        <Check className="size-7" strokeWidth={2.5} />
      </span>
      <h1 className="mt-5 text-[26px] font-bold tracking-tight text-ink-900">You&apos;re registered</h1>
      <p className="mt-2 text-[15px] text-ink-500">
        {account.title} is set up with Autohub. Choose a password and your portal is ready.
      </p>

      <dl className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white text-left">
        <Row label="Account" value={account.employeeId} mono />
        <Row label="Sign in with" value={account.email} />
        <Row label="Orders already placed for you" value={existingOrders === 0 ? "None yet — they'll appear here as Autohub places them" : `${existingOrders} — waiting in your portal`} />
      </dl>

      {/*
        The whole credential, not half of it: the temporary password we've emailed, shown once
        here so you can sign in from anywhere. It stops working the moment you set your own.
      */}
      {account.tempPassword && (
        <div className="mt-4 flex items-center gap-3 rounded-2xl border border-sage-200 bg-sage-50/60 px-4 py-3.5 text-left">
          <KeyRound className="size-5 shrink-0 text-sage-700" />
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-semibold tracking-[0.06em] text-sage-800 uppercase">Temporary password</p>
            <code className="font-mono text-[15px] font-semibold tracking-wide text-ink-900">{account.tempPassword}</code>
          </div>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              navigator.clipboard?.writeText(`${account.email}
${account.tempPassword}`).then(
                () => toast.success("Sign-in details copied", account.email),
                () => toast.error("Couldn't copy", "Copy them from the panel instead."),
              )
            }
          >
            Copy
          </Button>
        </div>
      )}

      <div className="mt-6">
        <CtaButton onClick={onContinue}>Choose your password</CtaButton>
      </div>
      <p className="mt-4 text-[12.5px] text-ink-400">We&apos;ve emailed {account.email} with these details. Choosing a password now replaces the temporary one.</p>
    </motion.div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-slate-100 px-4 py-3 last:border-b-0">
      <dt className="shrink-0 text-[12.5px] text-ink-500">{label}</dt>
      <dd className={cn("min-w-0 text-right text-[13px] font-medium text-ink-900", mono && "font-mono tracking-tight")}>{value}</dd>
    </div>
  );
}
