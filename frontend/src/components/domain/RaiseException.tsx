"use client";

import { useMemo, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { Button, Checkbox, Field, Select, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { EXCEPTION_TYPE_LABEL } from "./badges";
import { vehicleName } from "@/domain/selectors";
import { ROLE_LABELS, type Role } from "@/types/auth";
import type { Database, ExceptionSeverity, ExceptionType } from "@/types/domain";
import type { useWorkspace } from "@/hooks/useWorkspace";

type Run = ReturnType<typeof useWorkspace>["run"];

const TYPES: ExceptionType[] = ["validation", "duplicate", "missing_evidence", "pricing", "payment", "other"];
/** The team that usually fixes each kind of problem (can be changed). */
const DEFAULT_OWNER: Record<ExceptionType, Exclude<Role, "admin">> = {
  validation: "employee",
  duplicate: "employee",
  missing_evidence: "employee",
  pricing: "checker",
  payment: "finance",
  reconciliation: "finance",
  other: "employee",
};

/**
 * Raise an exception on an order by hand. The reason is required; it lands in
 * the Exceptions table and every count updates (status bar, badges, other tabs).
 * Without `orderId` the user also picks the order.
 */
export function RaiseExceptionModal({ db, open, onClose, run, orderId }: { db: Database; open: boolean; onClose: () => void; run: Run; orderId?: string }) {
  const orders = useMemo(() => db.orders.filter((o) => o.stage !== "delivered").sort((a, b) => b.createdAt.localeCompare(a.createdAt)), [db]);
  const [order, setOrder] = useState(orderId ?? "");
  const [type, setType] = useState<ExceptionType>("other");
  const [owner, setOwner] = useState<Exclude<Role, "admin">>("employee");
  const [severity, setSeverity] = useState<ExceptionSeverity>("medium");
  const [blocking, setBlocking] = useState(true);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const target = orderId ?? order;

  function reset() {
    setOrder(orderId ?? "");
    setType("other");
    setOwner("employee");
    setSeverity("medium");
    setBlocking(true);
    setReason("");
    setTried(false);
  }

  function close() {
    reset();
    onClose();
  }

  function submit() {
    setTried(true);
    if (!target || !reason.trim()) return;
    const ok = run("raise_exception", target, { reason: reason.trim(), exception: { type, severity, blocking, ownerRole: owner } }, "Exception raised");
    if (ok) close();
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Raise exception"
      description={orderId ? `${orderId} · it goes into the Exceptions queue for the team you choose` : "It goes into the Exceptions queue for the team you choose"}
      icon={<TriangleAlert />}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button variant="danger" onClick={submit} disabled={!reason.trim() || !target}>
            Raise exception
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {!orderId && (
          <Field label="Order" required htmlFor="rx-order" error={tried && !target ? "Choose the order" : undefined}>
            <Select
              id="rx-order"
              value={order}
              placeholder="Select an order"
              onChange={(e) => setOrder(e.target.value)}
              options={orders.map((o) => ({ value: o.id, label: `${o.id} · ${vehicleName(o)} · ${o.customer.name}` }))}
            />
          </Field>
        )}
        <Field label="Reason" required htmlFor="rx-reason" error={tried && !reason.trim() ? "Tell the team what's wrong" : undefined} hint="What's wrong, and what needs to happen. Recorded with your name and the time.">
          <Textarea id="rx-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Odometer on the export certificate doesn't match the auction sheet" />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Type" htmlFor="rx-type">
            <Select
              id="rx-type"
              value={type}
              onChange={(e) => {
                const t = e.target.value as ExceptionType;
                setType(t);
                setOwner(DEFAULT_OWNER[t]);
              }}
              options={TYPES.map((t) => ({ value: t, label: EXCEPTION_TYPE_LABEL[t] }))}
            />
          </Field>
          <Field label="Team to fix it" htmlFor="rx-owner">
            <Select id="rx-owner" value={owner} onChange={(e) => setOwner(e.target.value as Exclude<Role, "admin">)} options={(["employee", "finance", "checker"] as const).map((r) => ({ value: r, label: ROLE_LABELS[r] }))} />
          </Field>
          <Field label="Severity" htmlFor="rx-severity">
            <Select
              id="rx-severity"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as ExceptionSeverity)}
              options={[
                { value: "low", label: "Low" },
                { value: "medium", label: "Medium" },
                { value: "high", label: "High" },
              ]}
            />
          </Field>
        </div>
        <Checkbox id="rx-blocking" checked={blocking} onChange={(e) => setBlocking(e.target.checked)} label="Stop release until this is fixed" description="The vehicle can't be released or delivered while this exception is open." />
      </div>
    </Modal>
  );
}
