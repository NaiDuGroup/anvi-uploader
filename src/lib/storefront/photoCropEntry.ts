import { choiceKey, decisionFor, exactKey, type PhotoDecision } from "@/lib/photoCrop/decision";
import { photoNeedsChoice, printedDpi, type PaperCm, type PhotoPx } from "@/lib/photoCrop/geometry";
import { paperOfType } from "@/lib/photoCrop/paper";
import type { ShopStringKey } from "./i18n";
import { shopPhotoSize } from "./printPrices";
import type { ShopFileRef } from "./types";

/** Which file of a photo goes into the order (`PrintView`): the picked one, or the ready one made for the paper. Pure. */

export interface ReadyRef {
  /** `choiceKey` / `exactKey` it was made for: another size or frame needs another file. */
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
  /** No file of the paper's size could be made for this paper type, though the picture matches it: it goes as picked. */
  exactFailed?: string;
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
  return decisionFor(e.crop, cropPaperType(e.photo.size) ?? "", e.px);
}

/**
 * - `plain`: the picked file goes as it is;
 * - `reading`: the browser is still opening it (or getting it back, `needsOriginal`);
 * - `ask`: the customer has to confirm what is printed;
 * - `prepare`: confirmed, the ready file is still to be made;
 * - `ready`: the ready file goes into the order;
 * - `exact`: the picture matches its paper, nothing is asked; a file of the paper's size is still to be made;
 * - `exact_ready`: that file goes into the order, the picked one is kept in the storage for another size;
 * - `pick_again`: a cart line needs another file for its new size, and the picture itself is gone.
 */
export type CropState = "plain" | "reading" | "ask" | "prepare" | "ready" | "exact" | "exact_ready" | "pick_again";

export function cropState(e: CropEntry): CropState {
  const paper = cropPaper(e.photo.size);
  if (!e.file) {
    if (!e.storedSize || e.storedSize === e.photo.size) return "plain";
    const untouched: boolean = !e.ref?.printReady;
    if (untouched && (!paper || (!e.px && /\.(hei[cf]|tiff?)$/i.test(e.name)))) return "plain";
    if (originalRef(e)?.fileKey.startsWith("uploads/") && !e.missing) return "reading";
    return untouched && e.px && !photoNeedsChoice(e.px, paper) ? "plain" : "pick_again";
  }
  if (!e.px) return e.pxFailed ? "plain" : "reading";
  if (!paper) return "plain";
  if (!photoNeedsChoice(e.px, paper)) {
    const type = cropPaperType(e.photo.size)!;
    return e.exactFailed === type ? "plain" : e.ready?.key === exactKey(type) ? "exact_ready" : "exact";
  }
  const d = entryDecision(e);
  if (!d.confirmed) return "ask";
  return e.ready?.key === choiceKey(d.paperType, d.choice) ? "ready" : "prepare";
}

/** The ready file the photo needs now: one made for a size or a frame chosen before may still be on its way. */
export function wantsReady(e: CropEntry, key: string): boolean {
  const type = cropPaperType(e.photo.size);
  if (!type || !e.px) return false;
  const d = entryDecision(e);
  return key === (photoNeedsChoice(e.px, paperOfType(type)) ? choiceKey(d.paperType, d.choice) : exactKey(type));
}

/** The picked file itself is uploaded: it is ordered, or kept for another size later. */
export function uploadsOwn(e: CropEntry): boolean {
  return ["plain", "exact", "exact_ready"].includes(cropState(e));
}

/** Where the picked picture is stored; undefined when only a file made for one size is. */
export function originalRef(e: Pick<CropEntry, "ref">): ShopFileRef | undefined {
  return e.ref?.printReady ? e.ref.original : e.ref;
}

/** A cart line needs a file for another size, and its picture is in the storage. */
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
