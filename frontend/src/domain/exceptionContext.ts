/**
 * Exception context — ties every exception to the order's own activity:
 *  - where it came from: the order's stage (Create order, Price & PO, Awaiting payment…) when raised;
 *  - the Create order fields it is about (Buyer · Vehicle · Shipping), with each field's
 *    live value from the order, so the exception and the order never disagree.
 *
 * Exceptions raised by hand carry their fields and stage. System-raised and older ones get
 * them from `stampExceptions`, which runs on every save and on load (backfill), so all
 * views — Exceptions list, exception page, order page — read the same, synced data.
 */
import type { Database, ExceptionStage, Order, OrderException } from "@/types/domain";
import { CREATE_FIELDS, SECTION_LABEL, STEP_GROUPS, type OrderFieldSection } from "./orderFields";
import { EDIT_STEPS } from "./orders";
import { statusOf, type StatusKey } from "./workflow";

/* ------------------------------------------------------------------ Stage */

export const STAGE_LABEL: Record<ExceptionStage, string> = {
  create: "Create order",
  po: "Price & PO",
  invoice: "Generate invoice",
  payment: "Awaiting payment",
  // Recording the payment clears it, so this is simply "paid".
  paid: "Payment cleared",
  checker: "Awaiting Checker",
  ready: "Ready for release",
  released: "Released",
};

/** Flow order, for "moved on since" comparisons. */
const STAGE_ORDER: ExceptionStage[] = ["create", "po", "invoice", "payment", "paid", "checker", "ready", "released"];

/** The order's status → its group in the employee's My work queue (same groups as domain/queue). */
const STATUS_STAGE: Record<StatusKey, ExceptionStage> = {
  draft: "po",
  pricing: "po",
  invoice_pending: "invoice",
  awaiting_payment: "payment",
  payment_hold: "payment",
  // Legacy data only: recording a payment now clears it in the same step.
  payment_received: "paid",
  payment_cleared: "paid",
  under_clearance: "checker",
  clearance_hold: "checker",
  cleared: "ready",
  released: "released",
};

/** Where the order sits in My work queue right now. */
export function stageNow(o: Order): ExceptionStage {
  return STATUS_STAGE[statusOf(o).key] ?? "po";
}

/** Stage at raise time for an exception that didn't record one (system-raised or older data). */
function inferStage(e: OrderException, o: Order): ExceptionStage {
  // Raised within minutes of the order being created → at Create order.
  if (Math.abs(Date.parse(e.createdAt) - Date.parse(o.createdAt)) < 15 * 60_000) return "create";
  if (/on capture|at capture|create order|order entry|at entry/i.test(e.reason)) return "create";
  if (e.type === "payment") return "payment";
  if (e.type === "reconciliation") return "paid";
  if (e.type === "pricing") return "po";
  if (/inspection|clearance|release|checker/i.test(e.reason)) return "checker";
  return e.status === "open" ? stageNow(o) : "po";
}

/* ----------------------------------------------------------------- Fields */

/** Reason keywords → Create order fields. Checked in order; all matches are kept. */
const KEYWORDS: [RegExp, string[]][] = [
  [/chassis|\bvin\b|duplicate/i, ["vin"]],
  [/odometer|mileage|\bkm\b/i, ["odometer_km"]],
  [/\bmake\b|manufacturer/i, ["make"]],
  [/car name|\bmodel\b(?! code| variant)/i, ["model"]],
  [/model code/i, ["model_code"]],
  [/\bgrade\b/i, ["grade"]],
  [/\byear\b/i, ["year"]],
  [/colou?r/i, ["colour"]],
  [/engine|\bcc\b/i, ["engine_cc"]],
  [/\bfuel\b/i, ["fuel"]],
  [/buyer name|customer name/i, ["customer_name"]],
  [/buyer (?:email|e-mail)|\bemail\b/i, ["email"]],
  [/buyer phone|\bphone\b/i, ["phone"]],
  [/buyer address|\baddress\b/i, ["buyer_address"]],
  [/shipping company|carrier|shipping line/i, ["shipping_company"]],
  [/vessel/i, ["vessel"]],
  [/voyage|\bvoy\b/i, ["voyage_no"]],
  [/booking/i, ["booking_no"]],
  [/port of loading|\bpol\b/i, ["origin_port"]],
  [/port of discharge|\bpod\b/i, ["destination_port"]],
  [/\betd\b|departure/i, ["etd"]],
  [/\beta\b|arrival/i, ["eta"]],
  [/consignee/i, ["consignee_name", "consignee_address"]],
  [/shipper/i, ["shipper_name"]],
];

const CREATE_KEYS = new Set(CREATE_FIELDS.map((f) => f.key));

/** Fields for an exception that didn't record any, matched from its reason and type. */
function inferFields(e: OrderException): string[] {
  const out = new Set<string>();
  for (const [re, keys] of KEYWORDS) if (re.test(e.reason)) keys.forEach((k) => out.add(k));
  if (!out.size && e.type === "duplicate") out.add("vin");
  // A failed inspection is about the vehicle itself.
  if (!out.size && /inspection/i.test(e.reason)) ["vin", "make", "model", "year"].forEach((k) => out.add(k));
  return [...out].filter((k) => CREATE_KEYS.has(k));
}

/** Bump when the inference rules change: auto-filled context is re-derived once, hand-picked context never. */
export const CONTEXT_RULES_VERSION = 4;

/**
 * Fill in `stage` and `fields` wherever they're missing (or were auto-filled by older rules), in place. Runs after every save and on
 * load, so new system-raised exceptions and older data carry the same context as hand-raised ones.
 * Returns true when anything changed.
 */
export function stampExceptions(db: Database): boolean {
  let changed = false;
  for (const e of db.exceptions) {
    if (e.contextManual || e.contextAuto === CONTEXT_RULES_VERSION) continue;
    const o = db.orders.find((x) => x.id === e.orderId);
    if (!o) continue;
    // A stage given at raise time (e.g. by Raise exception) is kept; only missing pieces are inferred.
    const given = e.contextAuto === undefined && e.stage;
    if (!given) e.stage = inferStage(e, o);
    e.fields = e.fields && e.contextAuto === undefined && given ? e.fields : inferFields(e);
    e.contextAuto = CONTEXT_RULES_VERSION;
    changed = true;
  }
  return changed;
}

/**
 * Exceptions are only ever about the Create order fields the team captured — never about documents the
 * business doesn't take (biosecurity clearances, export certificates, auction sheets, remittance advice).
 * Older wording is restated on the field it concerns (same owner, stage, blocking and status).
 * Used by the seed and by the on-load upgrade, so every portal shows the same, field-based exceptions.
 */
export const FIELD_RESTATEMENTS: Record<string, { reason: string; fields: string[] }> = {
  "Biosecurity clearance document pending": { reason: "Document consignee name doesn't match the buyer", fields: ["consignee_name"] },
  "Document consignee name differs from the biosecurity clearance": { reason: "Document consignee name doesn't match the buyer", fields: ["consignee_name"] },
  "Biosecurity clearance certificate doesn't match the chassis number": { reason: "Chassis number doesn't match the vehicle make and model", fields: ["vin"] },
  "Odometer reading on the export certificate differs from the auction sheet": { reason: "Mileage entered doesn't match the vehicle's odometer", fields: ["odometer_km"] },
  "Remittance reference doesn't match the PO": { reason: "Buyer name doesn't match the registered company name", fields: ["customer_name"] },
  "Buyer name on the remittance doesn't match the order": { reason: "Buyer name doesn't match the registered company name", fields: ["customer_name"] },
  "Bank reference unmatched": { reason: "Buyer email bounced — check the address", fields: ["email"] },
  "Buyer email on the remittance advice doesn't match the order": { reason: "Buyer email bounced — check the address", fields: ["email"] },
};

/** Replace any old wording inside a longer text (audit details, hold reasons). */
function restateText(text: string): string {
  let out = text;
  for (const [from, to] of Object.entries(FIELD_RESTATEMENTS)) if (out.includes(from)) out = out.split(from).join(to.reason);
  return out;
}

/**
 * Restate exceptions from FIELD_RESTATEMENTS in place — plus the same wording wherever it was copied
 * (clearance-hold reasons, checker decisions, audit entries). Returns true when anything changed.
 */
export function restateExceptions(db: Database): boolean {
  let changed = false;
  for (const e of db.exceptions) {
    const r = FIELD_RESTATEMENTS[e.reason];
    if (!r) continue;
    e.reason = r.reason;
    e.fields = r.fields;
    if (e.type === "missing_evidence" || e.type === "other") e.type = "validation";
    e.contextManual = true;
    changed = true;
  }
  for (const o of db.orders) {
    if (o.clearanceHold?.reason) {
      const next = restateText(o.clearanceHold.reason);
      if (next !== o.clearanceHold.reason) {
        o.clearanceHold.reason = next;
        changed = true;
      }
    }
  }
  for (const a of db.approvals) {
    if (a.reason) {
      const next = restateText(a.reason);
      if (next !== a.reason) {
        a.reason = next;
        changed = true;
      }
    }
  }
  for (const n of db.notices ?? []) {
    const next = restateText(n.subject);
    if (next !== n.subject) {
      n.subject = next;
      changed = true;
    }
  }
  for (const ev of db.audit) {
    if (ev.detail) {
      const next = restateText(ev.detail);
      if (next !== ev.detail) {
        ev.detail = next;
        changed = true;
      }
    }
  }
  return changed;
}

/* ----------------------------------------------------------- Read model */

export type ExceptionField = {
  key: string;
  label: string;
  /** Create order step (Buyer · Vehicle · Shipping) and its index, for "Edit" links. */
  step: string;
  stepIndex: number;
  /** Headed group within the step, e.g. "Identification", "Documents". */
  group: string;
  /** The order's current value for the field ("" when empty). */
  value: string;
};

export type ExceptionContext = {
  /** Stage when raised. */
  stage: ExceptionStage;
  /** Where the order is now; differs from `stage` once it has moved on. */
  now: ExceptionStage;
  moved: boolean;
  fields: ExceptionField[];
  /** The related fields grouped as on Create order: "Vehicle › Identification". */
  groups: { title: string; step: string; stepIndex: number; fields: ExceptionField[] }[];
};

const STEP_NAME: Partial<Record<OrderFieldSection, string>> = { customer: "Buyer", vehicle: "Vehicle", freight: "Shipping" };

function groupOf(section: OrderFieldSection, key: string) {
  return STEP_GROUPS[section]?.find((g) => g.keys.includes(key))?.title ?? "Other";
}

/** Everything a view needs to show an exception in context. */
export function exceptionContext(db: Database, e: OrderException): ExceptionContext | null {
  const o = db.orders.find((x) => x.id === e.orderId);
  if (!o) return null;
  const stage = e.stage ?? inferStage(e, o);
  const now = stageNow(o);
  const keys = e.fields ?? inferFields(e);

  const fields: ExceptionField[] = keys.flatMap((key) => {
    const stepIndex = EDIT_STEPS.findIndex((s) => s.fields.some((f) => f.column.key === key));
    if (stepIndex < 0) return [];
    const step = EDIT_STEPS[stepIndex];
    const f = step.fields.find((x) => x.column.key === key)!;
    return [{ key, label: f.label, step: STEP_NAME[step.section] ?? SECTION_LABEL[step.section], stepIndex, group: groupOf(step.section, key), value: f.get(o).trim() }];
  });

  const groups: ExceptionContext["groups"] = [];
  for (const f of fields) {
    const title = `${f.step} › ${f.group}`;
    const g = groups.find((x) => x.title === title);
    if (g) g.fields.push(f);
    else groups.push({ title, step: f.step, stepIndex: f.stepIndex, fields: [f] });
  }

  return { stage, now, moved: STAGE_ORDER.indexOf(now) > STAGE_ORDER.indexOf(stage), fields, groups };
}

/** Create order fields to pick from when raising an exception, grouped as on the form. */
export const RAISE_FIELD_GROUPS = EDIT_STEPS.map((s) => ({
  step: STEP_NAME[s.section] ?? SECTION_LABEL[s.section],
  groups: (STEP_GROUPS[s.section] ?? []).map((g) => ({
    title: g.title,
    fields: g.keys.flatMap((k) => {
      const f = s.fields.find((x) => x.column.key === k);
      return f ? [{ key: k, label: f.label }] : [];
    }),
  })).filter((g) => g.fields.length),
}));
