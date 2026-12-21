/**
 * «Резка» · «Авто»: is the artwork a READY SHEET — many separate stickers the
 * client laid out himself (prod #12029.2: 12 stickers on an A5 page) — and not
 * one sticker whose design has several parts (a word, a logo with dots)?
 *
 * Yes when ALL of these hold (the wrong guess either way costs a run, so a
 * doubtful artwork keeps the old rule; the operator can always choose by hand):
 *  1. the page is ≥ 120 mm long: a sheet of stickers is A6 and up, a 100 × 90
 *     sticker with a two-line text is not;
 *  2. ≥ 6 islands with BOTH sides ≥ 12 mm (2 × 3 is the smallest real grid);
 *  3. they stand in ≥ 2 rows and ≥ 2 columns: a word in one line is one row;
 *  4. they are compact, letters are not. Compactness = the biggest circle
 *     inside ÷ the short side (holes filled): a letter is a stroke (H ≈ 0.3),
 *     a sticker is a patch. Measured on 10 two-line texts in 5 fonts, the
 *     lower quartile is 0.25–0.50 for ordinary words; #12029 has 0.58 → at
 *     least {@link READY_SHEET_COMPACT_P25};
 *  5. words of mostly round letters («OPEN DOOR», «ПРОДАЖА») pass 4, so: not
 *     when some island is a stroke AND half of the neighbours stand on one
 *     line with the same height (within 3 %) — a line of text does (0.5–1),
 *     stickers of a sheet hardly (#12029: 0.38).
 * Pure: the wizard runs it on a browser canvas.
 */
import { groupIslands, labelIslands, type Island } from "@/lib/cutContour/islandGroups";
import { CUT_CONTOUR_MERGE_GAP_MM, distanceTo, fillHoles, shapeAlpha, CUT_VISIBLE_ALPHA } from "@/lib/cutContour/trace";

export const READY_SHEET_MIN_PAGE_MM = 120;
export const READY_SHEET_MIN_STICKERS = 6;
export const READY_SHEET_MIN_SIDE_MM = 12;
export const READY_SHEET_COMPACT_P25 = 0.5;
/** Below this compactness an island is a stroke, not a patch. */
const STROKE_COMPACT = 0.55;
/** Neighbours «on one line»: tops and bottoms within this share of the height. */
const LINE_TOLERANCE = 0.03;
const LINE_SHARE = 0.5;

/** Long side of the raster a sheet is recognised on (px): a 0.8 mm gap on an A4 is still 4 px. */
export const READY_SHEET_MAX_PX = 1600;

/** Pairwise disjoint intervals at most (each shortened by 10 % at both ends: neighbours may interlock a little). */
function disjointCount(spans: ReadonlyArray<readonly [number, number]>): number {
  let n = 0;
  let end = Number.NEGATIVE_INFINITY;
  const cut = spans.map(([a, b]) => [a + 0.1 * (b - a), b - 0.1 * (b - a)] as const).sort((p, q) => p[1] - q[1]);
  for (const [a, b] of cut) {
    if (a < end) continue;
    n++;
    end = b;
  }
  return n;
}

/** Share of islands whose right-hand neighbour in the row has the same top and bottom. */
function onOneLineShare(islands: readonly Island[]): number {
  let pairs = 0;
  let same = 0;
  for (const a of islands) {
    const ha = a.y1 - a.y0 + 1;
    let next: Island | null = null;
    for (const b of islands) {
      if (b === a || b.x0 <= a.x0 || (next && b.x0 >= next.x0)) continue;
      const overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1;
      if (overlap >= 0.5 * Math.min(ha, b.y1 - b.y0 + 1)) next = b;
    }
    if (!next) continue;
    pairs++;
    const tol = LINE_TOLERANCE * Math.max(ha, next.y1 - next.y0 + 1);
    if (Math.abs(a.y0 - next.y0) <= tol && Math.abs(a.y1 - next.y1) <= tol) same++;
  }
  return pairs > 0 ? same / pairs : 0;
}

/**
 * Stickers on a ready sheet (big ones with the small islands that go with
 * them, as «Каждую наклейку отдельно» cuts them), or null when the artwork is
 * not a ready sheet. `rgba` is `w × h` px printed at `widthMm × heightMm`.
 */
export function readySheetStickers(rgba: Uint8Array, w: number, h: number, widthMm: number, heightMm: number): number | null {
  if (Math.max(widthMm, heightMm) < READY_SHEET_MIN_PAGE_MM) return null;
  const alpha = shapeAlpha(rgba, w, h);
  if (!alpha) return null;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) mask[i] = alpha[i]! >= CUT_VISIBLE_ALPHA ? 1 : 0;
  fillHoles(mask, w, h);
  const pxPerMm = 1 / Math.min(widthMm / w, heightMm / h);
  const { label, islands } = labelIslands(mask, w, h);
  const min = READY_SHEET_MIN_SIDE_MM * pxPerMm;
  const big = new Map<number, Island>();
  islands.forEach((is, i) => {
    if (is.x1 - is.x0 + 1 >= min && is.y1 - is.y0 + 1 >= min) big.set(i + 1, is);
  });
  if (big.size < READY_SHEET_MIN_STICKERS) return null;
  const stickers = [...big.values()];
  if (disjointCount(stickers.map((s) => [s.y0, s.y1])) < 2 || disjointCount(stickers.map((s) => [s.x0, s.x1])) < 2) return null;

  // Biggest circle inside each: the largest distance to a pixel outside the islands (or the page edge).
  const pw = w + 2;
  const outside = new Uint8Array(pw * (h + 2)).fill(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) outside[(y + 1) * pw + x + 1] = 0;
  const depth = distanceTo(outside, pw, h + 2);
  const radius = new Map<number, number>();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const id = label[y * w + x]!;
      if (id && big.has(id)) radius.set(id, Math.max(radius.get(id) ?? 0, depth[(y + 1) * pw + x + 1]!));
    }
  }
  const compact = [...big].map(([id, s]) => (2 * radius.get(id)! - 1) / (Math.min(s.x1 - s.x0, s.y1 - s.y0) + 1)).sort((a, b) => a - b);
  if (compact[Math.floor((compact.length - 1) / 4)]! < READY_SHEET_COMPACT_P25) return null;
  if (compact[0]! < STROKE_COMPACT && onOneLineShare(stickers) >= LINE_SHARE) return null;

  return groupIslands(mask, w, h, pxPerMm, CUT_CONTOUR_MERGE_GAP_MM).stickers;
}
