/**
 * Read models derived from the shared database. Every dashboard and list uses
 * these, so all roles see the same numbers.
 */
import type { Database, Order, OrderStage } from "@/types/domain";
import { STAGES, blockingExceptions } from "./workflow";

const DAY = 86_400_000;

export const isActive = (o: Order) => o.stage !== "delivered" && !o.cancelled;
export const vehicleName = (o: Order) => `${o.vehicle.year} ${o.vehicle.make} ${o.vehicle.model}`;
/** "Mark Davidson (Mark Davidson)" → "Mark Davidson" (older records repeated the name). */
const customerName = (s: string) => s.replace(/^(.+) \((\1)\)$/, "$1");
export const userName = (db: Database, id: string) =>
  id === "system" ? "System" : id.startsWith("customer:") ? customerName(id.slice(9)) : (db.users.find((u) => u.id === id)?.name ?? "Unknown");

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

  const delivered30 = db.orders.filter((o) => {
    const at = deliveredAt(o);
    return !!at && now - Date.parse(at) < 30 * DAY;
  });
  const delivered7 = delivered30.filter((o) => now - Date.parse(deliveredAt(o)!) < 7 * DAY).length;

  return {
    active: { value: active.length, note: `+${capturedWeek} this week` },
    atSea: { value: atSea.length, note: `${arrivingWeek} due in 7 days` },
    awaiting: { value: awaitingTotal, note: `${awaiting.length} invoices · ${held} held` },
    approvals: { value: pending.length, note: `${releases} releases · ${pending.length - releases} overrides` },
    exceptions: { value: openEx.length, note: `${blocking} blocking` },
    delivered: { value: delivered30.length, note: `${delivered7} this week` },
  };
}

/** Booked vs delivered per week for the last `weeks` weeks (oldest first). */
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
      delivered: 0,
    };
  });
  for (const o of db.orders) {
    const c = Date.parse(o.createdAt);
    const r = rows.find((w) => c >= w.from && c < w.to);
    if (r) r.booked++;
    const d = deliveredAt(o);
    const dAt = d ? Date.parse(d) : NaN;
    const rd = rows.find((w) => dAt >= w.from && dAt < w.to);
    if (rd) rd.delivered++;
  }
  return rows;
}

/** Active orders per stage, in lifecycle order. */
export function pipeline(db: Database) {
  const counts = new Map<OrderStage, number>();
  for (const o of db.orders.filter(isActive)) counts.set(o.stage, (counts.get(o.stage) ?? 0) + 1);
  return STAGES.filter((s) => s.id !== "delivered").map((s) => ({ ...s, count: counts.get(s.id) ?? 0 }));
}

/** Money position of invoiced, not-yet-delivered orders. */
export function paymentPosition(db: Database) {
  const open = db.orders.filter((o) => o.invoice?.invoiceNo && isActive(o));
  const sum = (f: (o: Order) => boolean) => open.filter(f).reduce((s, o) => s + (o.invoice?.total ?? 0), 0);
  const cleared = sum((o) => o.paymentStatus === "cleared");
  const awaiting = sum((o) => o.paymentStatus === "awaiting");
  const held = sum((o) => o.paymentStatus === "held");
  const total = cleared + awaiting + held;
  return { cleared, awaiting, held, total, clearedPct: total ? Math.round((cleared / total) * 100) : 0 };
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

export function openExceptions(db: Database) {
  return db.exceptions
    .filter((e) => e.status === "open")
    .sort((a, b) => Number(b.blocking) - Number(a.blocking) || b.createdAt.localeCompare(a.createdAt));
}

/** Orders whose release is currently blocked (unpaid or blocking exception). */
export function blockedReleases(db: Database) {
  return db.orders.filter(
    (o) => (o.stage === "paid" || o.stage === "release_review") && (blockingExceptions(db, o.id).length > 0 || o.paymentStatus !== "cleared"),
  );
}

/** When the vehicle was delivered (older records only have the instruction time). */
export function deliveredAt(o: Order): string | undefined {
  return o.stage === "delivered" ? (o.delivery?.deliveredAt ?? o.delivery?.instructedAt) : undefined;
}

/**
 * Unpaid = invoiced and not cleared (awaiting or on hold). One definition for
 * every page, so the dashboard, Orders, Finance and Reconciliation agree.
 */
export const isUnpaid = (o: Order) => !o.cancelled && (o.paymentStatus === "awaiting" || o.paymentStatus === "held");
export const unpaidOrders = (db: Database) => db.orders.filter(isUnpaid);
export const unpaidValue = (db: Database) => unpaidOrders(db).reduce((s, o) => s + (o.invoice?.balance ?? 0), 0);
