/* eslint-disable @next/next/no-img-element -- vehicle photos may be SVG placeholders or uploaded data URLs */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CarFront, ChevronLeft, ChevronRight, Download, Expand, ImageOff, Images, Trash2, ZoomIn, ZoomOut } from "lucide-react";
import Link from "@/components/layout/PortalLink";
import { cn } from "@/lib/cn";
import { cardSurface } from "@/lib/surfaces";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClasses } from "@/components/ui/FormControls";
import { Modal } from "@/components/ui/Modal";
import { ConfirmDialog } from "@/components/domain/ConfirmDialogs";
import { vehicleName } from "@/domain/selectors";
import { waitingFor } from "@/domain/vehiclePhotos";
import { runAttachWaitingPhotos } from "@/store/db";
import { useWorkspace } from "@/hooks/useWorkspace";
import { toast } from "@/components/ui/Toast";
import { plural } from "@/lib/format";
import type { Order } from "@/types/domain";

const SLIDE_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Vehicle image gallery with compact small thumbnails and a dark-glass
 * showroom slider modal (directional animations, keyboard & swipe navigation,
 * zoom toggle, download action, and auto-centering miniature filmstrip).
 */
export function VehicleImagesGallery({
  order: o,
  embedded = false,
  canUpload = false,
  canDelete = false,
  onDeleteImage,
  onClearAll,
  className,
}: {
  order: Order;
  embedded?: boolean;
  canUpload?: boolean;
  canDelete?: boolean;
  onDeleteImage?: (imageId: string) => void;
  onClearAll?: () => void;
  className?: string;
}) {
  const images = o.vehicle.images ?? [];
  const total = images.length;
  const reduceMotion = useReducedMotion();
  const { db, user } = useWorkspace();

  const [slide, setSlide] = useState<{ idx: number; dir: 1 | -1 } | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmImageId, setConfirmImageId] = useState<string | null>(null);
  const swipeStartX = useRef<number | null>(null);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);

  const previewIdx = slide !== null && slide.idx < total ? slide.idx : null;
  const previewImg = previewIdx !== null ? images[previewIdx] : null;
  const direction = slide?.dir ?? 1;

  const openAt = useCallback((idx: number) => {
    setZoomed(false);
    setSlide({ idx, dir: 1 });
  }, []);

  const closeSlider = useCallback(() => {
    setSlide(null);
    setZoomed(false);
  }, []);

  const step = useCallback(
    (delta: 1 | -1) => {
      if (total < 2) return;
      setZoomed(false);
      setSlide((cur) => {
        if (!cur) return { idx: 0, dir: delta };
        return { idx: (cur.idx + delta + total) % total, dir: delta };
      });
    },
    [total],
  );

  const jumpTo = useCallback((idx: number) => {
    setZoomed(false);
    setSlide((cur) => {
      const prev = cur?.idx ?? 0;
      return { idx, dir: idx >= prev ? 1 : -1 };
    });
  }, []);

  useEffect(() => {
    if (previewIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        step(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        step(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [previewIdx, step]);

  useEffect(() => {
    if (previewIdx === null) return;
    activeThumbRef.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", inline: "center", block: "nearest" });
  }, [previewIdx, reduceMotion]);

  // Photos sent in before this order existed should have attached themselves. If any are still
  // sitting against this chassis, say so plainly instead of leaving the panel looking empty.
  const staff = !!user && user.role !== "customer";
  const waiting = staff && db ? (waitingFor(db, o.vehicle.vin)?.images.length ?? 0) : 0;

  function attachWaiting() {
    if (!user) return;
    try {
      const n = runAttachWaitingPhotos({ id: user.id, role: user.role }, o.id);
      if (n > 0) toast.success(`${n} photo${n === 1 ? "" : "s"} attached`, `${o.vehicle.vin} · ${o.id}`);
      else toast.info("Nothing to attach", "Those photos are already on this order.");
    } catch (e) {
      toast.error("Couldn't attach the photos", e instanceof Error ? e.message : "Please try again.");
    }
  }

  const content =
    total > 0 ? (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {images.map((img, idx) => (
            <button
              key={img.id}
              type="button"
              onClick={() => openAt(idx)}
              title={img.label || img.fileName || `Photo ${idx + 1}`}
              className="group relative h-14 w-[82px] shrink-0 overflow-hidden rounded-lg border border-slate-200/90 bg-slate-100 text-left shadow-[0_1px_2px_rgb(16_24_40/0.05)] transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-400 hover:shadow-md hover:ring-2 hover:ring-brand-500/20 focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:outline-none sm:h-[60px] sm:w-[90px]"
            >
              <img
                src={img.url}
                alt={img.label || img.fileName || vehicleName(o)}
                loading="lazy"
                className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <span className="pointer-events-none absolute inset-0 bg-gradient-to-t from-ink-900/50 via-transparent to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100" />
              <span className="pointer-events-none absolute bottom-1 left-1.5 font-mono text-[9.5px] font-semibold text-white opacity-0 drop-shadow transition-opacity duration-200 group-hover:opacity-100">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <span className="pointer-events-none absolute right-1 bottom-1 flex size-4 items-center justify-center rounded bg-white/90 text-ink-800 opacity-0 shadow-xs transition-opacity duration-200 group-hover:opacity-100">
                <Expand className="size-2.5" />
              </span>
            </button>
          ))}
        </div>
        {(total > 1 || canUpload || (canDelete && total > 0)) && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-ink-400">
            {total > 1 ? (
              <p>
                Click any thumbnail to open showroom slider · Use <span className="font-mono text-ink-500">← →</span> keys or swipe
              </p>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap items-center gap-3">
              {canDelete && embedded && total > 0 && onClearAll && (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1 font-semibold text-red-600 hover:text-red-700"
                >
                  <Trash2 className="size-3.5" /> Delete all
                </button>
              )}
              {canUpload && embedded && (
                <Link href="/orders/images" className="inline-flex items-center gap-1 font-semibold text-brand-600 hover:text-brand-700">
                  <Images className="size-3.5" /> Add images
                </Link>
              )}
            </div>
          </div>
        )}
      </div>
    ) : (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center">
        <span className="mb-2 flex size-10 items-center justify-center rounded-xl bg-white text-ink-400 ring-1 ring-slate-200/80 ring-inset">
          <ImageOff className="size-5" />
        </span>
        {waiting > 0 ? (
          <>
            <p className="text-[13px] font-semibold text-ink-800">{plural(waiting, "photo")} waiting for this chassis</p>
            <p className="mt-1 max-w-md text-[12px] text-ink-500">
              They came in before this order did and haven&apos;t been picked up. Attach them to{" "}
              <span className="font-mono font-medium text-ink-800">{o.vehicle.vin}</span> now.
            </p>
            {canUpload && (
              <Button size="sm" className="mt-3" leftIcon={<Images />} onClick={attachWaiting}>
                Attach {plural(waiting, "photo")}
              </Button>
            )}
          </>
        ) : (
          <>
            <p className="text-[13px] font-semibold text-ink-800">No photos uploaded for this chassis yet</p>
            <p className="mt-1 max-w-md text-[12px] text-ink-500">
              Nothing has come in for <span className="font-mono font-medium text-ink-800">{o.vehicle.vin || "—"}</span>. Upload a{" "}
              <span className="font-mono text-ink-700">.zip</span> named after it and the photos attach themselves.
            </p>
            {canUpload && (
              <Link href="/orders/images" className={cn(buttonClasses("secondary", "sm"), "mt-3")}>
                <Images className="size-3.5" /> Bulk upload images
              </Link>
            )}
          </>
        )}
      </div>
    );

  const modal = (
    <Modal
      open={!!previewImg}
      onClose={closeSlider}
      title={`${vehicleName(o)} · Vehicle gallery`}
      bare
      size="2xl"
      panelClassName="bg-[#09111f] text-white ring-1 ring-white/10"
    >
      {previewImg && previewIdx !== null && (
        <div className="flex flex-col bg-[#09111f] text-white">
          {/* Sleek showroom top bar */}
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#0c1629]/90 px-4 py-3 pr-14 sm:px-6 sm:pr-16">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.08] text-brand-400 ring-1 ring-white/10 ring-inset">
                <CarFront className="size-4" />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-white">{vehicleName(o)}</p>
                  <span className="rounded-md bg-white/[0.08] px-2 py-0.5 font-mono text-[11px] font-medium text-slate-300 ring-1 ring-white/10 ring-inset">
                    {o.vehicle.vin}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[12px] text-slate-400">
                  {previewImg.label || previewImg.fileName || `Vehicle photo ${previewIdx + 1}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="rounded-full bg-white/[0.08] px-2.5 py-1 text-[11.5px] font-semibold text-slate-200 tabular-nums ring-1 ring-white/10 ring-inset">
                {previewIdx + 1} / {total}
              </span>
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                title={zoomed ? "Fit to screen" : "Zoom in"}
                aria-label={zoomed ? "Fit to screen" : "Zoom in"}
                className="inline-flex size-8 items-center justify-center rounded-lg bg-white/[0.08] text-slate-200 ring-1 ring-white/10 transition-colors hover:bg-white/[0.16] hover:text-white"
              >
                {zoomed ? <ZoomOut className="size-4" /> : <ZoomIn className="size-4" />}
              </button>
              <a
                href={previewImg.url}
                download={previewImg.fileName || `${o.vehicle.vin}-${previewIdx + 1}.jpg`}
                title="Download photo"
                aria-label="Download photo"
                className="inline-flex size-8 items-center justify-center rounded-lg bg-white/[0.08] text-slate-200 ring-1 ring-white/10 transition-colors hover:bg-white/[0.16] hover:text-white"
              >
                <Download className="size-4" />
              </a>
              {canDelete && onDeleteImage && (
                <button
                  type="button"
                  onClick={() => setConfirmImageId(previewImg.id)}
                  title="Delete photo"
                  aria-label="Delete photo"
                  className="inline-flex size-8 items-center justify-center rounded-lg bg-red-500/20 text-red-200 ring-1 ring-red-400/30 transition-colors hover:bg-red-600 hover:text-white"
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </div>
          </header>

          {/* Main showroom stage with directional slide transitions & swipe */}
          <div
            onPointerDown={(e) => {
              swipeStartX.current = e.clientX;
            }}
            onPointerUp={(e) => {
              if (swipeStartX.current === null) return;
              const delta = e.clientX - swipeStartX.current;
              swipeStartX.current = null;
              if (Math.abs(delta) >= 40) step(delta < 0 ? 1 : -1);
            }}
            className="relative flex h-[48vh] min-h-[280px] items-center justify-center overflow-hidden bg-[radial-gradient(ellipse_at_center,#162744_0%,#08101d_76%)] px-10 py-4 select-none sm:h-[58vh] sm:px-16"
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={previewImg.id}
                initial={reduceMotion ? { opacity: 0 } : { opacity: 0, x: direction * 44, scale: 0.985 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={reduceMotion ? { opacity: 0 } : { opacity: 0, x: direction * -44, scale: 0.985 }}
                transition={{ duration: reduceMotion ? 0.12 : 0.22, ease: SLIDE_EASE }}
                className="flex size-full items-center justify-center"
              >
                <img
                  src={previewImg.url}
                  alt={previewImg.label || previewImg.fileName || vehicleName(o)}
                  draggable={false}
                  onClick={() => setZoomed((z) => !z)}
                  className={cn(
                    "max-h-full max-w-full cursor-zoom-in rounded-xl object-contain shadow-[0_24px_60px_-20px_rgb(0_0_0/0.85)] transition-transform duration-300",
                    zoomed && "cursor-zoom-out scale-[1.28]",
                  )}
                />
              </motion.div>
            </AnimatePresence>

            {total > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => step(-1)}
                  aria-label="Previous image"
                  className="absolute top-1/2 left-3 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white shadow-lg ring-1 ring-white/15 backdrop-blur-md transition-all hover:scale-105 hover:bg-brand-600 hover:ring-brand-400 active:scale-95 sm:left-5 sm:size-11"
                >
                  <ChevronLeft className="size-5" />
                </button>
                <button
                  type="button"
                  onClick={() => step(1)}
                  aria-label="Next image"
                  className="absolute top-1/2 right-3 z-10 flex size-10 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 text-white shadow-lg ring-1 ring-white/15 backdrop-blur-md transition-all hover:scale-105 hover:bg-brand-600 hover:ring-brand-400 active:scale-95 sm:right-5 sm:size-11"
                >
                  <ChevronRight className="size-5" />
                </button>
              </>
            )}
          </div>

          {/* Synchronized miniature thumbnail filmstrip */}
          {total > 1 && (
            <div className="border-t border-white/[0.08] bg-[#060c16] px-4 py-3 sm:px-6">
              <div className="scrollbar-thin flex items-center gap-2 overflow-x-auto py-1">
                {images.map((img, idx) => {
                  const active = idx === previewIdx;
                  return (
                    <button
                      key={img.id}
                      ref={active ? activeThumbRef : undefined}
                      type="button"
                      onClick={() => jumpTo(idx)}
                      aria-label={`View photo ${idx + 1}`}
                      className={cn(
                        "relative h-11 w-16 shrink-0 overflow-hidden rounded-lg transition-all duration-200 sm:h-12 sm:w-[74px]",
                        active
                          ? "scale-105 opacity-100 ring-2 ring-brand-500 ring-offset-2 ring-offset-[#060c16]"
                          : "opacity-50 ring-1 ring-white/10 hover:opacity-90",
                      )}
                    >
                      <img src={img.url} alt={img.label || `Photo ${idx + 1}`} loading="lazy" className="size-full object-cover" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );

  const dialogs = (
    <>
      {confirmImageId && (
        <ConfirmDialog
          open
          onClose={() => setConfirmImageId(null)}
          onYes={() => {
            const id = confirmImageId;
            setConfirmImageId(null);
            if (total <= 1) closeSlider();
            onDeleteImage?.(id);
          }}
          icon={<Trash2 />}
          tone="danger"
          title="Delete this vehicle photo?"
          body="This removes the photo from the order gallery."
          facts={[
            { label: "Order", value: o.id, mono: true },
            { label: "Chassis / VIN", value: o.vehicle.vin, mono: true },
          ]}
          yesLabel="Delete photo"
        />
      )}
      {confirmClear && (
        <ConfirmDialog
          open
          onClose={() => setConfirmClear(false)}
          onYes={() => {
            setConfirmClear(false);
            closeSlider();
            onClearAll?.();
          }}
          icon={<Trash2 />}
          tone="danger"
          title={`Delete all ${plural(total, "photo")}?`}
          body="All vehicle photos on this order will be removed and the order will return to the Missing Images list."
          facts={[
            { label: "Order", value: o.id, mono: true },
            { label: "Chassis / VIN", value: o.vehicle.vin, mono: true },
            { label: "Photos", value: plural(total, "photo") },
          ]}
          yesLabel="Delete all photos"
        />
      )}
    </>
  );

  if (embedded) {
    return (
      <div className={cn("py-3", className)}>
        {content}
        {modal}
        {dialogs}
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
            <h4 className="text-[13.5px] font-semibold text-ink-900">Vehicle images</h4>
            <p className="truncate font-mono text-[11.5px] text-ink-400">{o.vehicle.vin}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={total > 0 ? "success" : "warning"}>
            {total > 0 ? plural(total, "photo") : "No photos"}
          </Badge>
          {canDelete && total > 0 && onClearAll && (
            <Button size="sm" variant="ghost" leftIcon={<Trash2 />} onClick={() => setConfirmClear(true)} className="text-red-600 hover:bg-red-50 hover:text-red-700">
              Delete all
            </Button>
          )}
          {canUpload && (
            <Link href="/orders/images" className={buttonClasses("secondary", "sm")}>
              <Images className="size-3.5" /> {total > 0 ? "Add images" : "Upload images"}
            </Link>
          )}
        </div>
      </header>
      <div className="p-4 sm:p-5">{content}</div>
      {modal}
      {dialogs}
    </section>
  );
}
