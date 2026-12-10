"use client";

import { maybeCountUp } from "@/components/motion/CountUp";
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { readSheet } from "read-excel-file/browser";
import { ArrowRight, CircleCheck, FileSpreadsheet, FileUp, FileX2, History, Lock, X } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { FilePickButton } from "@/components/domain/FilePickButton";
import { csvTemplate } from "@/domain/imports";
import { WorkflowError } from "@/domain/workflow";
import { StatusBadge } from "@/components/domain/badges";
import { PermissionError } from "@/domain/permissions";
import { runImport } from "@/store/db";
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

/**
 * Upload a CSV. A processed file opens its own result page (/orders/import/<id>)
 * with the created orders and the rows to fix; a refused file (wrong type, too
 * big, missing columns) stays here with the reason shown in full.
 */
export function useCsvUpload(user: SessionUser) {
  const router = usePortalRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<UploadProblem | null>(null);

  async function upload(file: File) {
    setProblem(null);
    if (!/\.(xlsx|csv|tsv)$/i.test(file.name)) {
      setProblem({ fileName: file.name, message: "Only .xlsx, .csv, or .tsv files can be uploaded.", missing: [] });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setProblem({ fileName: file.name, message: "The file is larger than 2 MB. Split it into smaller files.", missing: [] });
      return;
    }
    setBusy(true);
    try {
      const payload = /\.xlsx$/i.test(file.name)
        ? (await readSheet(file)).map((row) =>
            row.map((cell) => {
              if (cell === null || cell === undefined) return "";
              if (cell instanceof Date) return cell.toISOString().slice(0, 10);
              return String(cell);
            }),
          )
        : await file.text();
      const res = runImport({ id: user.id, role: user.role }, file.name, payload);
      toast.success("File processed", `${plural(res.batch.created, "order")} created · ${plural(res.batch.failed, "row")} to fix`);
      router.push(`/orders/import/${res.batch.id}`);
    } catch (e) {
      const message = e instanceof WorkflowError || e instanceof PermissionError ? e.message : "The file couldn't be read.";
      const m = /^Missing columns: (.+?)\./.exec(message);
      setProblem(
        m
          ? { fileName: file.name, message: "Some required columns aren't in the file, so nothing was imported. Add these columns and upload it again.", missing: m[1].split(", ") }
          : { fileName: file.name, message, missing: [] },
      );
    } finally {
      setBusy(false);
    }
  }

  return { busy, upload, problem, clearProblem: () => setProblem(null) };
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

/** Dashed CSV drop area: drag a file in, or choose one. */
export function CsvDropZone({ open, busy, onPick, className }: { open: boolean; busy: boolean; onPick: (file: File) => void; className?: string }) {
  const [over, setOver] = useState(false);
  // Counts enter/leave so moving over the icon or text inside doesn't flicker the highlight.
  const depth = useRef(0);
  // A file dropped just outside the zone shouldn't make the browser open it.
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

  if (!open) {
    return (
      <div className={cn("flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-4", className)}>
        <Lock className="mt-0.5 size-5 shrink-0 text-amber-700" />
        <div>
          <p className="text-sm font-medium text-amber-900">Controlled file import is switched off</p>
          <p className="mt-0.5 text-[13px] text-amber-800">An admin switched file intake off under Integrations.</p>
        </div>
      </div>
    );
  }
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
        if (files.length > 1) toast.info("One file at a time", `Uploading ${files[0].name}.`);
        if (files[0]) onPick(files[0]);
      }}
      className={cn(
        "relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-all duration-200",
        over ? "scale-[1.01] border-brand-400 bg-brand-50/60 shadow-[0_0_0_4px_rgb(229_39_26/0.08)]" : "border-slate-200 bg-slate-50/80",
        className,
      )}
    >
      <span
        className={cn(
          "pointer-events-none flex size-12 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-[0_6px_20px_-8px_rgb(229_39_26/0.35)] ring-1 ring-slate-200 transition-transform duration-200",
          over && "-translate-y-1 scale-110",
        )}
      >
        <FileUp className="size-6" />
      </span>
      <p className="pointer-events-none mt-4 text-[13.5px] text-ink-500">{over ? "Drop the file to upload it" : busy ? "Processing your file…" : "Drag your .xlsx, .csv, or .tsv file here, or"}</p>
      <div className={cn("mt-4 flex items-center justify-center", over && "pointer-events-none opacity-40")}>
        <FilePickButton onPick={onPick} accept=".xlsx,.csv,.tsv" className={cn(buttonClasses("primary", "md"), busy && "pointer-events-none opacity-60")}>
          <FileUp /> {busy ? "Processing…" : "Choose file"}
        </FilePickButton>
      </div>
      <p className="pointer-events-none mt-4 text-caption">.xlsx, .csv, .tsv · up to 2 MB</p>
    </div>
  );
}

/** Bulk CSV upload: same fields as the Create order form, one row per order. */
export function BulkUpload({ db, user }: { db: Database; user: SessionUser }) {
  const { busy, upload, problem, clearProblem } = useCsvUpload(user);
  const open = db.settings.integrations.file_import !== "disabled";

  return (
    <div className="space-y-5">
      <section className={cn(cardSurface, cardPadding, "hover:translate-y-0")}>
        <CsvDropZone open={open} busy={busy} onPick={upload} className="py-12" />
      </section>
      {problem && <UploadProblemCard problem={problem} onClose={clearProblem} />}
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
            <Link href="/orders/import" className={buttonClasses("primary", "md")}>
              <FileUp /> Upload another file
            </Link>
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
