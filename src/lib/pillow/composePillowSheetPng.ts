"use strict";

/**
 * Browser-side composer that lays pillow designs onto A3 sublimation sheets,
 * in the style of the mug sheets (`mug/composeMugSheetPng.ts`, whose canvas
 * helpers it shares):
 *
 *   - sheet: A3 portrait, 29.7 x 42 cm, opaque white, 300 DPI
 *   - place of a design: its size plus 0.1 cm on every side, no outline
 *   - as many boxes of one size as fit, 0.2 cm apart, the grid centred;
 *     filled from the top left
 *   - the picture is contained and centred, never cropped or mirrored; a
 *     source whose aspect ratio drifts is reported through `warnings`
 *
 * 29 x 29 cm (linen) gives a 29.2 cm box, 27 x 27 cm (satin, sequin) a 27.2 cm
 * one: one side per sheet. At 300 DPI the sheet is 3508 x 4961 px.
 */

import { DEFAULT_DPI } from "@/lib/printDimensions";
import {
  computeFlatSheetLayout,
  flatSheetCapacity,
  type FlatSheetGeometry,
  type FlatSheetLayout,
  type FlatSheetSlot,
} from "@/lib/sublimation/flatSheetLayout";
import { dpiToPixelsPerMeter, injectPngPhysChunk } from "@/lib/notebook/pngPhysChunk";
import {
  MUG_ASPECT_TOLERANCE,
  MUG_CUT_ALLOWANCE_EDGE_CM,
  MUG_SHEET_BACKGROUND,
  MUG_SHEET_GAP_CM,
  canvasToPngBlob,
  disposeBitmap,
  drawRotatedContain,
  drawUprightContain,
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

export type PillowSheetSlot = FlatSheetSlot;
export type PillowSheetLayout = FlatSheetLayout;

/** A3 portrait, 0.1 cm round each picture, 0.2 cm between boxes. */
export const PILLOW_SHEET_GEOMETRY: FlatSheetGeometry = {
  sheet: { widthCm: PILLOW_SHEET_WIDTH_CM, heightCm: PILLOW_SHEET_HEIGHT_CM },
  allowanceCm: PILLOW_CUT_ALLOWANCE_CM,
  gapCm: PILLOW_SHEET_GAP_CM,
};

/** How many designs of this size one A3 sheet holds; 0 = does not fit (or not a size). */
export function pillowSheetCapacity(size: PillowPrintSizeCm, dpi: number = PILLOW_SHEET_DPI): number {
  return flatSheetCapacity(size, PILLOW_SHEET_GEOMETRY, dpi);
}

/** Slot positions for `count` designs of one size. Pure. */
export function computePillowSheetLayout(params: {
  count: number;
  size: PillowPrintSizeCm;
  dpi?: number;
}): PillowSheetLayout {
  const dpi = params.dpi ?? PILLOW_SHEET_DPI;
  if (pillowSheetCapacity(params.size, dpi) < 1) {
    throw new Error(
      `Pillow print size ${params.size.widthCm}x${params.size.heightCm} cm does not fit an A3 sheet (${PILLOW_SHEET_WIDTH_CM}x${PILLOW_SHEET_HEIGHT_CM} cm)`,
    );
  }
  return computeFlatSheetLayout({ count: params.count, size: params.size, geometry: PILLOW_SHEET_GEOMETRY, dpi });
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
