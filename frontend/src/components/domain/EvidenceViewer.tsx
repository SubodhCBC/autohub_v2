"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink, FileCheck2, FileWarning, LoaderCircle } from "lucide-react";
import { Modal } from "@/components/ui/Modal";
import { Button, buttonClasses } from "@/components/ui/FormControls";
import { EVIDENCE_LABEL } from "@/domain/workflow";
import { userName } from "@/domain/selectors";
import { loadEvidenceFile } from "@/services/files";
import { dateTime } from "@/lib/format";
import type { Database, Evidence } from "@/types/domain";

type State = { status: "loading" } | { status: "missing" } | { status: "ready"; url: string; type: string };

const previewable = (type: string, name: string) => type.startsWith("image/") || type === "application/pdf" || /\.(pdf|png|jpe?g|gif|webp)$/i.test(name) || type === "text/plain" || type === "text/csv";

/** Opens an evidence document: images and PDFs preview inline, anything else downloads. */
export function EvidenceViewer({ db, evidence, onClose }: { db: Database; evidence: Evidence | null; onClose: () => void }) {
  // Result for one evidence id; anything else (a different document) is still loading.
  const [loaded, setLoaded] = useState<{ id: string; state: State } | null>(null);
  const state: State = evidence && loaded?.id === evidence.id ? loaded.state : { status: "loading" };

  useEffect(() => {
    if (!evidence) return;
    let url: string | null = null;
    let live = true;
    loadEvidenceFile(evidence.id).then((blob) => {
      if (!live) return;
      if (!blob) return setLoaded({ id: evidence.id, state: { status: "missing" } });
      url = URL.createObjectURL(blob);
      setLoaded({ id: evidence.id, state: { status: "ready", url, type: blob.type || evidence.mime || "" } });
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [evidence]);

  const ready = state.status === "ready" ? state : null;

  return (
    <Modal
      open={!!evidence}
      onClose={onClose}
      title={evidence?.fileName ?? ""}
      description={evidence ? `${EVIDENCE_LABEL[evidence.kind]} · ${evidence.sizeKb} KB · ${userName(db, evidence.by)} · ${dateTime(evidence.at)}` : undefined}
      icon={<FileCheck2 />}
      size="xl"
      footer={
        <>
          {ready && (
            <>
              <a href={ready.url} target="_blank" rel="noreferrer" className="mr-auto inline-flex items-center gap-1.5 text-[13px] font-medium text-brand-600 hover:text-brand-700">
                <ExternalLink className="size-4" /> Open in new tab
              </a>
              <a href={ready.url} download={evidence?.fileName} className={buttonClasses("secondary", "md")}>
                <Download /> Download
              </a>
            </>
          )}
          <Button onClick={onClose}>Close</Button>
        </>
      }
    >
      {state.status === "loading" && (
        <div className="flex h-64 items-center justify-center text-ink-400">
          <LoaderCircle className="size-6 animate-spin" />
        </div>
      )}
      {state.status === "missing" && (
        <div className="flex flex-col items-center py-10 text-center">
          <FileWarning className="size-8 text-amber-500" />
          <p className="mt-3 text-[14px] font-medium text-ink-800">The file isn&apos;t available to open</p>
          <p className="mt-1 max-w-sm text-[13px] text-ink-500">Only the document details were recorded for this entry. Ask the person who added it to attach the file again.</p>
        </div>
      )}
      {ready &&
        evidence &&
        (previewable(ready.type, evidence.fileName) ? (
          ready.type.startsWith("image/") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={ready.url} alt={evidence.fileName} className="mx-auto max-h-[70vh] rounded-lg ring-1 ring-slate-200" />
          ) : (
            <iframe src={ready.url} title={evidence.fileName} className="h-[70vh] w-full rounded-lg ring-1 ring-slate-200" />
          )
        ) : (
          <div className="flex flex-col items-center py-10 text-center">
            <FileCheck2 className="size-8 text-ink-400" />
            <p className="mt-3 text-[14px] font-medium text-ink-800">No preview for this file type</p>
            <p className="mt-1 text-[13px] text-ink-500">Download it to open in its own app.</p>
          </div>
        ))}
    </Modal>
  );
}
