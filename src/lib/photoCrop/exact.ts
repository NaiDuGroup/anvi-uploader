import { parseJpegHead, parseJpegOrientation } from "@/lib/files/localFileMeta";
import { turnPaper, type PaperCm, type PhotoPx } from "./geometry";
import { withJpegDensity } from "./jfif";

/**
 * A picture whose proportions already match its paper: nothing to ask, but the
 * file still has to measure the paper. A JPEG keeps its pixels as they are and
 * only gets the right density. Pure.
 */

/** A whole dpi leaves a file this much off the paper at most, mm a side; it still reads as the ordered size in cm. */
export const EXACT_OFF_MM = 0.4;

/** The dpi at which the picture's own pixels measure the paper; null when no whole dpi does. */
export function losslessDpi(px: PhotoPx, paper: PaperCm): number | null {
  const p = turnPaper(px, paper);
  const dpi: number = Math.round(((px.width / p.widthCm + px.height / p.heightCm) / 2) * 2.54);
  if (dpi < 2) return null;
  const off = (pixels: number, cm: number): number => Math.abs((pixels * 25.4) / dpi - cm * 10);
  return Math.max(off(px.width, p.widthCm), off(px.height, p.heightCm)) <= EXACT_OFF_MM ? dpi : null;
}

/** The same JPEG with the paper's density; null when it has to be drawn anew (turned by EXIF, another format, a few pixels too many). */
export function exactJpeg(jpeg: Uint8Array, paper: PaperCm): { bytes: Uint8Array; px: PhotoPx; dpi: number } | null {
  const head = parseJpegHead(jpeg);
  if (!head || !(head.width > 0 && head.height > 0) || parseJpegOrientation(jpeg) !== 1) return null;
  const px: PhotoPx = { width: head.width, height: head.height };
  const dpi = losslessDpi(px, paper);
  const bytes = dpi ? withJpegDensity(jpeg, dpi) : null;
  // Read back: an unusual header could still hold another density.
  const made = bytes && parseJpegHead(bytes);
  return dpi && bytes && made?.dpi === dpi && made.width === px.width && made.height === px.height ? { bytes, px, dpi } : null;
}
