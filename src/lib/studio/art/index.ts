import { MUG_ART } from "./mugArt";
import { MUG_ART_MORE } from "./mugArtMore";
import type { ArtGradient, ArtPath, StudioArt } from "./types";

/**
 * Drawings of the Studio (`shape: "art"`, named by `art`): vector paths painted straight onto the canvas by the one
 * renderer, so the editor, the 3D mug, a thumbnail and the 300 dpi file show the same lines. No pictures to load.
 */
const ART: Readonly<Record<string, StudioArt>> = { ...MUG_ART, ...MUG_ART_MORE };

export const STUDIO_ART_IDS: readonly string[] = Object.keys(ART);

export function studioArt(id: string | null | undefined): StudioArt | null {
  return id != null && Object.hasOwn(ART, id) ? ART[id]! : null;
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Ready = ArtPath & { path: Path2D };

const ready = new Map<string, readonly Ready[]>();

function pathsOf(id: string, art: StudioArt): readonly Ready[] {
  const hit = ready.get(id);
  if (hit) return hit;
  const made: Ready[] = art.paths().map((p) => ({ ...p, path: new Path2D(p.d) }));
  ready.set(id, made);
  return made;
}

function gradient(ctx: Ctx, g: ArtGradient): CanvasGradient {
  const out = ctx.createLinearGradient(...g.from, ...g.to);
  for (const [at, color] of g.stops) out.addColorStop(at, color);
  return out;
}

/** The drawing over a box of w × h px at the origin. */
export function drawArt(ctx: Ctx, id: string | undefined, w: number, h: number): void {
  const art: StudioArt | null = studioArt(id);
  if (!art) return;
  ctx.save();
  // A drawing never paints outside its box.
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();
  const [sx, sy]: [number, number] = [w / art.w, h / art.h];
  ctx.scale(sx, sy);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const p of pathsOf(id!, art)) {
    ctx.save();
    for (const [i, [x, y, s = 1, rot = 0, flat = 1]] of (p.at ?? []).entries()) {
      ctx.translate(x, y);
      // The ground fills the wrap, a figure on it stays round.
      if (p.keep && i === 0) ctx.scale(Math.min(sx, sy) / sx, Math.min(sx, sy) / sy);
      if (rot) ctx.rotate((rot * Math.PI) / 180);
      if (s !== 1 || flat !== 1) ctx.scale(s, s * flat);
    }
    if (p.opacity != null) ctx.globalAlpha *= p.opacity;
    if (p.fill) {
      ctx.fillStyle = typeof p.fill === "string" ? p.fill : gradient(ctx, p.fill);
      ctx.fill(p.path);
    }
    if (p.stroke) {
      ctx.strokeStyle = p.stroke;
      ctx.lineWidth = p.sw ?? 1;
      ctx.setLineDash(p.dash ? [...p.dash] : []);
      ctx.stroke(p.path);
    }
    ctx.restore();
  }
  ctx.restore();
}

/** Where (share of the wrap) a mug with this design is best seen first, when its drawing says so. */
export function wrapOpening(layers: readonly { kind: string; hidden?: boolean; art?: unknown; src?: unknown }[]): number | null {
  if (layers.some((l) => l.kind === "image" && !l.hidden && l.src)) return null;
  for (const l of layers) {
    const open: number | undefined = l.kind === "shape" && !l.hidden && typeof l.art === "string" ? studioArt(l.art)?.open : undefined;
    if (open != null) return open;
  }
  return null;
}

/** Colour of the drawing at a point of its box (shares 0…1); null: nothing there to judge a text by. */
export function artColorAt(id: string | undefined, u: number, v: number): string | null {
  const art: StudioArt | null = studioArt(id);
  return art?.under?.(u * art.w, v * art.h) ?? null;
}
