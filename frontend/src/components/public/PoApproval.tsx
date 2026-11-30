"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { CircleCheck, CircleX, FileText, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/layout/Logo";
import { Button, Field, Input, Textarea } from "@/components/ui/FormControls";
import { Badge } from "@/components/ui/Badge";
import { useDb, decidePo } from "@/store/db";
import { orderForPoToken, WorkflowError } from "@/domain/workflow";
import { vehicleName } from "@/domain/selectors";
import { dateTime, money } from "@/lib/format";

const GST = 0.15;

/**
 * Customer-facing purchase order approval, opened from the secure link Finance
 * sends. No sign-in: the link token identifies the PO. The customer's name and
 * the time are recorded in the order's audit trail.
 */
export function PoApproval() {
  const { token } = useParams<{ token: string }>();
  const db = useDb();
  const [name, setName] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  if (!db) return null;
  const order = orderForPoToken(db, token);
  const po = order?.billing?.po;

  if (!order || !po) {
    return (
      <Shell>
        <Notice icon={<CircleX className="size-6" />} tone="red" title="This link isn't valid" text="The purchase order link may have been replaced by a newer one. Please contact Autohub." />
      </Shell>
    );
  }

  const subtotal = order.charges.reduce((s, c) => s + c.amount, 0);

  function decide(approve: boolean) {
    setError("");
    try {
      decidePo(token, approve, name, reason);
    } catch (e) {
      setError(e instanceof WorkflowError ? e.message : "Please try again.");
    }
  }

  return (
    <Shell>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-overline">Purchase order</p>
          <h1 className="mt-1 text-[24px] font-semibold tracking-[-0.02em] text-ink-900">{po.number}</h1>
          <p className="mt-1 text-[13px] text-ink-500">
            For {order.customer.name} · sent {dateTime(po.sentAt)}
          </p>
        </div>
        <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-brand-100 ring-inset">
          <FileText className="size-5" />
        </span>
      </div>

      <div className="mt-6 rounded-xl border border-slate-200">
        <div className="border-b border-slate-100 px-4 py-3">
          <p className="text-[14px] font-medium text-ink-800">{vehicleName(order)}</p>
          <p className="font-mono text-[12px] text-ink-500">{order.vehicle.vin}</p>
          <p className="text-caption">
            {order.voyage.vessel} · {order.voyage.originPort} → {order.voyage.destinationPort}
          </p>
        </div>
        <table className="w-full text-[13px]">
          <tbody className="divide-y divide-slate-100">
            {order.charges.map((c) => (
              <tr key={c.code}>
                <td className="px-4 py-2.5 text-ink-600">{c.label}</td>
                <td className="px-4 py-2.5 text-right text-ink-800 tabular-nums">{money(c.amount)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-200">
            <tr>
              <td className="px-4 pt-3 text-ink-400">GST 15%</td>
              <td className="px-4 pt-3 text-right text-ink-700 tabular-nums">{money(subtotal * GST)}</td>
            </tr>
            <tr>
              <td className="px-4 pt-1 pb-3 font-medium text-ink-800">Total (NZD)</td>
              <td className="px-4 pt-1 pb-3 text-right text-[18px] font-medium text-ink-900 tabular-nums">{money(po.amount)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {po.decision ? (
        <div className="mt-6">
          <Notice
            icon={po.decision === "approved" ? <CircleCheck className="size-6" /> : <CircleX className="size-6" />}
            tone={po.decision === "approved" ? "sage" : "red"}
            title={po.decision === "approved" ? "Purchase order approved" : "Purchase order declined"}
            text={`Recorded for ${po.decidedByName} · ${dateTime(po.decidedAt!)}. ${po.decision === "approved" ? "Autohub will continue with invoicing and delivery." : "Autohub will contact you about the changes."}`}
          />
        </div>
      ) : (
        <div className="mt-6 space-y-4">
          <Field label="Your name" required htmlFor="po-name">
            <Input id="po-name" value={name} onChange={(e) => setName(e.target.value)} placeholder={order.customer.contact} />
          </Field>
          {declining && (
            <Field label="Why are you declining?" required htmlFor="po-reason">
              <Textarea id="po-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Delivery address has changed" />
            </Field>
          )}
          {error && (
            <p className="text-[13px] text-red-600" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {declining ? (
              <>
                <Button variant="secondary" onClick={() => setDeclining(false)}>
                  Back
                </Button>
                <Button variant="danger" onClick={() => decide(false)} disabled={!name.trim() || !reason.trim()}>
                  Decline purchase order
                </Button>
              </>
            ) : (
              <>
                <Button variant="secondary" onClick={() => setDeclining(true)}>
                  Decline
                </Button>
                <Button variant="success" onClick={() => decide(true)} disabled={!name.trim()}>
                  Approve purchase order
                </Button>
              </>
            )}
          </div>
          <p className="flex items-center gap-1.5 text-caption">
            <ShieldCheck className="size-3.5" /> Your decision, name and the time are recorded with this order.
          </p>
        </div>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-canvas px-4 py-10">
      <div className="mb-6">
        <Logo />
      </div>
      <main className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-[0_2px_12px_rgba(0,0,0,0.03)] sm:p-8">{children}</main>
      <footer className="mt-8 text-xs text-ink-500">© 2026 Autohub</footer>
    </div>
  );
}

function Notice({ icon, tone, title, text }: { icon: React.ReactNode; tone: "sage" | "red"; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center py-4 text-center">
      <span className={tone === "sage" ? "text-sage-600" : "text-red-600"}>{icon}</span>
      <p className="mt-3 text-[16px] font-medium text-ink-900">{title}</p>
      <p className="mt-1 max-w-sm text-[13px] text-ink-500">{text}</p>
      <Badge variant={tone === "sage" ? "success" : "danger"} className="mt-3">
        {tone === "sage" ? "Recorded" : "Action needed"}
      </Badge>
    </div>
  );
}
