import type { Rect, StudioArtLayer } from "./document";

/**
 * Library graphics (`graphics/`): the drawing itself, filled outlines and
 * their colours, is kept in the layer. A saved design therefore never depends
 * on the library, and it prints sharp at any size.
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const paths = new Map<string, Path2D>();
const MAX_PATHS = 4000;

function pathOf(d: string): Path2D {
  const hit = paths.get(d);
  if (hit) return hit;
  if (paths.size >= MAX_PATHS) paths.clear();
  const p = new Path2D(d);
  paths.set(d, p);
  return p;
}

/** From the box (px) to the drawing's own units, mirrored when asked. */
function toArt(ctx: Ctx, l: StudioArtLayer, k: number): void {
  if (l.flipX) {
    ctx.translate(l.w * k, 0);
    ctx.scale(-1, 1);
  }
  ctx.scale((l.w * k) / l.art.w, (l.h * k) / l.art.h);
}

export function drawGraphic(ctx: Ctx, l: StudioArtLayer, k: number): void {
  ctx.save();
  toArt(ctx, l, k);
  for (const p of l.art.paths) {
    ctx.fillStyle = l.colors[p.c] ?? "#000000";
    ctx.fill(pathOf(p.d), p.e ? "evenodd" : "nonzero");
  }
  ctx.restore();
}

/** What a finger or the mouse catches of a large graphic: the drawing with some room around it, so the text inside a frame can still be picked. */
export function drawArtHit(ctx: Ctx, l: StudioArtLayer, colorKey: string, roomMm: number): void {
  ctx.save();
  toArt(ctx, l, 1);
  ctx.fillStyle = colorKey;
  ctx.strokeStyle = colorKey;
  ctx.lineWidth = (roomMm * 2 * l.art.w) / l.w;
  for (const p of l.art.paths) {
    ctx.fill(pathOf(p.d), p.e ? "evenodd" : "nonzero");
    ctx.stroke(pathOf(p.d));
  }
  ctx.restore();
}

let probe: CanvasRenderingContext2D | null = null;

/** The drawing (not merely its box) lies over some part of `box`, mm on the surface. Browser only; false when it cannot be told. */
export function artCovers(l: StudioArtLayer, box: Rect): boolean {
  if (typeof document === "undefined") return false;
  probe ??= document.createElement("canvas").getContext("2d");
  if (!probe) return false;
  const r: number = (-l.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(r), Math.sin(r)];
  const cx: number = l.x + l.w / 2;
  const cy: number = l.y + l.h / 2;
  const nx = 24;
  const ny = 5;
  // As wide as the grid is coarse: a thin line of a frame through the letters is not missed between two points.
  probe.lineWidth = (((0.92 * box.w) / nx) * l.art.w) / l.w;
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) {
      const dx: number = box.x + box.w * (0.04 + (0.92 * i) / nx) - cx;
      const dy: number = box.y + box.h * (0.2 + (0.6 * j) / ny) - cy;
      const u: number = (dx * cos - dy * sin) / l.w + 0.5;
      const v: number = (dx * sin + dy * cos) / l.h + 0.5;
      if (u < 0 || v < 0 || u > 1 || v > 1) continue;
      const x: number = (l.flipX ? 1 - u : u) * l.art.w;
      const y: number = v * l.art.h;
      if (l.art.paths.some((p) => probe!.isPointInPath(pathOf(p.d), x, y, p.e ? "evenodd" : "nonzero") || probe!.isPointInStroke(pathOf(p.d), x, y))) return true;
    }
  }
  return false;
}
