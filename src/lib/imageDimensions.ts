/**
 * Client-side helpers for reading raster image dimensions and validating that
 * an uploaded "ready layout" matches the print area declared on the catalog
 * product. Used by the order forms when the user uploads a pre-made PNG.
 *
 * What passes (owner 2026-12-21): the right proportions at
 * {@link LAYOUT_MIN_DPI} or more. Under the product's own dpi the result carries
 * `lowDpi`, and the form warns that small text may come out soft; under the
 * minimum, or with other proportions, the layout is refused. The workshop
 * layouts scale a file to its print size, so its pixel count does not change
 * the size on the product.
 */

import { cmToPx } from "./printDimensions";

export interface PixelSize {
  width: number;
  height: number;
}

/** The size a ready layout must have: pixels to compare with, centimetres and dpi to show. */
export interface LayoutTarget extends PixelSize {
  widthCm: number;
  heightCm: number;
  dpi: number;
}

export function layoutTarget(widthCm: number, heightCm: number, dpi: number): LayoutTarget {
  return { width: cmToPx(widthCm, dpi), height: cmToPx(heightCm, dpi), widthCm, heightCm, dpi };
}

/** The lowest resolution a ready layout may have at its print size. */
export const LAYOUT_MIN_DPI = 150;
/** Same proportions within 3 %, as in `lineArtwork.ts`. */
const ASPECT_TOLERANCE = Math.log(1.03);

export interface SizeValidationResult {
  ok: boolean;
  expected: LayoutTarget;
  actual: PixelSize;
  /** Tolerance used for the comparison, expressed as a fraction (0.02 = 2 %). */
  tolerance: number;
  /** Right proportions, too few dots: the dpi it prints at. A warning when `ok`, the reason of the refusal when not. */
  lowDpi?: number;
  /**
   * The stored file could not be downloaded/decoded, so nothing was measured.
   * Such a result is `ok: true` (it must not block the order) and the UI says
   * honestly that the size was not checked.
   */
  unreadable?: true;
}

/**
 * Read a file's natural pixel dimensions in the browser using `<img>` decoding.
 * Resolves with `{ width, height }` or rejects when the file isn't a decodable
 * image (e.g. corrupt PNG, unsupported format).
 *
 * Safe to call multiple times — each invocation creates and revokes its own
 * object URL, so callers don't have to manage the URL lifecycle.
 */
export function getImageDimensions(file: File | Blob): Promise<PixelSize> {
  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("getImageDimensions can only run in the browser"),
    );
  }
  return new Promise<PixelSize>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const result = { width: img.naturalWidth, height: img.naturalHeight };
      URL.revokeObjectURL(url);
      resolve(result);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to read image dimensions"));
    };
    img.src = url;
  });
}

/**
 * Compare a layout with its target: both sides within `tolerance` of the
 * expected pixels, or the same proportions at {@link LAYOUT_MIN_DPI} or more
 * (`lowDpi` set when that is under the target's dpi).
 */
export function validateLayoutSize(
  actual: PixelSize,
  expected: LayoutTarget,
  tolerance: number = 0.02,
): SizeValidationResult {
  const tol = Math.max(0, tolerance);
  const widthOk = withinTolerance(actual.width, expected.width, tol);
  const heightOk = withinTolerance(actual.height, expected.height, tol);
  const base = { expected, actual, tolerance: tol };
  if (widthOk && heightOk) return { ok: true, ...base };
  if (!sameShape(actual, expected)) return { ok: false, ...base };
  // By the longer side: rounding to whole pixels matters least there.
  const scale = expected.width >= expected.height ? actual.width / expected.width : actual.height / expected.height;
  if (scale >= 1 - tol) return { ok: true, ...base };
  const lowDpi = Math.round(expected.dpi * scale);
  return { ok: lowDpi >= LAYOUT_MIN_DPI, ...base, lowDpi };
}

function sameShape(a: PixelSize, b: PixelSize): boolean {
  if (!(a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0)) return false;
  return Math.abs(Math.log(a.width / a.height / (b.width / b.height))) <= ASPECT_TOLERANCE;
}

function withinTolerance(actual: number, expected: number, tolerance: number) {
  if (expected <= 0) return false;
  const diff = Math.abs(actual - expected);
  return diff / expected <= tolerance;
}
