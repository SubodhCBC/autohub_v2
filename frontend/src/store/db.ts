"use client";

/**
 * Shared prototype data store — the "backend" every role reads and writes.
 *
 * - One database for all roles, persisted in localStorage, so work done as one
 *   role shows up for the next role after switching login.
 * - Changes broadcast to other open tabs via the `storage` event, so two browser
 *   windows side by side stay in sync live (see `onRemoteChange` and store/live).
 * - All writes go through `commit()` (normally via `dispatch()` → workflow rules).
 *
 * In the MVP this module is replaced by the NestJS API + PostgreSQL; screens keep
 * using the same hooks.
 */
import { useSyncExternalStore } from "react";
import { createSeed, DB_VERSION } from "@/mocks/seed";
import { backfill } from "@/mocks/backfill";
import { audit, customerDecidePo, runAction, type ActionId, type Actor } from "@/domain/workflow";
import { createOrder, editOrder, type NewOrderInput } from "@/domain/orders";
import { runReconciliation } from "@/domain/reconciliation";
import { discardRow, importCsv, reprocessRow } from "@/domain/imports";
import type { Database } from "@/types/domain";
import { assertCan, type Permission } from "@/domain/permissions";

const KEY = "autohub.db";
const listeners = new Set<() => void>();

let cache: Database | null = null;
let cacheRaw: string | null = null;

function load(): Database {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(KEY);
  } catch {}
  if (cache && raw === cacheRaw) return cache;

  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Database;
      if (parsed.version === DB_VERSION) {
        if (upgrade(parsed)) raw = JSON.stringify(parsed);
        cache = parsed;
        cacheRaw = raw;
        try {
          localStorage.setItem(KEY, raw);
        } catch {}
        return cache;
      }
    } catch {}
  }
  // First run (or schema change): seed and persist.
  cache = createSeed();
  cacheRaw = JSON.stringify(cache);
  try {
    localStorage.setItem(KEY, cacheRaw);
  } catch {}
  return cache;
}

/**
 * Small in-place upgrades for data saved by an earlier build (no reseed, so
 * nobody loses their work). Returns true when something changed.
 */
function upgrade(db: Database): boolean {
  let changed = false;
  // CSV intake shipped switched off; open it once (Mock). An admin's later "Disabled" sticks.
  if (!db.settings.fileImportDefaulted) {
    if (db.settings.integrations.file_import === "disabled") db.settings.integrations.file_import = "mock";
    db.settings.fileImportDefaulted = true;
    changed = true;
  }
  // Records saved before billing, evidence and payments existed — fill them in once.
  if (!db.settings.backfilled) {
    backfill(db);
    db.settings.backfilled = true;
    changed = true;
  }
  return changed;
}

/* Changes made in another tab arrive as a `storage` event. One handler reads
   the new snapshot, tells remote-change listeners what moved (prev → next),
   then re-renders every screen. */
type RemoteListener = (prev: Database, next: Database) => void;
const remoteListeners = new Set<RemoteListener>();
let storageBound = false;

function bindStorage() {
  if (storageBound) return;
  storageBound = true;
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    const prev = cache;
    const next = load();
    if (prev && prev !== next) remoteListeners.forEach((r) => r(prev, next));
    listeners.forEach((l) => l());
  });
}

function subscribe(listener: () => void) {
  bindStorage();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Called when another open tab (another role) changes the shared data. */
export function onRemoteChange(listener: RemoteListener) {
  bindStorage();
  remoteListeners.add(listener);
  return () => {
    remoteListeners.delete(listener);
  };
}

export function commit(next: Database) {
  cache = next;
  cacheRaw = JSON.stringify(next);
  try {
    localStorage.setItem(KEY, cacheRaw);
  } catch {}
  listeners.forEach((l) => l());
}

/** Run a workflow action as the given user. Throws WorkflowError if not allowed. */
export function dispatch(actor: Actor, action: ActionId, orderId: string, payload?: Parameters<typeof runAction>[4]) {
  commit(runAction(load(), actor, action, orderId, payload));
}

/** Edit order details: low-risk fields apply now, high-risk ones go to a checker. */
export function saveOrderEdits(actor: Actor, orderId: string, values: Record<string, string>) {
  const { db, applied, pending } = editOrder(load(), actor, orderId, values);
  commit(db);
  return { applied, pending };
}

/** Customer answers a PO from the secure link (no staff session). */
export function decidePo(token: string, approve: boolean, name: string, reason?: string) {
  commit(customerDecidePo(load(), token, approve, name, reason));
}

/** Bulk CSV intake. */
export function runImport(actor: Actor, fileName: string, text: string) {
  const { db, batch, createdIds, failed } = importCsv(load(), actor, fileName, text);
  commit(db);
  return { batch, createdIds, failed };
}

/** Re-process a fixed import row; returns the new order id or the remaining errors. */
export function reprocessImportRow(actor: Actor, rowId: string, data: Record<string, string>) {
  const res = reprocessRow(load(), actor, rowId, data);
  commit(res.db);
  return { orderId: res.orderId, errors: res.errors };
}

export function discardImportRow(actor: Actor, rowId: string, reason: string) {
  commit(discardRow(load(), actor, rowId, reason));
}

/** Daily reconciliation: match clean records, route differences to finance. */
export function reconcile(actor: Actor) {
  const { db, matched, routed } = runReconciliation(load(), actor);
  commit(db);
  return { matched, routed };
}

/** Capture a new order (with validation exceptions). Returns the new order id. */
export function captureOrder(actor: Actor, input: NewOrderInput) {
  assertCan(actor.role, "orders.capture");
  const { db, id } = createOrder(load(), actor, input);
  commit(db);
  return id;
}

/**
 * Non-workflow change (settings, users, reconciliation): check the permission,
 * apply, audit and commit. `requires` is omitted only for a user acting on their
 * own account (activation, authenticator enrolment).
 */
export function update(actor: Actor, action: string, detail: string, change: (draft: Database) => void, requires?: Permission) {
  if (requires) assertCan(actor.role, requires);
  const draft = structuredClone(load());
  change(draft);
  audit(draft, actor, action, detail);
  commit(draft);
}

/** Current snapshot (client only) — for one-off checks outside React. */
export function readDb() {
  return load();
}

/** Restore the original dummy dataset. */
export function resetDatabase() {
  commit(createSeed());
}

/** Read the database. `null` during server render / before hydration. */
export function useDb(): Database | null {
  return useSyncExternalStore(subscribe, load, () => null);
}
