import { connection } from "next/server";
import { read, storeAvailable, write } from "@/server/store";
import type { Database } from "@/types/domain";

/** Shared workspace data (see server/store). */
export async function GET() {
  await connection(); // always live, never prerendered
  if (!storeAvailable()) return Response.json({ available: false }, { status: 503 });
  return Response.json({ available: true, ...(await read()) });
}

/** Save with optimistic concurrency: { ok: false, latest copy } when someone else saved first. */
export async function PUT(request: Request) {
  if (!storeAvailable()) return Response.json({ available: false }, { status: 503 });
  const body = (await request.json()) as { baseRev?: number; db?: Database };
  if (typeof body.baseRev !== "number" || !body.db || !Array.isArray(body.db.orders)) {
    return Response.json({ error: "Expected { baseRev, db }" }, { status: 400 });
  }
  // "Someone saved first" is a normal answer (ok: false + latest copy), not an error —
  // the browser re-applies its change on top and saves again.
  return Response.json(await write(body.baseRev, body.db));
}
