"use client";

import { can } from "@/domain/permissions";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { Lock, Percent, Save, SlidersHorizontal } from "lucide-react";
import { usePaged, useWorkspace } from "@/hooks/useWorkspace";
import { PageIntro, Panel } from "@/components/layout/PageSection";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/Table";
import { Pagination } from "@/components/ui/Pagination";
import { Badge } from "@/components/ui/Badge";
import { Button, Input } from "@/components/ui/FormControls";
import { Switch } from "@/components/ui/Switch";
import { toast } from "@/components/ui/Toast";
import { NoAccess } from "./NoAccess";
import { CHARGE_CATALOGUE, REQUIRED_FIELD_LABELS } from "@/mocks/seed";
import { update } from "@/store/db";
import { money } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database } from "@/types/domain";

export function RulesPage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "rules.manage")) return <NoAccess />;
  return <RulesView db={db} me={user} />;
}

function RulesView({ db, me }: { db: Database; me: SessionUser }) {
  const [threshold, setThreshold] = useState(String(db.settings.overrideThresholdPct));
  const [fields, setFields] = useState(db.settings.requiredFields);
  const catalogue = usePaged(CHARGE_CATALOGUE);

  const dirty =
    Number(threshold) !== db.settings.overrideThresholdPct ||
    Object.keys(fields).some((k) => fields[k] !== db.settings.requiredFields[k]);
  const valid = Number(threshold) >= 0 && Number(threshold) <= 50;

  function save() {
    update({ id: me.id, role: me.role }, "Business rules updated", `Override threshold ${threshold}% · ${Object.values(fields).filter(Boolean).length} required fields`, (d) => {
      d.settings.overrideThresholdPct = Number(threshold);
      d.settings.requiredFields = { ...fields };
    }, "rules.manage");
    toast.success("Rules saved", "Changes apply to new actions immediately.");
  }

  return (
    <>
      <PageIntro
        title="Business rules"
        actions={
          <Button leftIcon={<Save />} onClick={save} disabled={!dirty || !valid}>
            Save changes
          </Button>
        }
      />

      <div className="grid gap-5 xl:grid-cols-3">
        <section className={cn(cardSurface, "xl:col-span-2")}>
          <div className={cn("flex items-start justify-between gap-4", cardPadding)}>
            <div>
              <h3 className="text-section-title">Charge catalogue</h3>
              <p className="text-caption mt-0.5">Rates used to assemble each order&apos;s charge package (NZD, excl. GST)</p>
            </div>
            <Badge variant="success" dot>
              Confirmed by finance
            </Badge>
          </div>
          <Table>
            <THead>
              <tr>
                <TH>Code</TH>
                <TH>Charge</TH>
                <TH align="right">Rule</TH>
                <TH>GST</TH>
              </tr>
            </THead>
            <TBody>
              {catalogue.items.map((c) => (
                <TR key={c.code}>
                  <TD>
                    <span className="rounded-md bg-slate-100 px-2 py-1 font-mono text-[11.5px] font-medium text-ink-600">{c.code}</span>
                  </TD>
                  <TD className="font-medium text-ink-800">{c.label}</TD>
                  <TD align="right">{c.min === c.max ? money(c.min) : `${money(c.min)} – ${money(c.max)}`}</TD>
                  <TD>
                    <Badge variant="neutral">15%</Badge>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <Pagination page={catalogue.page} pageSize={catalogue.pageSize} total={catalogue.total} onPageChange={catalogue.setPage} itemLabel="charges" />
        </section>

        <div className="space-y-5">
          <Panel title="Approval rules" subtitle="When a second person must sign off">
            <label className="block">
              <span className="text-label">Charge override threshold</span>
              <div className="mt-1.5 flex items-center gap-3">
                <Input
                  type="number"
                  min={0}
                  max={50}
                  value={threshold}
                  onChange={(e) => setThreshold(e.target.value)}
                  invalid={!valid}
                  rightSlot={<Percent className="mr-1 size-4 text-slate-400" />}
                  className="w-28"
                />
                <span className="text-caption">Overrides above this need maker-checker approval.</span>
              </div>
            </label>
            <div className="mt-5 space-y-3 border-t border-line pt-5">
              {[
                ["Payment must be cleared before release", "Unpaid vehicles are blocked at the release gate."],
                ["Requester can't approve their own release", "Segregation of duties between maker and checker."],
                ["Blocking exceptions stop release", "Overrides need an authorised approver and a reason."],
              ].map(([t, d]) => (
                <div key={t} className="flex items-start gap-3">
                  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-ink-500">
                    <Lock className="size-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium text-ink-800">{t}</p>
                    <p className="text-caption">{d}</p>
                  </div>
                  <Badge variant="neutral">Policy</Badge>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Required fields" subtitle="Validation applied at capture" action={<SlidersHorizontal className="size-4 text-ink-500" />}>
            <ul className="space-y-3.5">
              {Object.entries(REQUIRED_FIELD_LABELS).map(([key, label]) => (
                <li key={key} className="flex items-center justify-between gap-3">
                  <span className="text-[13px] text-ink-700">{label}</span>
                  <Switch label={label} checked={!!fields[key]} onChange={(v) => setFields({ ...fields, [key]: v })} />
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}
