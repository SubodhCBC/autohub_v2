/**
 * Daily reconciliation against the interim ledger (US-09).
 *
 * Each invoiced order is compared on instruction, ledger invoice number,
 * balance and payment status. Matches are marked reconciled; every difference
 * is routed to the Finance work queue as a "reconciliation" exception with the
 * reasons, so it is investigated and closed with an audit trail.
 */
import type { Database, Order } from "@/types/domain";
import { assertCan } from "./permissions";
import { audit, type Actor } from "./workflow";

const money = (n: number) => `$${n.toLocaleString("en-NZ", { maximumFractionDigits: 2 })}`;

/** Ways an order disagrees with the interim ledger. Empty = in agreement. */
export function ledgerDifferences(db: Database, o: Order): string[] {
  const inv = o.invoice;
  if (!inv) return [];
  const out: string[] = [];
  const posted = ["invoiced", "paid", "release_review", "released", "delivered"].includes(o.stage);
  if (posted && !inv.invoiceNo) out.push("Ledger invoice number missing");
  if (inv.instructionId !== `INS-${o.id.slice(3)}`) out.push("Instruction ID does not match the order");
  const paid = (inv.payments ?? []).reduce((s, p) => s + p.amount, 0);
  if (inv.payments?.length && Math.abs(inv.total - paid - inv.balance) > 0.01) out.push(`Payments ${money(paid)} don't match the ledger balance ${money(inv.balance)}`);
  if (o.paymentStatus === "cleared" && inv.balance > 0) out.push(`Status cleared but ${money(inv.balance)} still outstanding`);
  if (o.paymentStatus === "held") out.push("Payment on hold in the ledger");
  if ((o.stage === "released" || o.stage === "delivered") && o.paymentStatus !== "cleared" && !o.fundingException) out.push("Released without cleared payment");
  db.exceptions.filter((e) => e.orderId === o.id && e.type === "payment" && e.status === "open").forEach((e) => out.push(e.reason));
  return out;
}

export type MatchState = "matched" | "difference" | "pending";

export function matchState(db: Database, o: Order): MatchState {
  if (o.reconciled) return "matched";
  return ledgerDifferences(db, o).length ? "difference" : "pending";
}

/** Records ready to match: cleared, delivered or paid, and in agreement with the ledger. */
function ready(db: Database, o: Order) {
  return !o.reconciled && o.paymentStatus === "cleared" && ["paid", "release_review", "released", "delivered"].includes(o.stage) && ledgerDifferences(db, o).length === 0;
}

export function runReconciliation(db: Database, actor: Actor) {
  assertCan(actor.role, "reconciliation.run");
  const draft = structuredClone(db);
  const now = new Date().toISOString();
  let matched = 0;
  let routed = 0;
  for (const o of draft.orders) {
    if (o.reconciled) continue;
    if (ready(draft, o)) {
      o.reconciled = true;
      matched++;
      continue;
    }
    const diffs = ledgerDifferences(draft, o).filter((d) => !draft.exceptions.some((e) => e.orderId === o.id && e.type === "payment" && e.status === "open" && e.reason === d));
    if (!diffs.length) continue;
    const open = draft.exceptions.find((e) => e.orderId === o.id && e.type === "reconciliation" && e.status === "open");
    const reason = `Ledger difference: ${diffs.join("; ")}`;
    if (open) {
      open.reason = reason;
      continue;
    }
    draft.exceptions.unshift({
      id: `exc_${crypto.randomUUID().slice(0, 8)}`,
      orderId: o.id,
      type: "reconciliation",
      reason,
      severity: "medium",
      blocking: false,
      ownerRole: "finance",
      status: "open",
      createdAt: now,
    });
    audit(draft, "system", "Exception raised", reason, o.id);
    routed++;
  }
  audit(draft, actor, "Daily reconciliation run", `${matched} matched · ${routed} new differences routed to the finance queue`);
  return { db: draft, matched, routed };
}
