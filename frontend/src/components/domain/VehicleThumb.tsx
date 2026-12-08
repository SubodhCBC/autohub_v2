/* eslint-disable @next/next/no-img-element -- vehicle photos may be static SVGs or uploaded data URLs */
import { CarFront } from "lucide-react";
import { cn } from "@/lib/cn";
import { vehicleName, vehiclePhoto } from "@/domain/selectors";
import type { Order } from "@/types/domain";

/**
 * The vehicle on an order, as a small photo — the same 16:10 frame as the photo grid on the
 * customer's order page, so a row and the order it opens show the same picture.
 *
 * Every order carries photos, but an order captured before they did (or one whose photo fails
 * to load) falls back to the car icon rather than an empty frame.
 */
export function VehicleThumb({ order: o, className }: { order: Order; className?: string }) {
  const photo = vehiclePhoto(o);
  return (
    <span className={cn("relative block shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-slate-50", className)}>
      {photo ? (
        <img src={photo.url} alt={photo.label ? `${vehicleName(o)} — ${photo.label}` : vehicleName(o)} loading="lazy" className="size-full object-cover" />
      ) : (
        <span className="flex size-full items-center justify-center text-ink-400">
          <CarFront className="size-4" />
        </span>
      )}
    </span>
  );
}
