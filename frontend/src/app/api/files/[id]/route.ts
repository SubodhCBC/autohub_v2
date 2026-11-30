import { connection } from "next/server";
import { filesAvailable, isFileId, loadFile, MAX_BYTES, saveFile } from "@/server/files";

type Ctx = { params: Promise<{ id: string }> };

/** Open an evidence file (inline, so PDFs and images preview in the browser). */
export async function GET(_request: Request, { params }: Ctx) {
  await connection();
  const { id } = await params;
  if (!isFileId(id)) return Response.json({ error: "Unknown file" }, { status: 404 });
  if (!filesAvailable()) return Response.json({ available: false }, { status: 503 });
  const file = await loadFile(id);
  if (!file) return Response.json({ error: "File not stored" }, { status: 404 });
  return new Response(new Uint8Array(file.bytes), {
    headers: {
      "Content-Type": file.mime || "application/octet-stream",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Store the file behind an evidence record. Body = raw bytes; name in `X-File-Name`. */
export async function PUT(request: Request, { params }: Ctx) {
  const { id } = await params;
  if (!isFileId(id)) return Response.json({ error: "Invalid file id" }, { status: 400 });
  if (!filesAvailable()) return Response.json({ available: false }, { status: 503 });
  const bytes = Buffer.from(await request.arrayBuffer());
  if (!bytes.length) return Response.json({ error: "Empty file" }, { status: 400 });
  if (bytes.length > MAX_BYTES) return Response.json({ error: "File too large" }, { status: 413 });
  // Never serve active content back from our origin.
  const raw = request.headers.get("content-type") ?? "application/octet-stream";
  const mime = /html|xml|javascript/i.test(raw) ? "application/octet-stream" : raw;
  const name = decodeURIComponent(request.headers.get("x-file-name") ?? "document");
  await saveFile(id, { mime, name, bytes });
  return Response.json({ ok: true });
}
