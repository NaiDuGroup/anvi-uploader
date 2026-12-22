/**
 * Where a sheet product's artwork lands on its card, as pure numbers (no
 * sharp): the bleed generated for a file made at the trim size
 * (`addMissingBleed`) and the quarter turn in its slot — for the sheet
 * rasters and everything that has to follow the picture exactly: the Purcell
 * cut shape, its board thumbnail and the order form's sheet preview.
 */

import { shouldTurnArtworkInSlot, type ArtworkSlot } from "@/lib/largeFormat/artworkTurn";

/** Proportion tolerance on a log scale (≈2 %), loose enough for pixel rounding. */
const ASPECT_LOG_TOLERANCE = 0.02;

export interface TrimSizeCm {
  widthCm: number;
  heightCm: number;
}

/**
 * Trim size → the footprint one piece occupies on the sheet. Rounded to whole
 * micrometres so float noise never shifts a grid by a hair. (Here, not in
 * `sheetProductConfig`, so the postcard module can place artwork without an
 * import cycle; the config re-exports it.)
 */
export function sheetFootprintFromTrim(
  trimWidthCm: number,
  trimHeightCm: number,
  bleedCm: number,
): { cardWidthCm: number; cardHeightCm: number } {
  const grow = (cm: number): number => Math.round((cm + 2 * bleedCm) * 1000) / 1000;
  return { cardWidthCm: grow(trimWidthCm), cardHeightCm: grow(trimHeightCm) };
}

function longOverShort(width: number, height: number): number {
  return Math.max(width, height) / Math.min(width, height);
}

function logDistance(a: number, b: number): number {
  return Math.abs(Math.log(a / b));
}

/**
 * True when artwork of this pixel size was made at the finished (trim) size,
 * without the bleed: its proportions match the trim (≈2 %) and are closer to
 * the trim than to the footprint. Orientation-free. Square-ish sizes that fit
 * both count as carrying the bleed (they are used as drawn).
 */
export function artworkLacksBleed(
  widthPx: number,
  heightPx: number,
  trim: TrimSizeCm,
  bleedCm: number,
): boolean {
  if (!(bleedCm > 0) || !(widthPx > 0) || !(heightPx > 0) || !(trim.widthCm > 0) || !(trim.heightCm > 0)) {
    return false;
  }
  const footprint = sheetFootprintFromTrim(trim.widthCm, trim.heightCm, bleedCm);
  const artworkRatio = longOverShort(widthPx, heightPx);
  const toTrim = logDistance(artworkRatio, longOverShort(trim.widthCm, trim.heightCm));
  const toFootprint = logDistance(
    artworkRatio,
    longOverShort(footprint.cardWidthCm, footprint.cardHeightCm),
  );
  return toTrim <= ASPECT_LOG_TOLERANCE && toTrim < toFootprint;
}

/** The file has the proportions of the trim, or of the trim with its bleed (≈2 %, either way round). */
export function artworkFitsTrim(width: number, height: number, trim: TrimSizeCm, bleedCm: number): boolean {
  const ratio = longOverShort(width, height);
  const footprint = sheetFootprintFromTrim(trim.widthCm, trim.heightCm, bleedCm);
  return [longOverShort(trim.widthCm, trim.heightCm), longOverShort(footprint.cardWidthCm, footprint.cardHeightCm)].some(
    (r) => logDistance(ratio, r) <= ASPECT_LOG_TOLERANCE,
  );
}

/**
 * The picture `addMissingBleed` makes of a file drawn at the trim size, in the
 * file's own (EXIF-upright) pixels: a canvas of trim + bleed, the file shrunk
 * evenly into `content` (one bleed inside the cut on the tighter axis, centred)
 * and the band around it generated.
 */
export interface MissingBleedGeometry {
  /** The output: trim + bleed. */
  widthPx: number;
  heightPx: number;
  /** Where the shrunk file sits in the output. */
  content: { left: number; top: number; width: number; height: number };
}

/**
 * {@link MissingBleedGeometry} of a `widthPx × heightPx` file; null when the
 * file already carries the bleed (or nothing is to be generated). The one
 * source of these numbers for the generated print and everything traced or
 * drawn over it, so they cannot drift apart.
 */
export function missingBleedGeometry(
  widthPx: number,
  heightPx: number,
  trim: TrimSizeCm,
  bleedCm: number,
): MissingBleedGeometry | null {
  if (!artworkLacksBleed(widthPx, heightPx, trim, bleedCm)) return null;

  // Match each pixel axis to the trim side it represents (orientation-free).
  const trimLongCm = Math.max(trim.widthCm, trim.heightCm);
  const trimShortCm = Math.min(trim.widthCm, trim.heightCm);
  const landscape = widthPx >= heightPx;
  const trimCmAcross = landscape ? trimLongCm : trimShortCm;
  const trimCmDown = landscape ? trimShortCm : trimLongCm;

  const leftRightPx = Math.max(1, Math.round((widthPx * bleedCm) / trimCmAcross));
  const topBottomPx = Math.max(1, Math.round((heightPx * bleedCm) / trimCmDown));

  // Pull the picture one bleed inside the cut so text set right at the edge
  // survives the knife: scale it down evenly until the tighter axis clears
  // the bleed on both sides, and centre it; the output keeps trim + bleed.
  const outW = widthPx + 2 * leftRightPx;
  const outH = heightPx + 2 * topBottomPx;
  const shrink = Math.min(
    (widthPx - 2 * leftRightPx) / widthPx,
    (heightPx - 2 * topBottomPx) / heightPx,
  );
  const contentW = Math.max(1, Math.round(widthPx * shrink));
  const contentH = Math.max(1, Math.round(heightPx * shrink));
  return {
    widthPx: outW,
    heightPx: outH,
    content: {
      left: Math.round((outW - contentW) / 2),
      top: Math.round((outH - contentH) / 2),
      width: contentW,
      height: contentH,
    },
  };
}

/** Trim and footprint proportions closer than this (log) are within pixel rounding: they say nothing of the bleed. */
const SAME_PROPORTIONS_LOG = 0.004;
/** «The file's real size is this one»: a share of the bleed, so trim and footprint (two bleeds apart) never both match. */
const SIZE_MATCH_BLEEDS = 0.75;

/**
 * «Точный размер, не ужимать»: the file was made at the trim size. As
 * {@link artworkLacksBleed}, but a nearly square size (120 × 120), whose
 * proportions are the same with and without the bleed, is judged by the file's
 * real size (`sizeMm` = pixels ÷ dpi, a PDF's page): the footprint → it carries
 * the bleed; anything else, or no real size → the trim.
 */
export function exactArtworkLacksBleed(
  widthPx: number,
  heightPx: number,
  trim: TrimSizeCm,
  bleedCm: number,
  sizeMm: { widthMm: number; heightMm: number } | null,
): boolean {
  if (!(bleedCm > 0) || !(widthPx > 0) || !(heightPx > 0) || !(trim.widthCm > 0) || !(trim.heightCm > 0)) return false;
  const footprint = sheetFootprintFromTrim(trim.widthCm, trim.heightCm, bleedCm);
  const [w, h] = [footprint.cardWidthCm, footprint.cardHeightCm];
  if (logDistance(longOverShort(trim.widthCm, trim.heightCm), longOverShort(w, h)) >= SAME_PROPORTIONS_LOG) {
    return artworkLacksBleed(widthPx, heightPx, trim, bleedCm);
  }
  if (!sizeMm) return true;
  const near = (mm: number, cm: number): boolean => Math.abs(mm / 10 - cm) <= bleedCm * SIZE_MATCH_BLEEDS;
  const carriesBleed =
    near(Math.max(sizeMm.widthMm, sizeMm.heightMm), Math.max(w, h)) && near(Math.min(sizeMm.widthMm, sizeMm.heightMm), Math.min(w, h));
  return !carriesBleed;
}

/**
 * «Точный размер, не ужимать»: the file whole at the trim size, the bleed
 * around it (in the file's own pixels, as {@link MissingBleedGeometry}); null
 * when it already carries the bleed.
 */
export function exactBleedGeometry(
  widthPx: number,
  heightPx: number,
  trim: TrimSizeCm,
  bleedCm: number,
  sizeMm: { widthMm: number; heightMm: number } | null,
): MissingBleedGeometry | null {
  if (!exactArtworkLacksBleed(widthPx, heightPx, trim, bleedCm, sizeMm)) return null;
  const [long, short] = [Math.max(trim.widthCm, trim.heightCm), Math.min(trim.widthCm, trim.heightCm)];
  const left = (widthPx * bleedCm) / (widthPx >= heightPx ? long : short);
  const top = (heightPx * bleedCm) / (widthPx >= heightPx ? short : long);
  return {
    widthPx: widthPx + 2 * left,
    heightPx: heightPx + 2 * top,
    content: { left, top, width: widthPx, height: heightPx },
  };
}

/**
 * How the artwork is scaled onto each card: `fill` stretches it (default,
 * studio lines), `cover` crops the overflow, `contain` fits it inside on white.
 */
export type BusinessCardArtworkFit = "fill" | "cover" | "contain";

/**
 * Crop / fit in a TURNED slot: the artwork is placed relative to the card, so
 * it turns with the card unless it is clearly made for the slot's own
 * orientation (a square or landscape face of a landscape card turns too —
 * stretching it would not, which put square art sideways). Upright slots:
 * see {@link shouldTurnSheetArtwork}.
 */
export function shouldTurnArtworkForFit(
  pixelWidth: number,
  pixelHeight: number,
  placement: { rotated: boolean; widthCm: number; heightCm: number },
): boolean {
  if (!placement.rotated || !(pixelWidth > 0) || !(pixelHeight > 0)) return placement.rotated;
  const img = pixelWidth / pixelHeight;
  const slot = placement.widthCm / placement.heightCm;
  // A tie (square art) turns with the card.
  return Math.abs(Math.log(img * slot)) <= Math.abs(Math.log(img / slot)) + 1e-9;
}

/**
 * Business cards, flyers, postcards: does a side's artwork get a quarter turn
 * in its slot? One rule for the sheet rasters, the postcard cut shape and the
 * order form's preview, so the cut stays on the print and the preview shows it.
 *
 * - Turned slot: as before — `fill` by proportions, `cover` / `contain` with
 *   the card ({@link shouldTurnArtworkForFit}).
 * - Upright slot: a file that clearly lies the other way than the card (a
 *   vertical design for a horizontal card: the upload check lets it through,
 *   it is the same card) is turned instead of being squashed (`fill`) or cut
 *   off (`cover`); nearly square files stay as they are. How the grid happens
 *   to sit on the sheet no longer decides how the card comes out.
 */
export function shouldTurnSheetArtwork(
  pixelWidth: number,
  pixelHeight: number,
  placement: ArtworkSlot,
  fit: BusinessCardArtworkFit,
): boolean {
  if (placement.rotated && fit !== "fill") {
    return shouldTurnArtworkForFit(pixelWidth, pixelHeight, placement);
  }
  return shouldTurnArtworkInSlot(pixelWidth, pixelHeight, placement);
}

/**
 * How the sheet raster places a file of `srcW × srcH` (EXIF-upright) px: made
 * at the trim size (`bleed`: shrunk into trim + a generated band, as
 * `addMissingBleed`), and turned 90° counter-clockwise in the slot — the turn
 * decided on the file + its band, as `buildBusinessCardSheetPngs`.
 */
export function placedSheetArtwork(
  srcW: number,
  srcH: number,
  input: {
    /** The first slot of the grid, as the raster sees it. */
    placement: ArtworkSlot;
    trim: TrimSizeCm;
    bleedCm: number;
    artworkFit: BusinessCardArtworkFit;
    /** The product generates a missing bleed (flyers, postcards). */
    generatesMissingBleed: boolean;
    /** «Точный размер, не ужимать»: the file's real size, null = not known ({@link exactBleedGeometry}); absent = shrunk as ever. */
    exactSize?: { sizeMm: { widthMm: number; heightMm: number } | null };
  },
): { trimSized: boolean; bleed: MissingBleedGeometry | null; turn: boolean } {
  const bleed = !input.generatesMissingBleed
    ? null
    : input.exactSize
      ? exactBleedGeometry(srcW, srcH, input.trim, input.bleedCm, input.exactSize.sizeMm)
      : missingBleedGeometry(srcW, srcH, input.trim, input.bleedCm);
  const turn = shouldTurnSheetArtwork(bleed ? bleed.widthPx : srcW, bleed ? bleed.heightPx : srcH, input.placement, input.artworkFit);
  return { trimSized: bleed != null, bleed, turn };
}

/**
 * Cut-by-shape pieces (sticker sheets, contour-cut frames): the file is stored
 * the other way round than the ordered size — its aspect is clearly closer to
 * height × width than to width × height. A tie (a square file) is not turned.
 * Pure, so the order form's sheet preview judges a file exactly as the PRINT
 * pdf does (`cutContour/artwork.ts`).
 */
export function isCutArtworkSwapped(imgW: number, imgH: number, wMm: number, hMm: number): boolean {
  if (!(imgW > 0) || !(imgH > 0) || !(wMm > 0) || !(hMm > 0) || Math.abs(wMm - hMm) < 1e-6) return false;
  const a = imgW / imgH;
  return Math.abs(Math.log(a / (hMm / wMm))) + 1e-9 < Math.abs(Math.log(a / (wMm / hMm)));
}
