"use client";

import { FieldGroupCard } from "@/components/domain/FieldGroupCard";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Building2, CarFront, Check, ClipboardCheck, CircleAlert, CircleCheck, PencilLine, Ship, ShieldAlert, ShieldCheck, TriangleAlert } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Select, Textarea } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { Modal } from "@/components/ui/Modal";
import { NoAccess } from "./NoAccess";
import { can, PermissionError } from "@/domain/permissions";
import { EDIT_STEPS, isValidChassis, validateEdits, type EditStepField } from "@/domain/orders";
import { canRun, pendingApproval, WorkflowError } from "@/domain/workflow";
import { groupFields, SECTION_LABEL, valueNzdOf, type OrderFieldSection } from "@/domain/orderFields";
import { vehicleName } from "@/domain/selectors";
import { saveOrderEdits } from "@/store/db";
import { money } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, Order } from "@/types/domain";
import { CreatedMeta } from "@/components/domain/CreatedMeta";
import { ConfirmDialog, SuccessDialog } from "@/components/domain/ConfirmDialogs";

/**
 * Edit order — the same page as Create order (Buyer · Vehicle · Shipping, then
 * Review), with the same fields in the same order, prefilled from the order.
 * Ordinary changes save at once; high-risk ones (chassis, buyer name, price and
 * currency) go to a checker first.
 */
export function EditOrderPage() {
  const { id } = useParams<{ id: string }>();
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  const order = db.orders.find((o) => o.id === id);
  if (!can(user.role, "orders.edit")) return <NoAccess />;
  if (!order) {
    return (
      <div className={cn(cardSurface, cardPadding, "hover:translate-y-0")}>
        <p className="text-[14px] font-semibold text-ink-900">Order not found</p>
        <p className="mt-1 text-[13px] text-ink-500">We couldn&apos;t find {id}.</p>
        <Link href="/orders" className="mt-3 inline-flex text-[13px] font-medium text-brand-600">
          Back to orders
        </Link>
      </div>
    );
  }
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
  return (
    <div className="mx-auto w-full max-w-5xl">
      <EditForm key={order.id} db={db} user={user} order={order} />
    </div>
  );
}

/* ------------------------------------------------------------------ Steps */

const SECTION_ICON: Partial<Record<OrderFieldSection, ReactNode>> = {
  customer: <Building2 />,
  vehicle: <CarFront />,
  freight: <Ship />,
};
const ALL_FIELDS = EDIT_STEPS.flatMap((s) => s.fields);
/** Fields that take the full row — the same as Create order. */
const FULL = new Set(["notes", "buyer_address", "consignee_address"]);
const FULL_SPAN = "sm:col-span-2 xl:col-span-3";

function EditForm({ db, user, order }: { db: Database; user: SessionUser; order: Order }) {
  const router = usePortalRouter();
  const { run } = useWorkspace();
  /** Review › Mark highest risk: the confirmation window. */
  const [confirmRisk, setConfirmRisk] = useState(false);
  const [riskDraft, setRiskDraft] = useState("");
  /** Sent: the request confirmation (what went to the Checker, with the note). */
  const [riskSent, setRiskSent] = useState<{ note: string; checkNow: boolean } | null>(null);
  // Clearance hold: after the fix is saved, confirm the resubmission, then show it went to the Checker.
  const onHold = order.stage === "clearance_hold";
  const holdReason = order.clearanceHold?.reason;
  const [resubmit, setResubmit] = useState<{ changes: string[] } | null>(null);
  const [resubmitted, setResubmitted] = useState(false);
  const canMarkRisk = !order.highRisk && !canRun(db, { id: user.id, role: user.role }, "mark_high_risk", order);
  const beforePo = order.stage === "draft" || order.stage === "pricing";
  // Opened from a queue step (e.g. Clearance on hold): go back there, where Resubmit is.
  // Opened from an exception's "Related order fields": go back to that exception.
  const params = useSearchParams();
  const back = params.get("back");
  const exId = params.get("ex");
  const backHref = back === "queue" ? `/queue/${order.id}` : back === "exception" && exId ? `/exceptions/${exId}` : `/orders/${order.id}`;
  const vessels = useMemo(() => [...new Set(db.orders.map((o) => o.voyage.vessel))].sort(), [db]);
  // Only the fields the user has typed in; everything else shows the live order.
  const [edits, setEdits] = useState<Record<string, string>>({});
  const values: Record<string, string> = { ...Object.fromEntries(ALL_FIELDS.map((f) => [f.key, f.get(order)])), ...edits };
  const setValue = (k: string, v: string) => setEdits((e) => ({ ...e, [k]: v }));
  // ?step=N opens straight at that step (e.g. Vehicle, from an exception's related fields).
  const [step, setStep] = useState(() => {
    const n = Number(params.get("step"));
    return Number.isInteger(n) && n >= 0 && n < EDIT_STEPS.length ? n : 0;
  });
  const [touched, setTouched] = useState<Set<number>>(new Set());
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const REVIEW = EDIT_STEPS.length;

  const errors = validateEdits(db, order, values);
  const val = (k: string) => (values[k] ?? "").trim();
  const isChanged = (f: EditStepField) => val(f.key) !== f.get(order);
  const changed = ALL_FIELDS.filter(isChanged);
  const risky = changed.filter((f) => f.highRisk);
  const pendingChange = pendingApproval(db, order.id, "order_change");
  const blockedByPending = risky.length > 0 && !!pendingChange;
  const stepErrors = (i: number) => EDIT_STEPS[i].fields.filter((f) => errors[f.key]).length;
  const stepChanges = (i: number) => EDIT_STEPS[i].fields.filter(isChanged).length;
  const err = (f: EditStepField, i: number) => (submitted || touched.has(i) ? errors[f.key] : undefined);
  const display = (f: EditStepField, v: string) => (f.options ? (f.options.find((o) => o.value === v)?.label ?? v) : v);
  // Price or currency edited: the customs value is worked out again from them.
  const priceEdited = changed.some((f) => f.key === "record.PRICE" || f.key === "record.CURRENCY");
  const price = val("record.PRICE");
  const recalculated = priceEdited && price && !Number.isNaN(Number(price)) ? valueNzdOf(price, val("record.CURRENCY") || "NZD") : null;
  const newValue = recalculated !== null && recalculated !== order.vehicle.valueNzd ? recalculated : null;

  const steps = [...EDIT_STEPS.map((s) => ({ label: SECTION_LABEL[s.section], icon: SECTION_ICON[s.section] })), { label: "Review", icon: <ClipboardCheck /> }];
  const pct = (step / (steps.length - 1)) * 100;

  function go(i: number) {
    setStep(i);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function next() {
    const n = stepErrors(step);
    if (n) {
      setTouched((t) => new Set(t).add(step));
      toast.error(`Check ${steps[step].label.toLowerCase()}`, `${n} field${n > 1 ? "s" : ""} to fix before you continue.`);
      return;
    }
    go(step + 1);
  }

  function leave() {
    setEdits({});
    router.push(backHref);
  }

  function save() {
    setSubmitted(true);
    const first = EDIT_STEPS.findIndex((_, i) => stepErrors(i) > 0);
    if (first >= 0) {
      toast.error("Some details need fixing", `Check ${steps[first].label.toLowerCase()}.`);
      go(first);
      return;
    }
    if (!changed.length) {
      leave();
      return;
    }
    setSaving(true);
    try {
      // Only the fields on this page are sent; everything else on the order stays as it is.
      const { applied, pending } = saveOrderEdits({ id: user.id, role: user.role }, order.id, Object.fromEntries(changed.map((f) => [f.key, values[f.key]])));
      // On clearance hold: the hold reason is fixed — ask to send it straight back to the Checker.
      if (onHold) {
        setSaving(false);
        setResubmit({ changes: changed.map((f) => f.label) });
        return;
      }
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

  function renderField(f: EditStepField, i: number) {
    const id = `edit-${f.key}`;
    const c = f.column;
    const changedNow = isChanged(f);
    const error = err(f, i);
    const vin = f.key === "vehicle.vin";
    const vinOk = vin && isValidChassis(val(f.key));
    const suggestions = f.key === "voyage.vessel" ? vessels : c.suggestions;
    let control: ReactNode;
    if (f.type === "select") {
      // An older order may have no value yet — say so instead of showing the first option.
      const options = f.options ?? [];
      control = <Select id={id} value={values[f.key]} onChange={(e) => setValue(f.key, e.target.value)} options={values[f.key] || options.some((o) => o.value === "") ? options : [{ value: "", label: "Not set" }, ...options]} />;
    } else if (f.key === "notes") {
      control = <Textarea id={id} rows={2} value={values[f.key]} onChange={(e) => setValue(f.key, e.target.value)} placeholder="Anything Finance or the team should know" />;
    } else {
      control = (
        <>
          <Input
            id={id}
            type={f.type === "date" ? "date" : f.type === "email" ? "email" : "text"}
            inputMode={f.type === "number" ? "decimal" : undefined}
            autoComplete="off"
            list={suggestions ? `${id}-list` : undefined}
            value={values[f.key]}
            invalid={!!error}
            placeholder={`e.g. ${c.example}`}
            className={cn(vin && "font-mono tracking-wide uppercase placeholder:normal-case placeholder:font-sans")}
            onChange={(e) => setValue(f.key, vin ? e.target.value.toUpperCase() : e.target.value)}
            rightSlot={vin && val(f.key) && changedNow ? vinOk ? <CircleCheck className="mr-1 size-4 text-sage-600" /> : <CircleAlert className="mr-1 size-4 text-amber-500" /> : undefined}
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
    return (
      <Field
        key={f.key}
        htmlFor={id}
        required={f.required || f.requiredIfSet}
        error={error}
        hint={changedNow && !error ? `Was: ${display(f, f.get(order)) || "—"}` : undefined}
        className={cn(FULL.has(c.key) && FULL_SPAN, changedNow && "[&_input]:border-amber-300 [&_select]:border-amber-300 [&_textarea]:border-amber-300")}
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
        {control}
      </Field>
    );
  }

  const isBad = (i: number) => i < REVIEW && (submitted || touched.has(i)) && stepErrors(i) > 0;

  return (
    <>
      <BackLink href={backHref}>{back === "exception" ? "Exception" : order.id}</BackLink>
      {/* Header card: what you're editing, and whether anything has changed yet */}
      <section className={cn(cardSurface, "mb-5")}>
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-5 sm:px-6">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 ring-inset shadow-[0_4px_12px_-4px_rgb(229_39_26/0.3)] [&_svg]:size-5">
              <PencilLine />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-[24px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">Edit order</h2>
                <span className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[12.5px] font-semibold tracking-tight text-ink-700 ring-1 ring-slate-200 ring-inset">{order.id}</span>
              </div>
              <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px] text-ink-500">
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <CarFront className="size-4 shrink-0 text-ink-400" />
                  <span className="truncate font-medium text-ink-800">{vehicleName(order)}</span>
                </span>
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <Building2 className="size-4 shrink-0 text-ink-400" />
                  <span className="truncate">{order.customer.name}</span>
                </span>
              </p>
            </div>
          </div>

          <span
            className={cn(
              "inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[12.5px] font-medium ring-1 ring-inset transition-colors duration-200",
              changed.length ? "bg-amber-50 text-amber-800 ring-amber-200" : "bg-white text-ink-500 ring-slate-200 shadow-[0_1px_2px_rgb(16_24_40/0.05)]",
            )}
          >
            <span className="relative flex size-2">
              {changed.length > 0 && <span className="absolute inset-0 animate-ping rounded-full bg-amber-400/60" />}
              <span className={cn("relative size-2 rounded-full", changed.length ? "bg-amber-500" : "bg-slate-300")} />
            </span>
            {changed.length ? `${changed.length} change${changed.length > 1 ? "s" : ""}${risky.length ? ` · ${risky.length} need${risky.length === 1 ? "s" : ""} approval` : ""}` : "No changes yet"}
          </span>
        </div>

        <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3 sm:px-6">
          <CreatedMeta db={db} order={order} />
        </div>
      </section>

      <div className="space-y-5">
        {/* Stepper — the same as Create order; every step is open since the order already exists */}
        <nav aria-label="Edit steps" className={cn(cardSurface, "px-4 py-4 sm:px-6 sm:py-5")}>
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
              const bad = isBad(i);
              const edited = i < REVIEW && stepChanges(i) > 0;
              return (
                <li key={s.label} className={cn("flex items-center", i < steps.length - 1 && "flex-1")}>
                  <button type="button" onClick={() => go(i)} aria-current={current ? "step" : undefined} className="group flex shrink-0 items-center gap-2.5 rounded-full focus-visible:shadow-focus focus-visible:outline-none">
                    <span
                      className={cn(
                        "flex size-9 items-center justify-center rounded-full text-[13px] font-semibold tabular-nums ring-1 transition-all duration-200 ring-inset",
                        current
                          ? "bg-brand-600 text-white shadow-brand ring-brand-600"
                          : bad
                            ? "bg-red-50 text-red-600 ring-red-200"
                            : i < step
                              ? "bg-sage-50 text-sage-700 ring-sage-200"
                              : "bg-white text-ink-700 ring-slate-300 group-hover:ring-ink-400",
                      )}
                    >
                      {i < step && !bad ? <Check className="size-4" strokeWidth={3} /> : i + 1}
                    </span>
                    <span className={cn("hidden items-center gap-1.5 text-[13px] whitespace-nowrap lg:inline-flex", current ? "font-semibold text-ink-900" : bad ? "font-medium text-red-600" : "font-medium text-ink-600")}>
                      {s.label}
                      {edited && <span className="size-1.5 rounded-full bg-amber-400" aria-label="Has changes" />}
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
              <h3 className="min-w-0 truncate text-[19px] font-semibold tracking-[-0.02em] text-ink-900">{step === REVIEW ? "Review & save" : steps[step].label}</h3>
            </div>
            <span className="hidden sm:inline shrink-0 text-[12px] font-medium whitespace-nowrap text-ink-400 tabular-nums">
              Step {step + 1} of {steps.length}
            </span>
          </header>

          {step < REVIEW ? (
            // The same headed groups as Create order (Buyer · Identification, Specifications, Price · Carrier, Route & dates, Documents, Note).
            <div className="space-y-4 bg-[#f2f4f7] px-4 py-5 sm:px-6 sm:py-6">
              {groupFields(EDIT_STEPS[step].section, EDIT_STEPS[step].fields, (f) => f.column.key).map((g, gi) => {
                const edited = g.fields.filter(isChanged).length;
                return (
                  <FieldGroupCard key={g.title} index={gi + 1} title={g.title} status={edited ? `${edited} edited` : undefined}>
                    {g.fields.map((f) => (
                      <Fragment key={f.key}>{renderField(f, step)}</Fragment>
                    ))}
                  </FieldGroupCard>
                );
              })}
            </div>
          ) : (
            <div className="space-y-4 bg-[#f2f4f7] px-4 py-5 sm:px-6 sm:py-6">
              {blockedByPending && (
                <div className="flex items-start gap-2.5 rounded-xl border border-violet-200 bg-violet-50/70 px-4 py-3 text-[13px] text-violet-800">
                  <ShieldCheck className="mt-px size-4 shrink-0" />
                  <span>A high-risk change is already waiting for a checker. Undo the fields marked Approval, or wait for that decision.</span>
                </div>
              )}
              {risky.length > 0 && !blockedByPending && (
                <div className="flex items-start gap-2.5 rounded-xl border border-violet-200 bg-violet-50/70 px-4 py-3 text-[13px] text-violet-800">
                  <ShieldCheck className="mt-px size-4 shrink-0" />
                  <span>
                    {risky.length} change{risky.length > 1 ? "s" : ""} need{risky.length === 1 ? "s" : ""} a checker&apos;s approval and won&apos;t apply until then. The rest save straight away.
                  </span>
                </div>
              )}
              {order.highRisk && (
                <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50/70 px-4 py-3.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                    <ShieldAlert className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13.5px] font-semibold text-amber-900">Marked highest risk</p>
                    <p className="text-[12.5px] text-amber-800">
                      {order.riskInspection?.status === "requested"
                        ? "The Checker's risk check is open — Generate PO waits for it."
                        : order.riskInspection?.status === "passed"
                          ? "The Checker passed the risk check."
                          : "Goes to the Checker for release clearance once the payment clears."}
                    </p>
                  </div>
                </div>
              )}
              {changed.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-10 text-center text-[13px] text-ink-500">Nothing has changed yet — go back to a step to edit it.</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {EDIT_STEPS.map((s, i) => {
                    const list = groupFields(s.section, s.fields, (f) => f.column.key).flatMap((g) => g.fields).filter(isChanged);
                    if (!list.length) return null;
                    return (
                      <div key={s.section} className={cn("rounded-xl border bg-white p-4", stepErrors(i) ? "border-red-200" : "border-slate-200")}>
                        <div className="mb-3 flex items-center justify-between gap-3">
                          <p className="flex items-center gap-2 text-[13.5px] font-semibold text-ink-900">
                            <span className="text-ink-400 [&_svg]:size-4">{SECTION_ICON[s.section]}</span>
                            {SECTION_LABEL[s.section]}
                            {stepErrors(i) > 0 && <Badge variant="danger">{stepErrors(i)} to fix</Badge>}
                          </p>
                          <button type="button" onClick={() => go(i)} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-600 hover:text-brand-700">
                            <PencilLine className="size-3.5" /> Edit
                          </button>
                        </div>
                        <dl className="space-y-2">
                          {list.map((f) => (
                            <div key={f.key} className="text-[13px]">
                              <dt className="flex items-center gap-1.5 text-ink-400">
                                {f.label}
                                {f.highRisk && <Badge variant="violet">Needs approval</Badge>}
                              </dt>
                              <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                                <span className="text-ink-400 line-through">{display(f, f.get(order)) || "—"}</span>
                                <ArrowRight className="size-3 self-center text-ink-300" />
                                <span className={cn("font-medium text-ink-900", f.key === "vehicle.vin" && "font-mono text-[12px]")}>{display(f, val(f.key)) || "—"}</span>
                              </dd>
                            </div>
                          ))}
                          {s.section === "vehicle" && newValue !== null && (
                            <div className="text-[13px]">
                              <dt className="flex items-center gap-1.5 text-ink-400">
                                Customs value (NZD) <Badge variant="neutral">Worked out from the price</Badge>
                              </dt>
                              <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
                                <span className="text-ink-400 line-through">{money(order.vehicle.valueNzd)}</span>
                                <ArrowRight className="size-3 self-center text-ink-300" />
                                <span className="font-medium text-ink-900">{money(newValue)}</span>
                              </dd>
                            </div>
                          )}
                        </dl>
                      </div>
                    );
                  })}
                </div>
              )}
              {Object.keys(errors).length > 0 && submitted && (
                <p className="flex items-start gap-2 text-[13px] text-red-600">
                  <TriangleAlert className="mt-px size-4 shrink-0" /> Some details need fixing before you can save.
                </p>
              )}
            </div>
          )}

          <footer className="flex flex-col-reverse gap-2.5 border-t border-slate-100 bg-slate-50/60 px-4 py-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-7">
            <Button variant="secondary" leftIcon={<ArrowLeft />} onClick={() => go(step - 1)} disabled={step === 0} className="w-full sm:w-auto">
              Back
            </Button>
            <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 sm:ml-auto sm:flex sm:flex-wrap sm:items-center sm:justify-end sm:gap-3">
              <Button variant="ghost" onClick={leave} className={cn("w-full sm:w-auto", !(step === REVIEW && canMarkRisk) && "col-span-full")}>
                Cancel
              </Button>
              {/* Review only, like Create order: send a risk check to the Checker (asks to confirm first). */}
              {step === REVIEW && canMarkRisk && (
                <Button variant="secondary" leftIcon={<ShieldAlert />} onClick={() => {
                  setRiskDraft("");
                  setConfirmRisk(true);
                }}
                className="w-full text-amber-700 hover:text-amber-800 sm:w-auto"
              >
                  Mark highest risk
                </Button>
              )}
              {step < REVIEW ? (
                <>
                  <span className="hidden text-caption sm:inline">Next: {steps[step + 1].label}</span>
                  <Button size="lg" rightIcon={<ArrowRight />} onClick={next} className="order-first col-span-full w-full sm:order-none sm:w-auto">
                    Continue
                  </Button>
                </>
              ) : (
                <Button size="lg" loading={saving} onClick={save} disabled={!changed.length || blockedByPending} className="order-first col-span-full w-full sm:order-none sm:w-auto">
                  {risky.length ? "Save & request approval" : "Save changes"}
                </Button>
              )}
            </div>
          </footer>
        </motion.section>
      </div>

      <Modal
        open={confirmRisk}
        onClose={() => setConfirmRisk(false)}
        title="Mark highest risk?"
        description={`${order.id} · ${vehicleName(order)} · ${order.vehicle.vin}`}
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
                const note = riskDraft.trim();
                if (!run("mark_high_risk", order.id, { reason: note })) return;
                setConfirmRisk(false);
                // Request confirmation; before the PO it's now with the Checker (Awaiting Checker / Pending approvals).
                setRiskSent({ note, checkNow: beforePo });
              }}
            >
              Mark highest risk
            </Button>
          </>
        }
      >
        <ul className="space-y-2.5 text-[13.5px] text-ink-700">
          {(beforePo
            ? [
                "A risk check (inspection) is sent to the Checker now — maker-checker.",
                "The order moves to My work queue › Awaiting Checker — Pricing & PO opens once the risk check passes.",
                "Generate PO stays locked until the Checker passes the inspection. If it fails, a blocking exception comes back to you.",
              ]
            : ["The PO is already with Finance, so no risk check is sent now.", "Once the payment clears, the order goes to the Checker for release clearance instead of straight to Ready for release."]
          ).map((t) => (
            <li key={t} className="flex items-start gap-2.5">
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-amber-600" />
              {t}
            </li>
          ))}
          <li className="flex items-start gap-2.5 text-ink-500">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-ink-400" />
            This applies at once — separately from the field changes on this page — and is kept in the audit trail.
          </li>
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
      {/* Marked highest risk: the request confirmation */}
      <SuccessDialog
        open={!!riskSent}
        onClose={() => {
          const checkNow = riskSent?.checkNow;
          setRiskSent(null);
          if (checkNow) {
            setEdits({});
            router.push("/queue?group=checker");
          }
        }}
        title={riskSent?.checkNow ? "Risk check sent to the Checker" : "Marked highest risk"}
        body={
          riskSent?.checkNow
            ? `${order.id} is in My work queue › Awaiting Checker. Pricing & PO opens once the Checker approves it.`
            : `${order.id} goes to the Checker for release clearance once the payment clears.`
        }
        chip={order.id}
        facts={[
          { label: "Vehicle", value: vehicleName(order) },
          { label: "With", value: riskSent?.checkNow ? "Checker team · Pending approvals" : "Checker team · after payment" },
          ...(riskSent?.note ? [{ label: "Note to the Checker", value: riskSent.note }] : []),
        ]}
      />
      {/* Clearance hold fixed: send it back to the Checker */}
      <ConfirmDialog
        open={!!resubmit && !resubmitted}
        onClose={() => {
          setResubmit(null);
          toast.success("Fix saved", "The order stays on hold until you resubmit it.");
          leave();
        }}
        onYes={() => {
          const ok = run("resubmit_release", order.id, { reason: resubmit?.changes.length ? `Fixed: ${resubmit.changes.join(", ")}` : undefined });
          if (ok) setResubmitted(true);
        }}
        icon={<ShieldCheck />}
        title="Resubmit for clearance?"
        body="Your fix is saved. Send the order back to the Checker for release clearance now?"
        to="Checker team"
        facts={[
          { label: "Order", value: `${order.id} · ${vehicleName(order)}` },
          ...(holdReason ? [{ label: "Hold reason", value: holdReason }] : []),
          ...(resubmit?.changes.length ? [{ label: "What you changed", value: resubmit.changes.join(", ") }] : []),
        ]}
        yesLabel="Resubmit to Checker"
      />
      <SuccessDialog
        open={resubmitted}
        onClose={leave}
        title="Sent to the Checker"
        body={`${order.id} is back with the Checker for release clearance.`}
        chip={order.id}
        facts={[
          { label: "Status", value: "Under clearance" },
          { label: "With", value: "Checker team" },
        ]}
      />
    </>
  );
}
