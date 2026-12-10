"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { readSheet } from "read-excel-file/browser";
import { AlertTriangle, ArrowRight, CheckCircle2, CircleCheck, ClipboardCheck, Download, FileArchive, FileSpreadsheet, FileUp, FileX2, FolderSync, History, Images, Lock, RotateCcw, Trash2, X } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { FilePickButton } from "@/components/domain/FilePickButton";
import { columnOf, CSV_COLUMNS, csvTemplate, parseCsv, parseImportRows, type ParsedImportRow } from "@/domain/imports";
import { extractZipImages, matchZipImagesToVins, syncPublicVehicleZips, toVehicleImages, type ZipImageEntry, type ZipUnmatchedGroup } from "@/lib/zipImages";
import { WorkflowError } from "@/domain/workflow";
import { StatusBadge } from "@/components/domain/badges";
import { PermissionError } from "@/domain/permissions";
import { clearImportHistory, runStagedImport } from "@/store/db";
import type { SessionUser } from "@/types/auth";
import type { Database, ImportBatch, ImportRow, Order } from "@/types/domain";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { FixImportRowModal } from "@/components/domain/ImportRowsPanel";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { can } from "@/domain/permissions";
import { BackLink } from "@/components/layout/BackLink";
import { TableSearch } from "@/components/layout/PageSection";
import { EmptyState } from "@/components/ui/EmptyState";
import { NoAccess } from "./NoAccess";
import { dateTime, plural, relative } from "@/lib/format";
import { userName, vehicleName } from "@/domain/selectors";

export function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([csvTemplate()], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "autohub-order-template.csv";
  a.click();
  URL.revokeObjectURL(url);
}

function downloadCsvFile(fileName: string, rows: string[][]) {
  const esc = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const body = rows.map((r) => r.map(esc).join(",")).join("\n") + "\n";
  const url = URL.createObjectURL(new Blob([body], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadFlaggedDataCsv(sourceName: string, flagged: { row: ParsedImportRow; reasons: string[] }[]) {
  const base = sourceName.replace(/\.[^.]+$/, "");
  const header = ["ROW", "FLAGGED REASONS", ...CSV_COLUMNS.map(columnOf)];
  const lines = flagged.map(({ row, reasons }) => [
    String(row.rowNo),
    reasons.join(" | "),
    ...CSV_COLUMNS.map((c) => row.data[c.key] ?? ""),
  ]);
  downloadCsvFile(`${base}-flagged-rows.csv`, [header, ...lines]);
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


/** Reads a picked CSV and runs the import; keeps the batch for the results view. */
/** Why a whole file was refused (nothing imported), shown under the drop zone. */
export type UploadProblem = { fileName: string; message: string; missing: string[] };

const MAX_DATA_BYTES = 2 * 1024 * 1024;
const MAX_ZIP_BYTES = 50 * 1024 * 1024;

async function parseDataFile(file: File): Promise<string[][]> {
  if (/\.xlsx$/i.test(file.name)) {
    const sheet = await readSheet(file);
    return sheet.map((row) =>
      row.map((cell) => {
        if (cell === null || cell === undefined) return "";
        if (cell instanceof Date) return cell.toISOString().slice(0, 10);
        return String(cell);
      }),
    );
  }
  if (/\.xls$/i.test(file.name)) {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
    const first = wb.SheetNames[0];
    if (!first) return [];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[first], { header: 1, defval: "" });
    return rows.map((row) =>
      row.map((cell) => {
        if (cell === null || cell === undefined) return "";
        if (cell instanceof Date) return cell.toISOString().slice(0, 10);
        return String(cell);
      }),
    );
  }
  return parseCsv(await file.text());
}

/**
 * Parallel bulk upload: accepts a vehicle data file (.xls, .xlsx, .csv, .tsv) alongside
 * auto-synced archives from public/vehicle_zip/ and optional extra .zip uploads.
 * Cross-matches chassis numbers without silent overrides and never sends flagged rows to Price & PO.
 */
export function useParallelBulkUpload(db: Database, user: SessionUser) {
  const router = usePortalRouter();
  const [busyData, setBusyData] = useState(false);
  const [busyZip, setBusyZip] = useState(false);
  const [syncingLibrary, setSyncingLibrary] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [problem, setProblem] = useState<UploadProblem | null>(null);
  const [dataFile, setDataFile] = useState<{ name: string; rows: ParsedImportRow[] } | null>(null);
  const [zipFiles, setZipFiles] = useState<{ name: string; images: ZipImageEntry[] }[]>([]);
  const [libraryTotalCount, setLibraryTotalCount] = useState(0);
  const [libraryArchives, setLibraryArchives] = useState<{ name: string; images: ZipImageEntry[] }[]>([]);

  async function refreshLibrary(rows?: ParsedImportRow[]) {
    setSyncingLibrary(true);
    try {
      const targetRows = rows ?? dataFile?.rows;
      const vins = targetRows ? new Set(targetRows.map((r) => r.vin).filter(Boolean)) : undefined;
      const res = await syncPublicVehicleZips(vins);
      setLibraryTotalCount(res.totalCount);
      setLibraryArchives(res.archives);
      return res;
    } catch {
      return null;
    } finally {
      setSyncingLibrary(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    void syncPublicVehicleZips()
      .then((res) => {
        if (cancelled) return;
        setLibraryTotalCount(res.totalCount);
        setLibraryArchives(res.archives);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  async function pickDataFile(file: File) {
    setProblem(null);
    if (!/\.(xlsx|xls|csv|tsv)$/i.test(file.name)) {
      setDataFile(null);
      setLibraryArchives([]);
      setProblem({ fileName: file.name, message: "Only .xls, .xlsx, .csv, or .tsv files can be uploaded.", missing: [] });
      return;
    }
    if (file.size > MAX_DATA_BYTES) {
      setDataFile(null);
      setLibraryArchives([]);
      setProblem({ fileName: file.name, message: "The data file is larger than 2 MB. Split it into smaller files.", missing: [] });
      return;
    }
    setBusyData(true);
    try {
      const rawRows = await parseDataFile(file);
      const parsed = parseImportRows(db, { id: user.id, role: user.role }, rawRows);
      setDataFile({ name: file.name, rows: parsed });
      await refreshLibrary(parsed);
    } catch (e) {
      setDataFile(null);
      setLibraryArchives([]);
      const message = e instanceof WorkflowError || e instanceof PermissionError ? e.message : "The file couldn't be read.";
      const m = /^Missing columns: (.+?)\./.exec(message);
      setProblem(
        m
          ? { fileName: file.name, message: "Some required columns aren't in the file, so nothing was staged. Add these columns and upload it again.", missing: m[1].split(", ") }
          : { fileName: file.name, message, missing: [] },
      );
    } finally {
      setBusyData(false);
    }
  }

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
          return { name: file.name, images };
        }),
      );
      const empty = extracted.find((z) => z.images.length === 0);
      if (empty) {
        setProblem({ fileName: empty.name, message: "No supported image files (.jpg, .png, .webp, etc.) were found inside this .zip archive.", missing: [] });
        return;
      }
      setZipFiles((prev) => {
        const byName = new Map(prev.map((z) => [z.name, z]));
        for (const z of extracted) byName.set(z.name, z);
        return Array.from(byName.values());
      });
    } catch {
      setProblem({ fileName: valid[0].name, message: "One of the .zip archives couldn't be read. Ensure all files are valid, unencrypted .zip archives.", missing: [] });
    } finally {
      setBusyZip(false);
    }
  }

  const allZipImages = useMemo(() => zipFiles.flatMap((z) => z.images), [zipFiles]);
  const allLibraryImages = useMemo(() => libraryArchives.flatMap((z) => z.images), [libraryArchives]);

  const staged = useMemo(() => {
    if (!dataFile) return null;
    const hasManualZip = zipFiles.length > 0;
    const hasImageCheck = libraryTotalCount > 0 || hasManualZip;
    const knownVins = new Set(dataFile.rows.map((r) => r.vin).filter(Boolean));
    const libraryMatch = libraryArchives.length > 0 ? matchZipImagesToVins(allLibraryImages, knownVins) : null;
    const manualMatch = hasManualZip ? matchZipImagesToVins(allZipImages, knownVins) : null;

    const ready: { row: ParsedImportRow; images: ZipImageEntry[]; imageSource: "vehicle_zip" | "uploaded" | "none" }[] = [];
    const flagged: { row: ParsedImportRow; reasons: string[]; images: ZipImageEntry[] }[] = [];
    let matchedImagesCount = 0;

    for (const row of dataFile.rows) {
      const libImages = libraryMatch && row.vin ? (libraryMatch.matchedByVin.get(row.vin) ?? []) : [];
      const manImages = manualMatch && row.vin ? (manualMatch.matchedByVin.get(row.vin) ?? []) : [];
      const hasConflict = libImages.length > 0 && manImages.length > 0;
      const images = libImages.length > 0 ? libImages : manImages;
      const imageSource: "vehicle_zip" | "uploaded" | "none" = libImages.length > 0 ? "vehicle_zip" : manImages.length > 0 ? "uploaded" : "none";
      const missingImages = hasImageCheck && images.length === 0;

      if (row.valid && !missingImages && !hasConflict) {
        ready.push({ row, images, imageSource });
        matchedImagesCount += images.length;
      } else {
        const reasons = [
          ...row.errors,
          ...(hasConflict ? ["Conflicting images (vehicle_zip & uploaded .zip) — no override"] : []),
          ...(missingImages ? ["No matching vehicle images in vehicle_zip or .zip"] : []),
        ];
        flagged.push({ row, reasons, images });
      }
    }

    return {
      ready,
      flagged,
      unmatchedZip: manualMatch?.unmatchedGroups ?? [],
      totalImages: allLibraryImages.length + allZipImages.length,
      matchedImagesCount,
      matchedFromLibrary: libraryMatch ? libraryMatch.matchedByVin.size : 0,
    };
  }, [dataFile, zipFiles, allZipImages, libraryTotalCount, libraryArchives, allLibraryImages]);

  async function commit(sendFlaggedToExceptions: boolean) {
    if (!dataFile || !staged) return false;
    setCommitting(true);
    try {
      // Strictly send ONLY validated & matched ready rows to Price & PO; flagged rows NEVER go to Price & PO.
      const readyPayload = await Promise.all(
        staged.ready.map(async ({ row, images }) => ({
          rowNo: row.rowNo,
          data: row.data,
          images: images.length ? await toVehicleImages(images) : undefined,
        })),
      );
      const flaggedPayload = sendFlaggedToExceptions
        ? staged.flagged.map(({ row, reasons }) => ({
            rowNo: row.rowNo,
            data: row.data,
            errors: reasons,
          }))
        : [];
      const res = runStagedImport({ id: user.id, role: user.role }, dataFile.name, {
        ready: readyPayload,
        flagged: flaggedPayload,
      });
      if (res.batch.created > 0) {
        toast.success(
          "Sent to Price & PO",
          `${plural(res.batch.created, "order")} ready for pricing${res.batch.failed ? ` · ${plural(res.batch.failed, "row")} sent to exceptions` : ""}`,
        );
        router.push("/queue?group=po");
      } else {
        toast.success("Sent to Exceptions", `${plural(res.batch.failed, "row")} flagged for review`);
        router.push(`/orders/import/${res.batch.id}`);
      }
      return true;
    } catch (e) {
      const message = e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Failed to complete bulk upload.";
      setProblem({ fileName: dataFile.name, message, missing: [] });
      return false;
    } finally {
      setCommitting(false);
    }
  }

  return {
    busyData,
    busyZip,
    syncingLibrary,
    committing,
    problem,
    clearProblem: () => setProblem(null),
    dataFile,
    zipFiles,
    allZipImages,
    libraryTotalCount,
    staged,
    pickDataFile,
    pickZipFiles,
    refreshLibrary: () => refreshLibrary(),
    removeZipFile: (name: string) => setZipFiles((prev) => prev.filter((z) => z.name !== name)),
    clearDataFile: () => {
      setDataFile(null);
      setLibraryArchives([]);
    },
    clearZipFiles: () => setZipFiles([]),
    commit,
  };
}

/** A refused file: what was wrong, and the exact columns to add. */
export function UploadProblemCard({ problem, onClose }: { problem: UploadProblem; onClose: () => void }) {
  return (
    <section role="alert" className={cn(cardSurface, "border-red-200 hover:border-red-300")}>
      <div className="flex items-start gap-3 bg-red-50 px-5 py-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-600">
          <FileX2 className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold text-ink-900">File not imported</p>
          <p className="truncate font-mono text-[12px] text-ink-500">{problem.fileName}</p>
          <p className="mt-1.5 text-[13.5px] text-ink-700">{problem.message}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Dismiss" className="flex size-8 items-center justify-center rounded-lg text-ink-400 hover:bg-white hover:text-ink-700">
          <X className="size-4" />
        </button>
      </div>
      {problem.missing.length > 0 && (
        <div className="border-t border-red-100 px-5 py-4">
          <p className="text-overline mb-2">Missing columns · {problem.missing.length}</p>
          <div className="flex flex-wrap gap-1.5">
            {problem.missing.map((c) => (
              <span key={c} className="rounded-lg bg-red-50 px-2.5 py-1 font-mono text-[12px] font-medium text-red-700 ring-1 ring-red-100 ring-inset">
                {c}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** Earlier uploads, newest first, each opening its result page. */
export function RecentUploads({ db }: { db: Database }) {
  const batches = (db.imports ?? []).slice(0, 6);
  if (!batches.length) return null;
  const toFix = (id: string) => (db.importRows ?? []).filter((r) => r.batchId === id && r.status === "open").length;
  return (
    <section className={cn(cardSurface, "hover:translate-y-0")}>
      <div className="flex items-center gap-3 border-b border-line bg-slate-50/90 px-5 py-3.5">
        <History className="size-4 text-ink-400" />
        <h3 className="text-[14px] font-semibold text-ink-900">Recent uploads</h3>
      </div>
      <ul className="divide-y divide-line">
        {batches.map((b) => {
          const fix = toFix(b.id);
          return (
            <li key={b.id}>
              <Link href={`/orders/import/${b.id}`} className="group flex items-center gap-3 px-5 py-3 transition-colors hover:bg-slate-50/70">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-ink-500 ring-1 ring-slate-200 ring-inset">
                  <FileSpreadsheet className="size-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-ink-800 group-hover:text-brand-700">{b.fileName}</span>
                  <span className="block text-caption">
                    {userName(db, b.by)} · {relative(b.at)} · {plural(b.total, "row")}
                  </span>
                </span>
                <Badge variant="success">{b.created} created</Badge>
                {fix > 0 ? <Badge variant="danger">{fix} to fix</Badge> : <Badge variant="neutral">All clear</Badge>}
                <ArrowRight className="size-4 shrink-0 text-ink-300 transition-all group-hover:translate-x-0.5 group-hover:text-brand-600" />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

type DropZoneProps = {
  open: boolean;
  busy: boolean;
  onPick?: (file: File) => void;
  onPickMultiple?: (files: File[]) => void;
  multiple?: boolean;
  accept: string;
  title: string;
  prompt: string;
  hint: string;
  buttonLabel: string;
  replaceLabel?: string;
  icon: React.ReactNode;
  loaded?: { name: string; meta: string; onClear: () => void; items?: { name: string; count: number; onRemove: () => void }[] } | null;
  className?: string;
};

/** Compact horizontal drop bar: drag file(s) in, or choose from disk. */
function ParallelDropZone({ open, busy, onPick, onPickMultiple, multiple, accept, title, prompt, hint, buttonLabel, replaceLabel, icon, loaded, className }: DropZoneProps) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    if (!open) return;
    const stop = (e: DragEvent) => e.dataTransfer?.types.includes("Files") && e.preventDefault();
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, [open]);

  if (!open) return null;

  const hasFiles = (e: React.DragEvent) => e.dataTransfer.types.includes("Files");
  return (
    <div
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        depth.current += 1;
        setOver(true);
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = busy ? "none" : "copy";
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setOver(false);
        if (busy) return;
        const files = [...e.dataTransfer.files];
        if (!files.length) return;
        if (onPickMultiple) {
          onPickMultiple(files);
        } else if (onPick) {
          if (files.length > 1) toast.info("One file at a time", `Loading ${files[0].name}.`);
          onPick(files[0]);
        }
      }}
      className={cn(
        "relative flex flex-col justify-center rounded-xl border border-dashed px-4 py-3 transition-all duration-150",
        over
          ? "border-brand-400 bg-brand-50/60 shadow-[0_0_0_3px_rgb(229_39_26/0.08)]"
          : loaded
            ? "border-sage-300 bg-sage-50/40"
            : "border-slate-200 bg-slate-50/80 hover:border-slate-300",
        className,
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span
            className={cn(
              "pointer-events-none flex size-9 shrink-0 items-center justify-center rounded-lg bg-white ring-1 ring-slate-200 transition-transform duration-150",
              loaded ? "text-sage-600" : "text-brand-600",
              over && "scale-105",
            )}
          >
            {icon}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <p className="text-[13px] font-semibold text-ink-900">{title}</p>
              {!loaded && <span className="text-[11.5px] text-ink-400">{hint}</span>}
            </div>
            {loaded ? (
              <p className="truncate text-[12px] text-ink-600">
                <span className="font-mono font-medium text-ink-800">{loaded.name}</span>
                <span className="mx-1.5 text-ink-300">·</span>
                <span className="text-sage-700">{loaded.meta}</span>
              </p>
            ) : (
              <p className="truncate text-[12px] text-ink-500">{over ? "Drop file(s) here" : busy ? "Processing…" : prompt}</p>
            )}
          </div>
        </div>
        <div className={cn("flex w-full items-center gap-1.5 sm:w-auto sm:shrink-0", over && "pointer-events-none opacity-40")}>
          <FilePickButton
            onPick={onPick}
            onPickMultiple={onPickMultiple}
            multiple={multiple}
            accept={accept}
            className={cn(buttonClasses(loaded ? "secondary" : "primary", "sm"), "flex-1 justify-center sm:flex-initial", busy && "pointer-events-none opacity-60")}
          >
            <FileUp /> {busy ? "Processing…" : loaded ? (replaceLabel ?? "Replace") : buttonLabel}
          </FilePickButton>
          {loaded && (
            <button type="button" onClick={loaded.onClear} disabled={busy} title={loaded.items ? "Clear all" : "Remove"} aria-label={loaded.items ? "Clear all" : "Remove"} className={cn(buttonClasses("ghost", "sm"), "shrink-0 px-2.5")}>
              <Trash2 />
            </button>
          )}
        </div>
      </div>

      {loaded?.items && loaded.items.length > 0 && (
        <div className="mt-2.5 flex max-h-16 flex-wrap gap-1.5 overflow-y-auto border-t border-sage-200/70 pt-2">
          {loaded.items.map((item) => (
            <span
              key={item.name}
              className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 font-mono text-[11px] text-ink-700 ring-1 ring-slate-200"
            >
              <span className="max-w-[150px] truncate">{item.name}</span>
              <span className="text-ink-400">({item.count})</span>
              <button
                type="button"
                onClick={item.onRemove}
                aria-label={`Remove ${item.name}`}
                className="text-ink-400 hover:text-red-600"
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

type BulkTab = "ready" | "flagged" | "unmatched" | "recent";
const COMPACT_TH = "sm:h-9 sm:px-3 sm:py-2 sm:text-[11px] sm:first:pl-4 sm:last:pr-4";
const COMPACT_TD = "sm:px-3 sm:py-2 sm:first:pl-4 sm:last:pr-4";

function IssuesBreakdown({
  reasons,
  activeReason,
  onToggle,
}: {
  reasons: [string, number][];
  activeReason: string | null;
  onToggle: (reason: string) => void;
}) {
  if (!reasons.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] font-medium tracking-wide text-ink-400 uppercase">Issues:</span>
      {reasons.slice(0, 8).map(([reason, count]) => {
        const active = activeReason === reason;
        const isZipIssue = reason.includes(".zip");
        return (
          <button
            key={reason}
            type="button"
            onClick={() => onToggle(reason)}
            className={cn(
              "inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ring-1 transition-colors ring-inset",
              active
                ? "bg-ink-900 text-white ring-ink-900"
                : isZipIssue
                  ? "bg-amber-50 text-amber-800 ring-amber-200 hover:bg-amber-100"
                  : "bg-red-50 text-red-700 ring-red-200 hover:bg-red-100",
            )}
          >
            <span className="max-w-[200px] truncate sm:max-w-[240px]">{reason}</span>
            <span className={cn("shrink-0 tabular-nums", active ? "text-slate-300" : "opacity-75")}>{count.toLocaleString()}</span>
          </button>
        );
      })}
      {reasons.length > 8 && <span className="text-[11.5px] text-ink-400">+{reasons.length - 8} more</span>}
    </div>
  );
}

/** Bulk upload: compact high-volume workbench for data file (.xlsx, .csv, .tsv) + vehicle images .zip. */
export function BulkUpload({ db, user }: { db: Database; user: SessionUser }) {
  const {
    busyData,
    busyZip,
    syncingLibrary,
    committing,
    problem,
    clearProblem,
    dataFile,
    zipFiles,
    allZipImages,
    libraryTotalCount,
    staged,
    pickDataFile,
    pickZipFiles,
    refreshLibrary,
    removeZipFile,
    clearDataFile,
    clearZipFiles,
    commit,
  } = useParallelBulkUpload(db, user);

  const [sendFlagged, setSendFlagged] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearTarget, setClearTarget] = useState<{ batch?: ImportBatch } | null>(null);
  const [tabPick, setTabPick] = useState<BulkTab | null>(null);
  const [search, setSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const open = db.settings.integrations.file_import !== "disabled";
  const hasZip = zipFiles.length > 0;
  const hasAnyImages = hasZip || libraryTotalCount > 0;
  const recentBatches = useMemo(() => db.imports ?? [], [db.imports]);

  const readyCount = staged?.ready.length ?? 0;
  const flaggedCount = staged?.flagged.length ?? 0;
  const unmatchedZipCount = staged?.unmatchedZip.length ?? 0;
  const totalRows = dataFile?.rows.length ?? 0;

  // Breakdown of validation errors vs missing .zip images, plus sorted frequency pills.
  const breakdown = useMemo(() => {
    if (!staged) return { missingImagesOnly: 0, validationErrors: 0, reasons: [] as [string, number][] };
    let missingImagesOnly = 0;
    let validationErrors = 0;
    const counts = new Map<string, number>();
    for (const item of staged.flagged) {
      if (item.row.valid) missingImagesOnly += 1;
      else validationErrors += 1;
      for (const r of item.reasons) counts.set(r, (counts.get(r) ?? 0) + 1);
    }
    const reasons = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    return { missingImagesOnly, validationErrors, reasons };
  }, [staged]);

  const activeTab: BulkTab = useMemo(() => {
    if (tabPick === "recent") return "recent";
    if (!staged) return "recent";
    if (tabPick === "unmatched" && hasZip) return "unmatched";
    if (tabPick === "ready" || tabPick === "flagged") return tabPick;
    return readyCount > 0 ? "ready" : flaggedCount > 0 ? "flagged" : "ready";
  }, [tabPick, staged, hasZip, readyCount, flaggedCount]);

  function selectTab(next: BulkTab) {
    setTabPick(next);
    setPage(1);
    if (next !== "flagged") setReasonFilter(null);
  }

  function toggleReasonFilter(reason: string) {
    setReasonFilter((cur) => (cur === reason ? null : reason));
    setTabPick("flagged");
    setPage(1);
  }

  const term = search.trim().toLowerCase();

  const filteredReady = useMemo(() => {
    if (!staged) return [];
    if (!term) return staged.ready;
    return staged.ready.filter(({ row }) =>
      [String(row.rowNo), row.vin, row.data.customer_name, row.data.email, row.data.make, row.data.model, row.data.year, row.data.origin_port, row.data.destination_port].some((v) =>
        (v ?? "").toLowerCase().includes(term),
      ),
    );
  }, [staged, term]);

  const filteredFlagged = useMemo(() => {
    if (!staged) return [];
    return staged.flagged.filter(({ row, reasons }) => {
      if (reasonFilter && !reasons.includes(reasonFilter)) return false;
      if (!term) return true;
      return [String(row.rowNo), row.vin, row.data.customer_name, row.data.make, row.data.model, ...reasons].some((v) => (v ?? "").toLowerCase().includes(term));
    });
  }, [staged, reasonFilter, term]);

  const filteredUnmatched = useMemo(() => {
    if (!staged) return [];
    if (!term) return staged.unmatchedZip;
    return staged.unmatchedZip.filter(
      (g) => g.key.toLowerCase().includes(term) || g.images.some((i) => i.fileName.toLowerCase().includes(term) || i.archiveName.toLowerCase().includes(term)),
    );
  }, [staged, term]);

  const filteredRecent = useMemo(() => {
    if (!term) return recentBatches;
    return recentBatches.filter((b) => b.fileName.toLowerCase().includes(term) || userName(db, b.by).toLowerCase().includes(term));
  }, [recentBatches, term, db]);

  const activeTotal =
    activeTab === "ready"
      ? filteredReady.length
      : activeTab === "flagged"
        ? filteredFlagged.length
        : activeTab === "unmatched"
          ? filteredUnmatched.length
          : filteredRecent.length;

  const safePage = Math.min(page, Math.max(1, Math.ceil(activeTotal / pageSize)));
  const sliceStart = (safePage - 1) * pageSize;
  const sliceEnd = sliceStart + pageSize;

  const canCommit = !!staged && !committing && (readyCount > 0 || (sendFlagged && flaggedCount > 0));
  const commitLabel = committing
    ? "Sending…"
    : readyCount > 0 && sendFlagged && flaggedCount > 0
      ? `Send ${readyCount.toLocaleString()} to Price & PO & Flag ${flaggedCount.toLocaleString()}`
      : readyCount > 0
        ? `Send ${readyCount.toLocaleString()} to Price & PO`
        : `Send ${flaggedCount.toLocaleString()} to Exceptions`;

  const pct = (n: number) => (totalRows ? `${((n / totalRows) * 100).toFixed(totalRows >= 100 ? 1 : 0)}%` : "0%");
  const readyPct = totalRows ? (readyCount / totalRows) * 100 : 0;
  const missingImgPct = totalRows ? (breakdown.missingImagesOnly / totalRows) * 100 : 0;
  const invalidPct = totalRows ? (breakdown.validationErrors / totalRows) * 100 : 0;

  return (
    <div className="space-y-3">
      {/* Compact parallel upload strip */}
      <section className={cn(cardSurface, "p-3 hover:translate-y-0")}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <p className="text-[12px] text-ink-500">
            Auto-matches chassis numbers against <span className="font-mono text-[11.5px] text-ink-700">public/vehicle_zip</span> ({libraryTotalCount} archive{libraryTotalCount === 1 ? "" : "s"}). Drop extra <span className="font-mono text-[11.5px] text-ink-700">.zip</span> files anytime.
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={syncingLibrary}
              onClick={() => void refreshLibrary()}
              className={cn(buttonClasses("secondary", "sm"), "h-7 shrink-0 px-2.5 text-[12px]", syncingLibrary && "opacity-60")}
            >
              <FolderSync className={cn("size-3.5", syncingLibrary && "animate-spin")} />
              {syncingLibrary ? "Syncing…" : `Sync vehicle_zip (${libraryTotalCount})`}
            </button>
            <button type="button" onClick={downloadTemplate} className={cn(buttonClasses("ghost", "sm"), "h-7 shrink-0 px-2.5 text-[12px]")}>
              <Download className="size-3.5" /> Template .csv
            </button>
          </div>
        </div>
        {!open ? (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3">
            <Lock className="mt-0.5 size-4 shrink-0 text-amber-700" />
            <div>
              <p className="text-[13px] font-medium text-amber-900">Controlled file import is switched off</p>
              <p className="text-[12px] text-amber-800">An admin switched file intake off under Integrations.</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            <ParallelDropZone
              open={open}
              busy={busyData}
              onPick={pickDataFile}
              accept=".xls,.xlsx,.csv,.tsv"
              icon={<FileSpreadsheet className="size-4" />}
              title="Vehicle bulk data"
              prompt="Drop .xls, .xlsx, .csv, or .tsv here"
              hint=".xls · .xlsx · .csv · .tsv (≤ 2 MB)"
              buttonLabel="Choose file"
              loaded={dataFile ? { name: dataFile.name, meta: `${dataFile.rows.length.toLocaleString()} rows`, onClear: clearDataFile } : null}
            />
            <ParallelDropZone
              open={open}
              busy={busyZip}
              onPick={(f) => void pickZipFiles([f])}
              onPickMultiple={pickZipFiles}
              multiple
              accept=".zip"
              icon={<FileArchive className="size-4" />}
              title="Vehicle images (.zip)"
              prompt={libraryTotalCount > 0 ? `Synced ${libraryTotalCount} archive${libraryTotalCount === 1 ? "" : "s"} in vehicle_zip · drop extra .zip(s)` : "Drop one or more .zip archives"}
              hint="No override on conflict (≤ 50 MB)"
              buttonLabel="Choose .zip(s)"
              replaceLabel="Add .zip"
              loaded={
                hasZip
                  ? {
                      name: plural(zipFiles.length, ".zip archive"),
                      meta: `${allZipImages.length.toLocaleString()} images${staged ? ` · ${staged.matchedImagesCount.toLocaleString()} matched` : ""}`,
                      onClear: clearZipFiles,
                      items: zipFiles.map((z) => ({
                        name: z.name,
                        count: z.images.length,
                        onRemove: () => removeZipFile(z.name),
                      })),
                    }
                  : null
              }
            />
          </div>
        )}
      </section>

      {problem && <UploadProblemCard problem={problem} onClose={clearProblem} />}

      {hasZip && !dataFile && (
        <div className="flex items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-2.5 text-[13px] text-amber-900">
          <Images className="size-4 shrink-0 text-amber-700" />
          <span>
            <strong>{allZipImages.length.toLocaleString()} images</strong> extracted across <strong>{plural(zipFiles.length, ".zip archive")}</strong>. Drop your data file on the left to cross-match chassis numbers.
          </span>
        </div>
      )}

      {/* High-volume summary & visual distribution bar */}
      {staged && dataFile && (
        <section className={cn(cardSurface, "px-3.5 py-3 sm:px-4 hover:translate-y-0")}>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:flex sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-1.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[11px] font-medium tracking-wide text-ink-400 uppercase">Rows</span>
                <span className="text-[17px] font-semibold text-ink-900 tabular-nums sm:text-[18px]">{totalRows.toLocaleString()}</span>
              </div>
              <span className="hidden h-5 w-px bg-line sm:block" />
              <div className="flex items-center gap-1.5">
                <span className="size-2 shrink-0 rounded-full bg-sage-500" />
                <span className="text-[12px] text-ink-500">Ready</span>
                <span className="text-[15px] font-semibold text-sage-700 tabular-nums">{readyCount.toLocaleString()}</span>
                <span className="text-[11px] text-ink-400 tabular-nums">({pct(readyCount)})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="size-2 shrink-0 rounded-full bg-red-500" />
                <span className="text-[12px] text-ink-500">Flagged</span>
                <span className="text-[15px] font-semibold text-red-600 tabular-nums">{flaggedCount.toLocaleString()}</span>
                <span className="text-[11px] text-ink-400 tabular-nums">({pct(flaggedCount)})</span>
              </div>
              {hasZip && (
                <div className="flex items-center gap-1.5">
                  <span className="size-2 shrink-0 rounded-full bg-amber-400" />
                  <span className="text-[12px] text-ink-500">Unmatched ZIP</span>
                  <span className="text-[15px] font-semibold text-amber-700 tabular-nums">{unmatchedZipCount.toLocaleString()}</span>
                </div>
              )}
            </div>

            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center sm:gap-3 lg:shrink-0">
              {flaggedCount > 0 && (
                <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-ink-700">
                  <input
                    type="checkbox"
                    checked={sendFlagged}
                    onChange={(e) => setSendFlagged(e.target.checked)}
                    className="size-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  Send flagged to Exceptions
                </label>
              )}
              <button
                type="button"
                disabled={!canCommit}
                onClick={() => setConfirmOpen(true)}
                className={cn(buttonClasses("primary", "sm"), "h-9 w-full justify-center px-3.5 sm:h-8 sm:w-auto", !canCommit && "pointer-events-none opacity-50")}
              >
                <FileUp /> <span className="truncate">{commitLabel}</span>
              </button>
            </div>
          </div>

          {/* Segmented proportion bar */}
          <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Status distribution">
            {readyPct > 0 && <div className="bg-sage-500 transition-all duration-300" style={{ width: `${readyPct}%` }} title={`Ready: ${readyCount}`} />}
            {missingImgPct > 0 && <div className="bg-amber-400 transition-all duration-300" style={{ width: `${missingImgPct}%` }} title={`Missing .zip images: ${breakdown.missingImagesOnly}`} />}
            {invalidPct > 0 && <div className="bg-red-500 transition-all duration-300" style={{ width: `${invalidPct}%` }} title={`Validation errors: ${breakdown.validationErrors}`} />}
          </div>

          <IssuesBreakdown reasons={breakdown.reasons} activeReason={reasonFilter} onToggle={toggleReasonFilter} />
        </section>
      )}

      {/* Unified Tabbed Workspace */}
      {(staged || recentBatches.length > 0) && (
        <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
          {/* Tabs + Search + Export bar */}
          <div className="flex flex-col gap-2.5 border-b border-line bg-slate-50/70 px-3.5 py-2.5 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex max-w-full items-center gap-1 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0" role="tablist">
              {staged && (
                <>
                  <TabButton active={activeTab === "ready"} onClick={() => selectTab("ready")} icon={<CheckCircle2 className="size-3.5 text-sage-600" />} label="Ready to Upload" count={readyCount} tone="success" />
                  <TabButton active={activeTab === "flagged"} onClick={() => selectTab("flagged")} icon={<AlertTriangle className="size-3.5 text-red-600" />} label="Flagged Data" count={flaggedCount} tone={flaggedCount ? "danger" : "neutral"} />
                  {hasZip && (
                    <TabButton active={activeTab === "unmatched"} onClick={() => selectTab("unmatched")} icon={<FileArchive className="size-3.5 text-amber-600" />} label="Unmatched ZIP" count={unmatchedZipCount} tone={unmatchedZipCount ? "warning" : "neutral"} />
                  )}
                </>
              )}
              <TabButton active={activeTab === "recent"} onClick={() => selectTab("recent")} icon={<History className="size-3.5 text-ink-500" />} label="Recent Uploads" count={recentBatches.length} tone="neutral" />
            </div>

            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto lg:shrink-0">
              {reasonFilter && activeTab === "flagged" && (
                <button
                  type="button"
                  onClick={() => setReasonFilter(null)}
                  className="inline-flex h-8 max-w-full items-center gap-1.5 self-start rounded-lg bg-slate-100 px-2.5 text-[12px] font-medium text-ink-700 hover:bg-slate-200 sm:self-auto"
                >
                  <span className="max-w-[200px] truncate">{reasonFilter}</span>
                  <X className="size-3.5 shrink-0" />
                </button>
              )}
              <TableSearch
                value={search}
                onChange={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                placeholder="Filter by chassis, buyer, row…"
              />
              {activeTab === "flagged" && flaggedCount > 0 && dataFile && (
                <button
                  type="button"
                  onClick={() => downloadFlaggedDataCsv(dataFile.name, filteredFlagged)}
                  className={cn(buttonClasses("secondary", "sm"), "h-9 w-full shrink-0 justify-center sm:w-auto")}
                >
                  <Download className="size-3.5" /> Export Flagged ({filteredFlagged.length.toLocaleString()})
                </button>
              )}
              {activeTab === "unmatched" && unmatchedZipCount > 0 && (
                <button
                  type="button"
                  onClick={() => downloadUnmatchedZipCsv(filteredUnmatched)}
                  className={cn(buttonClasses("secondary", "sm"), "h-9 w-full shrink-0 justify-center sm:w-auto")}
                >
                  <Download className="size-3.5" /> Export Unmatched ({filteredUnmatched.length.toLocaleString()})
                </button>
              )}
              {activeTab === "recent" && recentBatches.length > 0 && (
                <button
                  type="button"
                  onClick={() => setClearTarget({})}
                  className={cn(buttonClasses("secondary", "sm"), "h-9 w-full shrink-0 justify-center text-red-600 hover:border-red-200 hover:bg-red-50/70 hover:text-red-700 sm:w-auto")}
                >
                  <Trash2 className="size-3.5" /> Clear all
                </button>
              )}
            </div>
          </div>

          {/* Active tab table */}
          {activeTab === "ready" && staged && (
            filteredReady.length === 0 ? (
              <p className="px-6 py-8 text-center text-[13px] text-ink-400">
                {readyCount === 0 ? "No vehicles are ready to upload yet — check the Flagged Data tab." : "No matching ready rows for this search."}
              </p>
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH className={COMPACT_TH}>Row</TH>
                    <TH className={COMPACT_TH}>Customer</TH>
                    <TH className={COMPACT_TH}>Vehicle</TH>
                    <TH className={COMPACT_TH}>Chassis / VIN</TH>
                    <TH className={COMPACT_TH}>Route</TH>
                    <TH className={COMPACT_TH}>Images</TH>
                  </tr>
                </THead>
                <TBody>
                  {filteredReady.slice(sliceStart, sliceEnd).map(({ row, images, imageSource }) => (
                    <TR key={row.rowNo}>
                      <TD className={cn(COMPACT_TD, "font-mono text-ink-500 tabular-nums")}>Row #{row.rowNo}</TD>
                      <TD className={cn(COMPACT_TD, "sm:max-w-[220px] sm:truncate font-medium text-ink-800")}>{row.data.customer_name || "—"}</TD>
                      <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-700")}>
                        {[row.data.year, row.data.make, row.data.model].filter(Boolean).join(" ") || "—"}
                      </TD>
                      <TD className={cn(COMPACT_TD, "font-mono font-medium text-ink-800")}>{row.vin}</TD>
                      <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-600")}>
                        {row.data.origin_port || "—"} → {row.data.destination_port || "—"}
                      </TD>
                      <TD className={COMPACT_TD}>
                        {hasAnyImages ? (
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant="success" icon={<Images />}>
                              {plural(images.length, "photo")}
                            </Badge>
                            {imageSource === "vehicle_zip" && <Badge variant="info">vehicle_zip</Badge>}
                          </div>
                        ) : (
                          <Badge variant="neutral">No .zip</Badge>
                        )}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )
          )}

          {activeTab === "flagged" && staged && (
            filteredFlagged.length === 0 ? (
              <p className="px-6 py-8 text-center text-[13px] text-ink-400">
                {flaggedCount === 0 ? "All rows passed validation and matched cleanly." : "No flagged rows match your filter."}
              </p>
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH className={COMPACT_TH}>Row</TH>
                    <TH className={COMPACT_TH}>Customer</TH>
                    <TH className={COMPACT_TH}>Vehicle</TH>
                    <TH className={COMPACT_TH}>Chassis / VIN</TH>
                    <TH className={COMPACT_TH}>Flagged Reason</TH>
                  </tr>
                </THead>
                <TBody>
                  {filteredFlagged.slice(sliceStart, sliceEnd).map(({ row, reasons }) => (
                    <TR key={row.rowNo}>
                      <TD className={cn(COMPACT_TD, "font-mono text-ink-500 tabular-nums")}>Row #{row.rowNo}</TD>
                      <TD className={cn(COMPACT_TD, "sm:max-w-[200px] sm:truncate font-medium text-ink-800")}>{row.data.customer_name || "—"}</TD>
                      <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-700")}>
                        {[row.data.year, row.data.make, row.data.model].filter(Boolean).join(" ") || "—"}
                      </TD>
                      <TD className={cn(COMPACT_TD, "font-mono text-ink-600")}>{row.vin || "Missing VIN"}</TD>
                      <TD className={COMPACT_TD}>
                        <div className="flex flex-wrap gap-1">
                          {reasons.map((reason, idx) => (
                            <Badge key={idx} variant={reason.includes(".zip") ? "warning" : "danger"}>
                              {reason}
                            </Badge>
                          ))}
                        </div>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )
          )}

          {activeTab === "unmatched" && staged && (
            filteredUnmatched.length === 0 ? (
              <p className="px-6 py-8 text-center text-[13px] text-ink-400">
                {unmatchedZipCount === 0 ? "Every image group in your .zip archives matched a chassis in the data file." : "No unmatched ZIP groups match your search."}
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
                    const archives = Array.from(new Set(group.images.map((i) => i.archiveName).filter(Boolean)));
                    return (
                      <TR key={group.key}>
                        <TD className={cn(COMPACT_TD, "font-mono font-medium text-ink-800")}>{group.key}</TD>
                        <TD className={cn(COMPACT_TD, "tabular-nums")}>{plural(group.images.length, "file")}</TD>
                        <TD className={cn(COMPACT_TD, "sm:max-w-[180px] sm:truncate font-mono text-[11.5px] text-ink-600")}>{archives.join(", ") || "—"}</TD>
                        <TD className={cn(COMPACT_TD, "sm:max-w-[260px] sm:truncate font-mono text-[11.5px] text-ink-500")}>
                          {group.images.slice(0, 3).map((i) => i.fileName).join(", ")}
                          {group.images.length > 3 ? ` +${group.images.length - 3} more` : ""}
                        </TD>
                        <TD className={COMPACT_TD}>
                          <Badge variant="warning">No matching chassis in data file</Badge>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )
          )}

          {activeTab === "recent" && (
            filteredRecent.length === 0 ? (
              <p className="px-6 py-8 text-center text-[13px] text-ink-400">No bulk uploads yet.</p>
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH className={COMPACT_TH}>File</TH>
                    <TH className={COMPACT_TH}>Uploaded by</TH>
                    <TH className={COMPACT_TH}>When</TH>
                    <TH className={COMPACT_TH} align="right">Rows</TH>
                    <TH className={COMPACT_TH}>Result</TH>
                    <TH className={COMPACT_TH} align="right" />
                  </tr>
                </THead>
                <TBody>
                  {filteredRecent.slice(sliceStart, sliceEnd).map((b) => {
                    const fix = (db.importRows ?? []).filter((r) => r.batchId === b.id && r.status === "open").length;
                    return (
                      <TR key={b.id}>
                        <TD className={cn(COMPACT_TD, "sm:max-w-[240px] sm:truncate font-medium text-ink-800")}>{b.fileName}</TD>
                        <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-600")}>{userName(db, b.by)}</TD>
                        <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-500")}>{relative(b.at)}</TD>
                        <TD className={cn(COMPACT_TD, "text-ink-700")} align="right">{b.total.toLocaleString()}</TD>
                        <TD className={COMPACT_TD}>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="success">{b.created} created</Badge>
                            {fix > 0 ? <Badge variant="danger">{fix} to fix</Badge> : <Badge variant="neutral">All clear</Badge>}
                          </div>
                        </TD>
                        <TD className={COMPACT_TD} align="right">
                          <div className="inline-flex items-center justify-end gap-3">
                            <Link href={`/orders/import/${b.id}`} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-600 hover:text-brand-700">
                              Open <ArrowRight className="size-3.5" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => setClearTarget({ batch: b })}
                              title="Clear upload from list"
                              aria-label={`Clear ${b.fileName}`}
                              className="inline-flex size-7 items-center justify-center rounded-md text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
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
              itemLabel={activeTab === "recent" ? "uploads" : activeTab === "unmatched" ? "groups" : "rows"}
              className="px-4 py-2.5 sm:px-4"
            />
          )}
        </section>
      )}

      {staged && dataFile && (
        <ConfirmDialog
          open={confirmOpen}
          onClose={() => !committing && setConfirmOpen(false)}
          onYes={() => {
            void commit(sendFlagged).then((ok) => {
              if (ok) setConfirmOpen(false);
            });
          }}
          loading={committing}
          icon={readyCount > 0 ? <ClipboardCheck /> : <AlertTriangle />}
          tone={readyCount > 0 ? "brand" : "danger"}
          title={
            readyCount > 0
              ? `Send ${plural(readyCount, "ready order")} to Price & PO?`
              : `Send ${plural(flaggedCount, "flagged row")} to Exceptions?`
          }
          body={
            readyCount > 0
              ? `Ready orders will be created with their matched details and vehicle photos, then opened in Price & PO for pricing and PO generation.${
                  sendFlagged && flaggedCount > 0 ? ` ${plural(flaggedCount, "flagged row")} will go to Exceptions only (never Price & PO).` : ""
                }`
              : "No ready orders will be created. Flagged rows never go to Price & PO and will open in Exceptions to be fixed."
          }
          to={readyCount > 0 ? "Price & PO" : "Exceptions"}
          facts={[
            { label: "Data file", value: dataFile.name, mono: true },
            { label: "Ready to Price & PO", value: plural(readyCount, "order") },
            ...(hasAnyImages ? [{ label: "Matched photos", value: plural(staged.matchedImagesCount, "image") }] : []),
            ...(flaggedCount > 0
              ? [
                  {
                    label: "Flagged rows",
                    value: sendFlagged ? `${flaggedCount.toLocaleString()} → Exceptions only` : `${flaggedCount.toLocaleString()} skipped`,
                  },
                ]
              : []),
          ]}
          yesLabel={readyCount > 0 ? "Send to Price & PO" : "Send to Exceptions"}
        />
      )}

      {clearTarget && (
        <ConfirmDialog
          open={!!clearTarget}
          onClose={() => setClearTarget(null)}
          onYes={() => {
            const target = clearTarget.batch;
            clearImportHistory({ id: user.id, role: user.role }, target?.id);
            toast.success("Recent uploads cleared", target ? `${target.fileName} removed.` : "All recent upload history cleared.");
            setClearTarget(null);
            setPage(1);
          }}
          icon={<Trash2 />}
          tone="danger"
          title={clearTarget.batch ? "Remove this upload from Recent Uploads?" : "Clear all Recent Uploads?"}
          body="Orders already created from these files remain untouched in Price & PO. Only the upload history record and any remaining unfixed rows from this batch will be removed."
          facts={
            clearTarget.batch
              ? [
                  { label: "File", value: clearTarget.batch.fileName, mono: true },
                  { label: "Created orders kept", value: plural(clearTarget.batch.created, "order") },
                  {
                    label: "Open rows to fix",
                    value: plural((db.importRows ?? []).filter((r) => r.batchId === clearTarget.batch!.id && r.status === "open").length, "row"),
                  },
                ]
              : [
                  { label: "Uploads to clear", value: plural(recentBatches.length, "upload") },
                  {
                    label: "Open rows to fix",
                    value: plural((db.importRows ?? []).filter((r) => r.status === "open").length, "row"),
                  },
                ]
          }
          yesLabel={clearTarget.batch ? "Remove upload" : "Clear all"}
        />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
  count,
  tone,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  count: number;
  tone: "success" | "danger" | "warning" | "neutral";
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium whitespace-nowrap transition-colors",
        active ? "bg-white text-ink-900 shadow-xs ring-1 ring-slate-200" : "text-ink-500 hover:bg-white/60 hover:text-ink-800",
      )}
    >
      {icon}
      <span>{label}</span>
      <Badge variant={tone} className="h-5 px-1.5 text-[10.5px]">
        {count.toLocaleString()}
      </Badge>
    </button>
  );
}

/* --------------------------------------------------------------- Results */

type ResultTab = "created" | "fix" | "discarded";

function downloadImportRowsCsv(sourceName: string, rows: ImportRow[]) {
  const base = sourceName.replace(/\.[^.]+$/, "");
  const header = ["ROW", "PROBLEMS", ...CSV_COLUMNS.map(columnOf)];
  const lines = rows.map((r) => [
    String(r.rowNo),
    r.errors.join(" | "),
    ...CSV_COLUMNS.map((c) => r.data[c.key] ?? ""),
  ]);
  downloadCsvFile(`${base}-rows-to-fix.csv`, [header, ...lines]);
}

/**
 * /orders/import/<id> — one upload's result in the same compact high-volume
 * layout as Bulk upload: summary visualization, issue breakdown, and a tabbed
 * workspace for created orders and rows to fix.
 */
export function ImportResultPage() {
  const { id } = useParams<{ id: string }>();
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "orders.import")) return <NoAccess />;
  const batch = db.imports?.find((b) => b.id === id);
  if (!batch) {
    return (
      <section className={cn(cardSurface, cardPadding, "hover:translate-y-0")}>
        <EmptyState
          icon={<FileSpreadsheet />}
          title="Upload not found"
          description="We couldn't find this upload. It may belong to the other dataset."
          action={
            <Link href="/orders/import" className="text-sm font-medium text-brand-600 hover:text-brand-700">
              Back to bulk upload
            </Link>
          }
        />
      </section>
    );
  }
  return <UploadResultView db={db} user={user} batch={batch} />;
}

function UploadResultView({ db, user, batch }: { db: Database; user: SessionUser; batch: ImportBatch }) {
  const [tabPick, setTabPick] = useState<ResultTab | null>(null);
  const [search, setSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [fixing, setFixing] = useState<ImportRow | null>(null);

  const rows = useMemo(() => (db.importRows ?? []).filter((r) => r.batchId === batch.id), [db.importRows, batch.id]);
  const reprocessed = useMemo(() => rows.filter((r) => r.status === "processed" && r.orderId).map((r) => r.orderId!), [rows]);
  const orders = useMemo(() => {
    const ids = [...(batch.orderIds ?? []), ...reprocessed];
    return ids.map((oid) => db.orders.find((o) => o.id === oid)).filter((o): o is Order => !!o);
  }, [batch.orderIds, reprocessed, db.orders]);

  const open = useMemo(() => rows.filter((r) => r.status === "open"), [rows]);
  const discardedRows = useMemo(() => rows.filter((r) => r.status === "discarded"), [rows]);

  const createdCount = orders.length;
  const toFixCount = open.length;
  const discardedCount = discardedRows.length;
  const totalCount = Math.max(batch.total, createdCount + toFixCount + discardedCount);

  const canFix = can(user.role, "orders.import");
  const blockedCount = useMemo(
    () => orders.filter((o) => db.exceptions.some((e) => e.orderId === o.id && e.status === "open" && e.blocking)).length,
    [orders, db.exceptions],
  );

  const issueBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of open) {
      for (const err of r.errors) counts.set(err, (counts.get(err) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [open]);

  const activeTab: ResultTab = useMemo(() => {
    if (tabPick === "discarded" && discardedCount > 0) return "discarded";
    if (tabPick === "created" || tabPick === "fix") return tabPick;
    return createdCount > 0 ? "created" : toFixCount > 0 ? "fix" : "created";
  }, [tabPick, createdCount, toFixCount, discardedCount]);

  function selectTab(next: ResultTab) {
    setTabPick(next);
    setPage(1);
    if (next !== "fix") setReasonFilter(null);
  }

  function toggleReasonFilter(reason: string) {
    setReasonFilter((cur) => (cur === reason ? null : reason));
    setTabPick("fix");
    setPage(1);
  }

  const term = search.trim().toLowerCase();

  const filteredOrders = useMemo(() => {
    if (!term) return orders;
    return orders.filter((o) =>
      [o.id, o.sourceRef ?? "", o.customer.name, o.vehicle.vin, vehicleName(o), o.voyage.vessel, o.voyage.originPort, o.voyage.destinationPort].some((v) =>
        v.toLowerCase().includes(term),
      ),
    );
  }, [orders, term]);

  const filteredOpen = useMemo(() => {
    return open.filter((r) => {
      if (reasonFilter && !r.errors.includes(reasonFilter)) return false;
      if (!term) return true;
      return [String(r.rowNo), r.data.customer_name, r.data.vin, r.data.make, r.data.model, r.data.year, ...r.errors].some((v) =>
        (v ?? "").toLowerCase().includes(term),
      );
    });
  }, [open, reasonFilter, term]);

  const filteredDiscarded = useMemo(() => {
    if (!term) return discardedRows;
    return discardedRows.filter((r) =>
      [String(r.rowNo), r.data.customer_name, r.data.vin, r.data.make, r.data.model].some((v) => (v ?? "").toLowerCase().includes(term)),
    );
  }, [discardedRows, term]);

  const activeTotal = activeTab === "created" ? filteredOrders.length : activeTab === "fix" ? filteredOpen.length : filteredDiscarded.length;
  const safePage = Math.min(page, Math.max(1, Math.ceil(activeTotal / pageSize)));
  const sliceStart = (safePage - 1) * pageSize;
  const sliceEnd = sliceStart + pageSize;

  const pct = (n: number) => (totalCount ? `${((n / totalCount) * 100).toFixed(totalCount >= 100 ? 1 : 0)}%` : "0%");
  const createdPct = totalCount ? (createdCount / totalCount) * 100 : 0;
  const fixPct = totalCount ? (toFixCount / totalCount) * 100 : 0;
  const discardedPct = totalCount ? (discardedCount / totalCount) * 100 : 0;

  return (
    <div className="space-y-3">
      {/* Compact inline header bar matching /orders/import */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <BackLink href="/orders/import" className="mb-0 h-8 pr-3 pl-2.5 text-[12.5px]">
            Bulk upload
          </BackLink>
          <h2 className="text-[21px] leading-tight font-semibold tracking-[-0.02em] text-ink-900">Upload result</h2>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto *:flex-1 *:justify-center sm:*:flex-initial">
          {createdCount > 0 && (
            <Link href="/queue?group=po" className={buttonClasses("secondary", "sm")}>
              Price &amp; PO queue <ArrowRight />
            </Link>
          )}
          <Link href="/orders/import" className={buttonClasses("primary", "sm")}>
            <FileUp /> Upload another file
          </Link>
        </div>
      </div>

      {/* Compact summary & visual distribution card */}
      <section className={cn(cardSurface, "px-3.5 py-3 sm:px-4 hover:translate-y-0")}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-brand-600 ring-1 ring-slate-200">
              <FileSpreadsheet className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate font-mono text-[13px] font-semibold text-ink-900">{batch.fileName}</p>
              <p className="text-[11.5px] text-ink-500">
                Uploaded by {userName(db, batch.by)} · {dateTime(batch.at)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:flex sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-1.5">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[11px] font-medium tracking-wide text-ink-400 uppercase">Rows</span>
              <span className="text-[17px] font-semibold text-ink-900 tabular-nums sm:text-[18px]">{totalCount.toLocaleString()}</span>
            </div>
            <span className="hidden h-5 w-px bg-line sm:block" />
            <div className="flex items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-full bg-sage-500" />
              <span className="text-[12px] text-ink-500">Created</span>
              <span className="text-[15px] font-semibold text-sage-700 tabular-nums">{createdCount.toLocaleString()}</span>
              <span className="text-[11px] text-ink-400 tabular-nums">({pct(createdCount)})</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-2 shrink-0 rounded-full bg-red-500" />
              <span className="text-[12px] text-ink-500">To fix</span>
              <span className="text-[15px] font-semibold text-red-600 tabular-nums">{toFixCount.toLocaleString()}</span>
              <span className="text-[11px] text-ink-400 tabular-nums">({pct(toFixCount)})</span>
            </div>
            {discardedCount > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="size-2 shrink-0 rounded-full bg-slate-400" />
                <span className="text-[12px] text-ink-500">Discarded</span>
                <span className="text-[15px] font-semibold text-ink-700 tabular-nums">{discardedCount.toLocaleString()}</span>
              </div>
            )}
            <div className="col-span-2 sm:col-span-1">
              {toFixCount > 0 ? (
                <Badge variant="danger">{plural(toFixCount, "row")} to fix</Badge>
              ) : (
                <Badge variant="success" icon={<CircleCheck />}>
                  All handled
                </Badge>
              )}
            </div>
          </div>
        </div>

        {/* Segmented proportion bar */}
        <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Import outcome distribution">
          {createdPct > 0 && <div className="bg-sage-500 transition-all duration-300" style={{ width: `${createdPct}%` }} title={`Created: ${createdCount}`} />}
          {fixPct > 0 && <div className="bg-red-500 transition-all duration-300" style={{ width: `${fixPct}%` }} title={`To fix: ${toFixCount}`} />}
          {discardedPct > 0 && <div className="bg-slate-400 transition-all duration-300" style={{ width: `${discardedPct}%` }} title={`Discarded: ${discardedCount}`} />}
        </div>

        <IssuesBreakdown reasons={issueBreakdown} activeReason={reasonFilter} onToggle={toggleReasonFilter} />
      </section>

      {/* Unified Tabbed Workspace */}
      <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
        <div className="flex flex-col gap-2.5 border-b border-line bg-slate-50/70 px-3.5 py-2.5 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex max-w-full items-center gap-1 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0" role="tablist">
            <TabButton active={activeTab === "created"} onClick={() => selectTab("created")} icon={<CheckCircle2 className="size-3.5 text-sage-600" />} label="Created orders" count={createdCount} tone="success" />
            <TabButton active={activeTab === "fix"} onClick={() => selectTab("fix")} icon={<AlertTriangle className="size-3.5 text-red-600" />} label="Rows to fix" count={toFixCount} tone={toFixCount ? "danger" : "neutral"} />
            {discardedCount > 0 && (
              <TabButton active={activeTab === "discarded"} onClick={() => selectTab("discarded")} icon={<Trash2 className="size-3.5 text-ink-500" />} label="Discarded" count={discardedCount} tone="neutral" />
            )}
          </div>

          <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto lg:shrink-0">
            {reasonFilter && activeTab === "fix" && (
              <button
                type="button"
                onClick={() => setReasonFilter(null)}
                className="inline-flex h-8 max-w-full items-center gap-1.5 self-start rounded-lg bg-slate-100 px-2.5 text-[12px] font-medium text-ink-700 hover:bg-slate-200 sm:self-auto"
              >
                <span className="max-w-[200px] truncate">{reasonFilter}</span>
                <X className="size-3.5 shrink-0" />
              </button>
            )}
            <TableSearch
              value={search}
              onChange={(v) => {
                setSearch(v);
                setPage(1);
              }}
              placeholder="Filter by order, chassis, buyer…"
            />
            {activeTab === "fix" && toFixCount > 0 && (
              <button
                type="button"
                onClick={() => downloadImportRowsCsv(batch.fileName, filteredOpen)}
                className={cn(buttonClasses("secondary", "sm"), "h-9 w-full shrink-0 justify-center sm:w-auto")}
              >
                <Download className="size-3.5" /> Export to Fix ({filteredOpen.length.toLocaleString()})
              </button>
            )}
          </div>
        </div>

        {activeTab === "created" && (
          filteredOrders.length === 0 ? (
            <p className="px-6 py-8 text-center text-[13px] text-ink-400">
              {createdCount === 0 ? "No orders created from this file yet — check the Rows to fix tab." : "No matching orders for this search."}
            </p>
          ) : (
            <>
              {blockedCount > 0 && (
                <div className="border-b border-amber-100 bg-amber-50/60 px-4 py-2 text-[12px] text-amber-800">
                  {plural(blockedCount, "order")} blocked by an open exception — clear it to proceed in Price &amp; PO.
                </div>
              )}
              <Table>
                <THead>
                  <tr>
                    <TH className={COMPACT_TH}>Order</TH>
                    <TH className={COMPACT_TH}>Customer</TH>
                    <TH className={COMPACT_TH}>Vehicle</TH>
                    <TH className={COMPACT_TH}>Chassis / VIN</TH>
                    <TH className={COMPACT_TH}>Freight</TH>
                    <TH className={COMPACT_TH}>Status</TH>
                    <TH className={COMPACT_TH} align="right" />
                  </tr>
                </THead>
                <TBody>
                  {filteredOrders.slice(sliceStart, sliceEnd).map((o) => (
                    <TR key={o.id}>
                      <TD className={cn(COMPACT_TD, "font-medium whitespace-nowrap text-ink-800")}>{o.id}</TD>
                      <TD className={cn(COMPACT_TD, "sm:max-w-[200px] sm:truncate text-ink-700")}>{o.customer.name}</TD>
                      <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-700")}>{vehicleName(o)}</TD>
                      <TD className={cn(COMPACT_TD, "font-mono text-ink-600")}>{o.vehicle.vin}</TD>
                      <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-600")}>
                        {o.voyage.originPort} → {o.voyage.destinationPort}
                      </TD>
                      <TD className={COMPACT_TD}>
                        <StatusBadge order={o} />
                      </TD>
                      <TD className={COMPACT_TD} align="right">
                        <Link href={`/queue/${o.id}`} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-brand-600 hover:text-brand-700">
                          Open <ArrowRight className="size-3.5" />
                        </Link>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </>
          )
        )}

        {activeTab === "fix" && (
          filteredOpen.length === 0 ? (
            <p className="px-6 py-8 text-center text-[13px] text-ink-400">
              {toFixCount === 0 ? "Every row with a problem is fixed or discarded." : "No rows to fix match your filter."}
            </p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH className={COMPACT_TH}>Row</TH>
                  <TH className={COMPACT_TH}>Customer</TH>
                  <TH className={COMPACT_TH}>Vehicle</TH>
                  <TH className={COMPACT_TH}>Chassis / VIN</TH>
                  <TH className={COMPACT_TH}>Problems</TH>
                  <TH className={COMPACT_TH} align="right" />
                </tr>
              </THead>
              <TBody>
                {filteredOpen.slice(sliceStart, sliceEnd).map((r) => (
                  <TR key={r.id}>
                    <TD className={cn(COMPACT_TD, "font-mono text-ink-500 tabular-nums")}>Row #{r.rowNo}</TD>
                    <TD className={cn(COMPACT_TD, "sm:max-w-[200px] sm:truncate font-medium text-ink-800")}>{r.data.customer_name || "—"}</TD>
                    <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-700")}>
                      {[r.data.year, r.data.make, r.data.model].filter(Boolean).join(" ") || "—"}
                    </TD>
                    <TD className={cn(COMPACT_TD, "font-mono text-ink-600")}>{r.data.vin || "Missing VIN"}</TD>
                    <TD className={COMPACT_TD}>
                      <div className="flex flex-wrap gap-1">
                        {r.errors.map((err, idx) => (
                          <Badge key={idx} variant={err.includes(".zip") ? "warning" : "danger"}>
                            {err}
                          </Badge>
                        ))}
                      </div>
                    </TD>
                    <TD className={COMPACT_TD} align="right">
                      {canFix ? (
                        <Button size="sm" variant="secondary" leftIcon={<RotateCcw />} onClick={() => setFixing(r)}>
                          Fix
                        </Button>
                      ) : (
                        <span className="text-caption">Employee to fix</span>
                      )}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )
        )}

        {activeTab === "discarded" && (
          filteredDiscarded.length === 0 ? (
            <p className="px-6 py-8 text-center text-[13px] text-ink-400">No discarded rows match your search.</p>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH className={COMPACT_TH}>Row</TH>
                  <TH className={COMPACT_TH}>Customer</TH>
                  <TH className={COMPACT_TH}>Vehicle</TH>
                  <TH className={COMPACT_TH}>Chassis / VIN</TH>
                  <TH className={COMPACT_TH}>Status</TH>
                </tr>
              </THead>
              <TBody>
                {filteredDiscarded.slice(sliceStart, sliceEnd).map((r) => (
                  <TR key={r.id}>
                    <TD className={cn(COMPACT_TD, "font-mono text-ink-500 tabular-nums")}>Row #{r.rowNo}</TD>
                    <TD className={cn(COMPACT_TD, "sm:max-w-[200px] sm:truncate text-ink-700")}>{r.data.customer_name || "—"}</TD>
                    <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-700")}>
                      {[r.data.year, r.data.make, r.data.model].filter(Boolean).join(" ") || "—"}
                    </TD>
                    <TD className={cn(COMPACT_TD, "font-mono text-ink-500")}>{r.data.vin || "—"}</TD>
                    <TD className={COMPACT_TD}>
                      <Badge variant="neutral">Discarded</Badge>
                    </TD>
                  </TR>
                ))}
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
            itemLabel={activeTab === "created" ? "orders" : "rows"}
            className="px-4 py-2.5 sm:px-4"
          />
        )}
      </section>

      <FixImportRowModal db={db} user={user} fixing={fixing} onClose={() => setFixing(null)} stay />
    </div>
  );
}
