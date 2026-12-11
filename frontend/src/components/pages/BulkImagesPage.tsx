/* eslint-disable @next/next/no-img-element -- vehicle photos are stored as data URLs */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Eye, FileArchive, FileSpreadsheet, FolderSync, ImageOff, Images, ListChecks, Loader2, Trash2, TriangleAlert } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { PhotoLightbox, type LightboxPhoto } from "@/components/domain/PhotoLightbox";
import { BackLink } from "@/components/layout/BackLink";
import { TableSearch } from "@/components/layout/PageSection";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { useWorkspace } from "@/hooks/useWorkspace";
import { can, PermissionError } from "@/domain/permissions";
import { userName } from "@/domain/selectors";
import { WorkflowError } from "@/domain/workflow";
import { chassisFromZipName, failedZipEntry, photoLogRows, photoReason, photoTitle, photoUrl } from "@/domain/vehiclePhotos";
import { clearImageUploads, recordImageUploadBatch, runAttachZipPhotos } from "@/store/db";
import { extractZipImages, syncPublicVehicleZips, toVehicleImages, type ZipReadResult } from "@/lib/zipImages";
import { dateTime, plural } from "@/lib/format";
import type { UploadedZip, VehicleImage } from "@/types/domain";
import { NoAccess } from "./NoAccess";
import { ParallelDropZone, UploadProblemCard, type UploadProblem } from "./ImportOrdersPage";

/** One zip per vehicle, named by its chassis — up to five at a time. */
const MAX_ZIPS = 5;
const MAX_ZIP_BYTES = 50 * 1024 * 1024;
/** The progress card clears itself this long after the last zip finishes. */
const HIDE_AFTER_MS = 6000;

type ZipState = "waiting" | "opening" | "reading" | "done" | "empty" | "failed";
type ZipProgress = { name: string; chassis: string; state: ZipState; found: number; processed: number; added: number; note?: string };
/** A zip to work through, however it got here: dropped in, or found in the library. */
type ZipJob = { name: string; read: () => Promise<ZipReadResult> };

/** Search ignores punctuation, and every word typed has to be in the row somewhere. */
const searchWords = (raw: string) =>
  raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter(Boolean);

const matchesWords = (haystack: string, words: string[]) => {
  if (!words.length) return true;
  const flat = haystack.toLowerCase().replace(/[^a-z0-9]+/g, " ");
  return words.every((w) => flat.includes(w));
};

/** "a.zip, b.zip, c.zip and 4 more" — enough to see what went wrong without a wall of names. */
const listNames = (names: string[]) => {
  const head = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${head} and ${names.length - 3} more` : head;
};

const zipPercent = (z: ZipProgress) => {
  if (z.state === "done" || z.state === "empty" || z.state === "failed") return 100;
  if (z.state === "waiting") return 0;
  if (!z.found) return 8;
  return Math.max(8, Math.round((z.processed / z.found) * 100));
};

const ZIP_LABEL: Record<ZipState, string> = {
  waiting: "Waiting",
  opening: "Opening…",
  reading: "Reading",
  done: "Done",
  empty: "No photos",
  failed: "Couldn't open",
};

/**
 * Bulk upload images (`/[portal]/orders/images`).
 *
 * Drop up to five zips, each named after the chassis it belongs to. They are opened one at a
 * time: the photos inside are shrunk, stored under a hash of their own contents so the same
 * picture is never saved twice, and attached to the order carrying that chassis — or held
 * until one arrives. Every photo that goes through lands in the upload logs underneath.
 */
export function BulkImagesPage() {
  const { db, user } = useWorkspace();

  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ZipProgress[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [libraryCount, setLibraryCount] = useState(0);
  const [problem, setProblem] = useState<UploadProblem | null>(null);
  const [clearingLog, setClearingLog] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [viewing, setViewing] = useState<number | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    void syncPublicVehicleZips()
      .then((res) => {
        if (!cancelled) setLibraryCount(res.totalCount);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => () => void (hideTimer.current && clearTimeout(hideTimer.current)), []);

  // Every photo ever uploaded, with its standing worked out from the workspace as it is now.
  const logRows = useMemo(() => {
    if (!db) return [];
    return photoLogRows(db).map((r) => {
      const reason = photoReason(db, r.chassis, r.existed);
      return { ...r, reason: reason.text, orderId: reason.orderId, url: photoUrl(db, r.chassis, r.hash), uploader: userName(db, r.by) };
    });
  }, [db]);

  const words = useMemo(() => searchWords(search), [search]);
  const filteredLog = useMemo(
    () => logRows.filter((r) => matchesWords([photoTitle(r.fileName), r.chassis, r.zipName, r.uploader, dateTime(r.at), r.reason].join(" "), words)),
    [logRows, words],
  );

  const lightboxPhotos: LightboxPhoto[] = useMemo(
    () =>
      filteredLog
        .filter((r) => !!r.url)
        .map((r) => ({ id: `${r.batchId}-${r.hash}`, url: r.url!, title: photoTitle(r.fileName), caption: `${r.chassis} · ${r.reason}` })),
    [filteredLog],
  );

  const actor = user ? { id: user.id, role: user.role } : null;

  function update(i: number, patch: Partial<ZipProgress>) {
    setProgress((prev) => prev.map((z, idx) => (idx === i ? { ...z, ...patch } : z)));
  }

  async function runBatch(jobs: ZipJob[]) {
    if (!actor || running || !jobs.length) return;
    if (hideTimer.current) clearTimeout(hideTimer.current);
    setProblem(null);
    setRunning(true);
    setProgress(jobs.map((j) => ({ name: j.name, chassis: chassisFromZipName(j.name), state: "waiting", found: 0, processed: 0, added: 0 })));

    const startedAt = new Date().toISOString();
    const zips: UploadedZip[] = [];
    let added = 0;
    let empty = 0;

    // One zip at a time, in the order they were given, so progress means something.
    for (let i = 0; i < jobs.length; i++) {
      const job = jobs[i];
      const chassis = chassisFromZipName(job.name);
      update(i, { state: "opening" });
      try {
        const { images: entries, ignored } = await job.read();
        update(i, { state: "reading", found: entries.length });

        if (!entries.length) {
          zips.push({ name: job.name, chassis, result: "empty", photos: 0, added: 0, ignored, images: [] });
          empty += 1;
          update(i, { state: "empty", note: ignored ? `${plural(ignored, "file")} inside, none a photo` : "Nothing inside" });
          continue;
        }

        // Shrink and hash one at a time so the count on screen keeps up.
        const photos: VehicleImage[] = [];
        for (const entry of entries) {
          const [image] = await toVehicleImages([entry]);
          photos.push(image);
          update(i, { processed: photos.length });
        }

        const result = runAttachZipPhotos(actor, { name: job.name, chassis, images: photos, ignored });
        zips.push(result);
        added += result.added;
        update(i, {
          state: "done",
          added: result.added,
          note: result.orderId ? `${plural(result.added, "photo")} to ${result.orderId}` : `${plural(result.added, "photo")} saved until its order arrives`,
        });
      } catch {
        const entry = failedZipEntry(job.name, "We couldn't open it. Password-protected zips and compression other than Store or Deflate aren't supported.");
        zips.push(entry);
        update(i, { state: "failed", note: entry.reason });
      }
    }

    try {
      recordImageUploadBatch(actor, { startedAt, zips });
    } catch {
      // The photos are already saved; a log failure must not lose them.
    }

    setRunning(false);
    setPage(1);
    toast.success("Upload complete", `${plural(added, "photo")}${empty ? ` · ${plural(empty, "zip")} with no photos` : ""}`);
    hideTimer.current = setTimeout(() => setProgress([]), HIDE_AFTER_MS);
  }

  function pickZipFiles(files: File[]) {
    if (running) {
      toast.info("One batch at a time", "Wait for the zips already going through to finish.");
      return;
    }
    setProblem(null);
    const label = `${plural(files.length, "file")} selected`;

    const notZip = files.filter((f) => !/\.zip$/i.test(f.name));
    if (notZip.length) {
      setProblem({ fileName: label, message: `Only .zip files can be uploaded, so none of this selection was read. Leave out: ${listNames(notZip.map((f) => f.name))}.`, missing: [] });
      return;
    }
    if (files.length > MAX_ZIPS) {
      setProblem({ fileName: label, message: `Up to ${MAX_ZIPS} zips at a time, so none of this selection was read. Selected: ${listNames(files.map((f) => f.name))}.`, missing: [] });
      return;
    }
    const tooBig = files.filter((f) => f.size > MAX_ZIP_BYTES);
    if (tooBig.length) {
      setProblem({ fileName: label, message: `Each zip must be 50 MB or smaller, so none of this selection was read. Too large: ${listNames(tooBig.map((f) => f.name))}.`, missing: [] });
      return;
    }

    void runBatch(files.map((f) => ({ name: f.name, read: () => extractZipImages(f) })));
  }

  async function syncFromLibrary() {
    if (running) {
      toast.info("One batch at a time", "Wait for the zips already going through to finish.");
      return;
    }
    setProblem(null);
    setSyncing(true);
    try {
      const vins = new Set((db?.orders ?? []).map((o) => o.vehicle.vin.trim().toUpperCase()).filter(Boolean));
      const res = await syncPublicVehicleZips(vins.size > 0 ? vins : undefined);
      setLibraryCount(res.totalCount);
      if (res.archives.length === 0) {
        toast.info("Nothing to bring in", res.totalCount === 0 ? "The vehicle_zip folder is empty." : `Checked ${plural(res.totalCount, "zip")} against this workspace.`);
        return;
      }
      void runBatch(res.archives.map((a) => ({ name: a.name, read: async () => ({ images: a.images, ignored: 0 }) })));
    } catch {
      setProblem({ fileName: "vehicle_zip", message: "We couldn't read the vehicle_zip folder.", missing: [] });
    } finally {
      setSyncing(false);
    }
  }

  if (!db || !user) return null;
  if (user.role === "customer" || !can(user.role, "orders.view")) return <NoAccess />;

  const canUpload = can(user.role, "orders.import");
  const hasLog = logRows.length > 0;
  const safePage = Math.min(page, Math.max(1, Math.ceil(filteredLog.length / pageSize)));
  const sliceStart = (safePage - 1) * pageSize;
  const sliceEnd = sliceStart + pageSize;
  const overall = progress.length ? Math.round(progress.reduce((sum, z) => sum + zipPercent(z), 0) / progress.length) : 0;

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <BackLink href="/orders" className="mb-0 h-8 pr-3 pl-2.5 text-[12.5px]">
            Orders
          </BackLink>
          <h2 className="min-w-0 text-[18px] leading-tight font-semibold tracking-[-0.02em] text-ink-900 sm:text-[21px]">Bulk upload images</h2>
        </div>
        {canUpload && (
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto *:flex-1 *:justify-center sm:*:flex-initial">
            <Link href="/orders/import" className={buttonClasses("secondary", "sm")}>
              <FileSpreadsheet className="size-3.5" /> Upload vehicle bulk data file
            </Link>
          </div>
        )}
      </div>

      {/* Drop zone */}
      {canUpload && (
        <section className={cn(cardSurface, "p-3 hover:translate-y-0")}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
            <p className="text-[12px] text-ink-500">
              One zip per vehicle, named after its chassis no. Photos attach to its order, or wait for one.
            </p>
            <button
              type="button"
              disabled={syncing || running}
              onClick={() => void syncFromLibrary()}
              title="Bring in the zips sitting in the vehicle_zip folder"
              className={cn(buttonClasses("secondary", "sm"), "h-7 shrink-0 px-2.5 text-[12px]", (syncing || running) && "opacity-60")}
            >
              <FolderSync className={cn("size-3.5", syncing && "animate-spin")} />
              {syncing ? "Checking…" : `From vehicle_zip (${libraryCount})`}
            </button>
          </div>

          <ParallelDropZone
            open
            busy={running}
            onPick={(f) => pickZipFiles([f])}
            onPickMultiple={pickZipFiles}
            multiple
            accept=".zip"
            icon={<FileArchive className="size-4" />}
            title="Vehicle photos (.zip)"
            prompt={running ? "A batch is already going through" : `Drop up to ${MAX_ZIPS} zips here — e.g. ZE1-091805.zip`}
            hint={`.zip only · up to ${MAX_ZIPS} at a time (≤ 50 MB each)`}
            buttonLabel="Choose zips"
            loaded={null}
          />
        </section>
      )}

      {problem && <UploadProblemCard problem={problem} onClose={() => setProblem(null)} />}

      {/* How the batch is getting on. Clears itself six seconds after the last zip. */}
      {progress.length > 0 && (
        <section className={cn(cardSurface, "px-3.5 py-3 sm:px-4 hover:translate-y-0")}>
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {running ? <Loader2 className="size-4 animate-spin text-brand-600" /> : <CheckCircle2 className="size-4 text-sage-600" />}
              <p className="text-[13.5px] font-semibold text-ink-900">{running ? `Working through ${plural(progress.length, "zip")}` : "Upload complete"}</p>
            </div>
            <span className="text-[13px] font-semibold text-ink-700 tabular-nums">{overall}%</span>
          </div>
          <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className={cn("h-full transition-all duration-300", running ? "bg-brand-500" : "bg-sage-500")} style={{ width: `${overall}%` }} />
          </div>
          <ul className="space-y-2">
            {progress.map((z) => (
              <li key={z.name}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <span className="min-w-0 truncate font-mono text-[11.5px] font-medium text-ink-800 sm:text-[12px]">{z.name}</span>
                  <span
                    className={cn(
                      "shrink-0 text-[11.5px] tabular-nums",
                      z.state === "failed" ? "text-red-600" : z.state === "empty" ? "text-amber-700" : z.state === "done" ? "text-sage-700" : "text-ink-500",
                    )}
                  >
                    {z.state === "reading" && z.found ? `${z.processed} of ${z.found} photos` : ZIP_LABEL[z.state]}
                  </span>
                </div>
                <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={cn(
                      "h-full transition-all duration-300",
                      z.state === "failed" ? "bg-red-500" : z.state === "empty" ? "bg-amber-400" : z.state === "done" ? "bg-sage-500" : "bg-brand-500",
                    )}
                    style={{ width: `${zipPercent(z)}%` }}
                  />
                </div>
                {z.note && <p className={cn("mt-0.5 text-[11.5px]", z.state === "failed" ? "text-red-600" : "text-ink-400")}>{z.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Upload logs — one row per photo, newest first. Nothing uploaded yet means no card. */}
      {hasLog && (
        <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
          <div className="flex flex-col gap-2.5 border-b border-line bg-slate-50/70 px-3.5 py-2.5 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-2">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-white text-ink-500 ring-1 ring-slate-200 ring-inset">
                <ListChecks className="size-3.5" />
              </span>
              <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-ink-900">Upload logs</h3>
              <Badge variant="neutral">{logRows.length.toLocaleString()}</Badge>
            </div>

            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto lg:shrink-0">
              <TableSearch
                value={search}
                onChange={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                placeholder="Search photo, chassis, who, when, reason…"
              />
              {canUpload && (
                <button
                  type="button"
                  onClick={() => setClearingLog(true)}
                  className={cn(buttonClasses("secondary", "sm"), "h-9 w-full shrink-0 justify-center text-red-600 hover:border-red-200 hover:bg-red-50/70 hover:text-red-700 sm:w-auto")}
                >
                  <Trash2 className="size-3.5" /> Clear logs
                </button>
              )}
            </div>
          </div>

          {filteredLog.length === 0 ? (
            <p className="px-6 py-8 text-center text-[13px] text-ink-400">No photos match this search.</p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH className="hidden sm:table-cell sm:h-9 sm:w-14 sm:px-3 sm:py-2 sm:text-[11px] sm:first:pl-5">Sr. no.</TH>
                  <TH className="sm:h-9 sm:px-3 sm:py-2 sm:text-[11px]">Image name</TH>
                  <TH className="sm:h-9 sm:px-3 sm:py-2 sm:text-[11px]">Uploaded by</TH>
                  <TH className="sm:h-9 sm:px-3 sm:py-2 sm:text-[11px]">Uploaded at</TH>
                  <TH className="sm:h-9 sm:px-3 sm:py-2 sm:text-[11px]">Reason</TH>
                  <TH className="sm:h-9 sm:w-28 sm:px-3 sm:py-2 sm:text-[11px] sm:last:pr-5" align="right">
                    View image
                  </TH>
                </tr>
              </THead>
              <TBody>
                {filteredLog.slice(sliceStart, sliceEnd).map((r, i) => {
                  const srNo = sliceStart + i + 1;
                  const viewIndex = lightboxPhotos.findIndex((p) => p.id === `${r.batchId}-${r.hash}`);
                  const title = photoTitle(r.fileName);
                  return (
                    <TR key={`${r.batchId}-${r.hash}-${srNo}`}>
                      <TD className="hidden text-[12.5px] font-medium text-ink-400 tabular-nums sm:table-cell sm:w-14 sm:px-3 sm:py-2.5 sm:first:pl-5">{srNo}</TD>

                      <TD className="sm:px-3 sm:py-2.5">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {r.url ? (
                            <button
                              type="button"
                              onClick={() => viewIndex >= 0 && setViewing(viewIndex)}
                              aria-label={`Open ${title}`}
                              className="group relative h-8 w-11 shrink-0 overflow-hidden rounded-md bg-slate-100 ring-1 ring-slate-200 transition-all hover:ring-2 hover:ring-brand-500/40 focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:outline-none"
                            >
                              <img src={r.url} alt={title} loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
                            </button>
                          ) : (
                            <span className="flex h-8 w-11 shrink-0 items-center justify-center rounded-md bg-slate-50 text-ink-300 ring-1 ring-slate-200 ring-inset">
                              <ImageOff className="size-3.5" />
                            </span>
                          )}
                          <div className="min-w-0">
                            <p className="truncate text-[13px] font-semibold text-ink-900">{title}</p>
                            <p className="truncate font-mono text-[11.5px] text-ink-400">{r.chassis}</p>
                          </div>
                        </div>
                      </TD>

                      <TD className="whitespace-nowrap text-[12.5px] text-ink-700 sm:px-3 sm:py-2.5">{r.uploader}</TD>
                      <TD className="whitespace-nowrap text-[12.5px] text-ink-500 sm:px-3 sm:py-2.5">{dateTime(r.at)}</TD>

                      <TD className="sm:px-3 sm:py-2.5">
                        {r.orderId ? (
                          <Link href={`/orders/${r.orderId}`} className="text-[12.5px] font-medium text-brand-600 hover:text-brand-700">
                            {r.reason}
                          </Link>
                        ) : (
                          <span className="text-[12.5px] text-ink-700">{r.reason}</span>
                        )}
                        <p className="truncate font-mono text-[11px] break-all text-ink-400 max-sm:whitespace-normal">{r.zipName}</p>
                      </TD>

                      <TD className="sm:w-28 sm:px-3 sm:py-2.5 sm:last:pr-5" align="right">
                        {viewIndex >= 0 ? (
                          <button
                            type="button"
                            onClick={() => setViewing(viewIndex)}
                            className={cn(buttonClasses("secondary", "sm"), "h-8 px-3 text-[12.5px]")}
                            aria-label={`View ${title}`}
                          >
                            <Eye className="size-3.5" /> View
                          </button>
                        ) : (
                          <span className="text-[11.5px] text-ink-400">Not kept</span>
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}

          {filteredLog.length > 0 && (
            <Pagination
              page={safePage}
              pageSize={pageSize}
              total={filteredLog.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              pageSizeOptions={[10, 25, 50, 100]}
              itemLabel="photos"
              className="px-4 py-2.5 sm:px-5"
            />
          )}
        </section>
      )}

      <PhotoLightbox photos={lightboxPhotos} index={viewing} onIndex={setViewing} onClose={() => setViewing(null)} />

      {clearingLog && (
        <ConfirmDialog
          open
          onClose={() => setClearingLog(false)}
          onYes={() => {
            try {
              clearImageUploads({ id: user.id, role: user.role });
              toast.success("Upload logs cleared", "The photos themselves are untouched.");
              setClearingLog(false);
              setPage(1);
            } catch (e) {
              toast.error("Couldn't clear the logs", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
            }
          }}
          icon={<TriangleAlert />}
          tone="danger"
          title="Clear the upload logs?"
          body="This removes the record of who uploaded what and when. Photos already on orders, and photos waiting for an order, stay exactly where they are."
          facts={[
            { label: "Photos listed", value: plural(logRows.length, "photo") },
            { label: "Photos removed", value: "None" },
          ]}
          yesLabel="Clear logs"
        />
      )}

      {!canUpload && (
        <p className="flex items-center gap-2 px-1 text-[12px] text-ink-400">
          <Images className="size-3.5" /> Uploading photos is an employee job — you can see what has gone through.
        </p>
      )}
    </div>
  );
}
