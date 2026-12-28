import type { ReadyRef } from "./photoCropEntry";
import type { ShopFileRef } from "./types";
import type { PhotoDecision } from "@/lib/photoCrop/decision";
import type { PhotoPx } from "@/lib/photoCrop/geometry";

/** The picked picture behind an ordered file, while the tab lives: a cart line can be edited without picking it again. */
export interface PhotoOriginal {
  file: File;
  /** Null: the browser cannot open it. */
  px: PhotoPx | null;
  preview?: string;
  thumb?: string;
  /** The picture itself, when it was uploaded as it is. */
  ref?: ShopFileRef;
  decision?: PhotoDecision;
  ready?: ReadyRef;
}

const MAX = 200;
const byKey = new Map<string, PhotoOriginal>();

export function keepOriginal(orderedFileKey: string, original: PhotoOriginal): void {
  byKey.set(orderedFileKey, original);
  if (byKey.size > MAX) byKey.delete(byKey.keys().next().value!);
}

export function originalOf(orderedFileKey: string): PhotoOriginal | null {
  return byKey.get(orderedFileKey) ?? null;
}

/** An untouched upload back from the storage; null when it is no longer there. */
export async function fetchOriginal(ref: ShopFileRef): Promise<File | null> {
  try {
    const res = await fetch(`/api/public/file?key=${encodeURIComponent(ref.fileKey)}`, { signal: AbortSignal.timeout(90_000) });
    if (!res.ok) return null;
    const blob = await res.blob();
    return blob.size > 0 ? new File([blob], ref.fileName, { type: blob.type }) : null;
  } catch {
    return null;
  }
}
