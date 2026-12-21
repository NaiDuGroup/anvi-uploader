/**
 * Guillotine ticks of ready sticker sheets («Каждую наклейку отдельно»): the
 * client gets the whole sheet and its edges are blank, so every placed sheet
 * gets two short lines outside each corner, on the lines of its edges. Pure
 * (page mm, top-left origin).
 */
import type { LineMm, RectMm } from "@/lib/cutContour/marks";

/** Blank between a sheet's edge and its tick (mm): the ticks never touch the artwork. */
export const CORNER_TICK_OFFSET_MM = 0.5;
export const CORNER_TICK_LENGTH_MM = 4;
/** A tick cut shorter than this by a neighbour, a mark or the page edge is left out (mm). */
export const CORNER_TICK_MIN_MM = 1;

/**
 * Ticks of every placed sheet: from {@link CORNER_TICK_OFFSET_MM} outside the
 * corner, {@link CORNER_TICK_LENGTH_MM} long, shortened before another sheet
 * (same offset), a `keepOut` zone (camera marks, sheet number) or the page
 * edge. Two sheets sharing a gap share its ticks.
 */
export function cornerTicksMm(
  placements: ReadonlyArray<{ xMm: number; yMm: number; widthMm: number; heightMm: number }>,
  page: { widthMm: number; heightMm: number },
  keepOut: readonly RectMm[],
): LineMm[] {
  const sheets: RectMm[] = placements.map((p) => ({ x0: p.xMm, y0: p.yMm, x1: p.xMm + p.widthMm, y1: p.yMm + p.heightMm }));
  const o = CORNER_TICK_OFFSET_MM;
  const blocked: RectMm[] = [...sheets.map((s) => ({ x0: s.x0 - o, y0: s.y0 - o, x1: s.x1 + o, y1: s.y1 + o })), ...keepOut];
  const out = new Map<string, LineMm>();

  /** One tick at fixed `at`, running from `from` in direction `dir` along x (`horizontal`) or y. */
  const tick = (horizontal: boolean, at: number, from: number, dir: 1 | -1) => {
    const start = from + dir * o;
    const pageEnd = dir < 0 ? 0 : horizontal ? page.widthMm : page.heightMm;
    let end = dir < 0 ? Math.max(start - CORNER_TICK_LENGTH_MM, pageEnd) : Math.min(start + CORNER_TICK_LENGTH_MM, pageEnd);
    for (const b of blocked) {
      const [lo, hi, a0, a1] = horizontal ? [b.x0, b.x1, b.y0, b.y1] : [b.y0, b.y1, b.x0, b.x1];
      if (at <= a0 || at >= a1) continue;
      // The zone lies across the tick's line, ahead of its start: stop before it.
      if (dir < 0 && lo < start - 1e-6 && hi > end) end = Math.max(end, hi);
      if (dir > 0 && hi > start + 1e-6 && lo < end) end = Math.min(end, lo);
    }
    if (dir * (end - start) < CORNER_TICK_MIN_MM - 1e-6) return;
    const [p, q] = start < end ? [start, end] : [end, start];
    const line = horizontal ? { x0: p, y0: at, x1: q, y1: at } : { x0: at, y0: p, x1: at, y1: q };
    out.set([line.x0, line.y0, line.x1, line.y1].map((v) => v.toFixed(3)).join(","), line);
  };

  for (const s of sheets) {
    for (const y of [s.y0, s.y1]) {
      tick(true, y, s.x0, -1);
      tick(true, y, s.x1, 1);
    }
    for (const x of [s.x0, s.x1]) {
      tick(false, x, s.y0, -1);
      tick(false, x, s.y1, 1);
    }
  }
  return [...out.values()];
}
