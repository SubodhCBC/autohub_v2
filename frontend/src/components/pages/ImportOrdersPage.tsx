"use client";

import { maybeCountUp } from "@/components/motion/CountUp";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { readSheet } from "read-excel-file/browser";
import { AlertTriangle, ArrowRight, CheckCircle2, CircleCheck, FileArchive, FileSpreadsheet, FileUp, FileX2, History, Images, Lock, Trash2, X } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { FilePickButton } from "@/components/domain/FilePickButton";
import { csvTemplate, parseCsv, parseImportRows, type ParsedImportRow } from "@/domain/imports";
import { extractZipImages, matchZipImagesToVins, toVehicleImages, type ZipImageEntry } from "@/lib/zipImages";
import { WorkflowError } from "@/domain/workflow";
import { StatusBadge } from "@/components/domain/badges";
import { PermissionError } from "@/domain/permissions";
import { runStagedImport } from "@/store/db";
import type { SessionUser } from "@/types/auth";
import type { Database, ImportBatch, Order } from "@/types/domain";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { ImportRowsPanel } from "@/components/domain/ImportRowsPanel";
import { usePaged, useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { can } from "@/domain/permissions";
import { BackLink } from "@/components/layout/BackLink";
import { PageIntro } from "@/components/layout/PageSection";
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
  return parseCsv(await file.text());
}

/**
 * Parallel bulk upload: accepts a vehicle data file (.xlsx, .csv, .tsv) alongside
 * a vehicle images .zip archive, cross-matches chassis numbers, and stages Ready vs
 * Flagged records before committing.
 */
export function useParallelBulkUpload(db: Database, user: SessionUser) {
  const router = usePortalRouter();
  const [busyData, setBusyData] = useState(false);
  const [busyZip, setBusyZip] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [problem, setProblem] = useState<UploadProblem | null>(null);
  const [dataFile, setDataFile] = useState<{ name: string; rows: ParsedImportRow[] } | null>(null);
  const [zipFiles, setZipFiles] = useState<{ name: string; images: ZipImageEntry[] }[]>([]);

  async function pickDataFile(file: File) {
    setProblem(null);
    if (!/\.(xlsx|csv|tsv)$/i.test(file.name)) {
      setDataFile(null);
      setProblem({ fileName: file.name, message: "Only .xlsx, .csv, or .tsv files can be uploaded.", missing: [] });
      return;
    }
    if (file.size > MAX_DATA_BYTES) {
      setDataFile(null);
      setProblem({ fileName: file.name, message: "The data file is larger than 2 MB. Split it into smaller files.", missing: [] });
      return;
    }
    setBusyData(true);
    try {
      const rawRows = await parseDataFile(file);
      const parsed = parseImportRows(db, { id: user.id, role: user.role }, rawRows);
      setDataFile({ name: file.name, rows: parsed });
    } catch (e) {
      setDataFile(null);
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

  const staged = useMemo(() => {
    if (!dataFile) return null;
    const hasZip = zipFiles.length > 0;
    const knownVins = new Set(dataFile.rows.map((r) => r.vin).filter(Boolean));
    const zipMatch = hasZip ? matchZipImagesToVins(allZipImages, knownVins) : null;

    const ready: { row: ParsedImportRow; images: ZipImageEntry[] }[] = [];
    const flagged: { row: ParsedImportRow; reasons: string[]; images: ZipImageEntry[] }[] = [];

    for (const row of dataFile.rows) {
      const images = zipMatch && row.vin ? (zipMatch.matchedByVin.get(row.vin) ?? []) : [];
      const missingImages = hasZip && images.length === 0;
      if (row.valid && !missingImages) {
        ready.push({ row, images });
      } else {
        const reasons = [...row.errors, ...(missingImages ? ["No matching vehicle images in .zip"] : [])];
        flagged.push({ row, reasons, images });
      }
    }

    return {
      ready,
      flagged,
      unmatchedZip: zipMatch?.unmatchedGroups ?? [],
      totalImages: allZipImages.length,
      matchedImagesCount: zipMatch ? Array.from(zipMatch.matchedByVin.values()).reduce((n, l) => n + l.length, 0) : 0,
    };
  }, [dataFile, zipFiles, allZipImages]);

  async function commit(sendFlaggedToExceptions: boolean) {
    if (!dataFile || !staged) return;
    setCommitting(true);
    try {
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
      toast.success("Bulk upload processed", `${plural(res.batch.created, "order")} created · ${plural(res.batch.failed, "row")} sent to exceptions`);
      router.push(`/orders/import/${res.batch.id}`);
    } catch (e) {
      const message = e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Failed to complete bulk upload.";
      setProblem({ fileName: dataFile.name, message, missing: [] });
    } finally {
      setCommitting(false);
    }
  }

  return {
    busyData,
    busyZip,
    committing,
    problem,
    clearProblem: () => setProblem(null),
    dataFile,
    zipFiles,
    allZipImages,
    staged,
    pickDataFile,
    pickZipFiles,
    removeZipFile: (name: string) => setZipFiles((prev) => prev.filter((z) => z.name !== name)),
    clearDataFile: () => setDataFile(null),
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

/** Dashed drop area: drag file(s) in, or choose from disk. */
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
        "relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-all duration-200",
        over
          ? "scale-[1.01] border-brand-400 bg-brand-50/60 shadow-[0_0_0_4px_rgb(229_39_26/0.08)]"
          : loaded
            ? "border-sage-300 bg-sage-50/40"
            : "border-slate-200 bg-slate-50/80",
        className,
      )}
    >
      <span
        className={cn(
          "pointer-events-none flex size-11 items-center justify-center rounded-2xl bg-white shadow-[0_6px_20px_-8px_rgb(229_39_26/0.35)] ring-1 ring-slate-200 transition-transform duration-200",
          loaded ? "text-sage-600" : "text-brand-600",
          over && "-translate-y-1 scale-110",
        )}
      >
        {icon}
      </span>
      <p className="pointer-events-none mt-3 text-[13.5px] font-semibold text-ink-900">{title}</p>
      {loaded ? (
        <>
          <p className="mt-1 max-w-full truncate font-mono text-[12.5px] font-medium text-ink-800">{loaded.name}</p>
          <p className="mt-0.5 text-caption text-sage-700">{loaded.meta}</p>
          {loaded.items && loaded.items.length > 0 && (
            <div className="mt-2.5 flex max-h-24 w-full flex-wrap justify-center gap-1.5 overflow-y-auto">
              {loaded.items.map((item) => (
                <span
                  key={item.name}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1 font-mono text-[11.5px] text-ink-700 ring-1 ring-slate-200"
                >
                  <span className="max-w-[160px] truncate">{item.name}</span>
                  <span className="text-ink-400">({item.count})</span>
                  <button
                    type="button"
                    onClick={item.onRemove}
                    aria-label={`Remove ${item.name}`}
                    className="text-ink-400 hover:text-red-600"
                  >
                    <X className="size-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div className={cn("mt-4 flex flex-wrap items-center justify-center gap-2", over && "pointer-events-none opacity-40")}>
            <FilePickButton onPick={onPick} onPickMultiple={onPickMultiple} multiple={multiple} accept={accept} className={cn(buttonClasses("secondary", "sm"), busy && "pointer-events-none opacity-60")}>
              <FileUp /> {busy ? "Processing…" : (replaceLabel ?? "Replace")}
            </FilePickButton>
            <button type="button" onClick={loaded.onClear} disabled={busy} className={buttonClasses("ghost", "sm")}>
              <Trash2 /> {loaded.items ? "Clear all" : "Remove"}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="pointer-events-none mt-1 text-[13px] text-ink-500">{over ? "Drop the file here" : busy ? "Processing your file…" : prompt}</p>
          <div className={cn("mt-4 flex items-center justify-center", over && "pointer-events-none opacity-40")}>
            <FilePickButton onPick={onPick} onPickMultiple={onPickMultiple} multiple={multiple} accept={accept} className={cn(buttonClasses("primary", "md"), busy && "pointer-events-none opacity-60")}>
              <FileUp /> {busy ? "Processing…" : buttonLabel}
            </FilePickButton>
          </div>
          <p className="pointer-events-none mt-3 text-caption">{hint}</p>
        </>
      )}
    </div>
  );
}

/** Bulk upload: parallel vehicle data file (.xlsx, .csv, .tsv) + vehicle images .zip with automatic chassis cross-matching. */
export function BulkUpload({ db, user }: { db: Database; user: SessionUser }) {
  const {
    busyData,
    busyZip,
    committing,
    problem,
    clearProblem,
    dataFile,
    zipFiles,
    allZipImages,
    staged,
    pickDataFile,
    pickZipFiles,
    removeZipFile,
    clearDataFile,
    clearZipFiles,
    commit,
  } = useParallelBulkUpload(db, user);
  const [sendFlagged, setSendFlagged] = useState(true);
  const open = db.settings.integrations.file_import !== "disabled";
  const hasZip = zipFiles.length > 0;

  const readyCount = staged?.ready.length ?? 0;
  const flaggedCount = staged?.flagged.length ?? 0;
  const unmatchedZipCount = staged?.unmatchedZip.length ?? 0;
  const canCommit = !!staged && !committing && (readyCount > 0 || (sendFlagged && flaggedCount > 0));

  const commitLabel = committing
    ? "Uploading…"
    : readyCount > 0 && sendFlagged && flaggedCount > 0
      ? `Upload ${readyCount} Ready & Flag ${flaggedCount} Exceptions`
      : readyCount > 0
        ? `Upload ${plural(readyCount, "Ready Order")}`
        : `Send ${plural(flaggedCount, "Row")} to Exceptions`;

  return (
    <div className="space-y-5">
      <section className={cn(cardSurface, cardPadding, "hover:translate-y-0")}>
        {!open ? (
          <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-4">
            <Lock className="mt-0.5 size-5 shrink-0 text-amber-700" />
            <div>
              <p className="text-sm font-medium text-amber-900">Controlled file import is switched off</p>
              <p className="mt-0.5 text-[13px] text-amber-800">An admin switched file intake off under Integrations.</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <ParallelDropZone
              open={open}
              busy={busyData}
              onPick={pickDataFile}
              accept=".xlsx,.csv,.tsv"
              icon={<FileSpreadsheet className="size-5" />}
              title="Vehicle bulk data file"
              prompt="Drag your .xlsx, .csv, or .tsv file here, or"
              hint=".xlsx, .csv, .tsv · up to 2 MB"
              buttonLabel="Choose data file"
              loaded={dataFile ? { name: dataFile.name, meta: `${plural(dataFile.rows.length, "row")} parsed`, onClear: clearDataFile } : null}
            />
            <ParallelDropZone
              open={open}
              busy={busyZip}
              onPick={(f) => void pickZipFiles([f])}
              onPickMultiple={pickZipFiles}
              multiple
              accept=".zip"
              icon={<FileArchive className="size-5" />}
              title="Bulk vehicle images (.zip)"
              prompt="Drag one or more .zip archives here, or"
              hint="Multiple .zip files supported · up to 50 MB each"
              buttonLabel="Choose .zip file(s)"
              replaceLabel="Add more .zip"
              loaded={
                hasZip
                  ? {
                      name: plural(zipFiles.length, ".zip archive"),
                      meta: `${plural(allZipImages.length, "image")} extracted${staged ? ` · ${staged.matchedImagesCount} matched` : ""}`,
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
        <section className={cn(cardSurface, "border-amber-200 bg-amber-50/50 px-5 py-4 hover:translate-y-0")}>
          <div className="flex items-center gap-3">
            <Images className="size-5 shrink-0 text-amber-700" />
            <p className="text-[13.5px] text-amber-900">
              <span className="font-semibold">{plural(allZipImages.length, "image")}</span> extracted across{" "}
              <span className="font-semibold">{plural(zipFiles.length, ".zip archive")}</span>. Upload your vehicle data file (.xlsx, .csv, or .tsv) to cross-match chassis numbers.
            </p>
          </div>
        </section>
      )}

      {staged && dataFile && (
        <>
          <section className={cn(cardSurface, "hover:translate-y-0")}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-slate-50/90 px-5 py-3.5">
              <div>
                <h3 className="text-[14px] font-semibold text-ink-900">Cross-match summary</h3>
                <p className="text-caption">
                  {hasZip
                    ? "Matched chassis numbers across the data file and images .zip are marked Ready to Upload."
                    : "No images .zip attached — valid rows are staged without photos."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-4">
                {flaggedCount > 0 && (
                  <label className="flex cursor-pointer items-center gap-2 text-[13px] text-ink-700">
                    <input
                      type="checkbox"
                      checked={sendFlagged}
                      onChange={(e) => setSendFlagged(e.target.checked)}
                      className="size-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                    />
                    Send {plural(flaggedCount, "flagged row")} to Exceptions
                  </label>
                )}
                <button
                  type="button"
                  disabled={!canCommit}
                  onClick={() => void commit(sendFlagged)}
                  className={cn(buttonClasses("primary", "md"), !canCommit && "pointer-events-none opacity-50")}
                >
                  <FileUp /> {commitLabel}
                </button>
              </div>
            </div>
            <dl className="grid grid-cols-2 divide-line sm:grid-cols-4 sm:divide-x">
              {[
                { label: "Rows in file", value: dataFile.rows.length, tone: "text-ink-900" },
                { label: "Ready to upload", value: readyCount, tone: readyCount ? "text-sage-700" : "text-ink-900" },
                { label: "Flagged data rows", value: flaggedCount, tone: flaggedCount ? "text-red-600" : "text-ink-900" },
                { label: "Unmatched ZIP groups", value: unmatchedZipCount, tone: unmatchedZipCount ? "text-amber-700" : "text-ink-900" },
              ].map((k) => (
                <div key={k.label} className="px-5 py-4">
                  <dt className="text-[11.5px] font-medium tracking-[0.04em] text-ink-400 uppercase">{k.label}</dt>
                  <dd className={cn("mt-1 text-[24px] font-semibold tracking-[-0.02em] tabular-nums", k.tone)}>{k.value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className={cn(cardSurface, "hover:translate-y-0")}>
            <div className="flex items-center gap-3 border-b border-line bg-slate-50/90 px-5 py-3.5">
              <span className="flex size-8 items-center justify-center rounded-lg bg-sage-50 text-sage-700 ring-1 ring-sage-100 ring-inset">
                <CheckCircle2 className="size-4" />
              </span>
              <h3 className="text-[14px] font-semibold text-ink-900">Ready to Upload</h3>
              <Badge variant="success">{readyCount}</Badge>
            </div>
            {readyCount === 0 ? (
              <p className="px-6 py-8 text-center text-[13px] text-ink-400">
                No vehicles are ready to upload yet. Review the flagged records below.
              </p>
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH>Row</TH>
                    <TH>Customer</TH>
                    <TH>Vehicle &amp; Chassis</TH>
                    <TH>Route</TH>
                    <TH>Images</TH>
                  </tr>
                </THead>
                <TBody>
                  {staged.ready.map(({ row, images }) => (
                    <TR key={row.rowNo}>
                      <TD className="font-mono text-[12px] text-ink-500">#{row.rowNo}</TD>
                      <TD className="max-w-[200px]">
                        <p className="truncate font-medium text-ink-800">{row.data.customer_name || "—"}</p>
                        <p className="text-caption truncate">{row.data.email || ""}</p>
                      </TD>
                      <TD className="whitespace-nowrap">
                        <p className="text-ink-700">
                          {[row.data.year, row.data.make, row.data.model].filter(Boolean).join(" ") || "—"}
                        </p>
                        <p className="font-mono text-[11.5px] text-ink-500">{row.vin}</p>
                      </TD>
                      <TD className="whitespace-nowrap text-[13px] text-ink-600">
                        {row.data.origin_port || "—"} → {row.data.destination_port || "—"}
                      </TD>
                      <TD>
                        {hasZip ? (
                          <Badge variant="success" icon={<Images />}>
                            {plural(images.length, "photo")}
                          </Badge>
                        ) : (
                          <Badge variant="neutral">No .zip</Badge>
                        )}
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </section>

          {flaggedCount > 0 && (
            <section className={cn(cardSurface, "border-red-200 hover:translate-y-0")}>
              <div className="flex items-center gap-3 border-b border-red-100 bg-red-50/70 px-5 py-3.5">
                <span className="flex size-8 items-center justify-center rounded-lg bg-red-100 text-red-700">
                  <AlertTriangle className="size-4" />
                </span>
                <h3 className="text-[14px] font-semibold text-ink-900">Flagged for Review — Data Rows</h3>
                <Badge variant="danger">{flaggedCount}</Badge>
              </div>
              <Table>
                <THead>
                  <tr>
                    <TH>Row</TH>
                    <TH>Customer</TH>
                    <TH>Vehicle &amp; Chassis</TH>
                    <TH>Flagged Reason</TH>
                  </tr>
                </THead>
                <TBody>
                  {staged.flagged.map(({ row, reasons }) => (
                    <TR key={row.rowNo}>
                      <TD className="font-mono text-[12px] text-ink-500">#{row.rowNo}</TD>
                      <TD className="max-w-[180px]">
                        <p className="truncate font-medium text-ink-800">{row.data.customer_name || "—"}</p>
                      </TD>
                      <TD className="whitespace-nowrap">
                        <p className="text-ink-700">
                          {[row.data.year, row.data.make, row.data.model].filter(Boolean).join(" ") || "—"}
                        </p>
                        <p className="font-mono text-[11.5px] text-ink-500">{row.vin || "Missing VIN"}</p>
                      </TD>
                      <TD>
                        <div className="flex flex-wrap gap-1.5">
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
            </section>
          )}

          {unmatchedZipCount > 0 && (
            <section className={cn(cardSurface, "border-amber-200 hover:translate-y-0")}>
              <div className="flex items-center gap-3 border-b border-amber-100 bg-amber-50/70 px-5 py-3.5">
                <span className="flex size-8 items-center justify-center rounded-lg bg-amber-100 text-amber-700">
                  <FileArchive className="size-4" />
                </span>
                <h3 className="text-[14px] font-semibold text-ink-900">Flagged for Review — Unmatched ZIP Images</h3>
                <Badge variant="warning">{unmatchedZipCount}</Badge>
              </div>
              <Table>
                <THead>
                  <tr>
                    <TH>Chassis / Folder Key</TH>
                    <TH>Images</TH>
                    <TH>Files</TH>
                    <TH>Status</TH>
                  </tr>
                </THead>
                <TBody>
                  {staged.unmatchedZip.map((group) => (
                    <TR key={group.key}>
                      <TD className="font-mono text-[12.5px] font-medium text-ink-800">{group.key}</TD>
                      <TD>{plural(group.images.length, "file")}</TD>
                      <TD className="max-w-[280px] truncate font-mono text-[11.5px] text-ink-500">
                        {group.images.slice(0, 3).map((i) => i.fileName).join(", ")}
                        {group.images.length > 3 ? ` +${group.images.length - 3} more` : ""}
                      </TD>
                      <TD>
                        <Badge variant="warning">No matching chassis in data file</Badge>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </section>
          )}
        </>
      )}

      <RecentUploads db={db} />
    </div>
  );
}

/* --------------------------------------------------------------- Results */

/**
 * /orders/import/<id> — one upload's result on its own page: a summary, the
 * rows to fix (fix & re-process, or discard), and the orders it created. All
 * of it is live: fixing a row moves it into the created orders straight away.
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
  const rows = (db.importRows ?? []).filter((r) => r.batchId === batch.id);
  const toFix = rows.filter((r) => r.status === "open").length;
  const fixed = rows.filter((r) => r.status === "processed").length;
  const discarded = rows.filter((r) => r.status === "discarded").length;
  const created = (batch.orderIds?.length ?? 0) + fixed;

  return (
    // Flex gap (not space-y): the back link and heading carry their own margins, which space-y would clash with.
    <div className="flex flex-col gap-5">
      <div>
        <BackLink href="/orders/import">Bulk upload</BackLink>
        <PageIntro
          title="Upload result"
          className="mb-0"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {created > 0 && (
                <Link href="/queue?group=po" className={buttonClasses("secondary", "md")}>
                  Price &amp; PO queue <ArrowRight />
                </Link>
              )}
              <Link href="/orders/import" className={buttonClasses("primary", "md")}>
                <FileUp /> Upload another file
              </Link>
            </div>
          }
        />
      </div>

      <section className={cn(cardSurface, "hover:translate-y-0")}>
        <div className="flex flex-col gap-3 border-b border-line bg-slate-50/90 px-5 py-4 sm:flex-row sm:items-center">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 ring-1 ring-slate-200">
            <FileSpreadsheet className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-semibold text-ink-900">{batch.fileName}</p>
            <p className="text-caption">
              Uploaded by {userName(db, batch.by)} · {dateTime(batch.at)}
            </p>
          </div>
          {toFix > 0 ? <Badge variant="danger">{plural(toFix, "row")} to fix</Badge> : <Badge variant="success" icon={<CircleCheck />}>All rows handled</Badge>}
        </div>
        <dl className="grid grid-cols-2 divide-line sm:grid-cols-4 sm:divide-x">
          {[
            { label: "Rows in file", value: batch.total, tone: "text-ink-900" },
            { label: "Orders created", value: created, tone: "text-sage-700" },
            { label: "Rows to fix", value: toFix, tone: toFix ? "text-red-600" : "text-ink-900" },
            { label: "Discarded", value: discarded, tone: "text-ink-900" },
          ].map((k) => (
            <div key={k.label} className="px-5 py-4">
              <dt className="text-[11.5px] font-medium tracking-[0.04em] text-ink-400 uppercase">{k.label}</dt>
              <dd className={cn("mt-1 text-[24px] font-semibold tracking-[-0.02em] tabular-nums", k.tone)}>{maybeCountUp(k.value)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <UploadResult db={db} user={user} batch={batch} />
    </div>
  );
}

/** After an upload: the orders it created, then the rows to fix. */
export function UploadResult({ db, user, batch }: { db: Database; user: SessionUser; batch: ImportBatch }) {
  const rows = (db.importRows ?? []).filter((r) => r.batchId === batch.id);
  const reprocessed = rows.filter((r) => r.status === "processed" && r.orderId).map((r) => r.orderId!);
  const ids = [...(batch.orderIds ?? []), ...reprocessed];
  const orders = ids.map((id) => db.orders.find((o) => o.id === id)).filter((o): o is Order => !!o);
  const open = rows.filter((r) => r.status === "open");
  const paged = usePaged(orders);
  const blocked = orders.filter((o) => db.exceptions.some((e) => e.orderId === o.id && e.status === "open" && e.blocking)).length;

  return (
    <>
      <section className={cn(cardSurface, "hover:translate-y-0")}>
        <div className="flex items-center gap-3 border-b border-line bg-slate-50/90 px-5 py-3.5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-sage-50 text-sage-700 ring-1 ring-sage-100 ring-inset">
            <CircleCheck className="size-4" />
          </span>
          <h3 className="text-[14px] font-semibold text-ink-900">Created orders</h3>
          <span className="min-w-5 rounded-full bg-sage-50 px-1.5 text-center text-[11px] leading-[18px] font-semibold text-sage-700 tabular-nums ring-1 ring-sage-100 ring-inset">{orders.length}</span>
          <span className="ml-auto hidden text-caption sm:block">
            {blocked > 0
              ? `${plural(blocked, "order")} blocked by an open exception — clear it to move on to Price & PO`
              : "They wait in Price & PO for their price breakdown"}
          </span>
        </div>
        {orders.length === 0 ? (
          <p className="px-6 py-10 text-center text-[13px] text-ink-400">No orders created from this file yet — fix the rows below.</p>
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Order</TH>
                  <TH>Customer</TH>
                  <TH>Vehicle</TH>
                  <TH>Freight</TH>
                  <TH>Status</TH>
                  <TH align="right" />
                </tr>
              </THead>
              <TBody>
                {paged.items.map((o) => (
                  <TR key={o.id}>
                    <TD className="whitespace-nowrap">
                      <p className="font-medium whitespace-nowrap text-ink-800">{o.id}</p>
                      <p className="text-caption">{o.sourceRef ? `Ref ${o.sourceRef}` : "Imported"}</p>
                    </TD>
                    <TD className="max-w-[200px]">
                      <p className="truncate text-ink-700">{o.customer.name}</p>
                      <p className="text-caption truncate">
                        {o.customer.type === "dealer" ? "Dealer" : "Private"} · {o.customer.region}
                      </p>
                    </TD>
                    <TD className="whitespace-nowrap">
                      <p className="text-ink-700">{vehicleName(o)}</p>
                      <p className="font-mono text-[11px] tracking-tight text-ink-400">{o.vehicle.vin}</p>
                    </TD>
                    <TD className="whitespace-nowrap">
                      <p className="text-ink-700">{o.voyage.vessel.replace("MV ", "")}</p>
                      <p className="text-caption">
                        {o.voyage.originPort} → {o.voyage.destinationPort}
                      </p>
                    </TD>
                    <TD>
                      <StatusBadge order={o} />
                    </TD>
                    <TD align="right">
                      <Link href={`/queue/${o.id}`} className="inline-flex items-center gap-1 text-[13px] font-medium text-brand-600 hover:text-brand-700">
                        Open <ArrowRight className="size-3.5" />
                      </Link>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
            <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="orders" />
          </>
        )}
      </section>
      {open.length > 0 ? (
        // The panel keeps its own bottom margin for the Exceptions page; the page gap spaces it here.
        <div className="[&>section]:mb-0">
          <ImportRowsPanel db={db} user={user} batchId={batch.id} stay title="Rows to fix" />
        </div>
      ) : (
        rows.length > 0 && (
          <p className="flex items-center gap-2 rounded-2xl border border-sage-200 bg-sage-50/60 px-4 py-3 text-[13px] text-sage-800">
            <CircleCheck className="size-4" /> Every row with a problem is fixed or discarded.
          </p>
        )
      )}

    </>
  );
}
