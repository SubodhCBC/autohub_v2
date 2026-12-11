/**
 * Bulk upload images — one zip per vehicle, matched to an order by Chassis No.
 *
 * Zips are read one at a time. The chassis comes from the zip's own file name, and the photos
 * inside are attached to the order carrying that chassis. When no order carries it yet, the
 * photos are saved and attach themselves the moment one arrives, so a zip is never wasted.
 *
 * Every run is written to the upload log, which keeps who sent what and when. The log stores
 * each photo's content hash rather than the picture, so the same photo is recognised wherever
 * it ends up and the log stays small.
 */
import type { Database, ID, ImageUploadBatch, Order, UploadedPhoto, UploadedZip, VehicleImage } from "@/types/domain";
import { assertCan } from "./permissions";
import { audit, claimPendingImages, WorkflowError, type Actor } from "./workflow";
import { plural } from "@/lib/format";

/** Chassis numbers are compared with everything but letters and digits removed. */
export const chassisKey = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** The chassis a zip is for: its name, less ".zip" and any trailing "(1)" copy suffix. */
export function chassisFromZipName(fileName: string) {
  return fileName
    .trim()
    .replace(/\.zip$/i, "")
    .replace(/\s*\(\d+\)\s*$/, "")
    .trim()
    .toUpperCase();
}

/**
 * The order a chassis belongs to.
 *
 * Should more than one order carry it, the one still being worked on wins over one already
 * released, and between equals the one touched most recently.
 */
export function orderForChassis(db: Database, chassis: string): Order | undefined {
  const key = chassisKey(chassis);
  if (!key) return undefined;
  const hits = db.orders.filter((o) => chassisKey(o.vehicle.vin) === key);
  if (hits.length <= 1) return hits[0];
  return [...hits].sort(
    (a, b) => Number(a.stage === "released") - Number(b.stage === "released") || b.updatedAt.localeCompare(a.updatedAt),
  )[0];
}

/** Photos already saved against a chassis, waiting for its order to arrive. */
export function waitingFor(db: Database, chassis: string) {
  const key = chassisKey(chassis);
  return (db.pendingImages ?? []).find((p) => chassisKey(p.vin) === key);
}

/**
 * Where one photo stands right now, worked out live rather than stored — so a photo that was
 * waiting shows "Added to AH-…" as soon as its order is created.
 */
export function photoReason(db: Database, chassis: string, existed: boolean): { text: string; orderId?: ID } {
  const order = orderForChassis(db, chassis);
  if (order) return { text: existed ? `Already on ${order.id}` : `Added to ${order.id}`, orderId: order.id };
  return { text: existed ? "Already saved for this chassis no." : "Saved until an order with this chassis no. arrives" };
}

/** The picture itself, wherever it ended up: on the order, or still waiting. */
export function photoUrl(db: Database, chassis: string, hash: string): string | undefined {
  const order = orderForChassis(db, chassis);
  const onOrder = order?.vehicle.images?.find((i) => i.id === hash);
  if (onOrder) return onOrder.url;
  return waitingFor(db, chassis)?.images.find((i) => i.id === hash)?.url;
}

/** One line of the upload log: one photo, with everything needed to show and search it. */
export type PhotoLogRow = {
  batchId: ID;
  at: string;
  by: ID;
  zipName: string;
  chassis: string;
  fileName: string;
  hash: string;
  existed: boolean;
};

/** Every photo ever uploaded, newest first. */
export function photoLogRows(db: Database): PhotoLogRow[] {
  const out: PhotoLogRow[] = [];
  for (const batch of db.imageUploads ?? []) {
    for (const zip of batch.zips) {
      for (const img of zip.images) {
        out.push({
          batchId: batch.id,
          at: batch.completedAt,
          by: batch.by,
          zipName: zip.name,
          chassis: zip.chassis,
          fileName: img.fileName,
          hash: img.hash,
          existed: img.existed,
        });
      }
    }
  }
  return out;
}

/** The photo's name without its extension — what the log shows. */
export const photoTitle = (fileName: string) => fileName.replace(/\.[^.]+$/, "");

/**
 * Attach one zip's photos to its order, or save them against the chassis when no order
 * carries it yet. Photos already at the destination are left alone and reported as such.
 */
export function attachZipPhotos(
  db: Database,
  actor: Actor,
  zip: { name: string; chassis: string; images: VehicleImage[]; ignored: number },
): { db: Database; entry: UploadedZip } {
  assertCan(actor.role, "orders.import");
  const draft = structuredClone(db);
  const now = new Date().toISOString();
  const chassis = zip.chassis;

  if (!zip.images.length) {
    return {
      db: draft,
      entry: { name: zip.name, chassis, result: "empty", photos: 0, added: 0, ignored: zip.ignored, images: [] },
    };
  }

  const order = orderForChassis(draft, chassis);
  const target = order ? draft.orders.find((o) => o.id === order.id) : undefined;

  if (target) {
    const existing = target.vehicle.images ?? [];
    const have = new Set(existing.map((i) => i.id));
    const fresh = zip.images.filter((i) => !have.has(i.id));
    const images: UploadedPhoto[] = zip.images.map((i) => ({ hash: i.id, fileName: i.fileName ?? "", existed: have.has(i.id) }));
    if (fresh.length) {
      target.vehicle = { ...target.vehicle, images: [...existing, ...fresh] };
      target.updatedAt = now;
      audit(draft, actor, "Vehicle images attached", `${plural(fresh.length, "photo")} added to ${chassis} from ${zip.name}`, target.id);
    }
    return {
      db: draft,
      entry: {
        name: zip.name,
        chassis,
        result: "attached",
        photos: zip.images.length,
        added: fresh.length,
        ignored: zip.ignored,
        orderId: target.id,
        images,
      },
    };
  }

  // No order carries this chassis yet — hold the photos until one does.
  const pool = [...(draft.pendingImages ?? [])];
  const idx = pool.findIndex((p) => chassisKey(p.vin) === chassisKey(chassis));
  const held = idx >= 0 ? pool[idx].images : [];
  const have = new Set(held.map((i) => i.id));
  const fresh = zip.images.filter((i) => !have.has(i.id));
  const images: UploadedPhoto[] = zip.images.map((i) => ({ hash: i.id, fileName: i.fileName ?? "", existed: have.has(i.id) }));

  if (fresh.length) {
    if (idx >= 0) {
      pool[idx] = { ...pool[idx], images: [...held, ...fresh], archiveName: zip.name, uploadedAt: now, uploadedBy: actor.id };
    } else {
      pool.unshift({ vin: chassis, images: fresh, archiveName: zip.name, uploadedAt: now, uploadedBy: actor.id });
    }
    draft.pendingImages = pool;
  }

  return {
    db: draft,
    entry: {
      name: zip.name,
      chassis,
      result: "waiting",
      photos: zip.images.length,
      added: fresh.length,
      ignored: zip.ignored,
      images,
    },
  };
}

/**
 * Hand the photos waiting on a chassis straight to its order.
 *
 * They normally attach themselves the moment the order is created. This is the way back when
 * they did not — the order arrived by a route that missed them, or the chassis was corrected
 * afterwards — so photos already in the building are never stranded.
 */
export function attachWaitingPhotos(db: Database, actor: Actor, orderId: string): { db: Database; attached: number } {
  assertCan(actor.role, "orders.import");
  const draft = structuredClone(db);
  const order = draft.orders.find((o) => o.id === orderId);
  if (!order) throw new WorkflowError("That order is no longer here.");

  const claimed = claimPendingImages(draft, order.vehicle.vin);
  const have = new Set((order.vehicle.images ?? []).map((i) => i.id));
  const fresh = claimed.filter((i) => !have.has(i.id));
  if (!fresh.length) return { db: draft, attached: 0 };

  order.vehicle = { ...order.vehicle, images: [...(order.vehicle.images ?? []), ...fresh] };
  order.updatedAt = new Date().toISOString();
  audit(draft, actor, "Vehicle images attached", `${plural(fresh.length, "waiting photo")} attached to ${order.vehicle.vin}`, order.id);
  return { db: draft, attached: fresh.length };
}

/** A zip that could not be opened at all. Still logged, so nothing disappears quietly. */
export function failedZipEntry(name: string, reason: string): UploadedZip {
  return { name, chassis: chassisFromZipName(name), result: "failed", photos: 0, added: 0, ignored: 0, reason, images: [] };
}

/** How many runs of the upload log we keep. */
export const MAX_IMAGE_BATCHES = 500;

/** Write one finished run to the upload log. */
export function saveImageUploadBatch(
  db: Database,
  actor: Actor,
  run: { startedAt: string; zips: UploadedZip[] },
): Database {
  assertCan(actor.role, "orders.import");
  const draft = structuredClone(db);
  const batch: ImageUploadBatch = {
    id: `imgb_${crypto.randomUUID().slice(0, 8)}`,
    startedAt: run.startedAt,
    completedAt: new Date().toISOString(),
    by: actor.id,
    zips: run.zips,
  };
  draft.imageUploads = [batch, ...(draft.imageUploads ?? [])].slice(0, MAX_IMAGE_BATCHES);

  const added = run.zips.reduce((n, z) => n + z.added, 0);
  const empty = run.zips.filter((z) => z.result === "empty").length;
  audit(
    draft,
    actor,
    "Bulk upload images",
    `${plural(run.zips.length, "zip")} · ${plural(added, "photo")} added${empty ? ` · ${plural(empty, "zip")} with no photos` : ""}`,
  );
  return draft;
}

/** Clear the upload log — one run, or all of it. The photos themselves are untouched. */
export function clearImageUploadLog(db: Database, actor: Actor, batchId?: string): Database {
  assertCan(actor.role, "orders.import");
  const draft = structuredClone(db);
  draft.imageUploads = batchId ? (draft.imageUploads ?? []).filter((b) => b.id !== batchId) : [];
  audit(draft, actor, "Image upload log cleared", batchId ? `One run removed` : "Every run removed");
  return draft;
}
