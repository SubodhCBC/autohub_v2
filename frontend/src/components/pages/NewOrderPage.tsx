"use client";

import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Building2, CarFront, Check, CircleAlert, ClipboardCheck, CircleCheck, ClipboardList, FileCheck2, FileSearch, FileSpreadsheet, PencilLine, Ship, Sparkles, TriangleAlert, UserCheck } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { cn } from "@/lib/cn";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses, Checkbox, Field, Input, Select, Textarea } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { EvidenceSlot, toEvidence } from "@/components/domain/EvidenceSlot";
import { NoAccess } from "./NoAccess";
import { BulkUpload, CsvDropZone, RecentUploads, UploadProblemCard, useCsvUpload } from "./ImportOrdersPage";
import { can } from "@/domain/permissions";
import { findDuplicate, isValidChassis } from "@/domain/orders";
import { buildOrderInput, fieldErrors, isRequired, isYes, matchCustomer, ORDER_FIELDS, SECTION_LABEL, type CsvColumn, type OrderFieldSection } from "@/domain/imports";
import { captureOrderToPoQueue, captureOrderWithException } from "@/store/db";
import { RaiseExceptionModal } from "@/components/domain/RaiseException";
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

const OPTIONS: { mode: Mode; title: string; icon: ReactNode }[] = [
  { mode: "manual", title: "Create order", icon: <PencilLine /> },
  { mode: "bulk", title: "Bulk upload (CSV)", icon: <FileSpreadsheet /> },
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
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className={cn(mode === "manual" && "mx-auto w-full max-w-5xl")}>
      <BackLink href="/orders">Orders</BackLink>

      {mode === null ? (
        <>
          <div className="mb-6">
            <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">Create order</h2>
          </div>
          <ChoiceScreen db={db} user={user} onManual={() => choose("manual")} />
        </>
      ) : (
        <>
          <div className="mb-6 flex items-center justify-between gap-4">
            <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">{mode === "manual" ? "Create order" : "Bulk upload (CSV)"}</h2>
            {/* Switch to the other way of adding orders. */}
            {canBulk &&
              options
                .filter((o) => o.mode !== mode)
                .map((o) => (
                  <Button key={o.mode} variant="secondary" leftIcon={o.icon} onClick={() => choose(o.mode)}>
                    {o.title}
                  </Button>
                ))}
          </div>
          <motion.div key={mode} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
            {mode === "manual" ? <ManualForm db={db} user={user} /> : <BulkUpload db={db} user={user} />}
          </motion.div>
        </>
      )}
    </motion.div>
  );
}

/**
 * Choice screen: Create order (opens the form) beside Bulk upload, whose card
 * takes the CSV directly. A processed file opens its result page; a refused one shows why here.
 */
function ChoiceScreen({ db, user, onManual }: { db: Database; user: SessionUser; onManual: () => void }) {
  const { busy, upload, problem, clearProblem } = useCsvUpload(user);
  const importOpen = db.settings.integrations.file_import !== "disabled";

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:gap-6">
        <ChoiceCard option={OPTIONS[0]} index={0}>
          <button
            type="button"
            onClick={onManual}
            className="group flex h-full w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-gradient-to-b from-slate-50/80 to-white px-6 py-10 text-center transition-colors hover:border-brand-300 hover:bg-brand-50/40 focus-visible:shadow-focus focus-visible:outline-none"
          >
            <span className="flex size-12 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-[0_6px_20px_-8px_rgb(229_39_26/0.35)] ring-1 ring-slate-200">
              <PencilLine className="size-6" />
            </span>
            <span className="mt-4 text-[13.5px] text-ink-500">Fill the form for one order</span>
            <span className={cn(buttonClasses("primary", "md"), "mt-4")}>
              Open form <ArrowRight className="transition-transform group-hover:translate-x-0.5" />
            </span>
            <span className="mt-4 text-caption">Step by step</span>
          </button>
        </ChoiceCard>
        <ChoiceCard option={OPTIONS[1]} index={1}>
          <CsvDropZone open={importOpen} busy={busy} onPick={upload} className="h-full" />
        </ChoiceCard>
      </div>
      {problem && <UploadProblemCard problem={problem} onClose={clearProblem} />}
      <RecentUploads db={db} />
    </div>
  );
}

/** Option card on the choice screen: icon + title, then its action area. */
function ChoiceCard({ option, index, children }: { option: (typeof OPTIONS)[number]; index: number; children: ReactNode }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.06 * index }}
      className="flex h-full flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)] sm:p-6"
    >
      <div className="mb-5 flex items-center gap-3.5">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-brand [&_svg]:size-5">{option.icon}</span>
        <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-ink-900">{option.title}</h3>
      </div>
      <div className="flex-1">{children}</div>
    </motion.section>
  );
}

/* ------------------------------------------------------------ Manual form */

/** Section icons. Sections and fields follow the CSV template's column order. */
const SECTION_ICON: Record<OrderFieldSection, ReactNode> = {
  order: <ClipboardList />,
  customer: <Building2 />,
  vehicle: <CarFront />,
  freight: <Ship />,
  inspection: <FileSearch />,
  evidence: <FileCheck2 />,
};
const SECTIONS = Object.keys(SECTION_LABEL) as OrderFieldSection[];
/** Fields that take the full row. */
const FULL = new Set(["notes", "stock_check", "buyer_address", "consignee_address", "vehicle_condition"]);
const FULL_SPAN = "sm:col-span-2 xl:col-span-3";

const DEFAULTS: Record<string, string> = { make: "Toyota", year: String(new Date().getFullYear() - 5), currency: "¥", origin_port: "Nagoya", destination_port: "Auckland", destination: "NEW ZEALAND", stock_check: "no" };

type Created = { id: string; vehicle: string; vin: string; customer: string; exceptions: string[]; stopped?: string };

/** Shown after Create order: what was created, where it went, and what to do next. */
function CreatedCard({ created: c, onView, onNew }: { created: Created; onView: () => void; onNew: () => void }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 8, scale: 0.99 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.35, ease: "easeOut" }}
      className="overflow-hidden rounded-2xl border border-slate-200 bg-white text-center shadow-[0_2px_12px_rgba(0,0,0,0.03)]"
    >
      <div className="px-6 pt-10 pb-8 sm:px-10">
        <motion.span
          initial={{ scale: 0.6, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.1 }}
          className="mx-auto flex size-16 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-8 ring-sage-50/60"
        >
          <CircleCheck className="size-8" />
        </motion.span>
        <h3 className="mt-5 text-[22px] font-semibold tracking-[-0.02em] text-ink-900">Order created</h3>
        <p className="mt-1 font-mono text-[14px] font-medium text-brand-700">{c.id}</p>

        <dl className="mx-auto mt-6 max-w-md divide-y divide-slate-100 rounded-xl border border-slate-200 text-left text-[13.5px]">
          {[
            ["Vehicle", c.vehicle],
            ["Chassis / VIN", c.vin],
            ["Customer", c.customer],
            ["Next step", c.stopped ? "In Price & PO — fix the exception first, then price it and generate the PO" : "In Price & PO — set the price breakdown and generate the PO"],
          ].map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
              <dt className="shrink-0 text-ink-400">{label}</dt>
              <dd className={cn("min-w-0 truncate text-right text-ink-800", label === "Chassis / VIN" && "font-mono text-[12.5px]")}>{value}</dd>
            </div>
          ))}
        </dl>

        {c.exceptions.length > 0 && (
          <p className="mx-auto mt-4 flex max-w-md items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-left text-[13px] text-amber-800">
            <TriangleAlert className="mt-px size-4 shrink-0" />
            {c.exceptions.length} exception{c.exceptions.length > 1 ? "s" : ""} raised: {c.exceptions.join(", ")}
          </p>
        )}
      </div>
      <footer className="flex flex-col-reverse items-center justify-center gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:flex-row">
        <Button variant="secondary" size="lg" leftIcon={<PencilLine />} onClick={onNew}>
          Create another order
        </Button>
        <Button size="lg" rightIcon={<ArrowRight />} onClick={onView}>
          Open in Price & PO
        </Button>
      </footer>
    </motion.section>
  );
}

function ManualForm({ db, user }: { db: Database; user: SessionUser }) {
  const router = usePortalRouter();
  const { run } = useWorkspace();
  const [raising, setRaising] = useState(false);
  const vessels = useMemo(() => [...new Set(db.orders.map((o) => o.voyage.vessel))].sort(), [db]);
  const [data, setData] = useState<Record<string, string>>({ ...DEFAULTS, vessel: vessels[0] ?? "" });
  const [files, setFiles] = useState<{ export_certificate: Evidence | null; biosecurity: Evidence | null }>({ export_certificate: null, biosecurity: null });
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [created, setCreated] = useState<Created | null>(null);
  /** Current step: the sections (CSV order), then Review. Pricing and the PO happen in Price & PO. */
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [touched, setTouched] = useState<Set<OrderFieldSection>>(new Set());
  const PRICE = SECTIONS.length;
  const REVIEW = PRICE;

  const v = (k: string) => (data[k] ?? "").trim();
  const set = (k: string, value: string) => setData((d) => ({ ...d, [k]: value }));
  const errors = fieldErrors(db, data);
  const sectionOf = (k: string) => ORDER_FIELDS.find((f) => f.key === k)?.section;
  const err = (k: string) => (submitted || touched.has(sectionOf(k)!) ? errors[k] : undefined);
  const sectionErrors = (sec: OrderFieldSection) => ORDER_FIELDS.filter((f) => f.section === sec && errors[f.key]).length;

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
      ...(match ? { email: match.email, phone: match.phone, buyer_address: match.address ?? d.buyer_address ?? "" } : {}),
    }));
  }

  /** Fill every section with a fresh set of details (never the same as the last press). */
  function autoFill() {
    setData(sampleOrder(db, vessels));
    setFiles({ export_certificate: null, biosecurity: null });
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
    setSaving(true);
    const actor = { id: user.id, role: user.role };
    const docs = [files.export_certificate, files.biosecurity].filter((d): d is Evidence => !!d);
    // The order goes to Price & PO, where the price breakdown is set and the PO generated.
    const r = captureOrderToPoQueue(actor, buildOrderInput(db, data, actor, "manual", docs));
    // Stay here and confirm, instead of jumping to the order page.
    setCreated({
      id: r.id,
      vehicle: `${v("year")} ${v("make")} ${v("model")}`,
      vin: v("vin").toUpperCase(),
      customer: v("customer_name"),
      exceptions: willRaise,
      stopped: r.stopped,
    });
    setSaving(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /** Start the next order clean (Next.js keeps this page's state between visits). */
  function startNew() {
    setData({ ...DEFAULTS, vessel: vessels[0] ?? "" });
    setFiles({ export_certificate: null, biosecurity: null });
    setSubmitted(false);
    setStep(0);
    setReached(0);
    setTouched(new Set());
    setCreated(null);
  }

  function renderField(f: CsvColumn) {
    const id = `f-${f.key}`;
    if (f.type === "yesno") {
      return (
        <div key={f.key} className={cn(FULL_SPAN, "rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3.5")}>
          <Checkbox
            id={id}
            checked={isYes(data[f.key])}
            onChange={(e) => set(f.key, e.target.checked ? "yes" : "no")}
            label={f.label}
            description="A checker confirms whether the vehicle is in stock."
          />
        </div>
      );
    }
    if (f.section === "evidence") {
      const kind = f.key === "export_certificate_ref" ? "export_certificate" : "biosecurity";
      return (
        <div key={f.key} className="space-y-2">
          <EvidenceSlot
            label={f.label}
            description={kind === "export_certificate" ? "Deregistration / export certificate" : "BMSB treatment and inspection clearance"}
            file={files[kind]}
            onAttach={(file) => setFiles((x) => ({ ...x, [kind]: toEvidence(file, kind, user.id) }))}
            onRemove={() => setFiles((x) => ({ ...x, [kind]: null }))}
          />
          {!files[kind] && (
            <Input id={id} aria-label={`${f.label} reference`} value={data[f.key] ?? ""} onChange={(e) => set(f.key, e.target.value)} placeholder={`or enter the reference, e.g. ${f.example}`} className="h-10 text-[13px]" />
          )}
        </div>
      );
    }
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

  const fieldsOf = (sec: OrderFieldSection) =>
    ORDER_FIELDS.filter((f) => f.section === sec).map((f) => (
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

  if (created) return <CreatedCard created={created} onView={() => router.push(`/queue/${created.id}`)} onNew={startNew} />;

  const steps = [
    ...SECTIONS.map((sec) => ({ label: SECTION_LABEL[sec], icon: SECTION_ICON[sec] })),
    { label: "Review", icon: <ClipboardCheck /> },
  ];
  const isBad = (i: number) => i < PRICE && (submitted || touched.has(SECTIONS[i])) && sectionErrors(SECTIONS[i]) > 0;
  const isDone = (i: number) => i !== step && i <= reached && i < PRICE && !sectionErrors(SECTIONS[i]);
  const pct = (step / (steps.length - 1)) * 100;

  return (
    <div className="space-y-5">
      {/* Stepper */}
      <nav aria-label="Order steps" className="rounded-2xl border border-slate-200 bg-white px-4 py-4 shadow-[0_2px_12px_rgba(0,0,0,0.03)] sm:px-6 sm:py-5">
        <div className="sm:hidden">
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-[14px] font-semibold text-ink-900">{steps[step].label}</p>
            <span className="text-[12px] text-ink-400 tabular-nums">
              Step {step + 1} of {steps.length}
            </span>
          </div>
          <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <motion.div className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-700" initial={false} animate={{ width: `${Math.max(pct, 6)}%` }} transition={{ duration: 0.45, ease: "easeOut" }} />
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
                      "flex size-9 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums ring-1 transition-all duration-300 ring-inset",
                      current
                        ? "bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-brand ring-brand-600"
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
                    <motion.span className="block h-full bg-brand-500" initial={false} animate={{ width: i < step ? "100%" : "0%" }} transition={{ duration: 0.4, ease: "easeOut" }} />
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
        transition={{ duration: 0.3, ease: "easeOut" }}
        className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_2px_12px_rgba(0,0,0,0.03)]"
      >
        <header className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-5 sm:px-7">
          <div className="flex min-w-0 items-center gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-brand [&_svg]:size-[22px]">{steps[step].icon}</span>
            <div className="min-w-0">
              <p className="text-[12px] font-medium text-ink-400 tabular-nums">
                Step {step + 1} of {steps.length}
              </p>
              <h3 className="truncate text-[19px] font-semibold tracking-[-0.02em] text-ink-900">{step === REVIEW ? "Review & create" : steps[step].label}</h3>
            </div>
          </div>
          <Button variant="secondary" size="sm" leftIcon={<Sparkles />} onClick={autoFill}>
            Auto-fill
          </Button>
        </header>

        {step < PRICE ? (
          <div className={cn("grid grid-cols-1 gap-x-5 gap-y-5 px-5 py-6 sm:grid-cols-2 sm:px-7 sm:py-7", SECTIONS[step] !== "evidence" && "xl:grid-cols-3")}>{fieldsOf(SECTIONS[step])}</div>
        ) : (
          <div className="space-y-4 px-5 py-6 sm:px-7 sm:py-7">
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
                <div key={sec} className={cn("rounded-xl border bg-slate-50/50 p-4", sectionErrors(sec) ? "border-red-200" : "border-slate-200")}>
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <p className="flex items-center gap-2 text-[13.5px] font-semibold text-ink-900">
                      <span className="text-ink-400 [&_svg]:size-4">{SECTION_ICON[sec]}</span>
                      {SECTION_LABEL[sec]}
                      {sectionErrors(sec) > 0 && <Badge variant="danger">{sectionErrors(sec)} to fix</Badge>}
                    </p>
                    <button type="button" onClick={() => go(i)} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-600 hover:text-brand-700">
                      <PencilLine className="size-3.5" /> Edit
                    </button>
                  </div>
                  <dl className="space-y-1.5">
                    {ORDER_FIELDS.filter((f) => f.section === sec).map((f) => {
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
              ))}
            </div>
          </div>
        )}

        <footer className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-5 py-4 sm:px-7">
          <Button variant="ghost" leftIcon={<ArrowLeft />} onClick={() => go(step - 1)} disabled={step === 0}>
            Back
          </Button>
          <div className="flex items-center gap-3">
            {/* Found an error or something missing? Save the order with an exception instead. */}
            <Button variant="secondary" leftIcon={<TriangleAlert />} onClick={() => setRaising(true)} className="text-red-600 hover:text-red-700">
              Raise exception
            </Button>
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

      <RaiseExceptionModal
        db={db}
        open={raising}
        onClose={() => setRaising(false)}
        run={run}
        actorId={user.id}
        subject={`New order${v("vin") ? ` · ${v("vin").toUpperCase()}` : ""}${v("customer_name") ? ` · ${v("customer_name")}` : ""} — saved with what's filled in so far`}
        onRaise={(ex) => {
          const actor = { id: user.id, role: user.role };
          const docs = [files.export_certificate, files.biosecurity].filter((d): d is Evidence => !!d);
          try {
            const id = captureOrderWithException(actor, buildOrderInput(db, data, actor, "manual", docs), ex);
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
