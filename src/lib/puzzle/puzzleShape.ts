/**
 * Shapes of the photo puzzles (pure, client-safe). The print file is always the
 * card's rectangle (blank + bleed); a shaped puzzle (the 24 × 20 cm heart) is
 * cut out of it, so colour beyond its edge does not come out. The shape is a
 * preview mask only: the editor shows the cut line and dims what is cut off,
 * the drawn puzzle shows the heart alone.
 *
 * One heart for everything: the PROMO STOCK blank SB-PZ20-24HRT (240 × 200 mm,
 * lying), described in its box from 0 to 1 — the tip at the bottom middle, the
 * dip between the lobes at the top middle. Drawn into any box, it is stretched
 * with it. The curve is fitted to the supplier's photo of the blank (within
 * about 1 mm, 2026-12-17): broad round lobes, widest at 42 % of the height, a
 * V-shaped dip 24 mm deep and a blunt, rounded tip — not the pointed heart of a
 * drawing.
 */

/** Shaped puzzles; a puzzle without a shape is a rectangle. */
export const PUZZLE_SHAPES = ["heart"] as const;
export type PuzzleShape = (typeof PUZZLE_SHAPES)[number];

export function isPuzzleShape(v: unknown): v is PuzzleShape {
  return typeof v === "string" && (PUZZLE_SHAPES as readonly string[]).includes(v);
}

type Pt = readonly [number, number];
/** One cubic piece: two control points and the end (the start is the end of the one before). */
type Cubic = readonly [Pt, Pt, Pt];

/** Where the outline starts: the tip of the heart. */
export const HEART_START: Pt = [0.5, 1];
/** The dip between the lobes (top middle). */
export const HEART_DIP_Y = 0.121;

/**
 * The heart from its tip, round the left lobe, the dip and the right lobe, back
 * to the tip (clockwise on a screen, y down). Every control point is inside the
 * box, so the whole outline is; it touches all four sides.
 */
export const HEART_CUBICS: readonly Cubic[] = [
  // Left side up to the widest point: it leaves the blunt tip almost level (13°).
  [[0.155, 0.92], [0, 0.609], [0, 0.417]],
  // Over the broad left lobe to its top.
  [[0, 0.199], [0.128, 0], [0.289, 0]],
  // Down into the dip, which it meets at about 52° (a V, not a round notch).
  [[0.333, 0], [0.45, 0.046], [0.5, HEART_DIP_Y]],
  // The right half, mirrored.
  [[0.55, 0.046], [0.667, 0], [0.711, 0]],
  [[0.872, 0], [1, 0.199], [1, 0.417]],
  [[1, 0.609], [0.845, 0.92], HEART_START],
];

/** The drawing calls a heart needs: a 2D canvas or a Konva context. */
export interface PathSink {
  moveTo(x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  closePath(): void;
}

/** Adds the heart filling the box (x, y, w × h) to the current path (no `beginPath`). */
export function traceHeart(ctx: PathSink, x: number, y: number, w: number, h: number): void {
  const px = (p: Pt): [number, number] => [x + p[0] * w, y + p[1] * h];
  ctx.moveTo(...px(HEART_START));
  for (const [c1, c2, end] of HEART_CUBICS) ctx.bezierCurveTo(...px(c1), ...px(c2), ...px(end));
  ctx.closePath();
}

/** A shaped puzzle's outline into the box; a rectangle without a shape. */
export function tracePuzzleShape(ctx: PathSink & { rect(x: number, y: number, w: number, h: number): void }, shape: PuzzleShape | null | undefined, x: number, y: number, w: number, h: number): void {
  if (shape === "heart") traceHeart(ctx, x, y, w, h);
  else ctx.rect(x, y, w, h);
}

function cubicAt(p0: Pt, [c1, c2, p3]: Cubic, t: number): [number, number] {
  const u: number = 1 - t;
  const a: number = u * u * u;
  const b: number = 3 * u * u * t;
  const c: number = 3 * u * t * t;
  const d: number = t * t * t;
  return [a * p0[0] + b * c1[0] + c * c2[0] + d * p3[0], a * p0[1] + b * c1[1] + c * c2[1] + d * p3[1]];
}

/** The heart as a polygon in the unit box (`steps` points per curve), for tests and hit checks. */
export function heartPolygon(steps = 24): [number, number][] {
  const out: [number, number][] = [];
  let from: Pt = HEART_START;
  for (const cubic of HEART_CUBICS) {
    for (let i = 0; i < steps; i++) out.push(cubicAt(from, cubic, i / steps));
    from = cubic[2];
  }
  return out;
}

const POLYGON: [number, number][] = heartPolygon();

/** Whether the point (u, v) of the unit box is inside the heart (even–odd ray cast). */
export function insideHeart(u: number, v: number): boolean {
  let inside = false;
  for (let i = 0, j = POLYGON.length - 1; i < POLYGON.length; j = i++) {
    const [xi, yi] = POLYGON[i]!;
    const [xj, yj] = POLYGON[j]!;
    if (yi > v !== yj > v && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Share of its box the heart covers (≈ 0.77). */
export const HEART_AREA: number = (() => {
  let s = 0;
  for (let i = 0, j = POLYGON.length - 1; i < POLYGON.length; j = i++) s += POLYGON[j]![0] * POLYGON[i]![1] - POLYGON[i]![0] * POLYGON[j]![1];
  return Math.abs(s) / 2;
})();

/** Share of the blank's box the puzzle covers: 1 for a rectangle. */
export function puzzleShapeArea(shape: PuzzleShape | null | undefined): number {
  return shape === "heart" ? HEART_AREA : 1;
}

/** The heart filling the box (x, y, w × h) as an SVG path (`d`). */
export function heartSvgPath(x: number, y: number, w: number, h: number): string {
  const n = (v: number): string => String(Math.round(v * 100) / 100);
  const px = (p: Pt): string => `${n(x + p[0] * w)} ${n(y + p[1] * h)}`;
  return `M${px(HEART_START)}${HEART_CUBICS.map(([c1, c2, end]) => `C${px(c1)} ${px(c2)} ${px(end)}`).join("")}Z`;
}

/** Whether every point (x, y) lies inside the heart filling `heart`. */
export function pointsInsideHeart(points: readonly (readonly [number, number])[], heart: { x: number; y: number; w: number; h: number }): boolean {
  if (!(heart.w > 0 && heart.h > 0)) return false;
  return points.every(([x, y]) => insideHeart((x - heart.x) / heart.w, (y - heart.y) / heart.h));
}

/** The corners of a box and the middles of its sides. */
export function boxEdgePoints(box: { x: number; y: number; w: number; h: number }): [number, number][] {
  const out: [number, number][] = [];
  for (const fy of [0, 0.5, 1]) for (const fx of [0, 0.5, 1]) if (fx !== 0.5 || fy !== 0.5) out.push([box.x + box.w * fx, box.y + box.h * fy]);
  return out;
}

/** Whether the box (x, y, w × h) lies inside the heart filling `heart`: its corners and the middles of its sides. */
export function boxInsideHeart(
  box: { x: number; y: number; w: number; h: number },
  heart: { x: number; y: number; w: number; h: number },
): boolean {
  return pointsInsideHeart(boxEdgePoints(box), heart);
}
