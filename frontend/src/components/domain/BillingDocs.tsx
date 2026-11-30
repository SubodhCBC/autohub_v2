"use client";

import { useMemo, useRef, useState } from "react";
import { FileText, Plus, Printer, ReceiptText, Trash2 } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Input, Textarea } from "@/components/ui/FormControls";
import { breakdownOf, docBreakdown, quoteDefaults, quoteLines, quoteProblem, QUOTE_VALID_DAYS, type BillingDocKind, type QuoteInput } from "@/domain/pricing";
import { BILLING_LABEL, billingOf } from "@/domain/workflow";
import { userName } from "@/domain/selectors";
import { date, moneyExact } from "@/lib/format";
import type { useWorkspace } from "@/hooks/useWorkspace";
import type { Database, Order, PriceBreakdown, PriceLine } from "@/types/domain";

type Run = ReturnType<typeof useWorkspace>["run"];

const GROUPS: { kind: PriceLine["kind"]; label: string }[] = [
  { kind: "vehicle", label: "Vehicle" },
  { kind: "charge", label: "Shipping, compliance & delivery" },
  { kind: "adjustment", label: "Adjustments" },
];

/* --------------------------------------------------------- Breakdown table */

/** Vehicle → charges → adjustments, then subtotal, GST and total. Shared by every billing document. */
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

/* ------------------------------------------------------------ Quote editor */

type AdjRow = { label: string; amount: string };

/**
 * Finance builds the customer price: vehicle price (defaults to the vehicle
 * value), the approved charges (read-only — they were signed off already), and
 * optional adjustments such as a discount. Saving creates the quote, or a new
 * revision of it; the PO is then raised from the latest quote.
 */
export function QuoteEditorModal({ order, open, onClose, run }: { order: Order; open: boolean; onClose: () => void; run: Run }) {
  const start = useMemo(() => quoteDefaults(order), [order]);
  const [vehicle, setVehicle] = useState(String(start.vehiclePrice || ""));
  const [adjs, setAdjs] = useState<AdjRow[]>(start.adjustments.map((a) => ({ label: a.label, amount: String(a.amount) })));
  const [note, setNote] = useState(start.note ?? "");
  const [tried, setTried] = useState(false);

  const input: QuoteInput = {
    vehiclePrice: Number(vehicle),
    adjustments: adjs.map((a) => ({ label: a.label, amount: Number(a.amount) })),
    note,
  };
  const problem = quoteProblem(input);
  const preview = breakdownOf(quoteLines(order, { ...input, vehiclePrice: Number(vehicle) || 0, adjustments: input.adjustments.filter((a) => Number.isFinite(a.amount)) }));
  const revising = !!order.billing?.quote;

  function reset() {
    setVehicle(String(start.vehiclePrice || ""));
    setAdjs(start.adjustments.map((a) => ({ label: a.label, amount: String(a.amount) })));
    setNote(start.note ?? "");
    setTried(false);
  }

  function save() {
    setTried(true);
    if (problem) return;
    if (run("create_quote", order.id, { quote: input }, revising ? "Quote revised" : "Quote created")) {
      setTried(false);
      onClose();
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={revising ? "Revise quote" : "Create quote"}
      description={`${order.id} · ${order.customer.name} · valid ${QUOTE_VALID_DAYS} days`}
      icon={<ReceiptText />}
      size="lg"
      footer={
        <>
          <p className="mr-auto hidden text-caption sm:block">Total {moneyExact(preview.total)} incl. GST</p>
          <Button
            variant="secondary"
            onClick={() => {
              reset();
              onClose();
            }}
          >
            Cancel
          </Button>
          <Button onClick={save}>{revising ? "Save revision" : "Create quote"}</Button>
        </>
      }
    >
      <div className="space-y-5">
        <Field
          label={`Vehicle price — ${order.vehicle.year} ${order.vehicle.make} ${order.vehicle.model}`}
          required
          htmlFor="quote-vehicle"
          hint={`Vehicle value on the order: ${moneyExact(order.vehicle.valueNzd)} · excl. GST`}
          error={tried && !(input.vehiclePrice > 0) ? "Enter the vehicle price." : undefined}
        >
          <Input id="quote-vehicle" inputMode="decimal" className="tabular-nums" value={vehicle} invalid={tried && !(input.vehiclePrice > 0)} onChange={(e) => setVehicle(e.target.value.replace(/[^\d.]/g, ""))} />
        </Field>

        <div>
          <p className="text-overline mb-1.5">Approved charges</p>
          <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200/80 ring-inset">
            {order.charges.map((c) => (
              <li key={c.code} className="flex items-baseline justify-between gap-4 px-3.5 py-2 text-[13px]">
                <span className="text-ink-600">{c.label}</span>
                <span className="text-ink-800 tabular-nums">{moneyExact(c.amount)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-caption">Charges change through the price approval, not the quote.</p>
        </div>

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <p className="text-overline">Adjustments</p>
            <Button size="sm" variant="secondary" leftIcon={<Plus />} onClick={() => setAdjs([...adjs, { label: "", amount: "" }])}>
              Add line
            </Button>
          </div>
          {adjs.length === 0 ? (
            <p className="text-caption">None. Add a line for a discount (negative amount) or an extra item.</p>
          ) : (
            <div className="space-y-2">
              {adjs.map((a, i) => (
                <div key={i} className="flex items-start gap-2">
                  <Input
                    aria-label="Description"
                    placeholder="e.g. Dealer discount"
                    value={a.label}
                    invalid={tried && !a.label.trim()}
                    onChange={(e) => setAdjs(adjs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                  />
                  <Input
                    aria-label="Amount"
                    placeholder="-500"
                    inputMode="decimal"
                    className="w-32 shrink-0 tabular-nums"
                    value={a.amount}
                    invalid={tried && !(Number.isFinite(Number(a.amount)) && Number(a.amount) !== 0)}
                    onChange={(e) => setAdjs(adjs.map((x, j) => (j === i ? { ...x, amount: e.target.value.replace(/[^\d.-]/g, "") } : x)))}
                  />
                  <button
                    type="button"
                    aria-label="Remove line"
                    onClick={() => setAdjs(adjs.filter((_, j) => j !== i))}
                    className="flex size-10 shrink-0 items-center justify-center rounded-xl text-ink-400 hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <Field label="Note to the customer (optional)" htmlFor="quote-note">
          <Textarea id="quote-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Price held until the vessel arrives" />
        </Field>

        <div className="rounded-xl ring-1 ring-slate-200 ring-inset">
          <BreakdownTable breakdown={preview} />
        </div>
        {tried && problem && (
          <p className="text-[13px] text-red-600" role="alert">
            {problem}
          </p>
        )}
      </div>
    </Modal>
  );
}

/* -------------------------------------------------------- Document viewer */

const DOC_TITLE: Record<BillingDocKind, string> = { quote: "Quote", po: "Purchase order", invoice: "Tax invoice" };

/** Which billing documents exist on the order. */
export function billingDocs(order: Order): BillingDocKind[] {
  const b = order.billing;
  return [b?.quote && "quote", b?.po && "po", order.invoice?.invoiceNo && "invoice"].filter(Boolean) as BillingDocKind[];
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

/** Quote / PO / invoice as the customer receives it, with the vehicle price breakdown. */
export function BillingDocModal({ db, order, kind, onClose }: { db: Database; order: Order; kind: BillingDocKind | null; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const breakdown = kind ? docBreakdown(order, kind) : null;
  const b = billingOf(order);

  const meta: { label: string; value: string }[] = [];
  let number = "";
  let status: { label: string; tone: "success" | "info" | "danger" | "warning" } | null = null;
  let footer: { label: string; value: string; strong?: boolean }[] | undefined;
  let note: string | undefined;

  if (kind === "quote" && b.quote) {
    number = b.quote.number;
    meta.push({ label: "Date", value: date(b.quote.createdAt) }, { label: "Valid until", value: date(b.quote.validUntil) }, { label: "Prepared by", value: userName(db, b.quote.createdBy) });
    if (b.quote.revision > 1) meta.push({ label: "Revision", value: String(b.quote.revision) });
    note = b.quote.note;
  }
  if (kind === "po" && b.po) {
    number = b.po.number;
    meta.push({ label: "Date", value: date(b.po.sentAt) }, { label: "Sent by", value: userName(db, b.po.sentBy) });
    if (b.po.quoteNumber) meta.push({ label: "From quote", value: b.po.quoteNumber });
    status = b.po.decision ? { label: b.po.decision === "approved" ? `Approved by ${b.po.decidedByName}` : `Declined by ${b.po.decidedByName}`, tone: b.po.decision === "approved" ? "success" : "danger" } : { label: BILLING_LABEL.po_sent, tone: "info" };
  }
  if (kind === "invoice" && order.invoice) {
    const inv = order.invoice;
    number = inv.invoiceNo ?? inv.instructionId;
    meta.push({ label: "Date", value: inv.postedAt ? date(inv.postedAt) : "—" });
    if (b.po) meta.push({ label: "PO", value: b.po.number });
    if (inv.postedBy) meta.push({ label: "Issued by", value: userName(db, inv.postedBy) });
    const paid = (inv.payments ?? []).reduce((s, p) => s + p.amount, 0);
    footer = [
      { label: "Paid", value: moneyExact(paid) },
      { label: "Balance due", value: moneyExact(inv.balance), strong: true },
    ];
    status = inv.balance <= 0 ? { label: "Paid", tone: "success" } : paid > 0 ? { label: "Part paid", tone: "warning" } : { label: "Unpaid", tone: "warning" };
  }

  const title = kind ? DOC_TITLE[kind] : "";

  return (
    <Modal
      open={!!kind}
      onClose={onClose}
      title={`${title} ${number}`}
      description={`${order.id} · ${order.customer.name}`}
      icon={<FileText />}
      size="lg"
      footer={
        <>
          <Button variant="secondary" leftIcon={<Printer />} onClick={() => ref.current && printNode(ref.current, `${title} ${number}`)}>
            Print / PDF
          </Button>
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      {breakdown && (
        <div ref={ref} className="space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-[11px] font-medium tracking-[0.14em] text-ink-400 uppercase">Autohub · {title}</p>
              <p className="mt-1 font-mono text-[18px] text-ink-900">{number}</p>
            </div>
            {status && <Badge variant={status.tone}>{status.label}</Badge>}
          </div>

          <div className="grid gap-4 text-[13px] sm:grid-cols-2">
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

          {note && <p className="text-[13px] text-ink-600">Note: {note}</p>}
          {kind === "quote" && <p className="text-caption">Prices in NZD. GST at 15% added on the subtotal. Valid until {b.quote ? date(b.quote.validUntil) : ""}.</p>}
        </div>
      )}
    </Modal>
  );
}
