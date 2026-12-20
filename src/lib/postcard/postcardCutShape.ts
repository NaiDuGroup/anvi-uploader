/**
 * Purcell cut of a postcard line BY SHAPE: the cut line of every card comes
 * from the FRONT file. Server-only (sharp).
 *
 * - The front has real transparency (alpha) → its visible shape is traced
 *   with the sticker tracer (`traceAlphaMask`: thin tips trimmed, thin
 *   detached parts widened, islands < 1 mm merged, holes filled), laid in
 *   the card footprint exactly as the sheet raster places the artwork
 *   (same EXIF turn, same 90° counter-clockwise turn on rotated slots, same
 *   fit), and moved INWARD by the bleed when the art reaches into the bleed
 *   band (the file carries the bleed, the cut is the trim shape: 74 mm
 *   circle, 2 mm bleed → 70 mm circle); a shape inside the trim area (a star
 *   in the middle) is cut 0.3 mm inside, as stickers. A file made
 *   at the trim size (the sheet generates its bleed) is shrunk into trim +
 *   bleed exactly as the print does it (`missingBleedGeometry`) and cut
 *   0.3 mm inside that printed shape; a line without bleed is cut 0.3 mm inside too.
 * - No transparency (JPEG, opaque PNG, white background), a PDF, or nothing
 *   to trace → the trim rectangle, as before. White backgrounds are NOT
 *   keyed out: a white business card / postcard is a rectangle.
 *
 * Coordinates: card-local mm of the FOOTPRINT (trim + 2 × bleed) as placed on
 * the sheet (rotated slots already turned), origin top-left — what the CUT
 * pdf offsets by each placement's top-left.
 */
import { createHash } from "node:crypto";
import sharp from "sharp";
import type { BusinessCardArtworkFit } from "@/lib/businessCard/businessCardSheetPng";
import { shouldTurnSheetArtwork } from "@/lib/businessCard/businessCardSheetPng";
import { CONTOUR_TRACE_MAX_PX, CUT_VISIBLE_ALPHA, polygonArea, traceAlphaMask, type TracePoint } from "@/lib/cutContour/trace";
import { cutPixelBudget } from "@/lib/cutContour/pixelBudget";
import { detectRasterKind } from "@/lib/largeFormat/rollLayoutPdfCore";
import { missingBleedGeometry, type MissingBleedGeometry, type TrimSizeCm } from "@/lib/sheetProduct/addMissingBleed";
import { isPdfArtwork } from "@/lib/sheetProduct/pdfArtworkToPng";

/** Bump when the shape output changes (in-memory + stored preview cache keys). */
export const POSTCARD_CUT_SHAPE_VERSION = 3;
/** Cut line inside the trim edge when there is no bleed to cut away (mm), as stickers / Oracal. */
export const POSTCARD_CUT_INSET_MM = 0.3;
/**
 * A traced cut covering this share of the trim (or more) is the trim
 * rectangle (the trace itself loses ~0.2 %): a stray transparent pixel or trim corners under ~2.7 mm are not a
 * shape («скругление углов» stays the corner punch). Unlike stickers (97 % of
 * the frame) a rounded-corner card IS cut by its shape.
 */
export const POSTCARD_CUT_RECT_SHARE = 0.997;
/** Trace resolution (px per mm = 300 dpi, as stickers), capped at the tracer's max side. */
const TRACE_PX_PER_MM = 300 / 25.4;
const SHARP_OPTS = { limitInputPixels: false, failOn: "none" as const };
const TRANSPARENT = { r: 255, g: 255, b: 255, alpha: 0 };

/** Why a card is cut as the trim rectangle. */
export type PostcardCutRectReason = "no_alpha" | "opaque" | "vector" | "empty" | "too_small" | "unreadable";

export type PostcardCutShape =
  | {
      kind: "traced";
      /** Closed cut loops, footprint-local mm (one per island). */
      loops: TracePoint[][];
      /** Parts thinner than 1 mm are cut with a white border around them. */
      thinPartsWidened: boolean;
      /** The file was made at the trim size (inset 0.3 mm), not with the bleed. */
      trimSizedFile: boolean;
      /** Inward offset from the visible edge (mm). */
      insetMm: number;
    }
  | { kind: "rect"; reason: PostcardCutRectReason };

export interface PostcardCutShapeInput {
  /** The FRONT file. */
  buffer: Buffer;
  fileName: string;
  /** Footprint of one card as placed on the sheet (mm, rotated slots already turned). */
  footprintMm: { widthMm: number; heightMm: number };
  /** The slot as the sheet raster sees it (cm, `rotated` = the card lies turned). */
  placement: { widthCm: number; heightCm: number; rotated: boolean };
  trim: TrimSizeCm;
  bleedCm: number;
  artworkFit: BusinessCardArtworkFit;
  /** The product generates a missing bleed (postcards: yes). */
  generatesMissingBleed: boolean;
}

const CACHE_MAX = 100;
const cache = new Map<string, Promise<PostcardCutShape>>();

/** Test hook. */
export function clearPostcardCutShapeCache(): void {
  cache.clear();
}

export function postcardCutShapeKey(input: PostcardCutShapeInput): string {
  const h = createHash("sha1").update(input.buffer).digest("hex");
  const r = (n: number) => Math.round(n * 1000) / 1000;
  return [
    `v${POSTCARD_CUT_SHAPE_VERSION}`,
    h,
    r(input.footprintMm.widthMm),
    r(input.footprintMm.heightMm),
    r(input.placement.widthCm),
    r(input.placement.heightCm),
    input.placement.rotated ? "rot" : "",
    r(input.trim.widthCm),
    r(input.trim.heightCm),
    r(input.bleedCm),
    input.artworkFit,
    input.generatesMissingBleed ? "gen" : "",
  ].join("|");
}

/** Shape of the cut of the line's cards (cached per file bytes + geometry). */
export function postcardCutShape(input: PostcardCutShapeInput): Promise<PostcardCutShape> {
  const key = postcardCutShapeKey(input);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const p = computePostcardCutShape(input).catch((): PostcardCutShape => ({ kind: "rect", reason: "unreadable" }));
  cache.set(key, p);
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return p;
}

/** Ink this close to the bleed line (mm, inward) still counts as reaching into the bleed. */
export const POSTCARD_BLEED_REACH_MM = 0.5;

/** Any visible ink within `bandPx` of the raster's edge. */
export function inkInEdgeBand(alpha: Uint8Array, w: number, h: number, bandPx: number): boolean {
  const b = Math.max(1, Math.ceil(bandPx));
  for (let y = 0; y < h; y++) {
    const edgeRow = y < b || y >= h - b;
    for (let x = 0; x < w; x++) {
      if (!edgeRow && x >= b && x < w - b) {
        x = w - b - 1;
        continue;
      }
      if (alpha[y * w + x]! >= CUT_VISIBLE_ALPHA) return true;
    }
  }
  return false;
}

/**
 * How the sheet raster places a file of `srcW × srcH` px: made at the trim
 * size (`bleed`: shrunk into trim + a generated band, as `addMissingBleed`),
 * and turned 90° in the slot — the turn decided on the file + its band, as
 * `buildBusinessCardSheetPngs`.
 */
export function placedArtwork(
  srcW: number,
  srcH: number,
  input: Pick<PostcardCutShapeInput, "placement" | "trim" | "bleedCm" | "artworkFit" | "generatesMissingBleed">,
): { trimSized: boolean; bleed: MissingBleedGeometry | null; turn: boolean } {
  const bleed = input.generatesMissingBleed ? missingBleedGeometry(srcW, srcH, input.trim, input.bleedCm) : null;
  const turn = shouldTurnSheetArtwork(bleed ? bleed.widthPx : srcW, bleed ? bleed.heightPx : srcH, input.placement, input.artworkFit);
  return { trimSized: bleed != null, bleed, turn };
}

/**
 * The upright file as the sheet raster has it before the turn and the fit:
 * a file made at the trim size shrunk into its trim + bleed canvas, else the
 * file. The band the print generates from the file's edge is left transparent
 * for the trace (the cut follows the file's own shape) and carried out from the
 * edge for the thumbnail (as the print's fallback does).
 */
async function placedSource(upright: Buffer, bleed: MissingBleedGeometry | null, band: "transparent" | "copy"): Promise<Buffer> {
  if (!bleed) return upright;
  const { left, top, width, height } = bleed.content;
  const padding = { left, top, right: bleed.widthPx - width - left, bottom: bleed.heightPx - height - top };
  return sharp(upright, SHARP_OPTS)
    .resize(width, height, { fit: "fill", kernel: "lanczos3" })
    .extend(band === "copy" ? { ...padding, extendWith: "copy" } : { ...padding, background: TRANSPARENT })
    .png()
    .toBuffer();
}

/** Footprint-local mm rect of the shrunk file (trim-size files), as the fit lays the canvas into the footprint. */
function placedContentMm(
  bleed: MissingBleedGeometry,
  turn: boolean,
  footprint: { widthMm: number; heightMm: number },
  fit: BusinessCardArtworkFit,
): { widthMm: number; heightMm: number } {
  // After the turn the canvas' axes swap.
  const canvasW = turn ? bleed.heightPx : bleed.widthPx;
  const canvasH = turn ? bleed.widthPx : bleed.heightPx;
  const contentW = turn ? bleed.content.height : bleed.content.width;
  const contentH = turn ? bleed.content.width : bleed.content.height;
  const sx = footprint.widthMm / canvasW;
  const sy = footprint.heightMm / canvasH;
  const k = fit === "cover" ? Math.max(sx, sy) : Math.min(sx, sy);
  const [w, h] = fit === "fill" ? [contentW * sx, contentH * sy] : [contentW * k, contentH * k];
  // «cover» may run past the footprint: only what is on the card counts.
  return { widthMm: Math.min(w, footprint.widthMm), heightMm: Math.min(h, footprint.heightMm) };
}

async function computePostcardCutShape(input: PostcardCutShapeInput): Promise<PostcardCutShape> {
  const { buffer, fileName } = input;
  if (isPdfArtwork(buffer)) return { kind: "rect", reason: "vector" };
  if (!detectRasterKind(buffer, fileName)) return { kind: "rect", reason: "unreadable" };

  // EXIF baked in, as the sheet raster does before it measures and turns.
  const upright = await sharp(buffer, SHARP_OPTS).rotate().toBuffer({ resolveWithObject: true });
  const meta = await sharp(upright.data, SHARP_OPTS).metadata();
  if (!meta.hasAlpha) return { kind: "rect", reason: "no_alpha" };
  const srcW = upright.info.width;
  const srcH = upright.info.height;
  if (!(srcW > 0 && srcH > 0)) return { kind: "rect", reason: "unreadable" };
  const stats = await sharp(upright.data, SHARP_OPTS).stats();
  const alphaMin = stats.channels[3]?.min ?? 255;
  if (alphaMin >= CUT_VISIBLE_ALPHA) return { kind: "rect", reason: "opaque" };

  const bleedMm = Math.max(0, input.bleedCm * 10);
  const { trimSized, bleed, turn } = placedArtwork(srcW, srcH, input);

  // Trace box: the footprint (a trim-size file shrunk into it as printed).
  const fw = input.footprintMm.widthMm;
  const fh = input.footprintMm.heightMm;
  if (!(fw > 1 && fh > 1)) return { kind: "rect", reason: "too_small" };
  const k = Math.min(TRACE_PX_PER_MM, CONTOUR_TRACE_MAX_PX / Math.max(fw, fh));
  const pxW = Math.max(1, Math.round(fw * k));
  const pxH = Math.max(1, Math.round(fh * k));

  const traced = await cutPixelBudget.run(srcW * srcH * (bleed ? 2 : 1) + 4 * pxW * pxH, async () => {
    let img = sharp(await placedSource(upright.data, bleed, "transparent"), SHARP_OPTS);
    // Counter-clockwise, as the sheet raster turns the artwork.
    if (turn) img = img.rotate(270);
    const { data, info } = await img
      .resize(pxW, pxH, { fit: input.artworkFit, position: "centre", background: TRANSPARENT })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const n = info.width * info.height;
    const alpha = new Uint8Array(n);
    for (let i = 0; i < n; i++) alpha[i] = data[i * info.channels + 3]!;
    // Inset by the bleed only when the art reaches into the bleed band (+ 0.5 mm): the file's
    // edge then is the bleed, the trim is inside it (#11868: a 74 mm circle → 70 mm).
    // A shape inside the trim area (a star in the middle) keeps the sticker 0.3 mm.
    const reaches = !trimSized && bleedMm > 0 && inkInEdgeBand(alpha, info.width, info.height, (bleedMm + POSTCARD_BLEED_REACH_MM) * (info.width / fw));
    const insetMm = reaches ? bleedMm : POSTCARD_CUT_INSET_MM;
    return { result: traceAlphaMask(alpha, info.width, info.height, fw, fh, { offsetMm: insetMm }), insetMm };
  });
  const { result, insetMm } = traced;
  if (!result.ok) return { kind: "rect", reason: result.reason };
  if (result.contours.cut.length === 0) return { kind: "rect", reason: "empty" };
  // The cut is (almost) the whole picture: the trim rectangle. A trim-size file's
  // picture is its shrunk rect (the generated band carries it out to the cut).
  const whole = bleed ? placedContentMm(bleed, turn, input.footprintMm, input.artworkFit) : null;
  const fullArea = whole
    ? (whole.widthMm - 2 * insetMm) * (whole.heightMm - 2 * insetMm)
    : (fw - 2 * bleedMm) * (fh - 2 * bleedMm);
  const cutArea = result.contours.cut.reduce((sum, l) => sum + Math.abs(polygonArea(l)), 0);
  if (fullArea > 0 && cutArea >= POSTCARD_CUT_RECT_SHARE * fullArea) return { kind: "rect", reason: "opaque" };
  return { kind: "traced", loops: result.contours.cut, thinPartsWidened: result.contours.thinPartsWidened, trimSizedFile: trimSized, insetMm };
}

/** Board thumbnail of one card as placed (turned and fitted like the sheet raster), WebP data URL, transparency kept. */
export async function postcardCardThumb(input: PostcardCutShapeInput, maxPx = 240): Promise<string | null> {
  try {
    if (isPdfArtwork(input.buffer) || !detectRasterKind(input.buffer, input.fileName)) return null;
    const upright = await sharp(input.buffer, SHARP_OPTS).rotate().toBuffer({ resolveWithObject: true });
    const { bleed, turn } = placedArtwork(upright.info.width, upright.info.height, input);
    const { widthMm, heightMm } = input.footprintMm;
    const k = maxPx / Math.max(widthMm, heightMm);
    let img = sharp(await placedSource(upright.data, bleed, "copy"), SHARP_OPTS);
    if (turn) img = img.rotate(270);
    const webp = await img
      .resize(Math.max(1, Math.round(widthMm * k)), Math.max(1, Math.round(heightMm * k)), {
        fit: input.artworkFit,
        position: "centre",
        background: TRANSPARENT,
      })
      .webp({ quality: 70, alphaQuality: 80 })
      .toBuffer();
    return `data:image/webp;base64,${webp.toString("base64")}`;
  } catch {
    return null;
  }
}
