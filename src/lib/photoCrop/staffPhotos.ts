import { decisionFor, withAsIs, type PhotoDecision } from "./decision";
import { dpiAfterLoss, EXACT_OFF_MM, losslessDpi, photoNeedsChoice, turnPaper, type CropChoice, type PaperCm, type PhotoPx } from "./geometry";
import { paperOfType } from "./paper";
import { hasPhotoMagnets, OFF_LIST_RECORD_KIND, photoSizeOfPaperType } from "@/lib/shop/photoLineRecord";
import { shopPhotoSize } from "@/lib/storefront/printPrices";

/**
 * Pictures printed on paper in the order wizard (studio and dealers) and in
 * «replace file»: which of them get the crop step, and how each file is sent.
 * Unlike a customer's phone, the studio also sends artwork made for print:
 * that must never be cut or redrawn by surprise. Pure, client-safe.
 */

/** From this dpi on a file was made for a print size; 72 and 96 are written by habit. */
const OWN_SIZE_MIN_DPI = 150;
/** Bleed: larger than the sheet by this much in all (both edges together), mm, about the same both ways. */
const BLEED_MIN_MM = 3;
const BLEED_MAX_MM = 12;
const BLEED_UNEVEN_MM = 1.5;
/** The ordinary bleed, 3 mm a side, of artwork whose dpi got lost: its pixels are counted at 300 dpi. */
const PLAIN_BLEED_MM = 6;
const PRINT_DPI = 300;
const INCH_MM = 25.4;
/** An inch photo format and its centimetre name differ by this much a side at most. */
const INCH_TWIN_MM = 6;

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
  png?: boolean;
  /** Taken by a camera: they write 300 dpi by habit, so its size says nothing. */
  camera?: boolean;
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
  return !!over && over.every((mm) => Math.abs(mm) <= EXACT_OFF_MM);
}

const ownDpi = (f: PhotoSize): number => (f.mm ? (Math.max(f.px.width, f.px.height) * INCH_MM) / Math.max(f.mm.widthMm, f.mm.heightMm) : 0);
/** Half a dpi: sizes are kept to 0.1 mm. */
const hasOwnDpi = (f: PhotoSize): boolean => ownDpi(f) >= OWN_SIZE_MIN_DPI - 0.5;

const wholeInches = (mm: PhotoSizeMm): boolean =>
  [mm.widthMm, mm.heightMm].every((v) => Math.abs(v - Math.round(v / INCH_MM) * INCH_MM) <= EXACT_OFF_MM);

/** A photo exported in the inch format its sheet is named after: 4×6 for 10×15, 5×7 for 13×18, 8×12 for 20×30. */
function inchTwin(f: PhotoSize, paper: PaperCm): boolean {
  return !!f.mm && wholeInches(f.mm) && overSheet(f, paper)!.every((mm) => Math.abs(mm) <= INCH_TWIN_MM);
}

/** The print size artwork was made for, when that is another one than its sheet. */
export function otherOwnSize(f: PhotoSize, paper: PaperCm): PhotoSizeMm | null {
  return !f.camera && hasOwnDpi(f) && !alreadyPaperSize(f, paper) && !inchTwin(f, paper) ? f.mm : null;
}

/** Artwork with bleed: a few mm larger than its sheet all around. An 8×10 inch photo on 20×25 is a photo, not a bleed. */
export function hasBleed(f: PhotoSize, paper: PaperCm): boolean {
  if (!f.camera && !hasOwnDpi(f)) {
    const at300: PhotoSizeMm = { widthMm: (f.px.width / PRINT_DPI) * INCH_MM, heightMm: (f.px.height / PRINT_DPI) * INCH_MM };
    if (overSheet({ ...f, mm: at300 }, paper)!.every((mm) => Math.abs(mm - PLAIN_BLEED_MM) <= EXACT_OFF_MM)) return true;
  }
  const over = overSheet(f, paper);
  if (!over || !f.mm) return false;
  return !wholeInches(f.mm) && over.every((mm) => mm >= BLEED_MIN_MM && mm <= BLEED_MAX_MM) && Math.abs(over[0] - over[1]) <= BLEED_UNEVEN_MM;
}

export type PhotoPlan =
  /** Sent byte for byte, nothing to choose. */
  | { kind: "as_picked" }
  /** Its proportions match the paper: made to the paper's size without a question (`makeNativeExact`). `redraw`: also where its density alone does not do. */
  | { kind: "exact"; redraw: boolean }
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
  // Artwork rather than a photo, or one too large to draw without loss: never drawn anew unless somebody asks for it.
  const drawn: boolean = !isSheetFormat(paperType) && !f.cmyk && (f.camera === true || dpiAfterLoss(f.px, paper, start.choice) === null);
  if (photoNeedsChoice(f.px, paper)) return drawn ? { kind: "choice", decision: start, aside: false } : aside;
  if (otherOwnSize(f, paper)) return aside;
  return drawn || fitsByDensity(f, paper) ? { kind: "exact", redraw: drawn } : aside;
}

/** Its own pixels measure the sheet at some dpi: nothing has to be drawn. */
function fitsByDensity(f: PhotoSize, paper: PaperCm): boolean {
  return !photoNeedsChoice(f.px, paper) && losslessDpi(f.px, paper, !f.png) !== null;
}

/** The same for what was chosen in the crop step: the whole of a picture that has the sheet's proportions. */
export function keepsPixels(f: PhotoSize, paper: PaperCm, choice: CropChoice): boolean {
  return choice.zoom === 1 && fitsByDensity(f, paper);
}

/** Resolution left when this choice has to make the picture smaller; null when nothing is lost. */
export function lowerDpi(f: PhotoSize, paper: PaperCm, choice: CropChoice): number | null {
  return keepsPixels(f, paper, choice) ? null : dpiAfterLoss(f.px, paper, choice);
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
  const kind: unknown = (shopLineData as { kind?: unknown }).kind;
  return kind === "print" || kind === OFF_LIST_RECORD_KIND;
}
