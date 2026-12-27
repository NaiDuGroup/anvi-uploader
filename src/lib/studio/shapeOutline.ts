import type { Rect, StudioShapeLayer, StudioSurface } from "./document";

/**
 * Where a text may stand among the shapes of a design: clear of a shape, or
 * wholly on it, never across its edge (a name half on a gold band). Straight
 * shapes, frames and circles count by their real outline. Pure.
 */

type P = readonly [number, number];

const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number, n: number): P[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a: number = from + ((to - from) * i) / n;
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)] as const;
  });

/** The outline as drawn (`shapePath`), turned with the layer; null for a figure (a heart, a star, an icon): its box stands for it. */
function outline(l: StudioShapeLayer): P[] | null {
  const { w, h } = l;
  let pts: P[];
  if (l.shape === "rect" || l.shape === "line") pts = [[0, 0], [w, 0], [w, h], [0, h]];
  else if (l.shape === "ellipse") pts = arc(w / 2, h / 2, w / 2, h / 2, 0, Math.PI * 2, 72);
  else if (l.shape === "triangle") pts = [[w / 2, 0], [w, h], [0, h]];
  else if (l.shape === "rounded") {
    const r: number = Math.min(w, h) * 0.2;
    const q: number = Math.PI / 2;
    pts = [...arc(w - r, r, r, r, -q, 0, 8), ...arc(w - r, h - r, r, r, 0, q, 8), ...arc(r, h - r, r, r, q, 2 * q, 8), ...arc(r, r, r, r, 2 * q, 3 * q, 8)];
  } else return null;
  const a: number = ((l.rotation ?? 0) * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return pts.map(([x, y]) => [l.x + w / 2 + (x - w / 2) * c - (y - h / 2) * s, l.y + h / 2 + (x - w / 2) * s + (y - h / 2) * c] as const);
}

/** The box a figure fills, turned or not (its circle when turned). */
function figureBox(l: StudioShapeLayer): Rect {
  if (!l.rotation) return { x: l.x, y: l.y, w: l.w, h: l.h };
  const d: number = Math.hypot(l.w, l.h);
  return { x: l.x + l.w / 2 - d / 2, y: l.y + l.h / 2 - d / 2, w: d, h: d };
}

/** The segment has a point in the box (Liang–Barsky). */
function touches([x1, y1]: P, [x2, y2]: P, r: Rect): boolean {
  let [from, to] = [0, 1];
  for (const [d, lo, hi] of [[x2 - x1, r.x - x1, r.x + r.w - x1], [y2 - y1, r.y - y1, r.y + r.h - y1]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (lo > 0 || hi < 0) return false;
      continue;
    }
    const [a, b] = d > 0 ? [lo / d, hi / d] : [hi / d, lo / d];
    from = Math.max(from, a);
    to = Math.min(to, b);
    if (from > to) return false;
  }
  return true;
}

function inside([x, y]: P, pts: readonly P[]): boolean {
  let yes = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) yes = !yes;
  }
  return yes;
}

const grown = (r: Rect, by: number): Rect => ({ x: r.x - by, y: r.y - by, w: r.w + 2 * by, h: r.h + 2 * by });
const lineOf = (l: StudioShapeLayer): number => (l.stroke ? (l.strokeMm ?? 0) : 0);
export const isSeen = (l: StudioShapeLayer): boolean => !l.hidden && (l.opacity ?? 1) > 0 && (l.shape === "art" || l.fill != null || lineOf(l) > 0);

/** The edge of the shape (its line too) runs through the box. */
export function crossesEdge(l: StudioShapeLayer, box: Rect): boolean {
  const r: Rect = grown(box, lineOf(l) / 2);
  const pts = outline(l);
  if (pts) return pts.some((p, i) => touches(p, pts[(i + 1) % pts.length]!, r));
  const b: Rect = figureBox(l);
  return r.x < b.x + b.w && b.x < r.x + r.w && r.y < b.y + b.h && b.y < r.y + r.h;
}

/** A text box here is in the way of the shape: across its edge, or on a figure that is not a ground to write on. */
export function shapeTakes(l: StudioShapeLayer, box: Rect, s: Pick<StudioSurface, "widthMm" | "heightMm">): boolean {
  if (!isSeen(l)) return false;
  if (crossesEdge(l, box)) return true;
  // A frame has nothing in it; a panel or a band the design stands on may carry the text.
  const ground: boolean = l.fill == null || l.w >= s.widthMm * 0.8 || l.h >= s.heightMm * 0.8;
  const pts = outline(l);
  return !ground && pts != null && inside([box.x + box.w / 2, box.y + box.h / 2], pts);
}
