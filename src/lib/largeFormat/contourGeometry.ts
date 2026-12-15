/**
 * Cut contours as vector paths (mm, piece-local: origin at the artwork's
 * top-left corner, y down). Pure — shared by the cut-frame PDFs and the board
 * preview. Analytic rectangle / rounded rectangle here; the alpha tracer
 * (sharp) lives in `@/lib/cutContour/trace.ts`.
 */
import { lfContourCutGeometry, lfContourCutMaxInsetMm } from "./lfContourCut";
import type { LfContourCutInput } from "./lfContourCutTypes";

export type PathOp =
  | { op: "M"; x: number; y: number }
  | { op: "L"; x: number; y: number }
  | { op: "C"; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { op: "Z" };

/** Circle-arc bezier constant (quarter circle). */
export const BEZIER_K = 0.5523;

/** Rectangle l,t → r,b with corner radius (0 = sharp corners), clockwise from the top edge. */
export function roundedRectPath(l: number, t: number, r: number, b: number, radius: number): PathOp[] {
  const rad = Math.max(0, Math.min(radius, (r - l) / 2, (b - t) / 2));
  if (rad <= 1e-9) {
    return [
      { op: "M", x: l, y: t },
      { op: "L", x: r, y: t },
      { op: "L", x: r, y: b },
      { op: "L", x: l, y: b },
      { op: "Z" },
    ];
  }
  const k = BEZIER_K * rad;
  return [
    { op: "M", x: l + rad, y: t },
    { op: "L", x: r - rad, y: t },
    { op: "C", x1: r - rad + k, y1: t, x2: r, y2: t + rad - k, x: r, y: t + rad },
    { op: "L", x: r, y: b - rad },
    { op: "C", x1: r, y1: b - rad + k, x2: r - rad + k, y2: b, x: r - rad, y: b },
    { op: "L", x: l + rad, y: b },
    { op: "C", x1: l + rad - k, y1: b, x2: l, y2: b - rad + k, x: l, y: b - rad },
    { op: "L", x: l, y: t + rad },
    { op: "C", x1: l, y1: t + rad - k, x2: l + rad - k, y2: t, x: l + rad, y: t },
    { op: "Z" },
  ];
}

/** Ellipse inscribed in l,t → r,b (a circle when square), four beziers clockwise from the right. */
export function ellipsePath(l: number, t: number, r: number, b: number): PathOp[] {
  const cx = (l + r) / 2;
  const cy = (t + b) / 2;
  const rx = Math.max(0, (r - l) / 2);
  const ry = Math.max(0, (b - t) / 2);
  const kx = BEZIER_K * rx;
  const ky = BEZIER_K * ry;
  return [
    { op: "M", x: cx + rx, y: cy },
    { op: "C", x1: cx + rx, y1: cy + ky, x2: cx + kx, y2: cy + ry, x: cx, y: cy + ry },
    { op: "C", x1: cx - kx, y1: cy + ry, x2: cx - rx, y2: cy + ky, x: cx - rx, y: cy },
    { op: "C", x1: cx - rx, y1: cy - ky, x2: cx - kx, y2: cy - ry, x: cx, y: cy - ry },
    { op: "C", x1: cx + kx, y1: cy - ry, x2: cx + rx, y2: cy - ky, x: cx + rx, y: cy },
    { op: "Z" },
  ];
}

/**
 * Analytic contour of a `widthMm × heightMm` piece: the sticker edge
 * (`level: "edge"`, for the optional black outline) or the cut line inset by
 * `insetMm` with radius − inset (`level: "cut"`). A traced shape without a
 * trace falls back to the rectangle.
 */
export function analyticContourPath(
  widthMm: number,
  heightMm: number,
  input: Pick<LfContourCutInput, "shape" | "radiusMm" | "insetMm">,
  level: "edge" | "cut",
): PathOp[] {
  const g = lfContourCutGeometry(input);
  // Never inverted: the inset is capped so the cut shape keeps ≥ 1 mm (lines are
  // validated on save; this guards old lines). The radius is clamped to half the
  // inset shape in `roundedRectPath`.
  const d = level === "cut" ? Math.min(g.insetMm, lfContourCutMaxInsetMm(widthMm, heightMm)) : 0;
  const radius = g.shape === "rounded" ? Math.max(0, g.radiusMm - d) : 0;
  return roundedRectPath(d, d, widthMm - d, heightMm - d, radius);
}

/** Closed polygon (mm) as path ops. */
export function polygonPath(points: ReadonlyArray<{ x: number; y: number }>): PathOp[] {
  if (points.length < 3) return [];
  const ops: PathOp[] = [{ op: "M", x: points[0]!.x, y: points[0]!.y }];
  for (let i = 1; i < points.length; i++) ops.push({ op: "L", x: points[i]!.x, y: points[i]!.y });
  ops.push({ op: "Z" });
  return ops;
}

/**
 * Map a piece-local path onto the page: `rotated` = artwork turned 90°
 * clockwise (its width runs down the page), the slot's top-left at x0,y0.
 * Artwork (u, v) → page (x0 + H − v, y0 + u) when rotated, (x0 + u, y0 + v) otherwise.
 */
export function placePath(
  ops: readonly PathOp[],
  place: { xMm: number; yMm: number; rotated: boolean; artworkHeightMm: number },
): PathOp[] {
  const tr = (u: number, v: number): [number, number] =>
    place.rotated ? [place.xMm + place.artworkHeightMm - v, place.yMm + u] : [place.xMm + u, place.yMm + v];
  return ops.map((o) => {
    if (o.op === "Z") return o;
    if (o.op === "C") {
      const [x1, y1] = tr(o.x1, o.y1);
      const [x2, y2] = tr(o.x2, o.y2);
      const [x, y] = tr(o.x, o.y);
      return { op: "C", x1, y1, x2, y2, x, y };
    }
    const [x, y] = tr(o.x, o.y);
    return { op: o.op, x, y };
  });
}

/** SVG `d` of a path (mm units). */
export function pathToSvgD(ops: readonly PathOp[]): string {
  const f = (n: number) => String(Math.round(n * 100) / 100);
  return ops
    .map((o) =>
      o.op === "Z"
        ? "Z"
        : o.op === "C"
          ? `C${f(o.x1)} ${f(o.y1)} ${f(o.x2)} ${f(o.y2)} ${f(o.x)} ${f(o.y)}`
          : `${o.op}${f(o.x)} ${f(o.y)}`,
    )
    .join("");
}

/** Length (mm) of a path; beziers by 16-segment sampling. */
export function pathLengthMm(ops: readonly PathOp[]): number {
  let len = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  for (const o of ops) {
    if (o.op === "M") {
      cx = sx = o.x;
      cy = sy = o.y;
    } else if (o.op === "L") {
      len += Math.hypot(o.x - cx, o.y - cy);
      cx = o.x;
      cy = o.y;
    } else if (o.op === "C") {
      let px = cx;
      let py = cy;
      for (let i = 1; i <= 16; i++) {
        const t = i / 16;
        const m = 1 - t;
        const x = m * m * m * cx + 3 * m * m * t * o.x1 + 3 * m * t * t * o.x2 + t * t * t * o.x;
        const y = m * m * m * cy + 3 * m * m * t * o.y1 + 3 * m * t * t * o.y2 + t * t * t * o.y;
        len += Math.hypot(x - px, y - py);
        px = x;
        py = y;
      }
      cx = o.x;
      cy = o.y;
    } else {
      len += Math.hypot(sx - cx, sy - cy);
      cx = sx;
      cy = sy;
    }
  }
  return len;
}
