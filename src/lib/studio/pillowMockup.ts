import { PILLOW_FABRIC_HEX, pillowSideFabric, type PillowFabric } from "@/lib/pillow/pillowFabric";
import { PILLOW_PRINT_GRID } from "@/lib/pillow/pillowPhotos.gen";

/**
 * The design on a picture of the cushion, in 2D: template thumbnails, the
 * «Personalizează» picture, the cart, and the place of the 3D where there is
 * none. A bare cover (`public/pillows/blank-*.webp`, rendered from the same 3D
 * cushion) is multiplied with the design laid on the 9 × 9 points of its
 * print: white stays the colour of the cloth, the folds run through the print.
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

/** Where the print lies in the picture, 0…1. */
export function pillowPrintBox(fabric: PillowFabric): { x: number; y: number; w: number; h: number } {
  const g: readonly number[] = PILLOW_PRINT_GRID[fabric];
  // The middle of each side: the corners of the print are drawn a little outwards by the filling.
  const at = (i: number, j: number): [number, number] => [g[(j * 9 + i) * 2]!, g[(j * 9 + i) * 2 + 1]!];
  const x: number = at(0, 4)[0];
  const y: number = at(4, 0)[1];
  return { x, y, w: at(8, 4)[0] - x, h: at(4, 8)[1] - y };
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
 * what is around it transparent.
 */
export function drawPillowMockup(ctx: Ctx, w: number, h: number, design: HTMLCanvasElement | null, fabric: PillowFabric, side: PillowSide, background: string | null): void {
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
      const g: readonly number[] = PILLOW_PRINT_GRID[fabric];
      const cw: number = design.width / 8;
      const ch: number = design.height / 8;
      const at = (i: number, j: number): [number, number] => [ox + g[(j * 9 + i) * 2]! * size, oy + g[(j * 9 + i) * 2 + 1]! * size];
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
export function pillowBackdropBox(fabric: PillowFabric, printMm: number): { x: number; y: number; w: number; h: number; fit: { x: number; y: number; w: number; h: number } } {
  const b = pillowPrintBox(fabric);
  const w: number = printMm / b.w;
  const h: number = printMm / b.h;
  const x: number = -b.x * w;
  const y: number = -b.y * h;
  // The view fits the cushion without the empty rim of the picture, with room above for the sides switch.
  return { x, y, w, h, fit: { x: x + w * 0.02, y: y - h * 0.06, w: w * 0.96, h: h * 1.03 } };
}
