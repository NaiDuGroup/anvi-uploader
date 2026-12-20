/**
 * Where a sheet product's artwork lands on its card, as pure numbers (no
 * sharp): the bleed generated for a file made at the trim size
 * (`addMissingBleed`) and everything that has to follow the picture exactly —
 * the Purcell cut shape and its board thumbnail.
 */

import { sheetFootprintFromTrim } from "./sheetProductConfig";

/** Proportion tolerance on a log scale (≈2 %), loose enough for pixel rounding. */
const ASPECT_LOG_TOLERANCE = 0.02;

export interface TrimSizeCm {
  widthCm: number;
  heightCm: number;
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
