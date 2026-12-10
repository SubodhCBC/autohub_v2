"use client";

import { useRef, type ReactNode } from "react";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.heic,.doc,.docx,.xls,.xlsx,.csv,.tsv";

/** Hidden file input behind a button. */
export function FilePickButton({
  onPick,
  onPickMultiple,
  multiple,
  accept = ACCEPT,
  children,
  className,
}: {
  onPick?: (file: File) => void;
  onPickMultiple?: (files: File[]) => void;
  multiple?: boolean;
  accept?: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) {
            if (onPickMultiple) onPickMultiple(files);
            else if (onPick) onPick(files[0]);
          }
          e.target.value = "";
        }}
      />
      <button type="button" onClick={() => ref.current?.click()} className={className}>
        {children}
      </button>
    </>
  );
}
