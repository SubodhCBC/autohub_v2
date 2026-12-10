"use client";

import { useState } from "react";
import { FileSpreadsheet, RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { Pagination } from "@/components/ui/Pagination";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { toast } from "@/components/ui/Toast";
import { usePaged } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { CSV_GROUPS, isRequired } from "@/domain/imports";
import { can, PermissionError } from "@/domain/permissions";
import { userName } from "@/domain/selectors";
import { WorkflowError } from "@/domain/workflow";
import { discardImportRow, removeImportRow, reprocessImportRow } from "@/store/db";
import { relative } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database, ImportRow } from "@/types/domain";

export function FixImportRowModal({
  db,
  user,
  fixing,
  onClose,
  stay,
}: {
  db: Database;
  user: SessionUser;
  fixing: ImportRow | null;
  onClose: () => void;
  stay?: boolean;
}) {
  const router = usePortalRouter();
  const [data, setData] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [discarding, setDiscarding] = useState(false);
  const [reason, setReason] = useState("");
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const actor = { id: user.id, role: user.role };

  if (fixing && fixing.id !== loadedId) {
    setLoadedId(fixing.id);
    setData({ ...fixing.data });
    setErrors(fixing.errors);
    setDiscarding(false);
    setReason("");
  } else if (!fixing && loadedId !== null) {
    setLoadedId(null);
  }

  function reprocess() {
    if (!fixing) return;
    try {
      const res = reprocessImportRow(actor, fixing.id, data);
      if (res.orderId) {
        toast.success(`${res.orderId} created`, "Sent to Price & PO for pricing.");
        onClose();
        if (!stay) router.push(`/orders/${res.orderId}`);
      } else {
        setErrors(res.errors);
        toast.error("Still has problems", `${res.errors.length} to fix`);
      }
    } catch (e) {
      toast.error("Not processed", e instanceof WorkflowError || e instanceof PermissionError ? e.message : "Please try again.");
    }
  }

  function discard() {
    if (!fixing) return;
    try {
      discardImportRow(actor, fixing.id, reason);
      toast.success("Row discarded", `${fixing.fileName} row ${fixing.rowNo}`);
      onClose();
    } catch (e) {
      toast.error("Not discarded", e instanceof Error ? e.message : "Please try again.");
    }
  }

  return (
    <Modal
      open={!!fixing}
      onClose={onClose}
      title={fixing ? `Fix row ${fixing.rowNo}` : ""}
      description={fixing ? `${fixing.fileName} · uploaded by ${userName(db, fixing.by)}` : undefined}
      icon={<RotateCcw />}
      size="lg"
      footer={
        discarding ? (
          <>
            <Button variant="secondary" onClick={() => setDiscarding(false)}>
              Back
            </Button>
            <Button variant="danger" onClick={discard} disabled={!reason.trim()}>
              Discard row
            </Button>
          </>
        ) : (
          <>
            <Button variant="ghost" className="mr-auto" onClick={() => setDiscarding(true)}>
              Discard
            </Button>
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={reprocess}>Re-process row</Button>
          </>
        )
      }
    >
      {discarding ? (
        <Field label="Why discard this row?" required hint="Recorded in the audit trail with your name and the time.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Duplicate of an order already captured manually" />
        </Field>
      ) : (
        <>
          {errors.length > 0 && (
            <ul className="mb-5 space-y-1 rounded-xl border border-red-200 bg-red-50/60 px-3.5 py-3">
              {errors.map((e) => (
                <li key={e} className="flex items-start gap-2 text-[13px] text-red-700">
                  <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> {e}
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-5">
            {CSV_GROUPS.map((g) => (
              <fieldset key={g.title}>
                <legend className="mb-2.5 text-[11px] font-bold tracking-[0.08em] text-ink-400 uppercase">{g.title}</legend>
                <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
                  {g.fields.map((c) => (
                    <Field key={c.key} label={c.label} required={isRequired(db, c)} htmlFor={`imp-${c.key}`}>
                      <Input
                        id={`imp-${c.key}`}
                        value={data[c.key] ?? ""}
                        placeholder={c.example}
                        className={cn(c.key === "vin" && "font-mono uppercase")}
                        onChange={(e) => setData({ ...data, [c.key]: e.target.value })}
                      />
                    </Field>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </>
      )}
    </Modal>
  );
}

/** CSV rows that failed validation: reason, customer reference, fix and re-process. */
export function ImportRowsPanel({
  db,
  user,
  highlight,
  batchId,
  title = "Import rows to fix",
  stay,
}: {
  db: Database;
  user: SessionUser;
  highlight?: boolean;
  /** Only this upload's rows. */
  batchId?: string;
  title?: string;
  /** Stay on the page after a row is re-processed (upload results). */
  stay?: boolean;
}) {
  const rows = (db.importRows ?? []).filter((r) => r.status === "open" && (!batchId || r.batchId === batchId));
  const paged = usePaged(rows);
  const [fixing, setFixing] = useState<ImportRow | null>(null);
  const [deleting, setDeleting] = useState<ImportRow | null>(null);
  const canFix = can(user.role, "orders.import");
  const canDelete = can(user.role, "exceptions.delete");

  if (!rows.length) return null;

  return (
    <section className={cn(cardSurface, "mb-5 hover:translate-y-0", highlight && "ring-2 ring-brand-200")}>
      <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700 ring-1 ring-amber-100 ring-inset">
            <FileSpreadsheet className="size-[18px]" />
          </span>
          <h3 className="text-section-title">{title}</h3>
        </div>
        <Badge variant="warning">{rows.length} open</Badge>
      </div>
      <Table>
        <THead>
          <tr>
            <TH>Row</TH>
            <TH>Customer</TH>
            <TH>Vehicle</TH>
            <TH>Problems</TH>
            <TH align="right" />
          </tr>
        </THead>
        <TBody>
          {paged.items.map((r) => (
            <TR key={r.id}>
              <TD className="whitespace-nowrap">
                <p className="font-medium text-ink-800">Row {r.rowNo}</p>
                <p className="text-caption max-w-[160px] truncate">
                  {r.fileName} · {relative(r.at)}
                </p>
              </TD>
              <TD className="max-w-[200px]">
                <p className="truncate text-ink-700">{r.data.customer_name || "—"}</p>
                <p className="text-caption truncate">{r.data.source_ref ? `Ref ${r.data.source_ref}` : userName(db, r.by)}</p>
              </TD>
              <TD className="whitespace-nowrap">
                <p className="text-ink-700">{[r.data.year, r.data.make, r.data.model].filter(Boolean).join(" ") || "—"}</p>
                <p className="font-mono text-[11px] tracking-tight text-ink-400">{r.data.vin || "no chassis"}</p>
              </TD>
              <TD className="max-w-[320px]">
                <ul className="space-y-0.5">
                  {r.errors.slice(0, 3).map((e) => (
                    <li key={e} className="flex items-start gap-1.5 text-[12.5px] text-red-600">
                      <TriangleAlert className="mt-0.5 size-3 shrink-0" /> {e}
                    </li>
                  ))}
                  {r.errors.length > 3 && <li className="text-caption">+{r.errors.length - 3} more</li>}
                </ul>
              </TD>
              <TD align="right">
                {canFix ? (
                  <Button size="sm" variant="secondary" leftIcon={<RotateCcw />} onClick={() => setFixing(r)}>
                    Fix
                  </Button>
                ) : canDelete ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    leftIcon={<Trash2 />}
                    aria-label={`Delete import row ${r.rowNo}`}
                    onClick={() => setDeleting(r)}
                    className="text-red-600 hover:bg-red-50 hover:text-red-700"
                  >
                    Delete
                  </Button>
                ) : (
                  <span className="text-caption">Employee to fix</span>
                )}
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      <Pagination page={paged.page} pageSize={paged.pageSize} total={paged.total} onPageChange={paged.setPage} itemLabel="rows" />

      <FixImportRowModal db={db} user={user} fixing={fixing} onClose={() => setFixing(null)} stay={stay} />

      {deleting && (
        <ConfirmDialog
          open
          onClose={() => setDeleting(null)}
          onYes={() => {
            try {
              removeImportRow({ id: user.id, role: user.role }, deleting.id);
              toast.success("Import row deleted", `${deleting.fileName} row ${deleting.rowNo}`);
              setDeleting(null);
            } catch (err) {
              toast.error("Couldn't delete row", err instanceof WorkflowError || err instanceof PermissionError ? err.message : "Please try again.");
            }
          }}
          icon={<Trash2 />}
          tone="danger"
          title={`Delete import row ${deleting.rowNo}?`}
          body="This permanently removes the failed bulk-upload row from Exceptions."
          facts={[
            { label: "File", value: deleting.fileName },
            { label: "Customer", value: deleting.data.customer_name || "—" },
            { label: "Chassis / VIN", value: deleting.data.vin || "—", mono: true },
          ]}
          yesLabel="Delete row"
        />
      )}
    </section>
  );
}
