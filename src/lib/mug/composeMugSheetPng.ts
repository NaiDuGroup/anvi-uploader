"use strict";

/**
 * Browser-side composer that lays mug designs onto a single A4 sublimation
 * sheet. Pure DOM: `createImageBitmap` + `<canvas>`, same shape as the
 * notebook / pen / freepack composers.
 *
 * The geometry follows the mug's own print area (`printWidthCm` x
 * `printHeightCm` from the order line's mug snapshot, default
 * `MUG_DEFAULT_PRINT` = 21 x 9.6 cm):
 *
 *   - sheet: A4 portrait, 21 x 29.7 cm
 *   - cut box: the design plus trim allowance — 1.5 cm on each wrap-seam end
 *     (the design's short sides) and 0.1 cm top and bottom
 *   - as many cut boxes as fit, 0.2 cm apart, the grid centred on the sheet;
 *     the boxes stand rotated 90° or lie as printed, whichever fits more
 *     (rotated on a tie)
 *
 * The standard 21 x 9.6 cm mug gives 24 x 9.8 cm boxes, rotated, two side by
 * side: at 300 DPI a 2480 x 3508 px sheet with 1157 x 2835 px cut boxes at
 * x = 71 / 1252, y = 336. The 17 x 7 cm mug gives 20 x 7.2 cm boxes, four
 * stacked as printed. Each box carries a 1 px black outline on its boundary
 * so the operator sees where to trim.
 *
 * Sources are *not* drawn 1:1 (the notebook composer's rule). Studio files
 * come in at the right ratio but arbitrary pixel sizes and DPI, so every tile
 * is scaled to fit the design area and centred; tiles whose aspect ratio
 * drifts from the design's are reported through `warnings`.
 */

import { DEFAULT_DPI, MUG_DEFAULT_PRINT, cmToPx } from "@/lib/printDimensions";
import { isoDateStampLocal } from "@/lib/notebook/parseNotebookColorFromFileName";
import {
  dpiToPixelsPerMeter,
  injectPngPhysChunk,
} from "@/lib/notebook/pngPhysChunk";

// ─── Public constants ───────────────────────────────────────────────────────

/** The sublimation printer expects 300 DPI; written into the `pHYs` chunk. */
export const MUG_SHEET_DPI = DEFAULT_DPI;

/** A4 portrait. */
export const MUG_SHEET_WIDTH_CM = 21.0;
export const MUG_SHEET_HEIGHT_CM = 29.7;

/** Default artwork size (matches `MUG_DEFAULT_PRINT`), for mugs without their own. */
export const MUG_DESIGN_WIDTH_CM = MUG_DEFAULT_PRINT.widthCm;
export const MUG_DESIGN_HEIGHT_CM = MUG_DEFAULT_PRINT.heightCm;

/**
 * Trim allowance added to every design: 1.5 cm on each wrap-seam end (left and
 * right of the artwork), 0.1 cm top and bottom. The outline is drawn on the
 * resulting cut box, not on the design itself.
 */
export const MUG_CUT_ALLOWANCE_END_CM = 1.5;
export const MUG_CUT_ALLOWANCE_EDGE_CM = 0.1;

function roundCm(cm: number): number {
  return Math.round(cm * 1000) / 1000;
}

/** Cut box of the default 21 x 9.6 cm design: 24 x 9.8 cm. */
export const MUG_CUT_BOX_WIDTH_CM = roundCm(
  MUG_DESIGN_WIDTH_CM + 2 * MUG_CUT_ALLOWANCE_END_CM,
);
export const MUG_CUT_BOX_HEIGHT_CM = roundCm(
  MUG_DESIGN_HEIGHT_CM + 2 * MUG_CUT_ALLOWANCE_EDGE_CM,
);

/** Gap between neighbouring cut boxes. */
export const MUG_SHEET_GAP_CM = 0.2;

/**
 * Slots per sheet for the default 21 x 9.6 cm mug; other sizes get their own
 * count (`mugSheetCapacity`). A tail sheet fills only the last slots.
 */
export const MUG_SHEET_SLOTS = 2;
export const MUG_SHEET_MIN_FILES = 1;
export const MUG_SHEET_MAX_FILES = MUG_SHEET_SLOTS;

/** Hairline trim guide. Drawn fully inside the box so it never touches a neighbour. */
export const MUG_CUT_LINE_PX = 1;
export const MUG_CUT_LINE_COLOR = "#000000";
/** Physical paper — the sheet is opaque white, not transparent. */
export const MUG_SHEET_BACKGROUND = "#ffffff";

/** Accepted MIME types for input tiles. */
export const MUG_SHEET_ACCEPT_MIME: readonly string[] = [
  "image/png",
  "image/jpeg",
];

/**
 * Relative tolerance on the source aspect ratio before we flag a tile. The
 * target is the design's own ratio (21 / 9.6 = 2.1875, 17 / 7 ≈ 2.43); 2 %
 * covers rounding in exported files without letting a genuinely wrong crop
 * through unnoticed.
 */
export const MUG_ASPECT_TOLERANCE = 0.02;
const ASPECT_TOLERANCE = MUG_ASPECT_TOLERANCE;

/** A mug's print area (design size), unrotated: width runs around the mug. */
export interface MugPrintSizeCm {
  widthCm: number;
  heightCm: number;
}

/** The default 21 x 9.6 cm design. */
export const MUG_DEFAULT_DESIGN_SIZE: MugPrintSizeCm = {
  widthCm: MUG_DESIGN_WIDTH_CM,
  heightCm: MUG_DESIGN_HEIGHT_CM,
};

/** A usable print size, or the default when missing / not positive. */
export function normalizeMugPrintSize(
  size: Partial<MugPrintSizeCm> | null | undefined,
): MugPrintSizeCm {
  const w = size?.widthCm;
  const h = size?.heightCm;
  if (
    typeof w === "number" &&
    typeof h === "number" &&
    Number.isFinite(w) &&
    Number.isFinite(h) &&
    w > 0 &&
    h > 0
  ) {
    return { widthCm: w, heightCm: h };
  }
  return MUG_DEFAULT_DESIGN_SIZE;
}

/** Stable key for grouping mugs by print size ("21x9.6"). */
export function mugPrintSizeKey(size: MugPrintSizeCm): string {
  return `${roundCm(size.widthCm)}x${roundCm(size.heightCm)}`;
}

/** Design + trim allowance, unrotated (24 x 9.8 for 21 x 9.6, 20 x 7.2 for 17 x 7). */
export function mugCutBoxCm(size: MugPrintSizeCm): MugPrintSizeCm {
  return {
    widthCm: roundCm(size.widthCm + 2 * MUG_CUT_ALLOWANCE_END_CM),
    heightCm: roundCm(size.heightCm + 2 * MUG_CUT_ALLOWANCE_EDGE_CM),
  };
}

/** Design width / height — the aspect ratio studio files are checked against. */
export function mugDesignAspect(
  size: Partial<MugPrintSizeCm> | null | undefined,
): number {
  const s = normalizeMugPrintSize(size);
  return s.widthCm / s.heightCm;
}

// ─── Types ──────────────────────────────────────────────────────────────────

export interface MugSheetSlot {
  /**
   * Zero-based position on the sheet in reading order (row by row, left to
   * right; for the default mug 0 = left, 1 = right). Not the position in
   * `slots`: a one-tile default sheet holds a single slot with `index === 1`.
   */
  index: number;
  /** Cut box as placed on the sheet (narrow and tall when `rotated`). */
  cutXPx: number;
  cutYPx: number;
  cutWidthPx: number;
  cutHeightPx: number;
  /** Design area centred inside the cut box, same orientation. */
  designXPx: number;
  designYPx: number;
  designWidthPx: number;
  designHeightPx: number;
}

export interface MugSheetLayout {
  dpi: number;
  sheetWidthPx: number;
  sheetHeightPx: number;
  /** Design size these slots were laid out for (unrotated). */
  designSizeCm: MugPrintSizeCm;
  /** Cut box size (unrotated). */
  cutBoxCm: MugPrintSizeCm;
  /** true: boxes turned 90° (artwork top along the sheet's right edge). */
  rotated: boolean;
  columns: number;
  rows: number;
  /** Slots on a full sheet (`columns * rows`). */
  capacity: number;
  /** Gap between neighbouring cut boxes, in pixels. */
  gapPx: number;
  /** Margin left of the grid — identical for every count. */
  marginXPx: number;
  /** Margin above the grid — identical for every count. */
  marginYPx: number;
  slots: MugSheetSlot[];
}

export interface MugSheetTileWarning {
  index: number;
  sourceWidthPx: number;
  sourceHeightPx: number;
  /** Source width / height. Target is the design's width / height. */
  aspectRatio: number;
}

export interface ComposeMugSheetResult {
  blob: Blob;
  mimeType: "image/png";
  widthPx: number;
  heightPx: number;
  /** Always {@link MUG_SHEET_DPI}. */
  dpi: number;
  layout: MugSheetLayout;
  /** Tiles whose aspect ratio drifted beyond {@link ASPECT_TOLERANCE}. */
  warnings: MugSheetTileWarning[];
}

// ─── Pure geometry ──────────────────────────────────────────────────────────

/** Design size in its natural (unrotated) orientation, in pixels. */
export function mugDesignPx(
  dpi: number = MUG_SHEET_DPI,
  size: MugPrintSizeCm = MUG_DEFAULT_DESIGN_SIZE,
): {
  width: number;
  height: number;
} {
  return {
    width: cmToPx(size.widthCm, dpi),
    height: cmToPx(size.heightCm, dpi),
  };
}

interface MugSheetGrid {
  rotated: boolean;
  columns: number;
  rows: number;
  /** Cut box and design as placed on the sheet (after rotation). */
  cutWidthPx: number;
  cutHeightPx: number;
  designWidthPx: number;
  designHeightPx: number;
}

export function fitCount(lengthPx: number, boxPx: number, gapPx: number): number {
  if (boxPx > lengthPx) return 0;
  return Math.floor((lengthPx + gapPx) / (boxPx + gapPx));
}

/**
 * Pick the orientation that fits the most cut boxes on the sheet. Rotated
 * (the long side down the sheet) wins a tie, which keeps the default mug on
 * its historical two-up layout.
 */
function pickMugSheetGrid(
  size: MugPrintSizeCm,
  dpi: number,
  sheetWidthPx: number,
  sheetHeightPx: number,
  gapPx: number,
): MugSheetGrid | null {
  const cut = mugCutBoxCm(size);
  const cutAlongPx = cmToPx(cut.widthCm, dpi);
  const cutAcrossPx = cmToPx(cut.heightCm, dpi);
  const designAlongPx = cmToPx(size.widthCm, dpi);
  const designAcrossPx = cmToPx(size.heightCm, dpi);

  const rotated: MugSheetGrid = {
    rotated: true,
    columns: fitCount(sheetWidthPx, cutAcrossPx, gapPx),
    rows: fitCount(sheetHeightPx, cutAlongPx, gapPx),
    cutWidthPx: cutAcrossPx,
    cutHeightPx: cutAlongPx,
    designWidthPx: designAcrossPx,
    designHeightPx: designAlongPx,
  };
  const upright: MugSheetGrid = {
    rotated: false,
    columns: fitCount(sheetWidthPx, cutAlongPx, gapPx),
    rows: fitCount(sheetHeightPx, cutAcrossPx, gapPx),
    cutWidthPx: cutAlongPx,
    cutHeightPx: cutAcrossPx,
    designWidthPx: designAlongPx,
    designHeightPx: designAcrossPx,
  };
  const rotatedCount = rotated.columns * rotated.rows;
  const uprightCount = upright.columns * upright.rows;
  if (rotatedCount === 0 && uprightCount === 0) return null;
  return uprightCount > rotatedCount ? upright : rotated;
}

/** How many mugs of this print size one A4 sheet holds (0 = does not fit). */
export function mugSheetCapacity(
  size?: Partial<MugPrintSizeCm> | null,
  dpi: number = MUG_SHEET_DPI,
): number {
  const grid = pickMugSheetGrid(
    normalizeMugPrintSize(size),
    dpi,
    cmToPx(MUG_SHEET_WIDTH_CM, dpi),
    cmToPx(MUG_SHEET_HEIGHT_CM, dpi),
    cmToPx(MUG_SHEET_GAP_CM, dpi),
  );
  return grid ? grid.columns * grid.rows : 0;
}

/**
 * Slot positions for a `count`-tile sheet of one print size (`designSize`,
 * default 21 x 9.6 cm). Side-effect free so the UI preview can run it before
 * any file has been decoded.
 *
 * Margins are always computed for a full sheet, so a tail sheet's boxes land
 * on exactly the same coordinates as a full one's and the operator trims
 * every sheet the same way. A tail sheet fills the last slots, so a lone
 * default-size tile sits against the right edge.
 */
export function computeMugSheetLayout(params: {
  count: number;
  dpi?: number;
  designSize?: Partial<MugPrintSizeCm> | null;
}): MugSheetLayout {
  const { count } = params;
  const dpi = params.dpi ?? MUG_SHEET_DPI;
  const designSizeCm = normalizeMugPrintSize(params.designSize);

  if (!Number.isInteger(count)) {
    throw new Error(`Mug count must be an integer, got ${count}`);
  }
  if (dpi <= 0) {
    throw new Error(`DPI must be positive, got ${dpi}`);
  }

  const sheetWidthPx = cmToPx(MUG_SHEET_WIDTH_CM, dpi);
  const sheetHeightPx = cmToPx(MUG_SHEET_HEIGHT_CM, dpi);
  const gapPx = cmToPx(MUG_SHEET_GAP_CM, dpi);

  const grid = pickMugSheetGrid(
    designSizeCm,
    dpi,
    sheetWidthPx,
    sheetHeightPx,
    gapPx,
  );
  if (!grid) {
    const cut = mugCutBoxCm(designSizeCm);
    throw new Error(
      `Cut box ${cut.widthCm}x${cut.heightCm} cm does not fit the sheet (${MUG_SHEET_WIDTH_CM}x${MUG_SHEET_HEIGHT_CM} cm)`,
    );
  }
  const capacity = grid.columns * grid.rows;
  if (count < MUG_SHEET_MIN_FILES || count > capacity) {
    throw new Error(
      `Mug count must be between ${MUG_SHEET_MIN_FILES} and ${capacity}, got ${count}`,
    );
  }

  const {
    columns,
    rows,
    cutWidthPx,
    cutHeightPx,
    designWidthPx,
    designHeightPx,
  } = grid;
  const blockWidthPx = columns * cutWidthPx + (columns - 1) * gapPx;
  const blockHeightPx = rows * cutHeightPx + (rows - 1) * gapPx;

  // Sub-pixel remainders go to the right / bottom margin.
  const marginXPx = Math.floor((sheetWidthPx - blockWidthPx) / 2);
  const marginYPx = Math.floor((sheetHeightPx - blockHeightPx) / 2);
  const insetXPx = Math.floor((cutWidthPx - designWidthPx) / 2);
  const insetYPx = Math.floor((cutHeightPx - designHeightPx) / 2);

  const slots: MugSheetSlot[] = [];
  const firstSlot = capacity - count;
  for (let i = 0; i < count; i += 1) {
    const slotIndex = firstSlot + i;
    const col = slotIndex % columns;
    const row = Math.floor(slotIndex / columns);
    const cutXPx = marginXPx + col * (cutWidthPx + gapPx);
    const cutYPx = marginYPx + row * (cutHeightPx + gapPx);
    slots.push({
      index: slotIndex,
      cutXPx,
      cutYPx,
      cutWidthPx,
      cutHeightPx,
      designXPx: cutXPx + insetXPx,
      designYPx: cutYPx + insetYPx,
      designWidthPx,
      designHeightPx,
    });
  }

  return {
    dpi,
    sheetWidthPx,
    sheetHeightPx,
    designSizeCm,
    cutBoxCm: mugCutBoxCm(designSizeCm),
    rotated: grid.rotated,
    columns,
    rows,
    capacity,
    gapPx,
    marginXPx,
    marginYPx,
    slots,
  };
}

// ─── DOM helpers (mirrors composeNotebookBatchPng.ts; shared with the pillow sheets) ───

export async function loadImageBitmap(
  file: File,
): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === "function") {
    return createImageBitmap(file, { imageOrientation: "from-image" });
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function disposeBitmap(bitmap: ImageBitmap | HTMLImageElement): void {
  if (typeof ImageBitmap !== "undefined" && bitmap instanceof ImageBitmap) {
    bitmap.close?.();
  }
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error("canvas.toBlob returned null"));
        return;
      }
      resolve(blob);
    }, "image/png");
  });
}

export function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
}

// ─── Compose ───────────────────────────────────────────────────────────────

/**
 * Compose `files` into one A4 sheet PNG. All files share one print size
 * (`options.designSize`, default 21 x 9.6 cm) — mugs of different sizes go on
 * separate sheets. Each tile is rotated 90° clockwise when the layout is
 * rotated, scaled to fit the design area without distortion, centred in its
 * cut box, and framed by the trim outline.
 */
export async function composeMugSheetPng(
  files: readonly File[],
  options: { designSize?: Partial<MugPrintSizeCm> | null } = {},
): Promise<ComposeMugSheetResult> {
  const layout = computeMugSheetLayout({
    count: files.length,
    designSize: options.designSize,
  });
  const design = mugDesignPx(layout.dpi, layout.designSizeCm);
  const targetAspect = design.width / design.height;

  const bitmaps: Array<ImageBitmap | HTMLImageElement> = [];
  try {
    for (const file of files) {
      bitmaps.push(await loadImageBitmap(file));
    }

    const canvas = document.createElement("canvas");
    canvas.width = layout.sheetWidthPx;
    canvas.height = layout.sheetHeightPx;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) {
      throw new Error("2D canvas context is unavailable");
    }

    ctx.fillStyle = MUG_SHEET_BACKGROUND;
    ctx.fillRect(0, 0, layout.sheetWidthPx, layout.sheetHeightPx);
    // Tiles are rescaled here (unlike the UV composers), so smoothing stays on.
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const warnings: MugSheetTileWarning[] = [];
    for (let i = 0; i < bitmaps.length; i += 1) {
      const bitmap = bitmaps[i]!;
      const slot = layout.slots[i]!;
      const sourceWidthPx = bitmap.width;
      const sourceHeightPx = bitmap.height;
      if (sourceWidthPx === 0 || sourceHeightPx === 0) {
        throw new Error(`Tile #${i + 1} decoded to zero dimensions`);
      }

      const aspectRatio = sourceWidthPx / sourceHeightPx;
      if (
        Math.abs(aspectRatio - targetAspect) / targetAspect > ASPECT_TOLERANCE
      ) {
        warnings.push({ index: i, sourceWidthPx, sourceHeightPx, aspectRatio });
      }

      if (layout.rotated) {
        drawRotatedContain(ctx, bitmap, slot, design);
      } else {
        drawUprightContain(ctx, bitmap, slot);
      }
      drawCutOutline(ctx, slot);
    }

    const rawBlob = await canvasToPngBlob(canvas);
    const rawBytes = new Uint8Array(await rawBlob.arrayBuffer());
    const ppm = dpiToPixelsPerMeter(layout.dpi);
    const withDpi = injectPngPhysChunk(rawBytes, ppm, ppm);
    const blob = new Blob([toArrayBuffer(withDpi)], { type: "image/png" });

    return {
      blob,
      mimeType: "image/png",
      widthPx: layout.sheetWidthPx,
      heightPx: layout.sheetHeightPx,
      dpi: layout.dpi,
      layout,
      warnings,
    };
  } finally {
    for (const bitmap of bitmaps) disposeBitmap(bitmap);
  }
}

/**
 * Draw `bitmap` rotated 90° clockwise into the slot's design area, scaled to
 * contain (aspect preserved) and centred.
 *
 * The transform puts the local origin at the top-right corner of the design
 * rect and rotates +90°, so the unrotated artwork box `(0, 0, design.width,
 * design.height)` lands exactly on `(designXPx, designYPx, designWidthPx,
 * designHeightPx)` and the artwork's top edge ends up along the right edge of
 * the sheet.
 */
export function drawRotatedContain(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap | HTMLImageElement,
  slot: Omit<MugSheetSlot, "index">,
  design: { width: number; height: number },
): void {
  const scale = Math.min(
    design.width / bitmap.width,
    design.height / bitmap.height,
  );
  const drawWidth = bitmap.width * scale;
  const drawHeight = bitmap.height * scale;
  const offsetX = (design.width - drawWidth) / 2;
  const offsetY = (design.height - drawHeight) / 2;

  ctx.save();
  ctx.translate(slot.designXPx + slot.designWidthPx, slot.designYPx);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(bitmap, offsetX, offsetY, drawWidth, drawHeight);
  ctx.restore();
}

/** Draw `bitmap` unrotated into the slot's design area, contained and centred. */
export function drawUprightContain(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap | HTMLImageElement,
  slot: Omit<MugSheetSlot, "index">,
): void {
  const scale = Math.min(
    slot.designWidthPx / bitmap.width,
    slot.designHeightPx / bitmap.height,
  );
  const drawWidth = bitmap.width * scale;
  const drawHeight = bitmap.height * scale;
  ctx.drawImage(
    bitmap,
    slot.designXPx + (slot.designWidthPx - drawWidth) / 2,
    slot.designYPx + (slot.designHeightPx - drawHeight) / 2,
    drawWidth,
    drawHeight,
  );
}

/**
 * Stroke the trim guide on the cut box boundary. The rect is inset by half a
 * pixel so the 1 px line renders crisp and sits entirely inside the box.
 */
export function drawCutOutline(
  ctx: CanvasRenderingContext2D,
  slot: Omit<MugSheetSlot, "index">,
): void {
  const half = MUG_CUT_LINE_PX / 2;
  ctx.save();
  ctx.strokeStyle = MUG_CUT_LINE_COLOR;
  ctx.lineWidth = MUG_CUT_LINE_PX;
  ctx.strokeRect(
    slot.cutXPx + half,
    slot.cutYPx + half,
    slot.cutWidthPx - MUG_CUT_LINE_PX,
    slot.cutHeightPx - MUG_CUT_LINE_PX,
  );
  ctx.restore();
}

// ─── Output file name ───────────────────────────────────────────────────────

/**
 * `mug-sheet_<order1>_<order2>_<YYYYMMDD>.png`. Mug file names carry no colour
 * metadata (unlike notebook covers), so slots are keyed by order number with
 * a positional fallback when the order is unknown.
 */
export function buildMugSheetFileName(
  orderNumbers: readonly (number | null)[],
  date: Date = new Date(),
): string {
  const slots = orderNumbers.map((n, i) =>
    n === null ? `slot${i + 1}` : String(n),
  );
  return `mug-sheet_${slots.join("_")}_${isoDateStampLocal(date)}.png`;
}
