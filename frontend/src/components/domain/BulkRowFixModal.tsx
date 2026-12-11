"use client";

import { useMemo, useState } from "react";
import { BookOpenCheck, CircleCheck, PencilLine, SkipForward, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/cn";
import { Badge } from "@/components/ui/Badge";
import { Button, Checkbox, Field, Input, Select } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { CSV_COLUMNS, CSV_GROUPS, columnOf, fieldErrors, isRequired, type CsvColumn, type ParsedImportRow } from "@/domain/imports";
import type { Database } from "@/types/domain";

/**
 * Put one blocked row right, without leaving the upload.
 *
 * Every field of the row is here, with the ones holding it up pulled to the top. Checks run as
 * you type, so you can see the row clear itself. Nothing is saved until you confirm you have
 * checked the values, and the change applies to this upload only — the file stays as it is.
 */
export function BulkRowFixModal({
  db,
  row,
  onApply,
  onSkip,
  onClose,
}: {
  db: Database;
  row: ParsedImportRow | null;
  onApply: (rowNo: number, data: Record<string, string>) => void;
  onSkip: (rowNo: number) => void;
  onClose: () => void;
}) {
  const [data, setData] = useState<Record<string, string>>({});
  const [verified, setVerified] = useState(false);
  const [loadedNo, setLoadedNo] = useState<number | null>(null);

  // Reset while rendering when a different row opens — the pattern used across this codebase.
  if (row && row.rowNo !== loadedNo) {
    setLoadedNo(row.rowNo);
    setData({ ...row.data });
    setVerified(false);
  } else if (!row && loadedNo !== null) {
    setLoadedNo(null);
  }

  // The fields that were holding the row up when it opened. Fixed once, so nothing jumps
  // around under the cursor as the values are corrected.
  const needsAttention = useMemo(() => {
    if (!row) return [] as CsvColumn[];
    const keys = new Set(row.issues.map((i) => i.field).filter((f): f is string => !!f));
    return CSV_COLUMNS.filter((c) => keys.has(c.key));
  }, [row]);
  const attentionKeys = useMemo(() => new Set(needsAttention.map((c) => c.key)), [needsAttention]);

  const live = row ? fieldErrors(db, data) : {};
  const chassisBad = (data.vin ?? "").trim() !== "" && !/^[A-HJ-NPR-Z0-9]{17}$/.test((data.vin ?? "").trim().toUpperCase());
  const remaining = Object.keys(live).length + (chassisBad && !live.vin ? 1 : 0);
  const dirty = !!row && CSV_COLUMNS.some((c) => (data[c.key] ?? "") !== (row.data[c.key] ?? ""));

  const set = (key: string, value: string) => setData((d) => ({ ...d, [key]: value }));

  return (
    <Modal
      open={!!row}
      onClose={onClose}
      title={row ? `Fix row ${row.rowNo}` : ""}
      description="Applies to this upload only. The file you uploaded is left exactly as it is."
      icon={<PencilLine />}
      size="lg"
      footer={
        <>
          <Button
            variant="ghost"
            className="mr-auto"
            leftIcon={<SkipForward />}
            onClick={() => {
              if (row) onSkip(row.rowNo);
              onClose();
            }}
          >
            Skip this row
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!dirty || !verified}
            onClick={() => {
              if (row) onApply(row.rowNo, data);
              onClose();
            }}
          >
            Apply to this row
          </Button>
        </>
      }
    >
      {row && (
        <>
          {/* Live state of the row, so the fix can be seen landing. */}
          <div
            className={cn(
              "mb-5 flex items-start gap-2.5 rounded-xl border px-3.5 py-3",
              remaining === 0 ? "border-sage-200 bg-sage-50/60" : "border-red-200 bg-red-50/60",
            )}
          >
            {remaining === 0 ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-sage-600" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-red-600" />}
            <div className="min-w-0">
              <p className={cn("text-[13px] font-semibold", remaining === 0 ? "text-sage-800" : "text-red-800")}>
                {remaining === 0 ? "Nothing is holding this row up any more" : `${remaining} ${remaining === 1 ? "thing" : "things"} still to put right`}
              </p>
              <p className={cn("text-[12px]", remaining === 0 ? "text-sage-700" : "text-red-700")}>
                {remaining === 0 ? "Apply it and the row joins Ready at the top of the list." : "Correct the fields below — the list updates as you type."}
              </p>
            </div>
          </div>

          {needsAttention.length > 0 && (
            <fieldset className="mb-6">
              <legend className="mb-2.5 flex items-center gap-2 text-[11px] font-bold tracking-[0.08em] text-ink-400 uppercase">
                Needs attention
                <Badge variant="danger" className="h-5 px-1.5 text-[10.5px]">
                  {needsAttention.length}
                </Badge>
              </legend>
              <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
                {needsAttention.map((c) => (
                  <RowField key={c.key} db={db} column={c} value={data[c.key] ?? ""} error={live[c.key] ?? (c.key === "vin" && chassisBad ? "Chassis must be 17 characters" : undefined)} onChange={(v) => set(c.key, v)} />
                ))}
              </div>
            </fieldset>
          )}

          <div className="space-y-5">
            {CSV_GROUPS.map((g) => {
              const fields = g.fields.filter((c) => !attentionKeys.has(c.key));
              if (!fields.length) return null;
              return (
                <fieldset key={g.title}>
                  <legend className="mb-2.5 text-[11px] font-bold tracking-[0.08em] text-ink-400 uppercase">{g.title}</legend>
                  <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2">
                    {fields.map((c) => (
                      <RowField key={c.key} db={db} column={c} value={data[c.key] ?? ""} error={live[c.key]} onChange={(v) => set(c.key, v)} />
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>

          <div className="mt-6 rounded-xl border border-line bg-slate-50/70 px-3.5 py-3">
            <Checkbox
              label="I have verified these values"
              description="Confirms the corrections match the source paperwork. Recorded against this upload."
              checked={verified}
              onChange={(e) => setVerified(e.target.checked)}
            />
            {!dirty && <p className="mt-2 pl-7 text-[12px] text-ink-500">Change at least one value before applying.</p>}
          </div>
        </>
      )}
    </Modal>
  );
}

function RowField({
  db,
  column: c,
  value,
  error,
  onChange,
}: {
  db: Database;
  column: CsvColumn;
  value: string;
  error?: string;
  onChange: (v: string) => void;
}) {
  const id = `fix-${c.key}`;
  return (
    <Field label={c.label} required={isRequired(db, c)} hint={c.hint} error={error} htmlFor={id}>
      {c.type === "select" && c.options ? (
        <Select id={id} options={c.options} value={value} invalid={!!error} onChange={(e) => onChange(e.target.value)} />
      ) : c.type === "yesno" ? (
        <Select id={id} options={[{ value: "", label: "—" }, { value: "no", label: "No" }, { value: "yes", label: "Yes" }]} value={value} invalid={!!error} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input
          id={id}
          value={value}
          placeholder={c.example}
          invalid={!!error}
          className={cn(c.key === "vin" && "font-mono uppercase")}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** What the reader expects of each column — opened from the upload screen. */
export function FieldRulesModal({ db, open, onClose }: { db: Database; open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="What each column needs"
      description="Headings are matched loosely, so capitals, spaces and punctuation don't matter and the column order is up to you."
      icon={<BookOpenCheck />}
      size="lg"
      footer={<Button onClick={onClose}>Close</Button>}
    >
      <ul className="mb-5 space-y-1.5 rounded-xl border border-line bg-slate-50/70 px-4 py-3 text-[12.5px] text-ink-600">
        <li>Row 1 holds the column headings. Every row under it is one vehicle.</li>
        <li>.xlsx, .xls, .csv, .tsv and .txt all work. Commas, tabs and semicolons are all read.</li>
        <li>Columns we don&apos;t use are skipped and listed back to you — they never stop an upload.</li>
        <li>A required column missing from the file blocks every row rather than losing the file.</li>
        <li>Every template download comes with ten filled-in vehicles — overwrite them with your own.</li>
      </ul>
      <div className="space-y-5">
        {CSV_GROUPS.map((g) => (
          <section key={g.title}>
            <h3 className="mb-2 text-[11px] font-bold tracking-[0.08em] text-ink-400 uppercase">{g.title}</h3>
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl ring-1 ring-slate-200 ring-inset">
              {g.fields.map((c) => (
                <li key={c.key} className="flex flex-col gap-1 px-3.5 py-2.5 sm:flex-row sm:items-baseline sm:gap-4">
                  <div className="flex min-w-0 shrink-0 items-center gap-2 sm:w-[46%]">
                    <span className="truncate font-mono text-[12px] font-medium text-ink-800">{columnOf(c)}</span>
                    {isRequired(db, c) && (
                      <Badge variant="danger" className="h-5 shrink-0 px-1.5 text-[10.5px]">
                        Required
                      </Badge>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] text-ink-700">
                      {c.label}
                      {c.type && c.type !== "text" ? <span className="text-ink-400"> · {c.type === "yesno" ? "yes or no" : c.type}</span> : null}
                    </p>
                    {(c.hint || c.example) && <p className="truncate text-[11.5px] text-ink-400">{c.hint ?? `e.g. ${c.example}`}</p>}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
