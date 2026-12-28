import type { StudioTextLayer } from "./document";

/**
 * Drawn effects of a text layer (`fx`), for the one renderer. Sizes are shares of the font size, so an effect looks the
 * same in the editor, on the 3D mug, in a thumbnail and in the print file; the cross-stitch grid is worked out once at
 * a fixed size and only drawn larger or smaller.
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** The words as drawn. */
export function shownText(l: Pick<StudioTextLayer, "text" | "caps">): string {
  return l.caps ? l.text.toUpperCase() : l.text;
}

// ─── Extrude ──────────────────────────────────────────────────────────────

/** Copies between the letters and the end of their side: close enough to read as one solid at 300 dpi. */
const EXTRUDE_STEPS = 24;

export function paintExtrude(ctx: Ctx, color: string, depthPx: number, draw: () => void): void {
  ctx.fillStyle = color;
  for (let i = EXTRUDE_STEPS; i > 0; i--) {
    const d: number = (depthPx * i) / EXTRUDE_STEPS;
    ctx.save();
    ctx.translate(d, d);
    draw();
    ctx.restore();
  }
}

// ─── Cross-stitch ─────────────────────────────────────────────────────────

/** Crosses in the font size. */
export const STITCH_CELLS = 25;
const CELL_PX = 8;

export interface StitchGrid {
  cols: number;
  rows: number;
  /** Row the letters stand on (its lower edge). */
  base: number;
  /** [column, row] of every cross. */
  cells: readonly (readonly [number, number])[];
}

const grids = new Map<string, StitchGrid>();

function scratch(w: number, h: number): Ctx | null {
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c.getContext("2d", { willReadFrequently: true });
  }
  return typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true }) : null;
}

/** One line as crosses. `fontAt(px)`: the canvas font at that size. */
export function stitchGrid(line: string, fontAt: (px: number) => string): StitchGrid {
  const empty: StitchGrid = { cols: 1, rows: STITCH_CELLS, base: 0, cells: [] };
  const px: number = STITCH_CELLS * CELL_PX;
  const font: string = fontAt(px);
  const probe = scratch(8, 8);
  if (!probe || !line.trim()) return empty;
  probe.font = font;
  const chars: string[] = Array.from(line);
  const widths: number[] = chars.map((c) => Math.max(1, Math.round(probe.measureText(c).width / CELL_PX)));
  // The widths tell a fallback font from the real one that came later.
  const key = `${font}|${line}|${widths.join(",")}`;
  const hit = grids.get(key);
  if (hit) return hit;
  const cols: number = widths.reduce((a, b) => a + b + 1, 0) - 1;
  const rows: number = Math.ceil(STITCH_CELLS * 1.4);
  const base: number = STITCH_CELLS;
  const ctx = scratch(cols * CELL_PX, rows * CELL_PX);
  if (!ctx) return empty;
  ctx.font = font;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "center";
  ctx.fillStyle = "#000000";
  let at = 0;
  chars.forEach((c, i) => {
    // Every letter starts on the grid, so the same letter always comes out the same.
    ctx.fillText(c, (at + widths[i]! / 2) * CELL_PX, base * CELL_PX);
    at += widths[i]! + 1;
  });
  const { data, width } = ctx.getImageData(0, 0, cols * CELL_PX, rows * CELL_PX);
  const cells: [number, number][] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let sum = 0;
      for (let y = 0; y < CELL_PX; y++) for (let x = 0; x < CELL_PX; x++) sum += data[((r * CELL_PX + y) * width + c * CELL_PX + x) * 4 + 3]!;
      if (sum >= 0.5 * 255 * CELL_PX * CELL_PX) cells.push([c, r]);
    }
  }
  const grid: StitchGrid = { cols, rows, base, cells };
  if (grids.size > 60) grids.clear();
  grids.set(key, grid);
  return grid;
}

/** Crosses of `cell` px with their grid's corner at (x, y). */
export function paintCrosses(ctx: Ctx, cells: StitchGrid["cells"], cell: number, x: number, y: number, color: string): void {
  const a: number = cell / 6;
  ctx.beginPath();
  for (const [c, r] of cells) {
    const [l, t, rr, b] = [x + c * cell + a, y + r * cell + a, x + (c + 1) * cell - a, y + (r + 1) * cell - a];
    ctx.moveTo(l, t);
    ctx.lineTo(rr, b);
    ctx.moveTo(rr, t);
    ctx.lineTo(l, b);
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = cell * 0.307;
  ctx.lineCap = "round";
  ctx.stroke();
}

// ─── Letters with eyes and legs ───────────────────────────────────────────

/** Height of the box of such a word (shares of the font size): eyes above, legs below, the up-and-down of the letters. */
export const BUDDIES_TOP = 1.48;
export const BUDDIES_BOTTOM = 0.44;
export const BUDDIES_SIDE = 0.12;

/** A mark above the letter (Ă, Î, Ё, Й): the eyes stand lower, inside the letter. */
function markAbove(c: string): boolean {
  return /[\u0300-\u0315\u031a-\u0322]/.test(c.normalize("NFD"));
}

/** The letters are drawn this much taller than the font has them: a name as wide as its side is still a big one. */
const TALL = 1.55;

/** Open at the top between two stems: an eye on each stem, or they would close the letter (an M read as an H). */
const TWO_STEMS = /[MNHUVWXYKИЙНЦШЩЧУХМЪЫЮК]/u;

/** The M of the font has so shallow a notch that it reads as an H on a small picture: ours goes deep. `a` = half its width, `h` = its height. */
function pathM(ctx: Ctx, a: number, h: number): void {
  const half: readonly (readonly [number, number])[] = [[0, -0.46], [0.5, -1], [0.93, -1], [1, 0], [0.56, 0], [0.5, -0.5], [0, -0.04]];
  ctx.beginPath();
  half.forEach(([x, y], i) => (i ? ctx.lineTo(x * a, y * h) : ctx.moveTo(x * a, y * h)));
  [...half].reverse().slice(1, -1).forEach(([x, y]) => ctx.lineTo(-x * a, y * h));
  ctx.closePath();
}

/** A word drawn with its left end at x and its (mean) baseline at y; `size` = font size, px. The font is set. */
export function paintBuddies(ctx: Ctx, line: string, x: number, y: number, size: number, fx: Extract<NonNullable<StudioTextLayer["fx"]>, { k: "buddies" }>): void {
  // Drawn in 1/300 of the font size.
  const k: number = size / 300;
  const circle = (cx: number, cy: number, r: number): void => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
  };
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  let at: number = x;
  let n = 0;
  for (const c of Array.from(line)) {
    const w: number = ctx.measureText(c).width;
    const cx: number = at + w / 2;
    at += w;
    if (!c.trim()) continue;
    const odd: boolean = n % 2 === 1;
    const fill: string = fx.colors[n % fx.colors.length]!;
    n++;
    ctx.save();
    ctx.translate(cx, y + (odd ? 21 : -18) * k);
    ctx.rotate(((odd ? 5 : -5) * Math.PI) / 180);
    ctx.strokeStyle = fx.ink;
    if (!/[\p{P}\p{S}]/u.test(c)) {
      // Legs with feet turned out.
      ctx.lineWidth = 11 * k;
      const leg: number = Math.min(34 * k, w * 0.24);
      ctx.beginPath();
      for (const s of [-1, 1]) {
        ctx.moveTo(s * leg, -6 * k);
        ctx.lineTo(s * leg, 56 * k);
        ctx.lineTo(s * (leg + 22 * k), 56 * k);
      }
      ctx.stroke();
    }
    const m: boolean = /[MМ]/u.test(c);
    ctx.fillStyle = fill;
    if (m) {
      // Round corners: a line of the letter's own colour round it.
      const round: number = 22 * k;
      pathM(ctx, w / 2 - round / 2 - 5 * k, ctx.measureText("H").actualBoundingBoxAscent * TALL - round / 2);
      ctx.translate(0, -round / 2);
      ctx.lineWidth = round + 13 * k;
      ctx.stroke();
      ctx.strokeStyle = fill;
      ctx.lineWidth = round;
      ctx.stroke();
      ctx.fill();
      ctx.translate(0, round / 2);
      ctx.strokeStyle = fx.ink;
    } else {
      ctx.save();
      ctx.scale(1, TALL);
      ctx.lineWidth = 13 * k;
      ctx.strokeText(c, 0, 0);
      ctx.fillText(c, 0, 0);
      ctx.restore();
    }
    if (!/[\p{P}\p{S}]/u.test(c)) {
      const mark: boolean = markAbove(c);
      const stems: boolean = !mark && TWO_STEMS.test(c);
      const ey: number = (mark ? -150 : stems ? -212 : -224) * TALL * k;
      const ex: number = stems ? Math.max(27 * k, w / 2 - 42 * k) : 27 * k;
      for (const s of [-1, 1]) {
        circle(s * ex, ey, 28 * k);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
        ctx.lineWidth = 7 * k;
        ctx.stroke();
        circle(s * ex + (odd ? -7 : 7) * k, ey + 5 * k, 12 * k);
        ctx.fillStyle = fx.ink;
        ctx.fill();
      }
      // (On an M a mouth would be the bar of an H.)
      if (m) {
        ctx.restore();
        continue;
      }
      const my: number = -88 * TALL * k;
      ctx.beginPath();
      ctx.moveTo(-24 * k, my);
      ctx.quadraticCurveTo(0, my + 34 * k, 24 * k, my);
      ctx.closePath();
      ctx.fillStyle = fx.ink;
      ctx.fill();
    }
    ctx.restore();
  }
}

// ─── Numbered list ────────────────────────────────────────────────────────

/** Column of the numbers (share of the font size). */
export const LIST_INDENT_EM = 1.32;

/** «1. Word» → its number and the words; a line without one goes on under the words above. */
export function listLine(line: string): { mark: string; rest: string } {
  const m = /^\s*(\d{1,2}[.)])\s*(.*)$/.exec(line);
  return m ? { mark: m[1]!, rest: m[2]! } : { mark: "", rest: line };
}

// ─── Receipt columns ──────────────────────────────────────────────────────

/** Least space between the words and the amount, share of the font size. */
export const COLUMN_GAP_EM = 0.5;

/** «365 × râs = 0 lei» → the words and the amount (after the last «=»); without the sign the line is words only. */
export function columnsLine(line: string): { left: string; right: string | null } {
  const at: number = line.lastIndexOf("=");
  return at < 0 ? { left: line, right: null } : { left: line.slice(0, at).trim(), right: line.slice(at + 1).trim() };
}
