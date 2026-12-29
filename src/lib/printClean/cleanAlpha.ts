/**
 * Printing a transparent picture exactly as the customer sees it.
 *
 * Machines cannot print «half transparent»: the UV printer lays white under every
 * dot of a transparent PNG, and the DTF RIP (RIIN) ignores the soft mask and prints
 * the colour hidden in it. The leftovers of a removed background (alpha 1–15 of 255,
 * invisible on screen) therefore come out as solid patches (order #12387).
 * The cleanup makes every dot either fully printed or not there at all.
 *
 * Pure pixel math on RGBA bytes, no sharp / DOM: the same code runs on the server
 * (film layout, clean download) and in the browser («Очистка файла»).
 */

import { findSoftRegions, groupMask, scaleFor, SOLID_ALPHA, VISIBLE_ALPHA, type Rgba, type SoftRegions } from "./softRegions";

export const PRINT_CLEAN_STRENGTHS = ["off", "weak", "normal", "strong"] as const;
export type PrintCleanStrength = (typeof PRINT_CLEAN_STRENGTHS)[number];
export const DEFAULT_PRINT_CLEAN_STRENGTH: PrintCleanStrength = "normal";

/** Dots at least this opaque (0–255) are printed solid, the rest is removed. */
export const PRINT_CLEAN_THRESHOLD: Readonly<Record<Exclude<PrintCleanStrength, "off">, number>> = {
  weak: 32,
  normal: 64,
  strong: 128,
};

/** A speck with a dot this opaque is part of the artwork (halftone, a full stop), not dust. */
const SPECK_SOLID_ALPHA = 200;
/** Isolated specks smaller than this are dust (px at 300 dpi). */
const SPECK_MIN_AREA = 40;
/** A normal smoothed edge has both solid and empty dots this close (px at 300 dpi). */
const EDGE_RADIUS = 3;
/** Soft dots away from an edge before the file is worth a look: share of the visible area, with a floor. */
const SOFT_MIN_SHARE = 0.0005;
const SOFT_MIN_AREA = 400;

export interface PrintCleanReport {
  /** Dots that are neither empty nor fully opaque exist at all. */
  semiTransparent: boolean;
  /** Invisible haze away from the artwork's edge. */
  haze: boolean;
  /** Visible soft areas (glow, shadow, smoke, brush strokes): the cleanup changes how they look. */
  soft: boolean;
  /** Almost nothing solid: a cleanup would erase the artwork, so the file is left as it is. */
  faint: boolean;
  /** Noise between and around solid artwork (streaks, stray bits) that would print; the cleanup removes it. */
  ghosts: boolean;
}

export const CLEAN_FILE_REPORT: PrintCleanReport = { semiTransparent: false, haze: false, soft: false, faint: false, ghosts: false };

export interface PrintCleanResult {
  report: PrintCleanReport;
  /** The pixels were changed (false: off, faint, or nothing semi-transparent). */
  changed: boolean;
}

/** Does the square around a dot hold a solid dot and an empty one? */
function nearSolidAndEmpty(px: Rgba, w: number, h: number, x: number, y: number, r: number): { solid: boolean; empty: boolean } {
  let solid = false;
  let empty = false;
  const y1 = Math.min(h - 1, y + r);
  const x0 = Math.max(0, x - r);
  const x1 = Math.min(w - 1, x + r);
  for (let yy = Math.max(0, y - r); yy <= y1; yy++) {
    let i = (yy * w + x0) * 4 + 3;
    for (let xx = x0; xx <= x1; xx++, i += 4) {
      const a = px[i];
      if (a >= SOLID_ALPHA) solid = true;
      else if (a < VISIBLE_ALPHA) empty = true;
    }
    if (solid && empty) break;
  }
  return { solid, empty };
}

/** What a transparent picture hides; reads the pixels only. */
export function inspectAlpha(px: Rgba, width: number, height: number, dpi?: number | null): PrintCleanReport {
  return inspectSoftness(px, width, height, dpi).report;
}

/** The report together with the regions it was made from (null: nothing soft, or faint). */
export function inspectSoftness(
  px: Rgba,
  width: number,
  height: number,
  dpi?: number | null,
): { report: PrintCleanReport; regions: SoftRegions | null } {
  const n = width * height;
  const hist = new Uint32Array(256);
  for (let i = 3; i < n * 4; i += 4) hist[px[i]]++;
  if (hist[0] + hist[255] === n) return { report: CLEAN_FILE_REPORT, regions: null };

  let visible = 0;
  let nearlySolid = 0;
  let kept = 0;
  let mass = 0;
  let keptMass = 0;
  for (let a = 1; a < 256; a++) {
    mass += a * hist[a];
    if (a >= VISIBLE_ALPHA) visible += hist[a];
    if (a >= SPECK_SOLID_ALPHA) nearlySolid += hist[a];
    if (a >= PRINT_CLEAN_THRESHOLD.normal) {
      kept += hist[a];
      keptMass += a * hist[a];
    }
  }
  const faint = kept === 0 || (nearlySolid < visible * 0.02 && keptMass < mass * 0.5);

  const scale = scaleFor(dpi);
  const r = Math.max(2, Math.round(EDGE_RADIUS * scale));
  const area = scale * scale;
  const softMin = Math.max(SOFT_MIN_AREA * area, visible * SOFT_MIN_SHARE);
  const hazeMin = Math.max(1, SPECK_MIN_AREA * area);
  let soft = 0;
  let haze = 0;
  // Stops as soon as both answers are known, so a picture that is soft all over costs next to nothing.
  for (let y = 0; y < height && (soft < softMin || haze < hazeMin); y++) {
    for (let x = 0; x < width; x++) {
      const a = px[(y * width + x) * 4 + 3];
      if (a === 0 || a >= SOLID_ALPHA) continue;
      if (a < VISIBLE_ALPHA) {
        if (haze < hazeMin && !nearSolidAndEmpty(px, width, height, x, y, r).solid) haze++;
      } else if (soft < softMin) {
        const near = nearSolidAndEmpty(px, width, height, x, y, r);
        if (!near.solid || !near.empty) soft++;
      }
    }
  }
  const regions = faint ? null : findSoftRegions(px, width, height, dpi);
  return {
    report: { semiTransparent: true, haze: haze >= hazeMin, soft: faint || soft >= softMin, faint, ghosts: !!regions?.ghosts },
    regions,
  };
}

/** Remove dust from a 0/1 mask: groups below `minArea` whose most opaque dot is still soft. */
function dropSpecks(mask: Uint8Array, px: Rgba, width: number, height: number, minArea: number): void {
  const { runs, start, end, root } = groupMask(mask, width, height);
  const area = new Int32Array(runs);
  const peak = new Uint8Array(runs);
  for (let i = 0; i < runs; i++) {
    const g = root(i);
    area[g] += end[i] - start[i] + 1;
    for (let p = start[i]; p <= end[i] && peak[g] < SPECK_SOLID_ALPHA; p++) {
      if (px[p * 4 + 3] > peak[g]) peak[g] = px[p * 4 + 3];
    }
  }
  for (let i = 0; i < runs; i++) {
    const g = root(i);
    if (area[g] < minArea && peak[g] < SPECK_SOLID_ALPHA) mask.fill(0, start[i], end[i] + 1);
  }
}

/** Dots the cleanup prints, 1 each; null when nothing would be left. */
export function printedMask(
  px: Rgba,
  width: number,
  height: number,
  strength: Exclude<PrintCleanStrength, "off">,
  dpi: number | null | undefined,
  ghosts: Uint8Array | null,
): Uint8Array | null {
  const n = width * height;
  const threshold = PRINT_CLEAN_THRESHOLD[strength];
  const mask = new Uint8Array(n);
  let any = false;
  for (let i = 0; i < n; i++) {
    if (px[i * 4 + 3] >= threshold && !(ghosts && ghosts[i])) {
      mask[i] = 1;
      any = true;
    }
  }
  if (!any) return null;
  const scale = scaleFor(dpi);
  dropSpecks(mask, px, width, height, SPECK_MIN_AREA * scale * scale);
  return mask.includes(1) ? mask : null;
}

/** Every dot fully printed or empty (white, alpha 0) at `threshold`; in place. */
export function hardenAlphaInPlace(px: Rgba, threshold: number): void {
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] >= threshold) {
      px[i + 3] = 255;
    } else {
      px[i] = 255;
      px[i + 1] = 255;
      px[i + 2] = 255;
      px[i + 3] = 0;
    }
  }
}

/**
 * Clean a picture in place (a copy of an A3 at 300 dpi is 70 MB). A file with
 * nothing semi-transparent, and one the cleanup would erase, stay byte for byte.
 */
export function cleanAlphaInPlace(
  px: Rgba,
  width: number,
  height: number,
  opts: {
    strength?: PrintCleanStrength;
    dpi?: number | null;
    /** Known already: saves the inspection. `ghosts: false` also skips the search for them. */
    report?: PrintCleanReport;
  } = {},
): PrintCleanResult {
  const strength = opts.strength ?? DEFAULT_PRINT_CLEAN_STRENGTH;
  const inspected = opts.report ? null : inspectSoftness(px, width, height, opts.dpi);
  const report = opts.report ?? inspected!.report;
  if (strength === "off" || !report.semiTransparent || report.faint) return { report, changed: false };

  // «Weak» prints even faint parts, so it does not judge them.
  let ghosts: Uint8Array | null = null;
  if (strength !== "weak" && report.ghosts) {
    ghosts = (inspected?.regions ?? findSoftRegions(px, width, height, opts.dpi)).ghosts;
  }
  const mask = printedMask(px, width, height, strength, opts.dpi, ghosts);
  if (!mask) return { report: { ...report, faint: true, soft: true, ghosts: false }, changed: false };

  for (let i = 0, p = 0; i < width * height; i++, p += 4) {
    if (mask[i]) {
      px[p + 3] = 255;
    } else {
      px[p] = 255;
      px[p + 1] = 255;
      px[p + 2] = 255;
      px[p + 3] = 0;
    }
  }
  return { report, changed: true };
}
