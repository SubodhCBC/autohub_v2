"use client";

import { useRef, type ReactNode } from "react";
import { FileCheck2, Paperclip, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { toast } from "@/components/ui/Toast";
import { storeEvidenceFile } from "@/services/files";
import type { Evidence } from "@/types/domain";

/**
 * Turn a picked file into an evidence record and upload the file behind it
 * (in the background), so other roles can open it from the order.
 */
export function toEvidence(file: File, kind: Evidence["kind"], by: string): Evidence {
  const id = `evd_${crypto.randomUUID().slice(0, 8)}`;
  storeEvidenceFile(id, file).then((where) => {
    if (where === "failed") toast.error("File not uploaded", `${file.name} was recorded, but the file itself couldn't be stored.`);
  });
  return {
    id,
    kind,
    fileName: file.name,
    sizeKb: Math.max(1, Math.round(file.size / 1024)),
    mime: file.type || undefined,
    at: new Date().toISOString(),
    by,
  };
}

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.heic,.doc,.docx,.xls,.xlsx,.csv";

/** Hidden file input behind a button. */
export function FilePickButton({ onPick, children, className }: { onPick: (file: File) => void; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = "";
        }}
      />
      <button type="button" onClick={() => ref.current?.click()} className={className}>
        {children}
      </button>
    </>
  );
}

/** One required document: shows the attached file or an "Attach" button. */
export function EvidenceSlot({
  label,
  description,
  file,
  onAttach,
  onRemove,
}: {
  label: string;
  description: string;
  file?: Evidence | null;
  onAttach: (file: File) => void;
  onRemove?: () => void;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors",
        file ? "border-sage-200 bg-sage-50/50" : "border-dashed border-slate-300 bg-white",
      )}
    >
      <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset", file ? "bg-white text-sage-600 ring-sage-200" : "bg-slate-50 text-ink-400 ring-slate-200")}>
        <FileCheck2 className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13.5px] font-medium text-ink-800">{label}</p>
        <p className="text-caption truncate">{file ? `${file.fileName} · ${file.sizeKb} KB` : description}</p>
      </div>
      {file ? (
        onRemove && (
          <button type="button" onClick={onRemove} aria-label={`Remove ${label}`} className="flex size-8 items-center justify-center rounded-lg text-ink-400 hover:bg-white hover:text-red-600">
            <X className="size-4" />
          </button>
        )
      ) : (
        <FilePickButton
          onPick={onAttach}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[12.5px] font-medium text-ink-700 hover:border-slate-300 hover:bg-slate-50"
        >
          <Paperclip className="size-3.5" /> Attach
        </FilePickButton>
      )}
    </div>
  );
}
