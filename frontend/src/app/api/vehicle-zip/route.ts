import { readdir, stat } from "node:fs/promises";
import path from "node:path";
import { connection } from "next/server";

export type VehicleZipEntry = {
  name: string;
  relPath: string;
  stem: string;
  size: number;
  modifiedMs: number;
  url: string;
};

async function collectZips(dir: string, prefix = ""): Promise<VehicleZipEntry[]> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const out: VehicleZipEntry[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...(await collectZips(full, relPath)));
    } else if (entry.isFile() && /\.zip$/i.test(entry.name)) {
      const info = await stat(full);
      const urlPath = relPath.split("/").map(encodeURIComponent).join("/");
      out.push({
        name: entry.name,
        relPath,
        stem: entry.name.replace(/\.zip$/i, ""),
        size: info.size,
        modifiedMs: Math.round(info.mtimeMs),
        url: `/vehicle_zip/${urlPath}`,
      });
    }
  }
  return out;
}

/** List all .zip archives currently inside public/vehicle_zip (fresh on every request). */
export async function GET() {
  await connection();
  const root = path.join(process.cwd(), "public", "vehicle_zip");
  const files = (await collectZips(root)).sort((a, b) => a.relPath.localeCompare(b.relPath));
  return Response.json(
    { files, syncedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
