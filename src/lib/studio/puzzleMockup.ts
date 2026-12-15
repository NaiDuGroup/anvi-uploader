import type { StudioSurfaceSpec } from "./surfaces";

/**
 * A photo puzzle drawn in 2D (Studio pictures, cart thumbnail, approval
 * preview): the print file cut to the blank (the bleed off every side), on
 * the background with a soft shadow, and the lines of its pieces over it.
 * No 3D: a flat puzzle on a table is what the customer gets. Client-safe
 * (canvas only), no assets to load.
 */

/** Pieces of the puzzle sold on the shop (PROMO 29 × 40,5 cm). */
export const PUZZLE_PIECES = 300;

/** Columns × rows of `pieces` on a blank of this shape: pieces close to square. */
export function puzzleGrid(widthMm: number, heightMm: number, pieces: number = PUZZLE_PIECES): { cols: number; rows: number } {
  if (!(widthMm > 0 && heightMm > 0) || !(pieces > 1)) return { cols: 1, rows: 1 };
  const cols: number = Math.max(1, Math.round(Math.sqrt((pieces * widthMm) / heightMm)));
  const rows: number = Math.max(1, Math.round(pieces / cols));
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

/** The cut lines of the pieces over a blank drawn at (x, y, w × h). */
export function drawPuzzlePieces(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, pieces: number = PUZZLE_PIECES): void {
  const { cols, rows } = puzzleGrid(w, h, pieces);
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
  ctx.rect(x, y, w, h);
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

/**
 * The puzzle as it comes out: `design` (the whole print file of `spec`)
 * without its bleed, `fill` of the picture, centred, shadowed, with its pieces.
 */
export function drawPuzzleMockup(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  design: HTMLCanvasElement,
  spec: Pick<StudioSurfaceSpec, "widthMm" | "heightMm" | "bleedMm">,
  background: string | null,
  fill = 0.88,
  pieces: number = PUZZLE_PIECES,
): void {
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
  ctx.fillRect(x, y, dw, dh);
  ctx.shadowColor = "transparent";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  ctx.drawImage(design, sx, sy, sw, sh, x, y, dw, dh);
  drawPuzzlePieces(ctx, x, y, dw, dh, pieces);
  // The cardboard edge.
  ctx.strokeStyle = "rgba(20,33,61,0.18)";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, dw - 1, dh - 1);
}
