/**
 * Cut by shape: the artwork of one sticker file for a PRINT pdf and its cut
 * contour (traced from the alpha channel, or the line's analytic shape).
 * Shared by the Oracal cut frames and the sticker sheets. Server-only (sharp).
 *
 * Rasters: EXIF-normalised, turned 90° when the file is stored the other way
 * round than the ordered size, alpha flattened onto white, at most 300 ppi of
 * the ordered size, JPEG q 92. PDF artwork: its first page, embedded as is
 * (no trace: the analytic shape is cut).
 *
 * Traces are cached in memory per (file bytes, size, offset).
 */
import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { polygonPath, type PathOp } from "@/lib/largeFormat/contourGeometry";
import type { CutFrameArtwork } from "@/lib/largeFormat/cutFramePdf";
import { detectAssetKind } from "@/lib/largeFormat/rollLayoutPdfCore";
import { traceArtworkContours, type TraceFallbackReason, type TracedContours, type TracePoint } from "./trace";

const SHARP_OPTS = { limitInputPixels: false, failOn: "none" as const };
export const CUT_ARTWORK_PPI = 300;
export const CUT_ARTWORK_JPEG_QUALITY = 92;
/** Traced contours kept in memory (per server instance). */
const TRACE_CACHE_MAX = 200;

/** Stored the other way round: its aspect is closer to height × width than to width × height. */
export function isSwapped(imgW: number, imgH: number, wMm: number, hMm: number): boolean {
  if (imgW <= 0 || imgH <= 0 || Math.abs(wMm - hMm) < 1e-6) return false;
  const a = imgW / imgH;
  return Math.abs(Math.log(a / (hMm / wMm))) < Math.abs(Math.log(a / (wMm / hMm)));
}

export interface CutShapeRequest {
  /** The line's analytic cut line / sticker edge (piece-local mm): used as is, or as the fallback of a trace. */
  analyticCut: PathOp[];
  analyticEdge: PathOp[];
  /** Trace the artwork's alpha with this offset (mm, + inward); null = analytic shape only. */
  trace: { offsetMm: number } | null;
}

export interface PreparedCutArtwork {
  artwork: CutFrameArtwork;
  /** Piece-local paths (mm): the cut line(s) and the sticker edge(s). */
  cutPath: PathOp[];
  edgePath: PathOp[];
  /** A trace was asked for but the analytic shape is cut (no transparency / vector / JPEG). */
  tracedFallback: boolean;
  fallbackReason: TraceFallbackReason | null;
  /** Traced cut loops (mm), for previews; null when not traced. */
  tracedCut: TracePoint[][] | null;
}

type TraceResult = { ok: true; contours: TracedContours } | { ok: false; reason: TraceFallbackReason };
const traceCache = new Map<string, TraceResult>();

function cacheGet(key: string): TraceResult | undefined {
  const v = traceCache.get(key);
  if (v) {
    traceCache.delete(key);
    traceCache.set(key, v);
  }
  return v;
}

function cachePut(key: string, v: TraceResult): void {
  traceCache.set(key, v);
  while (traceCache.size > TRACE_CACHE_MAX) traceCache.delete(traceCache.keys().next().value!);
}

/** Test hook. */
export function clearCutTraceCache(): void {
  traceCache.clear();
}

export function traceCacheKey(buffer: Uint8Array, widthMm: number, heightMm: number, offsetMm: number): string {
  const h = createHash("sha1").update(buffer).digest("hex");
  return `${h}|${round3(widthMm)}|${round3(heightMm)}|${round3(offsetMm)}`;
}

/** Loops → one path (several closed subpaths). */
export function loopsPath(loops: readonly (readonly TracePoint[])[]): PathOp[] {
  return loops.flatMap((l) => polygonPath(l));
}

/** Raster in the ordered orientation, ≤ 300 ppi, alpha kept. */
async function normalizeRaster(buffer: Buffer, widthMm: number, heightMm: number): Promise<Buffer> {
  const meta = await sharp(buffer, SHARP_OPTS).metadata();
  // EXIF orientations 5–8 swap width and height.
  const exifSwap = (meta.orientation ?? 1) >= 5;
  const srcW = (exifSwap ? meta.height : meta.width) ?? 0;
  const srcH = (exifSwap ? meta.width : meta.height) ?? 0;
  const swapped = isSwapped(srcW, srcH, widthMm, heightMm);
  let base = sharp(buffer, SHARP_OPTS).rotate();
  if (swapped) base = sharp(await base.toBuffer(), SHARP_OPTS).rotate(90);
  const maxW = Math.max(1, Math.round((widthMm / 25.4) * CUT_ARTWORK_PPI));
  const maxH = Math.max(1, Math.round((heightMm / 25.4) * CUT_ARTWORK_PPI));
  return base.toColourspace("srgb").resize(maxW, maxH, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
}

/**
 * Traced contours of one raster file at the ordered size (cached). Vector
 * files and rasters without transparency → fallback reason.
 */
export async function traceCutFile(
  buffer: Buffer,
  fileName: string,
  sizeMm: { widthMm: number; heightMm: number },
  offsetMm: number,
): Promise<TraceResult> {
  const kind = detectAssetKind(buffer, fileName);
  if (kind === "pdf") return { ok: false, reason: "vector" };
  if (!kind) throw new Error(`Unsupported file type: ${fileName}`);
  const key = traceCacheKey(buffer, sizeMm.widthMm, sizeMm.heightMm, offsetMm);
  const hit = cacheGet(key);
  if (hit) return hit;
  const meta = await sharp(buffer, SHARP_OPTS).metadata();
  const result: TraceResult = !meta.hasAlpha
    ? { ok: false, reason: "no_alpha" }
    : await traceArtworkContours(await normalizeRaster(buffer, sizeMm.widthMm, sizeMm.heightMm), sizeMm.widthMm, sizeMm.heightMm, {
        offsetMm,
      });
  cachePut(key, result);
  return result;
}

/**
 * Prepare one file of a cut line: the artwork to embed (when asked) and the
 * cut / edge paths — traced from the alpha when `shape.trace` is set, else
 * (or when tracing is impossible) the analytic shape.
 */
export async function prepareCutArtwork(
  buffer: Buffer,
  fileName: string,
  sizeMm: { widthMm: number; heightMm: number },
  shape: CutShapeRequest,
  opts: { needArtwork: boolean },
): Promise<PreparedCutArtwork> {
  const { widthMm, heightMm } = sizeMm;
  const kind = detectAssetKind(buffer, fileName);
  if (!kind) throw new Error(`Unsupported file type: ${fileName}`);

  let cutPath = shape.analyticCut;
  let edgePath = shape.analyticEdge;
  let fallbackReason: TraceFallbackReason | null = null;
  let tracedCut: TracePoint[][] | null = null;
  if (shape.trace) {
    const t = await traceCutFile(buffer, fileName, sizeMm, shape.trace.offsetMm);
    if (t.ok) {
      cutPath = loopsPath(t.contours.cut);
      edgePath = loopsPath(t.contours.edge);
      tracedCut = t.contours.cut;
    } else {
      fallbackReason = t.reason;
    }
  }
  const base = { cutPath, edgePath, tracedFallback: fallbackReason != null, fallbackReason, tracedCut };

  if (!opts.needArtwork) return { artwork: { kind: "jpeg", bytes: new Uint8Array() }, ...base };
  if (kind === "pdf") {
    const src = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
    const { width, height } = src.getPage(0).getSize();
    return { artwork: { kind: "pdf", bytes: buffer, swapped: isSwapped(width, height, widthMm, heightMm) }, ...base };
  }
  const jpeg = await sharp(await normalizeRaster(buffer, widthMm, heightMm), SHARP_OPTS)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .jpeg({ quality: CUT_ARTWORK_JPEG_QUALITY, chromaSubsampling: "4:4:4" })
    .toBuffer();
  return { artwork: { kind: "jpeg", bytes: jpeg }, ...base };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
