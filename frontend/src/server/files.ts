/**
 * Evidence file store — the uploaded document itself (the workspace data only
 * keeps its details: name, size, who and when).
 *
 * - Local / single server: `.data/files/<id>.bin` + `<id>.json` (type and name).
 * - Vercel: Upstash Redis (same env as server/store), base64 under one key.
 *   Without it the API reports "unavailable" and the browser keeps the file locally.
 *
 * The NestJS MVP swaps this for object storage (S3 / Azure Blob) behind the
 * same `/api/files/:id` shape, and checks the caller's role there.
 */
import "server-only";
import { promises as fs } from "fs";
import path from "path";

export type StoredFile = { mime: string; name: string; bytes: Buffer };

const URL = process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const REDIS = !!URL && !!TOKEN;
const DIR = path.join(process.cwd(), ".data", "files");

/** Largest file accepted (hosted requests are capped at ~4.5 MB). */
export const MAX_BYTES = REDIS ? 4 * 1024 * 1024 : 15 * 1024 * 1024;

/** Evidence ids only (`evd_…`) — also keeps ids from escaping the folder. */
export const isFileId = (id: string) => /^evd_[A-Za-z0-9_-]{1,40}$/.test(id);

export function filesAvailable() {
  return REDIS || !process.env.VERCEL;
}

async function redis<T>(command: (string | number)[]): Promise<T> {
  const res = await fetch(URL!, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`File store error ${res.status}`);
  return ((await res.json()) as { result: T }).result;
}

export async function saveFile(id: string, file: StoredFile): Promise<void> {
  if (REDIS) {
    await redis(["SET", `autohub:file:${id}`, JSON.stringify({ mime: file.mime, name: file.name, data: file.bytes.toString("base64") })]);
    return;
  }
  await fs.mkdir(DIR, { recursive: true });
  await fs.writeFile(path.join(DIR, `${id}.bin`), file.bytes);
  await fs.writeFile(path.join(DIR, `${id}.json`), JSON.stringify({ mime: file.mime, name: file.name }));
}

export async function loadFile(id: string): Promise<StoredFile | null> {
  if (REDIS) {
    const raw = await redis<string | null>(["GET", `autohub:file:${id}`]);
    if (!raw) return null;
    const v = JSON.parse(raw) as { mime: string; name: string; data: string };
    return { mime: v.mime, name: v.name, bytes: Buffer.from(v.data, "base64") };
  }
  try {
    const meta = JSON.parse(await fs.readFile(path.join(DIR, `${id}.json`), "utf8")) as { mime: string; name: string };
    return { ...meta, bytes: await fs.readFile(path.join(DIR, `${id}.bin`)) };
  } catch {
    return null;
  }
}
