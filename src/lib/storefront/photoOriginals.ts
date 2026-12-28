import type { ReadyRef } from "./photoCropEntry";
import type { PhotoDecision } from "@/lib/photoCrop/decision";
import type { PhotoPx } from "@/lib/photoCrop/geometry";

/** The picked picture behind a ready file, while the tab lives: a cart line can be edited without picking it again. */
export interface PhotoOriginal {
  file: File;
  px: PhotoPx;
  preview?: string;
  thumb?: string;
  decision: PhotoDecision;
  ready: ReadyRef;
}

const MAX = 200;
const byKey = new Map<string, PhotoOriginal>();

export function keepOriginal(readyFileKey: string, original: PhotoOriginal): void {
  byKey.set(readyFileKey, original);
  if (byKey.size > MAX) byKey.delete(byKey.keys().next().value!);
}

export function originalOf(readyFileKey: string): PhotoOriginal | null {
  return byKey.get(readyFileKey) ?? null;
}
