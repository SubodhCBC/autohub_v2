import { connection } from "next/server";
import { readRev, storeAvailable } from "@/server/store";

/** Cheap "has anything changed?" check that browsers poll every ~1.5s. */
export async function GET() {
  await connection();
  if (!storeAvailable()) return Response.json({ available: false }, { status: 503 });
  return Response.json({ available: true, rev: await readRev() });
}
