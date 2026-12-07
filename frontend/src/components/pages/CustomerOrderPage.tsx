/* eslint-disable @next/next/no-img-element -- vehicle photos may be static SVGs or uploaded data URLs */
"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { motion } from "framer-motion";
import { Banknote, CalendarDays, CarFront, CircleCheck, Clock3, Download, Expand, MapPin, ReceiptText, Ship, Truck } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { BackLink } from "@/components/layout/BackLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/FormControls";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { BillingDocModal } from "@/components/domain/BillingDocs";
import { CUSTOMER_STEPS, customerOrder, customerStage } from "@/domain/customers";
import { statusOf } from "@/domain/workflow";
import { vehicleName } from "@/domain/selectors";
import { date, dateTime, moneyExact } from "@/lib/format";
import { NoAccess } from "./NoAccess";
import type { Database, Order, VehicleImage } from "@/types/domain";

/**
 * Customer portal › one order. The buyer's own copy of the record: the vehicle, where it is
 * sailing, what they have been invoiced and how far the order has got.
 *
 * The order is fetched through `customerOrder`, which only returns it when it was placed for
 * the signed-in buyer — so typing another order's id into the URL finds nothing. Nothing
 * internal appears here: no audit trail, no staff names, no exceptions, no price breakdown
 * before it becomes their invoice.
 */
export function CustomerOrderPage() {
  const { id } = useParams<{ id: string }>();
  const { db, user } = useWorkspace();
  if (!db || !user) return null;
  if (user.role !== "customer") return <NoAccess />;

  const order = customerOrder(db, user.email, id);
  if (!order) {
    return (
      <Card>
        <EmptyState
          icon={<CarFront />}
          title="Order not found"
          description="We couldn't find that order on your account."
          action={
            <Link href="/orders" className="text-sm font-semibold text-brand-600">
              Back to my orders
            </Link>
          }
        />
      </Card>
    );
  }

  return <CustomerOrderView db={db} order={order} />;
}

function CustomerOrderView({ db, order: o }: { db: Database; order: Order }) {
  const [docOpen, setDocOpen] = useState(false);
  const [previewImg, setPreviewImg] = useState<VehicleImage | null>(null);
  const stage = customerStage(statusOf(o).key);
  const images = o.vehicle.images ?? [];
  const released = o.stage === "released";
  const inv = o.invoice;
  const paid = o.paymentStatus === "cleared";
  const tone =
    stage.tone === "success" ? "success" : stage.tone === "warning" ? "warning" : stage.tone === "violet" ? "violet" : stage.tone === "info" ? "info" : "neutral";

  return (
    <div className="space-y-5">
      <BackLink href="/orders">My orders</BackLink>

      {/* Hero — the one thing the buyer came for: what it is and where it has got to. */}
      <section className="relative overflow-hidden rounded-[22px] border border-slate-200/80 bg-white shadow-[0_1px_2px_rgb(16_24_40/0.04),0_24px_48px_-32px_rgb(16_24_40/0.28)]">
        <div className="flex flex-col gap-5 px-5 pt-6 pb-5 sm:px-7 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-ink-900 text-white shadow-[0_10px_24px_-12px_rgb(17_19_24/0.6)] [&_svg]:size-6">
              <CarFront />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-[28px] leading-none font-bold tracking-[-0.035em] text-ink-900">{o.id}</h1>
                <Badge variant={tone} dot>
                  {stage.label}
                </Badge>
              </div>
              <p className="mt-2 truncate text-[15px] font-medium text-ink-800">{vehicleName(o)}</p>
              <p className="mt-1 text-[13px] text-ink-500">{stage.caption}</p>
            </div>
          </div>

          <div className="shrink-0 lg:text-right">
            <p className="text-overline">{inv?.invoiceNo ? "Invoice total" : "Invoice"}</p>
            <p className="mt-1 text-[26px] leading-none font-semibold tracking-[-0.03em] text-ink-900 tabular-nums">{inv?.invoiceNo ? moneyExact(inv.total) : "—"}</p>
            {inv?.invoiceNo && (
              <p className={cn("mt-2 inline-flex items-center gap-1.5 text-[12.5px] font-medium", paid ? "text-sage-700" : "text-amber-700")}>
                {paid ? <CircleCheck className="size-3.5" /> : <Clock3 className="size-3.5" />}
                {paid ? "Paid in full" : `Due ${inv.dueAt ? date(inv.dueAt) : "on receipt"}`}
              </p>
            )}
          </div>
        </div>

        {/* Progress — the buyer's five milestones. */}
        <div className="px-5 pb-5 sm:px-7">
          <ol className="grid grid-cols-5 gap-2">
            {CUSTOMER_STEPS.map((label, i) => {
              const done = i < stage.step || (released && i <= stage.step);
              const current = i === stage.step && !released;
              return (
                <li key={label} className="min-w-0">
                  <span className={cn("block h-1.5 rounded-full", done ? (released ? "bg-sage-500" : "bg-brand-600") : current ? "bg-brand-300" : "bg-slate-200")} />
                  <p className={cn("mt-2 truncate text-[12px] font-semibold max-sm:hidden", current ? "text-brand-700" : done ? "text-ink-800" : "text-ink-400")}>{label}</p>
                </li>
              );
            })}
          </ol>
          <p className="mt-2.5 text-[12px] text-ink-500 sm:hidden">
            <span className="font-semibold text-ink-800">{CUSTOMER_STEPS[stage.step]}</span> · {stage.label}
          </p>
        </div>

        <dl className="grid grid-cols-2 border-t border-slate-100 bg-slate-50/50 lg:grid-cols-4">
          <Fact icon={<CalendarDays />} label="Ordered" value={date(o.createdAt)} />
          <Fact icon={<Ship />} label="Vessel" value={o.voyage.vessel} />
          <Fact icon={<MapPin />} label="Arriving" value={o.voyage.destinationPort} sub={o.voyage.arrivedAt ? `Landed ${date(o.voyage.arrivedAt)}` : `ETA ${date(o.voyage.eta)}`} />
          <Fact icon={<Truck />} label="Released" value={o.releasedAt ? date(o.releasedAt) : "Not yet"} />
        </dl>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel icon={<CarFront />} title="Your vehicle">
          {images.length > 0 && (
            <div className="py-3">
              <div className="grid grid-cols-3 gap-2.5">
                {images.map((img) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setPreviewImg(img)}
                    className="group relative aspect-[16/10] overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left transition hover:border-brand-300"
                  >
                    <img src={img.url} alt={img.label || vehicleName(o)} className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
                    <span className="absolute right-1.5 bottom-1.5 flex size-6 items-center justify-center rounded-md bg-white/90 text-ink-700 opacity-0 shadow-sm ring-1 ring-slate-200/80 transition-opacity group-hover:opacity-100">
                      <Expand className="size-3.5" />
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <Row label="Vehicle" value={vehicleName(o)} />
          <Row label="Chassis no." value={o.vehicle.vin} mono />
          <Row label="Colour" value={o.vehicle.colour} />
          <Row label="Odometer" value={o.vehicle.odometerKm ? `${o.vehicle.odometerKm.toLocaleString("en-NZ")} km` : undefined} />
        </Panel>

        <Panel icon={<Ship />} title="Shipping">
          <Row label="Vessel" value={o.voyage.vessel} />
          <Row label="Voyage" value={o.voyage.voyageNo} mono />
          <Row label="From" value={o.voyage.originPort} />
          <Row label="To" value={o.voyage.destinationPort} />
          <Row label={o.voyage.arrivedAt ? "Arrived" : "Estimated arrival"} value={date(o.voyage.arrivedAt ?? o.voyage.eta)} />
        </Panel>

        <Panel
          icon={<ReceiptText />}
          title="Invoice & payment"
          className="lg:col-span-2"
          action={
            inv?.invoiceNo ? (
              <Button size="sm" variant="secondary" leftIcon={<Download />} onClick={() => setDocOpen(true)}>
                Download invoice
              </Button>
            ) : undefined
          }
        >
          {inv?.invoiceNo ? (
            <>
              <Row label="Invoice no." value={inv.invoiceNo} mono />
              <Row label="Total (incl. GST)" value={moneyExact(inv.total)} />
              <Row label="Payment due" value={inv.dueAt ? date(inv.dueAt) : "On receipt"} />
              <Row
                label="Status"
                value={
                  paid ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-sage-700">
                      <Banknote className="size-4" /> Paid in full
                      {o.invoice?.payments?.length ? ` · ${dateTime(o.invoice.payments[o.invoice.payments.length - 1].at)}` : ""}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                      <Clock3 className="size-4" /> Awaiting payment in full
                    </span>
                  )
                }
              />
            </>
          ) : (
            <p className="rounded-xl bg-slate-50/80 px-4 py-3.5 text-[13px] text-ink-500 ring-1 ring-slate-100 ring-inset">
              Your invoice is being prepared. We&apos;ll email it to you as soon as it&apos;s ready.
            </p>
          )}
        </Panel>
      </div>

      <BillingDocModal db={db} order={o} kind={docOpen ? "invoice" : null} onClose={() => setDocOpen(false)} />

      <Modal open={!!previewImg} onClose={() => setPreviewImg(null)} title={previewImg?.label || vehicleName(o)} description={`${vehicleName(o)} · ${o.vehicle.vin}`} icon={<CarFront />} size="lg">
        {previewImg && (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <img src={previewImg.url} alt={previewImg.label || vehicleName(o)} className="max-h-[70vh] w-full object-contain" />
          </div>
        )}
      </Modal>
    </div>
  );
}

function Fact({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 border-slate-100 px-3.5 py-3 odd:border-r max-lg:[&:nth-child(-n+2)]:border-b sm:px-6 sm:py-3.5 lg:border-r lg:last:border-r-0">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white text-ink-500 ring-1 ring-slate-200 ring-inset [&_svg]:size-4">{icon}</span>
      <div className="min-w-0">
        <dt className="text-[10px] leading-4 font-medium tracking-[0.04em] text-ink-400 uppercase sm:text-[11px]">{label}</dt>
        <dd className="truncate text-[12.5px] leading-snug font-semibold text-ink-900 sm:text-[13px]">{value}</dd>
        {sub && <dd className="truncate text-[11px] text-ink-400 sm:text-[11.5px]">{sub}</dd>}
      </div>
    </div>
  );
}

function Panel({ icon, title, action, children, className }: { icon: React.ReactNode; title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }} className={cn(cardSurface, "hover:translate-y-0", className)}>
      <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5 sm:px-6">
        <div className="flex items-center gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-ink-600 ring-1 ring-slate-200/80 ring-inset [&_svg]:size-4">{icon}</span>
          <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink-900">{title}</h2>
        </div>
        {action}
      </header>
      <dl className="divide-y divide-slate-100 px-5 py-1 sm:px-6">{children}</dl>
    </motion.section>
  );
}

function Row({ label, value, mono }: { label: string; value?: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-2.5 text-[13px]">
      <dt className="shrink-0 text-ink-500">{label}</dt>
      <dd className={cn("min-w-0 text-right font-medium text-ink-900", mono && "font-mono text-[12.5px] tracking-tight")}>{value || <span className="font-sans font-normal text-ink-300">—</span>}</dd>
    </div>
  );
}
