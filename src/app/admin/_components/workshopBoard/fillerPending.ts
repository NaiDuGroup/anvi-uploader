import type { LfFillerKind, LfFillerPrintRequest } from "@/lib/lfFillers/fillerTypes";

/**
 * Filler prints whose PDF was downloaded but that were not counted yet, kept in
 * this browser: printing takes a while, and the layout window is usually closed
 * by the time the operator can press «Напечатано». The record carries the same
 * print id, so counting it here or there adds the pieces once.
 */
export interface PendingFillerPrint {
  request: LfFillerPrintRequest;
  kind: LfFillerKind;
  savedAt: string;
}

const STORAGE_KEY = "lf-filler-pending-prints";
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
const KEEP_MAX = 20;

type Store = Pick<Storage, "getItem" | "setItem">;

function browserStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readPendingPrints(store: Store | null = browserStore(), now = Date.now()): PendingFillerPrint[] {
  try {
    const raw: unknown = JSON.parse(store?.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(raw)) return [];
    return (raw as PendingFillerPrint[]).filter(
      (p) => typeof p?.request?.printId === "string" && Array.isArray(p.request.items) && now - Date.parse(p.savedAt) < KEEP_MS,
    );
  } catch {
    return [];
  }
}

function write(list: PendingFillerPrint[], store: Store | null): PendingFillerPrint[] {
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Private mode / full storage: counting from the open window still works.
  }
  return list;
}

/** Adds a print or replaces the record with its id (the PDF was downloaded again). */
export function savePendingPrint(print: PendingFillerPrint, store: Store | null = browserStore()): PendingFillerPrint[] {
  const others = readPendingPrints(store).filter((p) => p.request.printId !== print.request.printId);
  return write([print, ...others].slice(0, KEEP_MAX), store);
}

export function dropPendingPrint(printId: string, store: Store | null = browserStore()): PendingFillerPrint[] {
  return write(
    readPendingPrints(store).filter((p) => p.request.printId !== printId),
    store,
  );
}
