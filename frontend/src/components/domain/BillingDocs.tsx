"use client";

import { useRef } from "react";
import { FileText, Printer } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/FormControls";
import { docBreakdown, invoiceDueAt, type BillingDocKind } from "@/domain/pricing";
import { StatusPill, TaxInvoice, type InvoiceStatus } from "./TaxInvoice";
import { statusOf } from "@/domain/workflow";
import { userName } from "@/domain/selectors";
import { date, moneyExact } from "@/lib/format";
import type { Database, Order, PriceBreakdown, PriceLine } from "@/types/domain";

const GROUPS: { kind: PriceLine["kind"]; label: string }[] = [
  { kind: "vehicle", label: "Vehicle" },
  { kind: "charge", label: "Shipping, compliance & delivery" },
  { kind: "adjustment", label: "Adjustments" },
];

/* --------------------------------------------------------- Breakdown table */

/** Charges (and any vehicle / adjustment lines), then subtotal, GST and total. Shared by the PO and the invoice. */
export function BreakdownTable({ breakdown, footer }: { breakdown: PriceBreakdown; footer?: { label: string; value: string; strong?: boolean }[] }) {
  return (
    <table className="w-full text-[13px]">
      {GROUPS.map((g) => {
        const lines = breakdown.lines.filter((l) => l.kind === g.kind);
        if (!lines.length) return null;
        const sum = lines.reduce((s, l) => s + l.amount, 0);
        return (
          <tbody key={g.kind} className="border-b border-slate-100">
            <tr>
              <td className="px-4 pt-3 pb-1 text-[11px] font-medium tracking-[0.08em] text-ink-400 uppercase">{g.label}</td>
              <td className="px-4 pt-3 pb-1 text-right text-[11px] text-ink-400 tabular-nums">{lines.length > 1 ? moneyExact(sum) : ""}</td>
            </tr>
            {lines.map((l) => (
              <tr key={l.code}>
                <td className="px-4 py-1.5 text-ink-700">{l.label}</td>
                <td className={`px-4 py-1.5 text-right tabular-nums ${l.amount < 0 ? "text-sage-700" : "text-ink-800"}`}>{moneyExact(l.amount)}</td>
              </tr>
            ))}
            <tr>
              <td className="pb-2" colSpan={2} />
            </tr>
          </tbody>
        );
      })}
      <tfoot>
        <tr>
          <td className="px-4 pt-3 text-ink-500">Subtotal (excl. GST)</td>
          <td className="px-4 pt-3 text-right text-ink-700 tabular-nums">{moneyExact(breakdown.subtotal)}</td>
        </tr>
        {breakdown.gstRate > 0 && (
          <tr>
            <td className="px-4 pt-1 text-ink-500">GST {Math.round(breakdown.gstRate * 100)}%</td>
            <td className="px-4 pt-1 text-right text-ink-700 tabular-nums">{moneyExact(breakdown.gst)}</td>
          </tr>
        )}
        <tr>
          <td className="px-4 pt-2 pb-3 font-medium text-ink-900">Total (NZD{breakdown.gstRate > 0 ? ", incl. GST" : ""})</td>
          <td className="px-4 pt-2 pb-3 text-right text-[18px] font-medium tracking-[-0.02em] text-ink-900 tabular-nums">{moneyExact(breakdown.total)}</td>
        </tr>
        {footer?.map((f) => (
          <tr key={f.label}>
            <td className={`px-4 py-1 ${f.strong ? "font-medium text-ink-900" : "text-ink-500"}`}>{f.label}</td>
            <td className={`px-4 py-1 text-right tabular-nums ${f.strong ? "font-medium text-ink-900" : "text-ink-700"}`}>{f.value}</td>
          </tr>
        ))}
      </tfoot>
    </table>
  );
}

/* -------------------------------------------------------- Document viewer */

const DOC_TITLE: Record<BillingDocKind, string> = { po: "Purchase order", invoice: "Tax invoice" };

/** Which billing documents exist on the order: the PO once generated, the invoice once Finance generates it. */
export function billingDocs(order: Order): BillingDocKind[] {
  return [order.billing?.po && "po", order.invoice?.invoiceNo && "invoice"].filter(Boolean) as BillingDocKind[];
}

/** Copy the page's styles into a new window with just the document, then print. */
function printNode(node: HTMLElement, title: string) {
  const w = window.open("", "_blank", "width=900,height=1000");
  if (!w) return;
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .map((n) => n.outerHTML)
    .join("");
  const safeTitle = title.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${safeTitle}</title>${styles}<style>body{background:#fff;padding:32px}@page{margin:16mm}</style></head><body>${node.outerHTML}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 400);
}

/** PO / invoice as the customer receives it, with the price breakdown. */
export function BillingDocModal({ db, order, kind, onClose }: { db: Database; order: Order; kind: BillingDocKind | null; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const breakdown = kind ? docBreakdown(order, kind) : null;
  const po = order.billing?.po;

  const meta: { label: string; value: string }[] = [];
  let number = "";
  let status: { label: string; tone: "success" | "info" | "danger" | "warning" } | null = null;
  let footer: { label: string; value: string; strong?: boolean }[] | undefined;

  if (kind === "po" && po) {
    number = po.number;
    meta.push({ label: "Date", value: date(po.generatedAt) }, { label: "Generated by", value: userName(db, po.generatedBy) });
    // The PO's status is the order's one status while it is with Finance, then "Paid".
    const st = statusOf(order);
    status = order.paymentStatus === "cleared" ? { label: "Paid", tone: "success" } : { label: st.label, tone: st.key === "payment_hold" ? "danger" : "warning" };
  }
  if (kind === "invoice" && order.invoice) {
    const inv = order.invoice;
    number = inv.invoiceNo ?? inv.instructionId;
    meta.push({ label: "Date", value: inv.postedAt ? date(inv.postedAt) : "—" });
    if (po) meta.push({ label: "PO", value: po.number });
    if (inv.postedBy) meta.push({ label: "Issued by", value: userName(db, inv.postedBy) });
    const paid = (inv.payments ?? []).reduce((s, p) => s + p.amount, 0);
    footer = [
      { label: "Paid", value: moneyExact(paid) },
      { label: "Balance due", value: moneyExact(inv.balance), strong: true },
    ];
    status = inv.balance <= 0 ? { label: "Paid", tone: "success" } : paid > 0 ? { label: "Part paid", tone: "warning" } : { label: "Unpaid", tone: "warning" };
  }

  const title = kind ? DOC_TITLE[kind] : "";
  const inv = order.invoice;
  const paidSoFar = (inv?.payments ?? []).reduce((s, p) => s + p.amount, 0);
  const invStatus: InvoiceStatus =
    order.paymentStatus === "held"
      ? { label: "On hold", tone: "danger" }
      : inv && inv.balance <= 0.005
        ? { label: order.paymentStatus === "cleared" ? "Paid" : "Paid · clearing", tone: "success" }
        : paidSoFar > 0
          ? { label: "Part paid", tone: "warning" }
          : { label: "Awaiting payment", tone: "warning" };

  return (
    <Modal
      open={!!kind}
      onClose={onClose}
      title={
        kind === "invoice" && inv?.invoiceNo ? (
          <span className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono">{inv.invoiceNo}</span>
            <StatusPill status={invStatus} />
          </span>
        ) : (
          `${title} ${number}`
        )
      }
      description={kind === "invoice" ? `Official Autohub GST tax invoice · ${order.id} · ${order.customer.name}` : `${order.id} · ${order.customer.name}`}
      icon={<FileText />}
      size={kind === "invoice" ? "xl" : "lg"}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button leftIcon={<Printer />} onClick={() => ref.current && printNode(ref.current, `${title} ${number}`)}>
            {kind === "invoice" ? "Print invoice" : "Print / PDF"}
          </Button>
        </>
      }
    >
      {breakdown && kind === "invoice" && inv?.invoiceNo && inv.postedAt && (
        <div ref={ref} className="-mx-5 -my-6 bg-slate-100/70 px-4 py-6 sm:-mx-7 sm:px-8">
          <TaxInvoice order={order} breakdown={breakdown} invoiceNo={inv.invoiceNo} issuedAt={inv.postedAt} dueAt={inv.dueAt ?? invoiceDueAt(inv.postedAt)} status={invStatus} paid={paidSoFar} />
        </div>
      )}
      {breakdown && kind === "po" && (
        <div ref={ref} className="space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[11px] font-medium tracking-[0.14em] text-ink-400 uppercase">Autohub · {title}</p>
              <p className="mt-1 font-mono text-[18px] text-ink-900">{number}</p>
            </div>
            {status && <Badge variant={status.tone}>{status.label}</Badge>}
          </div>

          <div className="grid grid-cols-1 gap-4 text-[13px] sm:grid-cols-2">
            <div>
              <p className="text-overline mb-1">Bill to</p>
              <p className="font-medium text-ink-800">{order.customer.name}</p>
              <p className="text-ink-600">{order.customer.contact}</p>
              <p className="text-ink-600">{order.customer.email}</p>
              <p className="text-ink-600">{order.customer.region}</p>
            </div>
            <dl className="space-y-1">
              {meta.map((m) => (
                <div key={m.label} className="flex justify-between gap-4">
                  <dt className="text-ink-400">{m.label}</dt>
                  <dd className="text-right text-ink-800">{m.value}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="rounded-xl bg-slate-50/80 px-4 py-3 text-[13px] ring-1 ring-slate-100 ring-inset">
            <p className="font-medium text-ink-800">
              {order.vehicle.year} {order.vehicle.make} {order.vehicle.model}
              {order.vehicle.colour && order.vehicle.colour !== "Not recorded" ? ` · ${order.vehicle.colour}` : ""}
            </p>
            <p className="font-mono text-[12px] text-ink-500">{order.vehicle.vin}</p>
            <p className="text-caption">
              {order.voyage.vessel} {order.voyage.voyageNo} · {order.voyage.originPort} → {order.voyage.destinationPort}
            </p>
          </div>

          <div className="rounded-xl ring-1 ring-slate-200 ring-inset">
            <BreakdownTable breakdown={breakdown} footer={footer} />
          </div>

          <p className="text-caption">Prices in NZD. GST at 15% added on the subtotal.</p>
        </div>
      )}
    </Modal>
  );
}
