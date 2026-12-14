import { PILLOW_FABRIC_HEX, pillowSideFabric, type PillowFabric } from "@/lib/pillow/pillowFabric";
import { PILLOW_MAX_ARTWORK_CM } from "@/lib/pillow/pillowArtwork";
import { PILLOW_GRID_CELLS, PILLOW_GRID_CM, PILLOW_PRINT_GRID } from "@/lib/pillow/pillowPhotos.gen";

/**
 * The design on a picture of the cushion, in 2D: template thumbnails, the
 * «Personalizează» picture, the cart, and the place of the 3D where there is
 * none. A bare cover (`public/pillows/blank-*.webp`, rendered from the same 3D
 * cushion) is multiplied with the design laid on the points of the
 * cover: white stays the colour of the cloth, the folds run through the print.
 */

export type PillowSide = "front" | "back";

const blanks = new Map<PillowFabric, { img: HTMLImageElement; done: Promise<void>; ok: boolean }>();

/** Starts loading a bare cover; resolves when it can be drawn (or failed: the drawing has a plain stand-in). */
export function loadPillowBlank(fabric: PillowFabric, side: PillowSide = "front"): Promise<void> {
  const own: PillowFabric = pillowSideFabric(fabric, side);
  const known = blanks.get(own);
  if (known) return known.done;
  const img = new Image();
  img.decoding = "async";
  const entry = { img, ok: false, done: Promise.resolve() };
  entry.done = new Promise<void>((resolve) => {
    img.onload = () => {
      entry.ok = true;
      resolve();
    };
    img.onerror = () => {
      // Asked again next time (a phone that lost its connection).
      blanks.delete(own);
      resolve();
    };
  });
  blanks.set(own, entry);
  img.src = `/pillows/blank-${own}.webp`;
  return entry.done;
}

/** The bare cover when it is here; else null (and it starts loading). */
export function pillowBlank(fabric: PillowFabric, side: PillowSide = "front"): HTMLImageElement | null {
  const entry = blanks.get(pillowSideFabric(fabric, side));
  if (!entry) void loadPillowBlank(fabric, side);
  return entry?.ok ? entry.img : null;
}

export interface PillowPrintCm {
  widthCm: number;
  heightCm: number;
}

/** A point of the cover (cm from its middle, down and right) in the picture, 0…1. */
function pillowPoint(fabric: PillowFabric, xCm: number, yCm: number): [number, number] {
  const g: readonly number[] = PILLOW_PRINT_GRID[fabric];
  const n: number = PILLOW_GRID_CELLS;
  const on = (cm: number): number => Math.min(n, Math.max(0, (cm / PILLOW_GRID_CM + 0.5) * n));
  const [u, v] = [on(xCm), on(yCm)];
  const i: number = Math.min(n - 1, Math.floor(u));
  const j: number = Math.min(n - 1, Math.floor(v));
  const [fu, fv] = [u - i, v - j];
  const at = (di: number, dj: number, k: 0 | 1): number => g[((j + dj) * (n + 1) + i + di) * 2 + k]!;
  const mix = (k: 0 | 1): number => (at(0, 0, k) * (1 - fu) + at(1, 0, k) * fu) * (1 - fv) + (at(0, 1, k) * (1 - fu) + at(1, 1, k) * fu) * fv;
  return [mix(0), mix(1)];
}

/** Where the print lies in the picture, 0…1. */
export function pillowPrintBox(fabric: PillowFabric, print: PillowPrintCm): { x: number; y: number; w: number; h: number } {
  // The middle of each side: the corners of the print are drawn a little outwards by the filling.
  const [w2, h2] = [print.widthCm / 2, print.heightCm / 2];
  const x: number = pillowPoint(fabric, -w2, 0)[0];
  const y: number = pillowPoint(fabric, 0, -h2)[1];
  return { x, y, w: pillowPoint(fabric, w2, 0)[0] - x, h: pillowPoint(fabric, 0, h2)[1] - y };
}

type Ctx = CanvasRenderingContext2D;

/** One triangle of the design, stretched onto its place. */
function triangle(ctx: Ctx, src: CanvasImageSource, s: readonly number[], d: readonly number[]): void {
  const [sx0, sy0, sx1, sy1, sx2, sy2] = s as [number, number, number, number, number, number];
  const [dx0, dy0, dx1, dy1, dx2, dy2] = d as [number, number, number, number, number, number];
  const det: number = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
  if (Math.abs(det) < 1e-9) return;
  const a: number = ((dx1 - dx0) * (sy2 - sy0) - (dx2 - dx0) * (sy1 - sy0)) / det;
  const b: number = ((dy1 - dy0) * (sy2 - sy0) - (dy2 - dy0) * (sy1 - sy0)) / det;
  const c: number = ((dx2 - dx0) * (sx1 - sx0) - (dx1 - dx0) * (sx2 - sx0)) / det;
  const e: number = ((dy2 - dy0) * (sx1 - sx0) - (dy1 - dy0) * (sx2 - sx0)) / det;
  // A hair larger, so no seams show between the triangles.
  const mx: number = (dx0 + dx1 + dx2) / 3;
  const my: number = (dy0 + dy1 + dy2) / 3;
  const grow = (x: number, y: number): [number, number] => {
    const l: number = Math.hypot(x - mx, y - my) || 1;
    return [x + ((x - mx) / l) * 0.8, y + ((y - my) / l) * 0.8];
  };
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(...grow(dx0, dy0));
  ctx.lineTo(...grow(dx1, dy1));
  ctx.lineTo(...grow(dx2, dy2));
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, e, dx0 - a * sx0 - c * sy0, dy0 - b * sx0 - e * sy0);
  ctx.drawImage(src, 0, 0);
  ctx.restore();
}

let scratch: HTMLCanvasElement | null = null;

/**
 * Draws the cushion with `design` (the print area, transparent where nothing
 * is printed) as a square in the middle of `w × h`; `background: null` leaves
 * what is around it transparent. `print`: its size on the cover (a Studio
 * design has a short side of 29 cm).
 */
export function drawPillowMockup(ctx: Ctx, w: number, h: number, design: HTMLCanvasElement | null, fabric: PillowFabric, side: PillowSide, background: string | null, print?: PillowPrintCm): void {
  const size: number = Math.min(w, h);
  const ox: number = (w - size) / 2;
  const oy: number = (h - size) / 2;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, w, h);
  const blank: HTMLImageElement | null = pillowBlank(fabric, side);
  ctx.imageSmoothingQuality = "high";
  if (blank) ctx.drawImage(blank, ox, oy, size, size);
  else {
    ctx.fillStyle = PILLOW_FABRIC_HEX[pillowSideFabric(fabric, side)];
    ctx.strokeStyle = "rgba(20,33,61,0.18)";
    ctx.beginPath();
    ctx.roundRect(ox + size * 0.06, oy + size * 0.08, size * 0.88, size * 0.84, size * 0.05);
    ctx.fill();
    ctx.stroke();
  }
  if (design && design.width > 0) {
    scratch ??= document.createElement("canvas");
    scratch.width = w;
    scratch.height = h;
    const s = scratch.getContext("2d");
    if (s) {
      const cmPerPx: number = PILLOW_MAX_ARTWORK_CM.widthCm / Math.min(design.width, design.height);
      const printed: PillowPrintCm = print ?? { widthCm: design.width * cmPerPx, heightCm: design.height * cmPerPx };
      const cw: number = design.width / 8;
      const ch: number = design.height / 8;
      const at = (i: number, j: number): [number, number] => {
        const [x, y] = pillowPoint(fabric, (i / 8 - 0.5) * printed.widthCm, (j / 8 - 0.5) * printed.heightCm);
        return [ox + x * size, oy + y * size];
      };
      for (let j = 0; j < 8; j++)
        for (let i = 0; i < 8; i++) {
          const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
          const [x0, y0, x1, y1] = [i * cw, j * ch, (i + 1) * cw, (j + 1) * ch];
          triangle(s, design, [x0, y0, x1, y0, x1, y1], [...a, ...b, ...c]);
          triangle(s, design, [x0, y0, x1, y1, x0, y1], [...a, ...c, ...d]);
        }
      ctx.globalCompositeOperation = "multiply";
      ctx.drawImage(scratch, 0, 0);
      ctx.globalCompositeOperation = "source-over";
    }
  }
  if (background) {
    ctx.globalCompositeOperation = "destination-over";
    // A soft shadow under the cushion, then the wall.
    const g = ctx.createRadialGradient(w / 2, 0, 0, w / 2, 0, size * 0.46);
    g.addColorStop(0, "rgba(40,34,26,0.30)");
    g.addColorStop(1, "rgba(40,34,26,0)");
    ctx.setTransform(1, 0, 0, 0.1, 0, oy + size * 0.955);
    ctx.fillStyle = g;
    ctx.fillRect(0, -size, w, size * 2);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
  }
}

/** The bare cushion round the print on the editor's canvas, in mm of the print area (its top-left = 0, 0). */
export function pillowBackdropBox(fabric: PillowFabric, printMm: { widthMm: number; heightMm: number }): { x: number; y: number; w: number; h: number; fit: { x: number; y: number; w: number; h: number } } {
  const b = pillowPrintBox(fabric, { widthCm: printMm.widthMm / 10, heightCm: printMm.heightMm / 10 });
  const w: number = printMm.widthMm / b.w;
  const h: number = printMm.heightMm / b.h;
  const x: number = -b.x * w;
  const y: number = -b.y * h;
  // The view fits the cushion without the empty rim of the picture, with room above for the sides switch.
  return { x, y, w, h, fit: { x: x + w * 0.02, y: y - h * 0.06, w: w * 0.96, h: h * 1.03 } };
}
