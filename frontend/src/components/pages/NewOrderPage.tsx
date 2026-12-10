/* eslint-disable @next/next/no-img-element -- uploaded preview thumbnails use data URLs */
"use client";

import { FieldGroupCard } from "@/components/domain/FieldGroupCard";
import { cardSurface } from "@/lib/surfaces";
import { Fragment, useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Building2, CarFront, Check, CircleAlert, ClipboardCheck, CircleCheck, ImagePlus, KeyRound, PencilLine, Ship, ShieldAlert, Sparkles, TriangleAlert, UserCheck, X } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { cn } from "@/lib/cn";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { Badge } from "@/components/ui/Badge";
import { Button, Checkbox, Field, Input, Select, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { toast } from "@/components/ui/Toast";
import { NoAccess } from "./NoAccess";
import { BulkUpload } from "./ImportOrdersPage";
import { can } from "@/domain/permissions";
import { findDuplicate, isValidChassis } from "@/domain/orders";
import { groupFields } from "@/domain/orderFields";
import { buildOrderInput, CREATE_FIELDS, fieldErrors, isRequired, matchCustomer, SECTION_LABEL, type CsvColumn, type OrderFieldSection } from "@/domain/imports";
import { captureOrderToPoQueue, captureOrderWithException } from "@/store/db";
import type { CustomerAccountCreated } from "@/domain/customers";
import { RaiseExceptionModal } from "@/components/domain/RaiseException";
import { ConfirmDialog, SuccessDialog } from "@/components/domain/ConfirmDialogs";
import { sampleOrder } from "@/mocks/sampleOrder";
import type { SessionUser } from "@/types/auth";
import type { Database, VehicleImage } from "@/types/domain";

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
      {manual ? (
        <>
          <BackLink href="/orders">Orders</BackLink>
          <div className="mb-5">
            <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink-900">Create order</h2>
          </div>
          <ManualForm db={db} user={user} />
        </>
      ) : (
        <>
          <div className="mb-2.5 flex flex-wrap items-center gap-3">
            <BackLink href="/orders" className="mb-0 h-8 pr-3 pl-2.5 text-[12.5px]">
              Orders
            </BackLink>
            <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink-900">Bulk upload</h2>
          </div>
          <BulkUpload db={db} user={user} />
        </>
      )}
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

/**
 * Shipping › Documents repeats what the Buyer step already asked for: the document
 * consignee is the buyer unless the order says otherwise. Each pair is kept in step
 * while "Document consignee is the buyer" is ticked, so nothing is typed twice.
 */
const DOC_FROM_BUYER: [buyerKey: string, docKey: string][] = [
  ["customer_name", "consignee_name"],
  ["phone", "consignee_phone"],
  ["email", "consignee_email"],
  ["buyer_address", "consignee_address"],
];
const DOC_MIRRORED = new Set(DOC_FROM_BUYER.map(([, doc]) => doc));

/** The buyer's details copied onto the document consignee. */
const mirrorBuyer = (d: Record<string, string>): Record<string, string> => ({
  ...d,
  ...Object.fromEntries(DOC_FROM_BUYER.map(([buyer, doc]) => [doc, d[buyer] ?? ""])),
});

/**
 * Heads the Documents group. Ticked (the default) the consignee fields follow the Buyer
 * step and stay read-only; unticked they open up, keeping the buyer's details as a
 * starting point for a different consignee.
 */
function SameAsBuyer({ on, buyer, onChange }: { on: boolean; buyer: string; onChange: (on: boolean) => void }) {
  return (
    <div className={cn(FULL_SPAN, "rounded-xl border px-3.5 py-3 transition-colors duration-200", on ? "border-sage-200 bg-sage-50/60" : "border-slate-200 bg-slate-50")}>
      <Checkbox
        id="same-as-buyer"
        checked={on}
        onChange={(e) => onChange(e.target.checked)}
        label="Document consignee is the buyer"
        description={
          on
            ? `Filled from ${buyer || "the Buyer step"} and kept in step with it. Untick to send the documents to someone else.`
            : "Typed below — the buyer's details are copied in as a starting point."
        }
      />
    </div>
  );
}

type Created = {
  id: string;
  vehicle: string;
  vin: string;
  customer: string;
  exceptions: string[];
  stopped?: string;
  highRisk?: boolean;
  riskNote?: string;
  /** Set when this order opened the buyer's Customer portal account — shown here once. */
  account?: CustomerAccountCreated;
};

/** Shown over the Review step after Create order: what was created, where it went, and what to do next. */
function CreatedModal({ created: c, onView, onNew }: { created: Created | null; onView: () => void; onNew: () => void }) {
  return (
    <SuccessDialog
      open={!!c}
      // Carries the buyer's temporary password and a choice of next step — it waits to be read.
      autoCloseMs={0}
      onClose={onNew}
      title={c?.highRisk && !c.stopped ? "Order created · risk check sent" : "Order created"}
      body={
        c?.stopped
          ? "Saved to Price & PO, marked Blocked: an exception stops it being priced until it's resolved."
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
          <Button variant="secondary" size="lg" leftIcon={<PencilLine />} onClick={onNew} className="h-auto min-h-11 w-full justify-center px-3.5 py-2.5 text-center">
            Create another order
          </Button>
          <Button size="lg" rightIcon={<ArrowRight className="shrink-0" />} onClick={onView} className="order-first h-auto min-h-11 w-full justify-center px-3.5 py-2.5 text-center sm:order-none">
            {c?.highRisk && !c.stopped ? "Open in Awaiting Checker" : <>Open in Price &amp; PO</>}
          </Button>
        </>
      }
    >
      {/*
        The buyer's account was opened with this order and the temporary password emailed to
        them. It is shown here once so the employee can read it out if the email goes astray;
        it stops working the moment the buyer sets their own password.
      */}
      {c?.account && (
        <div className="rounded-xl border border-sage-200 bg-sage-50/60 px-3.5 py-3 text-left">
          <p className="flex items-center gap-2 text-[12.5px] font-semibold text-sage-800">
            <KeyRound className="size-4" />
            Customer portal access emailed
          </p>
          <p className="mt-1 break-words text-[12.5px] text-ink-600">
            {c.account.email} can now sign in on the Customer tab and follow this order. They&apos;ll be asked to choose their own password.
          </p>
          <p className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-[11.5px] font-medium text-ink-500">Temporary password</span>
            <code className="rounded-lg bg-white px-2 py-1 font-mono text-[12.5px] font-semibold tracking-wide text-ink-900 ring-1 ring-sage-200 ring-inset">{c.account.tempPassword}</code>
          </p>
        </div>
      )}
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
                ? "Resolve the exception — from the order or the Exceptions page — then set the price breakdown and generate the PO."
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
  /** Shipping › Documents: the document consignee is the buyer (the usual case) until it's unticked. */
  const [sameAsBuyer, setSameAsBuyer] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Review › Mark highest risk: the confirmation window. */
  const [confirmRisk, setConfirmRisk] = useState(false);
  /** The note to the Checker, typed in the Mark highest risk window. */
  const [riskDraft, setRiskDraft] = useState("");
  const [created, setCreated] = useState<Created | null>(null);
  /** Create order › the confirmation window. */
  const [confirmCreate, setConfirmCreate] = useState(false);
  /** Current step: Buyer, Vehicle, Shipping, then Review. Pricing and the PO happen in Price & PO. */
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [touched, setTouched] = useState<Set<OrderFieldSection>>(new Set());
  const REVIEW = SECTIONS.length;

  const v = (k: string) => (data[k] ?? "").trim();
  /** Every edit goes through here, so the document consignee follows the buyer while it's ticked. */
  const sync = (d: Record<string, string>) => (sameAsBuyer ? mirrorBuyer(d) : d);
  const set = (k: string, value: string) => setData((d) => sync({ ...d, [k]: value }));
  /** Ticked again: take the buyer's details back over the consignee fields. */
  function setSameAsBuyerAnd(on: boolean) {
    setSameAsBuyer(on);
    if (on) setData(mirrorBuyer);
  }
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
    setData((d) =>
      sync({
        ...d,
        customer_name: name,
        ...(match ? { email: match.email, phone: match.phone, buyer_address: match.address ?? d.buyer_address ?? "" } : {}),
      }),
    );
  }

  /** Fill every section with a fresh set of details (never the same as the last press). */
  function autoFill() {
    // Only what Create order asks for — the rest is filled in after creation.
    setSameAsBuyer(true);
    setData(mirrorBuyer(Object.fromEntries(Object.entries(sampleOrder(db, vessels)).filter(([k]) => CREATE_KEYS.has(k)))));
    setSubmitted(false);
    setTouched(new Set());
    setReached(REVIEW);
    toast.success("Details filled", "All steps are filled — check them, then create the order.");
  }

  /** Every step filled correctly? Otherwise jump to the first step with a problem. */
  function checkAll() {
    setSubmitted(true);
    const first = SECTIONS.findIndex((sec) => sectionErrors(sec) > 0);
    if (first >= 0) {
      toast.error("Some details are missing", `Check ${SECTION_LABEL[SECTIONS[first]].toLowerCase()}.`);
      go(first);
      return false;
    }
    return true;
  }

  function submit() {
    if (checkAll()) setConfirmCreate(true);
  }

  /**
   * Confirmed: create the order. Marked highest risk (`risk`), it's created right away with the risk check
   * and note sent to the Checker — so it shows at once in Awaiting Checker and the Checker's Pending approvals.
   */
  function create(risk?: { note: string }) {
    setConfirmCreate(false);
    setSaving(true);
    const actor = { id: user.id, role: user.role };
    const highRisk = !!risk;
    const riskNote = risk?.note;
    const input = buildOrderInput(db, data, actor, "manual");
    if (vehicleImages.length) input.vehicle = { ...input.vehicle, images: vehicleImages };
    // The order goes to Price & PO (or, highest risk, to the Checker first).
    const r = captureOrderToPoQueue(actor, { ...input, highRisk, highRiskNote: riskNote });
    // Confirm in a popup over the Review step, instead of a separate screen.
    setCreated({
      id: r.id,
      vehicle: `${v("year")} ${v("make")} ${v("model")}`,
      vin: v("vin").toUpperCase(),
      customer: v("customer_name"),
      exceptions: willRaise,
      stopped: r.stopped,
      highRisk,
      riskNote,
      account: r.account,
    });
    setSaving(false);
  }

  const [vehicleImages, setVehicleImages] = useState<VehicleImage[]>([]);
  const photoInputRef = useRef<HTMLInputElement>(null);

  function addVehiclePhotos(files: FileList | null) {
    if (!files?.length) return;
    Array.from(files).forEach((file) => {
      if (!file.type.startsWith("image/")) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result !== "string") return;
        const url = reader.result;
        const label = file.name.replace(/\.[^.]+$/, "");
        setVehicleImages((prev) => [...prev, { id: `img_${crypto.randomUUID().slice(0, 8)}`, url, label, fileName: file.name }]);
      };
      reader.readAsDataURL(file);
    });
  }

  /** Start the next order clean (Next.js keeps this page's state between visits). */
  function startNew() {
    setData({ ...DEFAULTS, vessel: vessels[0] ?? "" });
    setSameAsBuyer(true);
    setVehicleImages([]);
    setSubmitted(false);
    setStep(0);
    setReached(0);
    setTouched(new Set());
    setRiskDraft("");
    setCreated(null);
  }

  function renderField(f: CsvColumn) {
    const id = `f-${f.key}`;
    const suggestions = f.key === "vessel" ? vessels : f.suggestions;
    // Taken from the Buyer step — read-only until "Document consignee is the buyer" is unticked.
    const locked = sameAsBuyer && DOC_MIRRORED.has(f.key);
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
            disabled={locked}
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
                  {g.title === "Documents" && <SameAsBuyer on={sameAsBuyer} buyer={v("customer_name")} onChange={setSameAsBuyerAnd} />}
                  {fieldsOf(g.fields)}
                </FieldGroupCard>
              );
            })}
            {SECTIONS[step] === "vehicle" && (
              <FieldGroupCard index={groupsOf("vehicle").length + 1} title="Vehicle photos (optional)" complete={vehicleImages.length > 0} status={`${vehicleImages.length} added`}>
                <div className="space-y-3">
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      addVehiclePhotos(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  {vehicleImages.length > 0 && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {vehicleImages.map((img) => (
                        <div key={img.id} className="group relative aspect-[16/10] overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                          <img src={img.url} alt={img.label || "Vehicle photo"} className="size-full object-cover" />
                          <button
                            type="button"
                            aria-label={`Remove ${img.label || "photo"}`}
                            onClick={() => setVehicleImages((prev) => prev.filter((x) => x.id !== img.id))}
                            className="absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-full bg-white/90 text-ink-600 shadow-sm ring-1 ring-slate-200 hover:text-red-600"
                          >
                            <X className="size-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 text-[13px] font-medium text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-700"
                  >
                    <ImagePlus className="size-4" /> {vehicleImages.length ? "Add more vehicle photos" : "Upload vehicle photos"}
                  </button>
                </div>
              </FieldGroupCard>
            )}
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
          </div>
        )}

        <footer className="flex flex-col-reverse gap-2.5 border-t border-slate-100 bg-slate-50/60 px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-7">
          <Button variant="secondary" leftIcon={<ArrowLeft />} onClick={() => go(step - 1)} disabled={step === 0} className="w-full sm:w-auto">
            Back
          </Button>
          <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 sm:ml-auto sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:gap-3">
            {/* Review only: found an error or something missing? Save the order with an exception instead. */}
            {step === REVIEW && (
              <Button variant="secondary" leftIcon={<TriangleAlert />} onClick={() => setRaising(true)} className="w-full text-red-600 hover:text-red-700 sm:w-auto">
                Raise exception
              </Button>
            )}
            {/* Review only: send a risk check to the Checker (asks to confirm first). */}
            {step === REVIEW && (
              <Button variant="secondary" leftIcon={<ShieldAlert />} onClick={() => {
                  setRiskDraft("");
                  setConfirmRisk(true);
                }}
                className="w-full text-amber-700 hover:text-amber-800 sm:w-auto"
              >
                Mark highest risk
              </Button>
            )}
            {step < REVIEW && <span className="hidden text-caption sm:inline">Next: {steps[step + 1].label}</span>}
            {step < REVIEW ? (
              <Button size="lg" rightIcon={<ArrowRight />} onClick={next} className="order-first col-span-full w-full sm:order-none sm:w-auto">
                Continue
              </Button>
            ) : (
              <Button size="lg" loading={saving} onClick={submit} className="order-first col-span-full w-full sm:order-none sm:w-auto">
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
              loading={saving}
              onClick={() => {
                setConfirmRisk(false);
                // Create the order now and send the risk check to the Checker.
                if (checkAll()) create({ note: riskDraft.trim() });
              }}
            >
              Send to Checker
            </Button>
          </>
        }
      >
        <ul className="space-y-2.5 text-[13.5px] text-ink-700">
          {[
            "The order is created now and the risk check (inspection) goes straight to the Checker — maker-checker.",
            "It shows at once in My work queue › Awaiting Checker and the Checker's Pending approvals. Pricing & PO opens once it passes.",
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
        onYes={() => create()}
        icon={<ClipboardCheck />}
        title="Create this order?"
        body="The order is saved with an AH reference and goes to Price & PO, where the price breakdown is set and the PO generated."
        to="Price & PO"
        facts={[
          { label: "Vehicle", value: `${v("year")} ${v("make")} ${v("model")}`.trim() },
          { label: "Chassis / VIN", value: v("vin").toUpperCase(), mono: true },
          { label: "Customer", value: v("customer_name") },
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
            const id = captureOrderWithException(actor, buildOrderInput(db, data, actor, "manual"), ex);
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
