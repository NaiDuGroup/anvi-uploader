import { decisionFor, withAsIs, type PhotoDecision } from "./decision";
import { photoNeedsChoice, turnPaper, type PaperCm, type PhotoPx } from "./geometry";
import { paperOfType } from "./paper";
import { hasPhotoMagnets, photoSizeOfPaperType } from "@/lib/shop/photoLineRecord";
import { shopPhotoSize } from "@/lib/storefront/printPrices";

/**
 * Pictures printed on paper in the order wizard (studio and dealers) and in
 * «replace file»: which of them get the crop step, and how each file is sent.
 * Unlike a customer's phone, the studio also sends artwork made for print:
 * that must never be cut or redrawn by surprise. Pure, client-safe.
 */

/** A file this much off the sheet at its own dpi, mm a side at most, already measures it. */
const SIZE_OFF_MM = 0.4;
/** Bleed: larger than the sheet by this much in all (both edges together), mm, about the same both ways. */
const BLEED_MIN_MM = 3;
const BLEED_MAX_MM = 12;
const BLEED_UNEVEN_MM = 1.5;
const INCH_MM = 25.4;

export interface PhotoSizeMm {
  widthMm: number;
  heightMm: number;
}

/** What is known of a picked picture. `mm`: its size at the dpi written in it. */
export interface PhotoSize {
  px: PhotoPx;
  mm: PhotoSizeMm | null;
  /** A JPEG in print colours: anything drawn from it is RGB. */
  cmyk?: boolean;
}

/** Pictures a browser may open. Never print artwork formats (TIFF, PSD, PDF, SVG…), whatever the browser says it can show. */
export function isCroppablePicture(file: { name: string; type?: string }): boolean {
  const type: string = file.type ?? "";
  const ext: string = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? "";
  if (/^(jpe?g|jfif|png|webp|heic|heif|gif|bmp|avif)$/.test(ext)) return !type || type.startsWith("image/");
  return !ext && /^image\/(jpeg|png|webp|heic|heif|gif|bmp|avif)$/.test(type);
}

/** Millimetres over the sheet, along its two sides (the sheet turned to follow the picture). */
function overSheet(f: PhotoSize, paper: PaperCm): [number, number] | null {
  if (!f.mm) return null;
  const p = turnPaper(f.px, paper);
  return [f.mm.widthMm - p.widthCm * 10, f.mm.heightMm - p.heightCm * 10];
}

/** The file measures its sheet as it is: nothing to do with it. */
export function alreadyPaperSize(f: PhotoSize, paper: PaperCm): boolean {
  const over = overSheet(f, paper);
  return !!over && over.every((mm) => Math.abs(mm) <= SIZE_OFF_MM);
}

/** Artwork with bleed: a few mm larger than its sheet all around. An 8×10 inch photo on 20×25 is a photo, not a bleed. */
export function hasBleed(f: PhotoSize, paper: PaperCm): boolean {
  const over = overSheet(f, paper);
  if (!over || !f.mm) return false;
  const inches: boolean = [f.mm.widthMm, f.mm.heightMm].every((mm) => Math.abs(mm - Math.round(mm / INCH_MM) * INCH_MM) <= SIZE_OFF_MM);
  return !inches && over.every((mm) => mm >= BLEED_MIN_MM && mm <= BLEED_MAX_MM) && Math.abs(over[0] - over[1]) <= BLEED_UNEVEN_MM;
}

export type PhotoPlan =
  /** Sent byte for byte, nothing to choose. */
  | { kind: "as_picked" }
  /** Its proportions match the paper: made to the paper's size without a question (`makeExactPhoto`). */
  | { kind: "exact"; keepPixels: boolean }
  /** Shown in the crop step. `aside`: left as it is without a question, among the others only on request. */
  | { kind: "choice"; decision: PhotoDecision; aside: boolean };

/** «A4»: the size a row starts with, and mostly documents. A photo size typed in is meant. */
const isSheetFormat = (paperType: string): boolean => /^A\d$/.test(paperType);

/** `prev`: the choice made for this very file; it holds for the paper it was made for. */
export function photoPlan(f: PhotoSize | null, paperType: string, prev?: PhotoDecision | null): PhotoPlan {
  const paper = paperOfType(paperType);
  if (!f || !paper || alreadyPaperSize(f, paper)) return { kind: "as_picked" };
  if (prev?.paperType === paperType) return { kind: "choice", decision: prev, aside: false };
  const start: PhotoDecision = decisionFor(null, paperType, f.px);
  const aside: PhotoPlan = { kind: "choice", decision: { ...withAsIs(start), confirmed: true }, aside: true };
  if (hasBleed(f, paper)) return aside;
  // Artwork rather than a photo: never drawn anew unless somebody asks for it.
  const artwork: boolean = isSheetFormat(paperType) || f.cmyk === true;
  if (!photoNeedsChoice(f.px, paper)) return { kind: "exact", keepPixels: artwork };
  return artwork ? aside : { kind: "choice", decision: start, aside: false };
}

/** The ready file under the picked file's own name (hints and searches read names): only a changed format shows. */
export function ownFileName(name: string, mime: string): string {
  const same: RegExp = mime === "image/png" ? /\.png$/i : /\.(jpe?g|jfif)$/i;
  if (same.test(name)) return name;
  return `${name.replace(/\.[a-z0-9]{1,5}$/i, "") || "photo"}.${mime === "image/png" ? "png" : "jpg"}`;
}

/**
 * Sheet of the file a stored line gets instead of its old one, or null when the line is not a plain
 * print on paper: magnets, polaroid cards, calendars and stickers of the site keep the file as it is.
 */
export function replacePhotoPaper(line: { productType?: string | null; shopLineData?: unknown }, paperType: string | null | undefined): string | null {
  if (line.productType !== "paper_print" || !paperType || !paperOfType(paperType)) return null;
  if (line.shopLineData != null && (!isPrintRecord(line.shopLineData) || hasPhotoMagnets(line.shopLineData))) return null;
  const size = photoSizeOfPaperType(paperType);
  return size && shopPhotoSize(size)?.cards ? null : paperType;
}

function isPrintRecord(shopLineData: unknown): boolean {
  return typeof shopLineData === "object" && (shopLineData as { kind?: unknown }).kind === "print";
}
