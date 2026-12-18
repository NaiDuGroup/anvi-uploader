/**
 * «Край однотонный?» — is the edge of one artwork side a single flat colour?
 *
 * Used by the «Стык в стык» guillotine layout: cards at the trim size butted
 * together, with a band of the same colour around the block. That only looks
 * right when every card ends in one colour, so the workshop board hints it and
 * the layout paints the band in the detected colour.
 *
 * The strip looked at is the outer {@link EDGE_STRIP_MM} of the TRIM area on
 * all four edges — plus the bleed when the file carries it (the guillotine can
 * land anywhere in there). The outermost {@link EDGE_SKIP_SOURCE_PX} pixels of
 * the file are dropped first: exports often end in a hairline. The work is done
 * on a copy scaled to {@link EDGE_WORK_PX_PER_MM} px/mm, which also averages
 * JPEG noise away.
 *
 * Decision (distance = largest channel difference, 0–255, to the median colour
 * of all four strips):
 * - on every edge at most {@link EDGE_NEAR_SHARE} of the pixels may be further
 *   than {@link EDGE_NEAR_DISTANCE} (gradients, photos, a shaded background);
 * - and at most {@link EDGE_FAR_SHARE} further than {@link EDGE_FAR_DISTANCE}
 *   (text, a thin frame, a logo touching the strip);
 * - every edge's own median must be within {@link EDGE_MEDIAN_DISTANCE} of the
 *   common one (each edge flat but in another colour).
 */

import sharp from "sharp";
import { artworkLacksBleed, type TrimSizeCm } from "./addMissingBleed";
import { isPdfArtwork, pdfArtworkToPng } from "./pdfArtworkToPng";

/** Bump when the decision changes: cached verdicts are keyed by it. */
export const EDGE_FLAT_VERSION = 1;
/** Depth of the trim strip looked at, inside the cut (mm). */
export const EDGE_STRIP_MM = 3;
/** Work scale (px per mm): 3 mm = 12 px. */
export const EDGE_WORK_PX_PER_MM = 4;
/** Outermost pixels of the file ignored (export hairlines). */
export const EDGE_SKIP_SOURCE_PX = 2;
/** PDF artwork is rendered at this resolution before the work scale. */
const EDGE_PDF_DPI = 200;

export const EDGE_NEAR_DISTANCE = 10;
export const EDGE_NEAR_SHARE = 0.02;
export const EDGE_FAR_DISTANCE = 24;
export const EDGE_FAR_SHARE = 0.0025;
export const EDGE_MEDIAN_DISTANCE = 8;
/** Two designs on one side butt into each other: their colours must agree this closely. */
export const EDGE_SAME_COLOUR_DISTANCE = 12;

const SHARP_OPTS = { limitInputPixels: false, failOn: "none" } as const;
const WHITE = { r: 255, g: 255, b: 255, alpha: 1 } as const;

export type Rgb = [number, number, number];
export type EdgeName = "top" | "right" | "bottom" | "left";
export type EdgeFlatReason = "unreadable" | "edge_varies" | "edges_differ" | "designs_differ";

export interface EdgeFlatResult {
  flat: boolean;
  /** Median colour of the four strips (also when not flat); null = unreadable. */
  colour: Rgb | null;
  reason: EdgeFlatReason | null;
  /** The edge that failed first. */
  edge?: EdgeName;
  /** The file carries the bleed (else it was made at the trim size). */
  hasBleed: boolean;
}

export interface RawRgb {
  data: Uint8Array;
  width: number;
  height: number;
}

function channelMedian(hist: Uint32Array, count: number): number {
  const half = count / 2;
  let seen = 0;
  for (let v = 0; v < 256; v++) {
    seen += hist[v]!;
    if (seen >= half) return v;
  }
  return 255;
}

interface StripRect {
  edge: EdgeName;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * The decision on an RGB raster (3 channels) at work scale: `depthX` px deep
 * on the left / right edge, `depthY` on the top / bottom.
 */
export function analyseEdgeStrips(img: RawRgb, depthX: number, depthY: number): Omit<EdgeFlatResult, "hasBleed"> {
  const { data, width: w, height: h } = img;
  if (!(w > 0) || !(h > 0)) return { flat: false, colour: null, reason: "unreadable" };
  const dx = Math.max(1, Math.min(Math.ceil(w / 2), Math.round(depthX)));
  const dy = Math.max(1, Math.min(Math.ceil(h / 2), Math.round(depthY)));
  const strips: StripRect[] = [
    { edge: "top", x0: 0, y0: 0, x1: w, y1: dy },
    { edge: "right", x0: w - dx, y0: 0, x1: w, y1: h },
    { edge: "bottom", x0: 0, y0: h - dy, x1: w, y1: h },
    { edge: "left", x0: 0, y0: 0, x1: dx, y1: h },
  ];
  const inStrip = (x: number, y: number): boolean => x < dx || x >= w - dx || y < dy || y >= h - dy;

  // Common median over the union of the strips (corners once).
  const hist = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
  let count = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inStrip(x, y)) continue;
      const p = (y * w + x) * 3;
      hist[0]![data[p]!]!++;
      hist[1]![data[p + 1]!]!++;
      hist[2]![data[p + 2]!]!++;
      count++;
    }
  }
  const colour: Rgb = [channelMedian(hist[0]!, count), channelMedian(hist[1]!, count), channelMedian(hist[2]!, count)];

  for (const s of strips) {
    const eh = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    let n = 0;
    let near = 0;
    let far = 0;
    for (let y = s.y0; y < s.y1; y++) {
      for (let x = s.x0; x < s.x1; x++) {
        const p = (y * w + x) * 3;
        const r = data[p]!;
        const g = data[p + 1]!;
        const b = data[p + 2]!;
        eh[0]![r]!++;
        eh[1]![g]!++;
        eh[2]![b]!++;
        n++;
        const d = Math.max(Math.abs(r - colour[0]), Math.abs(g - colour[1]), Math.abs(b - colour[2]));
        if (d > EDGE_NEAR_DISTANCE) near++;
        if (d > EDGE_FAR_DISTANCE) far++;
      }
    }
    const own: Rgb = [channelMedian(eh[0]!, n), channelMedian(eh[1]!, n), channelMedian(eh[2]!, n)];
    if (colourDistance(own, colour) > EDGE_MEDIAN_DISTANCE) {
      return { flat: false, colour, reason: "edges_differ", edge: s.edge };
    }
    if (near > n * EDGE_NEAR_SHARE || far > n * EDGE_FAR_SHARE) {
      return { flat: false, colour, reason: "edge_varies", edge: s.edge };
    }
  }
  return { flat: true, colour, reason: null };
}

export function colourDistance(a: Rgb, b: Rgb): number {
  return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
}

/**
 * Edge verdict of one artwork side (raster or PDF) of a sheet item with this
 * trim and bleed per side. Never throws: an unreadable file is «not flat».
 */
export async function detectEdgeFlatColour(
  buffer: Buffer,
  sizes: { trim: TrimSizeCm; bleedCm: number },
): Promise<EdgeFlatResult> {
  try {
    const source = isPdfArtwork(buffer) ? await pdfArtworkToPng(buffer, EDGE_PDF_DPI) : buffer;
    const upright = await sharp(source, SHARP_OPTS).rotate().toBuffer({ resolveWithObject: true });
    const srcW = upright.info.width;
    const srcH = upright.info.height;
    if (!(srcW > 0) || !(srcH > 0)) return { flat: false, colour: null, reason: "unreadable", hasBleed: false };

    const { trim, bleedCm } = sizes;
    const hasBleed = !artworkLacksBleed(srcW, srcH, trim, bleedCm);
    const bleedMm = hasBleed ? Math.max(0, bleedCm) * 10 : 0;
    // Physical size the pixels cover, each axis matched to its side (orientation-free).
    const longMm = Math.max(trim.widthCm, trim.heightCm) * 10 + 2 * bleedMm;
    const shortMm = Math.min(trim.widthCm, trim.heightCm) * 10 + 2 * bleedMm;
    const landscape = srcW >= srcH;
    const physWmm = landscape ? longMm : shortMm;
    const physHmm = landscape ? shortMm : longMm;

    const skip = srcW > 8 * EDGE_SKIP_SOURCE_PX && srcH > 8 * EDGE_SKIP_SOURCE_PX ? EDGE_SKIP_SOURCE_PX : 0;
    const cropW = srcW - 2 * skip;
    const cropH = srcH - 2 * skip;
    const workW = Math.max(8, Math.min(cropW, Math.round(physWmm * EDGE_WORK_PX_PER_MM)));
    const workH = Math.max(8, Math.min(cropH, Math.round(physHmm * EDGE_WORK_PX_PER_MM)));
    const raw = await sharp(upright.data, SHARP_OPTS)
      .extract({ left: skip, top: skip, width: cropW, height: cropH })
      .flatten({ background: WHITE })
      .removeAlpha()
      .toColourspace("srgb")
      .resize(workW, workH, { fit: "fill", kernel: "mitchell" })
      .raw()
      .toBuffer({ resolveWithObject: true });
    // The skipped pixels are part of the outer strip: subtract them from the depth.
    const skipMmX = (skip * physWmm) / srcW;
    const skipMmY = (skip * physHmm) / srcH;
    const depthX = ((bleedMm + EDGE_STRIP_MM - skipMmX) * raw.info.width) / (physWmm - 2 * skipMmX);
    const depthY = ((bleedMm + EDGE_STRIP_MM - skipMmY) * raw.info.height) / (physHmm - 2 * skipMmY);
    const rgb = toRgb3(raw.data, raw.info.width, raw.info.height, raw.info.channels);
    return { ...analyseEdgeStrips(rgb, depthX, depthY), hasBleed };
  } catch {
    return { flat: false, colour: null, reason: "unreadable", hasBleed: false };
  }
}

function toRgb3(data: Buffer, width: number, height: number, channels: number): RawRgb {
  if (channels === 3) return { data, width, height };
  const out = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < width * height; i++, j += channels) {
    const g = data[j]!;
    out[i * 3] = g;
    out[i * 3 + 1] = channels >= 3 ? data[j + 1]! : g;
    out[i * 3 + 2] = channels >= 3 ? data[j + 2]! : g;
  }
  return { data: out, width, height };
}

/**
 * One printed side of a line: every design on it must be flat AND share one
 * colour (the cards butt into each other). The first design's colour is the
 * band colour even when not flat.
 */
export function sideEdgeVerdict(designs: readonly EdgeFlatResult[]): EdgeFlatResult {
  const first = designs[0];
  if (!first) return { flat: false, colour: null, reason: "unreadable", hasBleed: false };
  const failed = designs.find((d) => !d.flat);
  if (failed) return { ...failed, colour: first.colour ?? failed.colour };
  const differs = designs.some((d) => d.colour && first.colour && colourDistance(d.colour, first.colour) > EDGE_SAME_COLOUR_DISTANCE);
  if (differs) return { ...first, flat: false, reason: "designs_differ" };
  return first;
}

/** «#1f3a7a» */
export function rgbHex(c: Rgb): string {
  return `#${c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
}
