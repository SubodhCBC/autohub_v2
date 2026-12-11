"use client";

/**
 * Shared data store — the "backend" every role reads and writes.
 *
 * Two layers:
 * 1. Browser copy (localStorage). Every change applies here first, so screens
 *    update instantly; other tabs of the same browser hear it via `storage`.
 * 2. Shared server copy (`/api/db`, see server/store). Each change is also saved
 *    there, and every browser checks for newer copies every ~1.5s — so people in
 *    different browsers / on different computers see each other's work live.
 *    If someone saved first, the change is re-applied on top of theirs.
 *    When the server store isn't available, the app simply stays browser-only.
 *
 * All writes go through `apply()`. In the MVP the server copy becomes the NestJS
 * API + PostgreSQL; screens keep using the same functions.
 */
import { useSyncExternalStore } from "react";
import { createEmptySeed, createSeed, DB_VERSION, DEMO_CUSTOMER } from "@/mocks/seed";
import { attachWaitingPhotos, attachZipPhotos, clearImageUploadLog, saveImageUploadBatch } from "@/domain/vehiclePhotos";
import { backfill } from "@/mocks/backfill";
import { restateExceptions, stampExceptions } from "@/domain/exceptionContext";
import { ACTIONS, applyChanges, audit, routeAfterPayment, runAction, WorkflowError, type ActionId, type Actor } from "@/domain/workflow";
import { createOrder, editOrder, type NewOrderInput } from "@/domain/orders";
import type { CustomerAccountCreated } from "@/domain/customers";
import { runReconciliation } from "@/domain/reconciliation";
import { nextEmployeeId } from "@/domain/selectors";
import { attachBulkImages, clearImportBatch, commitStagedImport, discardRow, importCsv, importRows, reprocessRow, type BulkImageAttachItem, type PendingImageQueueItem, type StagedImportInput } from "@/domain/imports";
import { deleteBillingEntry, deleteException, deleteImportRow, deleteOrder, deleteOrderEvidence, deleteOrderImages, deletePayment, deletePendingImageGroup, deleteUser } from "@/domain/admin";
import type { Database, OrderStage, UploadedZip, VehicleImage } from "@/types/domain";
import { assertCan, type Permission } from "@/domain/permissions";

const KEY = "autohub.db";
const POLL_MS = 1000;
/** How soon to retry a save that failed to reach the server. */
const RETRY_MS = 4000;
const listeners = new Set<() => void>();

let cache: Database | null = null;
let cacheRaw: string | null = null;
let lastStorageRaw: string | null = null;
let storageSynced = true;

function writeStorage(raw: string) {
  try {
    localStorage.setItem(KEY, raw);
    lastStorageRaw = raw;
    storageSynced = true;
  } catch {
    storageSynced = false;
    try {
      localStorage.removeItem(KEY);
      lastStorageRaw = null;
    } catch {}
  }
}

function load(): Database {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {}
  if (cache && (!storageSynced || raw === cacheRaw || raw === lastStorageRaw)) return cache;

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Database;
      if (parsed.version === DB_VERSION) {
        if (upgrade(parsed)) raw = JSON.stringify(parsed);
        cache = parsed;
        cacheRaw = raw;
        writeStorage(raw);
        return cache;
      }
    } catch {}
  }
  // First run (or schema change): start "without data" and persist.
  cache = createEmptySeed();
  cacheRaw = JSON.stringify(cache);
  writeStorage(cacheRaw);
  return cache;
}

/**
 * Small in-place upgrades for data saved by an earlier build (no reseed, so
 * nobody loses their work). Returns true when something changed.
 */
/**
 * Employee › Awaiting Checker and Checker › Pending approvals are one list (domain/queue `withCheckerIds`).
 * An open Checker request that can't be trusted to show the same on both sides is cleared, so neither
 * portal ever lists an entry the other doesn't:
 *  - its order is gone or already released;
 *  - its order isn't at the stage the request belongs to (release clearance → Clearance; risk check → before the PO);
 *  - a second open request of the same kind on the same order (the newest one stays).
 * A "requested" risk check or stock check left without its open request is cleared too.
 */
function clearStaleCheckerEntries(db: Database): boolean {
  const orders = new Map(db.orders.map((o) => [o.id, o]));
  const fits = (a: Database["approvals"][number]) => {
    const o = orders.get(a.orderId);
    if (!o || o.stage === "released") return false;
    if (a.kind === "release") return o.stage === "clearance";
    if (a.kind === "inspection") return o.stage === "draft" || o.stage === "pricing";
    return true;
  };
  const newest = new Map<string, Database["approvals"][number]>();
  for (const a of db.approvals) {
    if (a.status !== "pending" || !fits(a)) continue;
    const k = `${a.orderId}|${a.kind}`;
    const cur = newest.get(k);
    if (!cur || a.requestedAt > cur.requestedAt) newest.set(k, a);
  }
  const stale = db.approvals.filter((a) => a.status === "pending" && newest.get(`${a.orderId}|${a.kind}`) !== a);
  const now = new Date().toISOString();
  for (const a of stale) {
    db.approvals.splice(db.approvals.indexOf(a), 1);
    if (orders.has(a.orderId))
      db.audit.unshift({ id: `evt_stale_${a.id}`, at: now, actorId: "system", actorRole: "system", orderId: a.orderId, action: "Checker request cleared", detail: "Out of sync between Awaiting Checker and Pending approvals — cleared" });
  }
  let changed = stale.length > 0;
  const open = (id: string, kind: string) => db.approvals.some((a) => a.orderId === id && a.kind === kind && a.status === "pending");
  for (const o of db.orders) {
    if (o.riskInspection?.status === "requested" && !open(o.id, "inspection")) {
      o.riskInspection = undefined;
      changed = true;
    }
    if (o.stock?.status === "requested" && !open(o.id, "stock_check")) {
      o.stock = undefined;
      changed = true;
    }
  }
  return changed;
}

function upgrade(db: Database): boolean {
  let changed = false;
  // CSV intake shipped switched off; open it once (Mock). An admin's later "Disabled" sticks.
  if (!db.settings.fileImportDefaulted) {
    if (db.settings.integrations.file_import === "disabled") db.settings.integrations.file_import = "mock";
    db.settings.fileImportDefaulted = true;
    changed = true;
  }
  // Saved before the Customer portal shipped (or seeded empty, as a fresh Vercel workspace is):
  // add the demo buyer so the Customer tab on the sign-in screen works like the four staff tabs.
  if (!db.users.some((u) => u.role === "customer")) {
    db.users.push({ ...DEMO_CUSTOMER });
    changed = true;
  }
  // Staff saved before employee IDs existed get the next free numbers, in list order.
  if (db.users.some((u) => !u.employeeId)) {
    for (const u of db.users) if (!u.employeeId) u.employeeId = nextEmployeeId(db);
    changed = true;
  }
  // Sample staff saved before phone and address were captured: fill them in, so Edit user
  // (the same required fields as Invite a user) can be saved straight away.
  const OFFICES = [
    { street: "24 Quay Street, Level 3", suburb: "Auckland CBD", city: "Auckland", region: "Auckland", postcode: "1010" },
    { street: "155 Lambton Quay, Level 6", suburb: "Wellington Central", city: "Wellington", region: "Wellington", postcode: "6011" },
    { street: "12 The Strand", suburb: "Tauranga", city: "Tauranga", region: "Bay of Plenty", postcode: "3110" },
  ];
  db.users.forEach((u, i) => {
    if (u.phone && u.address) return;
    if (!u.phone) u.phone = `+64 21 555 ${String(140 + i).padStart(4, "0")}`;
    if (!u.address) u.address = { ...OFFICES[i % OFFICES.length], country: "New Zealand" };
    changed = true;
  });
  // Orders saved at "Payment cleared" (when the employee still requested the release) move on now.
  for (const o of db.orders.filter((x) => x.stage === "payment_cleared")) {
    routeAfterPayment(db, o, "system", new Date().toISOString());
    changed = true;
  }
  // Recording a payment now clears it, so nothing waits "paid but not cleared": any order saved
  // that way is cleared and sent to the Checker, with a note in the audit trail.
  for (const o of db.orders.filter((x) => x.paymentStatus === "received")) {
    const now = new Date().toISOString();
    o.paymentStatus = "cleared";
    o.reconciled = true;
    routeAfterPayment(db, o, "system", now);
    db.audit.unshift({ id: `evt_clr_${o.id}`, at: now, actorId: "system", actorRole: "system", orderId: o.id, action: ACTIONS.record_payment.label, detail: "Payment cleared with the recording — Record payment is now one step" });
    changed = true;
  }
  // Payments are taken in full, in one go: no holds. Anything saved on hold goes back to Finance's
  // Awaiting payment, with a note in the audit trail.
  for (const o of db.orders.filter((x) => x.paymentStatus === "held")) {
    o.paymentStatus = o.invoice?.invoiceNo ? "awaiting" : "not_invoiced";
    db.audit.unshift({ id: `evt_unhold_${o.id}`, at: new Date().toISOString(), actorId: "system", actorRole: "system", orderId: o.id, action: ACTIONS.resume_payment.label, detail: "Payment hold lifted — payments are now taken in full, in one go" });
    changed = true;
  }
  // Full payments only: no "received short" exceptions and no part payments. Short-payment exceptions are
  // removed; a part-paid invoice goes back to awaiting the full amount (noted in the audit trail).
  const shortRe = /received short|short by|part payment|underpaid|balance due/i;
  const shortCount = db.exceptions.length;
  db.exceptions = db.exceptions.filter((e) => !(e.type === "payment" && shortRe.test(e.reason)));
  if (db.exceptions.length !== shortCount) changed = true;
  for (const o of db.orders) {
    const inv = o.invoice;
    if (!inv?.payments?.length || inv.balance <= 0.005 || o.paymentStatus === "cleared") continue;
    inv.payments = [];
    inv.balance = inv.total;
    o.paymentStatus = "awaiting";
    db.audit.unshift({ id: `evt_nopart_${o.id}`, at: new Date().toISOString(), actorId: "system", actorRole: "system", orderId: o.id, action: ACTIONS.record_payment.label, detail: "Part payment removed — payments are taken in full, in one go" });
    changed = true;
  }
  // Orders on clearance hold: fixes go back to the Checker with the resubmission, so an order change
  // waiting on a held order (from before that rule) is applied now — noted in the audit trail.
  for (const o of db.orders.filter((x) => x.stage === "clearance_hold")) {
    const req = db.approvals.find((a) => a.orderId === o.id && a.kind === "order_change" && a.status === "pending");
    if (!req) continue;
    const now = new Date().toISOString();
    applyChanges(db, o, req.changes ?? [], { id: req.requestedBy, role: "employee" }, now);
    Object.assign(req, { status: "approved", decidedAt: now, reason: "Applied — the order was on hold; the Checker reviews it on resubmission" });
    changed = true;
  }
  if (clearStaleCheckerEntries(db)) changed = true;
  // Exceptions not tied to a Create order field are restated on the field they concern.
  if (restateExceptions(db)) changed = true;
  // Exceptions saved before they carried their My work queue stage and related Create order fields.
  if (stampExceptions(db)) changed = true;
  /*
   * Records saved before a part of the workflow existed — billing, evidence, vehicle photos,
   * notices. `backfill` only ever fills what is missing, so it runs on EVERY load rather than
   * once: a step added to it after a workspace was saved still reaches that workspace.
   *
   * It used to be gated behind a one-shot `settings.backfilled` flag, which both seeds set from
   * birth — so every step added later (vehicle photos, most recently) silently never ran on
   * existing data, and those orders stayed without photos for good.
   */
  if (backfill(db)) changed = true;
  return changed;
}

/* ------------------------------------------------------------ Local copy */

type RemoteListener = (prev: Database, next: Database) => void;
const remoteListeners = new Set<RemoteListener>();

/** Write the browser copy and re-render. `remote` = it came from someone else. */
function setLocal(next: Database, remote: boolean) {
  const nextRaw = JSON.stringify(next);
  if (cache && nextRaw === cacheRaw) return;
  const prev = cache;
  cache = next;
  cacheRaw = nextRaw;
  writeStorage(cacheRaw);
  if (remote && prev && prev !== next) remoteListeners.forEach((r) => r(prev, next));
  listeners.forEach((l) => l());
}

/* Same browser, other tab: arrives as a `storage` event. */
let bound = false;
function bind() {
  if (bound) return;
  bound = true;
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY || !e.newValue) return;
    const prev = cache;
    const next = load();
    if (prev && prev !== next) remoteListeners.forEach((r) => r(prev, next));
    listeners.forEach((l) => l());
  });
  startServerSync();
}

function subscribe(listener: () => void) {
  bind();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called when someone else (another tab, browser or computer) changes the data. */
export function onRemoteChange(listener: RemoteListener) {
  bind();
  remoteListeners.add(listener);
  return () => {
    remoteListeners.delete(listener);
  };
}

/* ------------------------------------------------------------ Shared server copy */

type Mutation = (db: Database) => Database;
type Sync = { mode: "unknown" | "server" | "local"; rev: number; queue: Mutation[]; flushing: boolean };
const sync: Sync = { mode: "unknown", rev: 0, queue: [], flushing: false };

async function fetchSnapshot(): Promise<{ rev: number; db: Database } | null> {
  try {
    const res = await fetch("/api/db", { cache: "no-store" });
    if (!res.ok) return null;
    const body = (await res.json()) as { available: boolean; rev: number; db: Database };
    return body.available ? { rev: body.rev, db: body.db } : null;
  } catch {
    return null;
  }
}

/** Adopt the server's copy (bringing it up to date with this build first). */
function adopt(rev: number, db: Database, remote: boolean) {
  sync.rev = rev;
  const upgraded = upgrade(db);
  setLocal(db, remote);
  // Data saved by an older build: store the upgraded copy back on the server.
  if (upgraded) push((d) => (upgrade(d), d));
}

let started = false;
function startServerSync() {
  if (started) return;
  started = true;
  void (async () => {
    const snap = await fetchSnapshot();
    if (!snap) {
      sync.mode = "local";
      return;
    }
    sync.mode = "server";
    if (sync.queue.length) void flush();
    else adopt(snap.rev, snap.db, false);
    window.setInterval(poll, POLL_MS);
    window.addEventListener("focus", poll);
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && poll());
  })();
}

let polling = false;
async function poll() {
  if (sync.mode !== "server" || polling || sync.flushing || sync.queue.length || document.visibilityState !== "visible") return;
  polling = true;
  try {
    const res = await fetch("/api/db/rev", { cache: "no-store" });
    const { rev } = (await res.json()) as { rev: number };
    if (rev !== sync.rev && !sync.flushing && !sync.queue.length) {
      const snap = await fetchSnapshot();
      if (snap && !sync.flushing && !sync.queue.length) adopt(snap.rev, snap.db, true);
    }
  } catch {
  } finally {
    polling = false;
  }
}

/** Queue a change for the server; replayed on the latest copy if someone saved first. */
function push(m: Mutation) {
  if (sync.mode === "local") return;
  sync.queue.push(m);
  if (sync.mode === "server") void flush();
}

async function flush() {
  if (sync.flushing) return;
  sync.flushing = true;
  try {
    while (sync.queue.length) {
      const sent = sync.queue.length;
      const res = await fetch("/api/db", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseRev: sync.rev, db: load() }),
      });
      if (!res.ok) throw new Error(`Save failed: ${res.status}`);
      const body = (await res.json()) as { ok: boolean; rev: number; db?: Database };
      if (body.ok) {
        sync.rev = body.rev;
        // Only what was in this save; changes made meanwhile go out on the next loop.
        sync.queue.splice(0, sent);
        continue;
      }
      // Someone else saved first: take their copy and re-apply our pending changes on top.
      let next = body.db!;
      upgrade(next);
      const pending = sync.queue;
      for (const m of pending) {
        try {
          next = m(next);
        } catch {
          // No longer allowed on the newer data (e.g. someone already did it) — drop it.
        }
      }
      sync.rev = body.rev;
      setLocal(next, true);
    }
  } catch {
    /*
     * Network hiccup: keep the local copy and the queued changes, and try again shortly.
     * `poll` stands down while anything is queued, so without this retry a single failed save
     * would leave the tab never polling again — stranded on a stale copy, with the change it
     * just made visible only to itself.
     */
    if (sync.queue.length) setTimeout(() => void flush(), RETRY_MS);
  } finally {
    sync.flushing = false;
  }
}

/** The one write path: apply locally now, then save to the shared server copy. */
function apply(m: Mutation) {
  // Every save also fills in exception context (stage + related fields) for any new exception,
  // so system-raised ones carry the same synced data as hand-raised ones — locally and on the server.
  const stamped: Mutation = (db) => {
    const next = m(db);
    stampExceptions(next);
    return next;
  };
  setLocal(stamped(load()), false);
  push(stamped);
}

/* ------------------------------------------------------------ Writers */

/** Run a workflow action as the given user. Throws WorkflowError if not allowed. */
export function dispatch(actor: Actor, action: ActionId, orderId: string, payload?: Parameters<typeof runAction>[4]) {
  apply((db) => runAction(db, actor, action, orderId, payload));
}

/** Edit order details: low-risk fields apply now, high-risk ones go to a checker. */
export function saveOrderEdits(actor: Actor, orderId: string, values: Record<string, string>) {
  let result = { applied: 0, pending: 0 };
  apply((db) => {
    const r = editOrder(db, actor, orderId, values);
    result = { applied: r.applied, pending: r.pending };
    return r.db;
  });
  return result;
}

/** Bulk spreadsheet intake (.xlsx, .csv, .tsv). */
export function runImport(actor: Actor, fileName: string, input: string | string[][]) {
  let out: Omit<ReturnType<typeof importCsv>, "db"> | null = null;
  apply((db) => {
    const { db: next, ...rest } = typeof input === "string" ? importCsv(db, actor, fileName, input) : importRows(db, actor, fileName, input);
    out ??= rest;
    return next;
  });
  return out!;
}

/** Commit staged bulk upload (matched ready orders with vehicle images + flagged rows to exceptions). */
export function runStagedImport(actor: Actor, fileName: string, staged: StagedImportInput) {
  let out: Omit<ReturnType<typeof commitStagedImport>, "db"> | null = null;
  apply((db) => {
    const { db: next, ...rest } = commitStagedImport(db, actor, fileName, staged);
    out ??= rest;
    return next;
  });
  return out!;
}

/** Re-process a fixed import row; returns the new order id or the remaining errors. */
export function reprocessImportRow(actor: Actor, rowId: string, data: Record<string, string>) {
  let out: { orderId?: string; errors: string[] } | null = null;
  apply((db) => {
    const res = reprocessRow(db, actor, rowId, data);
    out ??= { orderId: res.orderId, errors: res.errors };
    return res.db;
  });
  return out!;
}

export function discardImportRow(actor: Actor, rowId: string, reason: string) {
  apply((db) => discardRow(db, actor, rowId, reason));
}

export function clearImportHistory(actor: Actor, batchId?: string) {
  apply((db) => clearImportBatch(db, actor, batchId));
}

export function runAttachBulkImages(actor: Actor, matches: BulkImageAttachItem[], pendingItems: PendingImageQueueItem[] = []) {
  let out: { updatedOrders: number; totalPhotos: number; queuedGroups: number; queuedPhotos: number } | null = null;
  apply((db) => {
    const res = attachBulkImages(db, actor, matches, pendingItems);
    out ??= { updatedOrders: res.updatedOrders, totalPhotos: res.totalPhotos, queuedGroups: res.queuedGroups, queuedPhotos: res.queuedPhotos };
    return res.db;
  });
  return out!;
}

export function removePendingImageGroup(actor: Actor, vin: string) {
  apply((db) => deletePendingImageGroup(db, actor, vin));
}

/** Bulk upload images — one zip at a time, then the run is written to the upload log. */
export function runAttachZipPhotos(actor: Actor, zip: { name: string; chassis: string; images: VehicleImage[]; ignored: number }) {
  let entry: UploadedZip | null = null;
  apply((db) => {
    const res = attachZipPhotos(db, actor, zip);
    entry ??= res.entry;
    return res.db;
  });
  return entry!;
}

export function recordImageUploadBatch(actor: Actor, run: { startedAt: string; zips: UploadedZip[] }) {
  apply((db) => saveImageUploadBatch(db, actor, run));
}

export function runAttachWaitingPhotos(actor: Actor, orderId: string) {
  let attached = 0;
  apply((db) => {
    const res = attachWaitingPhotos(db, actor, orderId);
    attached = res.attached;
    return res.db;
  });
  return attached;
}

export function clearImageUploads(actor: Actor, batchId?: string) {
  apply((db) => clearImageUploadLog(db, actor, batchId));
}

/** Admin delete writers — every deletion checks its Permission and logs to the audit trail. */
export function removeOrder(actor: Actor, orderId: string) {
  apply((db) => deleteOrder(db, actor, orderId));
}

export function removeOrderImages(actor: Actor, orderId: string, imageId?: string) {
  apply((db) => deleteOrderImages(db, actor, orderId, imageId));
}

export function removeOrderEvidence(actor: Actor, orderId: string, evidenceId: string) {
  apply((db) => deleteOrderEvidence(db, actor, orderId, evidenceId));
}

export function removeBillingEntry(actor: Actor, orderId: string) {
  let out: { kind: "invoice" | "po"; ref: string } | null = null;
  apply((db) => {
    const res = deleteBillingEntry(db, actor, orderId);
    out ??= { kind: res.kind, ref: res.ref };
    return res.db;
  });
  return out!;
}

export function removePayment(actor: Actor, orderId: string, paymentIndex: number) {
  apply((db) => deletePayment(db, actor, orderId, paymentIndex));
}

export function removeException(actor: Actor, exceptionId: string) {
  apply((db) => deleteException(db, actor, exceptionId));
}

export function removeImportRow(actor: Actor, rowId: string) {
  apply((db) => deleteImportRow(db, actor, rowId));
}

export function removeUser(actor: Actor, userId: string) {
  apply((db) => deleteUser(db, actor, userId));
}

/** Daily reconciliation: match clean records, route differences to finance. */
export function reconcile(actor: Actor) {
  let out: { matched: number; routed: number } | null = null;
  apply((db) => {
    const r = runReconciliation(db, actor);
    out ??= { matched: r.matched, routed: r.routed };
    return r.db;
  });
  return out!;
}

/** Capture a new order (with validation exceptions). Returns the new order id. */
export function captureOrder(actor: Actor, input: NewOrderInput) {
  assertCan(actor.role, "orders.capture");
  let id = "";
  apply((db) => {
    const r = createOrder(db, actor, input);
    id ||= r.id;
    return r.db;
  });
  return id;
}

/**
 * Create order › Raise exception: save the order with what's filled in so far,
 * plus the exception (reason and department). It stays at Draft in Price & PO
 * and shows on the department's Exceptions page until it's resolved.
 */
export function captureOrderWithException(actor: Actor, input: NewOrderInput, ex: { reason: string; ownerRole: "employee" | "finance" | "checker"; fields?: string[] }) {
  assertCan(actor.role, "orders.capture");
  let id = "";
  apply((db) => {
    const r = createOrder(db, actor, input);
    id ||= r.id;
    return runAction(r.db, actor, "raise_exception", r.id, {
      reason: ex.reason,
      exception: { type: "validation", severity: "high", blocking: true, ownerRole: ex.ownerRole, fields: ex.fields ?? [], stage: "create" },
    });
  });
  return id;
}

/**
 * Create an order from the form: the details are confirmed as part of creating
 * it, so it lands in Price & PO at Pricing, where the employee sets the price
 * breakdown and generates the PO. A blocking exception (e.g. duplicate chassis)
 * keeps it at Draft in Price & PO until it's fixed.
 */
export function captureOrderToPoQueue(actor: Actor, input: NewOrderInput) {
  assertCan(actor.role, "orders.capture");
  let id = "";
  let stage: OrderStage = "draft";
  let stopped: string | undefined;
  /** Set when this order opened the buyer's Customer portal account — shown once, on the confirmation. */
  let account: CustomerAccountCreated | undefined;
  apply((db) => {
    const r = createOrder(db, actor, input);
    id ||= r.id;
    account = r.account;
    stopped = undefined;
    let next = r.db;
    try {
      next = runAction(next, actor, "validate", r.id);
    } catch (e) {
      if (!(e instanceof WorkflowError)) throw e;
      stopped = e.message;
    }
    stage = next.orders.find((o) => o.id === r.id)!.stage;
    return next;
  });
  return { id, stage, stopped, account };
}

/**
 * Non-workflow change (settings, users, reconciliation): check the permission,
 * apply, audit and commit. `requires` is omitted only for a user acting on their
 * own account (activation, authenticator enrolment).
 */
export function update(actor: Actor, action: string, detail: string, change: (draft: Database) => void, requires?: Permission) {
  if (requires) assertCan(actor.role, requires);
  apply((db) => {
    const draft = structuredClone(db);
    change(draft);
    audit(draft, actor, action, detail);
    return draft;
  });
}

/** Current snapshot (client only) — for one-off checks outside React. */
export function readDb() {
  return load();
}

/** Restore the original dummy dataset. */
export function resetDatabase() {
  apply(() => createSeed());
}

export type Dataset = "sample" | "empty";

/** Which dataset the workspace was started from. */
export const datasetOf = (db: Database): Dataset => (db.settings.dataset === "empty" ? "empty" : "sample");

/**
 * Switch the shared workspace between the sample orders and an empty (day-one)
 * workspace. The data being left is parked, and switching back restores it as
 * it was — so work done on either side is kept. A side never opened before
 * starts fresh.
 */
export function loadDataset(kind: Dataset) {
  apply((db) => {
    if (datasetOf(db) === kind) return db;
    const { parked, ...current } = db;
    const next = parked && datasetOf(parked) === kind ? parked : kind === "empty" ? createEmptySeed() : createSeed();
    upgrade(next);
    // A chosen side sticks: the server's one-time "without data" default (server/store) never re-applies.
    return { ...next, settings: { ...next.settings, emptyDefaulted: true }, parked: current };
  });
}

/** Read the database. `null` during server render / before hydration. */
export function useDb(): Database | null {
  return useSyncExternalStore(subscribe, load, () => null);
}
