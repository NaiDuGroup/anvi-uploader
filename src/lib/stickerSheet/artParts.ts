/**
 * «Резка» · «Авто» of a «по контуру» sticker: is it a ready sheet of many
 * stickers (`readySheet.ts`) → «каждую наклейку отдельно»; else how many
 * separate parts the artwork has (parts closer than 1 mm count as one — the
 * trace merges them). Three or more → «одним контуром с белой каймой»
 * (letters stay on one sticker), else «по форме». Runs in the browser on a
 * small copy of the artwork (≤ {@link STICKER_PARTS_MAX_PX} px long side; a
 * ready sheet is recognised on a finer one).
 *
 * The same trace tells whether the cut can follow the artwork at all: with no
 * transparent background and no white one to key out, the server cuts the
 * analytic rounded rectangle instead (`cutFallback`, a warning in the wizard).
 */
import { traceRgbaRaster, type TraceFallbackReason } from "@/lib/cutContour/trace";
import { isCutArtworkSwapped } from "@/lib/sheetProduct/sheetArtworkPlacement";
import { READY_SHEET_MAX_PX, READY_SHEET_MIN_PAGE_MM, readySheetStickers } from "./readySheet";
import { STICKER_AUTO_OUTLINE_MIN_PARTS, stickerAutoCutMode, type StickerCutMode } from "./stickerSheet";

/** Long side of the raster the parts are counted on. */
export const STICKER_PARTS_MAX_PX = 400;

/** Pooled rows: files analysed at most (the first ones, in row order). */
export const STICKER_PARTS_MAX_FILES = 300;

/**
 * Trace failures that mean «no transparent background, and no white one to
 * key out»: the cut falls back to the analytic rounded rectangle.
 */
const NO_SHAPE_REASONS: ReadonlySet<TraceFallbackReason> = new Set(["no_alpha", "opaque"]);

/**
 * Parts of an RGBA raster printed at `widthMm × heightMm` (1 when it cannot
 * be traced), and whether its cut falls back to the rounded rectangle (no
 * transparency, no white background to key out).
 */
export function stickerArtTraceFromRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  widthMm: number,
  heightMm: number,
  hasAlpha = true,
): { parts: number; cutFallback: boolean } {
  const bytes = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  const r = traceRgbaRaster(bytes, w, h, widthMm, heightMm, { offsetMm: 0 }, hasAlpha);
  return r.ok
    ? { parts: Math.max(1, r.contours.edge.length), cutFallback: false }
    : { parts: 1, cutFallback: NO_SHAPE_REASONS.has(r.reason) };
}

/** Separate parts of an RGBA raster printed at `widthMm × heightMm`; 1 when it cannot be traced (opaque, empty…). */
export function stickerArtPartsFromRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  widthMm: number,
  heightMm: number,
  hasAlpha = true,
): number {
  return stickerArtTraceFromRgba(rgba, w, h, widthMm, heightMm, hasAlpha).parts;
}

/** What the analysis found in one file. */
export interface StickerArtAnalysis {
  /** Separate parts (≥ 1); of a ready sheet — its stickers. */
  parts: number;
  /** The file is a ready sheet of separate stickers. */
  readySheet: boolean;
  /**
   * «По контуру» cannot follow the artwork: no transparent background and no
   * white one to key out — the knife cuts the rounded rectangle instead.
   */
  cutFallback: boolean;
}

/** What «Авто» decides by (the rest of {@link StickerArtAnalysis} does not change it). */
type StickerArtParts = Pick<StickerArtAnalysis, "parts" | "readySheet">;

/** One sticker of several parts (a word, a logo with dots): decides «одним контуром» for the whole line. */
export function stickerArtNeedsOutline(a: StickerArtParts): boolean {
  return !a.readySheet && a.parts >= STICKER_AUTO_OUTLINE_MIN_PARTS;
}

/**
 * Cut a line resolves to from what its file(s) hold: any design of ≥ 3 parts
 * → one outline (a word must not fall apart into letters); else any ready
 * sheet → each sticker on its own; else by the shape.
 */
export function stickerResolvedCut(arts: readonly StickerArtParts[]): { mode: StickerCutMode; parts: number } {
  const most = (list: readonly StickerArtParts[]) => list.reduce((m, a) => Math.max(m, a.parts), 1);
  const single = most(arts.filter((a) => !a.readySheet));
  const sheets = arts.filter((a) => a.readySheet);
  if (sheets.length > 0 && !arts.some(stickerArtNeedsOutline)) return { mode: "each", parts: most(sheets) };
  return { mode: stickerAutoCutMode(single), parts: single };
}

/** Scaled size so the long side is at most `maxPx` (never upscaled). */
export function stickerPartsRasterSize(w: number, h: number, maxPx = STICKER_PARTS_MAX_PX): { w: number; h: number } {
  const k = Math.min(1, maxPx / Math.max(1, w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/**
 * What a freshly picked file holds, analysed in the browser; null for a file
 * that is not a raster image the browser can decode (PDF, TIFF…). A ready
 * sheet is never a cut fallback (its stickers are cut one by one).
 */
export async function stickerArtAnalysisOfFile(file: File, widthMm: number, heightMm: number): Promise<StickerArtAnalysis | null> {
  if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) return null;
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  let bmp: ImageBitmap | null = null;
  try {
    bmp = await createImageBitmap(file);
    const image = bmp;
    const raster = (maxPx: number): { data: Uint8ClampedArray; w: number; h: number } | null => {
      const { w, h } = stickerPartsRasterSize(image.width, image.height, maxPx);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(image, 0, 0, w, h);
      return { data: ctx.getImageData(0, 0, w, h).data, w, h };
    };
    if (Math.max(widthMm, heightMm) >= READY_SHEET_MIN_PAGE_MM) {
      const fine = raster(READY_SHEET_MAX_PX);
      // A sheet stored the other way round than the ordered size is measured as it is stored.
      const [wMm, hMm] = isCutArtworkSwapped(image.width, image.height, widthMm, heightMm) ? [heightMm, widthMm] : [widthMm, heightMm];
      const stickers = fine && readySheetStickers(new Uint8Array(fine.data.buffer), fine.w, fine.h, wMm, hMm);
      if (stickers) return { parts: stickers, readySheet: true, cutFallback: false };
    }
    const small = raster(STICKER_PARTS_MAX_PX);
    if (!small) return null;
    const traced = stickerArtTraceFromRgba(small.data, small.w, small.h, widthMm, heightMm, file.type !== "image/jpeg");
    return { ...traced, readySheet: false };
  } catch {
    return null;
  } finally {
    bmp?.close();
  }
}
