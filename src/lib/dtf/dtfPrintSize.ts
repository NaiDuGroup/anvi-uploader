/**
 * Printed size of one artwork inside the ordered print size (zone).
 * Proportions are always kept. Pure math, no file access.
 */

import { shouldTurnArtworkInSlot } from "@/lib/largeFormat/artworkTurn";

export interface SizeCm {
  widthCm: number;
  heightCm: number;
}

export interface PrintSizeInput {
  /** Ordered print size. */
  zone: SizeCm;
  /** Upright file canvas in pixels (or PDF points). */
  canvas: { width: number; height: number };
  /** Inked area of the canvas, same unit; the whole canvas when the file has no transparency. */
  ink: { width: number; height: number };
  /** Units per cm written in the file (dpi / 2.54); null when the file has none. */
  unitsPerCm: number | null;
}

/** Canvas sides within this share of the zone count as "made for this size". */
const SIZE_TOLERANCE = 0.05;
/** Canvas with the zone's proportions (± 2 %) was drawn for the zone, margins included. */
const ASPECT_TOLERANCE = 0.02;
const FIT_EPSILON = 1.02;

function near(a: number, b: number, tolerance: number): boolean {
  return Math.abs(a / b - 1) <= tolerance;
}

/**
 * 1. The file is already made at the ordered size (one canvas side matches by
 *    its dpi and the ink fits) → printed 1:1.
 * 2. The canvas has the proportions of the zone → the canvas fills the zone,
 *    its margins are intentional.
 * 3. Otherwise the ink itself is fitted into the zone, margins are ignored.
 *
 * Every rule also accepts the zone turned by 90° (A4 landscape file in an A4
 * zone, width and height swapped in the order): the film has no "up". Rule 3
 * fits ink that clearly lies the other way (`shouldTurnArtworkInSlot`) into
 * the turned zone, so a 3:2 landscape photo in a 21×30 zone prints 30×20, not
 * 21×14; nearly square ink stays in the zone as typed.
 */
export function dtfPrintSize({ zone, canvas, ink, unitsPerCm }: PrintSizeInput): SizeCm {
  const at = (perCm: number): SizeCm => ({ widthCm: ink.width / perCm, heightCm: ink.height / perCm });
  const turned: SizeCm = { widthCm: zone.heightCm, heightCm: zone.widthCm };

  if (unitsPerCm && Number.isFinite(unitsPerCm) && unitsPerCm > 0) {
    const size = at(unitsPerCm);
    const w = canvas.width / unitsPerCm;
    const h = canvas.height / unitsPerCm;
    for (const z of [zone, turned]) {
      const made = near(w, z.widthCm, SIZE_TOLERANCE) || near(h, z.heightCm, SIZE_TOLERANCE);
      if (made && size.widthCm <= z.widthCm * FIT_EPSILON && size.heightCm <= z.heightCm * FIT_EPSILON) return size;
    }
  }

  const aspect = canvas.width / canvas.height;
  for (const z of [zone, turned]) {
    if (near(aspect, z.widthCm / z.heightCm, ASPECT_TOLERANCE)) {
      return at(Math.max(canvas.width / z.widthCm, canvas.height / z.heightCm));
    }
  }
  const fit = (z: SizeCm): number => Math.max(ink.width / z.widthCm, ink.height / z.heightCm);
  const inkLiesTheOtherWay = shouldTurnArtworkInSlot(ink.width, ink.height, { ...zone, rotated: false });
  // The larger print of the two (fewer units per cm) when the ink lies the other way.
  return at(inkLiesTheOtherWay ? Math.min(fit(zone), fit(turned)) : fit(zone));
}
