/**
 * Order capture and role-aware actions — shared by the Orders list, detail and
 * capture screens. The NestJS service implements the same rules server-side.
 */
import type { Role } from "@/types/auth";
import type { Customer, Database, FieldChange, Order, OrderException, Provenance } from "@/types/domain";
import { ACTIONS, applyChanges, audit, canRun, claimPendingImages, describeChanges, isStatusAction, notify, pendingApproval, statusGate, statusOf, STATUS_STEPS, WorkflowError, type ActionId, type Actor } from "./workflow";
import { assertCan } from "./permissions";
import { columnOf, CORE_KEYS, CREATE_FIELDS, normDate, ORDER_FIELDS, type CsvColumn, type OrderFieldSection } from "./orderFields";
import { plural } from "@/lib/format";
import { ensureCustomerAccount, type CustomerAccountCreated } from "./customers";

/* ------------------------------------------------------------- Phases */

export type Phase = "order" | "price" | "payment" | "clearance" | "release";

/** List filters = the 5 status steps (Order · Price · Payment · Clearance · Release). */
export const PHASES: { id: Phase; label: string; step: number }[] = STATUS_STEPS.map((label, step) => ({ id: label.toLowerCase() as Phase, label, step }));

export const inPhase = (o: Order, phase: Phase) => statusOf(o).step === PHASES.find((p) => p.id === phase)!.step;


/* --------------------------------------------------------- Validation */

/** 17-character chassis / VIN (e.g. 1C4HJWKG6JL876617). */
export function isValidChassis(v: string) {
  const s = v.trim().toUpperCase();
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(s);
}

export function findDuplicate(db: Database, chassis: string, exceptId?: string) {
  const s = chassis.trim().toUpperCase();
  if (!s) return undefined;
  return db.orders.find((o) => o.id !== exceptId && o.vehicle.vin.toUpperCase() === s);
}

/* ------------------------------------------------------------ Capture */

export type NewOrderInput = {
  customer: Customer;
  vehicle: Order["vehicle"];
  voyage: Order["voyage"];
  delivery: { transporter: string; address: string };
  /** Reference in the source system, when known. */
  sourceRef?: string;
  /** Internal notes. */
  notes?: string;
  /** Other source-record fields, keyed by record column name. */
  record?: Record<string, string>;
  /** Manual form (default) or a governed CSV import. */
  source?: Order["source"];
  /** Ask a checker to confirm the vehicle is physically in stock. */
  requestStockCheck?: boolean;
  /** Marked "highest risk": the Checker inspects the order (maker-checker) before Generate PO. */
  highRisk?: boolean;
  /** The employee's note to the Checker on why it's highest risk. */
  highRiskNote?: string;
};

/** Field paths that carry provenance on an order. */
export const PROVENANCE_FIELDS = [
  "customer.name",
  "customer.type",
  "customer.contact",
  "customer.email",
  "customer.phone",
  "customer.region",
  "vehicle.vin",
  "vehicle.make",
  "vehicle.model",
  "vehicle.year",
  "vehicle.colour",
  "vehicle.valueNzd",
  "vehicle.odometerKm",
  "voyage.vessel",
  "voyage.voyageNo",
  "voyage.originPort",
  "voyage.destinationPort",
  "voyage.eta",
  "voyage.arrivedAt",
  "delivery.transporter",
  "delivery.address",
  "sourceRef",
  "ownerId",
] as const;

/** Who entered a field and when. Older records fall back to the order's capture. */
export function provenanceOf(o: Order, field: string): Provenance {
  return o.provenance?.[field] ?? { by: o.ownerId, at: o.createdAt, source: o.source };
}

/** Create a draft order. Problems become exceptions — nothing is merged silently. */
export function createOrder(db: Database, actor: Actor, input: NewOrderInput): { db: Database; id: string; account?: CustomerAccountCreated } {
  assertCan(actor.role, "orders.capture");
  const draft = structuredClone(db);
  // First order in an empty workspace starts the AH- sequence.
  const next = Math.max(24800, ...draft.orders.map((o) => Number(o.id.slice(3)))) + 1;
  const id = `AH-${next}`;
  const now = new Date().toISOString();
  // Filled by the system when not given (Create order doesn't ask for them): Ref. no. and AH ref. no. = the order ID, Order date = today.
  const record = { ...input.record, "AH REF.NO.": input.record?.["AH REF.NO."] || id, "ORDER DATE": input.record?.["ORDER DATE"] || now.slice(0, 10) };

  const normalizedVin = input.vehicle.vin.trim().toUpperCase();
  const claimedImages = claimPendingImages(draft, normalizedVin);
  const combinedImages = [...(input.vehicle.images ?? []), ...claimedImages];

  const order: Order = {
    id,
    createdAt: now,
    updatedAt: now,
    source: input.source ?? "manual",
    ownerId: actor.id,
    stage: "draft",
    customer: input.customer,
    vehicle: {
      ...input.vehicle,
      vin: normalizedVin,
      ...(combinedImages.length ? { images: combinedImages } : {}),
    },
    voyage: input.voyage,
    charges: [],
    paymentStatus: "not_invoiced",
    delivery: input.delivery,
    reconciled: false,
    sourceRef: input.sourceRef?.trim() || id,
    notes: input.notes?.trim() || undefined,
    record,
    provenance: Object.fromEntries(PROVENANCE_FIELDS.map((f) => [f, { by: actor.id, at: now, source: input.source ?? ("manual" as const) }])),
  };
  draft.orders.push(order);
  // The buyer gets their own way in with their first order: an account on the Customer portal
  // and a temporary password emailed to the address on the order (domain/customers). A buyer
  // who already has a login keeps the password they have.
  const account = ensureCustomerAccount(draft, actor, order.customer, id);
  if (account) audit(draft, actor, "Customer portal access sent", `Temporary password emailed to ${account.email} · ${account.reference}`, id);
  audit(
    draft,
    actor,
    input.source === "import" ? "Order imported" : "Order captured",
    `${order.vehicle.year} ${order.vehicle.make} ${order.vehicle.model} for ${order.customer.name}${input.sourceRef?.trim() ? ` · ref ${input.sourceRef.trim()}` : ""}`,
    id,
  );
  if (claimedImages.length > 0) {
    audit(draft, "system", "Vehicle images auto-attached", `${plural(claimedImages.length, "queued photo")} matched by chassis ${normalizedVin}`, id);
  }

  if (input.highRisk) {
    const note = input.highRiskNote?.trim() || undefined;
    order.highRisk = true;
    order.highRiskNote = note;
    order.riskInspection = { status: "requested", requestedBy: actor.id, requestedAt: now, requestNote: note };
    draft.approvals.unshift({ id: `apr_${crypto.randomUUID().slice(0, 8)}`, orderId: id, kind: "inspection", requestedBy: actor.id, requestedAt: now, status: "pending", requestNote: note });
    audit(draft, actor, "Marked highest risk", `Risk check (inspection) requested from the Checker — Generate PO waits for it${note ? ` · Note: ${note}` : ""}`, id);
    notify(draft, id, "Checker team", "in_app", `${id} — highest risk, risk check requested${note ? ` — ${note}` : ""}`);
  }

  if (input.requestStockCheck) {
    order.stock = { status: "requested", requestedBy: actor.id, requestedAt: now };
    draft.approvals.unshift({ id: `apr_${crypto.randomUUID().slice(0, 8)}`, orderId: id, kind: "stock_check", requestedBy: actor.id, requestedAt: now, status: "pending" });
    audit(draft, actor, "Stock check requested", "Raised at Create order — a checker confirms the vehicle is in stock", id);
    notify(draft, id, "Checker team", "in_app", `${id} — stock check requested`);
  }

  const raise = (ex: Pick<OrderException, "type" | "reason" | "severity" | "blocking">) => {
    draft.exceptions.unshift({
      id: `exc_${crypto.randomUUID().slice(0, 8)}`,
      orderId: id,
      createdAt: now,
      status: "open",
      ownerRole: "employee",
      ...ex,
    });
    audit(draft, "system", "Exception raised", ex.reason, id);
  };

  if (!isValidChassis(order.vehicle.vin)) {
    raise({ type: "validation", reason: "Chassis number fails format check", severity: "high", blocking: true });
  }
  const dupe = findDuplicate(db, order.vehicle.vin);
  if (dupe) {
    raise({ type: "duplicate", reason: `Possible duplicate of ${dupe.id} — same chassis number`, severity: "high", blocking: true });
  }

  return { db: draft, id, account };
}

/* ------------------------------------------------------- Next actions */

export type AvailableAction = { id: ActionId; label: string; blocked: string | null };

/** Actions this user's role could take on the order now (with the reason when blocked). */
/** Actions offered elsewhere on the page (exceptions, charges, pending change) — not as header buttons. */
const INLINE_ACTIONS: ActionId[] = ["resolve_exception", "raise_exception", "edit_charges", "save_shipping", "approve_change", "reject_change", "mark_high_risk"];

export function actionsFor(db: Database, actor: Actor, order: Order): AvailableAction[] {
  return (Object.keys(ACTIONS) as ActionId[])
    .filter((id) => !INLINE_ACTIONS.includes(id))
    // Details are confirmed by Generate PO in Price & PO, so there's no separate button.
    .filter((id) => id !== "validate")
    .filter((id) => {
      const rule = ACTIONS[id];
      return rule.roles.includes(actor.role) && (!rule.from || rule.from.includes(order.stage));
    })
    // Main steps stay hidden until it's this role's turn — the page shows "Waiting on …" instead.
    .filter((id) => !(isStatusAction(id) && statusGate(order, id)))
    .filter((id) => !((id === "confirm_stock_found" || id === "confirm_stock_not_found") && !pendingApproval(db, order.id, "stock_check")))
    .filter((id) => !((id === "pass_inspection" || id === "fail_inspection") && !pendingApproval(db, order.id, "inspection")))
    .map((id) => ({ id, label: ACTIONS[id].label, blocked: canRun(db, actor, id, order) }));
}

/** Who acts next and what they do — straight from the one order status. */
export function nextStep(o: Order): { role: Role; text: string } {
  const st = statusOf(o);
  const role: Role = st.owner === "none" ? "employee" : st.owner;
  return { role, text: st.todo };
}

/* ------------------------------------------------------------ Editing */

export type EditableField = {
  /** Order path ("vehicle.vin") or "record.<COLUMN>" for a source-record field. */
  key: string;
  label: string;
  group: "Customer" | "Vehicle" | "Voyage" | "Inspection" | "Delivery" | "Record";
  /** Changes to these need a second person's sign-off (maker-checker). */
  highRisk?: boolean;
  required?: boolean;
  /** Required on Create order, but older orders may not have it: it can't be cleared once filled. */
  requiredIfSet?: boolean;
  type?: "text" | "number" | "date" | "email" | "select";
  options?: { value: string; label: string }[];
  get: (o: Order) => string;
};

const day = (iso?: string) => (iso ? iso.slice(0, 10) : "");

/** The order's own fields, labelled like the source record (same names as Create order). */
const MODEL_FIELDS: EditableField[] = [
  { key: "sourceRef", label: "Ref. no.", group: "Record", get: (o) => o.sourceRef ?? "" },
  { key: "customer.name", label: "Buyer name", group: "Customer", highRisk: true, required: true, get: (o) => o.customer.name },
  { key: "customer.address", label: "Buyer address", group: "Customer", requiredIfSet: true, get: (o) => o.customer.address ?? "" },
  { key: "customer.phone", label: "Buyer phone number", group: "Customer", get: (o) => o.customer.phone },
  { key: "customer.email", label: "Buyer email", group: "Customer", type: "email", required: true, get: (o) => o.customer.email },
  { key: "customer.type", label: "Buyer type", group: "Customer", highRisk: true, type: "select", options: [{ value: "dealer", label: "Dealer" }, { value: "private", label: "Private buyer" }], get: (o) => o.customer.type },
  { key: "customer.contact", label: "Contact person", group: "Customer", required: true, get: (o) => o.customer.contact },
  { key: "customer.region", label: "Region", group: "Customer", required: true, get: (o) => o.customer.region },
  { key: "vehicle.vin", label: "Chassis no.", group: "Vehicle", highRisk: true, required: true, get: (o) => o.vehicle.vin },
  { key: "vehicle.make", label: "Make", group: "Vehicle", required: true, get: (o) => o.vehicle.make },
  { key: "vehicle.model", label: "Car name", group: "Vehicle", required: true, get: (o) => o.vehicle.model },
  { key: "vehicle.year", label: "Year", group: "Vehicle", type: "number", required: true, get: (o) => String(o.vehicle.year) },
  { key: "vehicle.colour", label: "Car color", group: "Vehicle", get: (o) => o.vehicle.colour },
  { key: "vehicle.odometerKm", label: "Mileage (km)", group: "Vehicle", type: "number", get: (o) => (o.vehicle.odometerKm == null ? "" : String(o.vehicle.odometerKm)) },
  { key: "vehicle.valueNzd", label: "Customs value (NZD)", group: "Vehicle", type: "number", highRisk: true, required: true, get: (o) => String(o.vehicle.valueNzd) },
  { key: "voyage.vessel", label: "Vessel", group: "Voyage", required: true, get: (o) => o.voyage.vessel },
  { key: "voyage.voyageNo", label: "Voy. no.", group: "Voyage", required: true, get: (o) => o.voyage.voyageNo },
  { key: "voyage.originPort", label: "POL (port of loading)", group: "Voyage", required: true, get: (o) => o.voyage.originPort },
  { key: "voyage.destinationPort", label: "POD (port of discharge)", group: "Voyage", required: true, get: (o) => o.voyage.destinationPort },
  { key: "voyage.eta", label: "ETA", group: "Voyage", type: "date", required: true, get: (o) => day(o.voyage.eta) },
  { key: "voyage.arrivedAt", label: "Arrived", group: "Voyage", type: "date", get: (o) => day(o.voyage.arrivedAt) },
  { key: "notes", label: "Note", group: "Voyage", get: (o) => o.notes ?? "" },
  { key: "delivery.transporter", label: "Transporter", group: "Delivery", get: (o) => o.delivery?.transporter ?? "" },
  { key: "delivery.address", label: "Delivery address", group: "Delivery", get: (o) => o.delivery?.address ?? "" },
];

const RECORD_GROUP: Record<OrderFieldSection, EditableField["group"] | null> = {
  order: "Record",
  customer: "Customer",
  vehicle: "Vehicle",
  freight: "Voyage",
  inspection: "Inspection",
};
/** Price and currency set the customs value, so they need a checker like the value itself. */
const RECORD_HIGH_RISK = new Set(["PRICE", "CURRENCY"]);

/** The other Create order fields, stored in `order.record` under their record column name. */
const RECORD_FIELDS: EditableField[] = ORDER_FIELDS.filter((f) => !CORE_KEYS.has(f.key) && RECORD_GROUP[f.section] && f.type !== "yesno").map((f) => {
  const column = columnOf(f);
  return {
    key: `record.${column}`,
    label: f.label,
    group: RECORD_GROUP[f.section]!,
    highRisk: RECORD_HIGH_RISK.has(column) || undefined,
    requiredIfSet: f.required || undefined,
    type: f.type === "number" || f.type === "date" || f.type === "email" || f.type === "select" ? f.type : undefined,
    options: f.options,
    get: (o: Order) => (f.type === "date" ? normDate(o.record?.[column] ?? "") : (o.record?.[column] ?? "")),
  };
});

/** Every editable field, grouped, in the same order as Create order within each group. */
export const EDITABLE_FIELDS: EditableField[] = (["Record", "Customer", "Vehicle", "Voyage", "Inspection", "Delivery"] as const).flatMap((g) => [
  ...MODEL_FIELDS.filter((f) => f.group === g),
  ...RECORD_FIELDS.filter((f) => f.group === g),
]);

/** Create order field key → Edit order key (the order's own fields; the rest live in `record`). */
const MODEL_KEY: Record<string, string> = {
  customer_name: "customer.name",
  buyer_address: "customer.address",
  phone: "customer.phone",
  email: "customer.email",
  vin: "vehicle.vin",
  make: "vehicle.make",
  model: "vehicle.model",
  year: "vehicle.year",
  colour: "vehicle.colour",
  odometer_km: "vehicle.odometerKm",
  vessel: "voyage.vessel",
  voyage_no: "voyage.voyageNo",
  origin_port: "voyage.originPort",
  destination_port: "voyage.destinationPort",
  eta: "voyage.eta",
  notes: "notes",
};

export type EditStepField = EditableField & { column: CsvColumn };

/**
 * Edit order shows exactly what Create order asks — the same steps (Buyer · Vehicle · Shipping),
 * fields, labels and order. Fields filled by the system or later by a role (refs, invoice no.,
 * logistics, inspection) are changed at that role's own step, not here.
 */
export const EDIT_STEPS: { section: OrderFieldSection; fields: EditStepField[] }[] = (["customer", "vehicle", "freight"] as const).map((section) => ({
  section,
  fields: CREATE_FIELDS.filter((c) => c.section === section).flatMap((c) => {
    const f = EDITABLE_FIELDS.find((e) => e.key === (MODEL_KEY[c.key] ?? `record.${columnOf(c)}`));
    return f ? [{ ...f, label: c.label, column: c }] : [];
  }),
}));

/** Check edited values; returns field → message for anything invalid. */
export function validateEdits(db: Database, order: Order, values: Record<string, string>): Record<string, string> {
  const errors: Record<string, string> = {};
  // Only the fields being sent are checked, so a value the page doesn't show never blocks a save.
  for (const f of EDITABLE_FIELDS) {
    if (values[f.key] === undefined) continue;
    const v = values[f.key].trim();
    if ((f.required || (f.requiredIfSet && f.get(order).trim())) && !v) errors[f.key] = "Required";
    else if (f.type === "number" && v && (Number.isNaN(Number(v)) || Number(v) < 0)) errors[f.key] = "Enter a valid number";
    else if (f.type === "email" && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errors[f.key] = "Enter a valid email";
    else if (f.type === "date" && v && Number.isNaN(Date.parse(v))) errors[f.key] = "Enter a valid date";
  }
  const year = Number(values["vehicle.year"] ?? order.vehicle.year);
  if (values["vehicle.year"] !== undefined && !errors["vehicle.year"] && (year < 1980 || year > new Date().getFullYear() + 1)) errors["vehicle.year"] = "Check the year";
  const vin = (values["vehicle.vin"] ?? order.vehicle.vin).trim().toUpperCase();
  if (!errors["vehicle.vin"] && vin !== order.vehicle.vin.toUpperCase()) {
    if (!isValidChassis(vin)) errors["vehicle.vin"] = "Enter a 17-character chassis / VIN (e.g. 1C4HJWKG6JL876617)";
    else {
      const dupe = findDuplicate(db, vin, order.id);
      if (dupe) errors["vehicle.vin"] = `Already on ${dupe.id} — duplicates are never merged`;
    }
  }
  return errors;
}

/**
 * Edit an order. Low-risk fields apply at once with before/after in the audit
 * trail; high-risk fields (chassis, customer identity, customs value) wait for
 * a checker's approval and change nothing until then.
 */
export function editOrder(db: Database, actor: Actor, orderId: string, values: Record<string, string>) {
  assertCan(actor.role, "orders.edit");
  const draft = structuredClone(db);
  const order = draft.orders.find((o) => o.id === orderId);
  if (!order) throw new WorkflowError("Order not found.");
  if (order.stage === "released") throw new WorkflowError("Released orders can't be edited.");
  const errors = validateEdits(draft, order, values);
  if (Object.keys(errors).length) throw new WorkflowError("Check the highlighted fields.");

  const fmt = (f: EditableField, v: string) => (f.options ? (f.options.find((x) => x.value === v)?.label ?? v) : v);
  const changes: (FieldChange & { highRisk?: boolean })[] = EDITABLE_FIELDS.filter((f) => values[f.key] !== undefined && values[f.key].trim() !== f.get(order))
    .map((f) => ({ field: f.key, label: f.label, before: fmt(f, f.get(order)), after: values[f.key].trim(), highRisk: f.highRisk }));
  const now = new Date().toISOString();
  // On clearance hold the fix goes straight back to the Checker with the resubmission, so high-risk
  // changes apply now instead of waiting in a separate order-change approval.
  const onHold = order.stage === "clearance_hold";
  const direct = changes.filter((c) => !c.highRisk || onHold).map(({ field, label, before, after }) => ({ field, label, before, after }));
  const review = changes.filter((c) => c.highRisk && !onHold).map(({ field, label, before, after }) => ({ field, label, before, after }));

  if (review.length && pendingApproval(draft, orderId, "order_change")) {
    throw new WorkflowError("A change to this order is already waiting for approval.");
  }
  if (direct.length) {
    applyChanges(draft, order, direct, actor, now);
    // Show readable values (e.g. "Dealer") in the trail, store raw values on the record.
    const shown = direct.map((c) => {
      const f = EDITABLE_FIELDS.find((x) => x.key === c.field)!;
      return { ...c, after: fmt(f, c.after) };
    });
    audit(draft, actor, "Order updated", describeChanges(shown), orderId);
  }
  if (review.length) {
    draft.approvals.unshift({
      id: `apr_${crypto.randomUUID().slice(0, 8)}`,
      orderId,
      kind: "order_change",
      requestedBy: actor.id,
      requestedAt: now,
      status: "pending",
      changes: review,
    });
    order.updatedAt = now;
    audit(draft, actor, "Order change requested", describeChanges(review), orderId);
  }
  return { db: draft, applied: direct.length, pending: review.length };
}
