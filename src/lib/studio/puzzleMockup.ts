import { puzzleShapeArea, tracePuzzleShape, type PuzzleShape } from "@/lib/puzzle/puzzleShape";
import type { StudioSurfaceSpec } from "./surfaces";

/**
 * A photo puzzle drawn in 2D (Studio pictures, cart thumbnail, approval
 * preview): the print file cut to the blank (the bleed off every side), on
 * the background with a soft shadow, and the lines of its pieces over it.
 * A shaped puzzle (the heart) is drawn as that shape alone: what is outside
 * it is cut off with the cardboard. No 3D: a flat puzzle on a table is what the customer gets. Client-safe
 * (canvas only), no assets to load.
 */

/** Pieces when the format does not say (the PROMO 29 × 40,5 cm puzzle); each format names its own (`ShopOptionConfig.puzzle`). */
export const PUZZLE_PIECES = 300;

/**
 * Columns × rows of `pieces` on a blank of this size: pieces close to square.
 * A shaped puzzle has its pieces inside the shape only, so the grid over its
 * box has as many more cells as the box is larger than the shape.
 */
export function puzzleGrid(widthMm: number, heightMm: number, pieces: number = PUZZLE_PIECES, shape?: PuzzleShape | null): { cols: number; rows: number } {
  if (!(widthMm > 0 && heightMm > 0) || !(pieces > 1)) return { cols: 1, rows: 1 };
  const cells: number = pieces / puzzleShapeArea(shape);
  const cols: number = Math.max(1, Math.round(Math.sqrt((cells * widthMm) / heightMm)));
  const rows: number = Math.max(1, Math.round(cells / cols));
  return { cols, rows };
}

/** Which way a tab of the edge `i` of line `j` points: fixed, so the picture does not shimmer on every redraw. */
function tabSign(i: number, j: number, vertical: boolean): 1 | -1 {
  const n: number = Math.sin((i + 1) * 12.9898 + (j + 1) * 78.233 + (vertical ? 37.719 : 0)) * 43758.5453;
  return n - Math.floor(n) < 0.5 ? 1 : -1;
}

/** One edge of a piece from (x0, y0) to (x1, y1) with its tab on the side `sign`. */
function tabEdge(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, sign: number): void {
  const dx: number = x1 - x0;
  const dy: number = y1 - y0;
  // Normal of the edge (the tab grows along it).
  const nx: number = -dy * sign;
  const ny: number = dx * sign;
  const p = (t: number, n: number): [number, number] => [x0 + dx * t + nx * n, y0 + dy * t + ny * n];
  ctx.lineTo(...p(0.36, 0));
  ctx.bezierCurveTo(...p(0.42, 0.02), ...p(0.36, 0.2), ...p(0.5, 0.22));
  ctx.bezierCurveTo(...p(0.64, 0.2), ...p(0.58, 0.02), ...p(0.64, 0));
  ctx.lineTo(x1, y1);
}

/** The cut lines of the pieces over a blank drawn at (x, y, w × h), inside its shape. */
export function drawPuzzlePieces(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, pieces: number = PUZZLE_PIECES, shape?: PuzzleShape | null): void {
  const { cols, rows } = puzzleGrid(w, h, pieces, shape);
  const cw: number = w / cols;
  const rh: number = h / rows;
  const line: number = Math.max(0.6, Math.min(cw, rh) * 0.035);
  const path = () => {
    ctx.beginPath();
    for (let c = 1; c < cols; c++) {
      ctx.moveTo(x + c * cw, y);
      for (let r = 0; r < rows; r++) tabEdge(ctx, x + c * cw, y + r * rh, x + c * cw, y + (r + 1) * rh, tabSign(c, r, true));
    }
    for (let r = 1; r < rows; r++) {
      ctx.moveTo(x, y + r * rh);
      for (let c = 0; c < cols; c++) tabEdge(ctx, x + c * cw, y + r * rh, x + (c + 1) * cw, y + r * rh, tabSign(r, c, false));
    }
  };
  ctx.save();
  ctx.beginPath();
  tracePuzzleShape(ctx, shape, x, y, w, h);
  ctx.clip();
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  // A light edge beside a dark one: the cut reads on light and on dark photos alike.
  path();
  ctx.strokeStyle = "rgba(255,255,255,0.32)";
  ctx.lineWidth = line;
  ctx.translate(line * 0.6, line * 0.6);
  ctx.stroke();
  ctx.translate(-line * 0.6, -line * 0.6);
  path();
  ctx.strokeStyle = "rgba(20,33,61,0.28)";
  ctx.lineWidth = line;
  ctx.stroke();
  ctx.restore();
}

/** A mouse pad is the same picture in one piece: no cut lines. */
export function flatMockupSpec<T extends Pick<StudioSurfaceSpec, "pieces">>(kind: "puzzle" | "mousepad", spec: T): T {
  return kind === "mousepad" ? { ...spec, pieces: 1 } : spec;
}

/**
 * The puzzle as it comes out: `design` (the whole print file of `spec`)
 * without its bleed, `fill` of the picture, centred, shadowed, with the
 * pieces of its format; a heart cut out of it.
 */
export function drawPuzzleMockup(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  design: HTMLCanvasElement,
  spec: Pick<StudioSurfaceSpec, "widthMm" | "heightMm" | "bleedMm" | "pieces" | "shape">,
  background: string | null,
  fill = 0.88,
): void {
  const pieces: number = spec.pieces ?? PUZZLE_PIECES;
  const shape: PuzzleShape | null = spec.shape ?? null;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = background ?? "#ffffff";
  ctx.fillRect(0, 0, w, h);
  const kx: number = design.width / spec.widthMm;
  const ky: number = design.height / spec.heightMm;
  const sx: number = Math.max(0, spec.bleedMm) * kx;
  const sy: number = Math.max(0, spec.bleedMm) * ky;
  const sw: number = Math.max(1, design.width - sx * 2);
  const sh: number = Math.max(1, design.height - sy * 2);
  const k: number = Math.min((w * fill) / sw, (h * fill) / sh);
  const dw: number = sw * k;
  const dh: number = sh * k;
  const x: number = (w - dw) / 2;
  const y: number = (h - dh) / 2;
  ctx.shadowColor = "rgba(20,33,61,0.28)";
  ctx.shadowBlur = Math.round(Math.max(w, h) * 0.025);
  ctx.shadowOffsetY = Math.round(Math.max(w, h) * 0.008);
  ctx.fillStyle = "#ffffff";
  // The shadow follows the shape (a heart casts a heart).
  ctx.beginPath();
  tracePuzzleShape(ctx, shape, x, y, dw, dh);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.save();
  ctx.beginPath();
  tracePuzzleShape(ctx, shape, x, y, dw, dh);
  ctx.clip();
  ctx.drawImage(design, sx, sy, sw, sh, x, y, dw, dh);
  ctx.restore();
  drawPuzzlePieces(ctx, x, y, dw, dh, pieces, shape);
  // The cardboard edge.
  ctx.strokeStyle = "rgba(20,33,61,0.18)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  tracePuzzleShape(ctx, shape, x + 0.5, y + 0.5, dw - 1, dh - 1);
  ctx.stroke();
}
