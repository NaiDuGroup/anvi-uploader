/**
 * A shaped piece (real transparency) drawn at the finished size, for sheets
 * cut on the Purcell: the piece comes out at exactly the size it was ordered
 * (owner 2026-12-21). The file is laid 1:1 on its trim, the cut runs along its
 * visible edge, and the edge colour is carried outward by the bleed, so the
 * knife never leaves a white rim. (A rectangular file is shrunk inside the cut
 * instead, `addMissingBleed`: there the size is given by the trim rectangle.)
 *
 * One function gives the print, the cut line and the board thumbnail their
 * numbers, so they cannot drift apart. Server-only (sharp).
 */
import sharp from "sharp";
import { CONTOUR_TRACE_MAX_PX, CUT_VISIBLE_ALPHA, polygonArea, traceAlphaMask, type TracePoint } from "@/lib/cutContour/trace";
import { artworkLacksBleed, type TrimSizeCm } from "./sheetArtworkPlacement";

const SHARP_OPTS = { limitInputPixels: false, failOn: "none" } as const;
const DPI = 300;
/**
 * Ink or a cut covering this share of the trim (or more) is the trim rectangle, not a
 * shape: a stray transparent pixel, corners under ~2.7 mm.
 */
export const SHAPE_RECT_SHARE = 0.997;
/** Outermost pixels of the piece taken for anti-aliasing: their colour comes from further in. */
const EDGE_PX = 2;

export interface ShapedTrim {
  /** The file as seen on a transparent trim + bleed canvas (RGBA PNG), in the file's own orientation. */
  canvas: Buffer;
  widthPx: number;
  heightPx: number;
  /** Canvas size (mm). */
  widthMm: number;
  heightMm: number;
  /** Closed cut loops along the visible edge, canvas mm. */
  loops: TracePoint[][];
  thinPartsWidened: boolean;
}

/** `upright`: the file with its EXIF orientation applied. Null: not a shape drawn at the trim size. */
export async function shapedTrim(upright: Buffer, trim: TrimSizeCm, bleedCm: number): Promise<ShapedTrim | null> {
  const meta = await sharp(upright, SHARP_OPTS).metadata();
  const srcW = meta.width ?? 0;
  const srcH = meta.height ?? 0;
  if (!meta.hasAlpha || !artworkLacksBleed(srcW, srcH, trim, bleedCm)) return null;

  const longMm = Math.max(trim.widthCm, trim.heightCm) * 10;
  const shortMm = Math.min(trim.widthCm, trim.heightCm) * 10;
  const [wMm, hMm] = srcW >= srcH ? [longMm, shortMm] : [shortMm, longMm];
  const bleedMm = bleedCm * 10;
  const widthMm = wMm + 2 * bleedMm;
  const heightMm = hMm + 2 * bleedMm;
  const px = (mm: number): number => Math.max(1, Math.round((mm * DPI) / 25.4));
  const widthPx = px(widthMm);
  const heightPx = px(heightMm);
  const left = px(bleedMm);
  const contentW = widthPx - 2 * left;
  const contentH = heightPx - 2 * left;
  const { data, info } = await sharp(upright, SHARP_OPTS)
    .resize(contentW, contentH, { fit: "fill" })
    .toColourspace("srgb")
    .ensureAlpha()
    .extend({ top: left, bottom: left, left, right: left, background: { r: 255, g: 255, b: 255, alpha: 0 } })
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 4) return null;
  const alpha = new Uint8Array(widthPx * heightPx);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3]!;
  // Judged on the ink, not only on the traced line: the tracer rounds corners and loses a few hundredths of a mm.
  let ink = 0;
  for (let i = 0; i < alpha.length; i++) if (alpha[i]! >= CUT_VISIBLE_ALPHA) ink++;
  if (ink >= SHAPE_RECT_SHARE * contentW * contentH) return null;

  // The print stays at 300 dpi; only the outline of a large piece is traced on a smaller copy.
  const k = Math.min(1, CONTOUR_TRACE_MAX_PX / Math.max(widthPx, heightPx));
  const traceW = Math.round(widthPx * k);
  const traceH = Math.round(heightPx * k);
  const outline =
    k === 1
      ? alpha
      : new Uint8Array(
          await sharp(alpha, { raw: { width: widthPx, height: heightPx, channels: 1 } })
            .resize(traceW, traceH, { fit: "fill" })
            .extractChannel(0)
            .raw()
            .toBuffer(),
        );
  const traced = traceAlphaMask(outline, traceW, traceH, widthMm, heightMm, { offsetMm: 0 });
  if (!traced.ok || traced.contours.cut.length === 0) return null;
  const loops = traced.contours.cut;
  const area = loops.reduce((sum, l) => sum + Math.abs(polygonArea(l)), 0);
  if (area >= SHAPE_RECT_SHARE * wMm * hMm) return null;
  const canvas = await sharp(data, { raw: { width: widthPx, height: heightPx, channels: 4 } }).png().toBuffer();
  return { canvas, widthPx, heightPx, widthMm, heightMm, loops, thinPartsWidened: traced.contours.thinPartsWidened };
}

/**
 * The print of a {@link shapedTrim}: the picture untouched inside the cut line,
 * its edge colour carried outward up to the bleed, white beyond.
 */
export async function shapedTrimPrint(shape: ShapedTrim, bleedCm: number): Promise<Buffer> {
  const { widthPx: w, heightPx: h } = shape;
  const sx = w / shape.widthMm;
  const sy = h / shape.heightMm;
  const d = shape.loops.map((l) => `M${l.map((p) => `${(p.x * sx).toFixed(2)} ${(p.y * sy).toFixed(2)}`).join("L")}Z`).join("");
  // The rim (EDGE_PX inside the line) is stroked black: `core` = safely inside the piece.
  const mask = (rim: string): Promise<Buffer> =>
    sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#000"/><path d="${d}" fill="#fff" ${rim}/></svg>`))
      .greyscale()
      .extractChannel(0)
      .raw()
      .toBuffer();
  const [core, rgba, flat] = await Promise.all([
    mask(`stroke="#000" stroke-width="${2 * EDGE_PX}"`),
    sharp(shape.canvas, SHARP_OPTS).ensureAlpha().raw().toBuffer(),
    sharp(shape.canvas, SHARP_OPTS).flatten({ background: "#ffffff" }).removeAlpha().raw().toBuffer(),
  ]);

  const nearest = nearestSource(core, w, h);
  const reach = bleedCm * 10 * Math.max(sx, sy) + EDGE_PX + 1;
  const out = Buffer.from(flat);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (core[i]! >= 128) continue;
      const s = nearest[i]!;
      if (s < 0) continue;
      if (Math.hypot((s % w) - x, Math.floor(s / w) - y) > reach) {
        out.fill(255, i * 3, i * 3 + 3);
        continue;
      }
      const a = rgba[i * 4 + 3]! / 255;
      for (let c = 0; c < 3; c++) out[i * 3 + c] = Math.round(rgba[i * 4 + c]! * a + flat[s * 3 + c]! * (1 - a));
    }
  }
  return sharp(out, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

/**
 * Index of the nearest pixel with `mask ≥ 128` for every pixel (two-pass
 * distance transform); −1 when there is none. Offsets to the source are kept
 * per pixel, so a sheet-size piece takes a moment, not minutes.
 */
function nearestSource(mask: Uint8Array, w: number, h: number): Int32Array {
  const FAR = 0x3fff;
  // Padded by one pixel all round: no bounds checks in the passes.
  const W = w + 2;
  const dx = new Int16Array(W * (h + 2)).fill(FAR);
  const dy = new Int16Array(W * (h + 2)).fill(FAR);
  const d2 = new Float64Array(W * (h + 2)).fill(Infinity);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]! < 128) continue;
      const p = (y + 1) * W + x + 1;
      dx[p] = 0;
      dy[p] = 0;
      d2[p] = 0;
    }
  }
  const take = (p: number, sx: number, sy: number): void => {
    const q = p + sy * W + sx;
    if (d2[q] === Infinity) return;
    const nx = dx[q]! + sx;
    const ny = dy[q]! + sy;
    const d = nx * nx + ny * ny;
    if (d < d2[p]!) {
      d2[p] = d;
      dx[p] = nx;
      dy[p] = ny;
    }
  };
  for (let y = 1; y <= h; y++) {
    for (let p = y * W + 1, end = p + w; p < end; p++) {
      if (d2[p] === 0) continue;
      take(p, -1, 0);
      take(p, -1, -1);
      take(p, 0, -1);
      take(p, 1, -1);
    }
    for (let p = y * W + w - 1; p > y * W; p--) if (d2[p] !== 0) take(p, 1, 0);
  }
  for (let y = h; y >= 1; y--) {
    for (let p = y * W + w; p > y * W; p--) {
      if (d2[p] === 0) continue;
      take(p, 1, 0);
      take(p, 1, 1);
      take(p, 0, 1);
      take(p, -1, 1);
    }
    for (let p = y * W + 2, end = y * W + w; p <= end; p++) if (d2[p] !== 0) take(p, -1, 0);
  }
  const near = new Int32Array(w * h).fill(-1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = (y + 1) * W + x + 1;
      if (d2[p] !== Infinity) near[y * w + x] = (y + dy[p]!) * w + x + dx[p]!;
    }
  }
  return near;
}
