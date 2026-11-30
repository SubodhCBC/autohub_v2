"use client";

/**
 * Live-update state for changes made by other people (other open tabs).
 *
 * - `markChanged()` records which orders just changed elsewhere.
 * - `useRecentlyChanged()` lets tables softly highlight those rows for a few seconds.
 * - `useLastRemoteAt()` drives the "Live" indicator pulse in the header.
 *
 * In the MVP the same calls are fed by the NestJS event stream instead of the
 * browser `storage` event; screens don't change.
 */
import { useSyncExternalStore } from "react";

const HIGHLIGHT_MS = 6000;

let changed: ReadonlyMap<string, number> = new Map();
let lastRemoteAt = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Record orders that another user just changed. */
export function markChanged(orderIds: string[]) {
  const now = Date.now();
  lastRemoteAt = now;
  const next = new Map(changed);
  orderIds.forEach((id) => next.set(id, now));
  changed = next;
  emit();
  // Drop the highlight once it has faded.
  setTimeout(() => {
    const cutoff = Date.now() - HIGHLIGHT_MS;
    const kept = new Map([...changed].filter(([, at]) => at > cutoff));
    if (kept.size !== changed.size) {
      changed = kept;
      emit();
    }
  }, HIGHLIGHT_MS + 50);
}

const EMPTY: ReadonlyMap<string, number> = new Map();

/** Orders changed elsewhere in the last few seconds (id → time). */
export function useRecentlyChanged(): ReadonlyMap<string, number> {
  return useSyncExternalStore(subscribe, () => changed, () => EMPTY);
}

/** Time of the last change received from another tab (0 if none yet). */
export function useLastRemoteAt() {
  return useSyncExternalStore(subscribe, () => lastRemoteAt, () => 0);
}
