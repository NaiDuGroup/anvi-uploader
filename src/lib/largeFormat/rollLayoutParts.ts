/**
 * Long roll layouts → several part files (browser + server safe, no pdf-lib).
 */

import type { GroupTilePackPlacement } from "./groupTilePack";

/** One page of a layout PDF: its size and the pieces on it (top-left cm coordinates). */
export interface LayoutPdfPage {
  widthCm: number;
  heightCm: number;
  placements: readonly GroupTilePackPlacement[];
}

/**
 * A roll layout file is at most this long (cm): PDF pages stop at 200 in =
 * 508 cm, 500 keeps a safe margin. Longer layouts become several files.
 */
export const ROLL_LAYOUT_MAX_PAGE_CM = 500;

/**
 * Slices one planned roll layout into parts of at most `maxPartCm` each, as
 * equal in length as possible: N = ceil(total / max) parts (more only when no
 * split into N fits), cut only after a whole piece — never through one. Every
 * part is full roll width; pieces keep their x, size and turn, only y shifts,
 * so nothing is re-packed (frame numbers and CUT files stay valid).
 *
 * A part takes the pieces whose bottom ends inside it. A cut normally falls in
 * the gap between two rows; where pieces overlap the cut (offset columns) the
 * next part starts at its first piece's top minus half a gap, so the parts
 * together are a little longer than the layout, never shorter. A single piece
 * longer than `maxPartCm` gets a part of its own length.
 *
 * A layout up to `maxPartCm` comes back unchanged as one part.
 */
export function splitRollLayoutParts(
  placements: readonly GroupTilePackPlacement[],
  widthCm: number,
  totalAlongCm: number,
  maxPartCm: number = ROLL_LAYOUT_MAX_PAGE_CM,
  gapCm: number = 1,
): LayoutPdfPage[] {
  const EPS = 1e-6;
  if (totalAlongCm <= maxPartCm + EPS || placements.length === 0) {
    return [{ widthCm, heightCm: totalAlongCm, placements }];
  }
  const half = gapCm / 2;
  const endOf = (p: GroupTilePackPlacement) => p.yCm + p.heightCm;
  const byEnd = [...placements].sort((a, b) => endOf(a) - endOf(b) || a.yCm - b.yCm || a.xCm - b.xCm);
  // Groups of pieces ending at the same y: a part always takes whole groups.
  const groups: Array<{ end: number; minTop: number; items: GroupTilePackPlacement[] }> = [];
  for (const p of byEnd) {
    const last = groups[groups.length - 1];
    if (last && endOf(p) - last.end <= EPS) {
      last.items.push(p);
      last.minTop = Math.min(last.minTop, p.yCm);
    } else {
      groups.push({ end: endOf(p), minTop: p.yCm, items: [p] });
    }
  }
  const k = groups.length;
  // Part of groups i..j-1: from its first piece's top (or 0) to its last end (or the layout end).
  const partSpan = (i: number, j: number, minTop: number): [number, number] => {
    const start = i === 0 ? 0 : Math.max(0, minTop - half);
    const end = j === k ? Math.max(totalAlongCm, groups[k - 1]!.end) : groups[j - 1]!.end + half;
    return [start, end];
  };
  // Fewest parts first, then the most even lengths (least sum of squares).
  // Going back from j, a part only gets longer: stop once it is over max
  // (a single group is always allowed, even when longer — a long banner).
  for (let n = Math.max(2, Math.ceil(totalAlongCm / maxPartCm - EPS)); n <= k; n++) {
    const INF = Number.POSITIVE_INFINITY;
    // dp[m][j]: best cost of m parts covering groups 0..j-1.
    const dp: Float64Array[] = Array.from({ length: n + 1 }, () => new Float64Array(k + 1).fill(INF));
    const from: Int32Array[] = Array.from({ length: n + 1 }, () => new Int32Array(k + 1).fill(-1));
    dp[0]![0] = 0;
    for (let m = 1; m <= n; m++) {
      for (let j = m; j <= k - (n - m); j++) {
        let best = INF;
        let bestI = -1;
        let minTop = INF;
        for (let i = j - 1; i >= m - 1; i--) {
          minTop = Math.min(minTop, groups[i]!.minTop);
          const [s0, e0] = partSpan(i, j, minTop);
          const l = e0 - s0;
          if (l > maxPartCm + EPS && i < j - 1) break;
          const prev = dp[m - 1]![i]!;
          if (prev === INF) continue;
          const cost = prev + l * l;
          if (cost < best - EPS) {
            best = cost;
            bestI = i;
          }
        }
        dp[m]![j] = best;
        from[m]![j] = bestI;
      }
    }
    if (dp[n]![k] === INF) continue;
    const cuts: number[] = [k];
    for (let m = n, j = k; m > 0; m--) {
      j = from[m]![j]!;
      cuts.unshift(j);
    }
    const parts: LayoutPdfPage[] = [];
    for (let m = 0; m < n; m++) {
      const i = cuts[m]!;
      const j = cuts[m + 1]!;
      const items = groups.slice(i, j).flatMap((g) => g.items);
      const [start, end] = partSpan(i, j, items.reduce((min, p) => Math.min(min, p.yCm), Number.POSITIVE_INFINITY));
      // Pieces back in their plan order (top to bottom, left to right).
      items.sort((a, b) => a.yCm - b.yCm || a.xCm - b.xCm);
      parts.push({
        widthCm,
        heightCm: end - start,
        placements: items.map((p) => ({ ...p, yCm: p.yCm - start })),
      });
    }
    return parts;
  }
  // Unreachable: n = k (one group per part) is always allowed.
  return [{ widthCm, heightCm: totalAlongCm, placements }];
}

