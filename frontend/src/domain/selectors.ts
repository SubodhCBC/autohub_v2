/**
 * Read models derived from the shared database. Every dashboard and list uses
 * these, so all roles see the same numbers.
 */
import type { Database, Order, OrderStage } from "@/types/domain";
import type { Role } from "@/types/auth";
import { STAGES, STATUS, blockingExceptions, statusOf } from "./workflow";
import { invoiceDueAt } from "./pricing";

const DAY = 86_400_000;

export const isActive = (o: Order) => o.stage !== "released";
/**
 * Procurement order = an order whose vehicle has been released (the flow is
 * complete). Everything still in progress lives in the role work queues.
 */
export const isProcurementOrder = (o: Order) => o.stage === "released";
export const vehicleName = (o: Order) => `${o.vehicle.year} ${o.vehicle.make} ${o.vehicle.model}`;
/**
 * The photo that stands for the vehicle in a list or a row: the front three-quarter exterior
 * when it's there (the shot a buyer recognises their car by), otherwise the first one on file.
 */
export const vehiclePhoto = (o: Order) => {
  const images = o.vehicle.images ?? [];
  return images.find((i) => /exterior \(front/i.test(i.label ?? "")) ?? images.find((i) => /exterior/i.test(i.label ?? "")) ?? images[0];
};

export const hasVehicleImages = (o: Order) => (o.vehicle.images?.length ?? 0) > 0;
/** "Mark Davidson (Mark Davidson)" → "Mark Davidson" (older records repeated the name). */
const customerName = (s: string) => s.replace(/^(.+) \((\1)\)$/, "$1");
export const userName = (db: Database, id: string) =>
  id === "system" ? "System" : id.startsWith("customer:") ? customerName(id.slice(9)) : (db.users.find((u) => u.id === id)?.name ?? "Unknown");

/** Who did something and when — a table's "… by" / "… at" pair. */
export type ByAt = { by: string; at: string };

/** Created by / Created at: the employee who created the order. */
export const createdOf = (o: Order): ByAt => ({ by: o.ownerId, at: o.createdAt });

/** Updated by: whoever last acted on the order (falls back to its creator). */
export function updatedOf(db: Database, o: Order): ByAt {
  const ev = db.audit.find((e) => e.orderId === o.id);
  return ev ? { by: ev.actorId, at: ev.at } : createdOf(o);
}

/**
 * Requested by / Requested at: the action that sent the order to the role that has it now —
 * the latest event by someone other than the current owner (e.g. the employee's PO for Finance,
 * the release request for the Checker). Falls back to the order's creator.
 */
export function requestedOf(db: Database, o: Order): ByAt {
  const owner = STATUS[statusOf(o).key].owner;
  const holder = owner === "none" ? "employee" : owner;
  const ev = db.audit.find((e) => e.orderId === o.id && e.actorRole !== "system" && e.actorRole !== holder);
  return ev ? { by: ev.actorId, at: ev.at } : createdOf(o);
}

/** Staff number for a user ("EMP-1001"); "System" / customer actors have none. */
export const employeeIdOf = (db: Database, id: string) => db.users.find((u) => u.id === id)?.employeeId ?? "";

/** Next free staff number: one above the highest EMP-#### in use (starts at EMP-1001). */
export function nextEmployeeId(db: Database) {
  const max = Math.max(1000, ...db.users.map((u) => Number(/^EMP-(\d+)$/.exec(u.employeeId ?? "")?.[1] ?? 0)));
  return `EMP-${max + 1}`;
}

export function adminKpis(db: Database, now = Date.now()) {
  const active = db.orders.filter(isActive);
  const capturedWeek = db.orders.filter((o) => now - Date.parse(o.createdAt) < 7 * DAY).length;

  const atSea = active.filter((o) => !o.voyage.arrivedAt);
  const arrivingWeek = atSea.filter((o) => Date.parse(o.voyage.eta) - now < 7 * DAY).length;

  const awaiting = unpaidOrders(db);
  const awaitingTotal = awaiting.reduce((s, o) => s + (o.invoice?.balance ?? 0), 0);
  const held = awaiting.filter((o) => o.paymentStatus === "held").length;

  const pending = db.approvals.filter((a) => a.status === "pending");
  const releases = pending.filter((a) => a.kind === "release").length;

  const openEx = db.exceptions.filter((e) => e.status === "open");
  const blocking = openEx.filter((e) => e.blocking).length;

  const released30 = db.orders.filter((o) => {
    const at = releasedAt(o);
    return !!at && now - Date.parse(at) < 30 * DAY;
  });
  const released7 = released30.filter((o) => now - Date.parse(releasedAt(o)!) < 7 * DAY).length;

  return {
    active: { value: active.length, note: `+${capturedWeek} this week` },
    atSea: { value: atSea.length, note: `${arrivingWeek} due in 7 days` },
    awaiting: { value: awaitingTotal, note: `${awaiting.length} POs · ${held} on hold` },
    approvals: { value: pending.length, note: `${releases} clearances · ${pending.length - releases} order changes` },
    exceptions: { value: openEx.length, note: `${blocking} blocking` },
    released: { value: released30.length, note: `${released7} this week` },
  };
}

/** Booked vs released per week for the last `weeks` weeks (oldest first). */
export function weeklyThroughput(db: Database, weeks = 8, now = Date.now()) {
  const start = now - weeks * 7 * DAY;
  const rows = Array.from({ length: weeks }, (_, i) => {
    const from = start + i * 7 * DAY;
    const d = new Date(from);
    return {
      label: d.toLocaleDateString("en-NZ", { day: "numeric", month: "short" }),
      from,
      to: from + 7 * DAY,
      booked: 0,
      released: 0,
    };
  });
  for (const o of db.orders) {
    const c = Date.parse(o.createdAt);
    const r = rows.find((w) => c >= w.from && c < w.to);
    if (r) r.booked++;
    const d = releasedAt(o);
    const dAt = d ? Date.parse(d) : NaN;
    const rd = rows.find((w) => dAt >= w.from && dAt < w.to);
    if (rd) rd.released++;
  }
  return rows;
}

/** Active orders per stage, in lifecycle order. */
export function pipeline(db: Database) {
  const counts = new Map<OrderStage, number>();
  for (const o of db.orders.filter(isActive)) counts.set(o.stage, (counts.get(o.stage) ?? 0) + 1);
  return STAGES.filter((s) => s.id !== "released").map((s) => ({ ...s, count: counts.get(s.id) ?? 0 }));
}

/**
 * Money position of every invoiced order, by the same stage definitions as the queues (`statusOf`), so each
 * row matches its list in every portal:
 *  - Awaiting payment = invoice sent, not paid (incl. on hold) — Finance / Employee › Awaiting payment;
 *  - Payment cleared = recorded and cleared by Finance (released orders included) — Invoices &
 *    payments › Payment cleared. Recording a payment clears it, so there is no stage in between.
 * A PO still waiting for its invoice (Generate invoice) isn't billed yet, so it isn't counted here.
 * Full payment only: an awaiting invoice counts its balance, a paid one its total.
 */
export function paymentPosition(db: Database) {
  const key = (o: Order) => statusOf(o).key;
  const awaitingOrders = db.orders.filter((o) => key(o) === "awaiting_payment");
  const heldOrders = db.orders.filter((o) => key(o) === "payment_hold");
  const clearedOrders = db.orders.filter((o) => o.paymentStatus === "cleared");
  const balance = (list: Order[]) => list.reduce((s, o) => s + (o.invoice?.balance ?? 0), 0);
  const totalOf = (list: Order[]) => list.reduce((s, o) => s + (o.invoice?.total ?? 0), 0);
  const awaiting = balance(awaitingOrders);
  const held = balance(heldOrders);
  const cleared = totalOf(clearedOrders);
  const total = cleared + awaiting + held;
  const count = { cleared: clearedOrders.length, awaiting: awaitingOrders.length, held: heldOrders.length };
  return { cleared, awaiting, held, total, count, clearedPct: total ? Math.round((cleared / total) * 100) : 0 };
}

/** Vessels with active vehicles, soonest ETA first. */
export function incomingVoyages(db: Database) {
  const map = new Map<string, { vessel: string; voyageNo: string; origin: string; ports: Set<string>; eta: string; arrived: boolean; vehicles: number }>();
  for (const o of db.orders.filter(isActive)) {
    const k = `${o.voyage.vessel}|${o.voyage.voyageNo}`;
    const v = map.get(k) ?? { vessel: o.voyage.vessel, voyageNo: o.voyage.voyageNo, origin: o.voyage.originPort, ports: new Set<string>(), eta: o.voyage.eta, arrived: !!o.voyage.arrivedAt, vehicles: 0 };
    v.vehicles++;
    v.ports.add(o.voyage.destinationPort);
    if (o.voyage.eta < v.eta) v.eta = o.voyage.eta;
    v.arrived = v.arrived && !!o.voyage.arrivedAt;
    map.set(k, v);
  }
  return [...map.values()].sort((a, b) => a.eta.localeCompare(b.eta)).map((v) => ({ ...v, ports: [...v.ports] }));
}

/**
 * Open exceptions this role owns — Admin oversees every team. The sidebar
 * badge and the Exceptions page's first tab both use this, so they always match.
 */
export function myOpenExceptions(db: Database, role: Role) {
  return db.exceptions.filter(
    (e) => e.status === "open" && (role === "admin" || (e.ownerRole === role && (role !== "employee" || employeeSees(e))) || (role === "checker" && checkerTracks(db, e))),
  );
}

/** Exceptions badge count (open exceptions + open failed bulk-import rows for Employee & Admin). */
export function exceptionsBadgeCount(db: Database, role: Role) {
  const openEx = myOpenExceptions(db, role).length;
  const openRows = role === "employee" || role === "admin" ? (db.importRows ?? []).filter((r) => r.status === "open").length : 0;
  return openEx + openRows;
}

/**
 * Employee › Exceptions: exceptions someone raised by hand with a reason (an employee, Finance or the
 * Checker) for the Employee team, plus the Create order chassis checks the system raises (format,
 * duplicate) — those block the order from Price & PO, so they're fixed here. Failed CSV upload rows
 * show on the same page in their own panel.
 */
export function employeeSees(e: Database["exceptions"][number]) {
  return !!e.raisedBy || e.type === "validation" || e.type === "duplicate";
}

/**
 * The checker never owns an exception (Employee or Finance fix them), so its list
 * holds the ones it follows: raised by a checker, or on an order with a request
 * waiting for the checker (they decide whether clearance can be approved).
 */
function checkerTracks(db: Database, e: Database["exceptions"][number]) {
  return db.users.find((u) => u.id === e.raisedBy)?.role === "checker" || db.approvals.some((a) => a.orderId === e.orderId && a.status === "pending");
}

export function openExceptions(db: Database) {
  return db.exceptions
    .filter((e) => e.status === "open")
    .sort((a, b) => Number(b.blocking) - Number(a.blocking) || b.createdAt.localeCompare(a.createdAt));
}

/** Orders whose release is currently blocked (clearance on hold, or a blocking exception). */
export function blockedReleases(db: Database) {
  return db.orders.filter(
    (o) => o.stage === "clearance_hold" || ((o.stage === "payment_cleared" || o.stage === "clearance") && blockingExceptions(db, o.id).length > 0),
  );
}

/** When the vehicle was released. */
export function releasedAt(o: Order): string | undefined {
  return o.stage === "released" ? (o.releasedAt ?? o.updatedAt) : undefined;
}

/** Awaiting payment — invoice sent, not yet paid: the same orders as the Awaiting payment queue in every portal. */
export const isUnpaid = (o: Order) => ["awaiting_payment", "payment_hold"].includes(statusOf(o).key);
export const unpaidOrders = (db: Database) => db.orders.filter(isUnpaid);
export const unpaidValue = (db: Database) => unpaidOrders(db).reduce((s, o) => s + (o.invoice?.balance ?? 0), 0);

/**
 * Admin › Overdue & collections: invoices past their due date (unpaid balance), what falls due in the
 * next 7 days, how long customers take to pay (invoice sent → paid in full, last 90 days) and what
 * was collected this calendar month. Due date = the invoice's due date (standard terms when missing).
 */
export function collections(db: Database, now = Date.now()) {
  const dueOf = (o: Order) => o.invoice?.dueAt ?? (o.invoice?.postedAt ? invoiceDueAt(o.invoice.postedAt) : undefined);
  const owing = db.orders.filter((o) => o.invoice?.invoiceNo && o.invoice.balance > 0.005 && o.paymentStatus !== "cleared");
  const overdue = owing
    .filter((o) => {
      const d = dueOf(o);
      return !!d && Date.parse(d) < now;
    })
    .map((o) => ({ order: o, dueAt: dueOf(o)!, days: Math.floor((now - Date.parse(dueOf(o)!)) / DAY), balance: o.invoice!.balance }))
    .sort((a, b) => b.days - a.days);
  const dueSoon = owing.filter((o) => {
    const d = dueOf(o);
    return !!d && Date.parse(d) >= now && Date.parse(d) - now < 7 * DAY;
  });
  // Paid in full in the last 90 days: days from the invoice to its last payment.
  const paidTimes = db.orders.flatMap((o) => {
    const inv = o.invoice;
    const last = inv?.payments?.at(-1);
    if (!inv?.postedAt || !last || inv.balance > 0.005 || now - Date.parse(last.at) > 90 * DAY) return [];
    return [Math.max(0, (Date.parse(last.at) - Date.parse(inv.postedAt)) / DAY)];
  });
  const month = new Date(now);
  const monthStart = new Date(month.getFullYear(), month.getMonth(), 1).getTime();
  const collected = db.orders.flatMap((o) => o.invoice?.payments ?? []).filter((p) => Date.parse(p.at) >= monthStart);
  return {
    overdue,
    overdueValue: overdue.reduce((s, x) => s + x.balance, 0),
    dueSoon: { count: dueSoon.length, value: dueSoon.reduce((s, o) => s + o.invoice!.balance, 0) },
    avgDaysToPay: paidTimes.length ? paidTimes.reduce((s, d) => s + d, 0) / paidTimes.length : null,
    paidCount: paidTimes.length,
    collected: { count: collected.length, value: collected.reduce((s, p) => s + p.amount, 0) },
  };
}
