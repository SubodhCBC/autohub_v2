/* eslint-disable @next/next/no-img-element -- vehicle photos are stored as data URLs */
"use client";

import { useCallback, useEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/cn";

export type LightboxPhoto = { id: string; url: string; title: string; caption?: string };

/**
 * A full-screen look at one photo, with the rest of the set along the bottom.
 *
 * Arrow keys step through, Esc closes, and the strip scrolls the current photo into view.
 * Used by the Bulk upload images log; the order's own gallery has its own showroom slider.
 */
export function PhotoLightbox({
  photos,
  index,
  onIndex,
  onClose,
}: {
  photos: LightboxPhoto[];
  index: number | null;
  onIndex: (next: number) => void;
  onClose: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const activeThumb = useRef<HTMLButtonElement | null>(null);
  const total = photos.length;
  const open = index !== null && index >= 0 && index < total;

  const step = useCallback(
    (delta: 1 | -1) => {
      if (index === null || total < 2) return;
      onIndex((index + delta + total) % total);
    },
    [index, total, onIndex],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        step(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        step(1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step, onClose]);

  useEffect(() => {
    if (!open) return;
    activeThumb.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", inline: "center", block: "nearest" });
  }, [open, index, reduceMotion]);

  const photo = open ? photos[index] : null;

  return (
    <AnimatePresence>
      {photo && (
        <motion.div
          key="photo-lightbox"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.18 }}
          role="dialog"
          aria-modal="true"
          aria-label={photo.title}
          onClick={onClose}
          className="fixed inset-0 z-[80] flex flex-col bg-ink-900/92 backdrop-blur-sm"
        >
          {/* Caption bar */}
          <div className="flex shrink-0 items-start justify-between gap-3 px-3 py-3 sm:gap-4 sm:px-6" onClick={(e) => e.stopPropagation()}>
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-white sm:text-[14px]">{photo.title}</p>
              {photo.caption && <p className="truncate font-mono text-[12px] text-white/55">{photo.caption}</p>}
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className="text-[12.5px] font-medium text-white/70 tabular-nums">
                {(index ?? 0) + 1} / {total}
              </span>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="flex size-9 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          {/* The photo */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 sm:px-14" onClick={(e) => e.stopPropagation()}>
            {total > 1 && (
              <button
                type="button"
                onClick={() => step(-1)}
                aria-label="Previous photo"
                className="absolute left-0 z-10 flex size-9 items-center justify-center rounded-full bg-ink-900/50 text-white transition-colors hover:bg-white/20 sm:left-3 sm:size-10 sm:bg-white/10"
              >
                <ChevronLeft className="size-5" />
              </button>
            )}
            <motion.img
              key={photo.id}
              src={photo.url}
              alt={photo.title}
              initial={{ opacity: 0, scale: reduceMotion ? 1 : 0.985 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: reduceMotion ? 0 : 0.22, ease: [0.22, 1, 0.36, 1] }}
              className="max-h-full max-w-full rounded-xl object-contain shadow-[0_24px_64px_-24px_rgb(0_0_0/0.8)]"
            />
            {total > 1 && (
              <button
                type="button"
                onClick={() => step(1)}
                aria-label="Next photo"
                className="absolute right-0 z-10 flex size-9 items-center justify-center rounded-full bg-ink-900/50 text-white transition-colors hover:bg-white/20 sm:right-3 sm:size-10 sm:bg-white/10"
              >
                <ChevronRight className="size-5" />
              </button>
            )}
          </div>

          {/* The rest of the set */}
          {total > 1 && (
            <div className="scrollbar-thin shrink-0 overflow-x-auto px-3 py-2.5 sm:px-6 sm:py-3" onClick={(e) => e.stopPropagation()}>
              <div className="flex gap-2">
                {photos.map((p, i) => (
                  <button
                    key={p.id}
                    ref={i === index ? activeThumb : undefined}
                    type="button"
                    onClick={() => onIndex(i)}
                    title={p.title}
                    aria-current={i === index}
                    className={cn(
                      "h-9 w-[52px] shrink-0 overflow-hidden rounded-md border-2 transition-all sm:h-11 sm:w-16",
                      i === index ? "border-white opacity-100" : "border-transparent opacity-50 hover:opacity-90",
                    )}
                  >
                    <img src={p.url} alt={p.title} loading="lazy" className="size-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
