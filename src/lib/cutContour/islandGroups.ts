/**
 * «Каждую наклейку отдельно (готовый лист)»: which islands of an artwork are
 * stickers of their own, and which small ones belong to a sticker next to them.
 *
 * A BIG island (longest side ≥ 10 mm and ≥ 30 mm²) is always a sticker of its
 * own: two of them are never joined, however narrow the transparent gap. A
 * small one (dot, heart, ray, detached letter) within 2.5 mm of a big island
 * joins the nearest one; small ones closer than 1 mm to each other go together
 * (the «По форме» rule). Small islands with no big one near stay on their own.
 *
 * Pure (browser + server): pixels in, pixels out; millimetres only through `pxPerMm`.
 */

/** An island at least this long (mm)… */
export const SEPARATE_BIG_SIDE_MM = 10;
/** …and this large (mm²: a 15 × 1 mm stroke is not a sticker) is cut on its own. */
export const SEPARATE_BIG_AREA_MM2 = 30;
/** A small island this close (mm) to a big one is cut together with it. */
export const SEPARATE_JOIN_GAP_MM = 2.5;

/** One 8-connected island (px, inclusive box). */
export interface Island {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Pixels. */
  area: number;
}

/** 8-connected islands of a mask: `label` = island index + 1 per pixel (0 = background). */
export function labelIslands(mask: Uint8Array, w: number, h: number): { label: Int32Array; islands: Island[] } {
  const label = new Int32Array(w * h);
  const islands: Island[] = [];
  const stack: number[] = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s]) continue;
    const id = islands.length + 1;
    const is: Island = { x0: w, y0: h, x1: -1, y1: -1, area: 0 };
    label[s] = id;
    stack.push(s);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      is.area++;
      if (x < is.x0) is.x0 = x;
      if (x > is.x1) is.x1 = x;
      if (y < is.y0) is.y0 = y;
      if (y > is.y1) is.y1 = y;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
          const j = yy * w + xx;
          if (mask[j] && !label[j]) {
            label[j] = id;
            stack.push(j);
          }
        }
      }
    }
    islands.push(is);
  }
  return { label, islands };
}

/** Index of the nearest labelled pixel for every pixel (−1 when nothing is labelled): exact Euclidean, two passes. */
function nearestSource(label: Int32Array, w: number, h: number): Int32Array {
  const NONE = -1;
  // Nearest labelled row in the own column.
  const row = new Int32Array(w * h).fill(NONE);
  for (let x = 0; x < w; x++) {
    let last = NONE;
    for (let y = 0; y < h; y++) {
      if (label[y * w + x]) last = y;
      row[y * w + x] = last;
    }
    last = NONE;
    for (let y = h - 1; y >= 0; y--) {
      const i = y * w + x;
      if (label[i]) last = y;
      if (last !== NONE && (row[i] === NONE || last - y < y - row[i]!)) row[i] = last;
    }
  }
  // Lower envelope of the column distances along each row (Felzenszwalb & Huttenlocher).
  const out = new Int32Array(w * h).fill(NONE);
  const v = new Int32Array(w);
  const z = new Float64Array(w + 1);
  const f = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    let k = -1;
    for (let q = 0; q < w; q++) {
      const r = row[y * w + q]!;
      if (r === NONE) continue;
      f[q] = (y - r) * (y - r);
      let s = Number.NEGATIVE_INFINITY;
      while (k >= 0) {
        const p = v[k]!;
        s = (f[q]! + q * q - (f[p]! + p * p)) / (2 * (q - p));
        if (s > z[k]!) break;
        k--;
      }
      k++;
      v[k] = q;
      z[k] = k === 0 ? Number.NEGATIVE_INFINITY : s;
    }
    if (k < 0) continue;
    const last = k;
    k = 0;
    for (let q = 0; q < w; q++) {
      while (k < last && z[k + 1]! < q) k++;
      out[y * w + q] = row[y * w + v[k]!]! * w + v[k]!;
    }
  }
  return out;
}

/** The closest points (px indices) of two islands that are cut as one. */
export interface IslandBridge {
  a: number;
  b: number;
}

export interface IslandGroup {
  /** Its number in {@link IslandGroups.group}. */
  id: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** False for the one group of small islands with no big island near (each cut by the «По форме» rule). */
  big: boolean;
  /** Joins of its small islands (empty when it is one island). */
  bridges: IslandBridge[];
}

export interface IslandGroups {
  /** Group number of every pixel, 0 = background. */
  group: Int32Array;
  /** 1 on the small islands that joined a big one. */
  satellite: Uint8Array;
  groups: IslandGroup[];
  /** Separate stickers: the big ones plus the small islands (clusters) left on their own. */
  stickers: number;
}

/** Group the islands of `mask` (holes already filled) — see the module note. */
export function groupIslands(mask: Uint8Array, w: number, h: number, pxPerMm: number, smallMergeGapMm: number): IslandGroups {
  const { label, islands } = labelIslands(mask, w, h);
  const n = islands.length;
  const isBig = islands.map(
    (is) =>
      Math.max(is.x1 - is.x0, is.y1 - is.y0) + 1 >= SEPARATE_BIG_SIDE_MM * pxPerMm &&
      is.area >= SEPARATE_BIG_AREA_MM2 * pxPerMm * pxPerMm,
  );

  // Gaps between neighbouring islands: where their nearest-island zones meet.
  const joinPx = SEPARATE_JOIN_GAP_MM * pxPerMm;
  const mergePx = smallMergeGapMm * pxPerMm;
  const edges = new Map<number, { p: number; q: number; gap: number; a: number; b: number }>();
  if (n > 1 && isBig.some((b) => !b)) {
    const src = nearestSource(label, w, h);
    const meet = (i: number, j: number) => {
      const a = src[i]!;
      const b = src[j]!;
      const p = label[a]! - 1;
      const q = label[b]! - 1;
      if (p === q || (isBig[p] && isBig[q])) return;
      const ax = a % w;
      const bx = b % w;
      const gap = Math.hypot(ax - bx, (a - ax) / w - (b - bx) / w) - 1;
      if (gap > (isBig[p] || isBig[q] ? joinPx : mergePx)) return;
      const key = Math.min(p, q) * n + Math.max(p, q);
      const e = edges.get(key);
      if (!e || gap < e.gap) edges.set(key, { p, q, gap, a, b });
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (x + 1 < w) meet(i, i + 1);
        if (y + 1 < h) meet(i, i + w);
      }
    }
  }

  // Nearest first; a join that would put two big islands together is skipped.
  const parent = islands.map((_, i) => i);
  const root = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const hasBig = [...isBig];
  const used: Array<{ p: number; a: number; b: number }> = [];
  for (const e of [...edges.values()].sort((s, t) => s.gap - t.gap)) {
    const p = root(e.p);
    const q = root(e.q);
    if (p === q || (hasBig[p] && hasBig[q])) continue;
    parent[q] = p;
    hasBig[p] = hasBig[p] || hasBig[q]!;
    used.push(e);
  }

  const groups: IslandGroup[] = [];
  /** By the root island; the small ones on their own share the key −1. */
  const byRoot = new Map<number, IslandGroup>();
  let stickers = 0;
  const groupOf = islands.map((is, i) => {
    const r = root(i);
    if (r === i) stickers++;
    const big = hasBig[r]!;
    const key = big ? r : -1;
    let g = byRoot.get(key);
    if (!g) {
      g = { id: groups.length + 1, x0: w, y0: h, x1: -1, y1: -1, big, bridges: [] };
      byRoot.set(key, g);
      groups.push(g);
    }
    g.x0 = Math.min(g.x0, is.x0);
    g.y0 = Math.min(g.y0, is.y0);
    g.x1 = Math.max(g.x1, is.x1);
    g.y1 = Math.max(g.y1, is.y1);
    return g;
  });
  for (const e of used) {
    const g = groupOf[e.p]!;
    if (g.big) g.bridges.push({ a: e.a, b: e.b });
  }
  const group = new Int32Array(w * h);
  const satellite = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const l = label[i]!;
    if (!l) continue;
    const g = groupOf[l - 1]!;
    group[i] = g.id;
    if (g.big && !isBig[l - 1]) satellite[i] = 1;
  }
  return { group, satellite, groups, stickers };
}
