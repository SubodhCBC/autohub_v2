"use client";

import { useState, type ReactNode } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Building2, CarFront, Check, ClipboardList, FileSearch, PencilLine, Ship, ShieldCheck } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Select } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { NoAccess } from "./NoAccess";
import { can, PermissionError } from "@/domain/permissions";
import { EDITABLE_FIELDS, validateEdits, type EditableField } from "@/domain/orders";
import { pendingApproval, WorkflowError } from "@/domain/workflow";
import { vehicleName } from "@/domain/selectors";
import { saveOrderEdits } from "@/store/db";
import { valueNzdOf } from "@/domain/orderFields";
import { money } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order } from "@/types/domain";

/**
 * Edit order — the same step-by-step page as Create order, prefilled with the
 * order's current details. Ordinary changes save at once; high-risk ones
 * (chassis, customer identity, customs value) go to a checker first.
 */
export function EditOrderPage() {
  const { id } = useParams<{ id: string }>();
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  const order = db.orders.find((o) => o.id === id);
  if (!order || !can(user.role, "orders.edit")) return <NoAccess />;
  if (order.stage === "released") {
    return (
      <div className={cn(cardSurface, cardPadding, "hover:translate-y-0")}>
        <p className="text-[14px] text-ink-700">Released orders can&apos;t be edited.</p>
        <Link href={`/orders/${order.id}`} className="mt-3 inline-flex text-[13px] font-medium text-brand-600">
          Back to {order.id}
        </Link>
      </div>
    );
  }
  // Keyed by order so another order's draft never carries over.
  return <EditForm key={order.id} db={db} user={user} order={order} />;
}

/* -------------------------------------------------------------- Sections */

type SectionId = "record" | "customer" | "vehicle" | "freight" | "inspection";

/** Same steps and fields as Create order: order details, buyer, vehicle, shipping, inspection. */
const SECTIONS: { id: SectionId; label: string; description: string; icon: ReactNode; groups: EditableField["group"][] }[] = [
  { id: "record", label: "Order details", description: "References, agent and booking", icon: <ClipboardList />, groups: ["Record"] },
  { id: "customer", label: "Buyer", description: "Buyer changes apply to every order of this buyer", icon: <Building2 />, groups: ["Customer"] },
  { id: "vehicle", label: "Vehicle", description: "Chassis is re-checked for format and duplicates", icon: <CarFront />, groups: ["Vehicle"] },
  { id: "freight", label: "Shipping & delivery", description: "Vessel, voyage, ports, B/L and inland delivery", icon: <Ship />, groups: ["Voyage", "Delivery"] },
  { id: "inspection", label: "Inspection", description: "Inspection, asbestos and condition", icon: <FileSearch />, groups: ["Inspection"] },
];
const REVIEW = SECTIONS.length;
const WIDE = new Set(["customer.name", "customer.address", "vehicle.vin", "delivery.address", "notes", "record.DOCUMENT CONSIGNEE ADDRESS", "record.VEHICLE CONDITION"]);
const fieldsIn = (s: (typeof SECTIONS)[number]) => EDITABLE_FIELDS.filter((f) => s.groups.includes(f.group));

function EditForm({ db, user, order }: { db: Database; user: SessionUser; order: Order }) {
  const router = usePortalRouter();
  // Opened from a queue step (e.g. Clearance on hold): go back there, where Resubmit is.
  const backHref = useSearchParams().get("back") === "queue" ? `/queue/${order.id}` : `/orders/${order.id}`;
  // Only the fields the user has typed in; everything else shows the live order.
  // (Next.js keeps page state between visits, so leaving clears this draft.)
  const [edits, setEdits] = useState<Record<string, string>>({});
  const values: Record<string, string> = { ...Object.fromEntries(EDITABLE_FIELDS.map((f) => [f.key, f.get(order)])), ...edits };
  const setValue = (k: string, v: string) => setEdits((e) => ({ ...e, [k]: v }));
  const [step, setStep] = useState(0);
  const [touched, setTouched] = useState<Set<SectionId>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);

  const errors = validateEdits(db, order, values);
  const val = (k: string) => (values[k] ?? "").trim();
  const isChanged = (f: EditableField) => val(f.key) !== f.get(order);
  const changed = EDITABLE_FIELDS.filter(isChanged);
  const risky = changed.filter((f) => f.highRisk);
  const pendingChange = pendingApproval(db, order.id, "order_change");
  const sectionErrors = (i: number) => fieldsIn(SECTIONS[i]).filter((f) => errors[f.key]).length;
  const sectionChanges = (i: number) => fieldsIn(SECTIONS[i]).filter(isChanged).length;
  const err = (f: EditableField, i: number) => (submitted || touched.has(SECTIONS[i].id) ? errors[f.key] : undefined);
  const display = (f: EditableField, v: string) => (f.options ? (f.options.find((o) => o.value === v)?.label ?? v) : v);
  // Price or currency edited: the customs value is worked out again from them (store/workflow applyChanges).
  const priceEdited = changed.some((f) => f.key === "record.PRICE" || f.key === "record.CURRENCY");
  const price = val("record.PRICE");
  const recalculated = priceEdited && price && !Number.isNaN(Number(price)) ? valueNzdOf(price, val("record.CURRENCY") || "NZD") : null;
  const newValue = recalculated !== null && recalculated !== order.vehicle.valueNzd ? recalculated : null;

  const steps = [...SECTIONS.map((s) => s.label), "Review & save"];
  const pct = Math.round((step / (steps.length - 1)) * 100);

  function go(i: number) {
    setStep(i);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function next() {
    if (sectionErrors(step)) {
      setTouched((t) => new Set(t).add(SECTIONS[step].id));
      toast.error(`Check ${SECTIONS[step].label.toLowerCase()}`, `${sectionErrors(step)} field${sectionErrors(step) > 1 ? "s" : ""} to fix before you continue.`);
      return;
    }
    go(step + 1);
  }

  function leave() {
    setEdits({});
    setStep(0);
    setTouched(new Set());
    setSubmitted(false);
    setSaving(false);
    router.push(backHref);
  }

  function save() {
    setSubmitted(true);
    if (Object.keys(errors).length) {
      const first = SECTIONS.findIndex((_, i) => sectionErrors(i) > 0);
      toast.error("Some details need fixing", `Check ${SECTIONS[first].label.toLowerCase()}.`);
      go(first);
      return;
    }
    if (!changed.length) {
      leave();
      return;
    }
    setSaving(true);
    try {
      const { applied, pending } = saveOrderEdits({ id: user.id, role: user.role }, order.id, values);
      toast.success(
        pending ? "Sent for approval" : "Order updated",
        [applied && `${applied} change${applied > 1 ? "s" : ""} saved`, pending && `${pending} high-risk change${pending > 1 ? "s" : ""} waiting for a checker`].filter(Boolean).join(" · "),
      );
      leave();
    } catch (e) {
      setSaving(false);
      toast.error("Not saved", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
    }
  }

  function renderField(f: EditableField, i: number) {
    const id = `edit-${f.key}`;
    const changedNow = isChanged(f);
    const error = err(f, i);
    return (
      <Field
        key={f.key}
        htmlFor={id}
        required={f.required}
        error={error}
        hint={changedNow && !error ? `Was: ${display(f, f.get(order)) || "—"}` : undefined}
        className={cn(WIDE.has(f.key) && "sm:col-span-2")}
        label={
          <span className="inline-flex items-center gap-1.5">
            {f.label}
            {f.highRisk && (
              <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-1.5 py-px text-[10.5px] font-medium text-violet-700 ring-1 ring-violet-100 ring-inset" title="Changes need a checker's approval">
                <ShieldCheck className="size-3" /> Approval
              </span>
            )}
          </span>
        }
      >
        {f.type === "select" ? (
          <Select id={id} value={values[f.key]} onChange={(e) => setValue(f.key, e.target.value)} options={f.options ?? []} />
        ) : (
          <Input
            id={id}
            type={f.type === "date" ? "date" : f.type === "email" ? "email" : "text"}
            inputMode={f.type === "number" ? "decimal" : undefined}
            autoComplete="off"
            value={values[f.key]}
            invalid={!!error}
            className={cn(f.key === "vehicle.vin" && "font-mono tracking-wide uppercase", changedNow && "ring-1 ring-amber-200")}
            onChange={(e) => setValue(f.key, f.key === "vehicle.vin" ? e.target.value.toUpperCase() : e.target.value)}
          />
        )}
      </Field>
    );
  }

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <BackLink href={backHref}>{order.id}</BackLink>
      <div className="mb-6">
        <h2 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">Edit order</h2>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[272px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)]">
        {/* Step rail — same as Create order; every step is open since the order already exists */}
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <nav aria-label="Edit steps" className={cn(cardSurface, "p-5 hover:translate-y-0")}>
            <p className="text-overline">{order.id}</p>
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
                const current = i === step;
                const bad = i < REVIEW && (submitted || touched.has(SECTIONS[i].id)) && sectionErrors(i) > 0;
                const edits = i < REVIEW ? sectionChanges(i) : 0;
                const done = i < step && !bad;
                return (
                  <li key={label} className="relative">
                    {i < steps.length - 1 && <span aria-hidden className={cn("absolute top-10 bottom-[-6px] left-[23px] w-px", i < step ? "bg-sage-300" : "bg-slate-200")} />}
                    <button
                      type="button"
                      onClick={() => go(i)}
                      aria-current={current ? "step" : undefined}
                      className={cn("relative flex w-full items-start gap-3 rounded-xl px-2 py-2.5 text-left transition-colors duration-300", current ? "bg-brand-50/70" : "hover:bg-slate-50")}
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
                        {done && !current ? <Check className="size-3.5" strokeWidth={3} /> : i + 1}
                      </span>
                      <span className="min-w-0 pt-0.5">
                        <span className={cn("block text-[13.5px]", current ? "font-medium text-ink-900" : "text-ink-700")}>{label}</span>
                        <span className="text-caption hidden truncate lg:block">
                          {bad ? `${sectionErrors(i)} to fix` : edits ? `${edits} change${edits > 1 ? "s" : ""}` : i < REVIEW ? SECTIONS[i].description : "Check the changes, then save"}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </nav>

          {/* Summary + save */}
          <section className={cn(cardSurface, cardPadding, "hover:translate-y-0 sm:p-6")}>
            <p className="text-overline">Changes</p>
            <div className="mt-3 flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-800 text-white shadow-md shadow-brand-900/20">
                <CarFront className="size-5" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-[14px] font-medium text-ink-900">{vehicleName(order)}</p>
                <p className="truncate text-caption">{order.customer.name}</p>
              </div>
            </div>
            <p className="mt-4 text-[13px] text-ink-600">
              {changed.length ? (
                <>
                  {changed.length} change{changed.length > 1 ? "s" : ""}
                  {risky.length > 0 && <span className="text-violet-700"> · {risky.length} need{risky.length === 1 ? "s" : ""} approval</span>}
                </>
              ) : (
                "No changes yet"
              )}
            </p>
            {pendingChange && risky.length > 0 && (
              <p className="mt-3 rounded-xl border border-violet-200 bg-violet-50/60 px-3 py-2.5 text-[12.5px] text-violet-800">
                A high-risk change is already waiting for a checker. Undo the fields marked Approval, or wait for that decision.
              </p>
            )}
            {step === REVIEW && (
              <Button className="mt-5" fullWidth size="lg" loading={saving} onClick={save} disabled={!changed.length || (risky.length > 0 && !!pendingChange)}>
                {risky.length ? "Save & request approval" : "Save changes"}
              </Button>
            )}
            <Button className={step === REVIEW ? "mt-2" : "mt-5"} fullWidth variant="ghost" onClick={leave}>
              Cancel
            </Button>
          </section>
        </aside>

        <motion.div key={step} className="min-w-0" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
          {step < REVIEW ? (
            <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
              <header className="relative overflow-hidden border-b border-slate-100 bg-gradient-to-br from-slate-50 via-white to-white px-6 py-5 sm:px-8 sm:py-6">
                <span aria-hidden className="pointer-events-none absolute -top-20 -right-16 size-56 rounded-full bg-brand-100/50 blur-3xl" />
                <div className="relative flex items-start justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-md shadow-brand-900/20 [&_svg]:size-[22px]">
                      {SECTIONS[step].icon}
                    </span>
                    <div>
                      <p className="text-overline">
                        Step {step + 1} of {steps.length}
                      </p>
                      <h3 className="mt-0.5 text-[19px] font-medium tracking-[-0.015em] text-ink-900">{SECTIONS[step].label}</h3>
                      <p className="mt-0.5 text-[13px] text-ink-500">{SECTIONS[step].description}</p>
                    </div>
                  </div>
                  <span className="hidden shrink-0 text-[12px] text-ink-400 sm:inline">
                    <span className="text-brand-600">*</span> Required
                  </span>
                </div>
              </header>

              <div className="grid grid-cols-1 gap-x-5 gap-y-5 px-6 py-6 sm:grid-cols-2 sm:px-8 sm:py-7">{fieldsIn(SECTIONS[step]).map((f) => renderField(f, step))}</div>

              <footer className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:px-8">
                <Button variant="ghost" leftIcon={<ArrowLeft />} onClick={() => go(step - 1)} disabled={step === 0}>
                  Back
                </Button>
                <div className="flex items-center gap-3">
                  <span className="hidden text-caption sm:inline">{step === REVIEW - 1 ? "Last section" : `Next: ${SECTIONS[step + 1].label}`}</span>
                  <Button rightIcon={<ArrowRight />} onClick={next}>
                    {step === REVIEW - 1 ? "Review changes" : "Continue"}
                  </Button>
                </div>
              </footer>
            </section>
          ) : (
            <section className={cn(cardSurface, cardPadding, "hover:translate-y-0 sm:p-6")}>
              <h3 className="text-section-title">Review your changes</h3>
              {changed.length === 0 ? (
                <p className="mt-5 rounded-xl bg-slate-50 px-4 py-8 text-center text-[13px] text-ink-500">Nothing has changed yet.</p>
              ) : (
                <div className="mt-5 divide-y divide-slate-100">
                  {SECTIONS.map((s, i) => {
                    const list = fieldsIn(s).filter(isChanged);
                    if (!list.length) return null;
                    return (
                      <div key={s.id} className="py-4 first:pt-0 last:pb-0">
                        <div className="mb-2 flex items-center justify-between gap-3">
                          <p className="flex items-center gap-2 text-[13.5px] font-medium text-ink-800">
                            <span className="text-ink-400 [&_svg]:size-4">{s.icon}</span>
                            {s.label}
                            {sectionErrors(i) > 0 && <Badge variant="danger">{sectionErrors(i)} to fix</Badge>}
                          </p>
                          <button type="button" onClick={() => go(i)} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-600 hover:text-brand-700">
                            <PencilLine className="size-3.5" /> Edit
                          </button>
                        </div>
                        <ul className="space-y-1.5">
                          {list.map((f) => (
                            <li key={f.key} className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                              <span className="text-ink-500">{f.label}</span>
                              <span className="text-ink-400 line-through">{display(f, f.get(order)) || "—"}</span>
                              <span className="text-ink-400">→</span>
                              <span className={cn("font-medium text-ink-800", f.key === "vehicle.vin" && "font-mono text-[12px]")}>{display(f, val(f.key)) || "—"}</span>
                              {f.highRisk && <Badge variant="violet">Needs approval</Badge>}
                            </li>
                          ))}
                          {s.id === "vehicle" && newValue !== null && (
                            <li className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                              <span className="text-ink-500">Customs value (NZD)</span>
                              <span className="text-ink-400 line-through">{money(order.vehicle.valueNzd)}</span>
                              <span className="text-ink-400">→</span>
                              <span className="font-medium text-ink-800">{money(newValue)}</span>
                              <Badge variant="neutral">Recalculated from price</Badge>
                            </li>
                          )}
                        </ul>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </motion.div>
      </div>
    </motion.div>
  );
}
