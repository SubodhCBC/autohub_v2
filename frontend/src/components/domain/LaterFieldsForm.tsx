"use client";

import { Field, Input, Select } from "@/components/ui/FormControls";
import { columnOf, laterFieldsFor, SECTION_LABEL, type CsvColumn, type LaterRole } from "@/domain/orderFields";
import type { Order } from "@/types/domain";

/** The role's after-creation fields (or the given fields), keyed by record column, prefilled from the order. */
export function laterValues(order: Order, role: string, only?: CsvColumn[]): Record<string, string> {
  return Object.fromEntries((only ?? laterFieldsFor(role)).map((f) => [columnOf(f), order.record?.[columnOf(f)] ?? ""]));
}

const INTRO: Partial<Record<LaterRole, { title: string; hint: string }>> = {
  employee: { title: "Shipping details", hint: "From the forwarder and the yard. Fill what you have — the rest can be added later in Edit order." },
  checker: { title: "Inspection", hint: "What you verified on the vehicle. Fill what you checked — saved with your name and the time." },
};

/**
 * The fields a role fills after the order is created (see `later` in
 * orderFields): shipping in the Release request tab, inspection at Release clearance.
 */
export function LaterFieldsForm({ role, only, values, onChange }: { role: LaterRole; only?: CsvColumn[]; values: Record<string, string>; onChange: (next: Record<string, string>) => void }) {
  const fields = only ?? laterFieldsFor(role);
  if (!fields.length) return null;
  const intro = INTRO[role];
  const filled = fields.filter((f) => values[columnOf(f)]?.trim()).length;
  const sections = [...new Set(fields.map((f) => f.section))];

  return (
    <section className="rounded-xl border border-slate-200">
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/70 px-4 py-3">
        <div className="min-w-0">
          <h4 className="text-[14px] font-semibold text-ink-900">{intro?.title}</h4>
          {intro && <p className="mt-0.5 text-[12.5px] text-ink-500">{intro.hint}</p>}
        </div>
        <span className="shrink-0 rounded-md bg-white px-2 py-0.5 text-[12px] font-medium text-ink-600 tabular-nums ring-1 ring-slate-200 ring-inset">
          {filled} of {fields.length} filled
        </span>
      </header>
      <div className="space-y-5 px-4 py-4">
        {sections.map((sec) => (
          <div key={sec}>
            {sections.length > 1 && <p className="mb-2.5 text-[11px] font-semibold tracking-[0.08em] text-ink-400 uppercase">{SECTION_LABEL[sec]}</p>}
            <div className="grid grid-cols-1 gap-x-4 gap-y-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {fields
                .filter((f) => f.section === sec)
                .map((f) => (
                  <LaterField key={f.key} field={f} value={values[columnOf(f)] ?? ""} onChange={(v) => onChange({ ...values, [columnOf(f)]: v })} />
                ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function LaterField({ field: f, value, onChange }: { field: CsvColumn; value: string; onChange: (v: string) => void }) {
  const id = `later-${f.key}`;
  return (
    <Field htmlFor={id} label={f.label}>
      {f.type === "select" ? (
        <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} options={f.options ?? []} className="h-10" />
      ) : (
        <>
          <Input
            id={id}
            type={f.type === "date" ? "date" : "text"}
            inputMode={f.type === "number" ? "decimal" : undefined}
            autoComplete="off"
            list={f.suggestions ? `${id}-list` : undefined}
            value={value}
            placeholder={f.type === "date" ? undefined : `e.g. ${f.example}`}
            onChange={(e) => onChange(e.target.value)}
            className="h-10"
          />
          {f.suggestions && (
            <datalist id={`${id}-list`}>
              {f.suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          )}
        </>
      )}
    </Field>
  );
}
