import { isMagnetSize, photoCard, photoLowRes, shopPhotoSize, SHOP_DOC_FORMATS, SHOP_PHOTO_SIZES, type PolaroidLook, type ShopDocFormat } from "./printPrices";

/**
 * Does a file of the print page (`/printare`) fit the chosen size? Photos
 * fill the paper (what sticks out is cut), documents are fitted on the sheet.
 * Everything here only warns: the order is always allowed. Pure, client-safe.
 */

type Px = { width: number; height: number };
export type PageMm = { width: number; height: number };

const ratio = (a: number, b: number): number => Math.max(a, b) / Math.min(a, b);
const valid = (s: { width: number; height: number } | null | undefined): s is Px => !!s && s.width > 0 && s.height > 0;

// ─── Photos ──────────────────────────────────────────────────────────────────

/** Below this share the cut is not worth a message; from `CROP_WARN` on it is a warning. */
export const CROP_NOTE_PCT = 5;
export const CROP_WARN_PCT = 20;

export interface PhotoCrop {
  /** Share of the picture that is cut off, %. */
  pct: number;
  /** The part that is printed (centred), as shares of the picture's width / height. */
  keep: { width: number; height: number };
}

/**
 * The cut when the photo fills `sizeId` (the paper is turned to follow the
 * photo; the polaroid has a window of its own for each orientation); null when unknown
 * or when nothing is cut because the customer wants the whole photo on the card.
 */
export function photoCrop(px: Px | null | undefined, sizeId: string, look: PolaroidLook = {}): PhotoCrop | null {
  const s = shopPhotoSize(sizeId);
  if (!valid(px) || !s || (s.cards && look.whole)) return null;
  const area = photoCard(s, px, look.card)?.window ?? s;
  // A card stands as chosen, a plain sheet turns with the photo.
  const image: number = s.cards ? px.width / px.height : ratio(px.width, px.height);
  const paper: number = s.cards ? area.widthCm / area.heightCm : ratio(area.widthCm, area.heightCm);
  const share: number = Math.min(image, paper) / Math.max(image, paper);
  // A longer picture loses its ends, a squarer one its long edges.
  const cutsWidth: boolean = s.cards
    ? px.width / px.height > area.widthCm / area.heightCm
    : px.width >= px.height === image > paper;
  return {
    pct: Math.round((1 - share) * 100),
    keep: cutsWidth ? { width: share, height: 1 } : { width: 1, height: share },
  };
}

/**
 * A size of about the same area that keeps clearly more of the photo, or
 * null. Only when a real part of the photo is lost (a phone photo on 10×15
 * loses 11%: not a reason to offer a dearer size). Never for the polaroid card (its look is the point of it);
 * for a `magnet` only sizes made as one.
 */
export function betterPhotoSize(px: Px | null | undefined, sizeId: string, magnet = false): string | null {
  const now = photoCrop(px, sizeId);
  const size = shopPhotoSize(sizeId);
  if (!now || !size || size.cards || now.pct < CROP_WARN_PCT) return null;
  const area: number = size.widthCm * size.heightCm;
  const fits = SHOP_PHOTO_SIZES.filter((s) => {
    const a: number = s.widthCm * s.heightCm;
    if (s.id === sizeId || s.cards || (magnet && !isMagnetSize(s.id)) || a > area * 1.35 || a < area * 0.65) return false;
    return photoCrop(px, s.id)!.pct <= now.pct / 2 && !photoLowRes(px, s.id);
  });
  const far = (s: { widthCm: number; heightCm: number }): number => Math.abs(s.widthCm * s.heightCm - area);
  fits.sort((a, b) => photoCrop(px, a.id)!.pct - photoCrop(px, b.id)!.pct || far(a) - far(b));
  return fits[0]?.id ?? null;
}

// ─── Documents ───────────────────────────────────────────────────────────────

const DOC_MM: Record<ShopDocFormat, PageMm> = { A4: { width: 210, height: 297 }, A3: { width: 297, height: 420 } };
/** US Letter (216×279) counts as A4: it is printed on it without a visible change. */
const SHORT_TOLERANCE_MM = 7;
const LONG_TOLERANCE_MM = 20;

/** A page (either way up) that is this format, give or take. */
export function isDocFormat(page: PageMm, format: ShopDocFormat): boolean {
  const f = DOC_MM[format];
  return (
    Math.abs(Math.min(page.width, page.height) - f.width) <= SHORT_TOLERANCE_MM &&
    Math.abs(Math.max(page.width, page.height) - f.height) <= LONG_TOLERANCE_MM
  );
}

export type DocFit = { kind: "ok" } | { kind: "mixed" } | { kind: "other"; suggest: ShopDocFormat | null };

/** The PDF's page size against the chosen format; null when the size is unknown. */
export function docFit(page: PageMm | null | undefined, mixed: boolean, format: ShopDocFormat): DocFit | null {
  if (!valid(page)) return null;
  if (mixed) return { kind: "mixed" };
  if (isDocFormat(page, format)) return { kind: "ok" };
  return { kind: "other", suggest: SHOP_DOC_FORMATS.find((f) => isDocFormat(page, f)) ?? null };
}

/** «150×210». */
export function pageMmText(page: PageMm): string {
  return `${Math.round(page.width)}×${Math.round(page.height)}`;
}

/** A picture printed as a document is fitted whole on the sheet: below this its text blurs. */
export const DOC_IMAGE_LOW_DPI = 120;

/** Dpi of a picture fitted whole on the sheet (either way up); null when unknown. */
export function docImageDpi(px: Px | null | undefined, format: ShopDocFormat): number | null {
  if (!valid(px)) return null;
  const f = DOC_MM[format];
  const long: number = Math.max(px.width, px.height) / (f.height / 25.4);
  const short: number = Math.min(px.width, px.height) / (f.width / 25.4);
  return Math.round(Math.max(long, short));
}
