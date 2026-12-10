"use client";

import { useRef, type ReactNode } from "react";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.heic,.doc,.docx,.xls,.xlsx,.csv,.tsv";

/** Hidden file input behind a button. */
export function FilePickButton({ onPick, accept = ACCEPT, children, className }: { onPick: (file: File) => void; accept?: string; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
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
