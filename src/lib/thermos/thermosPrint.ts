import type { StudioDoc, StudioSurface } from "@/lib/studio/document";

/**
 * The one print area of the thermos: 2.5 cm wide and 17 cm tall on the front
 * of the standing thermos, centred between the lid and the foot. A design goes
 * on it one of two ways, and the document keeps which by its surface id:
 *
 * - `band` (170 × 25 mm) — ALONG: text runs down from the lid, turned 90°
 *   clockwise; with the thermos lying lid to the left it reads normally;
 * - `tall` (25 × 170 mm) — ACROSS: short text stands upright on the standing
 *   thermos. The editor, its layers and every picture work on it upright; only
 *   the print file is turned.
 *
 * The print file is one format for the workshop: 170 × 25 mm, the LEFT edge at
 * the lid. A `tall` design is turned 90° counter-clockwise into it.
 */

export const THERMOS_BAND_ID = "band";
export const THERMOS_TALL_ID = "tall";
export type ThermosLayout = "along" | "across";

type AnySurface = Pick<StudioSurface, "id"> | null | undefined;

export function thermosLayoutOf(surface: AnySurface): ThermosLayout {
  return surface?.id === THERMOS_TALL_ID ? "across" : "along";
}

/** Where the design stands on the thermos; null for other products. */
export function docThermosLayout(doc: Pick<StudioDoc, "kind" | "surfaces">): ThermosLayout | null {
  return doc.kind === "thermos" ? thermosLayoutOf(doc.surfaces[0]) : null;
}

/** A point of the print file (shares, from its left / top) on the standing print area (shares, from its left / top). */
export function standingOfFile(fx: number, fy: number): { x: number; y: number } {
  return { x: 1 - fy, y: fx };
}

/** Stretch of the thermos the content takes, from the lid end of the print area (mm); null when empty. */
export function thermosContentRange(surface: StudioSurface): { from: number; to: number } | null {
  const along: boolean = thermosLayoutOf(surface) === "along";
  const length: number = along ? surface.widthMm : surface.heightMm;
  let from = Infinity;
  let to = -Infinity;
  for (const l of surface.layers) {
    if (l.hidden) continue;
    const a: number = ((l.rotation ?? 0) * Math.PI) / 180;
    const half: number = ((along ? l.w : l.h) * Math.abs(Math.cos(a)) + (along ? l.h : l.w) * Math.abs(Math.sin(a))) / 2;
    const c: number = along ? l.x + l.w / 2 : l.y + l.h / 2;
    from = Math.min(from, c - half);
    to = Math.max(to, c + half);
  }
  from = Math.max(0, from);
  to = Math.min(length, to);
  return to > from ? { from, to } : null;
}
