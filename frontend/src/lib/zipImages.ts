import { unzip } from "fflate";
import type { VehicleImage } from "@/types/domain";
import type { VehicleZipEntry } from "@/app/api/vehicle-zip/route";

/** The photo formats we read. Anything else inside a zip is counted as ignored. */
const IMAGE_EXT = /\.(jpe?g|png|webp)$/i;
/** Housekeeping entries an operating system leaves in a zip — passed over without comment. */
const JUNK_PATH = /(^|\/)(__MACOSX|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)/i;

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

/** Photos are resized so the longest side is at most this, and never enlarged. */
const MAX_SIDE = 800;
const JPEG_QUALITY = 0.72;

export type ZipImageEntry = {
  path: string;
  archiveName: string;
  fileName: string;
  label: string;
  folderKeys: string[];
  folderKey: string | null;
  fileStem: string;
  fileTokens: string[];
  mime: string;
  bytes: Uint8Array;
};

export type ZipUnmatchedGroup = {
  key: string;
  inferredVin?: string;
  images: ZipImageEntry[];
};

export type ZipMatchResult = {
  matchedByVin: Map<string, ZipImageEntry[]>;
  unmatchedGroups: ZipUnmatchedGroup[];
  totalImages: number;
};

function mimeOf(fileName: string) {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXT[ext] ?? "image/jpeg";
}

function normKey(raw: string) {
  return raw.trim().toUpperCase();
}

function normAlnum(raw: string) {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function tokenize(raw: string) {
  return raw
    .toUpperCase()
    .split(/[^A-Z0-9-]+/)
    .filter(Boolean);
}

/** What one zip held: the photos we can use, and how many other files were passed over. */
export type ZipReadResult = { images: ZipImageEntry[]; ignored: number };

/** Read every photo out of raw .zip bytes, from any folder inside it. */
export async function extractZipImagesFromBytes(buf: Uint8Array, archiveName: string): Promise<ZipReadResult> {
  const entries = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(buf, (err, data) => {
      if (err) reject(err);
      else resolve(data);
    });
  });

  const out: ZipImageEntry[] = [];
  let ignored = 0;
  for (const [rawPath, bytes] of Object.entries(entries)) {
    const path = rawPath.replace(/\\/g, "/");
    if (path.endsWith("/")) continue;
    if (JUNK_PATH.test(path)) continue;
    const parts = path.split("/").filter(Boolean);
    const fileName = parts.at(-1) ?? "";
    if (!fileName || fileName.startsWith("._")) continue;
    if (!IMAGE_EXT.test(fileName) || bytes.length === 0) {
      ignored += 1;
      continue;
    }

    const folderKeys = parts.slice(0, -1).map(normKey);
    const folderKey = folderKeys.at(-1) ?? null;
    const stemRaw = fileName.replace(/\.[^.]+$/, "");
    const fileStem = normKey(stemRaw);
    const fileTokens = tokenize(stemRaw);

    out.push({
      path,
      archiveName,
      fileName,
      label: stemRaw,
      folderKeys,
      folderKey,
      fileStem,
      fileTokens,
      mime: mimeOf(fileName),
      bytes,
    });
  }

  out.sort((a, b) => a.path.localeCompare(b.path));
  return { images: out, ignored };
}

/** Read every photo out of a .zip chosen in the browser. */
export async function extractZipImages(file: File): Promise<ZipReadResult> {
  return extractZipImagesFromBytes(new Uint8Array(await file.arrayBuffer()), file.name);
}

const SINGLE_VIN_NAME = /^[A-HJ-NPR-Z0-9]{17}$/;
const VIN_IN_TEXT = /\b[A-HJ-NPR-Z0-9]{17}\b/i;

/** Extract a clean 17-character VIN from a filename, folder, or archive name when present. */
export function extractVinCandidate(raw: string): string | null {
  const alnum = normAlnum(raw);
  if (SINGLE_VIN_NAME.test(alnum)) return alnum;
  const hit = VIN_IN_TEXT.exec(raw.toUpperCase());
  return hit ? hit[0].toUpperCase() : null;
}

/** Match a string against a set of normalized VINs. */
function buildVinMatcher(knownVins: Set<string>) {
  const alnumToVin = new Map<string, string>();
  for (const vin of knownVins) {
    const a = normAlnum(vin);
    if (a) alnumToVin.set(a, vin);
  }
  const vinsByLen = Array.from(knownVins).sort((a, b) => b.length - a.length);
  return (raw: string): string | null => {
    const upper = raw.toUpperCase();
    if (knownVins.has(upper)) return upper;
    const alnumHit = alnumToVin.get(normAlnum(raw));
    if (alnumHit) return alnumHit;
    for (const t of tokenize(raw)) {
      if (knownVins.has(t)) return t;
      const tAlnum = alnumToVin.get(normAlnum(t));
      if (tAlnum) return tAlnum;
    }
    const upperAlnum = normAlnum(raw);
    for (const vin of vinsByLen) {
      if (vin.length >= 6 && (upper.includes(vin) || upperAlnum.includes(normAlnum(vin)))) return vin;
    }
    return null;
  };
}

/**
 * Query /api/vehicle-zip (public/vehicle_zip/) and fetch + extract archives relevant to `knownVins`.
 * Single-VIN archives in public/vehicle_zip/ that are not in `knownVins` are skipped cleanly.
 */
export async function syncPublicVehicleZips(knownVins?: Set<string>): Promise<{
  totalCount: number;
  syncedAt: string;
  entries: VehicleZipEntry[];
  archives: { name: string; images: ZipImageEntry[] }[];
}> {
  const res = await fetch("/api/vehicle-zip", { cache: "no-store" });
  if (!res.ok) throw new Error("Unable to scan public/vehicle_zip");
  const { files, syncedAt } = (await res.json()) as { files: VehicleZipEntry[]; syncedAt: string };
  if (!knownVins || knownVins.size === 0) {
    return { totalCount: files.length, syncedAt, entries: files, archives: [] };
  }

  const matchText = buildVinMatcher(knownVins);
  const toLoad = files.filter((f) => {
    if (matchText(f.stem)) return true;
    // If an archive isn't named after a single 17-char VIN, inspect it in case it holds multiple VIN subfolders.
    return !SINGLE_VIN_NAME.test(normAlnum(f.stem));
  });

  const archives = (
    await Promise.all(
      toLoad.map(async (f) => {
        try {
          const zipRes = await fetch(`${f.url}?v=${f.modifiedMs}`, { cache: "no-store" });
          if (!zipRes.ok) return null;
          const { images } = await extractZipImagesFromBytes(new Uint8Array(await zipRes.arrayBuffer()), f.name);
          return images.length ? { name: f.name, images } : null;
        } catch {
          return null;
        }
      }),
    )
  ).filter((x): x is { name: string; images: ZipImageEntry[] } => x !== null);

  return { totalCount: files.length, syncedAt, entries: files, archives };
}

/**
 * Cross-match extracted zip images against normalized VIN/chassis numbers from the data file.
 * Supports subfolder-named (`VIN/photo.jpg`, `root/VIN/sub/photo.jpg`), file-named (`VIN.jpg`, `VIN_1.jpg`, `front_VIN.jpg`),
 * hyphen/underscore variations, and single-vehicle archive names (`VIN.zip`).
 */
export function matchZipImagesToVins(images: ZipImageEntry[], knownVins: Set<string>, zipFileName?: string): ZipMatchResult {
  const matchedByVin = new Map<string, ZipImageEntry[]>();
  const unmatchedMap = new Map<string, ZipImageEntry[]>();
  const matchText = buildVinMatcher(knownVins);
  const alnumToVin = new Map<string, string>();
  for (const vin of knownVins) {
    const a = normAlnum(vin);
    if (a) alnumToVin.set(a, vin);
  }

  const archiveVinCache = new Map<string, string | null>();
  const archiveVinOf = (archiveName: string) => {
    if (!archiveVinCache.has(archiveName)) {
      archiveVinCache.set(archiveName, matchText(archiveName.replace(/\.zip$/i, "")));
    }
    return archiveVinCache.get(archiveName) ?? null;
  };
  const fallbackArchiveVin = zipFileName ? archiveVinOf(zipFileName) : null;

  for (const img of images) {
    const candidates = [...img.folderKeys, img.fileStem, ...img.fileTokens, ...img.folderKeys.flatMap(tokenize)];
    let hit: string | null = null;

    for (const c of candidates) {
      if (knownVins.has(c)) {
        hit = c;
        break;
      }
      const alnumHit = alnumToVin.get(normAlnum(c));
      if (alnumHit) {
        hit = alnumHit;
        break;
      }
    }

    if (!hit) {
      hit = matchText(img.path) ?? (img.archiveName ? archiveVinOf(img.archiveName) : fallbackArchiveVin);
    }

    if (hit) {
      const list = matchedByVin.get(hit) ?? [];
      list.push(img);
      matchedByVin.set(hit, list);
    } else {
      const archiveStem = img.archiveName ? normKey(img.archiveName.replace(/\.zip$/i, "")) : zipFileName ? normKey(zipFileName.replace(/\.zip$/i, "")) : "";
      const vinGuess =
        img.folderKeys.map(extractVinCandidate).find(Boolean) ??
        img.fileTokens.map(extractVinCandidate).find(Boolean) ??
        (archiveStem ? extractVinCandidate(archiveStem) : null);
      const rawGuess = vinGuess || img.folderKey || archiveStem || img.fileTokens[0] || img.fileStem;
      const list = unmatchedMap.get(rawGuess) ?? [];
      list.push(img);
      unmatchedMap.set(rawGuess, list);
    }
  }

  // If multiple distinct archives had no VIN and shared the exact same generic folder name (e.g. "photos"),
  // keep separate per-archive keys instead of merging unrelated .zips under one group.
  const finalUnmatched = new Map<string, { vin?: string; images: ZipImageEntry[] }>();
  for (const [key, imgs] of unmatchedMap.entries()) {
    const vin = extractVinCandidate(key) ?? undefined;
    const distinctArchives = Array.from(new Set(imgs.map((i) => i.archiveName).filter(Boolean)));
    if (!vin && distinctArchives.length > 1) {
      for (const arch of distinctArchives) {
        const stem = normKey(arch.replace(/\.zip$/i, ""));
        const archImgs = imgs.filter((i) => i.archiveName === arch);
        const k = `${stem} / ${key}`;
        finalUnmatched.set(k, { images: archImgs });
      }
    } else {
      finalUnmatched.set(key, { vin, images: imgs });
    }
  }

  const unmatchedGroups: ZipUnmatchedGroup[] = Array.from(finalUnmatched.entries())
    .map(([key, { vin, images: imgs }]) => ({ key, inferredVin: vin, images: imgs }))
    .sort((a, b) => a.key.localeCompare(b.key));

  return { matchedByVin, unmatchedGroups, totalImages: images.length };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error("Failed to read image data URL"));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read image"));
    reader.readAsDataURL(blob);
  });
}

/** A stable id for a picture: SHA-256 of its compressed bytes, so the same photo always matches itself. */
async function hashBytes(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const digest = await subtle.digest("SHA-256", copy);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  }
  // Without Web Crypto (an insecure context), fall back to a plain rolling hash. Still
  // stable per picture, which is all duplicate detection needs.
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < bytes.length; i++) {
    a = Math.imul(a ^ bytes[i], 16777619) >>> 0;
    b = Math.imul(b + bytes[i] + i, 2246822519) >>> 0;
  }
  return (a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0")).repeat(4).slice(0, 64);
}

/** Resize so the longest side is at most 800 px (never larger than it came) and re-encode as JPEG. */
async function toCompressedJpeg(blob: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      bmp.close();
      return null;
    }
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY));
  } catch {
    // The browser could not decode this one — keep the original bytes.
    return null;
  }
}

/** Turn photos out of a zip into vehicle images: compressed, and keyed by content hash. */
export async function toVehicleImages(entries: ZipImageEntry[]): Promise<VehicleImage[]> {
  return Promise.all(
    entries.map(async (entry) => {
      const copy = new Uint8Array(entry.bytes.byteLength);
      copy.set(entry.bytes);
      const source = new Blob([copy], { type: entry.mime });
      const out = (await toCompressedJpeg(source)) ?? source;
      const bytes = new Uint8Array(await out.arrayBuffer());
      const [url, hash] = await Promise.all([blobToDataUrl(out), hashBytes(bytes)]);
      return { id: hash, url, label: entry.label, fileName: entry.fileName };
    }),
  );
}
