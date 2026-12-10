/**
 * Brings seeded records up to the current workflow so every role sees the same,
 * consistent story: supporting documents on every order, and a notices list.
 *
 * Runs on new seed data (and once on data saved by an earlier build of the same
 * DB_VERSION). Only fills what is missing; never overwrites.
 */
import type { Database, Order } from "@/types/domain";
import { stampExceptions } from "@/domain/exceptionContext";

const shift = (iso: string, hours: number) => new Date(Date.parse(iso) + hours * 3_600_000).toISOString();
const short = (seed: string) => Math.abs([...seed].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)).toString(36).padStart(8, "0").slice(0, 8);

export function backfill(db: Database, options: { demoPhotos?: boolean } = {}): boolean {
  let changed = false;
  for (const o of db.orders) {
    // Supporting documents — except ones an open "missing evidence" exception says are missing.
    if (!o.evidence) {
      const missing = db.exceptions.filter((e) => e.orderId === o.id && e.type === "missing_evidence" && e.status === "open").map((e) => e.reason.toLowerCase());
      const docs: NonNullable<Order["evidence"]> = [];
      const by = o.ownerId;
      if (!missing.some((m) => m.includes("export certificate")))
        docs.push({ id: `evd_${short(o.id + "ec")}`, kind: "export_certificate", fileName: `export-certificate-${o.id}.pdf`, sizeKb: 184, at: shift(o.createdAt, 1), by });
      if (!missing.some((m) => m.includes("biosecurity")))
        docs.push({ id: `evd_${short(o.id + "bio")}`, kind: "biosecurity", fileName: `biosecurity-clearance-${o.id}.pdf`, sizeKb: 96, at: shift(o.createdAt, 2), by });
      o.evidence = docs;
      changed = true;
    }
    if (options.demoPhotos && !o.vehicle.images) {
      o.vehicle.images = [
        { id: `img_${short(o.id + "ext")}`, url: "/vehicles/exterior.svg", label: "Exterior (front 3/4)" },
        { id: `img_${short(o.id + "int")}`, url: "/vehicles/interior.svg", label: "Interior & dashboard" },
        { id: `img_${short(o.id + "rear")}`, url: "/vehicles/rear.svg", label: "Exterior (rear 3/4)" },
      ];
      changed = true;
    }
  }
  // Exceptions: the My work queue stage and the Create order fields each one is about.
  if (stampExceptions(db)) changed = true;
  if (!db.notices) {
    db.notices = [];
    changed = true;
  }
  return changed;
}
