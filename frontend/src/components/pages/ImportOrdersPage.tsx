/* eslint-disable @next/next/no-img-element -- vehicle photos are data URLs read out of a zip */
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { readSheet } from "read-excel-file/browser";
import { AlertTriangle, ArrowRight, Ban, BookOpenCheck, CheckCircle2, CircleCheck, ClipboardCheck, Download, FileSpreadsheet, FileUp, FileX2, History, ImageOff, Images, Info, LayoutList, Lock, PencilLine, SkipForward, Sparkles, Trash2, Undo2, X } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { FilePickButton } from "@/components/domain/FilePickButton";
import {
  ORDER_FIELDS,
  parseCsv,
  parseImportSheet,
  resolveRowTargetQueue,
  toDelimited,
  valueNzdOf,
  type ParsedImportRow,
  type SheetColumns,
} from "@/domain/imports";
import { WorkflowError } from "@/domain/workflow";
import { PermissionError } from "@/domain/permissions";
import { clearImportHistory, runStagedImport } from "@/store/db";
import { ROLE_LABELS, type SessionUser } from "@/types/auth";
import type { Database, ImportBatch } from "@/types/domain";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { BulkRowFixModal, FieldRulesModal } from "@/components/domain/BulkRowFixModal";
import { SAMPLE_SHEET_NAME, sampleSheetRows, templateSheetRows } from "@/mocks/sampleVehicleSheet";
import { TableSearch } from "@/components/layout/PageSection";
import { money, plural, relative } from "@/lib/format";
import { userName } from "@/domain/selectors";

function saveBlob(fileName: string, body: string, mime: string) {
  const url = URL.createObjectURL(new Blob([body], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** The column template as a comma-separated file: every column, with ten vehicles filled in. */
export function downloadTemplate() {
  saveBlob("autohub-vehicle-template.csv", toDelimited(templateSheetRows(), ","), "text/csv");
}

/** The same template, tab-separated, for anyone pasting straight out of another system. */
export function downloadTemplateTsv() {
  saveBlob("autohub-vehicle-template.tsv", toDelimited(templateSheetRows(), "\t"), "text/tab-separated-values");
}

/** The same template as a workbook, for Excel users. */
export async function downloadTemplateXlsx() {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(templateSheetRows()), "Vehicles");
  XLSX.writeFile(wb, "autohub-vehicle-template.xlsx");
}

export function downloadCsvFile(fileName: string, rows: string[][]) {
  const esc = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const body = rows.map((r) => r.map(esc).join(",")).join("\n") + "\n";
  const url = URL.createObjectURL(new Blob([body], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

/** Blocked rows, one line per thing to put right, so the list can be worked through off-screen. */
function downloadBlockedCsv(sourceName: string, blocked: { row: ParsedImportRow }[]) {
  const base = sourceName.replace(/\.[^.]+$/, "");
  const header = ["Row", "Ref. no.", "Chassis no.", "Field", "Issue"];
  const lines = blocked.flatMap(({ row }) =>
    (row.issues.length ? row.issues : [{ label: "Row", message: "Blocked" }]).map((i) => [
      String(row.rowNo),
      row.data.source_ref ?? "",
      row.data.vin ?? "",
      i.label,
      i.message,
    ]),
  );
  downloadCsvFile(`${base}-blocked-rows.csv`, [header, ...lines]);
}

/** Why a whole file was refused (nothing imported), shown under the drop zone. */
export type UploadProblem = { fileName: string; message: string; missing: string[] };

const MAX_DATA_BYTES = 2 * 1024 * 1024;

/** What the reader accepts. Anything delimited is read as text; workbooks go through a sheet reader. */
const DATA_FILE_RE = /\.(xlsx|xls|csv|tsv|txt)$/i;
const DATA_ACCEPT = ".xlsx,.xls,.csv,.tsv,.txt";

function formatSheetCell(cell: unknown, localDate = false): string {
  if (cell === null || cell === undefined) return "";
  if (cell instanceof Date) {
    if (localDate) {
      return `${cell.getFullYear()}-${String(cell.getMonth() + 1).padStart(2, "0")}-${String(cell.getDate()).padStart(2, "0")}`;
    }
    return cell.toISOString().slice(0, 10);
  }
  return String(cell);
}

async function parseDataFile(file: File): Promise<string[][]> {
  if (/\.xlsx$/i.test(file.name)) {
    const sheet = await readSheet(file);
    return sheet.map((row) => row.map((cell) => formatSheetCell(cell, false)));
  }
  if (/\.xls$/i.test(file.name)) {
    const XLSX = await import("xlsx");
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
    const first = wb.SheetNames[0];
    if (!first) return [];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[first], { header: 1, defval: "" });
    return rows.map((row) => row.map((cell) => formatSheetCell(cell, true)));
  }
  return parseCsv(await file.text());
}

/** A row that is good to go, with the queue it will land in. */
export type ReadyRow = { row: ParsedImportRow; queue: ReturnType<typeof resolveRowTargetQueue>; fixed: boolean };
/** A row held back until something is put right or it is skipped. */
export type BlockedRow = { row: ParsedImportRow; fixed: boolean };
/** What the last upload did, shown in place of sending anyone to another page. */
export type LastRun = { fileName: string; created: number; blocked: number; skipped: number; value: number; to: string; accounts: number };

/**
 * Upload Vehicle Bulk Data File.
 *
 * Reads the file, checks every row against the Create order rules, and holds the result on
 * screen to review. Ready rows go to Price & PO on submit; blocked rows get fixed or skipped
 * here, or go to Exceptions.
 *
 * Fixes, skips and the port of loading fallback all live in this hook and count for this
 * upload only — the file that was uploaded is never rewritten.
 */
function useBulkDataUpload(db: Database, user: SessionUser) {
  const [busyData, setBusyData] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [problem, setProblem] = useState<UploadProblem | null>(null);
  const [rawFile, setRawFile] = useState<{ name: string; rawRows: string[][] } | null>(null);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [defaultPol, setDefaultPol] = useState("");
  const [overrides, setOverrides] = useState<Record<number, Record<string, string>>>({});
  const [fixedRows, setFixedRows] = useState<number[]>([]);
  const [skippedRows, setSkippedRows] = useState<number[]>([]);
  const [lastRun, setLastRun] = useState<LastRun | null>(null);

  /** Put the screen back to an empty desk, ready for the next file. */
  function clearDataFile() {
    setRawFile(null);
    setOverrides({});
    setFixedRows([]);
    setSkippedRows([]);
    setDefaultPol("");
    setUpdateExisting(false);
  }

  function load(name: string, rawRows: string[][]) {
    setProblem(null);
    setLastRun(null);
    setOverrides({});
    setFixedRows([]);
    setSkippedRows([]);
    setDefaultPol("");
    setUpdateExisting(false);
    try {
      // Read it once up front, so a file we cannot make sense of is turned away on the spot.
      parseImportSheet(db, { id: user.id, role: user.role }, rawRows);
      setRawFile({ name, rawRows });
    } catch (e) {
      setRawFile(null);
      const message = e instanceof WorkflowError || e instanceof PermissionError ? e.message : "The file couldn't be read.";
      const m = /^Missing columns: (.+?)\./.exec(message);
      setProblem(
        m
          ? {
              fileName: name,
              message: "Too little of this file could be recognised to read it, so nothing was staged. Start from the template, or add these columns and upload it again.",
              missing: m[1].split(", "),
            }
          : { fileName: name, message, missing: [] },
      );
    }
  }

  async function pickDataFile(file: File) {
    setProblem(null);
    if (!DATA_FILE_RE.test(file.name)) {
      setRawFile(null);
      setProblem({ fileName: file.name, message: "Upload an .xlsx, .xls, .csv, .tsv or .txt file.", missing: [] });
      return;
    }
    if (file.size > MAX_DATA_BYTES) {
      setRawFile(null);
      setProblem({ fileName: file.name, message: "The file is larger than 2 MB. Split it and upload the parts one after another.", missing: [] });
      return;
    }
    setBusyData(true);
    try {
      load(file.name, await parseDataFile(file));
    } catch {
      setRawFile(null);
      setProblem({ fileName: file.name, message: "The file couldn't be read.", missing: [] });
    } finally {
      setBusyData(false);
    }
  }

  /** Loads a small ready-made file, so the review step can be tried without building one. */
  function loadSample() {
    load(SAMPLE_SHEET_NAME, sampleSheetRows());
  }

  const sheet = useMemo(() => {
    if (!rawFile) return null;
    try {
      const parsed = parseImportSheet(db, { id: user.id, role: user.role }, rawFile.rawRows, {
        updateExisting,
        defaults: { origin_port: defaultPol },
        overrides,
      });
      return { name: rawFile.name, ...parsed };
    } catch {
      return null;
    }
  }, [rawFile, db, user.id, user.role, updateExisting, defaultPol, overrides]);

  const existingVinSet = useMemo(() => new Set(db.orders.map((o) => o.vehicle.vin.trim().toUpperCase())), [db.orders]);
  const existingMatchesCount = useMemo(
    () => (sheet ? sheet.rows.filter((r) => r.vin && existingVinSet.has(r.vin)).length : 0),
    [sheet, existingVinSet],
  );

  const skipped = useMemo(() => new Set(skippedRows), [skippedRows]);
  const fixed = useMemo(() => new Set(fixedRows), [fixedRows]);

  const staged = useMemo(() => {
    if (!sheet) return null;
    const ready: ReadyRow[] = [];
    const blocked: BlockedRow[] = [];
    const left: ParsedImportRow[] = [];

    for (const row of sheet.rows) {
      if (skipped.has(row.rowNo)) {
        left.push(row);
        continue;
      }
      if (row.valid) ready.push({ row, queue: resolveRowTargetQueue(row.data), fixed: fixed.has(row.rowNo) });
      else blocked.push({ row, fixed: fixed.has(row.rowNo) });
    }
    // Rows just put right sit at the top of Ready, so the fix is plain to see.
    ready.sort((a, b) => Number(b.fixed) - Number(a.fixed) || a.row.rowNo - b.row.rowNo);

    return { ready, blocked, skipped: left, rows: sheet.rows, columns: sheet.columns };
  }, [sheet, skipped, fixed]);

  async function commit(sendBlocked: boolean) {
    if (!sheet || !staged) return false;
    setCommitting(true);
    try {
      // Only checked ready rows are created; blocked rows never enter a work queue.
      const readyPayload = staged.ready.map(({ row }) => ({
        rowNo: row.rowNo,
        data: row.data,
        ...(row.existingOrderId ? { existingOrderId: row.existingOrderId } : {}),
      }));
      const blockedPayload = sendBlocked
        ? staged.blocked.map(({ row }) => ({ rowNo: row.rowNo, data: row.data, errors: row.errors }))
        : [];
      const allDefaultPo =
        staged.ready.length > 0 &&
        staged.ready.every(({ queue, row }) => !row.existingOrderId && queue.targetStage === "pricing" && queue.ownerRole === "employee");
      const roles = Array.from(new Set(staged.ready.map(({ queue }) => ROLE_LABELS[queue.ownerRole])));
      const value = staged.ready.reduce((sum, { row }) => sum + valueNzdOf(row.data.price ?? "", row.data.currency ?? ""), 0);
      const skippedCount = staged.skipped.length;

      const res = runStagedImport({ id: user.id, role: user.role }, sheet.name, {
        ready: readyPayload,
        flagged: blockedPayload,
        updateExisting,
      });

      // The upload finishes here — the outcome is shown in place rather than on another page.
      setLastRun({
        fileName: sheet.name,
        created: res.batch.created,
        blocked: res.batch.failed,
        skipped: skippedCount,
        accounts: res.accounts.length,
        value,
        to: res.batch.created > 0 ? (allDefaultPo ? "Price & PO" : roles.join(" · ")) : "Exceptions",
      });
      const tail = res.batch.failed ? ` · ${plural(res.batch.failed, "blocked row")} to Exceptions` : "";
      if (res.batch.created > 0) {
        toast.success(allDefaultPo ? "Sent to Price & PO" : "Sent to their queues", `${plural(res.batch.created, "order")}${tail}`);
      } else {
        toast.success("Sent to Exceptions", `${plural(res.batch.failed, "blocked row")} to work through`);
      }
      clearDataFile();
      return true;
    } catch (e) {
      const message = e instanceof WorkflowError || e instanceof PermissionError ? e.message : "The upload couldn't be completed.";
      setProblem({ fileName: sheet.name, message, missing: [] });
      return false;
    } finally {
      setCommitting(false);
    }
  }

  return {
    busyData,
    committing,
    problem,
    clearProblem: () => setProblem(null),
    sheet,
    staged,
    lastRun,
    dismissLastRun: () => setLastRun(null),
    existingMatchesCount,
    updateExisting,
    setUpdateExisting,
    defaultPol,
    setDefaultPol,
    pickDataFile,
    loadSample,
    clearDataFile,
    applyFix: (rowNo: number, data: Record<string, string>) => {
      setOverrides((o) => ({ ...o, [rowNo]: data }));
      setFixedRows((f) => (f.includes(rowNo) ? f : [...f, rowNo]));
      setSkippedRows((k) => k.filter((n) => n !== rowNo));
    },
    skipped,
    skipRow: (rowNo: number) => setSkippedRows((k) => (k.includes(rowNo) ? k : [...k, rowNo])),
    restoreRow: (rowNo: number) => setSkippedRows((k) => k.filter((n) => n !== rowNo)),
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
export function ParallelDropZone({ open, busy, onPick, onPickMultiple, multiple, accept, title, prompt, hint, buttonLabel, replaceLabel, icon, loaded, className }: DropZoneProps) {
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

type BulkTab = "ready" | "blocked" | "skipped" | "all" | "recent";
const COMPACT_TH = "sm:h-9 sm:px-3 sm:py-2 sm:text-[11px] sm:first:pl-4 sm:last:pr-4";
const COMPACT_TD = "sm:px-3 sm:py-2 sm:first:pl-4 sm:last:pr-4";

/** How many rows each kind of problem is holding up. */
export type IssueCount = { kind: string; label: string; count: number };

function IssuesBreakdown({
  issues,
  activeKind,
  onToggle,
}: {
  issues: IssueCount[];
  activeKind: string | null;
  onToggle: (kind: string) => void;
}) {
  if (!issues.length) return null;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      <span className="text-[11px] font-medium tracking-wide text-ink-400 uppercase">Issues:</span>
      {issues.slice(0, 8).map(({ kind, label, count }) => {
        const active = activeKind === kind;
        return (
          <button
            key={kind}
            type="button"
            onClick={() => onToggle(kind)}
            className={cn(
              "inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium ring-1 transition-colors ring-inset",
              active ? "bg-ink-900 text-white ring-ink-900" : "bg-red-50 text-red-700 ring-red-200 hover:bg-red-100",
            )}
          >
            <span className="max-w-[220px] truncate sm:max-w-[260px]">{label}</span>
            <span className={cn("shrink-0 tabular-nums", active ? "text-slate-300" : "opacity-75")}>{count.toLocaleString()}</span>
          </button>
        );
      })}
      {issues.length > 8 && <span className="text-[11.5px] text-ink-400">+{issues.length - 8} more</span>}
    </div>
  );
}

/** The ports we offer as the fallback, from the port of loading field's own list. */
const POL_SUGGESTIONS = ORDER_FIELDS.find((f) => f.key === "origin_port")?.suggestions ?? [];

/** Does this row answer the filter box? Chassis, buyer, reference, route — and its issues when asked. */
function rowMatches(row: ParsedImportRow, term: string, withIssues = false) {
  const fields = [
    String(row.rowNo),
    row.vin,
    row.data.source_ref,
    row.data.customer_name,
    row.data.email,
    row.data.make,
    row.data.model,
    row.data.year,
    row.data.origin_port,
    row.data.destination_port,
    ...(withIssues ? row.issues.map((i) => i.message) : []),
  ];
  return fields.some((v) => (v ?? "").toLowerCase().includes(term));
}

/** The vehicle as the review screen shows it: a photo if we have one, the name, then its references. */
function VehicleCell({ row, photo }: { row: ParsedImportRow; photo?: string }) {
  const name = [row.data.year, row.data.make, row.data.model].filter(Boolean).join(" ");
  const ref = row.data.source_ref?.trim();
  return (
    <div className="flex min-w-0 items-center gap-2.5">
      {photo ? (
        <img src={photo} alt={name || row.vin} loading="lazy" className="h-8 w-11 shrink-0 rounded-md object-cover ring-1 ring-slate-200" />
      ) : (
        <span className="flex h-8 w-11 shrink-0 items-center justify-center rounded-md bg-slate-50 text-ink-300 ring-1 ring-slate-200 ring-inset">
          <ImageOff className="size-3.5" />
        </span>
      )}
      <div className="min-w-0">
        <p className="truncate text-[12.5px] font-semibold text-ink-900">
          {name || "No vehicle named"}
          {row.data.grade ? <span className="ml-1.5 font-normal text-ink-400">{row.data.grade}</span> : null}
        </p>
        <p className="truncate font-mono text-[11px] text-ink-400">
          {ref ? `Ref ${ref}` : "No ref."} · {row.vin || "No chassis no."}
        </p>
      </div>
    </div>
  );
}

/** The row number, with a red mark when something is holding the row up. */
function RowNo({ n, blocked, skipped }: { n: number; blocked?: boolean; skipped?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {blocked && <span className="size-1.5 shrink-0 rounded-full bg-red-500" aria-hidden />}
      {skipped && <span className="size-1.5 shrink-0 rounded-full bg-slate-300" aria-hidden />}
      <span className="font-mono text-ink-500 tabular-nums">{n}</span>
    </span>
  );
}

/** Each thing wrong with a row: the field it is, then what to do about it. */
function IssueList({ issues }: { issues: ParsedImportRow["issues"] }) {
  return (
    <ul className="space-y-1">
      {issues.slice(0, 5).map((i, idx) => (
        <li key={idx} className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="shrink-0 rounded-md bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 ring-1 ring-red-100 ring-inset">{i.label}</span>
          <span className="text-[12px] text-ink-600">{i.message}</span>
        </li>
      ))}
      {issues.length > 5 && <li className="text-[11.5px] text-ink-400">+{issues.length - 5} more</li>}
    </ul>
  );
}

/** Skip, or put the row right without leaving the upload. */
function RowActions({ onSkip, onFix }: { onSkip: () => void; onFix: () => void }) {
  return (
    <div className="inline-flex items-center justify-end gap-1.5">
      <Button size="sm" variant="secondary" leftIcon={<SkipForward />} onClick={onSkip}>
        Skip
      </Button>
      <Button size="sm" leftIcon={<PencilLine />} onClick={onFix}>
        Fix row
      </Button>
    </div>
  );
}

/** One ready row, shared by the Ready tab and All rows so they never drift apart. */
function ReadyRowCells({
  row,
  queue,
  fixed,
  photo,
  onSkip,
}: {
  row: ParsedImportRow;
  queue: ReturnType<typeof resolveRowTargetQueue>;
  fixed: boolean;
  photo?: string;
  onSkip: (rowNo: number) => void;
}) {
  const landed = Number(row.data.landed_price ?? "");
  return (
    <TR>
      <TD className={cn(COMPACT_TD, "sm:w-16")}>
        <RowNo n={row.rowNo} />
        {(fixed || row.existingOrderId) && (
          <p className="mt-0.5 flex flex-wrap gap-1">
            {fixed && <Badge variant="success">Fixed</Badge>}
            {row.existingOrderId && <Badge variant="info">Update</Badge>}
          </p>
        )}
      </TD>
      <TD className={COMPACT_TD}>
        <VehicleCell row={row} photo={photo} />
      </TD>
      <TD className={cn(COMPACT_TD, "sm:max-w-[180px] sm:truncate text-ink-700")}>{row.data.customer_name || "\—"}</TD>
      <TD className={COMPACT_TD}>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant={queue.tone}>{queue.label}</Badge>
          <span className="text-[11px] font-medium text-ink-400">{ROLE_LABELS[queue.ownerRole]}</span>
        </div>
        <p className="mt-0.5 text-[11px] text-ink-400">
          {row.data.origin_port || "\—"} \→ {row.data.destination_port || "\—"}
        </p>
      </TD>
      <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-700 tabular-nums")} align="right">
        {row.data.price ? `${row.data.currency ?? ""}${Number(row.data.price).toLocaleString("en-NZ")}` : "\—"}
      </TD>
      <TD className={cn(COMPACT_TD, "whitespace-nowrap text-ink-600 tabular-nums")} align="right">
        {Number.isFinite(landed) && landed > 0 ? money(landed) : "\—"}
      </TD>
      <TD className={cn(COMPACT_TD, "whitespace-nowrap font-semibold text-ink-900 tabular-nums")} align="right">
        {money(valueNzdOf(row.data.price ?? "", row.data.currency ?? ""))}
      </TD>
      <TD className={COMPACT_TD} align="right">
        <Button size="sm" variant="ghost" leftIcon={<SkipForward />} onClick={() => onSkip(row.rowNo)}>
          Skip
        </Button>
      </TD>
    </TR>
  );
}

/** One headline number on the file review card. */
function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone: "ready" | "blocked" | "value" }) {
  const ring = tone === "ready" ? "ring-sage-200 bg-sage-50/50" : tone === "blocked" ? "ring-red-200 bg-red-50/50" : "ring-slate-200 bg-slate-50/70";
  const ink = tone === "ready" ? "text-sage-700" : tone === "blocked" ? "text-red-600" : "text-ink-900";
  return (
    <div className={cn("rounded-xl px-3.5 py-2.5 ring-1 ring-inset", ring)}>
      <p className="text-[10.5px] font-semibold tracking-[0.05em] text-ink-400 uppercase">{label}</p>
      <p className={cn("mt-0.5 text-[20px] leading-none font-semibold tracking-[-0.02em] tabular-nums", ink)}>{value}</p>
      {sub && <p className="mt-1 truncate text-[11.5px] text-ink-500">{sub}</p>}
    </div>
  );
}

/** A file-level note: columns skipped, columns missing, photos waiting. */
function FileNote({ tone, icon, children }: { tone: "info" | "warn" | "danger"; icon: React.ReactNode; children: React.ReactNode }) {
  const skin =
    tone === "danger"
      ? "border-red-200 bg-red-50/70 text-red-800"
      : tone === "warn"
        ? "border-amber-200 bg-amber-50/70 text-amber-900"
        : "border-slate-200 bg-slate-50/80 text-ink-700";
  return (
    <div className={cn("flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-[12.5px]", skin)}>
      <span className="mt-0.5 shrink-0 [&_svg]:size-4">{icon}</span>
      <p className="min-w-0">{children}</p>
    </div>
  );
}

/** Columns in the file that we don't use, and required columns it doesn't have. */
function ColumnNotes({ columns }: { columns: SheetColumns }) {
  if (!columns.ignored.length && !columns.missing.length) return null;
  return (
    <div className="mt-2.5 space-y-2">
      {columns.missing.length > 0 && (
        <FileNote tone="danger" icon={<Ban />}>
          Every row is blocked: this file has no{" "}
          <span className="font-medium">{columns.missing.join(", ")}</span> column. Add it and upload the file again, or fix the rows here one by one.
        </FileNote>
      )}
      {columns.ignored.length > 0 && (
        <FileNote tone="info" icon={<Info />}>
          {plural(columns.ignored.length, "column")} we don&apos;t use {columns.ignored.length === 1 ? "was" : "were"} skipped:{" "}
          <span className="font-mono text-[11.5px]">{columns.ignored.slice(0, 10).join(", ")}</span>
          {columns.ignored.length > 10 ? ` +${columns.ignored.length - 10} more` : ""}. They never hold an upload up.
        </FileNote>
      )}
    </div>
  );
}

/** Upload Vehicle Bulk Data File: read the file, review every row, send the ready ones on. */
export function BulkUpload({ db, user }: { db: Database; user: SessionUser }) {
  const {
    busyData,
    committing,
    problem,
    clearProblem,
    sheet,
    staged,
    lastRun,
    dismissLastRun,
    existingMatchesCount,
    updateExisting,
    setUpdateExisting,
    defaultPol,
    setDefaultPol,
    pickDataFile,
    loadSample,
    clearDataFile,
    applyFix,
    skipped,
    skipRow,
    restoreRow,
    commit,
  } = useBulkDataUpload(db, user);

  const [sendBlocked, setSendBlocked] = useState(true);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [clearTarget, setClearTarget] = useState<{ batch?: ImportBatch } | null>(null);
  const [tabPick, setTabPick] = useState<BulkTab | null>(null);
  const [search, setSearch] = useState("");
  const [reasonFilter, setReasonFilter] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [fixing, setFixing] = useState<ParsedImportRow | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);

  const open = db.settings.integrations.file_import !== "disabled";
  const recentBatches = useMemo(() => db.imports ?? [], [db.imports]);
  const pendingPhotoMap = useMemo(
    () => new Map((db.pendingImages ?? []).map((pi) => [pi.vin.trim().toUpperCase(), pi.images.length])),
    [db.pendingImages],
  );
  const orderById = useMemo(() => new Map(db.orders.map((o) => [o.id, o])), [db.orders]);
  // The first photo we hold for a chassis \— waiting in Bulk images, or already on its order.
  const waitingThumbs = useMemo(
    () => new Map((db.pendingImages ?? []).map((pi) => [pi.vin.trim().toUpperCase(), pi.images[0]?.url])),
    [db.pendingImages],
  );
  const photoFor = (row: ParsedImportRow) =>
    waitingThumbs.get(row.vin) ?? (row.existingOrderId ? orderById.get(row.existingOrderId)?.vehicle.images?.[0]?.url : undefined);

  const readyCount = staged?.ready.length ?? 0;
  const blockedCount = staged?.blocked.length ?? 0;
  const skippedCount = staged?.skipped.length ?? 0;
  const totalRows = staged?.rows.length ?? 0;
  const updateCount = staged?.ready.filter(({ row }) => !!row.existingOrderId).length ?? 0;
  const newCount = readyCount - updateCount;
  const fixedCount = staged?.ready.filter((r) => r.fixed).length ?? 0;

  // Customs value of the ready rows, worked out in NZD the same way the order itself is.
  const readyValue = useMemo(
    () => (staged ? staged.ready.reduce((sum, { row }) => sum + valueNzdOf(row.data.price ?? "", row.data.currency ?? ""), 0) : 0),
    [staged],
  );
  // Rows held up only because the chassis is already on an order — one tick sends them as updates.
  const onExistingOrder = useMemo(
    () => (staged ? staged.blocked.filter(({ row }) => row.issues.some((i) => i.kind === "vin_on_order")).length : 0),
    [staged],
  );
  const photosWaiting = useMemo(
    () => (staged ? staged.ready.filter(({ row }) => (pendingPhotoMap.get(row.vin) ?? 0) > 0).length : 0),
    [staged, pendingPhotoMap],
  );

  const allDefaultPo =
    !!staged?.ready.length &&
    staged.ready.every(({ queue, row }) => !row.existingOrderId && queue.targetStage === "pricing" && queue.ownerRole === "employee");
  const targetRolesLabel = useMemo(() => {
    if (!staged?.ready.length) return "Exceptions";
    return Array.from(new Set(staged.ready.map(({ queue }) => ROLE_LABELS[queue.ownerRole]))).join(" · ");
  }, [staged]);

  // What is holding rows up, most common first.
  const breakdown = useMemo(() => {
    if (!staged) return [] as IssueCount[];
    const counts = new Map<string, IssueCount>();
    for (const { row } of staged.blocked) {
      // One row can only count once towards a kind, however many of its fields are at fault.
      for (const kind of new Set(row.issues.map((i) => i.kind))) {
        const issue = row.issues.find((i) => i.kind === kind)!;
        const seen = counts.get(kind);
        if (seen) seen.count += 1;
        else counts.set(kind, { kind, label: issue.summary, count: 1 });
      }
    }
    return Array.from(counts.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [staged]);

  const activeTab: BulkTab = useMemo(() => {
    if (tabPick === "recent") return "recent";
    if (!staged) return "recent";
    if (tabPick) return tabPick;
    return readyCount > 0 ? "ready" : blockedCount > 0 ? "blocked" : "all";
  }, [tabPick, staged, readyCount, blockedCount]);

  function selectTab(next: BulkTab) {
    setTabPick(next);
    setPage(1);
    if (next !== "blocked") setReasonFilter(null);
  }

  function toggleReasonFilter(reason: string) {
    setReasonFilter((cur) => (cur === reason ? null : reason));
    setTabPick("blocked");
    setPage(1);
  }

  const term = search.trim().toLowerCase();

  const filteredReady = useMemo(() => (!staged ? [] : !term ? staged.ready : staged.ready.filter(({ row }) => rowMatches(row, term))), [staged, term]);
  const filteredBlocked = useMemo(() => {
    if (!staged) return [];
    return staged.blocked.filter(({ row }) => {
      if (reasonFilter && !row.issues.some((i) => i.kind === reasonFilter)) return false;
      return !term || rowMatches(row, term, true);
    });
  }, [staged, reasonFilter, term]);
  const filteredSkipped = useMemo(() => (!staged ? [] : !term ? staged.skipped : staged.skipped.filter((row) => rowMatches(row, term))), [staged, term]);
  // Blocked first, then ready, then anything skipped \— the order you would work in.
  const filteredAll = useMemo(() => {
    if (!staged) return [];
    const rows = term ? staged.rows.filter((row) => rowMatches(row, term, true)) : staged.rows;
    const rank = (row: ParsedImportRow) => (skipped.has(row.rowNo) ? 2 : row.valid ? 1 : 0);
    return [...rows].sort((a, b) => rank(a) - rank(b) || a.rowNo - b.rowNo);
  }, [staged, term, skipped]);
  const filteredRecent = useMemo(() => {
    if (!term) return recentBatches;
    return recentBatches.filter((b) => b.fileName.toLowerCase().includes(term) || userName(db, b.by).toLowerCase().includes(term));
  }, [recentBatches, term, db]);

  const fixedSet = useMemo(() => new Set([...(staged?.ready ?? []).filter((r) => r.fixed).map((r) => r.row.rowNo), ...(staged?.blocked ?? []).filter((r) => r.fixed).map((r) => r.row.rowNo)]), [staged]);

  const activeTotal =
    activeTab === "ready"
      ? filteredReady.length
      : activeTab === "blocked"
        ? filteredBlocked.length
        : activeTab === "skipped"
          ? filteredSkipped.length
          : activeTab === "all"
            ? filteredAll.length
            : filteredRecent.length;

  const safePage = Math.min(page, Math.max(1, Math.ceil(activeTotal / pageSize)));
  const sliceStart = (safePage - 1) * pageSize;
  const sliceEnd = sliceStart + pageSize;

  const canCommit = !!staged && !committing && (readyCount > 0 || (sendBlocked && blockedCount > 0));
  const commitLabel = committing
    ? "Sending…"
    : readyCount > 0
      ? allDefaultPo
        ? `Send ${readyCount.toLocaleString()} to Price & PO`
        : `Send ${readyCount.toLocaleString()} to their queues`
      : `Send ${blockedCount.toLocaleString()} to Exceptions`;

  const pct = (n: number) => (totalRows ? `${((n / totalRows) * 100).toFixed(totalRows >= 100 ? 1 : 0)}%` : "0%");
  const readyPct = totalRows ? (readyCount / totalRows) * 100 : 0;
  const blockedPct = totalRows ? (blockedCount / totalRows) * 100 : 0;
  const skippedPct = totalRows ? (skippedCount / totalRows) * 100 : 0;

  return (
    <div className="space-y-3">
      {/* The file card: what was uploaded, how it is read, and how to replace or clear it. */}
      <section className={cn(cardSurface, "p-3 hover:translate-y-0")}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
          <p className="text-[12px] text-ink-500">
            Row 1 is the column headings. Ready rows go straight to Price &amp; PO.
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" onClick={() => setRulesOpen(true)} className={cn(buttonClasses("ghost", "sm"), "h-7 shrink-0 px-2.5 text-[12px]")}>
              <BookOpenCheck className="size-3.5" /> Column rules
            </button>
            <Link href="/orders/images" className={cn(buttonClasses("secondary", "sm"), "h-7 shrink-0 px-2.5 text-[12px]")}>
              <Images className="size-3.5" /> Bulk upload images
            </Link>
            <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg bg-slate-50 px-1.5 ring-1 ring-slate-200 ring-inset">
              <span className="pl-1 text-[11px] font-medium text-ink-400">Template · 10 rows</span>
              <button type="button" onClick={() => void downloadTemplateXlsx()} className="rounded-md px-1.5 py-0.5 font-mono text-[11.5px] font-medium text-ink-700 hover:bg-white hover:text-brand-700">
                .xlsx
              </button>
              <button type="button" onClick={downloadTemplate} className="rounded-md px-1.5 py-0.5 font-mono text-[11.5px] font-medium text-ink-700 hover:bg-white hover:text-brand-700">
                .csv
              </button>
              <button type="button" onClick={downloadTemplateTsv} className="rounded-md px-1.5 py-0.5 font-mono text-[11.5px] font-medium text-ink-700 hover:bg-white hover:text-brand-700">
                .tsv
              </button>
            </span>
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
          <>
            <ParallelDropZone
              open={open}
              busy={busyData}
              onPick={pickDataFile}
              accept={DATA_ACCEPT}
              icon={<FileSpreadsheet className="size-4" />}
              title="Vehicle bulk data file"
              prompt="Drop .xlsx, .xls, .csv, .tsv or .txt here"
              hint=".xlsx · .xls · .csv · .tsv · .txt (≤ 2 MB)"
              buttonLabel="Choose file"
              loaded={sheet ? { name: sheet.name, meta: `${sheet.rows.length.toLocaleString()} rows read`, onClear: clearDataFile } : null}
            />
            {!sheet && !busyData && (
              <div className="mt-2 flex flex-wrap items-center gap-2 px-1">
                <button type="button" onClick={loadSample} className={cn(buttonClasses("ghost", "sm"), "h-7 px-2.5 text-[12px]")}>
                  <Sparkles className="size-3.5" /> Try a sample
                </button>
                <span className="text-[11.5px] text-ink-400">Eight vehicles, two of them deliberately imperfect, so the review step can be tried first.</span>
              </div>
            )}
            {sheet && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 px-1">
                <label className="flex items-center gap-2 text-[12px] text-ink-600">
                  Port of loading for blank rows
                  <select
                    value={defaultPol}
                    onChange={(e) => {
                      setDefaultPol(e.target.value);
                      setPage(1);
                    }}
                    className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-[12px] font-medium text-ink-800 focus:border-brand-400 focus:ring-2 focus:ring-brand-500/20 focus:outline-none"
                  >
                    <option value="">Leave as the file has it</option>
                    {POL_SUGGESTIONS.map((port) => (
                      <option key={port} value={port}>
                        {port}
                      </option>
                    ))}
                  </select>
                </label>
                <span className="text-[11.5px] text-ink-400">Only fills rows that left it empty. This upload only.</span>
              </div>
            )}
            {sheet && <ColumnNotes columns={sheet.columns} />}
          </>
        )}
      </section>

      {problem && <UploadProblemCard problem={problem} onClose={clearProblem} />}

      {/* What the last upload did. Nobody is sent to another page to find out. */}
      {lastRun && !sheet && (
        <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
          <div className="flex flex-col gap-3 border-l-[3px] border-sage-500 bg-sage-50/40 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-white text-sage-600 ring-1 ring-sage-200 ring-inset">
                <CircleCheck className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="text-[13.5px] font-semibold text-ink-900">
                  {lastRun.created > 0 ? `${plural(lastRun.created, "order")} sent to ${lastRun.to}` : `${plural(lastRun.blocked, "blocked row")} sent to Exceptions`}
                </p>
                <p className="truncate text-[12px] text-ink-500">
                  <span className="font-mono">{lastRun.fileName}</span>
                  {lastRun.created > 0 ? ` · ${money(lastRun.value)} customs value` : ""}
                  {lastRun.created > 0 && lastRun.blocked > 0 ? ` · ${plural(lastRun.blocked, "blocked row")} to Exceptions` : ""}
                  {lastRun.skipped > 0 ? ` · ${plural(lastRun.skipped, "row")} skipped` : ""}
                </p>
                {lastRun.accounts > 0 && (
                  <p className="mt-0.5 text-[12px] text-ink-500">
                    {plural(lastRun.accounts, "buyer")} got portal access — their temporary password was emailed to them.
                  </p>
                )}
              </div>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {lastRun.created > 0 && (
                <Link href="/queue?group=po" className={cn(buttonClasses("secondary", "sm"), "h-8")}>
                  Open Price &amp; PO <ArrowRight className="size-3.5" />
                </Link>
              )}
              <button type="button" onClick={dismissLastRun} className={cn(buttonClasses("ghost", "sm"), "h-8")}>
                Dismiss
              </button>
            </div>
          </div>
        </section>
      )}

      {/* What the file adds up to, and the one button that sends it on. */}
      {staged && sheet && (
        <section className={cn(cardSurface, "px-3.5 py-3 sm:px-4 hover:translate-y-0")}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Tile
              tone="ready"
              label="Ready"
              value={readyCount.toLocaleString()}
              sub={`${newCount.toLocaleString()} new · ${updateCount.toLocaleString()} update${fixedCount ? ` · ${fixedCount} fixed` : ""}`}
            />
            <Tile tone="blocked" label="Blocked" value={blockedCount.toLocaleString()} sub={blockedCount ? "Fix or skip each one" : "Nothing held up"} />
            <Tile tone="value" label="Customs value · ready" value={money(readyValue)} sub="In NZD · photos attach from Bulk upload images" />
          </div>

          <div className="mt-3 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 sm:flex sm:flex-wrap sm:items-center sm:gap-x-5 sm:gap-y-1.5">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[11px] font-medium tracking-wide text-ink-400 uppercase">Rows</span>
                <span className="text-[17px] font-semibold text-ink-900 tabular-nums sm:text-[18px]">{totalRows.toLocaleString()}</span>
              </div>
              <span className="hidden h-5 w-px bg-line sm:block" />
              <Stat tone="bg-sage-500" ink="text-sage-700" label="Ready" value={readyCount} pct={pct(readyCount)} />
              <Stat tone="bg-red-500" ink="text-red-600" label="Blocked" value={blockedCount} pct={pct(blockedCount)} />
              {skippedCount > 0 && <Stat tone="bg-slate-400" ink="text-ink-700" label="Skipped" value={skippedCount} pct={pct(skippedCount)} />}
            </div>

            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 lg:shrink-0">
              {existingMatchesCount > 0 && (
                <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-ink-700">
                  <input
                    type="checkbox"
                    checked={updateExisting}
                    onChange={(e) => {
                      setUpdateExisting(e.target.checked);
                      setPage(1);
                    }}
                    className="size-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  Update matching chassis ({existingMatchesCount})
                </label>
              )}
              {blockedCount > 0 && (
                <label className="flex cursor-pointer items-center gap-1.5 text-[12.5px] text-ink-700">
                  <input
                    type="checkbox"
                    checked={sendBlocked}
                    onChange={(e) => setSendBlocked(e.target.checked)}
                    className="size-3.5 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                  />
                  Send blocked rows to Exceptions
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

          <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-100" role="img" aria-label="How the rows split">
            {readyPct > 0 && <div className="bg-sage-500 transition-all duration-300" style={{ width: `${readyPct}%` }} title={`Ready: ${readyCount}`} />}
            {blockedPct > 0 && <div className="bg-red-500 transition-all duration-300" style={{ width: `${blockedPct}%` }} title={`Blocked: ${blockedCount}`} />}
            {skippedPct > 0 && <div className="bg-slate-400 transition-all duration-300" style={{ width: `${skippedPct}%` }} title={`Skipped: ${skippedCount}`} />}
          </div>

          <IssuesBreakdown issues={breakdown} activeKind={reasonFilter} onToggle={toggleReasonFilter} />
        </section>
      )}

      {/* Ready / Blocked / Skipped / All rows — plus earlier uploads. */}
      {(staged || recentBatches.length > 0) && (
        <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
          <div className="flex flex-col gap-2.5 border-b border-line bg-slate-50/70 px-3.5 py-2.5 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex max-w-full items-center gap-1 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0" role="tablist">
              {staged && (
                <>
                  <TabButton active={activeTab === "ready"} onClick={() => selectTab("ready")} icon={<CheckCircle2 className="size-3.5 text-sage-600" />} label="Ready" count={readyCount} tone="success" />
                  <TabButton active={activeTab === "blocked"} onClick={() => selectTab("blocked")} icon={<Ban className="size-3.5 text-red-600" />} label="Blocked" count={blockedCount} tone={blockedCount ? "danger" : "neutral"} />
                  <TabButton active={activeTab === "skipped"} onClick={() => selectTab("skipped")} icon={<SkipForward className="size-3.5 text-ink-500" />} label="Skipped" count={skippedCount} tone="neutral" />
                  <TabButton active={activeTab === "all"} onClick={() => selectTab("all")} icon={<LayoutList className="size-3.5 text-ink-500" />} label="All rows" count={totalRows} tone="neutral" />
                </>
              )}
              <TabButton active={activeTab === "recent"} onClick={() => selectTab("recent")} icon={<History className="size-3.5 text-ink-500" />} label="Recent uploads" count={recentBatches.length} tone="neutral" />
            </div>

            <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-center lg:w-auto lg:shrink-0">
              {reasonFilter && activeTab === "blocked" && (
                <button
                  type="button"
                  onClick={() => setReasonFilter(null)}
                  className="inline-flex h-8 max-w-full items-center gap-1.5 self-start rounded-lg bg-slate-100 px-2.5 text-[12px] font-medium text-ink-700 hover:bg-slate-200 sm:self-auto"
                >
                  <span className="max-w-[200px] truncate">{breakdown.find((b) => b.kind === reasonFilter)?.label ?? reasonFilter}</span>
                  <X className="size-3.5 shrink-0" />
                </button>
              )}
              <TableSearch
                value={search}
                onChange={(v) => {
                  setSearch(v);
                  setPage(1);
                }}
                placeholder="Filter by chassis, buyer, ref, row…"
              />
              {activeTab === "blocked" && blockedCount > 0 && sheet && (
                <button
                  type="button"
                  onClick={() => downloadBlockedCsv(sheet.name, filteredBlocked)}
                  className={cn(buttonClasses("secondary", "sm"), "h-9 w-full shrink-0 justify-center sm:w-auto")}
                >
                  <Download className="size-3.5" /> Export blocked ({filteredBlocked.length.toLocaleString()})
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

          {/* Ready — everything these rows will become, and a way to drop one. */}
          {activeTab === "ready" && staged && (
            filteredReady.length === 0 ? (
              <p className="px-6 py-8 text-center text-[13px] text-ink-400">
                {readyCount === 0 ? "Nothing is ready yet — work through the Blocked tab." : "No ready rows match this search."}
              </p>
            ) : (
              <>
                {photosWaiting > 0 && (
                  <div className="border-b border-sage-100 bg-sage-50/60 px-4 py-2 text-[12px] text-sage-800">
                    {plural(photosWaiting, "ready row")} already {photosWaiting === 1 ? "has" : "have"} photos waiting in Bulk images — they attach when the orders are created.
                  </div>
                )}
                <Table>
                  <THead>
                    <tr>
                      <TH className={cn(COMPACT_TH, "sm:w-16")}>Row</TH>
                      <TH className={COMPACT_TH}>Vehicle</TH>
                      <TH className={COMPACT_TH}>Buyer</TH>
                      <TH className={COMPACT_TH}>Goes to</TH>
                      <TH className={COMPACT_TH} align="right">Price</TH>
                      <TH className={COMPACT_TH} align="right">Landed</TH>
                      <TH className={COMPACT_TH} align="right">Customs value</TH>
                      <TH className={COMPACT_TH} align="right">Action</TH>
                    </tr>
                  </THead>
                  <TBody>
                    {filteredReady.slice(sliceStart, sliceEnd).map(({ row, queue, fixed }) => (
                      <ReadyRowCells key={row.rowNo} row={row} queue={queue} fixed={fixed} photo={photoFor(row)} onSkip={skipRow} />
                    ))}
                  </TBody>
                </Table>
              </>
            )
          )}

          {/* Blocked — what is wrong, and the two ways out of it. */}
          {activeTab === "blocked" && staged && (
            filteredBlocked.length === 0 ? (
              <p className="px-6 py-8 text-center text-[13px] text-ink-400">
                {blockedCount === 0 ? "Nothing is held up — every row passed the checks." : "No blocked rows match your filter."}
              </p>
            ) : (
              <>
                <div className="flex items-start gap-2.5 border-b border-red-100 bg-red-50/60 px-4 py-2.5">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" />
                  <p className="text-[12.5px] text-red-800">
                    These rows have something missing or not valid. <span className="font-semibold">Fix row</span> puts it right here,{" "}
                    <span className="font-semibold">Skip</span> leaves it out of this upload, or correct the file and choose{" "}
                    <span className="font-semibold">Replace</span>.
                  </p>
                </div>
                {onExistingOrder > 0 && !updateExisting && (
                  <div className="flex flex-col gap-2 border-b border-amber-100 bg-amber-50/70 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-[12.5px] text-amber-900">
                      <span className="font-semibold">{plural(onExistingOrder, "row")}</span> carry a chassis that is already on an order. They can go through as updates
                      instead.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setUpdateExisting(true);
                        setPage(1);
                      }}
                      className={cn(buttonClasses("secondary", "sm"), "h-8 shrink-0 justify-center")}
                    >
                      Update the matching orders
                    </button>
                  </div>
                )}
                <Table>
                  <THead>
                    <tr>
                      <TH className={cn(COMPACT_TH, "sm:w-16")}>Row</TH>
                      <TH className={COMPACT_TH}>Vehicle</TH>
                      <TH className={COMPACT_TH}>Issue in the file</TH>
                      <TH className={COMPACT_TH} align="right">Action</TH>
                    </tr>
                  </THead>
                  <TBody>
                    {filteredBlocked.slice(sliceStart, sliceEnd).map(({ row, fixed }) => (
                      <TR key={row.rowNo}>
                        <TD className={cn(COMPACT_TD, "sm:w-16")}>
                          <RowNo n={row.rowNo} blocked />
                          {fixed && (
                            <p className="mt-0.5">
                              <Badge variant="warning">Edited</Badge>
                            </p>
                          )}
                        </TD>
                        <TD className={COMPACT_TD}>
                          <VehicleCell row={row} photo={photoFor(row)} />
                        </TD>
                        <TD className={COMPACT_TD}>
                          <IssueList issues={row.issues} />
                        </TD>
                        <TD className={COMPACT_TD} align="right">
                          <RowActions onSkip={() => skipRow(row.rowNo)} onFix={() => setFixing(row)} />
                        </TD>
                      </TR>
                    ))}
                  </TBody>
                </Table>
              </>
            )
          )}

          {/* Skipped — left out of this upload, and easy to put back. */}
          {activeTab === "skipped" && staged && (
            filteredSkipped.length === 0 ? (
              <p className="px-6 py-8 text-center text-[13px] text-ink-400">
                {skippedCount === 0 ? "Nothing has been skipped. Skipping leaves a row out of this upload without changing the file." : "No skipped rows match this search."}
              </p>
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH className={cn(COMPACT_TH, "sm:w-16")}>Row</TH>
                    <TH className={COMPACT_TH}>Vehicle</TH>
                    <TH className={COMPACT_TH}>Buyer</TH>
                    <TH className={COMPACT_TH}>Was</TH>
                    <TH className={COMPACT_TH} align="right">Action</TH>
                  </tr>
                </THead>
                <TBody>
                  {filteredSkipped.slice(sliceStart, sliceEnd).map((row) => (
                    <TR key={row.rowNo}>
                      <TD className={cn(COMPACT_TD, "sm:w-16")}>
                        <RowNo n={row.rowNo} skipped />
                      </TD>
                      <TD className={COMPACT_TD}>
                        <VehicleCell row={row} photo={photoFor(row)} />
                      </TD>
                      <TD className={cn(COMPACT_TD, "sm:max-w-[200px] sm:truncate text-ink-700")}>{row.data.customer_name || "—"}</TD>
                      <TD className={COMPACT_TD}>{row.valid ? <Badge variant="success">Ready</Badge> : <Badge variant="danger">Blocked</Badge>}</TD>
                      <TD className={COMPACT_TD} align="right">
                        <Button size="sm" variant="secondary" leftIcon={<Undo2 />} onClick={() => restoreRow(row.rowNo)}>
                          Put back
                        </Button>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )
          )}

          {/* All rows — the whole file in one place, what needs doing first. */}
          {activeTab === "all" && staged && (
            filteredAll.length === 0 ? (
              <p className="px-6 py-8 text-center text-[13px] text-ink-400">No rows match this search.</p>
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH className={cn(COMPACT_TH, "sm:w-16")}>Row</TH>
                    <TH className={COMPACT_TH}>Vehicle</TH>
                    <TH className={COMPACT_TH}>Buyer</TH>
                    <TH className={COMPACT_TH}>Goes to / issue</TH>
                    <TH className={COMPACT_TH} align="right">Price</TH>
                    <TH className={COMPACT_TH} align="right">Landed</TH>
                    <TH className={COMPACT_TH} align="right">Customs value</TH>
                    <TH className={COMPACT_TH} align="right">Action</TH>
                  </tr>
                </THead>
                <TBody>
                  {filteredAll.slice(sliceStart, sliceEnd).map((row) => {
                    const isSkipped = skipped.has(row.rowNo);
                    if (!isSkipped && row.valid) {
                      return (
                        <ReadyRowCells
                          key={row.rowNo}
                          row={row}
                          queue={resolveRowTargetQueue(row.data)}
                          fixed={fixedSet.has(row.rowNo)}
                          photo={photoFor(row)}
                          onSkip={skipRow}
                        />
                      );
                    }
                    return (
                      <TR key={row.rowNo} className={cn(isSkipped && "opacity-60")}>
                        <TD className={cn(COMPACT_TD, "sm:w-16")}>
                          <RowNo n={row.rowNo} blocked={!isSkipped} skipped={isSkipped} />
                        </TD>
                        <TD className={COMPACT_TD}>
                          <VehicleCell row={row} photo={photoFor(row)} />
                        </TD>
                        <TD className={cn(COMPACT_TD, "sm:max-w-[180px] sm:truncate text-ink-700")}>{row.data.customer_name || "—"}</TD>
                        <TD className={COMPACT_TD}>
                          {isSkipped ? <Badge variant="neutral">Skipped</Badge> : <IssueList issues={row.issues} />}
                        </TD>
                        <TD className={cn(COMPACT_TD, "text-ink-300")} align="right">—</TD>
                        <TD className={cn(COMPACT_TD, "text-ink-300")} align="right">—</TD>
                        <TD className={cn(COMPACT_TD, "text-ink-300")} align="right">—</TD>
                        <TD className={COMPACT_TD} align="right">
                          {isSkipped ? (
                            <Button size="sm" variant="secondary" leftIcon={<Undo2 />} onClick={() => restoreRow(row.rowNo)}>
                              Put back
                            </Button>
                          ) : (
                            <RowActions onSkip={() => skipRow(row.rowNo)} onFix={() => setFixing(row)} />
                          )}
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            )
          )}

          {/* Recent uploads */}
          {activeTab === "recent" && (
            filteredRecent.length === 0 ? (
              <p className="px-6 py-8 text-center text-[13px] text-ink-400">No files uploaded yet.</p>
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
              pageSizeOptions={[10, 25, 50, 100]}
              itemLabel={activeTab === "recent" ? "uploads" : "rows"}
              className="px-4 py-2.5 sm:px-4"
            />
          )}
        </section>
      )}

      <BulkRowFixModal db={db} row={fixing} onApply={applyFix} onSkip={skipRow} onClose={() => setFixing(null)} />
      <FieldRulesModal db={db} open={rulesOpen} onClose={() => setRulesOpen(false)} />

      {staged && sheet && (
        <ConfirmDialog
          open={confirmOpen}
          onClose={() => !committing && setConfirmOpen(false)}
          onYes={() => {
            void commit(sendBlocked).then((ok) => {
              if (ok) setConfirmOpen(false);
            });
          }}
          loading={committing}
          icon={readyCount > 0 ? <ClipboardCheck /> : <AlertTriangle />}
          tone={readyCount > 0 ? "brand" : "danger"}
          title={
            readyCount > 0
              ? allDefaultPo
                ? `Send ${plural(readyCount, "ready order")} to Price & PO?`
                : `Send ${plural(readyCount, "ready order")} to their queues?`
              : `Send ${plural(blockedCount, "blocked row")} to Exceptions?`
          }
          body={
            readyCount > 0
              ? `Ready rows become orders${updateExisting ? " or update the ones already on the chassis" : ""} and land in ${targetRolesLabel}, with any photos waiting in Bulk images attached.${
                  sendBlocked && blockedCount > 0 ? ` ${plural(blockedCount, "blocked row")} goes to Exceptions only.` : ""
                }${skippedCount > 0 ? ` ${plural(skippedCount, "skipped row")} is left out altogether.` : ""}`
              : "No orders are created. Blocked rows never enter a work queue — they open in Exceptions to be put right."
          }
          to={readyCount > 0 ? (allDefaultPo ? "Price & PO" : targetRolesLabel) : "Exceptions"}
          facts={[
            { label: "File", value: sheet.name, mono: true },
            { label: allDefaultPo ? "Ready to Price & PO" : "Goes to", value: `${plural(readyCount, "order")} · ${targetRolesLabel}` },
            { label: "Customs value", value: money(readyValue) },
            ...(blockedCount > 0
              ? [{ label: "Blocked rows", value: sendBlocked ? `${blockedCount.toLocaleString()} → Exceptions only` : `${blockedCount.toLocaleString()} left out` }]
              : []),
            ...(skippedCount > 0 ? [{ label: "Skipped rows", value: `${skippedCount.toLocaleString()} left out` }] : []),
          ]}
          yesLabel={readyCount > 0 ? (allDefaultPo ? "Send to Price & PO" : "Send to queues") : "Send to Exceptions"}
        />
      )}

      {clearTarget && (
        <ConfirmDialog
          open={!!clearTarget}
          onClose={() => setClearTarget(null)}
          onYes={() => {
            const target = clearTarget.batch;
            clearImportHistory({ id: user.id, role: user.role }, target?.id);
            toast.success("Recent uploads cleared", target ? `${target.fileName} removed.` : "All upload history cleared.");
            setClearTarget(null);
            setPage(1);
          }}
          icon={<Trash2 />}
          tone="danger"
          title={clearTarget.batch ? "Remove this upload from the list?" : "Clear every upload from the list?"}
          body="Orders already created from these files stay exactly where they are. Only the upload record and any rows still waiting to be fixed are removed."
          facts={
            clearTarget.batch
              ? [
                  { label: "File", value: clearTarget.batch.fileName, mono: true },
                  { label: "Created orders kept", value: plural(clearTarget.batch.created, "order") },
                  {
                    label: "Rows still to fix",
                    value: plural((db.importRows ?? []).filter((r) => r.batchId === clearTarget.batch!.id && r.status === "open").length, "row"),
                  },
                ]
              : [
                  { label: "Uploads to clear", value: plural(recentBatches.length, "upload") },
                  { label: "Rows still to fix", value: plural((db.importRows ?? []).filter((r) => r.status === "open").length, "row") },
                ]
          }
          yesLabel={clearTarget.batch ? "Remove upload" : "Clear all"}
        />
      )}
    </div>
  );
}

/** One coloured count in the summary strip. */
function Stat({ tone, ink, label, value, pct }: { tone: string; ink: string; label: string; value: number; pct: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className={cn("size-2 shrink-0 rounded-full", tone)} />
      <span className="text-[12px] text-ink-500">{label}</span>
      <span className={cn("text-[15px] font-semibold tabular-nums", ink)}>{value.toLocaleString()}</span>
      <span className="text-[11px] text-ink-400 tabular-nums">({pct})</span>
    </div>
  );
}

export function TabButton({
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
  const chip =
    tone === "success"
      ? "bg-sage-50 text-sage-700 ring-sage-200"
      : tone === "danger"
        ? "bg-red-50 text-red-700 ring-red-200"
        : tone === "warning"
          ? "bg-amber-50 text-amber-800 ring-amber-200"
          : "bg-slate-100 text-ink-600 ring-slate-200";
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-medium whitespace-nowrap transition-all duration-200",
        active
          ? "bg-ink-900 text-white shadow-[0_8px_18px_-10px_rgb(17_19_24/0.75)] [&_svg]:!text-white"
          : "bg-white text-ink-600 ring-1 ring-slate-200 ring-inset hover:text-ink-900 hover:ring-slate-300",
      )}
    >
      {icon}
      <span>{label}</span>
      <span
        className={cn(
          "inline-flex h-5 min-w-5 items-center justify-center rounded-md px-1.5 text-[10.5px] font-semibold tabular-nums ring-1 ring-inset",
          active ? "bg-white/15 text-white ring-white/20" : chip,
        )}
      >
        {count.toLocaleString()}
      </span>
    </button>
  );
}
