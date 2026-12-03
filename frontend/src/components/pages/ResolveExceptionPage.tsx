"use client";

import { useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import { ArrowLeft, ArrowRight, CalendarClock, CarFront, CircleCheck, ListChecks, Route, UserRound, Users, Lock, Paperclip, ShieldAlert, ShieldCheck, TriangleAlert, Upload, X } from "lucide-react";
import { exceptionContext } from "@/domain/exceptionContext";
import { RelatedFields, StageChip } from "@/components/domain/ExceptionContext";
import { can } from "@/domain/permissions";
import { FilePickButton } from "@/components/domain/FilePickButton";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { usePortalRouter } from "@/hooks/usePortal";
import { Avatar } from "@/components/ui/Avatar";
import { Badge } from "@/components/ui/Badge";
import { Button, Field, Textarea } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { PaymentBadge, RoleBadge, StatusBadge } from "@/components/domain/badges";
import { queueFor, queueStageLabel } from "@/domain/queue";
import { actionLabel } from "@/domain/workflow";
import { employeeIdOf, userName, vehicleName } from "@/domain/selectors";
import { dateTime, moneyExact, relative } from "@/lib/format";
import { ROLE_LABELS } from "@/types/auth";
import type { PaymentAttachment } from "@/types/domain";

const sizeText = (kb: number) => (kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`);

/**
 * Exceptions › Resolve, on its own page (no longer a bare modal):
 *   1. The exception in full — what, how serious, what it blocks, who raised it, the order it sits on
 *      and what has happened on that order.
 *   2. The resolution note.
 *   3. A confirmation, then a "Resolved" screen.
 * Read-only when the exception is already resolved or belongs to another team.
 */
export function ResolveExceptionPage() {
  const { id } = useParams<{ id: string }>();
  const { db, user, run } = useWorkspace();
  const router = usePortalRouter();
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [files, setFiles] = useState<PaymentAttachment[]>([]);
  const [done, setDone] = useState<{ note: string; at: string; files: number } | null>(null);
  if (!db || !user) return null;

  const e = db.exceptions.find((x) => x.id === id);
  if (!e) {
    return (
      <Card>
        <EmptyState
          icon={<ShieldCheck />}
          title="Exception not found"
          description={`We couldn't find ${id}.`}
          action={
            <Link href="/exceptions" className="text-sm font-semibold text-brand-600">
              Back to exceptions
            </Link>
          }
        />
      </Card>
    );
  }

  const o = db.orders.find((x) => x.id === e.orderId);
  const orderHref = user.role === "checker" ? `/approvals/${e.orderId}` : `/orders/${e.orderId}`;
  const canResolve = e.status === "open" && user.role === e.ownerRole;
  const raiser = e.raisedBy;
  const raiserRole = raiser ? db.users.find((u) => u.id === raiser)?.role : undefined;
  const others = db.exceptions.filter((x) => x.orderId === e.orderId && x.id !== e.id);
  const activity = db.audit.filter((a) => a.orderId === e.orderId).slice(0, 6);
  const stage = o ? (user.role === "admin" ? undefined : queueStageLabel(queueFor(db, user.role), o)) : undefined;

  function resolve() {
    const text = note.trim();
    if (run("resolve_exception", e!.orderId, { exceptionId: e!.id, reason: text, attachments: files })) {
      setConfirming(false);
      setDone({ note: text, at: new Date().toISOString(), files: files.length });
    }
  }

  // Resolved: confirm on the page, with where to go next.
  if (done) {
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }} className="mx-auto w-full max-w-xl">
        <section className={cn(cardSurface, "text-center")}>
          <div className="px-6 pt-10 pb-8 sm:px-10">
            <motion.span
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.1 }}
              className="mx-auto flex size-16 items-center justify-center rounded-full bg-sage-50 text-sage-600 ring-8 ring-sage-50/60"
            >
              <CircleCheck className="size-8" />
            </motion.span>
            <h2 className="mt-5 text-[22px] font-semibold tracking-[-0.02em] text-ink-900">Exception resolved</h2>
            <p className="mt-1 text-[13.5px] text-ink-500">{e.reason}</p>
            <dl className="mx-auto mt-6 max-w-sm divide-y divide-slate-100 rounded-xl border border-slate-200 text-left text-[13.5px]">
              {[
                ["Order", o ? `${o.id} · ${vehicleName(o)}` : e.orderId],
                ["Resolved by", `${userName(db, user.id)} · ${dateTime(done.at)}`],
                ["Note", done.note],
                ["Attachments", done.files ? `${done.files} file${done.files === 1 ? "" : "s"}` : "None"],
                ["Next", e.blocking ? "The block is lifted — the order can move on" : "Nothing else to do"],
              ].map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
                  <dt className="shrink-0 text-ink-400">{k}</dt>
                  <dd className="min-w-0 text-right break-words text-ink-800">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <footer className="flex flex-col-reverse items-center justify-center gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-4 sm:flex-row">
            <Button variant="secondary" size="lg" onClick={() => router.push(orderHref)}>
              View order
            </Button>
            <Button size="lg" rightIcon={<ArrowRight />} onClick={() => router.push("/exceptions")}>
              Back to exceptions
            </Button>
          </footer>
        </section>
      </motion.div>
    );
  }

  // Files already linked to this exception (attached when it was raised or resolved).
  const linked = (o?.evidence ?? []).filter((x) => e.evidenceIds?.includes(x.id));
  const tone = e.status === "resolved" ? "resolved" : e.blocking ? "blocking" : "open";
  // Stage + related Create order fields, read live from the order (domain/exceptionContext).
  const ctx = exceptionContext(db, e);
  const canEditFields = !!o && o.stage !== "released" && can(user.role, "orders.edit");

  return (
    <div className="space-y-5">
      <BackLink href="/exceptions">
        Exceptions
      </BackLink>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        {/* 1 · The exception in full */}
        <div className="min-w-0 space-y-5">
          <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
            <div className="flex items-start gap-4 px-5 pt-5 pb-4 sm:px-6">
              <span
                className={cn(
                  "flex size-11 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset [&_svg]:size-5",
                  tone === "resolved" ? "bg-sage-50 text-sage-600 ring-sage-100" : tone === "blocking" ? "bg-red-50 text-red-600 ring-red-100" : "bg-amber-50 text-amber-600 ring-amber-100",
                )}
              >
                {tone === "resolved" ? <CircleCheck /> : tone === "blocking" ? <ShieldAlert /> : <TriangleAlert />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-overline">Exception · {e.orderId}</p>
                <h1 className="mt-1 text-[19px] leading-snug font-semibold tracking-[-0.02em] text-ink-900">{e.reason}</h1>
                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {e.status === "resolved" ? (
                    <Badge variant="success" dot>
                      Resolved
                    </Badge>
                  ) : e.blocking ? (
                    <Badge variant="danger" dot pulse>
                      Blocking
                    </Badge>
                  ) : (
                    <Badge variant="warning" dot>
                      Open
                    </Badge>
                  )}
                </div>

              </div>
            </div>

            <p
              className={cn(
                "mx-5 mb-5 rounded-xl px-4 py-3 text-[13px] sm:mx-6",
                tone === "resolved" ? "bg-sage-50/70 text-sage-800" : tone === "blocking" ? "bg-red-50/70 text-red-800" : "bg-amber-50/70 text-amber-800",
              )}
            >
              {e.status === "resolved"
                ? "This exception is resolved — nothing more to do."
                : e.blocking
                  ? "Blocking: the order can't move on (release clearance stays closed) until this is resolved."
                  : "Not blocking: the order keeps moving, but this needs following up."}
            </p>

            {/* Who raised it, when, where it came from, and who resolves it — roomy tiles on a soft band */}
            <dl className="grid grid-cols-1 gap-3 border-t border-slate-100 bg-[#f6f7f9] p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-4">
              <FactTile label="Raised by" icon={<UserRound />}>
                <span className="flex items-center gap-2">
                  <Avatar name={raiser ? userName(db, raiser) : "System"} size="xs" />
                  <span className="truncate">{raiser ? userName(db, raiser) : "System check"}</span>
                </span>
                <FactSub>{raiser ? [raiserRole && ROLE_LABELS[raiserRole], employeeIdOf(db, raiser)].filter(Boolean).join(" · ") : "At order entry"}</FactSub>
              </FactTile>
              <FactTile label="Raised at" icon={<CalendarClock />}>
                {dateTime(e.createdAt)}
                <FactSub>Open for {relative(e.createdAt).replace(" ago", "")}</FactSub>
              </FactTile>
              <FactTile label="Raised from" icon={<Route />}>
                {ctx ? <StageChip stage={ctx.stage} /> : "—"}
                <FactSub>Order stage when raised</FactSub>
              </FactTile>
              <FactTile label="Owner" icon={<Users />}>
                <RoleBadge role={e.ownerRole} />
                <FactSub>{user.role === e.ownerRole ? "Your team resolves it" : `${ROLE_LABELS[e.ownerRole]} resolves it`}</FactSub>
              </FactTile>
            </dl>

            {e.status === "resolved" && (
              <div className="border-t border-slate-100 px-5 py-4 sm:px-6">
                <p className="text-overline mb-1">Resolution</p>
                <p className="text-[13.5px] text-ink-800">{e.resolution ?? "—"}</p>
                {linked.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {linked.map((f) => (
                      <li key={f.id} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 text-[12px] text-ink-700 ring-1 ring-slate-200 ring-inset">
                        <Paperclip className="size-3.5 text-ink-400" />
                        {f.fileName}
                        <span className="text-ink-400">{sizeText(f.sizeKb)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {e.resolvedBy && (
                  <p className="text-caption mt-1">
                    {userName(db, e.resolvedBy)} · {e.resolvedAt ? dateTime(e.resolvedAt) : ""}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* The Create order fields it's about, with their current values */}
          {ctx && ctx.fields.length > 0 && (
            <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
              <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
                <span className="flex size-9 items-center justify-center rounded-xl bg-slate-50 text-ink-600 ring-1 ring-slate-200 ring-inset">
                  <ListChecks className="size-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-semibold text-ink-900">Related order fields</h2>
                  <p className="text-caption">
                    {`${ctx.fields.length} field${ctx.fields.length > 1 ? "s" : ""} from Create order · current values from the order`}
                  </p>
                </div>
              </header>
              <div className="bg-[#f2f4f7] px-5 py-4 sm:px-6">
                <RelatedFields ctx={ctx} editHref={canEditFields && o ? (i) => `/orders/${o.id}/edit?step=${i}&back=exception&ex=${e.id}` : undefined} />
              </div>
            </section>
          )}

          {/* The order it sits on */}
          {o && (
            <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0")}>
              <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3 sm:px-6">
                <h2 className="text-[14px] font-semibold text-ink-900">Order</h2>
                <Link href={orderHref} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand-600 hover:text-brand-700">
                  View order <ArrowRight className="size-3.5" />
                </Link>
              </header>
              <div className="flex items-center gap-3 px-5 py-4 sm:px-6">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-ink-500 ring-1 ring-slate-200/80 ring-inset">
                  <CarFront className="size-[18px]" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold text-ink-900">
                    {o.id} · {vehicleName(o)}
                  </p>
                  <p className="truncate text-[12px] text-ink-500">
                    <span className="font-mono tracking-tight">{o.vehicle.vin}</span> · {o.customer.name}
                  </p>
                </div>
                <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
                  {/* The stage already shows once as "Raised from" above — repeat it here only once the order has moved on. */}
                  {(!ctx || ctx.moved) && <StatusBadge order={o} label={stage} />}
                  <PaymentBadge status={o.paymentStatus} />
                </div>
              </div>
              <dl className="grid grid-cols-2 border-t border-slate-100 sm:grid-cols-4 sm:divide-x sm:divide-slate-100">
                <Fact label="Created by">{userName(db, o.ownerId)}</Fact>
                <Fact label="Created at">{dateTime(o.createdAt)}</Fact>
                <Fact label="PO">{o.billing?.po ? `${o.billing.po.number}` : "—"}</Fact>
                <Fact label="Value">{o.invoice?.invoiceNo ? moneyExact(o.invoice.total) : o.billing?.po ? moneyExact(o.billing.po.amount) : "—"}</Fact>
              </dl>
            </section>
          )}

          {/* Context: other exceptions on the order and its recent activity */}
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <section className={cn(cardSurface, "hover:translate-y-0")}>
              <header className="border-b border-slate-100 px-5 py-3">
                <h2 className="text-[14px] font-semibold text-ink-900">Other exceptions on this order</h2>
              </header>
              {others.length === 0 ? (
                <p className="px-5 py-6 text-center text-[13px] text-ink-400">None — this is the only one.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {others.map((x) => (
                    <li key={x.id}>
                      <Link href={`/exceptions/${x.id}`} className="flex items-start gap-2.5 px-5 py-2.5 hover:bg-slate-50/70">
                        <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", x.status === "resolved" ? "bg-sage-500" : x.blocking ? "bg-red-500" : "bg-amber-400")} />
                        <span className="min-w-0">
                          <span className={cn("block truncate text-[13px] font-medium", x.status === "resolved" ? "text-ink-400 line-through" : "text-ink-800")}>{x.reason}</span>
                          <span className="block text-[11.5px] text-ink-400">
                            {x.status === "resolved" ? "Resolved" : ROLE_LABELS[x.ownerRole]} · {relative(x.createdAt)}
                          </span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className={cn(cardSurface, "hover:translate-y-0")}>
              <header className="border-b border-slate-100 px-5 py-3">
                <h2 className="text-[14px] font-semibold text-ink-900">Recent activity</h2>
              </header>
              {activity.length === 0 ? (
                <p className="px-5 py-6 text-center text-[13px] text-ink-400">No activity yet.</p>
              ) : (
                <ol className="divide-y divide-slate-100">
                  {activity.map((ev) => (
                    <li key={ev.id} className="flex items-center gap-2.5 px-5 py-2.5">
                      <Avatar name={userName(db, ev.actorId)} size="xs" />
                      <p className="min-w-0 flex-1 truncate text-[12.5px] text-ink-700">
                        <span className="font-medium text-ink-900">{actionLabel(ev.action)}</span> · {userName(db, ev.actorId)}
                      </p>
                      <span className="shrink-0 text-[11px] text-ink-400">{relative(ev.at).replace(" ago", "")}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </div>

        {/* 2 · The resolution note */}
        <aside className="lg:sticky lg:top-24">
          <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0", canResolve && "border-brand-200")}>
            <header className="border-b border-slate-100 px-5 py-4">
              <h2 className="text-[15px] font-semibold text-ink-900">Resolve</h2>
              <p className="text-caption mt-0.5">Say what was checked or corrected. It&apos;s kept with the exception and in the audit trail.</p>
            </header>
            {canResolve ? (
              <>
                <div className="px-5 py-4">
                  <Field label="Resolution note" required hint="Recorded with your name and the time.">
                    <Textarea rows={6} value={note} onChange={(ev) => setNote(ev.target.value)} placeholder="e.g. Biosecurity clearance document received and filed against the order" />
                  </Field>
                  <Field label="Attachments (optional)" hint="Supporting documents — PDF, image, Word or Excel." className="mt-4">
                    <div className="space-y-2">
                      {files.length > 0 && (
                        <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                          {files.map((f, i) => (
                            <li key={`${f.fileName}-${i}`} className="flex items-center gap-2.5 px-3 py-2">
                              <Paperclip className="size-4 shrink-0 text-ink-400" />
                              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink-800">{f.fileName}</span>
                              <span className="shrink-0 text-[11.5px] text-ink-400 tabular-nums">{sizeText(f.sizeKb)}</span>
                              <button
                                type="button"
                                aria-label={`Remove ${f.fileName}`}
                                onClick={() => setFiles(files.filter((_, j) => j !== i))}
                                className="flex size-7 shrink-0 items-center justify-center rounded-lg text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                              >
                                <X className="size-3.5" />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                      <FilePickButton
                        onPick={(file) => setFiles([...files, { fileName: file.name, sizeKb: Math.max(1, Math.round(file.size / 1024)), mime: file.type || undefined }])}
                        className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-3 text-[13px] font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-700"
                      >
                        <Upload className="size-4" />
                        {files.length ? "Attach another file" : "Attach a file"}
                      </FilePickButton>
                    </div>
                  </Field>
                </div>
                <footer className="flex justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3.5">
                  <Button variant="secondary" onClick={() => router.push("/exceptions")}>
                    Cancel
                  </Button>
                  <Button rightIcon={<ArrowRight />} disabled={!note.trim()} onClick={() => setConfirming(true)}>
                    Review & resolve
                  </Button>
                </footer>
              </>
            ) : (
              <div className="flex items-start gap-3 px-5 py-5">
                <Lock className="mt-0.5 size-4 shrink-0 text-ink-400" />
                <p className="text-[13px] text-ink-600">
                  {e.status === "resolved" ? "Already resolved." : `Only ${ROLE_LABELS[e.ownerRole]} can resolve this exception — you can follow it here.`}
                </p>
              </div>
            )}
          </section>
        </aside>
      </div>

      {/* 3 · Confirm */}
      <Modal
        open={confirming}
        onClose={() => setConfirming(false)}
        title="Please confirm"
        description={`${e.orderId} · ${e.reason}`}
        icon={<ShieldCheck />}
        size="md"
        footer={
          <>
            <Button variant="secondary" leftIcon={<ArrowLeft />} onClick={() => setConfirming(false)}>
              Back
            </Button>
            <Button variant="success" rightIcon={<ArrowRight />} onClick={resolve}>
              Resolve exception
            </Button>
          </>
        }
      >
        <div className="text-center">
          <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-sage-50 text-sage-600 ring-1 ring-sage-100 ring-inset">
            <CircleCheck className="size-6" />
          </span>
          <h3 className="mt-4 text-[19px] font-semibold tracking-[-0.02em] text-ink-900">Resolve this exception?</h3>
          <p className="mx-auto mt-2 max-w-sm text-[13.5px] leading-relaxed text-ink-600">
            {e.blocking ? "The block on the order is lifted and it can move on." : "The exception is closed."} Your note is saved with your name and the time.
          </p>
        </div>
        <dl className="mt-5 divide-y divide-slate-100 rounded-xl border border-slate-200 text-[13px]">
          {[
            ["Exception", e.reason],
            ["Order", o ? `${o.id} · ${vehicleName(o)}` : e.orderId],
            ["Your note", note.trim()],
            ["Attachments", files.length ? files.map((f) => f.fileName).join(", ") : "None"],
          ].map(([k, v]) => (
            <div key={k} className="flex items-baseline justify-between gap-4 px-4 py-2.5">
              <dt className="shrink-0 text-ink-500">{k}</dt>
              <dd className="min-w-0 text-right font-medium break-words text-ink-900">{v}</dd>
            </div>
          ))}
        </dl>
      </Modal>
    </div>
  );
}

/** A fact as its own tile: icon chip + label, then a larger value and a quiet sub line. */
function FactTile({ label, icon, children }: { label: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0 rounded-xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-[border-color,box-shadow] duration-200 hover:border-slate-300/80 hover:shadow-[0_6px_16px_-10px_rgb(16_24_40/0.18)]">
      <dt className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.06em] text-ink-400 uppercase">
        <span className="flex size-6 items-center justify-center rounded-md bg-slate-50 text-ink-500 ring-1 ring-slate-200 ring-inset [&_svg]:size-3.5">{icon}</span>
        {label}
      </dt>
      <dd className="mt-3 space-y-1.5 text-[14px] font-semibold text-ink-900">{children}</dd>
    </div>
  );
}

function FactSub({ children }: { children: ReactNode }) {
  return <span className="block text-[12px] font-normal text-ink-400">{children}</span>;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 px-5 py-3.5 sm:px-6">
      <dt className="text-[11px] font-medium tracking-[0.04em] text-ink-400 uppercase">{label}</dt>
      <dd className="mt-1 text-[13px] font-semibold text-ink-900">{children}</dd>
    </div>
  );
}
