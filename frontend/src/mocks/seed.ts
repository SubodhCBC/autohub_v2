/**
 * Deterministic dummy dataset — realistic NZ vehicle-import orders.
 * Every company, person, vessel and number here is fictional.
 */
import { backfill } from "./backfill";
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

export const DB_VERSION = 2;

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
  { ...DEMO_USERS.admin, status: "active", mfa: true },
  { ...DEMO_USERS.employee, status: "active", mfa: true },
  { ...DEMO_USERS.finance, status: "active", mfa: true },
  { ...DEMO_USERS.checker, status: "active", mfa: true },
  { id: "usr_hemi", name: "Hemi Walker", email: "hemi.walker@autohub.test", role: "employee", title: "Logistics Coordinator", status: "active", mfa: true },
  { id: "usr_sophie", name: "Sophie Chen", email: "sophie.chen@autohub.test", role: "employee", title: "Operations Coordinator", status: "active", mfa: true },
  { id: "usr_daniel", name: "Daniel Fraser", email: "daniel.fraser@autohub.test", role: "finance", title: "Accounts Receivable", status: "active", mfa: true },
  { id: "usr_priya", name: "Priya Nair", email: "priya.nair@autohub.test", role: "checker", title: "Operations Manager", status: "active", mfa: true },
  { id: "usr_tom", name: "Tom Rangi", email: "tom.rangi@autohub.test", role: "employee", title: "Yard Coordinator", status: "invited", mfa: false },
  { id: "usr_grace", name: "Grace Liu", email: "grace.liu@autohub.test", role: "finance", title: "Finance Manager", status: "suspended", mfa: true },
];

const EMPLOYEES = ["usr_employee", "usr_hemi", "usr_sophie"];
const FINANCE = ["usr_finance", "usr_daniel"];
const CHECKERS = ["usr_checker", "usr_priya"];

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
  { make: "Toyota", model: "Aqua", code: "NHP10", value: [9000, 15000] },
  { make: "Toyota", model: "Prius", code: "ZVW30", value: [11000, 18000] },
  { make: "Toyota", model: "Corolla Fielder", code: "NKE165", value: [12000, 19000] },
  { make: "Toyota", model: "Hiace", code: "TRH200", value: [26000, 42000] },
  { make: "Mazda", model: "Axela", code: "BM5FP", value: [10000, 16000] },
  { make: "Mazda", model: "CX-5", code: "KE2FW", value: [17000, 27000] },
  { make: "Nissan", model: "Leaf", code: "ZE1", value: [14000, 24000] },
  { make: "Nissan", model: "Note e-Power", code: "HE12", value: [11000, 17000] },
  { make: "Honda", model: "Fit Hybrid", code: "GP5", value: [9000, 14000] },
  { make: "Honda", model: "Vezel", code: "RU3", value: [16000, 24000] },
  { make: "Subaru", model: "Levorg", code: "VM4", value: [15000, 23000] },
  { make: "Suzuki", model: "Swift", code: "ZC83S", value: [10000, 15000] },
  { make: "Mitsubishi", model: "Outlander PHEV", code: "GG2W", value: [18000, 29000] },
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

/* ------------------------------------------------------------------ Orders */

// How many orders sit at each stage today.
const STAGE_PLAN: [OrderStage, number][] = [
  ["captured", 4],
  ["validated", 4],
  ["charges_review", 2],
  ["priced", 3],
  ["invoice_requested", 4],
  ["invoiced", 6],
  ["paid", 4],
  ["release_review", 3],
  ["released", 3],
  ["delivered", 9],
];

// The action that moves an order INTO each stage, with the role that performs it.
const STEP_INTO: Partial<Record<OrderStage, { action: ActionId; pool: string[] }>> = {
  validated: { action: "validate", pool: EMPLOYEES },
  charges_review: { action: "submit_charges", pool: EMPLOYEES },
  priced: { action: "submit_charges", pool: EMPLOYEES },
  invoice_requested: { action: "request_invoice", pool: EMPLOYEES },
  invoiced: { action: "post_invoice", pool: FINANCE },
  paid: { action: "record_payment", pool: FINANCE },
  release_review: { action: "request_release", pool: EMPLOYEES },
  released: { action: "approve_release", pool: CHECKERS },
  delivered: { action: "issue_delivery", pool: EMPLOYEES },
};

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

  // Historical delivered orders (past ~8 weeks) first, then today's live pipeline.
  const plan: { stage: OrderStage; history: boolean }[] = [
    ...Array.from({ length: HISTORY_COUNT }, () => ({ stage: "delivered" as OrderStage, history: true })),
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

      const vin = ukModel ? `${ukModel.wmi}${vinTail(14)}` : `${jpModel!.code}-${between(1000000, 9999999)}`;
      const destinationPort = pick(NZ_PORTS);

      const order: Order = {
        id,
        createdAt: iso(created),
        updatedAt: iso(created),
        source: rand() < 0.3 ? "import" : "manual",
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
        charges: idx >= STAGE_INDEX.validated ? buildCharges(stage === "charges_review") : [],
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
      for (let s = 1; s <= idx; s++) {
        const into = STAGES[s].id;
        if (into === "charges_review" && stage !== "charges_review") continue;
        const step = STEP_INTO[into];
        if (!step) continue;
        t += (0.6 + rand() * 1.1) * DAY;
        if (t > now - HOUR) t = now - between(1, 6) * HOUR;
        const actorId = step.action === "approve_release" ? pick(CHECKERS) : step.action === "validate" || step.action === "submit_charges" || step.action === "request_invoice" || step.action === "request_release" || step.action === "issue_delivery" ? ownerId : pick(step.pool);
        push(t, actorId, ACTIONS[step.action].label, "");

        if (step.action === "request_release") {
          approvals.push({ id: `apr_${++apr}`, orderId: id, kind: "release", requestedBy: ownerId, requestedAt: iso(t), status: "pending" });
        }
        if (step.action === "approve_release") {
          const a = approvals.find((x) => x.orderId === id && x.kind === "release");
          if (a) Object.assign(a, { status: "approved", decidedBy: actorId, decidedAt: iso(t) });
        }
      }
      if (stage === "charges_review") {
        approvals.push({ id: `apr_${++apr}`, orderId: id, kind: "charge_override", requestedBy: ownerId, requestedAt: iso(t), status: "pending", reason: "Freight surcharge — peak season space" });
      }
      order.updatedAt = iso(t);

      // Finance fields by stage.
      const total = order.charges.reduce((s, c) => s + c.amount, 0);
      if (idx >= STAGE_INDEX.invoice_requested) order.invoice = { instructionId: `INS-${n}`, total, balance: total };
      if (idx >= STAGE_INDEX.invoiced && order.invoice) {
        order.invoice.invoiceNo = `INV-${n + 40000}`;
        order.invoice.postedAt = order.updatedAt;
        order.paymentStatus = "awaiting";
      }
      if (idx >= STAGE_INDEX.paid && order.invoice) {
        order.invoice.balance = 0;
        order.paymentStatus = "cleared";
      }
      if (idx >= STAGE_INDEX.delivered && order.delivery) {
        order.delivery.instructedAt = order.updatedAt;
        order.delivery.deliveredAt = rand() < 0.8 ? iso(Date.parse(order.updatedAt) + between(4, 30) * HOUR) : undefined;
        order.reconciled = history ? rand() < 0.94 : rand() < 0.65;
      }

      orders.push(order);
    }
  }

  /* Exceptions — a realistic mix of blocking and non-blocking issues. */
  const live = orders.slice(HISTORY_COUNT);
  const at = (stage: OrderStage, i = 0) => live.filter((o) => o.stage === stage)[i];
  const addEx = (o: Order | undefined, ex: Omit<OrderException, "id" | "orderId" | "createdAt" | "status">, resolved = false) => {
    if (!o) return;
    const created = Date.parse(o.updatedAt) + 20 * 60_000;
    const e: OrderException = { id: `exc_${exceptions.length + 1}`, orderId: o.id, createdAt: iso(Math.min(created, now - 30 * 60_000)), status: resolved ? "resolved" : "open", ...ex };
    if (resolved) Object.assign(e, { resolvedAt: iso(Math.min(created + 5 * HOUR, now)), resolvedBy: o.ownerId });
    exceptions.push(e);
  };

  addEx(at("captured", 0), { type: "validation", reason: "Chassis number fails format check", severity: "high", blocking: true, ownerRole: "employee" });
  const dupe = at("captured", 1);
  const dupeOf = at("validated", 2);
  if (dupe && dupeOf) {
    dupe.vehicle.vin = dupeOf.vehicle.vin;
    addEx(dupe, { type: "duplicate", reason: `Possible duplicate of ${dupeOf.id} — same chassis number`, severity: "high", blocking: true, ownerRole: "employee" });
  }
  addEx(at("validated", 0), { type: "missing_evidence", reason: "Export certificate not attached", severity: "medium", blocking: true, ownerRole: "employee" });
  addEx(at("charges_review", 0), { type: "pricing", reason: "Ocean freight 18% above catalogue rate", severity: "medium", blocking: false, ownerRole: "checker" });
  const held = at("invoiced", 0);
  if (held) held.paymentStatus = "held";
  addEx(held, { type: "payment", reason: "Payment received short by $412.50", severity: "high", blocking: true, ownerRole: "finance" });
  addEx(at("invoiced", 2), { type: "payment", reason: "Remittance reference doesn't match invoice", severity: "low", blocking: false, ownerRole: "finance" });
  addEx(at("paid", 1), { type: "missing_evidence", reason: "Biosecurity clearance document pending", severity: "high", blocking: true, ownerRole: "employee" });
  addEx(at("delivered", 0), { type: "validation", reason: "Odometer reading missing on capture", severity: "low", blocking: false, ownerRole: "employee" }, true);
  addEx(at("delivered", 3), { type: "payment", reason: "Bank reference unmatched", severity: "medium", blocking: true, ownerRole: "finance" }, true);
  addEx(at("released", 1), { type: "missing_evidence", reason: "Biosecurity clearance document pending", severity: "high", blocking: true, ownerRole: "employee" }, true);

  for (const e of exceptions) {
    audit.push({ id: `evt_${++evt}`, at: e.createdAt, actorId: "system", actorRole: "system", orderId: e.orderId, action: "Exception raised", detail: e.reason });
  }

  // One historical rejection for realism.
  const rej = at("delivered", 5);
  if (rej) {
    const t = Date.parse(rej.createdAt) + 3 * DAY;
    approvals.push({ id: `apr_${++apr}`, orderId: rej.id, kind: "release", requestedBy: rej.ownerId, requestedAt: iso(t), status: "rejected", decidedBy: "usr_priya", decidedAt: iso(t + 2 * HOUR), reason: "Payment not yet cleared" });
  }

  audit.sort((a, b) => b.at.localeCompare(a.at));
  approvals.sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));

  const db: Database = { version: DB_VERSION, seededAt: iso(now), settings: { ...DEFAULT_SETTINGS, fileImportDefaulted: true, backfilled: true }, users: STAFF, orders, exceptions, approvals, audit };
  backfill(db);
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
    settings: { ...DEFAULT_SETTINGS, fileImportDefaulted: true, backfilled: true, dataset: "empty" },
    users: STAFF,
    orders: [],
    exceptions: [],
    approvals: [],
    audit: [],
    notices: [],
    imports: [],
    importRows: [],
  };
}
