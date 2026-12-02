/**
 * Shared workspace store — one copy of the data that every browser reads and
 * writes, so changes reach other people (other browsers / computers) live.
 *
 * - Local / single server: kept in memory and mirrored to `.data/workspace.json`
 *   so it survives a dev-server restart.
 * - Vercel (serverless): needs a hosted store. Set UPSTASH_REDIS_REST_URL and
 *   UPSTASH_REDIS_REST_TOKEN; without them the API reports "unavailable" and the
 *   app keeps working in browser-only mode.
 *
 * Every write carries the revision it was based on (optimistic concurrency):
 * if someone else saved first, the write is refused with the latest copy and the
 * client re-applies its change on top. Nobody's work is silently overwritten.
 *
 * The NestJS + PostgreSQL MVP replaces this module; the API shape stays.
 */
import "server-only";
import { promises as fs } from "fs";
import path from "path";
import { createEmptySeed, DB_VERSION } from "@/mocks/seed";
import type { Database } from "@/types/domain";

export type Snapshot = { rev: number; db: Database };
export type WriteResult = { ok: true; rev: number } | { ok: false; rev: number; db: Database };

/**
 * Find the Upstash REST credentials under whatever names the host set:
 * - UPSTASH_REDIS_REST_URL / _TOKEN (Upstash's own names)
 * - KV_REST_API_URL / _TOKEN (Vercel's Upstash integration), also with a custom
 *   prefix such as STORAGE_KV_REST_API_URL
 * - a redis(s):// Upstash connection string (REDIS_URL, KV_URL, …): the REST
 *   endpoint is https://<host> and the token is the password.
 */
function findRedis(): { url: string; token: string } | null {
  const env = process.env;
  const pairs: [string, string][] = [
    ["UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN"],
    ["KV_REST_API_URL", "KV_REST_API_TOKEN"],
  ];
  for (const [u, t] of pairs) {
    for (const key of Object.keys(env)) {
      if (!key.endsWith(u)) continue;
      const prefix = key.slice(0, key.length - u.length);
      const url = env[key];
      const token = env[prefix + t];
      if (url && token) return { url, token };
    }
  }
  for (const key of Object.keys(env)) {
    if (!/(^|_)(REDIS|KV)_URL$/.test(key)) continue;
    try {
      const parsed = new globalThis.URL(env[key]!);
      if (/^rediss?:$/.test(parsed.protocol) && parsed.hostname.endsWith(".upstash.io") && parsed.password) {
        return { url: `https://${parsed.hostname}`, token: decodeURIComponent(parsed.password) };
      }
    } catch {}
  }
  return null;
}

const FOUND = findRedis();
const URL = FOUND?.url;
const TOKEN = FOUND?.token;
const REDIS = !!FOUND;

/**
 * Why the shared store is off (names only, never values) — shown by /api/db/rev
 * so a missing or misnamed setting on the host is easy to spot.
 */
export function storeDiagnostics() {
  const related = Object.keys(process.env).filter((k) => /REDIS|UPSTASH|KV_/.test(k)).sort();
  return {
    reason: related.length
      ? "Found Redis-related settings, but no Upstash REST URL + token pair (or Upstash redis:// URL) among them."
      : "No Redis settings on this deployment. Connect Upstash Redis to the project and redeploy.",
    found: related,
  };
}
const KEY_REV = "autohub:rev";
const KEY_DB = "autohub:db";

/** False on serverless hosting without a hosted store — memory there isn't shared between requests. */
export function storeAvailable() {
  return REDIS || !process.env.VERCEL;
}

/* ------------------------------------------------------------ Upstash (REST) */

async function redis<T>(command: (string | number)[]): Promise<T> {
  const res = await fetch(URL!, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Shared store error ${res.status}`);
  return ((await res.json()) as { result: T }).result;
}

/** Compare-and-set in one round trip: write only if the revision still matches. */
const CAS = `local rev = tonumber(redis.call('GET', KEYS[1]) or '0')
if rev ~= tonumber(ARGV[1]) then return {rev, redis.call('GET', KEYS[2])} end
redis.call('SET', KEYS[2], ARGV[2])
redis.call('SET', KEYS[1], rev + 1)
return {rev + 1}`;

/* ------------------------------------------------------------ Memory + file */

type Mem = { rev: number; db: Database | null; loaded: boolean };
const g = globalThis as unknown as { __autohubStore?: Mem };
const mem: Mem = (g.__autohubStore ??= { rev: 0, db: null, loaded: false });
const FILE = path.join(process.cwd(), ".data", "workspace.json");

async function loadFile() {
  if (mem.loaded) return;
  mem.loaded = true;
  try {
    const saved = JSON.parse(await fs.readFile(FILE, "utf8")) as Snapshot;
    mem.rev = saved.rev;
    mem.db = saved.db;
  } catch {}
}

function saveFile() {
  fs.mkdir(path.dirname(FILE), { recursive: true })
    .then(() => fs.writeFile(FILE, JSON.stringify({ rev: mem.rev, db: mem.db })))
    .catch(() => {});
}

/* ------------------------------------------------------------------- API */

export async function readRev(): Promise<number> {
  if (REDIS) return Number((await redis<string | null>(["GET", KEY_REV])) ?? 0);
  await loadFile();
  return mem.rev;
}

/**
 * "Without data" is the default: a workspace that has never been moved there
 * is switched to an empty one once, with its current data parked (the
 * "With data" switch brings it back as it was). Returns null when no change.
 */
function defaultToEmpty(db: Database): Database | null {
  if (db.settings.emptyDefaulted) return null;
  if (db.settings.dataset === "empty") return { ...db, settings: { ...db.settings, emptyDefaulted: true } };
  const { parked: _drop, ...current } = db;
  void _drop;
  return { ...createEmptySeed(), parked: current };
}

/**
 * Current data; seeds an empty ("without data") workspace the first time, and reseeds once when the
 * saved copy is from an older schema (DB_VERSION), so every browser moves to the
 * new workflow together. The revision keeps counting up, so clients pick it up.
 */
export async function read(): Promise<Snapshot> {
  if (REDIS) {
    const [rev, raw] = await Promise.all([redis<string | null>(["GET", KEY_REV]), redis<string | null>(["GET", KEY_DB])]);
    const saved = raw ? (JSON.parse(raw) as Database) : null;
    if (saved?.version === DB_VERSION) {
      const moved = defaultToEmpty(saved);
      if (!moved) return { rev: Number(rev ?? 0), db: saved };
      const res = await redis<[number, string?]>(["EVAL", CAS, 2, KEY_REV, KEY_DB, Number(rev ?? 0), JSON.stringify(moved)]);
      return res.length === 1 ? { rev: res[0], db: moved } : { rev: res[0], db: JSON.parse(res[1]!) as Database };
    }
    const seeded = createEmptySeed();
    const next = Number(rev ?? 0) + 1;
    await redis(["SET", KEY_DB, JSON.stringify(seeded)]);
    await redis(["SET", KEY_REV, next]);
    return { rev: next, db: seeded };
  }
  await loadFile();
  if (!mem.db || mem.db.version !== DB_VERSION) {
    mem.db = createEmptySeed();
    mem.rev += 1;
    saveFile();
  } else {
    const moved = defaultToEmpty(mem.db);
    if (moved) {
      mem.db = moved;
      mem.rev += 1;
      saveFile();
    }
  }
  return { rev: mem.rev, db: mem.db };
}

/** Save if nobody else saved since `baseRev`; otherwise return the latest copy. */
export async function write(baseRev: number, db: Database): Promise<WriteResult> {
  // A tab still running an older build can't write old-schema data over the new one.
  if (db.version !== DB_VERSION) {
    const latest = await read();
    return { ok: false, rev: latest.rev, db: latest.db };
  }
  if (REDIS) {
    const res = await redis<[number, string?]>(["EVAL", CAS, 2, KEY_REV, KEY_DB, baseRev, JSON.stringify(db)]);
    return res.length === 1 ? { ok: true, rev: res[0] } : { ok: false, rev: res[0], db: JSON.parse(res[1]!) as Database };
  }
  await loadFile();
  if (mem.db && baseRev !== mem.rev) return { ok: false, rev: mem.rev, db: mem.db };
  mem.db = db;
  mem.rev += 1;
  saveFile();
  return { ok: true, rev: mem.rev };
}
