/**
 * «Резка по контуру», shape «traced»: the cut line follows the artwork's
 * alpha channel (PNG / TIFF with transparency). Server-only (sharp).
 *
 * alpha ≥ 50 % → inside; a signed Euclidean distance field (Felzenszwalb)
 * gives sub-pixel offsets, so the contour at level `insetMm` is the edge
 * moved inward by the inset; marching squares on that field, the longest
 * loop kept (separate islands / holes are not cut), Ramer–Douglas–Peucker
 * at ~0.1 mm. Coordinates: mm, piece-local (artwork top-left, y down),
 * scaled so the image spans `widthMm × heightMm`.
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

export interface TracedContours {
  /** The sticker edge (alpha 50 %). */
  edge: TracePoint[];
  /** The cut line, `insetMm` inside the edge. */
  cut: TracePoint[];
}

/**
 * Trace the artwork's alpha: edge and cut line (mm, piece-local). Null when
 * the file has no transparency (fully opaque → use the rectangle) or no
 * opaque pixel at all.
 */
export async function traceAlphaContours(
  buffer: Buffer | Uint8Array,
  widthMm: number,
  heightMm: number,
  insetMm: number,
): Promise<TracedContours | null> {
  const img = sharp(buffer, { limitInputPixels: false, failOn: "none" }).rotate();
  const meta = await sharp(buffer, { limitInputPixels: false, failOn: "none" }).metadata();
  if (!meta.hasAlpha) return null;
  const { data, info } = await img
    .resize(CONTOUR_TRACE_MAX_PX, CONTOUR_TRACE_MAX_PX, { fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .extractChannel(3)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const iw = info.width;
  const ih = info.height;
  const pad = 2;
  const w = iw + 2 * pad;
  const h = ih + 2 * pad;
  const inside = new Uint8Array(w * h);
  let insideCount = 0;
  for (let y = 0; y < ih; y++) {
    for (let x = 0; x < iw; x++) {
      if (data[y * iw + x]! >= 128) {
        inside[(y + pad) * w + x + pad] = 1;
        insideCount++;
      }
    }
  }
  if (insideCount === 0) return null;
  if (insideCount === iw * ih) return null;
  const field = signedDistanceField(inside, w, h);
  const sx = widthMm / iw;
  const sy = heightMm / ih;
  const pxPerMm = 1 / Math.min(sx, sy);
  const toMm = (p: TracePoint): TracePoint => ({ x: (p.x - pad + 0.5) * sx, y: (p.y - pad + 0.5) * sy });
  const largest = (level: number): TracePoint[] | null => {
    const loops = marchingSquares(field, w, h, level);
    let best: TracePoint[] | null = null;
    let bestA = 0;
    for (const l of loops) {
      const a = Math.abs(polygonArea(l));
      if (a > bestA) {
        bestA = a;
        best = l;
      }
    }
    return best ? simplifyClosed(best.map(toMm), CONTOUR_TRACE_RDP_MM) : null;
  };
  const edge = largest(0);
  const cut = largest(Math.max(0, insetMm) * pxPerMm);
  if (!edge || !cut) return null;
  return { edge, cut };
}
