"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Building2, CarFront, Check, CircleAlert, CircleCheck, ClipboardList, FileCheck2, FileSpreadsheet, PencilLine, Ship, Sparkles, TriangleAlert, UserCheck } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { Badge } from "@/components/ui/Badge";
import { Button, Checkbox, Field, Input, Select, Textarea } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { EvidenceSlot, toEvidence } from "@/components/domain/EvidenceSlot";
import { NoAccess } from "./NoAccess";
import { BulkUpload } from "./ImportOrdersPage";
import { can } from "@/domain/permissions";
import { findDuplicate, isValidChassis } from "@/domain/orders";
import { buildOrderInput, fieldErrors, isRequired, isYes, matchCustomer, ORDER_FIELDS, SECTION_LABEL, type CsvColumn, type OrderFieldSection } from "@/domain/imports";
import { captureOrder } from "@/store/db";
import { sampleOrder } from "@/mocks/sampleOrder";
import type { SessionUser } from "@/types/auth";
import type { Database, Evidence } from "@/types/domain";

type Mode = "manual" | "bulk";

/**
 * `/orders/new` opens on the choice screen; `/orders/import` opens straight on
 * Bulk upload. Choosing an option pushes a history entry, so Back returns here.
 */
export function NewOrderPage({ initialMode = null }: { initialMode?: Mode | null }) {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "orders.capture")) return <NoAccess />;
  return <CreateOrder db={db} user={user} initialMode={initialMode} />;
}

/* ----------------------------------------------------------- Page + modes */

const OPTIONS: { mode: Mode; title: string; description: string; cta: string; icon: ReactNode }[] = [
  {
    mode: "manual",
    title: "Create order",
    description: "Fill one form for a single order.",
    cta: "Open the form",
    icon: <PencilLine />,
  },
  {
    mode: "bulk",
    title: "Bulk upload (CSV)",
    description: "Upload one file for many orders and customers.",
    cta: "Upload a file",
    icon: <FileSpreadsheet />,
  },
];

function CreateOrder({ db, user, initialMode }: { db: Database; user: SessionUser; initialMode: Mode | null }) {
  const canBulk = can(user.role, "orders.import");
  const router = usePortalRouter();
  // The URL is the source of truth: /orders/new = choice screen, ?type=manual = form,
  // /orders/import = bulk upload. (Next.js keeps page state between visits, so a
  // stored choice would otherwise reappear the next time the page is opened.)
  const type = useSearchParams().get("type");
  const mode: Mode | null = !canBulk ? "manual" : initialMode ?? (type === "manual" ? "manual" : null);

  function choose(m: Mode) {
    if (m === mode) return;
    router.push(m === "bulk" ? "/orders/import" : "/orders/new?type=manual", { scroll: false });
  }

  const options = OPTIONS.filter((o) => o.mode === "manual" || canBulk);

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <Link href="/orders" className="group mb-4 inline-flex items-center gap-1.5 text-[13px] text-ink-500 hover:text-ink-900">
        <ArrowLeft className="size-4 transition-transform group-hover:-translate-x-0.5" />
        Orders
      </Link>

      {mode === null ? (
        <>
          <div className="mb-7">
            <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">Create order</h2>
            <p className="mt-1 text-sm text-ink-500">How would you like to add orders? Both use the same fields, and every new order goes straight to Finance for billing verification.</p>
          </div>
          <div className="grid gap-5 md:grid-cols-2">
            {options.map((o, i) => (
              <motion.div key={o.mode} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.06 * i }}>
                <ChoiceCard option={o} onSelect={() => choose(o.mode)} />
              </motion.div>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">{mode === "manual" ? "Create order" : "Bulk upload (CSV)"}</h2>
            </div>
            {canBulk && (
              <div role="tablist" aria-label="Create orders by" className="inline-flex shrink-0 self-start rounded-full bg-slate-100 p-1 ring-1 ring-slate-200/70 ring-inset lg:self-auto">
                {options.map((o) => (
                  <button
                    key={o.mode}
                    type="button"
                    role="tab"
                    aria-selected={mode === o.mode}
                    onClick={() => choose(o.mode)}
                    className={cn(
                      "inline-flex h-9 items-center gap-2 rounded-full px-4 text-[13px] font-medium transition-[background-color,color,box-shadow] duration-300 ease-out [&_svg]:size-4",
                      mode === o.mode ? "bg-white text-ink-900 shadow-sm ring-1 ring-slate-900/5" : "text-ink-500 hover:text-ink-900",
                    )}
                  >
                    {o.icon}
                    {o.title}
                  </button>
                ))}
              </div>
            )}
          </div>
          <motion.div key={mode} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
            {mode === "manual" ? <ManualForm db={db} user={user} /> : <BulkUpload db={db} user={user} />}
          </motion.div>
        </>
      )}
    </motion.div>
  );
}

/** Large option on the choice screen. */
function ChoiceCard({ option, onSelect }: { option: (typeof OPTIONS)[number]; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="group relative flex h-full w-full flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-6 text-left shadow-[0_2px_12px_rgba(0,0,0,0.03)] transition-[border-color,box-shadow] duration-300 ease-out hover:border-brand-200 hover:shadow-[0_14px_36px_-20px_rgb(190_42_46/0.4)] focus-visible:ring-2 focus-visible:ring-brand-600/30 focus-visible:outline-none sm:p-7"
    >
      <span aria-hidden className="pointer-events-none absolute -top-16 -right-16 size-48 rounded-full bg-brand-100/0 blur-3xl transition-colors duration-500 group-hover:bg-brand-100/60" />
      <span className="relative flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-md shadow-brand-900/20 [&_svg]:size-6">{option.icon}</span>
      <span className="relative mt-5 text-[19px] font-medium tracking-[-0.015em] text-ink-900">{option.title}</span>
      <span className="relative mt-1 text-[13.5px] text-ink-500">{option.description}</span>
      <span className="relative mt-auto pt-6">
        <span className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-brand-600 transition-colors duration-300 group-hover:text-brand-700">
          {option.cta}
          <ArrowRight className="size-4 transition-transform duration-300 ease-out group-hover:translate-x-0.5" />
        </span>
      </span>
    </button>
  );
}

/* ------------------------------------------------------------ Manual form */

const SECTION_META: Record<OrderFieldSection, { description: string; icon: ReactNode }> = {
  order: { description: "Reference, notes and stock check", icon: <ClipboardList /> },
  customer: { description: "Buyer / consignee — an existing customer is matched by name", icon: <Building2 /> },
  vehicle: { description: "Identity is checked for format and duplicates", icon: <CarFront /> },
  freight: { description: "Vessel, voyage, ports and inland delivery", icon: <Ship /> },
  evidence: { description: "Attach the document, or enter its reference", icon: <FileCheck2 /> },
};
const SECTIONS = Object.keys(SECTION_LABEL) as OrderFieldSection[];
const WIDE = new Set(["source_ref", "notes", "customer_name", "vin", "delivery_address", "stock_check"]);
const CUSTOMER_KEYS = ["customer_type", "contact", "email", "phone", "region"] as const;

function CheckRow({ ok, warn, label, detail }: { ok: boolean; warn?: boolean; label: string; detail?: string }) {
  return (
    <li className="flex items-start gap-2.5">
      {ok ? (
        <CircleCheck className="mt-px size-4 shrink-0 text-sage-600" />
      ) : warn ? (
        <TriangleAlert className="mt-px size-4 shrink-0 text-amber-500" />
      ) : (
        <CircleAlert className="mt-px size-4 shrink-0 text-slate-300" />
      )}
      <span>
        <span className={cn("block text-[13px] font-medium", ok ? "text-ink-800" : warn ? "text-amber-800" : "text-ink-500")}>{label}</span>
        {detail && <span className="text-caption block">{detail}</span>}
      </span>
    </li>
  );
}

const DEFAULTS: Record<string, string> = { customer_type: "dealer", region: "Auckland", make: "Toyota", year: String(new Date().getFullYear() - 5), origin_port: "Nagoya", destination_port: "Auckland", transporter: "KiwiHaul Logistics", stock_check: "no" };

function ManualForm({ db, user }: { db: Database; user: SessionUser }) {
  const router = usePortalRouter();
  const vessels = useMemo(() => [...new Set(db.orders.map((o) => o.voyage.vessel))].sort(), [db]);
  const [data, setData] = useState<Record<string, string>>({ ...DEFAULTS, vessel: vessels[0] ?? "" });
  const [files, setFiles] = useState<{ export_certificate: Evidence | null; biosecurity: Evidence | null }>({ export_certificate: null, biosecurity: null });
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  /** Current step: 0–4 are the sections, 5 is Review & create. */
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [touched, setTouched] = useState<Set<OrderFieldSection>>(new Set());

  const v = (k: string) => (data[k] ?? "").trim();
  const set = (k: string, value: string) => setData((d) => ({ ...d, [k]: value }));
  const errors = fieldErrors(db, data);
  const sectionOf = (k: string) => ORDER_FIELDS.find((f) => f.key === k)?.section;
  const err = (k: string) => (submitted || touched.has(sectionOf(k)!) ? errors[k] : undefined);
  const sectionErrors = (sec: OrderFieldSection) => ORDER_FIELDS.filter((f) => f.section === sec && errors[f.key]).length;
  const REVIEW = SECTIONS.length;

  function go(i: number) {
    setStep(i);
    setReached((r) => Math.max(r, i));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function next() {
    const sec = SECTIONS[step];
    if (sectionErrors(sec)) {
      setTouched((t) => new Set(t).add(sec));
      toast.error(`Check ${SECTION_LABEL[sec].toLowerCase()}`, `${sectionErrors(sec)} field${sectionErrors(sec) > 1 ? "s" : ""} to fix before you continue.`);
      return;
    }
    go(step + 1);
  }

  const existing = matchCustomer(db, v("customer_name"));
  const vinOk = isValidChassis(v("vin"));
  const dupe = v("vin") ? findDuplicate(db, v("vin")) : undefined;
  const hasExport = !!files.export_certificate || !!v("export_certificate_ref");
  const hasBio = !!files.biosecurity || !!v("biosecurity_ref");
  const willRaise = [
    v("vin") && !vinOk && "Chassis format",
    dupe && `Duplicate of ${dupe.id}`,
    db.settings.requiredFields.exportCertificate && !hasExport && "Export certificate",
    db.settings.requiredFields.biosecurity && !hasBio && "Biosecurity clearance",
  ].filter(Boolean) as string[];

  /** Typing an existing customer's name fills their details (the same match the CSV uses). */
  function setCustomerName(name: string) {
    const match = matchCustomer(db, name);
    setData((d) => ({
      ...d,
      customer_name: name,
      ...(match ? { customer_type: match.type, contact: match.contact, email: match.email, phone: match.phone, region: match.region } : {}),
    }));
  }

  /** Fill every section with a fresh set of details (never the same as the last press). */
  function autoFill() {
    setData(sampleOrder(db, vessels));
    setFiles({ export_certificate: null, biosecurity: null });
    setTouched(new Set());
    setSubmitted(false);
    setReached(REVIEW);
    toast.success("Details filled", "All sections are filled — check them, then create the order.");
  }

  function submit() {
    setSubmitted(true);
    if (Object.keys(errors).length) {
      const first = SECTIONS.findIndex((sec) => sectionErrors(sec) > 0);
      toast.error("Some details are missing", `Check ${SECTION_LABEL[SECTIONS[first]].toLowerCase()}.`);
      go(first);
      return;
    }
    setSaving(true);
    const actor = { id: user.id, role: user.role };
    const docs = [files.export_certificate, files.biosecurity].filter((d): d is Evidence => !!d);
    const id = captureOrder(actor, buildOrderInput(db, data, actor, "manual", docs));
    toast.success(
      `${id} created`,
      `Sent to Finance for billing verification${willRaise.length ? ` · ${willRaise.length} exception${willRaise.length > 1 ? "s" : ""} raised` : ""}${isYes(data.stock_check) ? " · stock check sent to the checker" : ""}.`,
    );
    // Next.js keeps this page's state between visits — start the next order clean.
    setData({ ...DEFAULTS, vessel: vessels[0] ?? "" });
    setFiles({ export_certificate: null, biosecurity: null });
    setSubmitted(false);
    setSaving(false);
    setStep(0);
    setReached(0);
    setTouched(new Set());
    router.push(`/orders/${id}`);
  }

  function renderField(f: CsvColumn) {
    const id = `f-${f.key}`;
    const required = isRequired(db, f);
    const wide = WIDE.has(f.key);
    if (f.type === "yesno") {
      return (
        <div key={f.key} className="sm:col-span-2">
          <Checkbox
            id={id}
            checked={isYes(data[f.key])}
            onChange={(e) => set(f.key, e.target.checked ? "yes" : "no")}
            label={f.label}
            description="Vehicle not showing in stock? A checker will look and mark it Found or Not found — you’ll see the answer on the order."
          />
        </div>
      );
    }
    if (f.section === "evidence") {
      const kind = f.key === "export_certificate_ref" ? "export_certificate" : "biosecurity";
      return (
        <div key={f.key} className="space-y-2 sm:col-span-2">
          <EvidenceSlot
            label={f.label}
            description={kind === "export_certificate" ? "Deregistration / export certificate from the origin country" : "BMSB treatment and inspection clearance"}
            file={files[kind]}
            onAttach={(file) => setFiles((x) => ({ ...x, [kind]: toEvidence(file, kind, user.id) }))}
            onRemove={() => setFiles((x) => ({ ...x, [kind]: null }))}
          />
          {!files[kind] && (
            <Input id={id} aria-label={`${f.label} reference`} value={data[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} placeholder={`or enter the reference, e.g. ${f.example}`} className="h-9 text-[13px]" />
          )}
        </div>
      );
    }
    let control: ReactNode;
    if (f.type === "select") {
      control = <Select id={id} value={data[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} options={f.options ?? []} />;
    } else if (f.key === "notes") {
      control = <Textarea id={id} value={data[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} placeholder="Anything Finance or the team should know" />;
    } else {
      control = (
        <Input
            id={id}
            type={f.type === "date" ? "date" : f.type === "email" ? "email" : "text"}
            inputMode={f.type === "number" ? "numeric" : undefined}
            autoComplete="off"
            value={data[f.key] ?? ""}
            invalid={!!err(f.key) || (f.key === "vin" && !!v("vin") && !vinOk)}
            placeholder={`e.g. ${f.example}`}
            className={cn(f.key === "vin" && "font-mono tracking-wide uppercase placeholder:normal-case placeholder:font-sans")}
            onChange={(e) => (f.key === "customer_name" ? setCustomerName(e.target.value) : set(f.key, f.key === "vin" ? e.target.value.toUpperCase() : e.target.value))}
            rightSlot={f.key === "vin" && v("vin") ? vinOk ? <CircleCheck className="mr-1 size-4 text-sage-600" /> : <CircleAlert className="mr-1 size-4 text-amber-500" /> : undefined}
          />
      );
    }
    return (
      <Field
        key={f.key}
        htmlFor={id}
        label={f.label}
        required={required}
        error={err(f.key)}
        hint={f.key === "customer_name" && existing ? undefined : f.key === "vin" && v("vin") ? (vinOk ? "Format looks right" : f.hint) : f.type === "date" ? undefined : f.hint}
        className={cn(wide && "sm:col-span-2")}
      >
        {control}
      </Field>
    );
  }

  const fieldsOf = (sec: OrderFieldSection) =>
    ORDER_FIELDS.filter((f) => f.section === sec).map((f) => (
      <Fragment key={f.key}>
        {renderField(f)}
        {f.key === "customer_name" && existing && (
          <p className="-mt-2 flex items-center gap-1.5 text-[12.5px] text-sage-700 sm:col-span-2">
            <UserCheck className="size-3.5" /> Existing customer — details filled from their record
          </p>
        )}
        {f.key === "vin" && dupe && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-3 text-[13px] text-amber-800 sm:col-span-2">
            <TriangleAlert className="mt-px size-4 shrink-0" />
            <span>
              Same chassis as{" "}
              <Link href={`/orders/${dupe.id}`} className="font-medium underline underline-offset-2">
                {dupe.id}
              </Link>{" "}
              ({dupe.customer.name}). It will be created with a blocking duplicate exception — nothing is merged automatically.
            </span>
          </div>
        )}
      </Fragment>
    ));

  const steps = [...SECTIONS.map((sec) => SECTION_LABEL[sec]), "Review & create"];

  const pct = Math.round((step / (steps.length - 1)) * 100);
  const preview = [
    { label: "Customer", value: v("customer_name") },
    { label: "Route", value: v("origin_port") && v("destination_port") ? `${v("origin_port")} → ${v("destination_port")}` : "" },
    { label: "ETA", value: v("eta") },
  ];

  return (
    <div className="grid gap-5 lg:grid-cols-[272px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)]">
      {/* Step rail */}
      <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
        <nav aria-label="Order steps" className={cn(cardSurface, "p-5 hover:translate-y-0")}>
          <p className="text-overline">New order</p>
          <div className="mt-1 flex items-baseline justify-between gap-3">
            <p className="text-[15px] font-medium tracking-[-0.01em] text-ink-900">
              Step {step + 1} of {steps.length}
            </p>
            <span className="text-[12px] text-ink-400 tabular-nums">{pct}%</span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <motion.div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-700" initial={false} animate={{ width: `${Math.max(pct, 4)}%` }} transition={{ duration: 0.45, ease: "easeOut" }} />
          </div>

          <ol className="mt-5 space-y-1">
            {steps.map((label, i) => {
              const done = i < step || (i <= reached && i !== step && (i === REVIEW || !sectionErrors(SECTIONS[i])));
              const current = i === step;
              const open = i <= reached;
              const bad = i < REVIEW && touched.has(SECTIONS[i]) && sectionErrors(SECTIONS[i]) > 0;
              const description = i < REVIEW ? SECTION_META[SECTIONS[i]].description : "Check everything, then create";
              return (
                <li key={label} className="relative">
                  {i < steps.length - 1 && (
                    <span aria-hidden className={cn("absolute top-10 bottom-[-6px] left-[23px] w-px", i < reached ? "bg-sage-300" : "bg-slate-200")} />
                  )}
                  <button
                    type="button"
                    disabled={!open}
                    onClick={() => go(i)}
                    aria-current={current ? "step" : undefined}
                    className={cn(
                      "relative flex w-full items-start gap-3 rounded-xl px-2 py-2.5 text-left transition-colors duration-300",
                      current ? "bg-brand-50/70" : open ? "hover:bg-slate-50" : "cursor-not-allowed",
                    )}
                  >
                    <span
                      className={cn(
                        "flex size-8 shrink-0 items-center justify-center rounded-full text-[12px] font-medium ring-1 transition-colors duration-300",
                        current
                          ? "bg-brand-600 text-white shadow-sm shadow-brand-900/20 ring-brand-600"
                          : bad
                            ? "bg-red-50 text-red-600 ring-red-200"
                            : done
                              ? "bg-sage-50 text-sage-700 ring-sage-200"
                              : "bg-white text-ink-400 ring-slate-200",
                      )}
                    >
                      {done && !current && !bad ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className="min-w-0 pt-0.5">
                      <span className={cn("block text-[13.5px]", current ? "font-medium text-ink-900" : open ? "text-ink-700" : "text-ink-400")}>{label}</span>
                      <span className="text-caption hidden truncate lg:block">{bad ? `${sectionErrors(SECTIONS[i])} to fix` : description}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {step === REVIEW ? (
          // Review: the summary with Create order sits in the rail, beside the details.
        <section className={cn(cardSurface, cardPadding, "hover:translate-y-0 sm:p-6")}>
          <p className="text-overline">Order summary</p>
          <div className="mt-3 flex items-center gap-3">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-md shadow-brand-900/20">
              <CarFront className="size-6" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-medium tracking-[-0.01em] text-ink-900">{v("model") ? `${v("year")} ${v("make")} ${v("model")}` : "New vehicle"}</p>
              <p className="truncate font-mono text-[12px] text-ink-500">{v("vin") || "Chassis not entered"}</p>
            </div>
          </div>
          <dl className="mt-4 space-y-2 rounded-xl bg-slate-50 p-3.5 text-[13px]">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-400">Customer</dt>
              <dd className="truncate text-ink-800">{v("customer_name") || "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-400">Route</dt>
              <dd className="truncate text-ink-800">
                {v("origin_port") || "—"} → {v("destination_port") || "—"}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-400">Vessel</dt>
              <dd className="truncate text-ink-800">{v("vessel").replace("MV ", "") || "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-400">Created by</dt>
              <dd className="text-ink-800">{user.name}</dd>
            </div>
          </dl>

          <p className="text-overline mt-5 mb-3">Checks</p>
          <ul className="space-y-2.5">
            <CheckRow ok={!CUSTOMER_KEYS.some((k) => errors[k]) && !errors.customer_name} label={existing ? "Existing customer" : "Customer details"} />
            <CheckRow ok={!!v("vin") && vinOk} warn={!!v("vin") && !vinOk} label="Chassis format" detail={v("vin") && !vinOk ? "Will raise a validation exception" : undefined} />
            <CheckRow ok={!!v("vin") && !dupe} warn={!!dupe} label="Duplicate check" detail={dupe ? `Matches ${dupe.id}` : undefined} />
            <CheckRow ok={hasExport && hasBio} warn={!hasExport || !hasBio} label="Evidence complete" detail={!hasExport || !hasBio ? "Missing evidence blocks release" : undefined} />
          </ul>

          {willRaise.length > 0 && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-3 text-[12.5px] text-amber-800">
              Creates with {willRaise.length} exception{willRaise.length > 1 ? "s" : ""}: {willRaise.join(", ")}.
            </div>
          )}

          <Button className="mt-5" fullWidth size="lg" loading={saving} onClick={submit}>
            Create order
          </Button>
          <Button className="mt-2" fullWidth variant="ghost" leftIcon={<ArrowLeft />} onClick={() => go(REVIEW - 1)}>
            Back to {SECTION_LABEL[SECTIONS[REVIEW - 1]].toLowerCase()}
          </Button>
          <div className="mt-3 flex justify-center">
            <Badge variant="warning">Not yet reconciled</Badge>
          </div>
        </section>
        ) : (
          <>
            {/* Live draft preview */}
        <div className={cn(cardSurface, "hidden p-5 hover:translate-y-0 lg:block")}>
          <div className="flex items-center justify-between gap-2">
            <p className="text-overline">Draft</p>
            <Badge variant="warning">Not yet reconciled</Badge>
          </div>
          <div className="mt-3 flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-md shadow-brand-900/20">
              <CarFront className="size-5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-medium text-ink-900">{v("model") ? `${v("year")} ${v("make")} ${v("model")}` : "New vehicle"}</p>
              <p className="truncate font-mono text-[11.5px] text-ink-400">{v("vin") || "Chassis not entered"}</p>
            </div>
          </div>
          <dl className="mt-4 space-y-1.5 border-t border-slate-100 pt-3.5 text-[12.5px]">
            {preview.map((x) => (
              <div key={x.label} className="flex justify-between gap-3">
                <dt className="text-ink-400">{x.label}</dt>
                <dd className={cn("truncate text-right", x.value ? "text-ink-700" : "text-ink-300")}>{x.value || "—"}</dd>
              </div>
            ))}
          </dl>
        </div>
          </>
        )}
      </aside>

      <motion.div key={step} className="min-w-0" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
        {step < REVIEW ? (
          <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
            <header className="relative overflow-hidden border-b border-slate-100 bg-gradient-to-br from-slate-50 via-white to-white px-6 py-5 sm:px-8 sm:py-6">
              <span aria-hidden className="pointer-events-none absolute -top-20 -right-16 size-56 rounded-full bg-brand-100/50 blur-3xl" />
              <div className="relative flex items-start justify-between gap-4">
                <div className="flex items-start gap-4">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-md shadow-brand-900/20 [&_svg]:size-[22px]">
                    {SECTION_META[SECTIONS[step]].icon}
                  </span>
                  <div>
                    <p className="text-overline">
                      Step {step + 1} of {steps.length}
                    </p>
                    <h3 className="mt-0.5 text-[19px] font-medium tracking-[-0.015em] text-ink-900">{SECTION_LABEL[SECTIONS[step]]}</h3>
                    <p className="mt-0.5 text-[13px] text-ink-500">{SECTION_META[SECTIONS[step]].description}</p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="hidden text-[12px] text-ink-400 sm:inline">
                    <span className="text-brand-600">*</span> Required
                  </span>
                  <Button variant="secondary" size="sm" leftIcon={<Sparkles />} onClick={autoFill}>
                    Auto-fill
                  </Button>
                </div>
              </div>
            </header>

            <div className="grid gap-x-5 gap-y-5 px-6 py-6 sm:grid-cols-2 sm:px-8 sm:py-7">{fieldsOf(SECTIONS[step])}</div>

            <footer className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:px-8">
              <Button variant="ghost" leftIcon={<ArrowLeft />} onClick={() => go(step - 1)} disabled={step === 0}>
                Back
              </Button>
              <div className="flex items-center gap-3">
                <span className="hidden text-caption sm:inline">{step === REVIEW - 1 ? "Last section" : `Next: ${SECTION_LABEL[SECTIONS[step + 1]]}`}</span>
                <Button rightIcon={<ArrowRight />} onClick={next}>
                  {step === REVIEW - 1 ? "Review order" : "Continue"}
                </Button>
              </div>
            </footer>
          </section>
        ) : (
          <div>
            {/* What will be created, section by section */}
            <section className={cn(cardSurface, cardPadding, "hover:translate-y-0 sm:p-6")}>
              <h3 className="text-section-title">Review your order</h3>
              <p className="text-caption mt-0.5">Check each section; edit any of them before you create the order.</p>
              <div className="mt-5 divide-y divide-slate-100">
                {SECTIONS.map((sec, i) => {
                  const filled = ORDER_FIELDS.filter((f) => f.section === sec);
                  return (
                    <div key={sec} className="py-4 first:pt-0 last:pb-0">
                      <div className="mb-2 flex items-center justify-between gap-3">
                        <p className="flex items-center gap-2 text-[13.5px] font-medium text-ink-800">
                          <span className="text-ink-400 [&_svg]:size-4">{SECTION_META[sec].icon}</span>
                          {SECTION_LABEL[sec]}
                          {sectionErrors(sec) > 0 && <Badge variant="danger">{sectionErrors(sec)} to fix</Badge>}
                        </p>
                        <button type="button" onClick={() => go(i)} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-600 hover:text-brand-700">
                          <PencilLine className="size-3.5" /> Edit
                        </button>
                      </div>
                      <dl className="grid gap-x-8 gap-y-1.5 sm:grid-cols-2">
                        {filled.map((f) => {
                          const kind = f.key === "export_certificate_ref" ? "export_certificate" : f.key === "biosecurity_ref" ? "biosecurity" : null;
                          const value = kind
                            ? files[kind]?.fileName ?? (v(f.key) ? `Ref ${v(f.key)}` : "")
                            : f.type === "yesno"
                              ? isYes(data[f.key])
                                ? "Yes"
                                : "No"
                              : f.options
                                ? f.options.find((o) => o.value === v(f.key))?.label ?? v(f.key)
                                : v(f.key);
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
                  );
                })}
              </div>
            </section>

          </div>
        )}
      </motion.div>
    </div>
  );
}
