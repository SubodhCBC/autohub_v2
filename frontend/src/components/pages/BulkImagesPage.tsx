/* eslint-disable @next/next/no-img-element -- local zip blob previews rely on object URLs */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, ClipboardCheck, Clock, Download, FileArchive, FileSpreadsheet, FolderSync, ImageOff, Images, Trash2 } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { StatusBadge } from "@/components/domain/badges";
import { BackLink } from "@/components/layout/BackLink";
import { TableSearch } from "@/components/layout/PageSection";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { useWorkspace } from "@/hooks/useWorkspace";
import { can, PermissionError } from "@/domain/permissions";
import { hasVehicleImages, userName, vehicleName } from "@/domain/selectors";
import { statusOf, WorkflowError } from "@/domain/workflow";
import { removeOrder, removePendingImageGroup, runAttachBulkImages } from "@/store/db";
import { extractZipImages, matchZipImagesToVins, syncPublicVehicleZips, toVehicleImages, type ZipImageEntry, type ZipUnmatchedGroup } from "@/lib/zipImages";
import { plural, relative } from "@/lib/format";
import type { Order } from "@/types/domain";
import { NoAccess } from "./NoAccess";
import { downloadCsvFile, ParallelDropZone, TabButton, UploadProblemCard, type UploadProblem } from "./ImportOrdersPage";

type PreviewZipImage = ZipImageEntry & { previewUrl: string };
type ArchiveSource = "uploaded" | "vehicle_zip";
type StagedArchive = { name: string; source: ArchiveSource; images: PreviewZipImage[] };
type ImagesTab = "matched" | "unmatched" | "queued" | "missing";

const MAX_ZIP_BYTES = 50 * 1024 * 1024;
const COMPACT_TH = "sm:h-9 sm:px-3 sm:py-2 sm:text-[11px] sm:first:pl-4 sm:last:pr-4";
const COMPACT_TD = "sm:px-3 sm:py-2 sm:first:pl-4 sm:last:pr-4";

function withPreviews(images: ZipImageEntry[]): PreviewZipImage[] {
  return images.map((img) => ({
    ...img,
    previewUrl: URL.createObjectURL(new Blob([new Uint8Array(img.bytes)], { type: img.mime })),
  }));
}

function revokeArchive(archive: StagedArchive) {
  for (const img of archive.images) URL.revokeObjectURL(img.previewUrl);
}

function downloadMissingImagesCsv(orders: Order[]) {
  const header = ["ORDER ID", "REFERENCE", "CUSTOMER", "EMAIL", "CHASSIS / VIN", "VEHICLE", "STAGE", "CREATED"];
  const lines = orders.map((o) => [
    o.id,
    o.sourceRef ?? "",
    o.customer.name,
    o.customer.email,
    o.vehicle.vin,
    vehicleName(o),
    o.stage,
    o.createdAt.slice(0, 10),
  ]);
  downloadCsvFile("orders-missing-images.csv", [header, ...lines]);
}

function downloadUnmatchedZipCsv(groups: ZipUnmatchedGroup[]) {
  const header = ["CHASSIS / FOLDER KEY", "IMAGE COUNT", "ARCHIVES", "FILE PATHS"];
  const lines = groups.map((g) => {
    const archives = Array.from(new Set(g.images.map((i) => i.archiveName).filter(Boolean))).join(" | ");
    const paths = g.images.map((i) => i.path).join(" | ");
    return [g.key, String(g.images.length), archives, paths];
  });
  downloadCsvFile("unmatched-zip-images.csv", [header, ...lines]);
}

/**
 * Standalone Bulk Upload Images workbench (`/[portal]/orders/images`).
 * Matches uploaded `.zip` vehicle photo archives or synced `public/vehicle_zip`
 * against existing orders by Chassis Number, appends matched photos to
 * existing galleries, and tracks all orders still missing vehicle photos.
 */
export function BulkImagesPage() {
  const { db, user } = useWorkspace();
  const [archives, setArchives] = useState<StagedArchive[]>([]);
  const archivesRef = useRef<StagedArchive[]>([]);

  const [busyZip, setBusyZip] = useState(false);
  const [syncingLibrary, setSyncingLibrary] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [libraryTotalCount, setLibraryTotalCount] = useState(0);
  const [problem, setProblem] = useState<UploadProblem | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deletingOrder, setDeletingOrder] = useState<Order | null>(null);
  const [deletingQueuedVin, setDeletingQueuedVin] = useState<string | null>(null);
  const [tabPick, setTabPick] = useState<ImagesTab | null>(null);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    archivesRef.current = archives;
  }, [archives]);

  useEffect(() => {
    let cancelled = false;
    void syncPublicVehicleZips()
      .then((res) => {
        if (!cancelled) setLibraryTotalCount(res.totalCount);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      for (const a of archivesRef.current) revokeArchive(a);
    };
  }, []);

  const orders = useMemo(() => [...(db?.orders ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [db?.orders]);

  const missingOrders = useMemo(() => orders.filter((o) => !hasVehicleImages(o)), [orders]);

  const ordersByVin = useMemo(() => {
    const map = new Map<string, Order[]>();
    for (const o of orders) {
      const vin = o.vehicle.vin.trim().toUpperCase();
      if (!vin) continue;
      const list = map.get(vin) ?? [];
      list.push(o);
      map.set(vin, list);
    }
    return map;
  }, [orders]);

  const knownVins = useMemo(() => new Set(ordersByVin.keys()), [ordersByVin]);
  const allPreviewImages = useMemo(() => archives.flatMap((a) => a.images), [archives]);
  const archiveSourceMap = useMemo(() => new Map(archives.map((a) => [a.name, a.source])), [archives]);

  const matchResult = useMemo(() => {
    if (!allPreviewImages.length) return null;
    return matchZipImagesToVins(allPreviewImages, knownVins);
  }, [allPreviewImages, knownVins]);

  const matchedRows = useMemo(() => {
    if (!matchResult) return [];
    const out: {
      order: Order;
      vin: string;
      images: PreviewZipImage[];
      existingCount: number;
      sources: ArchiveSource[];
    }[] = [];

    for (const [vin, matchedImgs] of matchResult.matchedByVin.entries()) {
      const targetOrders = ordersByVin.get(vin) ?? [];
      const imgs = matchedImgs as PreviewZipImage[];
      const sources = Array.from(new Set(imgs.map((i) => archiveSourceMap.get(i.archiveName) ?? "uploaded")));
      for (const order of targetOrders) {
        out.push({
          order,
          vin,
          images: imgs,
          existingCount: order.vehicle.images?.length ?? 0,
          sources,
        });
      }
    }
    return out;
  }, [matchResult, ordersByVin, archiveSourceMap]);

  const matchedOrderIds = useMemo(() => new Set(matchedRows.map((m) => m.order.id)), [matchedRows]);
  const matchedCountByOrderId = useMemo(() => new Map(matchedRows.map((m) => [m.order.id, m.images.length])), [matchedRows]);

  const matchedImagesCount = useMemo(() => matchedRows.reduce((sum, m) => sum + m.images.length, 0), [matchedRows]);
  const unmatchedGroups = useMemo(() => matchResult?.unmatchedGroups ?? [], [matchResult]);
  const unmatchedImagesCount = useMemo(() => unmatchedGroups.reduce((sum, g) => sum + g.images.length, 0), [unmatchedGroups]);
  const savedPending = useMemo(() => db?.pendingImages ?? [], [db?.pendingImages]);

  async function pickZipFiles(files: File[]) {
    setProblem(null);
    const valid: File[] = [];
    for (const file of files) {
      if (!/\.zip$/i.test(file.name)) {
        setProblem({ fileName: file.name, message: "Only .zip archives are supported for bulk vehicle images.", missing: [] });
        return;
      }
      if (file.size > MAX_ZIP_BYTES) {
        setProblem({ fileName: file.name, message: "Each images .zip archive must be 50 MB or smaller.", missing: [] });
        return;
      }
      valid.push(file);
    }
    if (!valid.length) return;

    setBusyZip(true);
    try {
      const extracted = await Promise.all(
        valid.map(async (file) => {
          const images = await extractZipImages(file);
          return { name: file.name, source: "uploaded" as const, images: withPreviews(images) };
        }),
      );
      const empty = extracted.find((z) => z.images.length === 0);
      if (empty) {
        for (const z of extracted) revokeArchive(z);
        setProblem({ fileName: empty.name, message: "No supported image files (.jpg, .png, .webp, etc.) were found inside this .zip archive.", missing: [] });
        return;
      }
      setArchives((prev) => {
        const byName = new Map(prev.map((z) => [z.name, z]));
        for (const next of extracted) {
          const existing = byName.get(next.name);
          if (existing) revokeArchive(existing);
          byName.set(next.name, next);
        }
        return Array.from(byName.values());
      });
      setTabPick("matched");
      setPage(1);
    } catch {
      setProblem({ fileName: valid[0].name, message: "One of the .zip archives couldn't be read. Ensure all files are valid, unencrypted .zip archives.", missing: [] });
    } finally {
      setBusyZip(false);
    }
  }

  async function syncFromVehicleZip() {
    setProblem(null);
    setSyncingLibrary(true);
    try {
      const res = await syncPublicVehicleZips(knownVins.size > 0 ? knownVins : undefined);
      setLibraryTotalCount(res.totalCount);
      if (res.totalCount === 0) {
        toast.info("No archives found", "public/vehicle_zip currently has no .zip files.");
        return;
      }
      if (res.archives.length === 0) {
        toast.info("No matching archives", `Checked ${plural(res.totalCount, ".zip archive")} in public/vehicle_zip against workspace orders.`);
        return;
      }
      const nextArchives: StagedArchive[] = res.archives.map((a) => ({
        name: a.name,
        source: "vehicle_zip",
        images: withPreviews(a.images),
      }));
      setArchives((prev) => {
        const byName = new Map(prev.map((z) => [z.name, z]));
        for (const next of nextArchives) {
          const existing = byName.get(next.name);
          if (existing) revokeArchive(existing);
          byName.set(next.name, next);
        }
        return Array.from(byName.values());
      });
      setTabPick("matched");
      setPage(1);
      toast.success("Synced vehicle_zip", `${plural(nextArchives.length, "matching archive")} loaded.`);
    } catch {
      setProblem({ fileName: "public/vehicle_zip", message: "Unable to read archives from public/vehicle_zip.", missing: [] });
    } finally {
      setSyncingLibrary(false);
    }
  }

  function removeArchive(name: string) {
    setArchives((prev) => {
      const target = prev.find((z) => z.name === name);
      if (target) revokeArchive(target);
      return prev.filter((z) => z.name !== name);
    });
    setPage(1);
  }

  function clearArchives() {
    setArchives((prev) => {
      for (const a of prev) revokeArchive(a);
      return [];
    });
    setTabPick(null);
    setPage(1);
  }

  function selectTab(next: ImagesTab) {
    setTabPick(next);
    setPage(1);
  }

  async function commitAttach() {
    if (!user || (!matchedRows.length && !unmatchedGroups.length)) return false;
    setCommitting(true);
    try {
      const payload = await Promise.all(
        matchedRows.map(async (m) => ({
          orderId: m.order.id,
          images: await toVehicleImages(m.images),
          sourceLabel: Array.from(new Set(m.images.map((i) => i.archiveName).filter(Boolean))).join(", "),
        })),
      );
      const pendingPayload = await Promise.all(
        unmatchedGroups.map(async (g) => ({
          vin: g.inferredVin ?? g.key,
          images: await toVehicleImages(g.images),
          archiveName: Array.from(new Set(g.images.map((i) => i.archiveName).filter(Boolean))).join(", "),
        })),
      );
      const res = runAttachBulkImages({ id: user.id, role: user.role }, payload, pendingPayload);
      const parts: string[] = [];
      if (res.totalPhotos > 0) parts.push(`${plural(res.totalPhotos, "photo")} attached to ${plural(res.updatedOrders, "order")}`);
      if (res.queuedPhotos > 0) parts.push(`${plural(res.queuedPhotos, "photo")} saved to Auto-Match Queue (${plural(res.queuedGroups, "VIN")})`);
      toast.success(
        res.updatedOrders > 0 ? "Vehicle images submitted" : "Saved to Auto-Match Queue",
        parts.join(" · ") || "Images processed.",
      );
      clearArchives();
      if (res.queuedGroups > 0 && res.updatedOrders === 0) setTabPick("queued");
      setConfirmOpen(false);
      return true;
    } catch (e) {
      const message = e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Failed to save vehicle images.";
      setProblem({ fileName: "Bulk vehicle images", message, missing: [] });
      return false;
    } finally {
      setCommitting(false);
    }
  }

  const hasArchives = archives.length > 0;
  const activeTab: ImagesTab = useMemo(() => {
    if (tabPick === "queued" && savedPending.length > 0) return "queued";
    if (!hasArchives) {
      if (tabPick === "missing") return "missing";
      return savedPending.length > 0 && missingOrders.length === 0 ? "queued" : "missing";
    }
    if (tabPick === "matched" || tabPick === "unmatched" || tabPick === "missing" || tabPick === "queued") return tabPick;
    return matchedRows.length > 0 ? "matched" : unmatchedGroups.length > 0 ? "unmatched" : "missing";
  }, [tabPick, hasArchives, matchedRows.length, unmatchedGroups.length, savedPending.length, missingOrders.length]);

  const term = search.trim().toLowerCase();

  const filteredMatched = useMemo(() => {
    if (!term) return matchedRows;
    return matchedRows.filter((m) =>
      [m.order.id, m.order.sourceRef ?? "", m.order.customer.name, m.vin, vehicleName(m.order)].some((v) => v.toLowerCase().includes(term)),
    );
  }, [matchedRows, term]);

  const filteredUnmatched = useMemo(() => {
    if (!term) return unmatchedGroups;
    return unmatchedGroups.filter(
      (g) => g.key.toLowerCase().includes(term) || g.images.some((i) => i.fileName.toLowerCase().includes(term) || i.archiveName.toLowerCase().includes(term)),
    );
  }, [unmatchedGroups, term]);

  const filteredMissing = useMemo(() => {
    if (!term) return missingOrders;
    return missingOrders.filter((o) =>
      [o.id, o.sourceRef ?? "", o.customer.name, o.vehicle.vin, vehicleName(o), o.stage].some((v) => v.toLowerCase().includes(term)),
    );
  }, [missingOrders, term]);

  const filteredQueued = useMemo(() => {
    if (!term) return savedPending;
    return savedPending.filter(
      (p) => p.vin.toLowerCase().includes(term) || (p.archiveName ?? "").toLowerCase().includes(term),
    );
  }, [savedPending, term]);

  if (!db || !user) return null;
  if (user.role === "customer" || !can(user.role, "orders.view")) return <NoAccess />;
  const canUpload = can(user.role, "orders.import");
  const canDeleteOrder = can(user.role, "orders.delete");
  const canDeleteQueued = canDeleteOrder || canUpload;

  const activeTotal =
    activeTab === "matched"
      ? filteredMatched.length
      : activeTab === "unmatched"
        ? filteredUnmatched.length
        : activeTab === "queued"
          ? filteredQueued.length
          : filteredMissing.length;

  const totalStagedPhotos = matchedImagesCount + unmatchedImagesCount;
  const submitLabel = committing
    ? "Submitting…"
    : matchedRows.length > 0 && unmatchedGroups.length === 0
      ? `Attach ${matchedImagesCount.toLocaleString()} Photos to ${plural(matchedRows.length, "Order")}`
      : matchedRows.length > 0 && unmatchedGroups.length > 0
        ? `Attach ${matchedImagesCount.toLocaleString()} & Save ${unmatchedImagesCount.toLocaleString()} for Auto-Match`
        : `Submit ${unmatchedImagesCount.toLocaleString()} Photos for Auto-Match (${plural(unmatchedGroups.length, "VIN")})`;

  const safePage = Math.min(page, Math.max(1, Math.ceil(activeTotal / pageSize)));
  const sliceStart = (safePage - 1) * pageSize;
  const sliceEnd = sliceStart + pageSize;

  const totalOrders = orders.length;
  const coveredCount = Math.max(0, totalOrders - missingOrders.length);
  const newlyMatchedMissingCount = missingOrders.filter((o) => matchedOrderIds.has(o.id)).length;
  const remainingMissingCount = Math.max(0, missingOrders.length - newlyMatchedMissingCount);

  const pct = (n: number) => (totalOrders ? `${((n / totalOrders) * 100).toFixed(totalOrders >= 100 ? 1 : 0)}%` : "0%");
  const coveredPct = totalOrders ? (coveredCount / totalOrders) * 100 : 0;
  const newlyMatchedPct = totalOrders ? (newlyMatchedMissingCount / totalOrders) * 100 : 0;
  const remainingMissingPct = totalOrders ? (remainingMissingCount / totalOrders) * 100 : 0;

  return (
    <div className="space-y-3">
      {/* Compact inline header bar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <BackLink href="/orders" className="mb-0 h-8 pr-3 pl-2.5 text-[12.5px]">
            Orders
          </BackLink>
          <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink-900">Bulk upload images</h2>
        </div>
        {canUpload && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto *:flex-1 *:justify-center sm:*:flex-initial">
            <Link href="/orders/import" className={buttonClasses("secondary", "sm")}>
              <FileSpreadsheet className="size-3.5" /> Bulk upload orders
            </Link>
          </div>
        )}
      </div>

      {/* Standalone .zip upload & vehicle_zip sync strip */}
      {canUpload && (
        <section className={cn(cardSurface, "p-3 hover:translate-y-0")}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-[12px] text-ink-500">
              Drop one or more <span className="font-mono text-[11.5px] text-ink-700">.zip</span> vehicle photo archives to auto-match against orders by Chassis / VIN. Existing photos are preserved and new ones appended.
            </p>
            <button
              type="button"
              disabled={syncingLibrary}
              onClick={() => void syncFromVehicleZip()}
              className={cn(buttonClasses("secondary", "sm"), "h-7 shrink-0 px-2.5 text-[12px]", syncingLibrary && "opacity-60")}
            >
              <FolderSync className={cn("size-3.5", syncingLibrary && "animate-spin")} />
              {syncingLibrary ? "Syncing…" : `Sync vehicle_zip (${libraryTotalCount})`}
            </button>
          </div>

          <ParallelDropZone
            open
            busy={busyZip}
            onPick={(f) => void pickZipFiles([f])}
            onPickMultiple={pickZipFiles}
            multiple
            accept=".zip"
            icon={<FileArchive className="size-4" />}
            title="Vehicle images (.zip)"
            prompt="Drop one or more .zip archives named by VIN or with VIN subfolders"
            hint="Multi-.zip · auto-matches Chassis / VIN (≤ 50 MB)"
            buttonLabel="Choose .zip(s)"
            replaceLabel="Add .zip"
            loaded={
              hasArchives
                ? {
                    name: plural(archives.length, ".zip archive"),
                    meta: `${allPreviewImages.length.toLocaleString()} images · ${matchedRows.length.toLocaleString()} order match${matchedRows.length === 1 ? "" : "es"}`,
                    onClear: clearArchives,
                    items: archives.map((z) => ({
                      name: z.name,
                      count: z.images.length,
                      onRemove: () => removeArchive(z.name),
                    })),
                  }
                : null
            }
          />
        </section>
      )}

      {problem && <UploadProblemCard problem={problem} onClose={() => setProblem(null)} />}

      {/* Staged .zip match summary strip — shown after .zip upload or vehicle_zip sync */}
      {hasArchives && (
        <section className={cn(cardSurface, "px-3.5 py-3 sm:px-4 hover:translate-y-0")}>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:flex sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-1.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[11px] font-medium tracking-wide text-ink-400 uppercase">Images</span>
                <span className="text-[17px] font-semibold text-ink-900 tabular-nums sm:text-[18px]">{allPreviewImages.length.toLocaleString()}</span>
              </div>
              <span className="hidden h-5 w-px bg-line sm:block" />
              <div className="flex items-center gap-1.5">
                <span className="size-2 shrink-0 rounded-full bg-sage-500" />
                <span className="text-[12px] text-ink-500">Matched orders</span>
                <span className="text-[15px] font-semibold text-sage-700 tabular-nums">{matchedRows.length.toLocaleString()}</span>
                <span className="text-[11px] text-ink-400 tabular-nums">({matchedImagesCount.toLocaleString()} photos)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-2 shrink-0 rounded-full bg-red-500" />
                <span className="text-[12px] text-ink-500">Unmatched ZIP</span>
                <span className="text-[15px] font-semibold text-red-600 tabular-nums">{unmatchedGroups.length.toLocaleString()}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-2 shrink-0 rounded-full bg-amber-400" />
                <span className="text-[12px] text-ink-500">Still missing</span>
                <span className="text-[15px] font-semibold text-amber-700 tabular-nums">{remainingMissingCount.toLocaleString()}</span>
                <span className="text-[11px] text-ink-400 tabular-nums">({pct(remainingMissingCount)})</span>
              </div>
            </div>

            {canUpload && (matchedRows.length > 0 || unmatchedGroups.length > 0) && (
              <div className="flex w-full shrink-0 sm:w-auto">
                <button
                  type="button"
                  disabled={committing}
                  onClick={() => setConfirmOpen(true)}
                  className={cn(buttonClasses("primary", "sm"), "h-9 w-full justify-center px-3.5 sm:h-8 sm:w-auto", committing && "pointer-events-none opacity-60")}
                >
                  <Images className="size-3.5" />
                  <span>{submitLabel}</span>
                </button>
              </div>
            )}
          </div>

          {totalOrders > 0 && (
            <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Order image coverage">
              {coveredPct > 0 && <div className="bg-sage-500 transition-all duration-300" style={{ width: `${coveredPct}%` }} title={`With images: ${coveredCount}`} />}
              {newlyMatchedPct > 0 && <div className="bg-sky-500 transition-all duration-300" style={{ width: `${newlyMatchedPct}%` }} title={`Newly matched in .zip: ${newlyMatchedMissingCount}`} />}
              {remainingMissingPct > 0 && <div className="bg-amber-400 transition-all duration-300" style={{ width: `${remainingMissingPct}%` }} title={`Still missing images: ${remainingMissingCount}`} />}
            </div>
          )}
        </section>
      )}

      {/* Unified Tabbed Workspace */}
      <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
        <div className="flex flex-col gap-2.5 border-b border-line bg-slate-50/70 px-3.5 py-2.5 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex max-w-full items-center gap-1 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0" role="tablist">
            {hasArchives && (
              <>
                <TabButton
                  active={activeTab === "matched"}
                  onClick={() => selectTab("matched")}
                  icon={<CheckCircle2 className="size-3.5 text-sage-600" />}
                  label="Matched to Orders"
                  count={matchedRows.length}
                  tone={matchedRows.length ? "success" : "neutral"}
                />
                <TabButton
                  active={activeTab === "unmatched"}
                  onClick={() => selectTab("unmatched")}
                  icon={<AlertTriangle className="size-3.5 text-red-600" />}
                  label="Unmatched ZIPs"
                  count={unmatchedGroups.length}
                  tone={unmatchedGroups.length ? "danger" : "neutral"}
                />
              </>
            )}
            <TabButton
              active={activeTab === "missing"}
              onClick={() => selectTab("missing")}
              icon={<ImageOff className="size-3.5 text-amber-600" />}
              label="Missing Images"
              count={missingOrders.length}
              tone={missingOrders.length ? "warning" : "success"}
            />
            {savedPending.length > 0 && (
              <TabButton
                active={activeTab === "queued"}
                onClick={() => selectTab("queued")}
                icon={<Clock className="size-3.5 text-sky-600" />}
                label="Saved Auto-Match"
                count={savedPending.length}
                tone="warning"
              />
            )}
          </div>

          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto lg:shrink-0">
            <TableSearch
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder="Filter by order, chassis, buyer…"
            />
            {activeTab === "missing" && filteredMissing.length > 0 && (
              <button
                type="button"
                onClick={() => downloadMissingImagesCsv(filteredMissing)}
                className={cn(buttonClasses("secondary", "sm"), "h-9 w-full shrink-0 justify-center sm:w-auto")}
              >
                <Download className="size-3.5" /> Export Missing ({filteredMissing.length.toLocaleString()})
              </button>
            )}
            {activeTab === "unmatched" && filteredUnmatched.length > 0 && (
              <button
                type="button"
                onClick={() => downloadUnmatchedZipCsv(filteredUnmatched)}
                className={cn(buttonClasses("secondary", "sm"), "h-9 w-full shrink-0 justify-center sm:w-auto")}
              >
                <Download className="size-3.5" /> Export Unmatched ({filteredUnmatched.length.toLocaleString()})
              </button>
            )}
          </div>
        </div>

        {/* Matched to Orders tab */}
        {activeTab === "matched" && hasArchives && (
          filteredMatched.length === 0 ? (
            <p className="px-6 py-8 text-center text-[13px] text-ink-400">
              {matchedRows.length === 0
                ? "None of the uploaded .zip image keys matched an order chassis number yet — check Unmatched ZIPs or Missing Images."
                : "No matched orders match your search."}
            </p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH className={COMPACT_TH}>Order</TH>
                  <TH className={COMPACT_TH}>Customer</TH>
                  <TH className={COMPACT_TH}>Vehicle</TH>
                  <TH className={COMPACT_TH}>Chassis / VIN</TH>
                  <TH className={COMPACT_TH}>Photos to Append</TH>
                  <TH className={COMPACT_TH} align="right" />
                </tr>
              </THead>
              <TBody>
                {filteredMatched.slice(sliceStart, sliceEnd).map((m) => (
                  <TR key={m.order.id}>
                    <TD className={cn(COMPACT_TD, "font-semibold whitespace-nowrap text-ink-800")}>{m.order.id}</TD>
                    <TD className={cn(COMPACT_TD, "sm:max-w-[200px] sm:truncate text-ink-700")}>{m.order.customer.name}</TD>
                    <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-700")}>{vehicleName(m.order)}</TD>
                    <TD className={cn(COMPACT_TD, "font-mono font-medium text-ink-800")}>{m.order.vehicle.vin}</TD>
                    <TD className={COMPACT_TD}>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex -space-x-1">
                          {m.images.slice(0, 3).map((img, i) => (
                            <img
                              key={`${img.path}-${i}`}
                              src={img.previewUrl}
                              alt={img.fileName}
                              className="h-6 w-8 rounded border border-white object-cover ring-1 ring-slate-200"
                            />
                          ))}
                        </div>
                        <Badge variant="success">
                          {m.existingCount > 0 ? `${m.existingCount} existing + ${m.images.length} new` : `+${plural(m.images.length, "photo")}`}
                        </Badge>
                        {m.sources.includes("vehicle_zip") && <Badge variant="info">vehicle_zip</Badge>}
                      </div>
                    </TD>
                    <TD className={COMPACT_TD} align="right">
                      <Link href={`/orders/${m.order.id}`} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-600 hover:text-brand-700">
                        Open <ArrowRight className="size-3.5" />
                      </Link>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )
        )}

        {/* Unmatched ZIPs tab */}
        {activeTab === "unmatched" && hasArchives && (
          filteredUnmatched.length === 0 ? (
            <p className="px-6 py-8 text-center text-[13px] text-ink-400">
              {unmatchedGroups.length === 0 ? "Every image group in your .zip archives matched an existing order." : "No unmatched ZIP groups match your search."}
            </p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH className={COMPACT_TH}>Chassis / Folder Key</TH>
                  <TH className={COMPACT_TH}>Images</TH>
                  <TH className={COMPACT_TH}>Archive</TH>
                  <TH className={COMPACT_TH}>Sample Files</TH>
                  <TH className={COMPACT_TH}>Status</TH>
                </tr>
              </THead>
              <TBody>
                {filteredUnmatched.slice(sliceStart, sliceEnd).map((group) => {
                  const archiveNames = Array.from(new Set(group.images.map((i) => i.archiveName).filter(Boolean)));
                  return (
                    <TR key={group.key}>
                      <TD className={cn(COMPACT_TD, "font-mono font-medium text-ink-800")}>{group.key}</TD>
                      <TD className={cn(COMPACT_TD, "tabular-nums")}>{plural(group.images.length, "file")}</TD>
                      <TD className={cn(COMPACT_TD, "sm:max-w-[180px] sm:truncate font-mono text-[11.5px] text-ink-600")}>{archiveNames.join(", ") || "—"}</TD>
                      <TD className={cn(COMPACT_TD, "sm:max-w-[260px] sm:truncate font-mono text-[11.5px] text-ink-500")}>
                        {group.images.slice(0, 3).map((i) => i.fileName).join(", ")}
                        {group.images.length > 3 ? ` +${group.images.length - 3} more` : ""}
                      </TD>
                      <TD className={COMPACT_TD}>
                        <Badge variant="danger">No matching order VIN</Badge>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )
        )}

        {/* Saved Auto-Match queue tab */}
        {activeTab === "queued" && (
          filteredQueued.length === 0 ? (
            <p className="px-6 py-8 text-center text-[13px] text-ink-400">
              {savedPending.length === 0
                ? "No queued vehicle images waiting for orders."
                : "No queued VINs match your search."}
            </p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH className={COMPACT_TH}>Chassis / VIN Key</TH>
                  <TH className={COMPACT_TH}>Photos</TH>
                  <TH className={COMPACT_TH}>Archive</TH>
                  <TH className={COMPACT_TH}>Saved by</TH>
                  <TH className={COMPACT_TH}>Status</TH>
                  {canDeleteQueued && <TH className={COMPACT_TH} align="right" />}
                </tr>
              </THead>
              <TBody>
                {filteredQueued.slice(sliceStart, sliceEnd).map((item) => (
                  <TR key={item.vin}>
                    <TD className={cn(COMPACT_TD, "font-mono font-medium text-ink-800")}>{item.vin}</TD>
                    <TD className={COMPACT_TD}>
                      <div className="flex items-center gap-2">
                        <div className="flex -space-x-1">
                          {item.images.slice(0, 3).map((img) => (
                            <img
                              key={img.id}
                              src={img.url}
                              alt={img.fileName ?? item.vin}
                              className="h-6 w-8 rounded border border-white object-cover ring-1 ring-slate-200"
                            />
                          ))}
                        </div>
                        <Badge variant="info">{plural(item.images.length, "photo")}</Badge>
                      </div>
                    </TD>
                    <TD className={cn(COMPACT_TD, "sm:max-w-[200px] sm:truncate font-mono text-[11.5px] text-ink-600")}>{item.archiveName || "—"}</TD>
                    <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-500")}>
                      {userName(db, item.uploadedBy)} · {relative(item.uploadedAt)}
                    </TD>
                    <TD className={COMPACT_TD}>
                      <Badge variant="warning">Auto-attaches when order created</Badge>
                    </TD>
                    {canDeleteQueued && (
                      <TD className={COMPACT_TD} align="right">
                        <Button
                          size="sm"
                          variant="ghost"
                          leftIcon={<Trash2 />}
                          aria-label={`Remove queued images for ${item.vin}`}
                          onClick={() => setDeletingQueuedVin(item.vin)}
                          className="text-red-600 hover:bg-red-50 hover:text-red-700"
                        >
                          Remove
                        </Button>
                      </TD>
                    )}
                  </TR>
                ))}
              </TBody>
            </Table>
          )
        )}

        {/* Missing Images tracker tab */}
        {activeTab === "missing" && (
          filteredMissing.length === 0 ? (
            <p className="px-6 py-8 text-center text-[13px] text-ink-400">
              {missingOrders.length === 0
                ? "All orders currently have vehicle images attached."
                : "No missing-image orders match your search."}
            </p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH className={COMPACT_TH}>Order</TH>
                  <TH className={COMPACT_TH}>Customer</TH>
                  <TH className={COMPACT_TH}>Vehicle</TH>
                  <TH className={COMPACT_TH}>Chassis / VIN</TH>
                  <TH className={COMPACT_TH}>Stage</TH>
                  <TH className={COMPACT_TH}>Image Status</TH>
                  <TH className={COMPACT_TH} align="right" />
                </tr>
              </THead>
              <TBody>
                {filteredMissing.slice(sliceStart, sliceEnd).map((o) => {
                  const stagedCount = matchedCountByOrderId.get(o.id) ?? 0;
                  return (
                    <TR key={o.id}>
                      <TD className={cn(COMPACT_TD, "font-semibold whitespace-nowrap text-ink-800")}>{o.id}</TD>
                      <TD className={cn(COMPACT_TD, "sm:max-w-[200px] sm:truncate text-ink-700")}>{o.customer.name}</TD>
                      <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-700")}>{vehicleName(o)}</TD>
                      <TD className={cn(COMPACT_TD, "font-mono font-medium text-ink-800")}>{o.vehicle.vin || "—"}</TD>
                      <TD className={COMPACT_TD}>
                        <StatusBadge order={o} />
                      </TD>
                      <TD className={COMPACT_TD}>
                        {stagedCount > 0 ? (
                          <Badge variant="info" icon={<Images />}>
                            Staged (+{plural(stagedCount, "photo")})
                          </Badge>
                        ) : (
                          <Badge variant="warning" icon={<ImageOff />}>
                            Missing images
                          </Badge>
                        )}
                      </TD>
                      <TD className={COMPACT_TD} align="right">
                        <div className="flex items-center justify-end gap-2">
                          <Link href={`/orders/${o.id}`} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-600 hover:text-brand-700">
                            Open <ArrowRight className="size-3.5" />
                          </Link>
                          {canDeleteOrder && (
                            <Button
                              size="sm"
                              variant="ghost"
                              leftIcon={<Trash2 />}
                              aria-label={`Delete order ${o.id}`}
                              onClick={() => setDeletingOrder(o)}
                              className="text-red-600 hover:bg-red-50 hover:text-red-700"
                            >
                              Delete
                            </Button>
                          )}
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )
        )}

        {activeTotal > 0 && (
          <Pagination
            page={safePage}
            pageSize={pageSize}
            total={activeTotal}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            pageSizeOptions={[25, 50, 100]}
            itemLabel={activeTab === "unmatched" ? "groups" : activeTab === "queued" ? "VINs" : "orders"}
            className="px-4 py-2.5 sm:px-4"
          />
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => !committing && setConfirmOpen(false)}
        onYes={() => {
          void commitAttach();
        }}
        loading={committing}
        icon={<ClipboardCheck />}
        tone="brand"
        title={
          matchedRows.length > 0 && unmatchedGroups.length === 0
            ? `Attach ${plural(matchedImagesCount, "photo")} to ${plural(matchedRows.length, "order")}?`
            : matchedRows.length > 0
              ? `Submit ${plural(totalStagedPhotos, "photo")} (${matchedRows.length} matched · ${unmatchedGroups.length} queued)?`
              : `Save ${plural(unmatchedImagesCount, "photo")} to Auto-Match Queue?`
        }
        body={
          matchedRows.length > 0 && unmatchedGroups.length === 0
            ? "Matched vehicle photos will be added to each order's Vehicle gallery in Order Details. Any existing photos on those orders are preserved and newly matched photos are appended."
            : unmatchedGroups.length > 0 && matchedRows.length === 0
              ? "No uploaded .zip chassis matches an existing order yet. Saving these images stores them by Chassis / VIN so they automatically attach as soon as matching orders are uploaded via Bulk upload or Create order."
              : "Matched photos will attach immediately to existing orders, and remaining .zip chassis photos will be saved to the Auto-Match Queue for incoming orders."
        }
        to={matchedRows.length > 0 ? "Order Details & Auto-Match" : "Auto-Match Queue"}
        facts={[
          ...(matchedRows.length > 0
            ? [
                { label: "Orders matched now", value: plural(matchedRows.length, "order") },
                { label: "Photos to attach", value: plural(matchedImagesCount, "image") },
              ]
            : []),
          ...(unmatchedGroups.length > 0
            ? [
                { label: "Queued for future orders", value: plural(unmatchedGroups.length, "VIN") },
                { label: "Photos to save", value: plural(unmatchedImagesCount, "image") },
              ]
            : []),
          { label: "Archives loaded", value: plural(archives.length, ".zip archive") },
        ]}
        yesLabel={matchedRows.length > 0 ? "Submit images" : "Save for auto-match"}
      />

      {deletingQueuedVin && (
        <ConfirmDialog
          open
          onClose={() => setDeletingQueuedVin(null)}
          onYes={() => {
            try {
              removePendingImageGroup({ id: user.id, role: user.role }, deletingQueuedVin);
              toast.success("Queued images removed", deletingQueuedVin);
              setDeletingQueuedVin(null);
            } catch (e) {
              toast.error("Couldn't remove images", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
            }
          }}
          icon={<Trash2 />}
          tone="danger"
          title={`Remove queued images for ${deletingQueuedVin}?`}
          body="These saved photos will be cleared and will no longer auto-attach when an order with this VIN arrives."
          facts={[{ label: "Chassis / VIN", value: deletingQueuedVin, mono: true }]}
          yesLabel="Remove images"
        />
      )}

      {deletingOrder && (
        <ConfirmDialog
          open
          onClose={() => setDeletingOrder(null)}
          onYes={() => {
            try {
              removeOrder({ id: user.id, role: user.role }, deletingOrder.id);
              toast.success("Order deleted", `${deletingOrder.id} · ${vehicleName(deletingOrder)}`);
              setDeletingOrder(null);
            } catch (e) {
              toast.error("Couldn't delete order", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
            }
          }}
          icon={<Trash2 />}
          tone="danger"
          title={`Delete order ${deletingOrder.id}?`}
          body="This permanently removes the order and its linked exceptions, approvals, billing records and notifications."
          facts={[
            { label: "Order", value: deletingOrder.id, mono: true },
            { label: "Customer", value: deletingOrder.customer.name },
            { label: "Vehicle", value: `${vehicleName(deletingOrder)} · ${deletingOrder.vehicle.vin}` },
            { label: "Stage", value: statusOf(deletingOrder).label },
          ]}
          yesLabel="Delete order"
        />
      )}
    </div>
  );
}
