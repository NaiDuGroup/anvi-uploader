/**
 * «Наклейки на листе» · «Пакет файлов» of DIFFERENT sizes: footprints of
 * several sizes packed together on as few pages as possible. Generic and pure
 * (no sticker rules here): a rectangular area (the page or the A4+ half minus
 * the margins), keep-out zones nothing may overlap (CameraCut marks, the sheet
 * number), the gap between footprints and the size groups with their counts.
 * `stickerSheet.ts` turns sticker lines into this and the result back into
 * placements of the designs.
 *
 * Heuristics tried, the fewest pages win, ties → the more orderly one (the
 * operator sorts the stickers after cutting):
 *  - «rows» (shelf): rows of one size across the page, top to bottom, every
 *    row skipping the keep-out zones it crosses; a row's spare end (or the
 *    whole rest of the row when its size runs out) takes smaller sizes in
 *    sub-rows. Group orders (tallest first / largest first), orientations
 *    (densest row / lying / standing) and the first row under the top marks or
 *    not are tried;
 *  - MaxRects (best short side fit), only for packs of up to
 *    {@link MAXRECTS_MAX_PIECES} pieces: may beat the rows on odd mixes.
 * The page count depends only on the sizes and their counts (not on the
 * order of the designs), so the wizard and the server always agree.
 */

const EPS = 1e-6;

export interface PackRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PackGroup {
  /** Footprint (mm) of the group's pieces as ordered (not turned). */
  w: number;
  h: number;
  count: number;
}

export interface PackedSlot {
  /** Index into the input groups. */
  group: number;
  /** Footprint on the page (mm, top-left corner; `w × h` as placed). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Placed turned 90° (`w × h` = the group's `h × w`). */
  turned: boolean;
}

export interface PackResult {
  /** Pages (bins) with their slots, reading order. */
  bins: PackedSlot[][];
  /** Pieces of each group that fit nowhere (the size is larger than the area). */
  unplaced: number[];
  /** Which heuristic won (tests / debugging). */
  strategy: string;
}

/** MaxRects is tried only up to this many pieces (it is quadratic-ish per page). */
export const MAXRECTS_MAX_PIECES = 1500;
/** More different sizes than this: only a few row variants are tried (each scans every size). */
const MANY_SIZES = 60;

interface Orient {
  w: number;
  h: number;
  turned: boolean;
}

function orients(g: PackGroup): Orient[] {
  const own: Orient = { w: g.w, h: g.h, turned: false };
  return Math.abs(g.w - g.h) < EPS ? [own] : [own, { w: g.h, h: g.w, turned: true }];
}

/** [x0, x1] spans of the area free of keep-outs across the band y0..y1. */
function freeSpans(x0: number, x1: number, keepOut: readonly PackRect[], y0: number, y1: number): Array<[number, number]> {
  let spans: Array<[number, number]> = [[x0, x1]];
  for (const k of keepOut) {
    if (!(k.y0 < y1 - EPS && k.y1 > y0 + EPS)) continue;
    const next: Array<[number, number]> = [];
    for (const [a, b] of spans) {
      if (k.x1 <= a + EPS || k.x0 >= b - EPS) {
        next.push([a, b]);
        continue;
      }
      if (k.x0 > a + EPS) next.push([a, k.x0]);
      if (k.x1 < b - EPS) next.push([k.x1, b]);
    }
    spans = next;
  }
  return spans;
}

/** X positions of up to `max` pieces `w` wide laid left to right in the spans, `gap` apart. */
function rowPositions(spans: ReadonlyArray<[number, number]>, w: number, gap: number, max: number): number[] {
  const xs: number[] = [];
  let lastEnd = -Infinity;
  for (const [a, b] of spans) {
    let x = Math.max(a, lastEnd + gap);
    while (xs.length < max && x + w <= b + EPS) {
      xs.push(x);
      lastEnd = x + w;
      x = lastEnd + gap;
    }
    if (xs.length >= max) break;
  }
  return xs;
}

interface ShelfOptions {
  /** Group indices in the order rows are taken. */
  order: number[];
  /** Orientation each group's rows prefer. */
  pref: Orient[];
  /** First row of a page: at the top margin, or under the top keep-outs. */
  startUnderMarks: boolean;
  /** Spare row ends take other sizes always («always»), or only once the row's size has run out. */
  fill: "always" | "end";
}

/** Rows («shelves») of one size each, top to bottom; spare row ends filled with smaller sizes. */
function shelfPack(
  area: PackRect,
  keepOut: readonly PackRect[],
  gap: number,
  groups: readonly PackGroup[],
  opts: ShelfOptions,
): PackedSlot[][] {
  const left = groups.map((g) => g.count);
  const topY = (): number => {
    if (!opts.startUnderMarks) return area.y0;
    let y = area.y0;
    for (const k of keepOut) if (k.y0 <= area.y0 + EPS && k.y1 > y) y = k.y1;
    return y;
  };
  const orientsOf = groups.map((g, i) => {
    const all = orients(g);
    const p = opts.pref[i]!;
    return [p, ...all.filter((o) => o.turned !== p.turned)];
  });
  const total = left.reduce((s, n) => s + n, 0);
  const bins: PackedSlot[][] = [];
  let placedTotal = 0;
  let active: number[] = [];
  // Fill a box (x0..x1 × y0..y1) with sub-rows of the groups other than `skip` (top down).
  const fillBox = (bin: PackedSlot[], bx0: number, bx1: number, by0: number, by1: number, skip: number): void => {
    let y = by0;
    for (;;) {
      let best: { gi: number; o: Orient; xs: number[] } | null = null;
      for (const gi of active) {
        if (gi === skip || left[gi]! <= 0) continue;
        for (const o of orientsOf[gi]!) {
          if (y + o.h > by1 + EPS) continue;
          const xs = rowPositions(freeSpans(bx0, bx1, keepOut, y, y + o.h), o.w, gap, left[gi]!);
          if (xs.length > 0 && (!best || xs.length > best.xs.length)) best = { gi, o, xs };
        }
        // The first size (in order) that fits takes the sub-row.
        if (best) break;
      }
      if (!best) return;
      for (const x of best.xs) bin.push({ group: best.gi, x, y, w: best.o.w, h: best.o.h, turned: best.o.turned });
      left[best.gi]! -= best.xs.length;
      placedTotal += best.xs.length;
      y += best.o.h + gap;
    }
  };
  // Groups with pieces left, in order (pruned page by page: a scan skips the done ones).
  active = opts.order.filter((gi) => left[gi]! > 0);
  while (placedTotal < total) {
    active = active.filter((gi) => left[gi]! > 0);
    const bin: PackedSlot[] = [];
    let y = topY();
    for (;;) {
      // The first group (in order) whose row fits here takes it.
      let row: { gi: number; o: Orient; xs: number[] } | null = null;
      for (const gi of active) {
        if (left[gi]! <= 0) continue;
        for (const o of orientsOf[gi]!) {
          if (y + o.h > area.y1 + EPS) continue;
          const xs = rowPositions(freeSpans(area.x0, area.x1, keepOut, y, y + o.h), o.w, gap, left[gi]!);
          if (xs.length > 0) {
            row = { gi, o, xs };
            break;
          }
        }
        if (row) break;
      }
      if (!row) {
        // Nothing fits at this height: below the next keep-out band, if any.
        const below = keepOut.filter((k) => k.y1 > y + EPS && k.y0 < area.y1).map((k) => k.y1);
        const next = below.length > 0 ? Math.min(...below) : Infinity;
        if (next >= area.y1 - EPS) break;
        y = next;
        continue;
      }
      for (const x of row.xs) bin.push({ group: row.gi, x, y, w: row.o.w, h: row.o.h, turned: row.o.turned });
      left[row.gi]! -= row.xs.length;
      placedTotal += row.xs.length;
      const ran = left[row.gi]! <= 0;
      if (opts.fill === "always" || ran) {
        const end = row.xs[row.xs.length - 1]! + row.o.w + gap;
        if (end < area.x1 - EPS) fillBox(bin, end, area.x1, y, y + row.o.h, row.gi);
      }
      y += row.o.h + gap;
      if (y >= area.y1 - EPS) break;
    }
    if (bin.length === 0) break; // nothing left fits an empty page (guarded by the caller)
    bins.push(bin);
  }
  return bins;
}

// ─── MaxRects ────────────────────────────────────────────────────────────────

interface FreeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function contains(a: FreeRect, b: FreeRect): boolean {
  return b.x >= a.x - EPS && b.y >= a.y - EPS && b.x + b.w <= a.x + a.w + EPS && b.y + b.h <= a.y + a.h + EPS;
}

/**
 * One page as a MaxRects bin. Pieces occupy their footprint plus the gap on
 * the right / bottom («inflated»); the area is inflated by the gap too. A
 * keep-out zone [x0, x1) is reserved as [x0 + gap, x1): a piece overlaps that
 * exactly when its real footprint overlaps the zone (when the zone is thinner
 * than the gap it is reserved whole, which keeps the gap to it too).
 */
class MaxRectsBin {
  free: FreeRect[];
  slots: PackedSlot[] = [];
  /** Groups that did not fit (the bin only gets fuller). */
  failed = new Set<number>();

  constructor(area: PackRect, keepOut: readonly PackRect[], readonly gap: number) {
    this.free = [{ x: area.x0, y: area.y0, w: area.x1 - area.x0 + gap, h: area.y1 - area.y0 + gap }];
    for (const k of keepOut) {
      const x0 = k.x1 - k.x0 > gap + EPS ? k.x0 + gap : k.x0;
      const y0 = k.y1 - k.y0 > gap + EPS ? k.y0 + gap : k.y0;
      this.occupy({ x: x0, y: y0, w: k.x1 - x0, h: k.y1 - y0 });
    }
  }

  find(g: PackGroup): { x: number; y: number; o: Orient } | null {
    let best: { x: number; y: number; o: Orient; s1: number; s2: number } | null = null;
    for (const r of this.free) {
      for (const o of orients(g)) {
        const iw = o.w + this.gap;
        const ih = o.h + this.gap;
        if (iw > r.w + EPS || ih > r.h + EPS) continue;
        const s1 = Math.min(r.w - iw, r.h - ih);
        const s2 = Math.max(r.w - iw, r.h - ih);
        if (
          !best ||
          s1 < best.s1 - EPS ||
          (Math.abs(s1 - best.s1) <= EPS &&
            (s2 < best.s2 - EPS || (Math.abs(s2 - best.s2) <= EPS && (r.y < best.y - EPS || (Math.abs(r.y - best.y) <= EPS && r.x < best.x - EPS)))))
        ) {
          best = { x: r.x, y: r.y, o, s1, s2 };
        }
      }
    }
    return best;
  }

  occupy(used: FreeRect): void {
    const kept: FreeRect[] = [];
    const fresh: FreeRect[] = [];
    for (const r of this.free) {
      if (used.x >= r.x + r.w - EPS || used.x + used.w <= r.x + EPS || used.y >= r.y + r.h - EPS || used.y + used.h <= r.y + EPS) {
        kept.push(r);
        continue;
      }
      if (used.x > r.x + EPS) fresh.push({ x: r.x, y: r.y, w: used.x - r.x, h: r.h });
      if (used.x + used.w < r.x + r.w - EPS) fresh.push({ x: used.x + used.w, y: r.y, w: r.x + r.w - used.x - used.w, h: r.h });
      if (used.y > r.y + EPS) fresh.push({ x: r.x, y: r.y, w: r.w, h: used.y - r.y });
      if (used.y + used.h < r.y + r.h - EPS) fresh.push({ x: r.x, y: used.y + used.h, w: r.w, h: r.y + r.h - used.y - used.h });
    }
    // Only a fresh rect can lie inside another (no free rect was inside another before).
    const out = kept;
    fresh.forEach((f, i) => {
      if (f.w <= EPS || f.h <= EPS) return;
      if (kept.some((k) => contains(k, f))) return;
      if (fresh.some((o, j) => j !== i && contains(o, f) && !(contains(f, o) && j > i))) return;
      out.push(f);
    });
    this.free = out;
  }

  place(gi: number, pos: { x: number; y: number; o: Orient }): void {
    this.occupy({ x: pos.x, y: pos.y, w: pos.o.w + this.gap, h: pos.o.h + this.gap });
    this.slots.push({ group: gi, x: pos.x, y: pos.y, w: pos.o.w, h: pos.o.h, turned: pos.o.turned });
  }
}

function maxRectsPack(area: PackRect, keepOut: readonly PackRect[], gap: number, groups: readonly PackGroup[], order: number[]): PackedSlot[][] {
  const bins: MaxRectsBin[] = [];
  for (const gi of order) {
    const g = groups[gi]!;
    for (let n = 0; n < g.count; n++) {
      let done = false;
      for (const bin of bins) {
        if (bin.failed.has(gi)) continue;
        const pos = bin.find(g);
        if (pos) {
          bin.place(gi, pos);
          done = true;
          break;
        }
        bin.failed.add(gi);
      }
      if (done) continue;
      const bin = new MaxRectsBin(area, keepOut, gap);
      const pos = bin.find(g);
      if (!pos) break; // never fits (filtered by the caller)
      bin.place(gi, pos);
      bins.push(bin);
    }
  }
  return bins.map((b) => b.slots);
}

/** Pieces per full row of `o` across the area at height y (keep-outs ignored). */
function rowDensity(area: PackRect, gap: number, o: Orient): number {
  const perRow = Math.floor((area.x1 - area.x0 + gap + EPS) / (o.w + gap));
  return perRow / (o.h + gap);
}

/** Reading order: top to bottom, left to right. */
function readingOrder(a: PackedSlot, b: PackedSlot): number {
  return a.y - b.y > EPS ? 1 : b.y - a.y > EPS ? -1 : a.x - b.x;
}

/**
 * Pack the groups onto as few pages as possible (see the file comment).
 * Groups larger than the area in both orientations are reported in `unplaced`.
 */
export function packMixedStickers(input: {
  area: PackRect;
  keepOut: readonly PackRect[];
  gap: number;
  groups: readonly PackGroup[];
}): PackResult {
  const { area, keepOut } = input;
  const gap = Math.max(0, input.gap);
  // A group fits when one piece fits an empty page somewhere (keep-outs included).
  const unplaced = input.groups.map(() => 0);
  const groups: PackGroup[] = input.groups.map((g, i) => {
    const fits = orients(g).some((o) =>
      shelfPack(area, keepOut, gap, [{ w: o.w, h: o.h, count: 1 }], {
        order: [0],
        pref: [{ w: o.w, h: o.h, turned: false }],
        startUnderMarks: false,
        fill: "end",
      }).length > 0,
    );
    if (!fits || !(g.count > 0)) {
      unplaced[i] = Math.max(0, Math.floor(g.count));
      return { ...g, count: 0 };
    }
    return { ...g, count: Math.floor(g.count) };
  });
  const pieces = groups.reduce((s, g) => s + g.count, 0);
  if (pieces === 0) return { bins: [], unplaced, strategy: "none" };

  const idx = groups.map((_, i) => i);
  const area2 = (i: number) => groups[i]!.w * groups[i]!.h;
  const byArea = [...idx].sort((a, b) => area2(b) - area2(a) || a - b);
  const prefDense = groups.map((g) => {
    const os = orients(g);
    return os.reduce((best, o) => (rowDensity(area, gap, o) > rowDensity(area, gap, best) + EPS ? o : best), os[0]!);
  });
  const prefFlat = groups.map((g) => orients(g).reduce((best, o) => (o.h < best.h - EPS ? o : best)));
  const prefTall = groups.map((g) => orients(g).reduce((best, o) => (o.h > best.h + EPS ? o : best)));
  const byHeight = (pref: Orient[]) => [...idx].sort((a, b) => pref[b]!.h - pref[a]!.h || area2(b) - area2(a) || a - b);
  const hasTopMarks = keepOut.some((k) => k.y0 <= area.y0 + EPS && k.y1 > area.y0 + EPS);

  const candidates: Array<{ name: string; run: () => PackedSlot[][] }> = [];
  // Many different sizes (hundreds of one-off designs): fewer variants, each run scans every size.
  const many = groups.filter((g) => g.count > 0).length > MANY_SIZES;
  const fills = many ? (["always"] as const) : (["end", "always"] as const);
  const prefs = many
    ? ([["dense", prefDense], ["flat", prefFlat]] as const)
    : ([["dense", prefDense], ["flat", prefFlat], ["tall", prefTall]] as const);
  // Most orderly first: a tie keeps the earlier one.
  for (const fill of fills) {
    for (const [prefName, pref] of prefs) {
      for (const [orderName, order] of many ? ([["height", byHeight(pref)]] as const) : ([["height", byHeight(pref)], ["area", byArea]] as const)) {
        for (const startUnderMarks of hasTopMarks && !many ? [false, true] : [false]) {
          candidates.push({
            name: `rows:${fill}:${prefName}:${orderName}${startUnderMarks ? ":under" : ""}`,
            run: () => shelfPack(area, keepOut, gap, groups, { order, pref, startUnderMarks, fill }),
          });
        }
      }
    }
  }
  if (pieces <= MAXRECTS_MAX_PIECES) {
    candidates.push({ name: "maxrects:area", run: () => maxRectsPack(area, keepOut, gap, groups, byArea) });
    candidates.push({ name: "maxrects:height", run: () => maxRectsPack(area, keepOut, gap, groups, byHeight(prefDense)) });
  }

  let best: { name: string; bins: PackedSlot[][] } | null = null;
  // Fewer pages than this is impossible (the pieces' area with their gap).
  const lowerBound = Math.max(
    1,
    Math.ceil(
      groups.reduce((s, g) => s + g.count * (g.w + gap) * (g.h + gap), 0) /
        ((area.x1 - area.x0 + gap) * (area.y1 - area.y0 + gap)) -
        EPS,
    ),
  );
  for (const c of candidates) {
    const bins = c.run();
    const placed = bins.reduce((s, b) => s + b.length, 0);
    if (placed !== pieces) continue;
    if (!best || bins.length < best.bins.length) best = { name: c.name, bins };
    if (best.bins.length <= lowerBound) break;
  }
  if (!best) return { bins: [], unplaced: input.groups.map((g) => Math.max(0, Math.floor(g.count))), strategy: "none" };
  return { bins: best.bins.map((b) => [...b].sort(readingOrder)), unplaced, strategy: best.name };
}
