"use strict";

/**
 * Browser-side composer that lays pillow designs onto A3 sublimation sheets,
 * in the style of the mug sheets (`mug/composeMugSheetPng.ts`, whose canvas
 * helpers it shares):
 *
 *   - sheet: A3 portrait, 29.7 x 42 cm, opaque white, 300 DPI
 *   - cut box: the design plus 0.1 cm on every side, 1 px black outline
 *   - as many boxes of one size as fit, 0.2 cm apart, the grid centred;
 *     filled from the top left
 *   - the picture is contained and centred, never cropped or mirrored; a
 *     source whose aspect ratio drifts is reported through `warnings`
 *
 * 29 x 29 cm (linen) gives a 29.2 cm box, 27 x 27 cm (satin, sequin) a 27.2 cm
 * one: one side per sheet. At 300 DPI the sheet is 3508 x 4961 px.
 */

import { DEFAULT_DPI, cmToPx } from "@/lib/printDimensions";
import { dpiToPixelsPerMeter, injectPngPhysChunk } from "@/lib/notebook/pngPhysChunk";
import {
  MUG_ASPECT_TOLERANCE,
  MUG_CUT_ALLOWANCE_EDGE_CM,
  MUG_SHEET_BACKGROUND,
  MUG_SHEET_GAP_CM,
  canvasToPngBlob,
  disposeBitmap,
  drawCutOutline,
  drawRotatedContain,
  drawUprightContain,
  fitCount,
  loadImageBitmap,
  toArrayBuffer,
} from "@/lib/mug/composeMugSheetPng";

export const PILLOW_SHEET_DPI = DEFAULT_DPI;

/** A3 portrait. */
export const PILLOW_SHEET_WIDTH_CM = 29.7;
export const PILLOW_SHEET_HEIGHT_CM = 42.0;

/** Trim allowance on every side of the design (as the mugs' top and bottom). */
export const PILLOW_CUT_ALLOWANCE_CM = MUG_CUT_ALLOWANCE_EDGE_CM;
export const PILLOW_SHEET_GAP_CM = MUG_SHEET_GAP_CM;

export interface PillowPrintSizeCm {
  widthCm: number;
  heightCm: number;
}

/** Largest design that still fits one sheet with its allowance. */
export const PILLOW_MAX_PRINT_CM: PillowPrintSizeCm = {
  widthCm: Math.round((PILLOW_SHEET_WIDTH_CM - 2 * PILLOW_CUT_ALLOWANCE_CM) * 10) / 10,
  heightCm: Math.round((PILLOW_SHEET_HEIGHT_CM - 2 * PILLOW_CUT_ALLOWANCE_CM) * 10) / 10,
};

export interface PillowSheetSlot {
  cutXPx: number;
  cutYPx: number;
  cutWidthPx: number;
  cutHeightPx: number;
  designXPx: number;
  designYPx: number;
  designWidthPx: number;
  designHeightPx: number;
}

export interface PillowSheetLayout {
  dpi: number;
  sheetWidthPx: number;
  sheetHeightPx: number;
  /** The design is turned 90° (a wide design that only fits along the sheet). */
  rotated: boolean;
  /** Boxes on a full sheet. */
  capacity: number;
  slots: PillowSheetSlot[];
}

function grid(size: PillowPrintSizeCm, dpi: number, rotated: boolean) {
  const w: number = rotated ? size.heightCm : size.widthCm;
  const h: number = rotated ? size.widthCm : size.heightCm;
  const gapPx = cmToPx(PILLOW_SHEET_GAP_CM, dpi);
  const cutWidthPx = cmToPx(w + 2 * PILLOW_CUT_ALLOWANCE_CM, dpi);
  const cutHeightPx = cmToPx(h + 2 * PILLOW_CUT_ALLOWANCE_CM, dpi);
  return {
    rotated,
    gapPx,
    cutWidthPx,
    cutHeightPx,
    designWidthPx: cmToPx(w, dpi),
    designHeightPx: cmToPx(h, dpi),
    columns: fitCount(cmToPx(PILLOW_SHEET_WIDTH_CM, dpi), cutWidthPx, gapPx),
    rows: fitCount(cmToPx(PILLOW_SHEET_HEIGHT_CM, dpi), cutHeightPx, gapPx),
  };
}

/** Upright unless the turned design fits more (always upright for a square). */
function pickGrid(size: PillowPrintSizeCm, dpi: number) {
  const upright = grid(size, dpi, false);
  const turned = grid(size, dpi, true);
  return turned.columns * turned.rows > upright.columns * upright.rows ? turned : upright;
}

/** How many designs of this size one A3 sheet holds; 0 = does not fit (or not a size). */
export function pillowSheetCapacity(size: PillowPrintSizeCm, dpi: number = PILLOW_SHEET_DPI): number {
  if (!(size.widthCm > 0) || !(size.heightCm > 0)) return 0;
  const g = pickGrid(size, dpi);
  return g.columns * g.rows;
}

/** Slot positions for `count` designs of one size. Pure. */
export function computePillowSheetLayout(params: {
  count: number;
  size: PillowPrintSizeCm;
  dpi?: number;
}): PillowSheetLayout {
  const dpi = params.dpi ?? PILLOW_SHEET_DPI;
  const { count, size } = params;
  const capacity = pillowSheetCapacity(size, dpi);
  if (capacity < 1) {
    throw new Error(
      `Pillow print size ${size.widthCm}x${size.heightCm} cm does not fit an A3 sheet (${PILLOW_SHEET_WIDTH_CM}x${PILLOW_SHEET_HEIGHT_CM} cm)`,
    );
  }
  if (!Number.isInteger(count) || count < 1 || count > capacity) {
    throw new Error(`Pillow count must be between 1 and ${capacity}, got ${count}`);
  }
  const g = pickGrid(size, dpi);
  const sheetWidthPx = cmToPx(PILLOW_SHEET_WIDTH_CM, dpi);
  const sheetHeightPx = cmToPx(PILLOW_SHEET_HEIGHT_CM, dpi);
  // Margins of a full sheet, whatever the count: every sheet is trimmed the same way.
  const marginXPx = Math.floor((sheetWidthPx - (g.columns * (g.cutWidthPx + g.gapPx) - g.gapPx)) / 2);
  const marginYPx = Math.floor((sheetHeightPx - (g.rows * (g.cutHeightPx + g.gapPx) - g.gapPx)) / 2);
  const slots: PillowSheetSlot[] = [];
  for (let i = 0; i < count; i += 1) {
    const cutXPx = marginXPx + (i % g.columns) * (g.cutWidthPx + g.gapPx);
    const cutYPx = marginYPx + Math.floor(i / g.columns) * (g.cutHeightPx + g.gapPx);
    slots.push({
      cutXPx,
      cutYPx,
      cutWidthPx: g.cutWidthPx,
      cutHeightPx: g.cutHeightPx,
      designXPx: cutXPx + Math.floor((g.cutWidthPx - g.designWidthPx) / 2),
      designYPx: cutYPx + Math.floor((g.cutHeightPx - g.designHeightPx) / 2),
      designWidthPx: g.designWidthPx,
      designHeightPx: g.designHeightPx,
    });
  }
  return { dpi, sheetWidthPx, sheetHeightPx, rotated: g.rotated, capacity, slots };
}

export interface ComposePillowSheetResult {
  blob: Blob;
  layout: PillowSheetLayout;
  /** Positions in `files` whose aspect ratio differs from the print size (letterboxed). */
  warnings: number[];
}

/** Compose `files` (all of one print size) into one A3 sheet PNG with a 300 DPI `pHYs` chunk. */
export async function composePillowSheetPng(
  files: readonly File[],
  size: PillowPrintSizeCm,
): Promise<ComposePillowSheetResult> {
  const layout = computePillowSheetLayout({ count: files.length, size });
  const targetAspect = size.widthCm / size.heightCm;
  const bitmaps: Array<ImageBitmap | HTMLImageElement> = [];
  try {
    for (const file of files) bitmaps.push(await loadImageBitmap(file));

    const canvas = document.createElement("canvas");
    canvas.width = layout.sheetWidthPx;
    canvas.height = layout.sheetHeightPx;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2D canvas context is unavailable");
    ctx.fillStyle = MUG_SHEET_BACKGROUND;
    ctx.fillRect(0, 0, layout.sheetWidthPx, layout.sheetHeightPx);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const warnings: number[] = [];
    bitmaps.forEach((bitmap, i) => {
      const slot = layout.slots[i]!;
      if (bitmap.width === 0 || bitmap.height === 0) throw new Error(`Tile #${i + 1} decoded to zero dimensions`);
      if (Math.abs(bitmap.width / bitmap.height - targetAspect) / targetAspect > MUG_ASPECT_TOLERANCE) warnings.push(i);
      if (layout.rotated) {
        drawRotatedContain(ctx, bitmap, slot, { width: slot.designHeightPx, height: slot.designWidthPx });
      } else {
        drawUprightContain(ctx, bitmap, slot);
      }
      drawCutOutline(ctx, slot);
    });

    const raw = new Uint8Array(await (await canvasToPngBlob(canvas)).arrayBuffer());
    const ppm = dpiToPixelsPerMeter(layout.dpi);
    return {
      blob: new Blob([toArrayBuffer(injectPngPhysChunk(raw, ppm, ppm))], { type: "image/png" }),
      layout,
      warnings,
    };
  } finally {
    for (const bitmap of bitmaps) disposeBitmap(bitmap);
  }
}
