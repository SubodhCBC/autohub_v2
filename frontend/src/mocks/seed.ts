/**
 * Deterministic dummy dataset — realistic NZ vehicle-import orders.
 * Every company, person, vessel and number here is fictional.
 */
import { backfill } from "./backfill";
import { chargesOnlyBreakdown, invoiceDueAt } from "@/domain/pricing";
import { ACTIONS, STAGES, STAGE_INDEX, type ActionId } from "@/domain/workflow";
import type {
  Approval,
  AuditEvent,
  Charge,
  Customer,
  Database,
  Order,
  OrderException,
  OrderStage,
  Settings,
  StaffUser,
} from "@/types/domain";
import { DEMO_USERS } from "./session";

/** Bump on a schema change: every browser and the shared server copy reseed once. */
export const DB_VERSION = 9;

/* Small seeded PRNG so every reset produces the same data. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20261130);
const pick = <T,>(arr: readonly T[]) => arr[Math.floor(rand() * arr.length)];
const between = (min: number, max: number) => Math.round(min + rand() * (max - min));
const round5 = (n: number) => Math.round(n / 5) * 5;

/* ---------------------------------------------------------------- Settings */

export const REQUIRED_FIELD_LABELS: Record<string, string> = {
  vin: "VIN / chassis number",
  vessel: "Vessel & voyage",
  customer: "Customer (buyer / consignee)",
  exportCertificate: "Export certificate",
  biosecurity: "Biosecurity clearance",
  odometer: "Odometer reading",
};

const DEFAULT_SETTINGS: Settings = {
  overrideThresholdPct: 10,
  releaseRequiresCleared: true,
  segregationOfDuties: true,
  requiredFields: { vin: true, vessel: true, customer: true, exportCertificate: true, biosecurity: true, odometer: false },
  integrations: { manual: "live", file_import: "mock", hubnet: "disabled", interim_ledger: "mock", exo: "disabled", notifications: "mock" },
};

/* ------------------------------------------------------------------ People */

export const STAFF: StaffUser[] = [
  { ...DEMO_USERS.admin, employeeId: "EMP-1001", status: "active", mfa: true },
  { ...DEMO_USERS.employee, employeeId: "EMP-1002", status: "active", mfa: true },
  { ...DEMO_USERS.finance, employeeId: "EMP-1003", status: "active", mfa: true },
  { ...DEMO_USERS.checker, employeeId: "EMP-1004", status: "active", mfa: true },
  { employeeId: "EMP-1005", id: "usr_hemi", name: "Hemi Walker", email: "hemi.walker@autohub.test", role: "employee", title: "Logistics Coordinator", status: "active", mfa: true },
  { employeeId: "EMP-1006", id: "usr_sophie", name: "Sophie Chen", email: "sophie.chen@autohub.test", role: "employee", title: "Operations Coordinator", status: "active", mfa: true },
  { employeeId: "EMP-1007", id: "usr_daniel", name: "Daniel Fraser", email: "daniel.fraser@autohub.test", role: "finance", title: "Accounts Receivable", status: "active", mfa: true },
  { employeeId: "EMP-1008", id: "usr_priya", name: "Priya Nair", email: "priya.nair@autohub.test", role: "checker", title: "Operations Manager", status: "active", mfa: true },
  { employeeId: "EMP-1009", id: "usr_tom", name: "Tom Rangi", email: "tom.rangi@autohub.test", role: "employee", title: "Yard Coordinator", status: "invited", mfa: false },
  { employeeId: "EMP-1010", id: "usr_grace", name: "Grace Liu", email: "grace.liu@autohub.test", role: "finance", title: "Finance Manager", status: "suspended", mfa: true },
];

const EMPLOYEES = ["usr_employee", "usr_hemi", "usr_sophie"];
const FINANCE = ["usr_finance", "usr_daniel"];
const CHECKERS = ["usr_checker", "usr_priya"];

/**
 * The demo buyer, shipped with EVERY workspace — including the empty one.
 *
 * The four staff demo accounts are in `STAFF`, so the staff tabs on the sign-in screen work in
 * any workspace. Buyer accounts are normally created by Create order, which meant the Customer
 * tab failed on a fresh workspace: no orders, no buyer, no account to sign in to. On Vercel the
 * shared copy also starts empty and every browser adopts it, so the Customer tab failed there
 * until someone loaded sample data. This keeps all five tabs behaving the same; with no orders
 * the buyer simply lands on the portal's own empty state.
 */
export const DEMO_CUSTOMER: StaffUser = { ...DEMO_USERS.customer, employeeId: "CUS-1001", status: "active", mfa: false };

const CUSTOMERS: Customer[] = [
  { id: "cus_01", name: "Harbourview Motors", type: "dealer", contact: "Ben Harris", email: "accounts@harbourview.test", phone: "09 555 0142", region: "Auckland" },
  { id: "cus_02", name: "Kiwi Auto Traders", type: "dealer", contact: "Rachel Ngata", email: "orders@kiwiauto.test", phone: "07 555 0187", region: "Waikato" },
  { id: "cus_03", name: "Southern Cross Cars", type: "dealer", contact: "Sam O'Connor", email: "sam@southerncross.test", phone: "03 555 0123", region: "Canterbury" },
  { id: "cus_04", name: "Bay City Imports", type: "dealer", contact: "Leilani Tupou", email: "imports@baycity.test", phone: "07 555 0164", region: "Bay of Plenty" },
  { id: "cus_05", name: "Capital Car Co", type: "dealer", contact: "Oliver Grant", email: "oliver@capitalcar.test", phone: "04 555 0119", region: "Wellington" },
  { id: "cus_06", name: "Otago Motor Group", type: "dealer", contact: "Fiona McLeod", email: "fiona@otagomotor.test", phone: "03 555 0171", region: "Otago" },
  { id: "cus_07", name: "Ridgeline Vehicles", type: "dealer", contact: "Arjun Mehta", email: "arjun@ridgeline.test", phone: "06 555 0135", region: "Hawke's Bay" },
  { id: "cus_08", name: "Takapuna Auto House", type: "dealer", contact: "Mia Thompson", email: "mia@takapunaauto.test", phone: "09 555 0158", region: "Auckland" },
  { id: "cus_09", name: "Ana Fifita", type: "private", contact: "Ana Fifita", email: "ana.fifita@mail.test", phone: "021 555 0193", region: "Auckland" },
  { id: "cus_10", name: "Mark Davidson", type: "private", contact: "Mark Davidson", email: "mark.d@mail.test", phone: "027 555 0147", region: "Canterbury" },
  { id: "cus_11", name: "Ella Rāwiri", type: "private", contact: "Ella Rāwiri", email: "ella.rawiri@mail.test", phone: "022 555 0176", region: "Manawatū-Whanganui" },
  { id: "cus_12", name: "Josh Kim", type: "private", contact: "Josh Kim", email: "josh.kim@mail.test", phone: "021 555 0129", region: "Wellington" },
];

/* ---------------------------------------------------------------- Vehicles */

const JP_MODELS = [
  { make: "Toyota", model: "Aqua", wmi: "JTD", code: "NHP10", value: [9000, 15000] },
  { make: "Toyota", model: "Prius", wmi: "JTD", code: "ZVW30", value: [11000, 18000] },
  { make: "Toyota", model: "Corolla Fielder", wmi: "JT2", code: "NKE165", value: [12000, 19000] },
  { make: "Toyota", model: "Hiace", wmi: "JTF", code: "TRH200", value: [26000, 42000] },
  { make: "Mazda", model: "Axela", wmi: "JM1", code: "BM5FP", value: [10000, 16000] },
  { make: "Mazda", model: "CX-5", wmi: "JM3", code: "KE2FW", value: [17000, 27000] },
  { make: "Nissan", model: "Leaf", wmi: "JN1", code: "ZE1", value: [14000, 24000] },
  { make: "Nissan", model: "Note e-Power", wmi: "JN1", code: "HE12", value: [11000, 17000] },
  { make: "Honda", model: "Fit Hybrid", wmi: "JHM", code: "GP5", value: [9000, 14000] },
  { make: "Honda", model: "Vezel", wmi: "JHM", code: "RU3", value: [16000, 24000] },
  { make: "Subaru", model: "Levorg", wmi: "JF1", code: "VM4", value: [15000, 23000] },
  { make: "Suzuki", model: "Swift", wmi: "JS2", code: "ZC83S", value: [10000, 15000] },
  { make: "Mitsubishi", model: "Outlander PHEV", wmi: "JA4", code: "GG2W", value: [18000, 29000] },
] as const;

const UK_MODELS = [
  { make: "BMW", model: "320d", wmi: "WBA", value: [24000, 36000] },
  { make: "Land Rover", model: "Discovery Sport", wmi: "SAL", value: [32000, 48000] },
  { make: "MINI", model: "Cooper", wmi: "WMW", value: [18000, 26000] },
] as const;

const COLOURS = ["Pearl White", "Silver", "Black", "Graphite Grey", "Soul Red", "Deep Blue", "Champagne", "Ice Grey"];
const VIN_CHARS = "ABCDEFGHJKLMNPRSTUVWXYZ0123456789";
const vinTail = (n: number) => Array.from({ length: n }, () => pick(VIN_CHARS.split(""))).join("");

const JP_ROUTES = [
  { vessel: "MV Southern Crest", prefix: "SC", origin: "Nagoya" },
  { vessel: "MV Pacific Aurora", prefix: "PA", origin: "Osaka" },
  { vessel: "MV Tasman Trader", prefix: "TT", origin: "Yokohama" },
  { vessel: "MV Kōwhai Star", prefix: "KS", origin: "Kobe" },
];
const UK_ROUTE = { vessel: "MV Aotea Horizon", prefix: "AO", origin: "Southampton" };
const NZ_PORTS = ["Auckland", "Auckland", "Auckland", "Tauranga", "Wellington", "Lyttelton"];
const TRANSPORTERS = ["Pacific Car Carriers", "Northline Transport", "KiwiHaul Logistics"];
const STREETS = ["Great South Road", "Te Rapa Road", "Moorhouse Avenue", "Cameron Road", "Jackson Street", "Princes Street", "Kennedy Road", "Lake Road"];

/* ----------------------------------------------------------------- Charges */

/** Charge catalogue — the confirmed business rules (Admin › Business rules). */
export const CHARGE_CATALOGUE = [
  { code: "FRT", label: "Ocean freight", min: 1650, max: 2600 },
  { code: "BMSB", label: "BMSB treatment", min: 185, max: 245 },
  { code: "BIO", label: "Biosecurity inspection", min: 72, max: 72 },
  { code: "CUS", label: "Customs entry & clearance", min: 165, max: 165 },
  { code: "CMP", label: "Entry certification & compliance", min: 695, max: 895 },
  { code: "PRT", label: "Port handling & storage", min: 140, max: 390 },
  { code: "DEL", label: "Inland delivery", min: 240, max: 620 },
] as const;

function buildCharges(override: boolean): Charge[] {
  return CHARGE_CATALOGUE.map((c, i) => {
    const base = c.min === c.max ? c.min : round5(between(c.min, c.max));
    if (override && i === 0) return { code: c.code, label: c.label, amount: round5(base * 1.18), overridden: true };
    return { code: c.code, label: c.label, amount: base };
  });
}

/**
 * Customer portal accounts for the sample buyers — in the running system Create order opens
 * one with a temporary password for each buyer's first order (domain/customers). Seeded
 * accounts carry no password of their own, so the shared demo password signs them in.
 */
const CUSTOMER_ACCOUNTS: StaffUser[] = CUSTOMERS.map((c, i) => ({
  id: `usr_cus_${String(i + 1).padStart(2, "0")}`,
  employeeId: `CUS-${1001 + i}`,
  name: c.contact,
  email: c.email,
  role: "customer",
  title: c.name,
  phone: c.phone,
  status: "active",
  mfa: false,
}));

/* ------------------------------------------------------------------ Orders */

// How many orders sit at each stage today.
const STAGE_PLAN: [OrderStage, number][] = [
  // Created orders get their PO straight away; only two bulk-imported ones still wait for pricing.
  ["draft", 1],
  ["pricing", 1],
  // With Finance: 1 and 3 waiting for their invoice, 2 invoiced with a remittance query,
  // 0 and 4 invoiced and awaiting the customer's payment.
  ["awaiting_payment", 5],
  // Recording the payment clears it and sends the order straight to the Checker, so no order
  // ever rests at Payment cleared.
  ["payment_cleared", 0],
  ["clearance", 4],
  ["clearance_hold", 1],
  ["cleared", 2],
  ["released", 9],
];

// The action that moves an order INTO each stage, with the role that performs it.
const STEP_INTO: Partial<Record<OrderStage, { action: ActionId; pool: string[] }>> = {
  pricing: { action: "validate", pool: EMPLOYEES },
  awaiting_payment: { action: "generate_po", pool: EMPLOYEES },
  // Record payment is Finance's last step: it records and clears the payment and hands the
  // order to the Checker, so it is the step INTO clearance.
  clearance: { action: "record_payment", pool: FINANCE },
  clearance_hold: { action: "hold_release", pool: CHECKERS },
  cleared: { action: "approve_release", pool: CHECKERS },
  released: { action: "release_vehicle", pool: EMPLOYEES },
};
const OWNER_STEPS: ActionId[] = ["validate", "generate_po", "release_vehicle"];
const HOLD_REASON = "Chassis number doesn't match the vehicle make and model";

const HISTORY_COUNT = 72;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const roleOf = (id: string) => STAFF.find((u) => u.id === id)!.role;

export function createSeed(now = Date.now()): Database {
  const orders: Order[] = [];
  const approvals: Approval[] = [];
  const audit: AuditEvent[] = [];
  const exceptions: OrderException[] = [];
  const iso = (t: number) => new Date(t).toISOString();

  let n = 24790;
  let evt = 0;
  let apr = 0;

  // Historical released orders (past ~8 weeks) first, then today's live pipeline.
  const plan: { stage: OrderStage; history: boolean }[] = [
    ...Array.from({ length: HISTORY_COUNT }, () => ({ stage: "released" as OrderStage, history: true })),
    ...STAGE_PLAN.flatMap(([stage, count]) => Array.from({ length: count }, () => ({ stage, history: false }))),
  ];

  for (const { stage, history } of plan) {
    const idx = STAGE_INDEX[stage];
    {
      n += between(1, 4);
      const id = `AH-${n}`;
      const uk = rand() < 0.15;
      const ukModel = uk ? pick(UK_MODELS) : null;
      const jpModel = uk ? null : pick(JP_MODELS);
      const m = (ukModel ?? jpModel)!;
      const route = uk ? UK_ROUTE : pick(JP_ROUTES);
      const customer = pick(CUSTOMERS);
      const ownerId = pick(EMPLOYEES);

      // Later stages started earlier: ~1.4 days per stage + jitter. History spreads over 8 weeks.
      const created = history ? now - (16 + rand() * 40) * DAY : now - (idx * 1.4 + 0.4 + rand() * 1.6) * DAY;
      const eta = history ? created + (1 + rand() * 3) * DAY : now + (2.5 - idx * 0.9 + rand() * 2) * DAY;
      const arrived = eta < now;

      const vin = `${m.wmi}${vinTail(8)}${between(100000, 999999)}`;
      const destinationPort = pick(NZ_PORTS);

      const order: Order = {
        id,
        createdAt: iso(created),
        updatedAt: iso(created),
        // Seeded Price & PO orders come from the bulk upload.
        source: stage === "draft" || stage === "pricing" ? "import" : rand() < 0.3 ? "import" : "manual",
        ownerId,
        stage,
        customer,
        vehicle: {
          vin,
          make: m.make,
          model: m.model,
          year: between(2016, 2023),
          colour: pick(COLOURS),
          valueNzd: round5(between(m.value[0], m.value[1])),
        },
        voyage: {
          vessel: route.vessel,
          voyageNo: `${route.prefix}${between(2608, 2612)}`,
          originPort: route.origin,
          destinationPort,
          eta: iso(eta),
          arrivedAt: arrived ? iso(eta + between(1, 8) * HOUR) : undefined,
        },
        // Pricing orders: some already have a breakdown in progress, some start from scratch.
        charges: idx > STAGE_INDEX.pricing || (stage === "pricing" && rand() < 0.6) ? buildCharges(rand() < 0.15) : [],
        paymentStatus: "not_invoiced",
        delivery: {
          transporter: pick(TRANSPORTERS),
          address: `${between(12, 480)} ${pick(STREETS)}, ${customer.region}`,
        },
        reconciled: false,
      };

      // Audit: capture event, then one event per stage step up to the current stage.
      const push = (at: number, actorId: string, action: string, detail: string) =>
        audit.push({ id: `evt_${++evt}`, at: iso(at), actorId, actorRole: actorId === "system" ? "system" : roleOf(actorId), orderId: id, action, detail });

      push(created, ownerId, order.source === "import" ? "Imported from approved file" : "Order captured", `${order.vehicle.year} ${m.make} ${m.model} for ${customer.name}`);

      let t = created;
      const stamp: Partial<Record<ActionId, { at: string; by: string }>> = {};
      for (let s = 1; s <= idx; s++) {
        const into = STAGES[s].id;
        // Only the order that is on hold today went through a hold.
        if (into === "clearance_hold" && stage !== "clearance_hold") continue;
        const step = STEP_INTO[into];
        if (!step) continue;
        t += (0.6 + rand() * 1.1) * DAY;
        if (t > now - HOUR) t = now - between(1, 6) * HOUR;
        const actorId = OWNER_STEPS.includes(step.action) ? ownerId : pick(step.pool);
        stamp[step.action] = { at: iso(t), by: actorId };
        push(t, actorId, ACTIONS[step.action].label, step.action === "hold_release" ? `On hold · ${HOLD_REASON}` : "");

        // Paid: every order goes to the Checker for release clearance, not just highest-risk ones.
        if (step.action === "record_payment") {
          approvals.push({
            id: `apr_${++apr}`,
            orderId: id,
            kind: "release",
            requestedBy: actorId,
            requestedAt: iso(t),
            status: "pending",
            requestNote: order.highRisk ? "Highest risk — sent automatically when the payment was recorded" : "Sent automatically when the payment was recorded",
          });
        }
        if (step.action === "approve_release" || step.action === "hold_release") {
          const a = approvals.find((x) => x.orderId === id && x.kind === "release");
          const held = step.action === "hold_release";
          if (a) Object.assign(a, { status: held ? "rejected" : "approved", decidedBy: actorId, decidedAt: iso(t), ...(held ? { reason: HOLD_REASON } : {}) });
          if (held) order.clearanceHold = { reason: HOLD_REASON, by: actorId, at: iso(t) };
        }
      }
      order.updatedAt = iso(t);

      // PO and payment fields by stage.
      if (idx >= STAGE_INDEX.awaiting_payment) {
        const breakdown = chargesOnlyBreakdown(order);
        const gen = stamp.generate_po ?? { at: order.updatedAt, by: ownerId };
        order.billing = { po: { number: `PO-${n}`, amount: breakdown.total, breakdown, generatedAt: gen.at, generatedBy: gen.by } };
        order.invoice = { instructionId: `INS-${n}`, total: breakdown.total, balance: breakdown.total };
        // Finance raises the invoice from the PO (a few hours later).
        const invAt = Math.min(Date.parse(gen.at) + between(1, 5) * HOUR, now - 2 * HOUR);
        const invBy = stamp.record_payment?.by ?? pick(FINANCE);
        order.invoice.invoiceNo = `INV-${n + 40000}`;
        order.invoice.postedAt = iso(invAt);
        order.invoice.postedBy = invBy;
        order.invoice.dueAt = invoiceDueAt(iso(invAt));
        order.invoice.breakdown = order.billing?.po?.breakdown;
        order.paymentStatus = "awaiting";
        push(invAt, invBy, ACTIONS.generate_invoice.label, `Invoice ${order.invoice.invoiceNo} · sent to the customer`);
        if (stage === "awaiting_payment") order.updatedAt = iso(Math.max(Date.parse(order.updatedAt), invAt));
      }
      if (idx >= STAGE_INDEX.payment_cleared && order.invoice) {
        const paid = stamp.record_payment ?? { at: order.updatedAt, by: pick(FINANCE) };
        order.invoice.payments = [{ amount: order.invoice.total, reference: `TT-${n}`, at: paid.at, by: paid.by }];
        order.invoice.balance = 0;
        // One step: recorded, funds confirmed, cleared and the ledger updated.
        order.paymentStatus = "cleared";
        order.reconciled = true;
      }
      if (stage === "released") order.releasedAt = order.updatedAt;

      orders.push(order);
    }
  }

  /* Exceptions — a realistic mix of blocking and non-blocking issues. */
  const live = orders.slice(HISTORY_COUNT);
  const at = (stage: OrderStage, i = 0) => live.filter((o) => o.stage === stage)[i];

  /*
   * The demo buyer (CUSTOMERS[0]) is who the Customer portal signs in as. Customers are picked at
   * random per order, and by chance every one of theirs had already been released — so the portal
   * only ever showed the finished half of the journey. Give them a live order at three different
   * stages, so Invoice, Payment, Final checks and Released are all represented.
   * Runs before `backfill`, so the source record is written from the buyer that ends up on the order.
   */
  for (const o of [at("awaiting_payment", 0), at("clearance", 0), at("cleared", 0)]) {
    if (o) o.customer = CUSTOMERS[0];
  }
  const addEx = (o: Order | undefined, ex: Omit<OrderException, "id" | "orderId" | "createdAt" | "status">, resolved = false) => {
    if (!o) return;
    const created = Date.parse(o.updatedAt) + 20 * 60_000;
    const e: OrderException = { id: `exc_${exceptions.length + 1}`, orderId: o.id, createdAt: iso(Math.min(created, now - 30 * 60_000)), status: resolved ? "resolved" : "open", ...ex };
    if (resolved) Object.assign(e, { resolvedAt: iso(Math.min(created + 5 * HOUR, now)), resolvedBy: o.ownerId });
    exceptions.push(e);
  };

  // Price & PO orders (Draft, Pricing) start clean — no seeded exceptions there.
  // Payments are taken in full, in one go: no part-paid or on-hold POs are seeded.
  // Two POs still waiting for their invoice.
  for (const o of [at("awaiting_payment", 1), at("awaiting_payment", 3)]) {
    if (!o?.invoice) continue;
    Object.assign(o.invoice, { invoiceNo: undefined, postedAt: undefined, postedBy: undefined, dueAt: undefined, breakdown: undefined });
    o.paymentStatus = "not_invoiced";
    for (let i = audit.length - 1; i >= 0; i--) if (audit[i].orderId === o.id && audit[i].action === ACTIONS.generate_invoice.label) audit.splice(i, 1);
  }
  // Recording a payment clears it, so nothing is seeded as "paid but not cleared".
  // One order with the Checker is marked highest risk, so the pre-PO risk check path shows in the data.
  const risky = at("clearance", 0);
  if (risky) {
    risky.highRisk = true;
    risky.highRiskNote = "High-value vehicle — verify the chassis and the export papers";
    const req = approvals.find((a) => a.orderId === risky.id && a.kind === "release");
    if (req) req.requestNote = `Highest risk — ${risky.highRiskNote}`;
  }
  addEx(at("awaiting_payment", 2), { type: "payment", reason: "Buyer name doesn't match the registered company name", severity: "low", blocking: false, ownerRole: "finance", fields: ["customer_name"], contextManual: true });
  // Raised by the checker during clearance — blocks approval until the employee fixes it.
  const flagged = at("clearance", 1);
  addEx(flagged, { type: "validation", reason: "Document consignee name doesn't match the buyer", severity: "high", blocking: true, ownerRole: "employee", raisedBy: CHECKERS[0], fields: ["consignee_name"], contextManual: true });
  addEx(at("clearance_hold", 0), { type: "validation", reason: HOLD_REASON, severity: "high", blocking: true, ownerRole: "employee", raisedBy: CHECKERS[0], fields: ["vin"], contextManual: true });
  addEx(at("released", 0), { type: "validation", reason: "Odometer reading missing on capture", severity: "low", blocking: false, ownerRole: "employee", fields: ["odometer_km"], stage: "create", contextManual: true }, true);
  addEx(at("released", 3), { type: "payment", reason: "Buyer email bounced — check the address", severity: "medium", blocking: true, ownerRole: "finance", fields: ["email"], contextManual: true }, true);
  addEx(at("cleared", 1), { type: "validation", reason: "Document consignee name doesn't match the buyer", severity: "high", blocking: true, ownerRole: "employee", fields: ["consignee_name"], contextManual: true }, true);

  for (const e of exceptions) {
    audit.push({ id: `evt_${++evt}`, at: e.createdAt, actorId: "system", actorRole: "system", orderId: e.orderId, action: "Exception raised", detail: e.reason });
  }

  // One historical hold (fixed and resubmitted) for realism.
  const rej = at("released", 5);
  if (rej) {
    const t = Date.parse(rej.createdAt) + 3 * DAY;
    approvals.push({ id: `apr_${++apr}`, orderId: rej.id, kind: "release", requestedBy: rej.ownerId, requestedAt: iso(t), status: "rejected", decidedBy: "usr_priya", decidedAt: iso(t + 2 * HOUR), reason: "Export certificate missing" });
  }

  audit.sort((a, b) => b.at.localeCompare(a.at));
  approvals.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));

  const db: Database = { version: DB_VERSION, seededAt: iso(now), settings: { ...DEFAULT_SETTINGS, fileImportDefaulted: true, backfilled: true }, users: [...STAFF, ...CUSTOMER_ACCOUNTS], orders, exceptions, approvals, audit };
  backfill(db, { demoPhotos: true });
  return db;
}

/**
 * Day-one workspace: the same people and settings, but no orders, exceptions,
 * approvals or history — what the platform looks like before anyone starts.
 */
export function createEmptySeed(now = Date.now()): Database {
  return {
    version: DB_VERSION,
    seededAt: new Date(now).toISOString(),
    settings: { ...DEFAULT_SETTINGS, fileImportDefaulted: true, backfilled: true, dataset: "empty", emptyDefaulted: true },
    users: [...STAFF, DEMO_CUSTOMER],
    orders: [],
    exceptions: [],
    approvals: [],
    audit: [],
    notices: [],
    imports: [],
    importRows: [],
  };
}
