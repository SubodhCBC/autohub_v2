import { connection } from "next/server";
import { readRev, storeAvailable, storeDiagnostics } from "@/server/store";

/** Cheap "has anything changed?" check that browsers poll every ~1.5s. */
export async function GET() {
  await connection();
  if (!storeAvailable()) return Response.json({ available: false, ...storeDiagnostics() }, { status: 503 });
  try {
    return Response.json({ available: true, rev: await readRev() });
  } catch (e) {
    // e.g. a wrong token: say so instead of a bare 500.
    return Response.json({ available: false, reason: e instanceof Error ? e.message : "Shared store error" }, { status: 503 });
  }
}
