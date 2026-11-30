"use client";

import { useSyncExternalStore } from "react";
import type { SessionUser } from "@/types/auth";

/**
 * Client session for the prototype. The real MVP replaces this with an
 * httpOnly session cookie issued by the NestJS API.
 *
 * - session:  signed-in user, held per tab (sessionStorage) so Admin and Employee
 *             can work side by side in two tabs of one browser. The last
 *             sign-in is also kept in localStorage so a brand-new tab opens
 *             signed in as that user (and then keeps its own session).
 * - pending:  password accepted, waiting for the authenticator code (sessionStorage)
 * - enrolled: users who have already set up their authenticator (localStorage)
 */
const SESSION_KEY = "autohub.session.tab"; // sessionStorage — this tab's user
const LAST_SESSION_KEY = "autohub.session"; // localStorage — most recent sign-in, seeds new tabs
const SIGNED_OUT_KEY = "autohub.session.signedOut"; // sessionStorage — this tab signed out on purpose
const PENDING_KEY = "autohub.pending";
const ENROLLED_KEY = "autohub.mfa.enrolled";

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

type Area = "local" | "session";
const storage = (area: Area) => (area === "local" ? localStorage : sessionStorage);

function readRaw(area: Area, key: string): string | null {
  try {
    return storage(area).getItem(key);
  } catch {
    return null;
  }
}

function writeRaw(area: Area, key: string, value: string | null) {
  try {
    if (value === null) storage(area).removeItem(key);
    else storage(area).setItem(key, value);
  } catch {}
  emit();
}

/** JSON reader that returns a stable reference while the stored string is unchanged. */
function jsonReader<T>(area: Area, key: string) {
  let lastRaw: string | null | undefined;
  let last: T | null = null;
  return (): T | null => {
    const raw = readRaw(area, key);
    if (raw !== lastRaw) {
      lastRaw = raw;
      try {
        last = raw ? (JSON.parse(raw) as T) : null;
      } catch {
        last = null;
      }
    }
    return last;
  };
}

const readSession = jsonReader<SessionUser>("session", SESSION_KEY);
const readPending = jsonReader<SessionUser>("session", PENDING_KEY);
const readEnrolled = jsonReader<string[]>("local", ENROLLED_KEY);

/* Session ------------------------------------------------------------------ */

/* A new tab adopts the most recent sign-in once, on load, and from then on
   keeps its own copy — so signing in as another role elsewhere never switches
   this tab's user. */
if (typeof window !== "undefined" && readRaw("session", SESSION_KEY) === null && readRaw("session", SIGNED_OUT_KEY) === null) {
  const last = readRaw("local", LAST_SESSION_KEY);
  if (last) {
    try {
      sessionStorage.setItem(SESSION_KEY, last);
    } catch {}
  }
}

export function setSession(user: SessionUser | null) {
  if (user) {
    const raw = JSON.stringify(user);
    try {
      sessionStorage.removeItem(SIGNED_OUT_KEY);
      localStorage.setItem(LAST_SESSION_KEY, raw);
    } catch {}
    writeRaw("session", SESSION_KEY, raw);
    return;
  }
  // Signing out: forget this tab's user; clear the shared "last" only if it is the same person.
  const mine = readSession();
  try {
    sessionStorage.setItem(SIGNED_OUT_KEY, "1");
    const last = localStorage.getItem(LAST_SESSION_KEY);
    if (mine && last && (JSON.parse(last) as SessionUser).id === mine.id) localStorage.removeItem(LAST_SESSION_KEY);
  } catch {}
  writeRaw("session", SESSION_KEY, null);
}

/** `undefined` while hydrating (unknown), `null` when signed out. */
export function useSession(): SessionUser | null | undefined {
  return useSyncExternalStore(subscribe, readSession, () => undefined);
}

/* Pending second factor ---------------------------------------------------- */

export function setPendingUser(user: SessionUser | null) {
  writeRaw("session", PENDING_KEY, user ? JSON.stringify(user) : null);
}

/** `undefined` while hydrating, `null` when there is no sign-in in progress. */
export function usePendingUser(): SessionUser | null | undefined {
  return useSyncExternalStore(subscribe, readPending, () => undefined);
}

/* Authenticator enrolment -------------------------------------------------- */

export function isEnrolled(userId: string) {
  return (readEnrolled() ?? []).includes(userId);
}

export function markEnrolled(userId: string) {
  const ids = new Set(readEnrolled() ?? []);
  ids.add(userId);
  writeRaw("local", ENROLLED_KEY, JSON.stringify([...ids]));
}
