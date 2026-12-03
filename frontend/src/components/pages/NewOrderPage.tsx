"use client";

import { FieldGroupCard } from "@/components/domain/FieldGroupCard";
import { cardSurface } from "@/lib/surfaces";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Building2, CarFront, Check, CircleAlert, ClipboardCheck, CircleCheck, PencilLine, Ship, ShieldAlert, Sparkles, TriangleAlert, UserCheck } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { cn } from "@/lib/cn";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Select, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { toast } from "@/components/ui/Toast";
import { NoAccess } from "./NoAccess";
import { BulkUpload } from "./ImportOrdersPage";
import { can } from "@/domain/permissions";
import { findDuplicate, isValidChassis } from "@/domain/orders";
import { groupFields } from "@/domain/orderFields";
import { buildOrderInput, CREATE_FIELDS, fieldErrors, isRequired, matchCustomer, SECTION_LABEL, type CsvColumn, type OrderFieldSection } from "@/domain/imports";
import { captureOrderToPoQueue, captureOrderWithException } from "@/store/db";
import { RaiseExceptionModal } from "@/components/domain/RaiseException";
import { ConfirmDialog, SuccessDialog } from "@/components/domain/ConfirmDialogs";
import { sampleOrder } from "@/mocks/sampleOrder";
import type { SessionUser } from "@/types/auth";
import type { Database } from "@/types/domain";

type Mode = "manual" | "bulk";

/**
 * Dedicated pages: `/orders/new` is the Create order form and `/orders/import`
 * is Bulk upload (CSV). The choice between them is made in the Create order
 * modal (CreateOrderButton), so neither page offers the other.
 */
export function NewOrderPage({ initialMode = "manual" }: { initialMode?: Mode }) {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, initialMode === "bulk" ? "orders.import" : "orders.capture")) return <NoAccess />;
  const manual = initialMode === "manual";
  return (
    <div className={cn(manual && "mx-auto w-full max-w-5xl")}>
      <BackLink href="/orders">Orders</BackLink>
      <div className="mb-6">
        <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">{manual ? "Create order" : "Bulk upload (CSV)"}</h2>
      </div>
      {manual ? <ManualForm db={db} user={user} /> : <BulkUpload db={db} user={user} />}
    </div>
  );
}

/* ------------------------------------------------------------ Manual form */

/**
 * Steps of the form: Buyer · Vehicle · Shipping, then Review. Fields follow the
 * CSV template's column order within each step. Ref. no., AH ref. no. and Order
 * date are filled by the system;
 * inspection and logistics details are filled later by their role.
 */
const SECTIONS: OrderFieldSection[] = ["customer", "vehicle", "freight"];
const SECTION_ICON: Partial<Record<OrderFieldSection, ReactNode>> = {
  customer: <Building2 />,
  vehicle: <CarFront />,
  freight: <Ship />,
};
const CREATE_KEYS = new Set(CREATE_FIELDS.map((f) => f.key));
/** A step's fields in their headed groups (shared with Edit order). */
const groupsOf = (sec: OrderFieldSection) => groupFields(sec, CREATE_FIELDS.filter((f) => f.section === sec), (f) => f.key);
/** Fields that take the full row. */
const FULL = new Set(["notes", "buyer_address", "consignee_address", "vehicle_condition"]);
const FULL_SPAN = "sm:col-span-2 xl:col-span-3";

const DEFAULTS: Record<string, string> = { make: "Toyota", year: String(new Date().getFullYear() - 5), origin_port: "Nagoya", destination_port: "Auckland", destination: "NEW ZEALAND" };

type Created = { id: string; vehicle: string; vin: string; customer: string; exceptions: string[]; stopped?: string; highRisk?: boolean; riskNote?: string };

/** Shown over the Review step after Create order: what was created, where it went, and what to do next. */
function CreatedModal({ created: c, onView, onNew }: { created: Created | null; onView: () => void; onNew: () => void }) {
  return (
    <SuccessDialog
      open={!!c}
      onClose={onNew}
      title={c?.highRisk && !c.stopped ? "Order created · risk check sent" : "Order created"}
      body={
        c?.stopped
          ? "Saved to Price & PO with a blocking exception."
          : c?.highRisk
            ? "Saved and sent to the Checker for a risk check. It waits in My work queue › Awaiting Checker."
            : "Saved and sent to Price & PO."
      }
      chip={c?.id}
      facts={
        c
          ? [
              { label: "Vehicle", value: c.vehicle },
              { label: "Chassis / VIN", value: c.vin, mono: true },
              { label: "Customer", value: c.customer },
              ...(c.highRisk && !c.stopped ? [{ label: "With", value: "Checker team · Pending approvals" }] : []),
              ...(c.riskNote ? [{ label: "Note to the Checker", value: c.riskNote }] : []),
            ]
          : undefined
      }
      actions={
        <>
          <Button variant="secondary" size="lg" leftIcon={<PencilLine />} onClick={onNew} className="w-full justify-center">
            Create another order
          </Button>
          <Button size="lg" rightIcon={<ArrowRight />} onClick={onView} className="w-full justify-center">
            {c?.highRisk && !c.stopped ? "Open in Awaiting Checker" : <>Open in Price &amp; PO</>}
          </Button>
        </>
      }
    >
      {c && c.exceptions.length > 0 && (
        <p className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-3 text-left text-[13px] text-amber-800">
          <TriangleAlert className="mt-px size-4 shrink-0" />
          {c.exceptions.length} exception{c.exceptions.length > 1 ? "s" : ""} raised: {c.exceptions.join(", ")}
        </p>
      )}
      {c && (
        <div className="flex items-start gap-3 rounded-xl border border-brand-100 bg-brand-50/50 px-3.5 py-3 text-left">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white [&_svg]:size-4">
            <ArrowRight />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold tracking-[0.06em] text-brand-700 uppercase">Next step</p>
            <p className="text-[13px] text-ink-800">{c.stopped
                ? "Resolve the exception, then set the price breakdown and generate the PO."
                : c.highRisk
                  ? "The Checker reviews the risk check. Pricing & PO opens once it's approved."
                  : "Set the price breakdown and generate the PO."}</p>
          </div>
        </div>
      )}
    </SuccessDialog>
  );
}

function ManualForm({ db, user }: { db: Database; user: SessionUser }) {
  const router = usePortalRouter();
  const { run } = useWorkspace();
  const [raising, setRaising] = useState(false);
  const vessels = useMemo(() => [...new Set(db.orders.map((o) => o.voyage.vessel))].sort(), [db]);
  const [data, setData] = useState<Record<string, string>>({ ...DEFAULTS, vessel: vessels[0] ?? "" });
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Review › "Mark highest risk": the Checker inspects the order (maker-checker) before Generate PO. */
  const [highRisk, setHighRisk] = useState(false);
  /** Review › Mark highest risk: the confirmation window. */
  const [confirmRisk, setConfirmRisk] = useState(false);
  /** The note to the Checker: what's typed in the window, and what was kept once marked. */
  const [riskDraft, setRiskDraft] = useState("");
  const [riskNote, setRiskNote] = useState("");
  const [created, setCreated] = useState<Created | null>(null);
  /** Create order › the confirmation window. */
  const [confirmCreate, setConfirmCreate] = useState(false);
  /** Current step: Buyer, Vehicle, Shipping, then Review. Pricing and the PO happen in Price & PO. */
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [touched, setTouched] = useState<Set<OrderFieldSection>>(new Set());
  const REVIEW = SECTIONS.length;

  const v = (k: string) => (data[k] ?? "").trim();
  const set = (k: string, value: string) => setData((d) => ({ ...d, [k]: value }));
  const errors = fieldErrors(db, data);
  const sectionOf = (k: string) => CREATE_FIELDS.find((f) => f.key === k)?.section;
  const err = (k: string) => (submitted || touched.has(sectionOf(k)!) ? errors[k] : undefined);
  const sectionErrors = (sec: OrderFieldSection) => CREATE_FIELDS.filter((f) => f.section === sec && errors[f.key]).length;

  function go(i: number) {
    setStep(i);
    setReached((r) => Math.max(r, i));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function next() {
    const sec = SECTIONS[step];
    const n = sectionErrors(sec);
    if (n) {
      setTouched((t) => new Set(t).add(sec));
      toast.error(`Check ${SECTION_LABEL[sec].toLowerCase()}`, `${n} field${n > 1 ? "s" : ""} to fix before you continue.`);
      return;
    }
    go(step + 1);
  }

  const existing = matchCustomer(db, v("customer_name"));
  const vinOk = isValidChassis(v("vin"));
  // Once created, the order just saved isn't a duplicate of itself (the Review step stays behind the success dialog).
  const dupe = v("vin") ? findDuplicate(db, v("vin"), created?.id) : undefined;
  const willRaise = [v("vin") && !vinOk && "Chassis format", dupe && `Duplicate of ${dupe.id}`].filter(Boolean) as string[];

  /** Typing an existing customer's name fills their details (the same match the CSV uses). */
  function setCustomerName(name: string) {
    const match = matchCustomer(db, name);
    setData((d) => ({
      ...d,
      customer_name: name,
      ...(match ? { email: match.email, phone: match.phone, buyer_address: match.address ?? d.buyer_address ?? "" } : {}),
    }));
  }

  /** Fill every section with a fresh set of details (never the same as the last press). */
  function autoFill() {
    // Only what Create order asks for — the rest is filled in after creation.
    setData(Object.fromEntries(Object.entries(sampleOrder(db, vessels)).filter(([k]) => CREATE_KEYS.has(k))));
    setSubmitted(false);
    setTouched(new Set());
    setReached(REVIEW);
    toast.success("Details filled", "All steps are filled — check them, then create the order.");
  }

  function submit() {
    setSubmitted(true);
    const first = SECTIONS.findIndex((sec) => sectionErrors(sec) > 0);
    if (first >= 0) {
      toast.error("Some details are missing", `Check ${SECTION_LABEL[SECTIONS[first]].toLowerCase()}.`);
      go(first);
      return;
    }
    setConfirmCreate(true);
  }

  /** Confirmed: create the order. */
  function create() {
    setConfirmCreate(false);
    setSaving(true);
    const actor = { id: user.id, role: user.role };
    // The order goes to Price & PO, where the price breakdown is set and the PO generated.
    const r = captureOrderToPoQueue(actor, { ...buildOrderInput(db, data, actor, "manual"), highRisk, highRiskNote: highRisk ? riskNote : undefined });
    // Marked highest risk: the confirmation says the risk check went to the Checker (Awaiting Checker).
    // Confirm in a popup over the Review step, instead of a separate screen.
    setCreated({
      id: r.id,
      vehicle: `${v("year")} ${v("make")} ${v("model")}`,
      vin: v("vin").toUpperCase(),
      customer: v("customer_name"),
      exceptions: willRaise,
      stopped: r.stopped,
      highRisk,
      riskNote: highRisk ? riskNote : undefined,
    });
    setSaving(false);
  }

  /** Start the next order clean (Next.js keeps this page's state between visits). */
  function startNew() {
    setData({ ...DEFAULTS, vessel: vessels[0] ?? "" });
    setSubmitted(false);
    setStep(0);
    setReached(0);
    setTouched(new Set());
    setHighRisk(false);
    setRiskNote("");
    setRiskDraft("");
    setCreated(null);
  }

  function renderField(f: CsvColumn) {
    const id = `f-${f.key}`;
    const suggestions = f.key === "vessel" ? vessels : f.suggestions;
    let control: ReactNode;
    if (f.type === "select") {
      control = <Select id={id} value={data[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} options={f.options ?? []} />;
    } else if (f.key === "notes") {
      control = <Textarea id={id} rows={2} value={data[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} placeholder="Anything Finance or the team should know" />;
    } else {
      control = (
        <>
          <Input
            id={id}
            type={f.type === "date" ? "date" : f.type === "email" ? "email" : "text"}
            inputMode={f.type === "number" ? "numeric" : undefined}
            autoComplete="off"
            list={suggestions ? `${id}-list` : undefined}
            value={data[f.key] ?? ""}
            invalid={!!err(f.key) || (f.key === "vin" && !!v("vin") && !vinOk)}
            placeholder={`e.g. ${f.example}`}
            className={cn(f.key === "vin" && "font-mono tracking-wide uppercase placeholder:normal-case placeholder:font-sans")}
            onChange={(e) => (f.key === "customer_name" ? setCustomerName(e.target.value) : set(f.key, f.key === "vin" ? e.target.value.toUpperCase() : e.target.value))}
            rightSlot={f.key === "vin" && v("vin") ? vinOk ? <CircleCheck className="mr-1 size-4 text-sage-600" /> : <CircleAlert className="mr-1 size-4 text-amber-500" /> : undefined}
          />
          {suggestions && (
            <datalist id={`${id}-list`}>
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          )}
        </>
      );
    }
    const hint = f.key === "vin" ? (v("vin") && vinOk ? "Format looks right" : f.hint) : undefined;
    return (
      <Field key={f.key} htmlFor={id} label={f.label} required={isRequired(db, f)} error={err(f.key)} hint={hint} className={cn(FULL.has(f.key) && FULL_SPAN)}>
        {control}
      </Field>
    );
  }

  const fieldsOf = (fields: CsvColumn[]) =>
    fields.map((f) => (
      <Fragment key={f.key}>
        {renderField(f)}
        {f.key === "customer_name" && existing && (
          <p className="flex items-center gap-1.5 self-center text-[12.5px] text-sage-700 sm:pt-6 xl:col-span-2">
            <UserCheck className="size-3.5" /> Existing buyer — details filled from their record
          </p>
        )}
        {f.key === "vin" && dupe && (
          <div className={cn(FULL_SPAN, "flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-3 text-[13px] text-amber-800")}>
            <TriangleAlert className="mt-px size-4 shrink-0" />
            <span>
              Same chassis as{" "}
              <Link href={`/orders/${dupe.id}`} className="font-medium underline underline-offset-2">
                {dupe.id}
              </Link>{" "}
              ({dupe.customer.name}). It will be created with a blocking duplicate exception.
            </span>
          </div>
        )}
      </Fragment>
    ));

  const steps = [
    ...SECTIONS.map((sec) => ({ label: SECTION_LABEL[sec], icon: SECTION_ICON[sec] })),
    { label: "Review", icon: <ClipboardCheck /> },
  ];
  const isBad = (i: number) => i < REVIEW && (submitted || touched.has(SECTIONS[i])) && sectionErrors(SECTIONS[i]) > 0;
  const isDone = (i: number) => i !== step && i <= reached && i < REVIEW && !sectionErrors(SECTIONS[i]);
  const pct = (step / (steps.length - 1)) * 100;

  return (
    <div className="space-y-5">
      {/* Stepper */}
      <nav aria-label="Order steps" className={cn(cardSurface, "px-4 py-4 sm:px-6 sm:py-5")}>
        <div className="sm:hidden">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-[14px] font-semibold text-ink-900">{steps[step].label}</p>
            <span className="text-[12px] text-ink-400 tabular-nums">
              Step {step + 1} of {steps.length}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <motion.div className="h-full rounded-full bg-brand-600" initial={false} animate={{ width: `${Math.max(pct, 6)}%` }} transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }} />
          </div>
        </div>

        <ol className="hidden items-center sm:flex">
          {steps.map((s, i) => {
            const current = i === step;
            const done = isDone(i);
            const bad = isBad(i);
            const open = i <= reached;
            return (
              <li key={s.label} className={cn("flex items-center", i < steps.length - 1 && "flex-1")}>
                <button
                  type="button"
                  disabled={!open}
                  onClick={() => go(i)}
                  aria-current={current ? "step" : undefined}
                  className="group flex shrink-0 items-center gap-2.5 rounded-full focus-visible:shadow-focus focus-visible:outline-none disabled:cursor-not-allowed"
                >
                  <span
                    className={cn(
                      "flex size-9 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums ring-1 transition-all duration-200 ring-inset",
                      current
                        ? "bg-brand-600 text-white shadow-brand ring-brand-600"
                        : bad
                          ? "bg-red-50 text-red-600 ring-red-200"
                          : done
                            ? "bg-sage-50 text-sage-700 ring-sage-200"
                            : open
                              ? "bg-white text-ink-700 ring-slate-300 group-hover:ring-ink-400"
                              : "bg-slate-50 text-ink-300 ring-slate-200",
                    )}
                  >
                    {done && !bad ? <Check className="size-4" strokeWidth={3} /> : i + 1}
                  </span>
                  <span className={cn("hidden text-[13px] whitespace-nowrap lg:inline", current ? "font-semibold text-ink-900" : bad ? "font-medium text-red-600" : open ? "font-medium text-ink-600" : "text-ink-400")}>
                    {s.label}
                  </span>
                </button>
                {i < steps.length - 1 && (
                  <span aria-hidden className="mx-3 h-0.5 flex-1 overflow-hidden rounded-full bg-slate-200">
                    <motion.span className="block h-full bg-brand-500" initial={false} animate={{ width: i < step ? "100%" : "0%" }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }} />
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Current step */}
      <motion.section
        key={step}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className={cardSurface}
      >
        <header className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-5 sm:px-7">
          <div className="flex min-w-0 items-center gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-brand [&_svg]:size-[22px]">{steps[step].icon}</span>
            <h3 className="min-w-0 truncate text-[19px] font-semibold tracking-[-0.02em] text-ink-900">{step === REVIEW ? "Review & create" : steps[step].label}</h3>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden sm:inline text-[12px] font-medium whitespace-nowrap text-ink-400 tabular-nums">
              Step {step + 1} of {steps.length}
            </span>
            <Button variant="secondary" size="sm" leftIcon={<Sparkles />} onClick={autoFill}>
              Auto-fill
            </Button>
          </div>
        </header>

        {step < REVIEW ? (
          // Each headed group sits in its own inner card on a soft canvas, so the step reads as clear blocks.
          <div className="space-y-4 bg-[#f2f4f7] px-4 py-5 sm:px-6 sm:py-6">
            {groupsOf(SECTIONS[step]).map((g, gi) => {
              const filled = g.fields.filter((f) => v(f.key)).length;
              return (
                <FieldGroupCard key={g.title} index={gi + 1} title={g.title} complete={filled === g.fields.length} status={`${filled} of ${g.fields.length} filled`}>
                  {fieldsOf(g.fields)}
                </FieldGroupCard>
              );
            })}
          </div>
        ) : (
          <div className="space-y-4 bg-[#f2f4f7] px-4 py-5 sm:px-6 sm:py-6">
            {willRaise.length > 0 && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-[13px] text-amber-800">
                <TriangleAlert className="mt-px size-4 shrink-0" />
                <span>
                  Creates with {willRaise.length} exception{willRaise.length > 1 ? "s" : ""}: {willRaise.join(", ")}.
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {SECTIONS.map((sec, i) => (
                <div key={sec} className={cn("rounded-2xl border bg-white p-4 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_12px_-8px_rgb(16_24_40/0.08)] transition-[border-color,box-shadow] duration-200 hover:shadow-[0_1px_2px_rgb(16_24_40/0.05),0_12px_28px_-14px_rgb(16_24_40/0.16)] sm:p-5", sectionErrors(sec) ? "border-red-200" : "border-slate-200/80 hover:border-slate-300/80")}>
                  <div className="mb-3 flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <p className="flex items-center gap-2.5 text-[13.5px] font-semibold text-ink-900">
                      <span className="flex size-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset [&_svg]:size-3.5">{SECTION_ICON[sec]}</span>
                      {SECTION_LABEL[sec]}
                      {sectionErrors(sec) > 0 && <Badge variant="danger">{sectionErrors(sec)} to fix</Badge>}
                    </p>
                    <button type="button" onClick={() => go(i)} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-600 hover:text-brand-700">
                      <PencilLine className="size-3.5" /> Edit
                    </button>
                  </div>
                  <dl className="space-y-1.5">
                    {groupsOf(sec).flatMap((g) => g.fields).map((f) => {
                      const value = f.options ? f.options.find((o) => o.value === v(f.key))?.label ?? v(f.key) : v(f.key);
                      return (
                        <div key={f.key} className="flex items-baseline justify-between gap-3 text-[13px]">
                          <dt className="shrink-0 text-ink-400">{f.label}</dt>
                          <dd className={cn("min-w-0 truncate text-right", value ? "text-ink-800" : errors[f.key] ? "text-red-600" : "text-ink-300", f.key === "vin" && "font-mono text-[12px]")}>
                            {value || (errors[f.key] ? "Missing" : "—")}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                </div>
              ))}
            </div>

            {/* Marked highest risk (from the footer button): a risk check goes to the Checker before Generate PO. */}
            {highRisk && (
              <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50/70 px-4 py-3.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                  <ShieldAlert className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-semibold text-amber-900">Marked highest risk</p>
                  <p className="text-[12.5px] text-amber-800">A risk check (inspection) goes to the Checker when you create the order. Generate PO unlocks once the Checker verifies it.</p>
                  {riskNote && (
                    <p className="mt-2 rounded-lg border-l-[3px] border-amber-300 bg-white/80 px-3 py-2 text-[13px] text-ink-700">
                      <span className="mb-0.5 block text-[10.5px] font-semibold tracking-[0.08em] text-amber-700 uppercase">Note to the Checker</span>
                      {riskNote}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setHighRisk(false);
                    setRiskNote("");
                  }} className="shrink-0 text-[12.5px] font-semibold text-amber-800 underline-offset-2 hover:underline">
                  Undo
                </button>
              </div>
            )}
          </div>
        )}

        <footer className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-7">
          <Button variant="secondary" leftIcon={<ArrowLeft />} onClick={() => go(step - 1)} disabled={step === 0}>
            Back
          </Button>
          <div className="flex items-center gap-3">
            {/* Review only: found an error or something missing? Save the order with an exception instead. */}
            {step === REVIEW && (
              <Button variant="secondary" leftIcon={<TriangleAlert />} onClick={() => setRaising(true)} className="text-red-600 hover:text-red-700">
                Raise exception
              </Button>
            )}
            {/* Review only: send a risk check to the Checker (asks to confirm first). */}
            {step === REVIEW && !highRisk && (
              <Button variant="secondary" leftIcon={<ShieldAlert />} onClick={() => {
                  setRiskDraft(riskNote);
                  setConfirmRisk(true);
                }}
                className="text-amber-700 hover:text-amber-800"
              >
                Mark highest risk
              </Button>
            )}
            {step < REVIEW && <span className="hidden text-caption sm:inline">Next: {steps[step + 1].label}</span>}
            {step < REVIEW ? (
              <Button size="lg" rightIcon={<ArrowRight />} onClick={next}>
                Continue
              </Button>
            ) : (
              <Button size="lg" loading={saving} onClick={submit}>
                Create order
              </Button>
            )}
          </div>
        </footer>
      </motion.section>

      <Modal
        open={confirmRisk}
        onClose={() => setConfirmRisk(false)}
        title="Mark highest risk?"
        description={`${v("year")} ${v("make")} ${v("model")}`.trim() + (v("vin") ? ` · ${v("vin").toUpperCase()}` : "")}
        icon={<ShieldAlert />}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmRisk(false)}>
              Cancel
            </Button>
            <Button
              leftIcon={<ShieldAlert />}
              disabled={!riskDraft.trim()}
              onClick={() => {
                setHighRisk(true);
                setRiskNote(riskDraft.trim());
                setConfirmRisk(false);
                toast.success("Marked highest risk", "The risk check and your note go to the Checker when you create the order.");
              }}
            >
              Mark highest risk
            </Button>
          </>
        }
      >
        <ul className="space-y-2.5 text-[13.5px] text-ink-700">
          {[
            "A risk check (inspection) is sent to the Checker when the order is created — maker-checker.",
            "The order goes straight to My work queue › Awaiting Checker — Pricing & PO opens once the risk check passes.",
            "Generate PO stays locked until the Checker passes the inspection. If it fails, a blocking exception comes back to you.",
          ].map((t) => (
            <li key={t} className="flex items-start gap-2.5">
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-amber-600" />
              {t}
            </li>
          ))}
        </ul>
        <div className="mt-5">
        <Field label="Note for the Checker" required hint="Why is this order highest risk? The Checker sees this with the request.">
          <Textarea
            rows={3}
            value={riskDraft}
            onChange={(e) => setRiskDraft(e.target.value)}
            placeholder="e.g. Chassis number was re-stamped — please inspect before the PO"
            autoFocus
          />
        </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={confirmCreate}
        onClose={() => setConfirmCreate(false)}
        onYes={create}
        icon={<ClipboardCheck />}
        title="Create this order?"
        body={
          highRisk
            ? "The order is saved and a risk check (inspection) goes to the Checker. Generate PO unlocks once it passes."
            : "The order is saved with an AH reference and goes to Price & PO, where the price breakdown is set and the PO generated."
        }
        to={highRisk ? "Checker · Awaiting Checker" : "Price & PO"}
        facts={[
          { label: "Vehicle", value: `${v("year")} ${v("make")} ${v("model")}`.trim() },
          { label: "Chassis / VIN", value: v("vin").toUpperCase(), mono: true },
          { label: "Customer", value: v("customer_name") },
          ...(highRisk && riskNote ? [{ label: "Note to the Checker", value: riskNote }] : []),
          ...(willRaise.length ? [{ label: "Exceptions", value: willRaise.join(", ") }] : []),
        ]}
        yesLabel="Create order"
      />

      <CreatedModal
        created={created}
        onView={() => {
          if (!created) return;
          const id = created.id;
          startNew();
          router.push(`/queue/${id}`);
        }}
        onNew={startNew}
      />

      <RaiseExceptionModal
        db={db}
        open={raising}
        onClose={() => setRaising(false)}
        run={run}
        subject={`New order${v("vin") ? ` · ${v("vin").toUpperCase()}` : ""}${v("customer_name") ? ` · ${v("customer_name")}` : ""} — saved with what's filled in so far`}
        onRaise={(ex) => {
          const actor = { id: user.id, role: user.role };
          try {
            const id = captureOrderWithException(actor, { ...buildOrderInput(db, data, actor, "manual"), highRisk }, ex);
            toast.success("Order saved with an exception", `${id} · sent to ${ex.ownerRole === "employee" ? "Employee" : ex.ownerRole === "finance" ? "Finance" : "Checker"}`);
            startNew();
            router.push("/exceptions");
            return true;
          } catch (e) {
            toast.error("Couldn't save the order", e instanceof Error ? e.message : String(e));
            return false;
          }
        }}
      />
    </div>
  );
}
