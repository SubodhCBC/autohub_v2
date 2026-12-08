"use client";

import { motion } from "framer-motion";
import { ArrowRight, CarFront, CircleCheck, Clock3, Ship, Truck } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { fadeUp } from "@/lib/motion";
import { StatCard } from "./StatCard";
import { Badge } from "@/components/ui/Badge";
import { customerStage, ordersForCustomer } from "@/domain/customers";
import { CustomerWelcome } from "./CustomerWelcome";
import { VehicleThumb } from "@/components/domain/VehicleThumb";
import { statusOf } from "@/domain/workflow";
import { vehicleName } from "@/domain/selectors";
import { date, moneyExact } from "@/lib/format";
import type { SessionUser } from "@/types/auth";
import type { Database } from "@/types/domain";

/**
 * Customer portal › Dashboard — a buyer's version of the role dashboards: a greeting, the
 * same three tiles as My orders, then what is happening with each vehicle, newest first.
 * Everything comes from `ordersForCustomer`, so only this buyer's orders are ever read.
 */
export function CustomerDashboard({ user, db }: { user: SessionUser; db: Database }) {
  const orders = ordersForCustomer(db, user.email);
  // Day one for a buyer isn't "the workspace is empty" — it's "nothing has been ordered for me
  // yet", which is also what a brand-new registration looks like. They get the welcome instead
  // of a wall of zeroes, the same as every other portal.
  if (orders.length === 0) return <CustomerWelcome user={user} />;
  const released = orders.filter((o) => o.stage === "released");
  const open = orders.filter((o) => o.stage !== "released");
  const awaitingPayment = orders.filter((o) => customerStage(statusOf(o).key).key === "payment");
  const today = new Date().toLocaleDateString("en-NZ", { weekday: "long", day: "numeric", month: "long" });

  return (
    <motion.div {...fadeUp} className="space-y-5">
      {/* Greeting */}
      <section className="relative overflow-hidden rounded-[22px] border border-slate-200/80 bg-white px-5 py-6 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_24px_48px_-32px_rgb(16_24_40/0.28)] sm:px-7">
        <p className="text-overline text-brand-600">{today}</p>
        <h1 className="mt-2 text-[26px] leading-tight font-semibold tracking-[-0.025em] text-ink-900">Welcome back, {user.name.split(" ")[0]}</h1>
        <p className="mt-1.5 text-[14.5px] text-ink-500">
          {/* With nothing in transit the three tiles all read low — say why, rather than leave zeroes to explain themselves. */}
          {open.length === 0
            ? `Nothing is in transit right now — ${released.length === 1 ? "your vehicle has" : `all ${released.length} of your vehicles have`} been released.`
            : `You have ${open.length} order${open.length === 1 ? "" : "s"} on the way${awaitingPayment.length ? ` · ${awaitingPayment.length} waiting for your payment` : ""}.`}
        </p>
      </section>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        {/* "In progress", not "Orders with Autohub": a released vehicle is no longer with us, and a
            tile reading 0 beside a list of orders reads like a bug. */}
        <StatCard label="In progress" value={open.length} icon={<CarFront />} tone="brand" href="/orders" />
        <StatCard label="Awaiting your payment" value={awaitingPayment.length} icon={<Clock3 />} tone="amber" href="/orders" />
        <StatCard label="Released to you" value={released.length} icon={<Truck />} tone="sage" href="/orders" />
      </div>

      <section className={cn(cardSurface, "hover:translate-y-0")}>
        <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 sm:px-6">
          <h2 className="text-[15px] font-semibold text-ink-900">Your orders</h2>
          <Link href="/orders" className="group inline-flex items-center gap-1 text-[12.5px] font-semibold text-brand-600 hover:text-brand-700">
            See all <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </header>

        <ul className="divide-y divide-slate-100">
            {orders.slice(0, 6).map((o) => {
              const stage = customerStage(statusOf(o).key);
              const tone = stage.tone === "success" ? "success" : stage.tone === "warning" ? "warning" : stage.tone === "violet" ? "violet" : stage.tone === "info" ? "info" : "neutral";
              return (
                <li key={o.id}>
                  <Link href={`/orders/${o.id}`} className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-slate-50/80 sm:px-6">
                    {/* Same photo as the row on My orders and the order itself. */}
                    <VehicleThumb order={o} className="h-12 w-[4.5rem]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold text-ink-900 group-hover:text-brand-700">
                        {vehicleName(o)} <span className="font-normal text-ink-400">· {o.id}</span>
                      </p>
                      <p className="truncate text-[12.5px] text-ink-500">
                        <Ship className="mr-1 inline size-3.5 -translate-y-px" />
                        {o.voyage.arrivedAt ? `Landed ${o.voyage.destinationPort}` : `${o.voyage.destinationPort} · ETA ${date(o.voyage.eta)}`}
                      </p>
                    </div>
                    <div className="hidden shrink-0 text-right sm:block">
                      {o.invoice?.invoiceNo ? (
                        <>
                          <p className="text-[13px] font-semibold text-ink-900 tabular-nums">{moneyExact(o.invoice.total)}</p>
                          <p className={cn("text-[11.5px] font-medium", o.paymentStatus === "cleared" ? "text-sage-700" : "text-amber-700")}>
                            {o.paymentStatus === "cleared" ? (
                              <span className="inline-flex items-center gap-1">
                                <CircleCheck className="size-3" /> Paid
                              </span>
                            ) : (
                              "Payment due"
                            )}
                          </p>
                        </>
                      ) : (
                        <p className="text-[12px] text-ink-400">Not invoiced yet</p>
                      )}
                    </div>
                    <Badge variant={tone} dot>
                      {stage.label}
                    </Badge>
                    <ArrowRight className="size-4 shrink-0 text-ink-300 transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600" />
                  </Link>
                </li>
              );
          })}
        </ul>
      </section>
    </motion.div>
  );
}
