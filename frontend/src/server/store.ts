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
import { createSeed } from "@/mocks/seed";
import type { Database } from "@/types/domain";

export type Snapshot = { rev: number; db: Database };
export type WriteResult = { ok: true; rev: number } | { ok: false; rev: number; db: Database };

// Upstash's own names, or the KV_* names Vercel's Upstash integration sets.
const URL = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
const REDIS = !!URL && !!TOKEN;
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

/** Current data; seeds the demo dataset the first time. */
export async function read(): Promise<Snapshot> {
  if (REDIS) {
    const [rev, raw] = await Promise.all([redis<string | null>(["GET", KEY_REV]), redis<string | null>(["GET", KEY_DB])]);
    if (raw) return { rev: Number(rev ?? 0), db: JSON.parse(raw) as Database };
    const seeded = createSeed();
    await redis(["SET", KEY_DB, JSON.stringify(seeded)]);
    await redis(["SET", KEY_REV, 1]);
    return { rev: 1, db: seeded };
  }
  await loadFile();
  if (!mem.db) {
    mem.db = createSeed();
    mem.rev = 1;
    saveFile();
  }
  return { rev: mem.rev, db: mem.db };
}

/** Save if nobody else saved since `baseRev`; otherwise return the latest copy. */
export async function write(baseRev: number, db: Database): Promise<WriteResult> {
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
