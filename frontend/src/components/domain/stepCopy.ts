/**
 * Confirmation and success words for every workflow step, for every role. The
 * order page, Invoices & payments and Approvals all use these, so a step reads
 * the same wherever it's taken.
 */
import type { ActionId } from "@/domain/workflow";
import { vehicleName } from "@/domain/selectors";
import { date, moneyExact } from "@/lib/format";
import { invoiceDueAt } from "@/domain/pricing";
import { invoiceNoFor } from "@/domain/workflow";
import type { Order } from "@/types/domain";
import type { FlowCopy } from "./ActionFlow";

export type StepContext = {
  /** Generate PO: the breakdown being sent. */
  total?: number;
  lines?: number;
  /** Record payment. */
  amount?: number;
  reference?: string;
  /** Generate invoice: payment terms in days. */
  dueDays?: number;
  /** Reason / note typed on the review screen. */
  reason?: string;
};

export function stepCopy(id: ActionId, o: Order, ctx: StepContext = {}): FlowCopy | null {
  const v = vehicleName(o);
  const po = o.billing?.po?.number ?? `PO-${o.id.slice(3)}`;
  const balance = o.invoice?.balance ?? 0;
  const amount = ctx.amount ?? 0;
  const reason = ctx.reason?.trim() || "—";
  switch (id) {
    case "validate":
      return { title: "Confirm the order details?", body: `${o.id} is checked and moves to Pricing, where you set the price breakdown and generate the PO.`, cta: "Confirm details", doneTitle: "Details confirmed", doneBody: `${o.id} is now in Pricing. Set the price breakdown next.` };
    case "generate_po": {
      const total = ctx.total ?? 0;
      return {
        title: `Send ${po} to Finance?`,
        body: "The purchase order is issued from this price breakdown and Finance is asked to raise the invoice and take the payment.",
        cta: "Send to Finance",
        to: "Finance team",
        facts: [
          { label: "Purchase order", value: po },
          { label: "Lines", value: ctx.lines ?? 0 },
          { label: "Total (incl. GST)", value: moneyExact(total) },
        ],
        doneTitle: "PO sent to Finance",
        doneBody: `${po} for ${moneyExact(total)} is with Finance, who will raise the invoice.`,
      };
    }
    case "generate_invoice": {
      const total = o.invoice?.total ?? o.billing?.po?.amount ?? 0;
      return {
        title: `Generate the invoice for ${po}?`,
        body: "The invoice is raised from the PO, posted to the ledger and emailed to the customer. The order moves to Awaiting payment.",
        cta: "Generate & send invoice",
        to: `${o.customer.name} · ${o.customer.email}`,
        facts: [
          { label: "Invoice", value: invoiceNoFor(o.id) },
          { label: "Payment reference", value: po },
          { label: "Payment due", value: `${date(invoiceDueAt(new Date().toISOString(), ctx.dueDays))} · ${ctx.dueDays ?? 14} days` },
          { label: "Total (incl. GST)", value: moneyExact(total) },
        ],
        doneTitle: "Invoice sent",
        doneBody: `The invoice for ${moneyExact(total)} is with ${o.customer.name}. ${o.id} has moved to Awaiting payment.`,
      };
    }
    case "record_payment": {
      const full = amount >= balance - 0.005;
      const after = Math.max(0, balance - amount);
      const inv = o.invoice?.invoiceNo ?? po;
      return {
        title: full ? `Record ${moneyExact(amount)} — paid in full?` : `Record a part payment of ${moneyExact(amount)}?`,
        body: full ? "The balance is paid in full. The order moves to Payment Completed, where you verify the funds and clear it." : "The payment is recorded against the invoice and the rest stays outstanding.",
        cta: full ? "Record payment" : "Record part payment",
        facts: [
          { label: "Invoice", value: inv },
          { label: "Amount", value: moneyExact(amount) },
          { label: "Reference", value: ctx.reference?.trim() || "—" },
          { label: "Balance after", value: moneyExact(after) },
        ],
        tone: "success",
        doneTitle: full ? "Payment received" : "Part payment recorded",
        doneBody: full ? `${o.id} is paid in full and waiting in Clear payment.` : `${moneyExact(after)} is still outstanding on ${inv}.`,
      };
    }
    case "clear_payment": {
      const paid = (o.invoice?.payments ?? []).reduce((s, p) => s + p.amount, 0);
      return {
        title: `Clear the payment for ${o.id}?`,
        body: o.highRisk
          ? "You confirm the payment is verified. The ledger is updated and the order goes to the Checker for release clearance (highest risk)."
          : "You confirm the payment is verified. The ledger is updated and the order is ready for release.",
        cta: "Clear payment",
        to: o.highRisk ? "Checker" : "Employee team",
        tone: "success",
        facts: [
          { label: "Invoice", value: o.invoice?.invoiceNo ?? "—" },
          { label: "Received", value: moneyExact(paid) },
          { label: "Payments", value: o.invoice?.payments?.length ?? 0 },
        ],
        doneTitle: "Payment cleared",
        doneBody: o.highRisk ? `${o.id} is paid and cleared, and is now with the Checker for release clearance.` : `${o.id} is paid and cleared, and ready for release.`,
      };
    }
    case "hold_payment":
      return { title: "Put the payment on hold?", body: "Nothing moves on this order until Finance resumes the payment.", cta: "Put on hold", tone: "danger", facts: [{ label: "Purchase order", value: po }, { label: "Reason", value: reason }], doneTitle: "Payment on hold", doneBody: `${o.id} is on hold in Finance. Resume it once it's sorted out.` };
    case "resume_payment":
      return { title: "Resume the payment?", body: "The hold is lifted and the order goes back to where it was with Finance.", cta: "Resume payment", facts: [{ label: "Purchase order", value: po }, { label: "Outstanding", value: moneyExact(balance) }], doneTitle: "Payment resumed", doneBody: balance > 0.005 ? `${po} is back in Awaiting payment.` : `${po} is back in Clear payment.` };
    case "approve_release":
      return { title: `Clear ${o.id} for release?`, body: "You confirm the vehicle details are verified. The employee is told to release the vehicle.", cta: "Approve clearance", to: "Employee team", tone: "success", doneTitle: "Cleared for release", doneBody: `${o.id} is cleared. The employee can now release the vehicle.` };
    case "hold_release":
      return { title: "Put the clearance on hold?", body: "The order goes back to the employee with your reason, to fix and resubmit.", cta: "Send back to employee", to: "Employee team", tone: "danger", facts: [{ label: "Reason", value: reason }], doneTitle: "Clearance on hold", doneBody: `${o.id} is back with the employee to fix.` };
    case "resubmit_release":
      return { title: "Resubmit for clearance?", body: "The Checker is asked to verify the order again.", cta: "Send to Checker", to: "Checker", doneTitle: "Resubmitted", doneBody: `${o.id} is back under release clearance.` };
    case "release_vehicle":
      return { title: `Release the ${v}?`, body: "This completes the order. The customer is notified that the vehicle is released.", cta: "Release vehicle", to: o.customer.name, tone: "success", doneTitle: "Vehicle released", doneBody: `${o.id} is complete and ${o.customer.name} has been notified.` };
    case "approve_change":
      return { title: "Approve the order change?", body: "The requested changes are applied to the order and recorded in the audit trail.", cta: "Approve change", tone: "success", doneTitle: "Change approved", doneBody: `The changes are applied to ${o.id}.` };
    case "reject_change":
      return { title: "Return the order change?", body: "Nothing on the order changes; the requester sees your reason.", cta: "Return change", tone: "danger", facts: [{ label: "Reason", value: reason }], doneTitle: "Change returned", doneBody: `${o.id} stays as it was.` };
    case "confirm_stock_found":
      return { title: "Confirm the vehicle is in stock?", body: "The employee is told the stock check passed.", cta: "Confirm stock found", to: "Employee team", tone: "success", doneTitle: "Stock found", doneBody: `${o.id} is confirmed in stock.` };
    case "confirm_stock_not_found":
      return { title: "Mark the vehicle as not found?", body: "The employee is told the stock check failed, with your note.", cta: "Mark not found", to: "Employee team", tone: "danger", facts: [{ label: "Note", value: reason }], doneTitle: "Stock not found", doneBody: `The employee has been told about ${o.id}.` };
    case "pass_inspection":
      return { title: "Pass the inspection?", body: "The inspection details are saved on the order and the employee is told it passed. Generate PO is unlocked.", cta: "Pass inspection", to: "Employee team", tone: "success", doneTitle: "Inspection passed", doneBody: `${o.id} passed inspection.` };
    case "fail_inspection":
      return { title: "Fail the inspection?", body: "The inspection details are saved and a blocking exception goes to the employee with your note.", cta: "Fail inspection", to: "Employee team", tone: "danger", facts: [{ label: "Note", value: reason }], doneTitle: "Inspection failed", doneBody: `The employee has been told about ${o.id}.` };
    default:
      return null;
  }
}
