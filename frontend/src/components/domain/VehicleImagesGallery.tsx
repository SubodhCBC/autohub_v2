/* eslint-disable @next/next/no-img-element -- vehicle photos may be SVG placeholders or uploaded data URLs */
"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, CarFront, Expand, ImageOff, Images } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { Badge } from "@/components/ui/Badge";
import { buttonClasses } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { vehicleName } from "@/domain/selectors";
import { plural } from "@/lib/format";
import type { Order } from "@/types/domain";

/**
 * Vehicle image gallery with interactive lightbox modal and a clean empty-state
 * placeholder when no bulk images have been matched to the order's VIN yet.
 */
export function VehicleImagesGallery({
  order: o,
  embedded = false,
  canUpload = false,
  className,
}: {
  order: Order;
  embedded?: boolean;
  canUpload?: boolean;
  className?: string;
}) {
  const images = o.vehicle.images ?? [];
  const [previewIdx, setPreviewIdx] = useState<number | null>(null);
  const previewImg = previewIdx !== null ? images[previewIdx] ?? null : null;

  const content =
    images.length > 0 ? (
      <div className={cn("grid gap-2.5", embedded ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4")}>
        {images.map((img, idx) => (
          <button
            key={img.id}
            type="button"
            onClick={() => setPreviewIdx(idx)}
            className="group relative aspect-[16/10] overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left transition hover:border-brand-300"
          >
            <img src={img.url} alt={img.label || img.fileName || vehicleName(o)} className="size-full object-cover transition-transform duration-300 group-hover:scale-105" />
            {(img.label || img.fileName) && (
              <span className="pointer-events-none absolute inset-x-1.5 bottom-1.5 truncate rounded bg-ink-900/70 px-1.5 py-0.5 text-[10px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                {img.label || img.fileName}
              </span>
            )}
            <span className="absolute right-1.5 bottom-1.5 flex size-6 items-center justify-center rounded-md bg-white/90 text-ink-700 opacity-0 shadow-sm ring-1 ring-slate-200/80 transition-opacity group-hover:opacity-100">
              <Expand className="size-3.5" />
            </span>
          </button>
        ))}
      </div>
    ) : (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center">
        <span className="mb-2 flex size-10 items-center justify-center rounded-xl bg-white text-ink-400 ring-1 ring-slate-200/80 ring-inset">
          <ImageOff className="size-5" />
        </span>
        <p className="text-[13px] font-semibold text-ink-800">No vehicle images matched yet</p>
        <p className="mt-1 max-w-md text-[12px] text-ink-500">
          Bulk-uploaded <span className="font-mono text-ink-700">.zip</span> photos for chassis{" "}
          <span className="font-mono font-medium text-ink-800">{o.vehicle.vin || "—"}</span> will appear here once matched.
        </p>
        {canUpload && (
          <Link href="/orders/images" className={cn(buttonClasses("secondary", "sm"), "mt-3")}>
            <Images className="size-3.5" /> Bulk upload images
          </Link>
        )}
      </div>
    );

  const modal = (
    <Modal
      open={!!previewImg}
      onClose={() => setPreviewIdx(null)}
      title={previewImg?.label || previewImg?.fileName || vehicleName(o)}
      description={`${vehicleName(o)} · ${o.vehicle.vin}${images.length > 1 && previewIdx !== null ? ` · Photo ${previewIdx + 1} of ${images.length}` : ""}`}
      icon={<CarFront />}
      size="lg"
    >
      {previewImg && (
        <div className="space-y-3">
          <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <img src={previewImg.url} alt={previewImg.label || vehicleName(o)} className="max-h-[70vh] w-full object-contain" />
          </div>
          {images.length > 1 && previewIdx !== null && (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPreviewIdx((previewIdx - 1 + images.length) % images.length)}
                className={buttonClasses("secondary", "sm")}
              >
                <ArrowLeft className="size-3.5" /> Previous
              </button>
              <span className="text-[12px] font-medium text-ink-500 tabular-nums">
                {previewIdx + 1} / {images.length}
              </span>
              <button
                type="button"
                onClick={() => setPreviewIdx((previewIdx + 1) % images.length)}
                className={buttonClasses("secondary", "sm")}
              >
                Next <ArrowRight className="size-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );

  if (embedded) {
    return (
      <div className={cn("py-3", className)}>
        {content}
        {modal}
      </div>
    );
  }

  return (
    <section className={cn(cardSurface, "overflow-hidden hover:translate-y-0", className)}>
      <header className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 px-5 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-ink-600 ring-1 ring-slate-200/80 ring-inset">
            <Images className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-[13.5px] font-semibold text-ink-900">Vehicle images</h4>
              <Badge variant={images.length > 0 ? "success" : "warning"}>
                {images.length > 0 ? plural(images.length, "photo") : "No photos"}
              </Badge>
            </div>
            <p className="truncate font-mono text-[11.5px] text-ink-400">{o.vehicle.vin}</p>
          </div>
        </div>
        {canUpload && (
          <Link href="/orders/images" className={buttonClasses("secondary", "sm")}>
            <Images className="size-3.5" /> {images.length > 0 ? "Add images" : "Upload images"}
          </Link>
        )}
      </header>
      <div className="p-4 sm:p-5">{content}</div>
      {modal}
    </section>
  );
}
