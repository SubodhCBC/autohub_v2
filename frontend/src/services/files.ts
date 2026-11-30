"use client";

/**
 * Evidence files: uploaded to `/api/files/:id` so every browser can open them.
 * When the server store isn't reachable (browser-only mode) the file is kept in
 * this browser's IndexedDB instead, so at least this browser can still open it.
 */

const DB_NAME = "autohub.files";
const STORE = "files";

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function localPut(id: string, file: Blob) {
  const db = await idb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(file, id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function localGet(id: string): Promise<Blob | null> {
  const db = await idb();
  return new Promise((resolve) => {
    const req = db.transaction(STORE, "readonly").objectStore(STORE).get(id);
    req.onsuccess = () => resolve((req.result as Blob | undefined) ?? null);
    req.onerror = () => resolve(null);
  });
}

/** Upload the picked file behind an evidence record. Never throws. */
export async function storeEvidenceFile(id: string, file: File): Promise<"server" | "browser" | "failed"> {
  try {
    const res = await fetch(`/api/files/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
      body: file,
    });
    if (res.ok) return "server";
  } catch {}
  try {
    await localPut(id, file);
    return "browser";
  } catch {
    return "failed";
  }
}

/** The stored file, or null when only the document details were recorded. */
export async function loadEvidenceFile(id: string): Promise<Blob | null> {
  try {
    const res = await fetch(`/api/files/${encodeURIComponent(id)}`, { cache: "no-store" });
    if (res.ok) return await res.blob();
  } catch {}
  try {
    return await localGet(id);
  } catch {
    return null;
  }
}
