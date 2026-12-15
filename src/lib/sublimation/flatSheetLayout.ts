/**
 * Where prints of one size go on a flat sublimation sheet (pillows, puzzles).
 * Pure: the PNG / PDF composers and the tests share it.
 *
 *   - box of a print: its size plus `allowanceCm` on every side (pillows 0.1,
 *     puzzles 0: their bleed is the margin), no outline
 *   - as many boxes as fit, `gapCm` apart, the grid centred on the sheet
 *     (margins of a full sheet, whatever the count), filled from the top left
 *   - turned 90° when that holds more (a wide print on a portrait sheet)
 */

import { cmToPx } from "@/lib/printDimensions";
import type { SizeCm } from "./flatSheet";

export interface FlatSheetGeometry {
  /** Portrait sheet. */
  sheet: SizeCm;
  /** Trim allowance on every side of a print. */
  allowanceCm: number;
  /** Between two boxes. */
  gapCm: number;
}

export interface FlatSheetSlot {
  cutXPx: number;
  cutYPx: number;
  cutWidthPx: number;
  cutHeightPx: number;
  designXPx: number;
  designYPx: number;
  designWidthPx: number;
  designHeightPx: number;
}

export interface FlatSheetLayout {
  dpi: number;
  sheetWidthPx: number;
  sheetHeightPx: number;
  /** The print is turned 90° on the sheet. */
  rotated: boolean;
  /** Boxes on a full sheet. */
  capacity: number;
  slots: FlatSheetSlot[];
}

function fit(lengthPx: number, boxPx: number, gapPx: number): number {
  if (boxPx > lengthPx) return 0;
  return Math.floor((lengthPx + gapPx) / (boxPx + gapPx));
}

function grid(size: SizeCm, g: FlatSheetGeometry, dpi: number, rotated: boolean) {
  const w: number = rotated ? size.heightCm : size.widthCm;
  const h: number = rotated ? size.widthCm : size.heightCm;
  const gapPx = cmToPx(g.gapCm, dpi);
  const cutWidthPx = cmToPx(w + 2 * g.allowanceCm, dpi);
  const cutHeightPx = cmToPx(h + 2 * g.allowanceCm, dpi);
  return {
    rotated,
    gapPx,
    cutWidthPx,
    cutHeightPx,
    designWidthPx: cmToPx(w, dpi),
    designHeightPx: cmToPx(h, dpi),
    columns: fit(cmToPx(g.sheet.widthCm, dpi), cutWidthPx, gapPx),
    rows: fit(cmToPx(g.sheet.heightCm, dpi), cutHeightPx, gapPx),
  };
}

/** Upright unless the turned print fits more (always upright for a square). */
function pickGrid(size: SizeCm, g: FlatSheetGeometry, dpi: number) {
  const upright = grid(size, g, dpi, false);
  const turned = grid(size, g, dpi, true);
  return turned.columns * turned.rows > upright.columns * upright.rows ? turned : upright;
}

/** How many prints of this size one sheet holds; 0 = does not fit (or not a size). */
export function flatSheetCapacity(size: SizeCm, g: FlatSheetGeometry, dpi: number): number {
  if (!(size.widthCm > 0) || !(size.heightCm > 0)) return 0;
  const p = pickGrid(size, g, dpi);
  return p.columns * p.rows;
}

/** Slot positions for `count` prints of one size. Throws when they do not fit. Pure. */
export function computeFlatSheetLayout(params: {
  count: number;
  size: SizeCm;
  geometry: FlatSheetGeometry;
  dpi: number;
}): FlatSheetLayout {
  const { count, size, geometry: g, dpi } = params;
  const capacity = flatSheetCapacity(size, g, dpi);
  if (capacity < 1) {
    throw new Error(
      `Print size ${size.widthCm}x${size.heightCm} cm does not fit the sheet (${g.sheet.widthCm}x${g.sheet.heightCm} cm)`,
    );
  }
  if (!Number.isInteger(count) || count < 1 || count > capacity) {
    throw new Error(`Print count must be between 1 and ${capacity}, got ${count}`);
  }
  const p = pickGrid(size, g, dpi);
  const sheetWidthPx = cmToPx(g.sheet.widthCm, dpi);
  const sheetHeightPx = cmToPx(g.sheet.heightCm, dpi);
  const marginXPx = Math.floor((sheetWidthPx - (p.columns * (p.cutWidthPx + p.gapPx) - p.gapPx)) / 2);
  const marginYPx = Math.floor((sheetHeightPx - (p.rows * (p.cutHeightPx + p.gapPx) - p.gapPx)) / 2);
  const slots: FlatSheetSlot[] = [];
  for (let i = 0; i < count; i += 1) {
    const cutXPx = marginXPx + (i % p.columns) * (p.cutWidthPx + p.gapPx);
    const cutYPx = marginYPx + Math.floor(i / p.columns) * (p.cutHeightPx + p.gapPx);
    slots.push({
      cutXPx,
      cutYPx,
      cutWidthPx: p.cutWidthPx,
      cutHeightPx: p.cutHeightPx,
      designXPx: cutXPx + Math.floor((p.cutWidthPx - p.designWidthPx) / 2),
      designYPx: cutYPx + Math.floor((p.cutHeightPx - p.designHeightPx) / 2),
      designWidthPx: p.designWidthPx,
      designHeightPx: p.designHeightPx,
    });
  }
  return { dpi, sheetWidthPx, sheetHeightPx, rotated: p.rotated, capacity, slots };
}

/** How a picture fills its print: as it is, filling it (edges cut off) or whole (white fields). */
export type FlatSheetFit = "exact" | "cover" | "contain";

/** Where a picture is drawn in a box (sheet pixels): turned 90° clockwise or not, cover or contain. */
export interface DrawPlan {
  rotate: boolean;
  /** Size of the drawn picture before rotation (its own axes). */
  drawWidth: number;
  drawHeight: number;
  /** Footprint on the sheet after rotation, centred in the box; may overflow on `cover` (clipped). */
  footprint: { x: number; y: number; width: number; height: number };
}

/** The drawing of a `px` picture into a `box`, turned when `rotate`, fitted by `fit`. Pure. */
export function drawPlan(
  px: { width: number; height: number },
  box: { width: number; height: number },
  rotate: boolean,
  fit: FlatSheetFit,
): DrawPlan {
  const fw: number = rotate ? px.height : px.width;
  const fh: number = rotate ? px.width : px.height;
  const scale: number =
    fit === "contain" ? Math.min(box.width / fw, box.height / fh) : Math.max(box.width / fw, box.height / fh);
  const w: number = fw * scale;
  const h: number = fh * scale;
  return {
    rotate,
    drawWidth: px.width * scale,
    drawHeight: px.height * scale,
    footprint: { x: (box.width - w) / 2, y: (box.height - h) / 2, width: w, height: h },
  };
}
