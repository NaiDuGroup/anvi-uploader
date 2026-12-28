import { choiceKey, decisionFor, type PhotoDecision } from "@/lib/photoCrop/decision";
import { photoNeedsChoice, printedDpi, type PaperCm, type PhotoPx } from "@/lib/photoCrop/geometry";
import { paperOfType } from "@/lib/photoCrop/paper";
import type { ShopStringKey } from "./i18n";
import { shopPhotoSize } from "./printPrices";
import type { ShopFileRef } from "./types";

/** Which file of a photo goes into the order (`PrintView`): the picked one, or the ready one the customer framed. Pure. */

export interface ReadyRef {
  /** `choiceKey` it was made for: another size or frame needs another file. */
  key: string;
  ref: ShopFileRef;
  px: PhotoPx;
  thumb: string;
}

export interface CropEntry {
  file?: File;
  px: PhotoPx | null;
  pxFailed?: boolean;
  thumb?: string;
  /** 640 px JPEG for the crop step. */
  preview?: string;
  ref?: ShopFileRef;
  name: string;
  photo: { size: string; magnet?: boolean };
  crop?: PhotoDecision;
  ready?: ReadyRef;
  /** The size the line in the cart was saved with (editing it). */
  storedSize?: string;
  /** The picked file of a cart line could not be read back from the storage. */
  missing?: boolean;
}

/** The sheet of a photo size; null for the polaroid card (its own layout, no choice). */
export function cropPaperType(sizeId: string): string | null {
  const s = shopPhotoSize(sizeId);
  return s && !s.cards ? `other:${s.widthCm}x${s.heightCm}` : null;
}

export function cropPaper(sizeId: string): PaperCm | null {
  const type = cropPaperType(sizeId);
  return type ? paperOfType(type) : null;
}

export function entryDecision(e: CropEntry): PhotoDecision {
  return decisionFor(e.crop, cropPaperType(e.photo.size) ?? "");
}

/**
 * - `plain`: the picked file goes as it is;
 * - `reading`: the browser is still opening it (or getting it back, `needsOriginal`);
 * - `ask`: the customer has to confirm what is printed;
 * - `prepare`: confirmed, the ready file is still to be made;
 * - `ready`: the ready file goes into the order;
 * - `pick_again`: a cart line needs another file for its new size, and the picture itself is gone.
 */
export type CropState = "plain" | "reading" | "ask" | "prepare" | "ready" | "pick_again";

export function cropState(e: CropEntry): CropState {
  const paper = cropPaper(e.photo.size);
  if (!e.file) {
    if (!e.storedSize || e.storedSize === e.photo.size) return "plain";
    if (e.ref?.printReady) return "pick_again";
    if (!paper || (e.px ? !photoNeedsChoice(e.px, paper) : /\.(hei[cf]|tiff?)$/i.test(e.name))) return "plain";
    return e.ref?.fileKey.startsWith("uploads/") && !e.missing ? "reading" : "pick_again";
  }
  if (!e.px) return e.pxFailed ? "plain" : "reading";
  if (!photoNeedsChoice(e.px, paper)) return "plain";
  const d = entryDecision(e);
  if (!d.confirmed) return "ask";
  return e.ready?.key === choiceKey(d.paperType, d.choice) ? "ready" : "prepare";
}

/** A cart line's picture went out untouched and now needs a choice: the stored file is the original. */
export function needsOriginal(e: CropEntry): boolean {
  return !e.file && cropState(e) === "reading";
}

/** Dpi of a photo with a choice, as it is printed now. */
export function cropDpi(e: CropEntry): number | null {
  const paper = cropPaper(e.photo.size);
  return e.px && paper ? Math.floor(printedDpi(e.px, paper, entryDecision(e).choice) + 1e-6) : null;
}

/** Why the photos cannot go on yet; pictures to confirm are asked about in the dialog, not by a message. */
export function cropProblem(entries: readonly CropEntry[]): ShopStringKey | null {
  const states = entries.map(cropState);
  if (states.includes("pick_again")) return "cropPickAgainAll";
  return states.includes("reading") ? "cropReading" : null;
}
