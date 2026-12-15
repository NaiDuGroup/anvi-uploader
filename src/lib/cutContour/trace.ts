/**
 * Cut by the artwork's shape (Oracal «Резка по контуру» frames and
 * «Наклейки на листе»): the cut line follows the artwork's alpha channel
 * (PNG / TIFF / WebP with transparency). Shared, server-only (sharp).
 *
 * alpha ≥ 50 % → inside. Islands closer than ~1 mm are joined (a closing
 * on the distance field), holes are filled (never cut out of a sticker),
 * specks under ~2 mm² dropped. A signed Euclidean distance field
 * (Felzenszwalb) gives sub-pixel offsets: the cut is the edge moved inward
 * by `offsetMm` (negative = outward, a white border). Marching squares on
 * that field; EVERY outer loop is kept (each island its own cut), loops
 * inside another loop dropped; Ramer–Douglas–Peucker at ~0.1 mm.
 * Coordinates: mm, piece-local (artwork top-left, y down), scaled so the
 * image spans `widthMm × heightMm`.
 */
import sharp from "sharp";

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
/** Islands smaller than this are not cut (mm²). */
export const CUT_CONTOUR_MIN_ISLAND_MM2 = 2;

export interface TraceOptions {
  /** Cut line offset from the sticker edge (mm): + inward, − outward (white border). */
  offsetMm: number;
  mergeGapMm?: number;
  minIslandMm2?: number;
}

export interface TracedContours {
  /** The sticker edge (alpha 50 %, gaps closed, holes filled): one loop per island. */
  edge: TracePoint[][];
  /** The cut lines, `offsetMm` from the edge: one closed loop per island. */
  cut: TracePoint[][];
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
function fillHoles(mask: Uint8Array, w: number, h: number): void {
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

/** Remove 8-connected components smaller than `minPx` pixels. In place; returns pixels left. */
function dropSpecks(mask: Uint8Array, w: number, h: number, minPx: number): number {
  const label = new Int32Array(w * h);
  let left = 0;
  let next = 0;
  const stack: number[] = [];
  const comp: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s]) continue;
    next++;
    label[s] = next;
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
            label[j] = next;
            stack.push(j);
          }
        }
      }
    }
    if (comp.length < minPx) for (const i of comp) mask[i] = 0;
    else left += comp.length;
  }
  return left;
}

/**
 * Pure tracer on an alpha raster (`iw × ih`, one byte per pixel) spanning
 * `widthMm × heightMm`. Null + reason when there is nothing to trace.
 */
export function traceAlphaMask(
  alpha: Uint8Array,
  iw: number,
  ih: number,
  widthMm: number,
  heightMm: number,
  opts: TraceOptions,
): { ok: true; contours: TracedContours } | { ok: false; reason: TraceFallbackReason } {
  const sx = widthMm / iw;
  const sy = heightMm / ih;
  const pxPerMm = 1 / Math.min(sx, sy);
  const mergeGapMm = Math.max(0, opts.mergeGapMm ?? CUT_CONTOUR_MERGE_GAP_MM);
  const minIslandMm2 = Math.max(0, opts.minIslandMm2 ?? CUT_CONTOUR_MIN_ISLAND_MM2);
  const offsetPx = opts.offsetMm * pxPerMm;
  const closeR = (mergeGapMm / 2) * pxPerMm;
  // Room for an outward cut line and for the closing to work at the border.
  const pad = Math.ceil(Math.max(0, -offsetPx) + closeR) + 3;
  const w = iw + 2 * pad;
  const h = ih + 2 * pad;
  let mask = new Uint8Array(w * h);
  let count = 0;
  for (let y = 0; y < ih; y++) {
    for (let x = 0; x < iw; x++) {
      if (alpha[y * iw + x]! >= 128) {
        mask[(y + pad) * w + x + pad] = 1;
        count++;
      }
    }
  }
  if (count === 0) return { ok: false, reason: "empty" };
  if (count === iw * ih) return { ok: false, reason: "opaque" };

  // Closing (dilate, then erode by the same radius): islands closer than the gap join.
  if (closeR >= 0.5) {
    const g = signedDistanceField(mask, w, h);
    const dil = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) dil[i] = g[i]! > -closeR ? 1 : 0;
    const g2 = signedDistanceField(dil, w, h);
    const closed = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) closed[i] = mask[i] || g2[i]! > closeR ? 1 : 0;
    mask = closed;
  }
  fillHoles(mask, w, h);
  const minPx = minIslandMm2 / (sx * sy);
  if (dropSpecks(mask, w, h, minPx) === 0) return { ok: false, reason: "too_small" };

  const field = signedDistanceField(mask, w, h);
  const toMm = (p: TracePoint): TracePoint => ({ x: (p.x - pad + 0.5) * sx, y: (p.y - pad + 0.5) * sy });
  const outerLoops = (level: number, minAreaMm2: number): TracePoint[][] => {
    const loops = marchingSquares(field, w, h, level)
      .map((l) => l.map(toMm))
      .map((l) => ({ l, a: Math.abs(polygonArea(l)) }))
      .filter((x) => x.a >= minAreaMm2)
      .sort((a, b) => b.a - a.a);
    const kept: TracePoint[][] = [];
    for (const { l } of loops) {
      // A loop inside a bigger one is a hole (an outward line can enclose one): never cut it.
      if (kept.some((k) => pointInPolygon(l[0]!, k))) continue;
      kept.push(l);
    }
    return kept.map((l) => simplifyClosed(l, CONTOUR_TRACE_RDP_MM));
  };
  const edge = outerLoops(0, minIslandMm2 / 4);
  const cut = outerLoops(offsetPx, Math.min(minIslandMm2 / 4, 0.25));
  if (edge.length === 0 || cut.length === 0) return { ok: false, reason: "too_small" };
  return { ok: true, contours: { edge, cut } };
}

/**
 * Trace a raster's alpha: edge and cut lines (mm, piece-local). Fallback
 * reason when the file has no transparency, is fully opaque, or empty.
 */
export async function traceArtworkContours(
  buffer: Buffer | Uint8Array,
  widthMm: number,
  heightMm: number,
  opts: TraceOptions,
): Promise<{ ok: true; contours: TracedContours } | { ok: false; reason: TraceFallbackReason }> {
  const meta = await sharp(buffer, { limitInputPixels: false, failOn: "none" }).metadata();
  if (!meta.hasAlpha) return { ok: false, reason: "no_alpha" };
  const { data, info } = await sharp(buffer, { limitInputPixels: false, failOn: "none" })
    .rotate()
    .resize(CONTOUR_TRACE_MAX_PX, CONTOUR_TRACE_MAX_PX, { fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .extractChannel(3)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return traceAlphaMask(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), info.width, info.height, widthMm, heightMm, opts);
}
