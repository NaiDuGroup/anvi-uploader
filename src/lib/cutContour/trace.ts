/**
 * Cut by the artwork's shape (Oracal «Резка по контуру» frames and
 * «Наклейки на листе»): the cut line follows the artwork's alpha channel
 * (PNG / TIFF / WebP with transparency). Shared, server-only (sharp).
 *
 * alpha ≥ 10 % (visible ink) → inside; an opaque near-white background
 * connected to the border is keyed out. Islands closer than ~1 mm are joined (a closing
 * on the distance field), holes are filled (never cut out of a sticker),
 * only invisible specks dropped. A signed Euclidean distance field
 * (Felzenszwalb) gives sub-pixel offsets: the cut is the edge moved inward
 * by `offsetMm` (negative = outward, a white border), never narrower than
 * 1 mm — thin detached parts and necks get a white border instead, thin tips
 * attached to the shape are trimmed (never a hook outside the art). Marching squares on
 * that field; EVERY outer loop is kept (each island its own cut), loops
 * inside another loop dropped; Ramer–Douglas–Peucker at ~0.1 mm.
 * `separate` («Каждую наклейку отдельно»): the same rules sticker by sticker
 * of a ready sheet, so neighbours are never joined.
 * Coordinates: mm, piece-local (artwork top-left, y down), scaled so the
 * image spans `widthMm × heightMm`.
 *
 * Pure (no sharp): the wizard runs it in the browser on a small raster to
 * count an artwork's parts («Резка: авто»). File decoding lives in `artwork.ts`.
 */

import { groupIslands, type IslandBridge } from "./islandGroups";

export interface TracePoint {
  x: number;
  y: number;
}

/** Longest side of the traced raster (px): 300 mm → 0.125 mm per px. */
export const CONTOUR_TRACE_MAX_PX = 2400;
export const CONTOUR_TRACE_RDP_MM = 0.1;

const INF = 1e20;

/** 1-D squared distance transform (Felzenszwalb & Huttenlocher). */
function edt1d(f: Float32Array, n: number, d: Float32Array, v: Int32Array, z: Float32Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    while (s <= z[k]!) {
      k--;
      s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    const dq = q - v[k]!;
    d[q] = dq * dq + f[v[k]!]!;
  }
}

/** Squared distance of every pixel to the nearest `feature` pixel. */
function edt2d(feature: Uint8Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = feature[i] ? 0 : INF;
  const n = Math.max(w, h);
  const f = new Float32Array(n);
  const d = new Float32Array(n);
  const v = new Int32Array(n);
  const z = new Float32Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = out[y * w + x]!;
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) out[y * w + x] = d[y]!;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = out[y * w + x]!;
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) out[y * w + x] = d[x]!;
  }
  return out;
}

/**
 * Signed distance (px) to the alpha edge: positive inside, ≈ 0 on the edge.
 * The mask is padded by `pad` transparent pixels so every loop closes.
 */
export function signedDistanceField(inside: Uint8Array, w: number, h: number): Float32Array {
  const outside = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) outside[i] = inside[i] ? 0 : 1;
  const dOut = edt2d(outside, w, h); // inside pixels: distance to nearest outside pixel
  const dIn = edt2d(inside, w, h);
  const g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    g[i] = inside[i] ? Math.sqrt(dOut[i]!) - 0.5 : -(Math.sqrt(dIn[i]!) - 0.5);
  }
  return g;
}

/**
 * Closed iso-lines of `field` at `level` (marching squares, linear
 * interpolation). Grid point (i, j) is pixel centre (i, j). Returns loops.
 */
export function marchingSquares(field: Float32Array, w: number, h: number, level: number): TracePoint[][] {
  // Edge ids: horizontal edge (i,j)-(i+1,j) → 2·(j·w+i); vertical (i,j)-(i,j+1) → 2·(j·w+i)+1.
  const pointOf = new Map<number, TracePoint>();
  const links = new Map<number, number[]>();
  const val = (i: number, j: number) => field[j * w + i]! - level;
  const edgePoint = (id: number): TracePoint => {
    let p = pointOf.get(id);
    if (p) return p;
    const base = id >> 1;
    const i = base % w;
    const j = (base - i) / w;
    const a = val(i, j);
    if ((id & 1) === 0) {
      const b = val(i + 1, j);
      p = { x: i + a / (a - b), y: j };
    } else {
      const b = val(i, j + 1);
      p = { x: i, y: j + a / (a - b) };
    }
    pointOf.set(id, p);
    return p;
  };
  const link = (a: number, b: number) => {
    edgePoint(a);
    edgePoint(b);
    (links.get(a) ?? links.set(a, []).get(a)!).push(b);
    (links.get(b) ?? links.set(b, []).get(b)!).push(a);
  };
  for (let j = 0; j < h - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const tl = val(i, j) > 0 ? 1 : 0;
      const tr = val(i + 1, j) > 0 ? 1 : 0;
      const br = val(i + 1, j + 1) > 0 ? 1 : 0;
      const bl = val(i, j + 1) > 0 ? 1 : 0;
      const c = (tl << 3) | (tr << 2) | (br << 1) | bl;
      if (c === 0 || c === 15) continue;
      const top = 2 * (j * w + i);
      const bottom = 2 * ((j + 1) * w + i);
      const left = 2 * (j * w + i) + 1;
      const right = 2 * (j * w + i + 1) + 1;
      switch (c) {
        case 1:
        case 14:
          link(left, bottom);
          break;
        case 2:
        case 13:
          link(bottom, right);
          break;
        case 3:
        case 12:
          link(left, right);
          break;
        case 4:
        case 11:
          link(top, right);
          break;
        case 6:
        case 9:
          link(top, bottom);
          break;
        case 7:
        case 8:
          link(left, top);
          break;
        case 5:
        case 10: {
          const centre = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4 > 0;
          // 5 = tr+bl inside, 10 = tl+br inside.
          if ((c === 5) === centre) {
            link(left, top);
            link(bottom, right);
          } else {
            link(top, right);
            link(left, bottom);
          }
          break;
        }
      }
    }
  }
  const loops: TracePoint[][] = [];
  const used = new Set<number>();
  for (const start of links.keys()) {
    if (used.has(start)) continue;
    const loop: TracePoint[] = [];
    let prev = -1;
    let cur = start;
    for (let guard = 0; guard < 10_000_000; guard++) {
      used.add(cur);
      loop.push(pointOf.get(cur)!);
      const nb = links.get(cur) ?? [];
      const next = nb.find((n) => n !== prev && !used.has(n)) ?? nb.find((n) => n !== prev);
      if (next == null || next === start) break;
      if (used.has(next)) break;
      prev = cur;
      cur = next;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

export function polygonArea(pts: readonly TracePoint[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j]!.x + pts[i]!.x) * (pts[j]!.y - pts[i]!.y);
  return a / 2;
}

/** Ramer–Douglas–Peucker on a closed polygon. */
export function simplifyClosed(pts: readonly TracePoint[], eps: number): TracePoint[] {
  if (pts.length <= 4) return [...pts];
  // Split at the two farthest-apart points so both halves are open chains.
  let far = 0;
  let farD = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i]!.x - pts[0]!.x) ** 2 + (pts[i]!.y - pts[0]!.y) ** 2;
    if (d > farD) {
      farD = d;
      far = i;
    }
  }
  const a = rdp(pts.slice(0, far + 1), eps);
  const b = rdp([...pts.slice(far), pts[0]!], eps);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function rdp(pts: readonly TracePoint[], eps: number): TracePoint[] {
  if (pts.length < 3) return [...pts];
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const A = pts[s]!;
    const B = pts[e]!;
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const len = Math.hypot(dx, dy);
    let maxD = -1;
    let idx = -1;
    for (let i = s + 1; i < e; i++) {
      const P = pts[i]!;
      const d = len < 1e-12 ? Math.hypot(P.x - A.x, P.y - A.y) : Math.abs(dy * P.x - dx * P.y + B.x * A.y - B.y * A.x) / len;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > eps && idx > 0) {
      keep[idx] = 1;
      stack.push([s, idx], [idx, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Islands closer than this are cut as one piece (mm). */
export const CUT_CONTOUR_MERGE_GAP_MM = 1;
/**
 * Visible edge: alpha ≥ 26 / 255 (≈ 10 %). Soft shadows and 30 % glows are
 * printed, so they are inside the cut; an antialiased edge pixel counts from
 * ~10 % coverage, which moves a hard edge outward by < 0.5 px (≤ 0.05 mm at
 * the trace resolution, 0.04 mm at 300 ppi) — well under the 0.3 mm inset.
 */
export const CUT_VISIBLE_ALPHA = 26;
/** No cut line is narrower than this (mm): thinner parts are cut with a white border around them. */
export const CUT_MIN_WIDTH_MM = 1;
/** White border around a thin part (mm): a 0.5 mm line → a ~1.6 mm wide cut. */
export const CUT_THIN_HALO_MM = 0.55;
/**
 * Ink farther than this beyond the inset line from the ≥ 1 mm wide cut
 * region counts as a lost thin part (mm). Smaller losses are corners
 * (a 90° corner loses 0.6 mm, a 60° one 1.1 mm) and are rounded as before.
 */
export const CUT_THIN_REACH_MM = 1;
/**
 * Ink within this many px beyond the "near" band touches the ≥ 1 mm cut region: a lost
 * part touching it in one place is a protrusion (trimmed), in two or more a neck (widened),
 * nowhere a detached part (widened).
 */
const CUT_THIN_CONTACT_BAND_PX = 2;
/** An attached protrusion is trimmed only when its sub-1 mm stretch is at most this long (mm); longer → widened. */
export const CUT_THIN_TRIM_MAX_MM = 4;
/**
 * A lost part whose ink fills less than this share of (sub-1 mm stretch × its widest width)
 * tapers to a point (a spike: ≈ 0.4–0.5); a stroke of even width fills ≈ 0.75–1.
 */
const CUT_TIP_TAPER_FILL = 0.6;
/** A widened part counts as a thin part (board note) when its sub-1 mm stretch is at least this long (mm). */
export const CUT_THIN_NOTE_LENGTH_MM = 2;
/** An island with less ink than this (mm², alpha-weighted) is invisible noise, not cut. */
export const CUT_INK_SPECK_MM2 = 0.01;
/**
 * «Каждую наклейку отдельно»: cuts of two stickers stay at least twice this
 * apart (mm). Plain edges are 0.6 mm + the gap apart anyway (0.3 mm inset
 * each); this holds back the white borders around thin parts.
 */
export const CUT_SEPARATE_CLEAR_MM = 0.2;
/** …a small island joins its sticker through the closing of this radius (mm) around it… */
const SATELLITE_CLOSE_MM = 3;
/** …at most this far from the small island (mm), at least a strap this wide (mm) between their closest points… */
const SATELLITE_REACH_MM = 2.5;
const SATELLITE_STRAP_MM = 2;
/** …and is cut around, not through: this much white outside it (mm). */
const SATELLITE_BORDER_MM = 0.5;
/** Kept for callers / tests that pass it: islands are no longer dropped by area (all printed ink is cut). */
export const CUT_CONTOUR_MIN_ISLAND_MM2 = CUT_INK_SPECK_MM2;
/** A traced shape covering this share of the image rectangle is no shape (the rectangle): fallback. */
export const CUT_FULL_FRAME_SHARE = 0.97;

export interface TraceOptions {
  /** Cut line offset from the sticker edge (mm): + inward, − outward (white border). */
  offsetMm: number;
  mergeGapMm?: number;
  /** Alpha-weighted ink (mm²) below which an island is noise. */
  minInkMm2?: number;
  /**
   * «Каждую наклейку отдельно» (a ready sheet): every big island keeps its own
   * cut, never joined to another one, small ones near it go with it (`islandGroups.ts`).
   */
  separate?: boolean;
}

export interface TracedContours {
  /** The sticker edge (visible alpha, gaps closed, holes filled): one loop per island. */
  edge: TracePoint[][];
  /** The cut lines, `offsetMm` from the edge: one closed loop per island. */
  cut: TracePoint[][];
  /** Parts thinner than {@link CUT_MIN_WIDTH_MM} are cut around with a white border. */
  thinPartsWidened: boolean;
  /** An opaque near-white background connected to the image border was keyed out. */
  backgroundRemoved: boolean;
}

/** Why a file has no traced contour (the line's analytic shape is cut instead). */
export type TraceFallbackReason = "no_alpha" | "opaque" | "empty" | "vector" | "too_small";

function pointInPolygon(pt: TracePoint, poly: readonly TracePoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Fill every outside region not connected to the border (holes → inside). In place. */
export function fillHoles(mask: Uint8Array, w: number, h: number): void {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  const push = (i: number) => {
    if (!mask[i] && !seen[i]) {
      seen[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    push(x);
    push((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    push(y * w);
    push(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) push(i - 1);
    if (x < w - 1) push(i + 1);
    if (i >= w) push(i - w);
    if (i < (h - 1) * w) push(i + w);
  }
  for (let i = 0; i < w * h; i++) if (!mask[i] && !seen[i]) mask[i] = 1;
}

/**
 * 8-connected components of `mask`; `keep(component)` decides per component.
 * Removes the others in place (or, with `out`, writes the kept ones there
 * and leaves `mask` alone). Returns the pixels kept.
 */
function filterComponents(
  mask: Uint8Array,
  w: number,
  h: number,
  keep: (pixels: readonly number[]) => boolean,
  out?: Uint8Array,
): number {
  const label = new Uint8Array(w * h);
  let left = 0;
  const stack: number[] = [];
  const comp: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s]) continue;
    label[s] = 1;
    stack.push(s);
    comp.length = 0;
    while (stack.length) {
      const i = stack.pop()!;
      comp.push(i);
      const x = i % w;
      const y = (i - x) / w;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const j = yy * w + xx;
          if (mask[j] && !label[j]) {
            label[j] = 1;
            stack.push(j);
          }
        }
      }
    }
    if (keep(comp)) {
      left += comp.length;
      if (out) for (const i of comp) out[i] = 1;
    } else if (!out) {
      for (const i of comp) mask[i] = 0;
    }
  }
  return left;
}

/** Euclidean distance (px) of every pixel to the nearest set pixel; +∞-ish (1e10) when the set is empty. */
export function distanceTo(set: Uint8Array, w: number, h: number): Float32Array {
  const d2 = edt2d(set, w, h);
  const out = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = Math.sqrt(d2[i]!);
  return out;
}

/** Biggest first; a loop inside a bigger one is a hole (an outward line can enclose one): never cut it. */
function dropNested(loops: readonly TracePoint[][]): TracePoint[][] {
  const sorted = loops.map((l) => ({ l, a: Math.abs(polygonArea(l)) })).sort((a, b) => b.a - a.a);
  const kept: TracePoint[][] = [];
  for (const { l } of sorted) if (!kept.some((k) => pointInPolygon(l[0]!, k))) kept.push(l);
  return kept;
}

/** Closed loops of `field` at 0 → mm, simplified, holes (loops inside a bigger one) dropped. */
function outerLoopsMm(
  field: Float32Array,
  w: number,
  h: number,
  toMm: (p: TracePoint) => TracePoint,
): TracePoint[][] {
  return dropNested(
    marchingSquares(field, w, h, 0)
      .map((l) => simplifyClosed(l.map(toMm), CONTOUR_TRACE_RDP_MM))
      .filter((l) => l.length >= 3)
      // Degenerate slivers only: every real island holds ink and is ≥ 1 mm wide.
      .filter((l) => Math.abs(polygonArea(l)) > 1e-3),
  );
}

export type TraceAlphaResult =
  | { ok: true; contours: TracedContours; frameShare: number }
  | { ok: false; reason: TraceFallbackReason };

/** Radii of the tracer (px) at one scale. */
interface TraceScale {
  sx: number;
  sy: number;
  pxPerMm: number;
  offsetPx: number;
  closeR: number;
  openR: number;
  haloR: number;
  minInkMm2: number;
}

function traceScale(iw: number, ih: number, widthMm: number, heightMm: number, opts: TraceOptions): TraceScale {
  const sx = widthMm / iw;
  const sy = heightMm / ih;
  const pxPerMm = 1 / Math.min(sx, sy);
  const openR = (CUT_MIN_WIDTH_MM / 2) * pxPerMm;
  return {
    sx,
    sy,
    pxPerMm,
    offsetPx: opts.offsetMm * pxPerMm,
    closeR: (Math.max(0, opts.mergeGapMm ?? CUT_CONTOUR_MERGE_GAP_MM) / 2) * pxPerMm,
    openR,
    haloR: Math.max(CUT_THIN_HALO_MM * pxPerMm, openR + 0.5),
    minInkMm2: Math.max(0, opts.minInkMm2 ?? CUT_INK_SPECK_MM2),
  };
}

/** Closing (dilate, then erode by the same radius): gaps and notches narrower than 2 × `r` are filled. */
function closeMask(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const g = signedDistanceField(mask, w, h);
  const dil = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) dil[i] = g[i]! > -r ? 1 : 0;
  const g2 = signedDistanceField(dil, w, h);
  const closed = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) closed[i] = mask[i] || g2[i]! > r ? 1 : 0;
  return closed;
}

/** Drop the islands without visible ink (alpha-weighted area under ~0.1 × 0.1 mm), in place; the pixels left. */
function dropSpecks(mask: Uint8Array, ink: Uint8Array, w: number, h: number, s: TraceScale): number {
  return filterComponents(mask, w, h, (comp) => {
    let sum = 0;
    for (const i of comp) sum += ink[i]!;
    return (sum / 255) * s.sx * s.sy >= s.minInkMm2;
  });
}

/**
 * The cut region of a sticker mask (holes filled): `field` > 0 inside the cut
 * line, `g` = signed distance to the sticker edge. See {@link traceAlphaMask}.
 */
function cutField(
  mask: Uint8Array,
  w: number,
  h: number,
  { pxPerMm, offsetPx, openR, haloR }: TraceScale,
): { g: Float32Array; field: Float32Array; realThin: boolean } {
  const g = signedDistanceField(mask, w, h);
  // Opened inset region O: the inset line, its parts narrower than 1 mm removed.
  const core = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) core[i] = g[i]! > offsetPx + openR ? 1 : 0;
  const dCore = distanceTo(core, w, h);
  // Distance to the core, sub-pixel: g is 1-Lipschitz, so (off + r) − g is a lower bound that is
  // exact along straight edges; the pixel distance (≤ ~0.7 px off) wins at corners and necks.
  // The field is then the exact inset line where it is wide, the opening where it narrows.
  const field = new Float32Array(w * h);
  const opened = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const dSub = Math.max(dCore[i]! - 0.7, offsetPx + openR - g[i]!);
    field[i] = Math.min(g[i]! - offsetPx, openR - dSub);
    opened[i] = field[i]! > 0 ? 1 : 0;
  }
  // Ink the opened region misses: near it (≤ inset + 1 px) is the inset by design; a
  // component reaching farther than CUT_THIN_REACH_MM is a thin part to keep.
  const dOpened = distanceTo(opened, w, h);
  const nearPx = Math.max(0, offsetPx) + 1;
  const farPx = Math.max(0, offsetPx) + CUT_THIN_REACH_MM * pxPerMm;
  const candidates = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) candidates[i] = mask[i] && dOpened[i]! > nearPx ? 1 : 0;
  const thin = new Uint8Array(w * h);
  // Which lost parts are widened (cut around with a white border):
  // - detached ones (no ≥ 1 mm region of their own: a lone hairline, a thin bar, a dot);
  // - necks: touching the ≥ 1 mm region in two or more places (a thin bar joining two parts).
  // A protrusion touching it in ONE place (a sharp tip, spike, serif, curl at the edge)
  // is trimmed instead: widening it would put a hook of white film outside the art
  // (#11669.5, ribbon tips). The opened region already rounds it off inside the art.
  // Flag only real thin parts (the note on the board): ink narrower than 1 mm over
  // ≥ 2 mm, or a detached part (it would be dropped).
  const noteLenPx = CUT_THIN_NOTE_LENGTH_MM * pxPerMm;
  const trimLenPx = CUT_THIN_TRIM_MAX_MM * pxPerMm;
  const contactPx = nearPx + CUT_THIN_CONTACT_BAND_PX;
  const contactSeen = new Uint8Array(w * h);
  /** 8-connected pieces of the component's band next to the opened region (stops at 2). */
  const contactPieces = (comp: readonly number[]): number => {
    let pieces = 0;
    const stack: number[] = [];
    for (const s of comp) {
      if (contactSeen[s] || dOpened[s]! > contactPx) continue;
      if (++pieces >= 2) break;
      contactSeen[s] = 1;
      stack.push(s);
      while (stack.length) {
        const i = stack.pop()!;
        const x = i % w;
        for (let dy = -w; dy <= w; dy += w) {
          for (let dx = -1; dx <= 1; dx++) {
            if ((x === 0 && dx < 0) || (x === w - 1 && dx > 0)) continue;
            const j = i + dy + dx;
            if (j < 0 || j >= w * h || contactSeen[j] || !candidates[j] || dOpened[j]! > contactPx) continue;
            contactSeen[j] = 1;
            stack.push(j);
          }
        }
      }
    }
    return pieces;
  };
  let realThin = false;
  const thinPx = filterComponents(
    candidates,
    w,
    h,
    (comp) => {
      let max = 0;
      let maxG = 0;
      let min = Number.POSITIVE_INFINITY;
      let x0 = Number.POSITIVE_INFINITY;
      let y0 = Number.POSITIVE_INFINITY;
      let x1 = -1;
      let y1 = -1;
      for (const i of comp) {
        const d = dOpened[i]!;
        if (g[i]! > maxG) maxG = g[i]!;
        if (d > max) max = d;
        if (d < min) min = d;
        if (g[i]! <= openR) {
          const x = i % w;
          const y = (i - x) / w;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      if (max <= farPx) return false;
      const detached = min > contactPx;
      const thinLen = x1 >= 0 ? Math.hypot(x1 - x0 + 1, y1 - y0 + 1) : 0;
      // Attached at one place only and short — a tip / spike / serif → trimmed (stays inside
      // the art). A sharp tapering spike (ink fills < 60 % of its length × width) is a tip up
      // to twice that length. A longer attached stroke (underline, stem, flourish) is a
      // design element: widened.
      const fill = thinLen > 0 ? comp.length / (thinLen * (2 * maxG + 1)) : 1;
      const tip = thinLen <= trimLenPx || (fill < CUT_TIP_TAPER_FILL && thinLen <= 2 * trimLenPx);
      if (!detached && tip && contactPieces(comp) < 2) return false;
      if (thinLen >= noteLenPx || detached) realThin = true;
      return true;
    },
    thin,
  );
  if (thinPx > 0) {
    const dThin = distanceTo(thin, w, h);
    for (let i = 0; i < w * h; i++) field[i] = Math.max(field[i]!, haloR - dThin[i]!);
  }
  return { g, field, realThin };
}

/**
 * Pure tracer on an alpha raster (`iw × ih`, one byte per pixel) spanning
 * `widthMm × heightMm`. Null + reason when there is nothing to trace.
 *
 * Inside = alpha ≥ {@link CUT_VISIBLE_ALPHA}; islands closer than ~1 mm
 * joined (closing), holes filled, invisible specks dropped. The cut region:
 * the edge moved inward by `offsetMm`, opened by a 0.5 mm disc (so it is
 * ≥ 1 mm wide everywhere), plus — where ink lies farther than
 * {@link CUT_THIN_REACH_MM} beyond that region and it is detached (thin bars,
 * hairlines, dots) or a neck touching the region in two places — that ink
 * grown by {@link CUT_THIN_HALO_MM}: such thin parts are cut with a white
 * border, never sliced or dropped. A protrusion touching it in one place
 * (sharp tip, spike, serif) is trimmed: the cut stays inside the art.
 */
export function traceAlphaMask(
  alpha: Uint8Array,
  iw: number,
  ih: number,
  widthMm: number,
  heightMm: number,
  opts: TraceOptions,
): TraceAlphaResult {
  if (opts.separate) return traceSeparateIslands(alpha, iw, ih, widthMm, heightMm, opts);
  const s = traceScale(iw, ih, widthMm, heightMm, opts);
  const { sx, sy, offsetPx, closeR, haloR } = s;
  // Room for an outward cut line / thin-part border and for the closing to work at the border.
  const pad = Math.ceil(Math.max(0, -offsetPx) + closeR + haloR) + 3;
  const w = iw + 2 * pad;
  const h = ih + 2 * pad;
  let mask: Uint8Array = new Uint8Array(w * h);
  const ink = new Uint8Array(w * h);
  let count = 0;
  for (let y = 0; y < ih; y++) {
    for (let x = 0; x < iw; x++) {
      const a = alpha[y * iw + x]!;
      if (a >= CUT_VISIBLE_ALPHA) {
        const i = (y + pad) * w + x + pad;
        mask[i] = 1;
        ink[i] = a;
        count++;
      }
    }
  }
  if (count === 0) return { ok: false, reason: "empty" };
  if (count === iw * ih) return { ok: false, reason: "opaque" };

  // Islands closer than the gap join.
  if (closeR >= 0.5) mask = closeMask(mask, w, h, closeR);
  fillHoles(mask, w, h);
  if (dropSpecks(mask, ink, w, h, s) === 0) return { ok: false, reason: "too_small" };

  const { g, field, realThin } = cutField(mask, w, h, s);
  const toMm = (p: TracePoint): TracePoint => ({ x: (p.x - pad + 0.5) * sx, y: (p.y - pad + 0.5) * sy });
  return tracedResult(outerLoopsMm(g, w, h, toMm), outerLoopsMm(field, w, h, toMm), realThin, widthMm, heightMm);
}

function tracedResult(
  edge: TracePoint[][],
  cut: TracePoint[][],
  thinPartsWidened: boolean,
  widthMm: number,
  heightMm: number,
): TraceAlphaResult {
  if (edge.length === 0 || cut.length === 0) return { ok: false, reason: "too_small" };
  const edgeArea = edge.reduce((s, l) => s + Math.abs(polygonArea(l)), 0);
  return {
    ok: true,
    contours: { edge, cut, thinPartsWidened, backgroundRemoved: false },
    frameShare: edgeArea / (widthMm * heightMm),
  };
}

/**
 * «Каждую наклейку отдельно»: the islands are grouped first (`islandGroups.ts`),
 * then every group is traced alone, on its own piece of the raster, by the
 * rules of {@link traceAlphaMask} — so nothing of the neighbour can be joined
 * to it — and kept on its own side of the middle between them.
 */
function traceSeparateIslands(
  alpha: Uint8Array,
  iw: number,
  ih: number,
  widthMm: number,
  heightMm: number,
  opts: TraceOptions,
): TraceAlphaResult {
  const s = traceScale(iw, ih, widthMm, heightMm, opts);
  const { sx, sy, pxPerMm, offsetPx, closeR, haloR } = s;
  const visible = new Uint8Array(iw * ih);
  let count = 0;
  for (let i = 0; i < iw * ih; i++) {
    if (alpha[i]! < CUT_VISIBLE_ALPHA) continue;
    visible[i] = 1;
    count++;
  }
  if (count === 0) return { ok: false, reason: "empty" };
  if (count === iw * ih) return { ok: false, reason: "opaque" };
  // An island inside another one's hole is part of it: never cut out of a sticker.
  fillHoles(visible, iw, ih);
  const { group, satellite, groups } = groupIslands(visible, iw, ih, pxPerMm, 2 * (closeR / pxPerMm));

  const satCloseR = SATELLITE_CLOSE_MM * pxPerMm;
  const clearPx = CUT_SEPARATE_CLEAR_MM * pxPerMm;
  const edges: TracePoint[][] = [];
  const cuts: TracePoint[][] = [];
  let thin = false;
  for (const grp of groups) {
    const pad =
      Math.ceil(
        Math.max(
          Math.max(0, -offsetPx) + closeR + haloR,
          // The closing around the small islands works outside them too.
          grp.bridges.length > 0 ? satCloseR : 0,
          // Neighbours this near are seen: white borders on both sides must keep apart.
          (2 * CUT_THIN_HALO_MM + 1) * pxPerMm,
        ),
      ) + 3;
    const ox = grp.x0 - pad;
    const oy = grp.y0 - pad;
    const w = grp.x1 - grp.x0 + 1 + 2 * pad;
    const h = grp.y1 - grp.y0 + 1 + 2 * pad;
    const own = new Uint8Array(w * h);
    const ink = new Uint8Array(w * h);
    const others = new Uint8Array(w * h);
    const small = new Uint8Array(w * h);
    let hasOthers = false;
    for (let y = Math.max(0, -oy); y < Math.min(h, ih - oy); y++) {
      for (let x = Math.max(0, -ox); x < Math.min(w, iw - ox); x++) {
        const j = (y + oy) * iw + x + ox;
        const id = group[j]!;
        if (id === 0) continue;
        const i = y * w + x;
        if (id !== grp.id) {
          others[i] = 1;
          hasOthers = true;
          continue;
        }
        own[i] = 1;
        if (alpha[j]! >= CUT_VISIBLE_ALPHA) ink[i] = alpha[j]!;
        small[i] = satellite[j]!;
      }
    }
    let mask: Uint8Array = own;
    if (grp.bridges.length > 0) {
      const local = (j: number): TracePoint => ({ x: (j % iw) - ox, y: Math.floor(j / iw) - oy });
      mask = joinSatellites(own, small, w, h, s, grp.bridges.map((b: IslandBridge) => [local(b.a), local(b.b)]));
    }
    if (closeR >= 0.5) mask = closeMask(mask, w, h, closeR);
    else if (mask === own) mask = own.slice();
    fillHoles(mask, w, h);
    if (dropSpecks(mask, ink, w, h, s) === 0) continue;

    const { g, field, realThin } = cutField(mask, w, h, s);
    if (hasOthers) {
      // (distance to the neighbour − distance to the own ink) / 2 = how far the middle line between them is.
      const gOwn = signedDistanceField(own, w, h);
      const dOthers = distanceTo(others, w, h);
      for (let i = 0; i < w * h; i++) {
        const side = (dOthers[i]! - 0.5 + gOwn[i]!) / 2;
        if (side - clearPx < field[i]!) field[i] = side - clearPx;
        if (side < g[i]!) g[i] = side;
      }
    }
    const toMm = (p: TracePoint): TracePoint => ({ x: (p.x + ox + 0.5) * sx, y: (p.y + oy + 0.5) * sy });
    edges.push(...outerLoopsMm(g, w, h, toMm));
    cuts.push(...outerLoopsMm(field, w, h, toMm));
    if (realThin) thin = true;
  }
  return tracedResult(dropNested(edges), dropNested(cuts), thin, widthMm, heightMm);
}

/**
 * The small islands of a sticker joined to it: the closing around them (soft
 * transitions instead of a thin neck), a strap between the closest points, so
 * that even a tiny dot is on the same piece, and a white border around them
 * (the inset line would cut a third off a 2 mm dot).
 */
function joinSatellites(
  own: Uint8Array,
  small: Uint8Array,
  w: number,
  h: number,
  { pxPerMm, offsetPx }: TraceScale,
  straps: ReadonlyArray<readonly [TracePoint, TracePoint]>,
): Uint8Array {
  const closed = closeMask(own, w, h, SATELLITE_CLOSE_MM * pxPerMm);
  const dSmall = distanceTo(small, w, h);
  const reach = SATELLITE_REACH_MM * pxPerMm;
  const border = Math.max(0, offsetPx) + SATELLITE_BORDER_MM * pxPerMm;
  const out = own.slice();
  for (let i = 0; i < w * h; i++) if (dSmall[i]! <= border || (closed[i] && dSmall[i]! <= reach)) out[i] = 1;
  const r = (SATELLITE_STRAP_MM / 2) * pxPerMm;
  for (const [a, b] of straps) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    for (let y = Math.max(0, Math.floor(Math.min(a.y, b.y) - r)); y <= Math.min(h - 1, Math.ceil(Math.max(a.y, b.y) + r)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(a.x, b.x) - r)); x <= Math.min(w - 1, Math.ceil(Math.max(a.x, b.x) + r)); x++) {
        const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
        if (Math.hypot(x - a.x - t * dx, y - a.y - t * dy) <= r) out[y * w + x] = 1;
      }
    }
  }
  return out;
}

/** Near-white background pixel: every channel ≥ this… */
export const BG_KEY_MIN_CHANNEL = 230;
/** …and channels within this of each other (low saturation; JPEG noise on white stays well inside). */
export const BG_KEY_MAX_SPREAD = 20;
/** Share of the outer ring that must be near-white for the border to count as a background. */
export const BG_KEY_UNIFORM_SHARE = 0.85;
/** Keying must remove at least this share of the image (else nothing to key). */
export const BG_KEY_MIN_REMOVED = 0.03;
/** …and leave at least this share as the sticker. */
export const BG_KEY_MIN_LEFT = 0.02;

/**
 * Key out an opaque near-white background: flood-fill from the image border
 * over transparent and near-white pixels (all channels ≥ 230, spread ≤ 20),
 * when ≥ 85 % of the outer ring of visible pixels is near-white. Only regions
 * connected to the border are background — inner whites stay. A coloured
 * border (full-bleed sticker, photo) is never keyed. Returns the new alpha
 * (background = 0), or null when not keyable or keying removes / leaves too little.
 */
export function keyBackground(rgba: Uint8Array, w: number, h: number): Uint8Array | null {
  const n = w * h;
  const visible = (i: number) => rgba[i * 4 + 3]! >= CUT_VISIBLE_ALPHA;
  // 1. Transparent pixels connected to the border.
  const outside = new Uint8Array(n);
  const stack: number[] = [];
  const seed = (i: number, ok: (j: number) => boolean, set: Uint8Array) => {
    if (!set[i] && ok(i)) {
      set[i] = 1;
      stack.push(i);
    }
  };
  const flood = (ok: (j: number) => boolean, set: Uint8Array) => {
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      if (x > 0) seed(i - 1, ok, set);
      if (x < w - 1) seed(i + 1, ok, set);
      if (i >= w) seed(i - w, ok, set);
      if (i < n - w) seed(i + w, ok, set);
    }
  };
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, n - w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
  const transparent = (j: number) => !visible(j);
  for (const i of border) seed(i, transparent, outside);
  flood(transparent, outside);
  // 2. The outer ring: visible pixels on the border or next to the transparent outside.
  const ring: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!visible(i)) continue;
    const x = i % w;
    const y = (i - x) / w;
    if (
      x === 0 ||
      y === 0 ||
      x === w - 1 ||
      y === h - 1 ||
      outside[i - 1] ||
      outside[i + 1] ||
      outside[i - w] ||
      outside[i + w]
    ) {
      ring.push(i);
    }
  }
  if (ring.length === 0) return null;
  // Only a near-white background is keyed: a coloured full-bleed sticker keeps its rectangle.
  const nearWhite = (i: number) => {
    const r = rgba[i * 4]!;
    const g = rgba[i * 4 + 1]!;
    const b = rgba[i * 4 + 2]!;
    return Math.min(r, g, b) >= BG_KEY_MIN_CHANNEL && Math.max(r, g, b) - Math.min(r, g, b) <= BG_KEY_MAX_SPREAD;
  };
  const step = Math.max(1, Math.floor(ring.length / 4000));
  let sampled = 0;
  let white = 0;
  for (let k = 0; k < ring.length; k += step) {
    sampled++;
    if (nearWhite(ring[k]!)) white++;
  }
  if (white / sampled < BG_KEY_UNIFORM_SHARE) return null;
  // 3. Flood from the outside / border over background-like pixels.
  const bg = new Uint8Array(n);
  const ok = (j: number) => !visible(j) || nearWhite(j);
  for (const i of border) seed(i, ok, bg);
  for (const i of ring) seed(i, ok, bg);
  flood(ok, bg);
  let removed = 0;
  let leftVisible = 0;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!visible(i)) continue;
    if (bg[i]) removed++;
    else {
      out[i] = rgba[i * 4 + 3]!;
      leftVisible++;
    }
  }
  if (removed < BG_KEY_MIN_REMOVED * n || leftVisible < BG_KEY_MIN_LEFT * n) return null;
  return out;
}

/**
 * The alpha an RGBA raster is traced by: its own when it shows a shape, else
 * (opaque, or ≈ the whole rectangle) the one with the white background keyed
 * out; null when there is no shape. The choice of {@link traceRgbaRaster}.
 */
export function shapeAlpha(rgba: Uint8Array, w: number, h: number): Uint8Array | null {
  const alpha = new Uint8Array(w * h);
  let visible = 0;
  for (let i = 0; i < w * h; i++) {
    alpha[i] = rgba[i * 4 + 3]!;
    if (alpha[i]! >= CUT_VISIBLE_ALPHA) visible++;
  }
  if (visible === 0) return null;
  return visible < CUT_FULL_FRAME_SHARE * w * h ? alpha : keyBackground(rgba, w, h);
}

/**
 * Trace an RGBA raster (`w × h`): by its alpha; when that gives no shape
 * (no transparency, opaque, or ≈ the whole rectangle) by keying out a white /
 * background ({@link keyBackground}); else the fallback reason.
 */
export function traceRgbaRaster(
  rgba: Uint8Array,
  w: number,
  h: number,
  widthMm: number,
  heightMm: number,
  opts: TraceOptions,
  hasAlpha = true,
): { ok: true; contours: TracedContours } | { ok: false; reason: TraceFallbackReason } {
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) alpha[i] = rgba[i * 4 + 3]!;
  const byAlpha = traceAlphaMask(alpha, w, h, widthMm, heightMm, opts);
  if (byAlpha.ok && byAlpha.frameShare < CUT_FULL_FRAME_SHARE) return { ok: true, contours: byAlpha.contours };
  if (!byAlpha.ok && byAlpha.reason !== "opaque") return byAlpha;
  const fallback: TraceFallbackReason = hasAlpha ? "opaque" : "no_alpha";
  const keyed = keyBackground(rgba, w, h);
  if (!keyed) return { ok: false, reason: fallback };
  const byKey = traceAlphaMask(keyed, w, h, widthMm, heightMm, opts);
  if (!byKey.ok || byKey.frameShare >= CUT_FULL_FRAME_SHARE) return { ok: false, reason: fallback };
  return { ok: true, contours: { ...byKey.contours, backgroundRemoved: true } };
}
