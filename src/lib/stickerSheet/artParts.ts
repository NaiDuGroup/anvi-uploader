/**
 * «Резка» · «Авто» of a «по контуру» sticker: how many separate parts the
 * artwork has (parts closer than 1 mm count as one — the trace merges them).
 * Three or more → «одним контуром с белой каймой» (letters stay on one
 * sticker), else «по форме». Runs in the browser on a small copy of the
 * artwork (≤ {@link STICKER_PARTS_MAX_PX} px long side).
 */
import { traceRgbaRaster } from "@/lib/cutContour/trace";
import { stickerAutoCutMode, type StickerCutMode } from "./stickerSheet";

/** Long side of the raster the parts are counted on. */
export const STICKER_PARTS_MAX_PX = 400;

/** Pooled rows: files analysed at most (the first ones, in row order). */
export const STICKER_PARTS_MAX_FILES = 300;

/** Separate parts of an RGBA raster printed at `widthMm × heightMm`; 1 when it cannot be traced (opaque, empty…). */
export function stickerArtPartsFromRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  widthMm: number,
  heightMm: number,
  hasAlpha = true,
): number {
  const bytes = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  const r = traceRgbaRaster(bytes, w, h, widthMm, heightMm, { offsetMm: 0 }, hasAlpha);
  return r.ok ? Math.max(1, r.contours.edge.length) : 1;
}

/** Cut a line resolves to from the parts of its file(s): any file with ≥ 3 parts → one outline. */
export function stickerResolvedCutFromParts(parts: readonly number[]): { mode: StickerCutMode; parts: number } {
  const most = parts.reduce((m, p) => Math.max(m, p), 1);
  return { mode: stickerAutoCutMode(most), parts: most };
}

/** Scaled size so the long side is at most `maxPx` (never upscaled). */
export function stickerPartsRasterSize(w: number, h: number, maxPx = STICKER_PARTS_MAX_PX): { w: number; h: number } {
  const k = Math.min(1, maxPx / Math.max(1, w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/**
 * Browser only: parts of an image File at the ordered size; null for a file
 * that is not a raster image the browser can decode (PDF, TIFF…).
 */
export async function stickerArtPartsOfFile(file: File, widthMm: number, heightMm: number): Promise<number | null> {
  if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) return null;
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  let bmp: ImageBitmap | null = null;
  try {
    bmp = await createImageBitmap(file);
    const { w, h } = stickerPartsRasterSize(bmp.width, bmp.height);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    return stickerArtPartsFromRgba(data, w, h, widthMm, heightMm, file.type !== "image/jpeg");
  } catch {
    return null;
  } finally {
    bmp?.close();
  }
}
