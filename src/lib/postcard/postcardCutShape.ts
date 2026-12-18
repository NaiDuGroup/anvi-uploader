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
 *   at the trim size (the sheet generates its bleed) is traced at the trim
 *   with the usual 0.3 mm inset; a line without bleed too.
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
import { shouldTurnArtworkForFit } from "@/lib/businessCard/businessCardSheetPng";
import { CONTOUR_TRACE_MAX_PX, CUT_VISIBLE_ALPHA, polygonArea, traceAlphaMask, type TracePoint } from "@/lib/cutContour/trace";
import { cutPixelBudget } from "@/lib/cutContour/pixelBudget";
import { detectRasterKind, shouldRotateContentForPlacement } from "@/lib/largeFormat/rollLayoutPdfCore";
import { artworkLacksBleed, type TrimSizeCm } from "@/lib/sheetProduct/addMissingBleed";
import { isPdfArtwork } from "@/lib/sheetProduct/pdfArtworkToPng";

/** Bump when the shape output changes (in-memory + stored preview cache keys). */
export const POSTCARD_CUT_SHAPE_VERSION = 2;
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
 * size (it then gets a mirrored bleed band), and turned 90° in the slot —
 * the turn decided on the file + its band, as `buildBusinessCardSheetPngs`.
 */
export function placedArtwork(srcW: number, srcH: number, input: Pick<PostcardCutShapeInput, "placement" | "trim" | "bleedCm" | "artworkFit" | "generatesMissingBleed">): { trimSized: boolean; turn: boolean } {
  const trimSized = input.generatesMissingBleed && input.bleedCm > 0 && artworkLacksBleed(srcW, srcH, input.trim, input.bleedCm);
  let placedW = srcW;
  let placedH = srcH;
  if (trimSized) {
    const landscape = srcW >= srcH;
    const long = Math.max(input.trim.widthCm, input.trim.heightCm);
    const short = Math.min(input.trim.widthCm, input.trim.heightCm);
    placedW = srcW + 2 * Math.max(1, Math.round((srcW * input.bleedCm) / (landscape ? long : short)));
    placedH = srcH + 2 * Math.max(1, Math.round((srcH * input.bleedCm) / (landscape ? short : long)));
  }
  const slot = { tileId: "", label: "", xCm: 0, yCm: 0, ...input.placement } as Parameters<typeof shouldRotateContentForPlacement>[2];
  const turn =
    input.artworkFit === "fill"
      ? shouldRotateContentForPlacement(placedW, placedH, slot)
      : shouldTurnArtworkForFit(placedW, placedH, input.placement);
  return { trimSized, turn };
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
  const { trimSized, turn } = placedArtwork(srcW, srcH, input);

  // Trace box: the footprint, or (trim-sized file) the trim inside it.
  const fw = input.footprintMm.widthMm;
  const fh = input.footprintMm.heightMm;
  const boxW = trimSized ? fw - 2 * bleedMm : fw;
  const boxH = trimSized ? fh - 2 * bleedMm : fh;
  if (!(boxW > 1 && boxH > 1)) return { kind: "rect", reason: "too_small" };
  const k = Math.min(TRACE_PX_PER_MM, CONTOUR_TRACE_MAX_PX / Math.max(boxW, boxH));
  const pxW = Math.max(1, Math.round(boxW * k));
  const pxH = Math.max(1, Math.round(boxH * k));

  const traced = await cutPixelBudget.run(srcW * srcH + 4 * pxW * pxH, async () => {
    let img = sharp(upright.data, SHARP_OPTS);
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
    const reaches = !trimSized && bleedMm > 0 && inkInEdgeBand(alpha, info.width, info.height, (bleedMm + POSTCARD_BLEED_REACH_MM) * (info.width / boxW));
    const insetMm = reaches ? bleedMm : POSTCARD_CUT_INSET_MM;
    return { result: traceAlphaMask(alpha, info.width, info.height, boxW, boxH, { offsetMm: insetMm }), insetMm };
  });
  const { result, insetMm } = traced;
  if (!result.ok) return { kind: "rect", reason: result.reason };
  if (result.contours.cut.length === 0) return { kind: "rect", reason: "empty" };
  // The cut is (almost) the trim rectangle: the rectangle.
  const trimArea = (fw - 2 * bleedMm) * (fh - 2 * bleedMm);
  const cutArea = result.contours.cut.reduce((sum, l) => sum + Math.abs(polygonArea(l)), 0);
  if (trimArea > 0 && cutArea >= POSTCARD_CUT_RECT_SHARE * trimArea) return { kind: "rect", reason: "opaque" };
  const dx = trimSized ? bleedMm : 0;
  const loops = result.contours.cut.map((loop) => loop.map((p) => ({ x: p.x + dx, y: p.y + dx })));
  return { kind: "traced", loops, thinPartsWidened: result.contours.thinPartsWidened, trimSizedFile: trimSized, insetMm };
}

/** Board thumbnail of one card as placed (turned and fitted like the sheet raster), WebP data URL, transparency kept. */
export async function postcardCardThumb(input: PostcardCutShapeInput, maxPx = 240): Promise<string | null> {
  try {
    if (isPdfArtwork(input.buffer) || !detectRasterKind(input.buffer, input.fileName)) return null;
    const upright = await sharp(input.buffer, SHARP_OPTS).rotate().toBuffer({ resolveWithObject: true });
    const { turn } = placedArtwork(upright.info.width, upright.info.height, input);
    const { widthMm, heightMm } = input.footprintMm;
    const k = maxPx / Math.max(widthMm, heightMm);
    let img = sharp(upright.data, SHARP_OPTS);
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
