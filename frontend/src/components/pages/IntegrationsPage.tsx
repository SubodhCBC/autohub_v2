"use client";

import { can } from "@/domain/permissions";
import { cardPadding, cardSurface } from "@/lib/surfaces";
import { ArrowDownLeft, ArrowUpRight, Bell, Database as DbIcon, FileUp, Keyboard, Link2, Server, ShieldCheck, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { useWorkspace } from "@/hooks/useWorkspace";
import { PageIntro } from "@/components/layout/PageSection";
import { AdapterBadge } from "@/components/domain/badges";
import { toast } from "@/components/ui/Toast";
import { NoAccess } from "./NoAccess";
import { update } from "@/store/db";
import type { SessionUser } from "@/types/auth";
import type { AdapterMode, Database, IntegrationId } from "@/types/domain";

type Integration = {
  id: IntegrationId;
  name: string;
  icon: LucideIcon;
  description: string;
  direction: "Inbound" | "Outbound" | "Two-way";
  contract: string;
  /** Modes an admin may select in this environment. */
  modes: AdapterMode[];
  note?: string;
};

const INTEGRATIONS: Integration[] = [
  { id: "manual", name: "Manual capture", icon: Keyboard, description: "Controlled forms for customer, order, vehicle and voyage details.", direction: "Inbound", contract: "Order intake v1", modes: ["live"] },
  { id: "file_import", name: "Controlled file import", icon: FileUp, description: "Approved CSV / AS400 files, scanned and validated with provenance.", direction: "Inbound", contract: "Order intake v1", modes: ["disabled", "mock"], note: "Enabled once a source and transport are security-approved." },
  { id: "hubnet", name: "Hubnet adapter", icon: Server, description: "Operational master data — vehicle, voyage and shipment facts.", direction: "Two-way", contract: "Operational facts v1", modes: ["disabled", "mock"], note: "Live connection only after security validation; read-only comparison first." },
  { id: "interim_ledger", name: "Interim ledger adapter", icon: DbIcon, description: "Invoice instructions out; invoice number, balance and payment status back.", direction: "Two-way", contract: "Finance instruction v1", modes: ["disabled", "mock"], note: "Platform selection with the CFO. Manual finance-team entry is the fallback." },
  { id: "exo", name: "Exo export", icon: ArrowUpRight, description: "Reconciliation file for the existing ledger on the agreed cadence.", direction: "Outbound", contract: "Reconciliation export v1", modes: ["disabled", "mock"] },
  { id: "notifications", name: "Notifications", icon: Bell, description: "Delivery instructions and stakeholder updates by email.", direction: "Outbound", contract: "Notification v1", modes: ["disabled", "mock"] },
];

const MODE_LABEL: Record<AdapterMode, string> = { disabled: "Disabled", mock: "Mock", live: "Live" };

export function IntegrationsPage() {
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (!can(user.role, "integrations.manage")) return <NoAccess />;
  return <IntegrationsView db={db} me={user} />;
}

function IntegrationsView({ db, me }: { db: Database; me: SessionUser }) {
  function setMode(i: Integration, mode: AdapterMode) {
    update({ id: me.id, role: me.role }, "Integration mode changed", `${i.name} → ${MODE_LABEL[mode]}`, (d) => {
      d.settings.integrations[i.id] = mode;
    }, "integrations.manage");
    toast.success(`${i.name}: ${MODE_LABEL[mode]}`, "The workflow is unchanged — only the adapter behind the contract switched.");
  }

  return (
    <>
      <PageIntro
        title="Integrations"
      />

      <div className="mb-5 flex items-start gap-3 rounded-card border border-sage-200 bg-sage-50/60 px-4 py-3.5">
        <ShieldCheck className="mt-0.5 size-[18px] shrink-0 text-sage-600" />
        <p className="text-[13px] text-sage-700">
          <span className="font-semibold">No trust path to affected systems.</span> Bitrix is isolated, and Hubnet stays disconnected until security approval — this workspace runs fully on manual capture.
        </p>
      </div>

      <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
        {INTEGRATIONS.map((i) => {
          const mode = db.settings.integrations[i.id];
          const Icon = i.icon;
          return (
            <section key={i.id} className={cn("flex flex-col", cardSurface, cardPadding)}>
              <div className="flex items-start justify-between gap-3">
                <span className="flex size-11 items-center justify-center rounded-2xl bg-slate-50 text-ink-700 ring-1 ring-line">
                  <Icon className="size-5" />
                </span>
                <AdapterBadge mode={mode} />
              </div>
              <h3 className="text-section-title mt-4">{i.name}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-500">{i.description}</p>

              <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50/80 p-3 text-[12px]">
                <div>
                  <dt className="text-ink-500">Direction</dt>
                  <dd className="mt-0.5 flex items-center gap-1 font-medium text-ink-800">
                    {i.direction === "Inbound" ? <ArrowDownLeft className="size-3.5" /> : i.direction === "Outbound" ? <ArrowUpRight className="size-3.5" /> : <Link2 className="size-3.5" />}
                    {i.direction}
                  </dd>
                </div>
                <div>
                  <dt className="text-ink-500">Contract</dt>
                  <dd className="mt-0.5 font-medium text-ink-800">{i.contract}</dd>
                </div>
              </dl>

              {i.note && <p className="text-caption mt-3">{i.note}</p>}

              <div className="mt-auto pt-5">
                <div className="inline-flex rounded-full bg-slate-100/80 p-1" role="radiogroup" aria-label={`${i.name} mode`}>
                  {(["disabled", "mock", "live"] as AdapterMode[]).map((m) => {
                    const allowed = i.modes.includes(m);
                    const active = m === mode;
                    return (
                      <button
                        key={m}
                        role="radio"
                        aria-checked={active}
                        disabled={!allowed || active}
                        onClick={() => setMode(i, m)}
                        title={!allowed ? "Not available until security approval" : undefined}
                        className={cn(
                          "h-8 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                          active ? "bg-white text-ink-900 shadow-sm ring-1 ring-slate-900/5" : allowed ? "text-ink-500 hover:text-ink-900" : "cursor-not-allowed text-slate-300",
                        )}
                      >
                        {MODE_LABEL[m]}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
