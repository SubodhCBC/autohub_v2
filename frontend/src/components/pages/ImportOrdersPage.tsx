"use client";

import { useState } from "react";
import { CircleCheck, Download, FileSpreadsheet, FileUp, Lock } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/FormControls";
import { toast } from "@/components/ui/Toast";
import { FilePickButton } from "@/components/domain/EvidenceSlot";
import { csvTemplate } from "@/domain/imports";
import { BILLING_LABEL, billingOf, WorkflowError } from "@/domain/workflow";
import { PermissionError } from "@/domain/permissions";
import { runImport } from "@/store/db";
import type { SessionUser } from "@/types/auth";
import type { Database, ImportBatch, Order } from "@/types/domain";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { ImportRowsPanel } from "@/components/domain/ImportRowsPanel";
import { usePaged } from "@/hooks/useWorkspace";
import { vehicleName } from "@/domain/selectors";

export function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([csvTemplate()], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "autohub-order-template.csv";
  a.click();
  URL.revokeObjectURL(url);
}


/** Bulk CSV upload: same fields as the Create order form, one row per order. */
export function BulkUpload({ db, user }: { db: Database; user: SessionUser }) {
  const [batchId, setBatchId] = useState<string | null>(null);
  // Read live from the data, so fixes and billing progress show without re-uploading.
  const batch = batchId ? db.imports?.find((x) => x.id === batchId) : undefined;
  const [busy, setBusy] = useState(false);
  const open = db.settings.integrations.file_import !== "disabled";

  async function upload(file: File) {
    if (!/\.csv$/i.test(file.name)) {
      toast.error("CSV files only", "Save the sheet as .csv and try again.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast.error("File too large", "Split files over 2 MB.");
      return;
    }
    setBusy(true);
    try {
      const res = runImport({ id: user.id, role: user.role }, file.name, await file.text());
      setBatchId(res.batch.id);
      toast.success("File processed", `${res.batch.created} orders created · ${res.batch.failed} rows sent to exceptions`);
    } catch (e) {
      toast.error("Not imported", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "The file couldn't be read.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="space-y-5">
        <section className={cn(cardSurface, cardPadding, "hover:translate-y-0 sm:p-6")}>
          {open ? (
            <div className="relative overflow-hidden rounded-2xl border-2 border-dashed border-slate-200 bg-gradient-to-b from-slate-50/80 to-white px-6 py-12 text-center">
              <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-white text-brand-600 shadow-[0_6px_20px_-8px_rgb(190_42_46/0.35)] ring-1 ring-slate-200">
                <FileSpreadsheet className="size-7" />
              </span>
              <p className="mt-5 text-[16px] font-medium tracking-[-0.01em] text-ink-900">Upload your order file</p>
              <p className="mx-auto mt-1.5 max-w-md text-[13px] text-ink-500">
                One row per order, any number of customers. Every row is checked with the same rules as the form before an order is created.
              </p>
              <div className="mt-6 flex flex-col items-center justify-center gap-2 sm:flex-row">
                <FilePickButton onPick={upload} className={cn(buttonClasses("primary", "md"), busy && "pointer-events-none opacity-60")}>
                  <FileUp /> {busy ? "Processing…" : "Choose CSV file"}
                </FilePickButton>
                <button type="button" onClick={downloadTemplate} className={buttonClasses("secondary", "md")}>
                  <Download /> Download template
                </button>
              </div>
              <p className="mt-4 text-caption">Recorded with your name, the time and the file name · up to 2 MB</p>
            </div>
          ) : (
            <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 px-4 py-4">
              <Lock className="mt-0.5 size-5 shrink-0 text-amber-700" />
              <div>
                <p className="text-sm font-medium text-amber-900">Controlled file import is switched off</p>
                <p className="mt-0.5 text-[13px] text-amber-800">An admin switched CSV intake off under Integrations. You can still prepare your file with the template.</p>
                <button type="button" onClick={downloadTemplate} className={cn(buttonClasses("secondary", "sm"), "mt-3")}>
                  <Download /> Download template
                </button>
              </div>
            </div>
          )}
        </section>

        {batch && <UploadResult db={db} user={user} batch={batch} />}
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- Results */

/** After an upload: the orders it created, and the rows that became exceptions. */
function UploadResult({ db, user, batch }: { db: Database; user: SessionUser; batch: ImportBatch }) {
  const rows = (db.importRows ?? []).filter((r) => r.batchId === batch.id);
  const reprocessed = rows.filter((r) => r.status === "processed" && r.orderId).map((r) => r.orderId!);
  const ids = [...(batch.orderIds ?? []), ...reprocessed];
  const orders = ids.map((id) => db.orders.find((o) => o.id === id)).filter((o): o is Order => !!o);
  const open = rows.filter((r) => r.status === "open");
  const paged = usePaged(orders);

  return (
    <>
      <section className={cn(cardSurface, "hover:translate-y-0")}>
        <div className="flex flex-col gap-3 border-b border-line px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-xl bg-sage-50 text-sage-700 ring-1 ring-sage-100 ring-inset">
              <CircleCheck className="size-[18px]" />
            </span>
            <div>
              <h3 className="text-section-title">Created orders</h3>
              <p className="text-caption">
                {batch.fileName} · sent to Finance for billing verification
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Badge variant="neutral">{batch.total} rows</Badge>
            <Badge variant="success">{orders.length} created</Badge>
            {open.length > 0 && <Badge variant="danger">{open.length} exceptions</Badge>}
          </div>
        </div>
        {orders.length === 0 ? (
          <p className="px-6 py-8 text-center text-[13px] text-ink-400">No orders created from this file yet — fix the exceptions below.</p>
        ) : (
          <>
            <Table>
              <THead>
                <tr>
                  <TH>Order</TH>
                  <TH>Customer</TH>
                  <TH>Vehicle</TH>
                  <TH>Freight</TH>
                  <TH>Billing</TH>
                </tr>
              </THead>
              <TBody>
                {paged.items.map((o) => {
                  const b = billingOf(o);
                  return (
                    <TR key={o.id}>
                      <TD className="whitespace-nowrap">
                        <Link href={`/orders/${o.id}`} className="font-medium text-ink-800 hover:text-brand-700">
                          {o.id}
                        </Link>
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
                        <Badge variant={b.status === "cleared_for_dispatch" ? "success" : b.status === "po_declined" ? "danger" : "info"}>{BILLING_LABEL[b.status]}</Badge>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
            <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="orders" />
          </>
        )}
      </section>

      {open.length > 0 ? (
        <ImportRowsPanel
          db={db}
          user={user}
          batchId={batch.id}
          stay
          title="Exceptions"
          subtitle="Rows with missing or invalid data — fix and re-process here, or later from the Exceptions page"
        />
      ) : (
        rows.length > 0 && (
          <p className="flex items-center gap-2 rounded-2xl border border-sage-200 bg-sage-50/60 px-4 py-3 text-[13px] text-sage-800">
            <CircleCheck className="size-4" /> All exceptions from this file are resolved.
          </p>
        )
      )}
    </>
  );
}
