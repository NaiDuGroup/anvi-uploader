/**
 * Cut by shape: the artwork of one sticker file for a PRINT pdf and its cut
 * contour (traced from the alpha channel, or the line's analytic shape).
 * Shared by the Oracal cut frames and the sticker sheets. Server-only (sharp).
 *
 * Rasters (anything sharp reads: PNG, JPEG, TIFF, WebP, GIF, AVIF/HEIF, SVG):
 * EXIF-normalised, turned 90° when the file is stored the other way round
 * than the ordered size, alpha flattened onto white, at most 300 ppi of the
 * ordered size, JPEG q 92. PDF artwork: its first page, embedded as is (no
 * trace: the analytic shape is cut). Other files → {@link CutArtworkUnsupportedError}.
 *
 * Traces are cached in memory per (file bytes, size, offset); raster work
 * waits for the shared pixel budget ({@link cutPixelBudget}).
 */
import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { polygonPath, type PathOp } from "@/lib/largeFormat/contourGeometry";
import { isCutArtworkSwapped } from "@/lib/sheetProduct/sheetArtworkPlacement";
import type { CutFrameArtwork } from "@/lib/largeFormat/cutFramePdf";
import {
  CONTOUR_TRACE_MAX_PX,
  traceRgbaRaster,
  type TraceFallbackReason,
  type TraceOptions,
  type TracedContours,
  type TracePoint,
} from "./trace";
import { cutPixelBudget } from "./pixelBudget";

const SHARP_OPTS = { limitInputPixels: false, failOn: "none" as const };
/** Bump when the tracer's output changes (in-memory trace cache key). */
const TRACE_VERSION = 5;
/** Art proportions this far from the ordered size (3 %) are reported as stretched. */
export const CUT_ASPECT_TOLERANCE = 0.03;

export type CutArtworkKind = "pdf" | "raster" | "svg";

/** A stored file the cut-by-shape PDFs cannot read (Russian message for the board). */
export class CutArtworkUnsupportedError extends Error {
  constructor(readonly fileName: string) {
    super(`Файл «${fileName}» не читается как картинка (нужен PNG, JPEG, TIFF, WebP или PDF) — перезагрузите файл`);
    this.name = "CutArtworkUnsupportedError";
  }
}

function startsWith(bytes: Uint8Array, sig: readonly number[], at = 0): boolean {
  if (bytes.length < at + sig.length) return false;
  return sig.every((b, i) => bytes[at + i] === b);
}

/**
 * What a stored artwork file is, by its bytes (extension as a hint): PDF,
 * a raster sharp reads, SVG — or null (unsupported).
 */
export function detectCutArtworkKind(bytes: Uint8Array, fileName: string): CutArtworkKind | null {
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return "pdf"; // %PDF
  if (
    startsWith(bytes, [0x89, 0x50, 0x4e, 0x47]) || // PNG
    startsWith(bytes, [0xff, 0xd8, 0xff]) || // JPEG
    startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || // TIFF LE
    startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a]) || // TIFF BE
    (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) || // RIFF….WEBP
    startsWith(bytes, [0x47, 0x49, 0x46, 0x38]) || // GIF8
    startsWith(bytes, [0x66, 0x74, 0x79, 0x70], 4) // ISO-BMFF «ftyp»: AVIF / HEIF
  ) {
    return "raster";
  }
  const head = Buffer.from(bytes.subarray(0, 512)).toString("utf8").trimStart().toLowerCase();
  if (ext === "svg" || head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "svg";
  if (ext === "pdf") return "pdf";
  return null;
}

/** Sharp input options: SVG rendered at 300 dpi. */
function sharpInput(kind: CutArtworkKind) {
  return kind === "svg" ? { ...SHARP_OPTS, density: CUT_ARTWORK_PPI } : SHARP_OPTS;
}
export const CUT_ARTWORK_PPI = 300;
/**
 * The art's proportions differ from the ordered size by more than 3 % (it is
 * stretched to the size): image or PDF page size, either orientation.
 */
export function isAspectMismatch(imgW: number, imgH: number, wMm: number, hMm: number): boolean {
  if (!(imgW > 0 && imgH > 0 && wMm > 0 && hMm > 0)) return false;
  const [w, h] = isSwapped(imgW, imgH, wMm, hMm) ? [imgH, imgW] : [imgW, imgH];
  return Math.abs(Math.log(w / h / (wMm / hMm))) > Math.log(1 + CUT_ASPECT_TOLERANCE);
}

export const CUT_ARTWORK_JPEG_QUALITY = 92;
/** Traced contours kept in memory (per server instance). */
const TRACE_CACHE_MAX = 200;

/**
 * Stored the other way round: its aspect is clearly closer to height × width
 * than to width × height. A tie (a square file) is not turned — before, the
 * two equal distances were compared as floats, so rounding noise decided.
 * Such a file is turned 90° COUNTER-clockwise into the ordered orientation
 * ({@link SWAP_TURN_DEG}): a slot the layout turned draws the ordered art
 * turned clockwise, so the two quarter turns cancel and the file prints on
 * its slot as it is seen (clockwise + clockwise printed it upside down).
 */
export function isSwapped(imgW: number, imgH: number, wMm: number, hMm: number): boolean {
  return isCutArtworkSwapped(imgW, imgH, wMm, hMm);
}

/** Sharp's (clockwise) angle of the turn of a swapped file into the ordered orientation: 90° counter-clockwise. */
export const SWAP_TURN_DEG = 270;

/** How a file is traced (mm). Everything here is part of the cache keys. */
export interface CutTraceRequest {
  offsetMm: number;
  mergeGapMm?: number;
  separate?: boolean;
}

export interface CutShapeRequest {
  /** The line's analytic cut line / sticker edge (piece-local mm): used as is, or as the fallback of a trace. */
  analyticCut: PathOp[];
  analyticEdge: PathOp[];
  /**
   * Trace the artwork with this offset (mm, + inward, − outward = white border);
   * `mergeGapMm` bridges parts closer than that into one outline (default 1 mm);
   * `separate`: a ready sheet, every sticker on it its own cut. Null = analytic shape only.
   */
  trace: CutTraceRequest | null;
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
  /** Traced: parts thinner than 1 mm cut with a white border. */
  thinPartsWidened: boolean;
  /** Traced: an opaque near-white background was keyed out. */
  backgroundRemoved: boolean;
  /** The file's proportions differ from the ordered size (> 3 %): stretched. */
  aspectMismatch: boolean;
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

export function traceCacheKey(
  buffer: Uint8Array,
  widthMm: number,
  heightMm: number,
  offsetMm: number,
  mergeGapMm?: number,
  separate?: boolean,
): string {
  const h = createHash("sha1").update(buffer).digest("hex");
  const gap = mergeGapMm != null ? `|g${round3(mergeGapMm)}` : "";
  return `v${TRACE_VERSION}|${h}|${round3(widthMm)}|${round3(heightMm)}|${round3(offsetMm)}${gap}${separate ? "|each" : ""}`;
}

/** Loops → one path (several closed subpaths). */
export function loopsPath(loops: readonly (readonly TracePoint[])[]): PathOp[] {
  return loops.flatMap((l) => polygonPath(l));
}

/** Width × height of a raster (EXIF-oriented), 0 × 0 when unreadable. */
async function rasterSize(buffer: Buffer, kind: CutArtworkKind): Promise<{ width: number; height: number }> {
  const meta = await sharp(buffer, sharpInput(kind)).metadata();
  const exifSwap = (meta.orientation ?? 1) >= 5;
  return {
    width: (exifSwap ? meta.height : meta.width) ?? 0,
    height: (exifSwap ? meta.width : meta.height) ?? 0,
  };
}

/**
 * Raster pipeline in the ordered orientation (EXIF applied, turned 90°
 * counter-clockwise when stored the other way round, {@link isSwapped}), ≤ 300 ppi of the ordered size, sRGB, alpha
 * kept — one streaming pipeline (no full-size intermediate copy).
 */
function normalizedRaster(
  buffer: Buffer,
  kind: CutArtworkKind,
  src: { width: number; height: number },
  widthMm: number,
  heightMm: number,
  /** Longest side cap (px): the tracer's raster is made in one step, not via a 300 ppi copy. */
  maxSidePx = Number.POSITIVE_INFINITY,
): sharp.Sharp {
  const swapped = isSwapped(src.width, src.height, widthMm, heightMm);
  let maxW = Math.max(1, Math.round((widthMm / 25.4) * CUT_ARTWORK_PPI));
  let maxH = Math.max(1, Math.round((heightMm / 25.4) * CUT_ARTWORK_PPI));
  const k = Math.min(1, maxSidePx / Math.max(maxW, maxH));
  maxW = Math.max(1, Math.round(maxW * k));
  maxH = Math.max(1, Math.round(maxH * k));
  let img = sharp(buffer, sharpInput(kind)).autoOrient();
  // sharp turns before it resizes: the box is the ordered orientation.
  if (swapped) img = img.rotate(SWAP_TURN_DEG);
  return img.toColourspace("srgb").resize(maxW, maxH, { fit: "inside", withoutEnlargement: true });
}

/** Pixel-budget cost of decoding a raster (and tracing it at ≤ 2400 px). */
function rasterCost(src: { width: number; height: number }, trace: boolean): number {
  const px = Math.max(1, src.width * src.height);
  return px + (trace ? 4 * Math.min(px, CONTOUR_TRACE_MAX_PX * CONTOUR_TRACE_MAX_PX) : 0);
}

async function readableKind(buffer: Buffer, fileName: string): Promise<CutArtworkKind> {
  const kind = detectCutArtworkKind(buffer, fileName);
  if (!kind) throw new CutArtworkUnsupportedError(fileName);
  return kind;
}

/**
 * Traced contours of one raster file at the ordered size (cached). Vector
 * PDFs, and rasters with neither transparency nor a background to key out →
 * fallback reason. Unreadable files → {@link CutArtworkUnsupportedError}.
 */
export async function traceCutFile(
  buffer: Buffer,
  fileName: string,
  sizeMm: { widthMm: number; heightMm: number },
  offsetMm: number,
  opts: Omit<CutTraceRequest, "offsetMm"> = {},
): Promise<TraceResult> {
  const kind = await readableKind(buffer, fileName);
  if (kind === "pdf") return { ok: false, reason: "vector" };
  const key = traceCacheKey(buffer, sizeMm.widthMm, sizeMm.heightMm, offsetMm, opts.mergeGapMm, opts.separate);
  const hit = cacheGet(key);
  if (hit) return hit;
  const src = await rasterSize(buffer, kind).catch(() => null);
  if (!src || !(src.width > 0 && src.height > 0)) throw new CutArtworkUnsupportedError(fileName);
  const result: TraceResult = await cutPixelBudget.run(rasterCost(src, true), async () =>
    traceArtworkContours(
      await normalizedRaster(buffer, kind, src, sizeMm.widthMm, sizeMm.heightMm, CONTOUR_TRACE_MAX_PX).png().toBuffer(),
      sizeMm.widthMm,
      sizeMm.heightMm,
      {
        offsetMm,
        ...(opts.mergeGapMm != null ? { mergeGapMm: opts.mergeGapMm } : {}),
        ...(opts.separate ? { separate: true } : {}),
      },
    ),
  );
  cachePut(key, result);
  return result;
}

/**
 * Prepare one file of a cut line: the artwork to embed (when asked) and the
 * cut / edge paths — traced when `shape.trace` is set, else (or when tracing
 * is impossible) the analytic shape.
 */
export async function prepareCutArtwork(
  buffer: Buffer,
  fileName: string,
  sizeMm: { widthMm: number; heightMm: number },
  shape: CutShapeRequest,
  opts: { needArtwork: boolean },
): Promise<PreparedCutArtwork> {
  const { widthMm, heightMm } = sizeMm;
  const kind = await readableKind(buffer, fileName);

  let cutPath = shape.analyticCut;
  let edgePath = shape.analyticEdge;
  let fallbackReason: TraceFallbackReason | null = null;
  let tracedCut: TracePoint[][] | null = null;
  let thinPartsWidened = false;
  let backgroundRemoved = false;
  if (shape.trace) {
    const t = await traceCutFile(buffer, fileName, sizeMm, shape.trace.offsetMm, shape.trace);
    if (t.ok) {
      cutPath = loopsPath(t.contours.cut);
      edgePath = loopsPath(t.contours.edge);
      tracedCut = t.contours.cut;
      thinPartsWidened = t.contours.thinPartsWidened;
      backgroundRemoved = t.contours.backgroundRemoved;
    } else {
      fallbackReason = t.reason;
    }
  }
  const base = {
    cutPath,
    edgePath,
    tracedFallback: fallbackReason != null,
    fallbackReason,
    tracedCut,
    thinPartsWidened,
    backgroundRemoved,
  };

  if (kind === "pdf") {
    const src = await PDFDocument.load(buffer, { ignoreEncryption: true, updateMetadata: false });
    // The page as it is seen: its trim box (bleed stays outside the piece), /Rotate applied.
    const page = src.getPage(0);
    const box = page.getTrimBox();
    const turned = Math.abs(page.getRotation().angle) % 180 === 90;
    const width = turned ? box.height : box.width;
    const height = turned ? box.width : box.height;
    const aspectMismatch = isAspectMismatch(width, height, widthMm, heightMm);
    if (!opts.needArtwork) return { artwork: { kind: "jpeg", bytes: new Uint8Array() }, ...base, aspectMismatch };
    return { artwork: { kind: "pdf", bytes: buffer, swapped: isSwapped(width, height, widthMm, heightMm) }, ...base, aspectMismatch };
  }
  const src = await rasterSize(buffer, kind).catch(() => null);
  if (!src || !(src.width > 0 && src.height > 0)) throw new CutArtworkUnsupportedError(fileName);
  const aspectMismatch = isAspectMismatch(src.width, src.height, widthMm, heightMm);
  if (!opts.needArtwork) return { artwork: { kind: "jpeg", bytes: new Uint8Array() }, ...base, aspectMismatch };
  const jpeg = await cutPixelBudget.run(rasterCost(src, false), async () =>
    normalizedRaster(buffer, kind, src, widthMm, heightMm)
      .flatten({ background: { r: 255, g: 255, b: 255 } })
      .jpeg({ quality: CUT_ARTWORK_JPEG_QUALITY, chromaSubsampling: "4:4:4" })
      .toBuffer(),
  );
  return { artwork: { kind: "jpeg", bytes: jpeg }, ...base, aspectMismatch };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Trace a raster: edge and cut lines (mm, piece-local) by its alpha, or by
 * its keyed-out background. Fallback reason when neither gives a shape.
 */
export async function traceArtworkContours(
  buffer: Buffer | Uint8Array,
  widthMm: number,
  heightMm: number,
  opts: TraceOptions,
): Promise<{ ok: true; contours: TracedContours } | { ok: false; reason: TraceFallbackReason }> {
  const meta = await sharp(buffer, SHARP_OPTS).metadata();
  const { data, info } = await sharp(buffer, SHARP_OPTS)
    .rotate()
    .resize(CONTOUR_TRACE_MAX_PX, CONTOUR_TRACE_MAX_PX, { fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb")
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rgba = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return traceRgbaRaster(rgba, info.width, info.height, widthMm, heightMm, opts, meta.hasAlpha === true);
}
