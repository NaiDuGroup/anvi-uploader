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
 * Mugs of different print sizes may share a sheet when that saves paper
 * (owner, 2026-12-18; before, sizes were never mixed): one 21 x 9.6 and one
 * 17 x 7 go side by side on one A4 — see `computeMugMixedSheetLayout`. A
 * sheet of one size keeps the grid above exactly.
 *
 * Sources are *not* drawn 1:1 (the notebook composer's rule). Studio files
 * come in at the right ratio but arbitrary pixel sizes and DPI, so every tile
 * is scaled to fit the design area and centred; tiles whose aspect ratio
 * drifts from the design's are reported through `warnings`.
 *
 * A file that stands across its design area (1134 x 2480 px for a 21 x 9.6 cm
 * mug: the design turned 90°, which the upload check accepts) gets a quarter
 * turn first (`mugTileQuarterTurn`), so it fills the wrap instead of printing
 * as a narrow sideways band. Every turned tile is reported through `turned`:
 * which way its top was is a guess.
 */

import { DEFAULT_DPI, MUG_DEFAULT_PRINT, cmToPx } from "@/lib/printDimensions";
import { shouldTurnArtworkInSlot } from "@/lib/largeFormat/artworkTurn";
import { isoDateStampLocal } from "@/lib/notebook/parseNotebookColorFromFileName";
import {
  dpiToPixelsPerMeter,
  injectPngPhysChunk,
} from "@/lib/notebook/pngPhysChunk";
import {
  drawMugBoxWithTabOutline,
  drawMugLabelTabContent,
  mugLabelTabs,
  type MugLabelTab,
  type MugSheetTabContent,
} from "./mugSheetLabel";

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
 * count (`mugSheetCapacity`). A tail sheet fills only some slots.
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

/** The print size was typed the other way round (9.6 x 21): the wrap runs along the width. */
export function mugPrintSizeTurned(size: Partial<MugPrintSizeCm> | null | undefined): boolean {
  const w = size?.widthCm;
  const h = size?.heightCm;
  return typeof w === "number" && typeof h === "number" && w > 0 && h > w;
}

/**
 * A usable print size, or the default when missing / not positive. The wrap
 * always runs along the width (the long side, around the mug): a size typed
 * the other way round (9.6 x 21) is read as 21 x 9.6, so stored data that
 * has it so still lays out 2 per A4 with the seam allowance on the short sides.
 */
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
    return h > w ? { widthCm: h, heightCm: w } : { widthCm: w, heightCm: h };
  }
  return MUG_DEFAULT_DESIGN_SIZE;
}

/** Stable key for grouping mugs by print size ("21x9.6"). */
export function mugPrintSizeKey(size: MugPrintSizeCm): string {
  return `${roundCm(size.widthCm)}x${roundCm(size.heightCm)}`;
}

/** Design + trim allowance, unrotated (24 x 9.8 for 21 x 9.6, 20 x 7.2 for 17 x 7; the seam ends are the short sides). */
export function mugCutBoxCm(raw: MugPrintSizeCm): MugPrintSizeCm {
  const size = normalizeMugPrintSize(raw);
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

/**
 * The quarter turn a `widthPx` x `heightPx` file gets before it is laid as
 * the design of `designSize`: staff's choice, else (`auto`) the shared turn
 * rule (`shouldTurnArtworkInSlot`) against the design area as it lies, wrap
 * along the width — a file that clearly stands across it is turned
 * {@link MUG_AUTO_TURN}, a nearly square one stays. The sheet's own turn of
 * the box comes on top of this. Pure.
 */
export function mugTileQuarterTurn(
  widthPx: number,
  heightPx: number,
  designSize: Partial<MugPrintSizeCm> | null | undefined,
  choice: MugTileTurnChoice = "auto",
): MugQuarterTurn {
  if (choice === "cw") return 1;
  if (choice === "ccw") return -1;
  if (choice === "none" || !(widthPx > 0) || !(heightPx > 0)) return 0;
  const size = normalizeMugPrintSize(designSize);
  return shouldTurnArtworkInSlot(widthPx, heightPx, { ...size, rotated: false }) ? MUG_AUTO_TURN : 0;
}

/** Width / height of a file as it is laid into the design, after its quarter turn. */
export function mugLaidAspect(widthPx: number, heightPx: number, turn: MugQuarterTurn): number {
  return turn === 0 ? widthPx / heightPx : heightPx / widthPx;
}

/** The laid file's proportions differ from the design's by more than {@link MUG_ASPECT_TOLERANCE}: white fields stay. */
export function mugAspectDrifts(
  laidAspect: number,
  designSize: Partial<MugPrintSizeCm> | null | undefined,
): boolean {
  const target = mugDesignAspect(designSize);
  return Math.abs(laidAspect - target) / target > ASPECT_TOLERANCE;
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
  /**
   * Width / height of the file as it is laid into the design (after its
   * quarter turn, if any). Target is the design's width / height.
   */
  aspectRatio: number;
}

/**
 * How one tile is turned before it is laid as the design: `auto` = by its
 * proportions ({@link mugTileQuarterTurn}); `cw` / `ccw` = a quarter turn
 * clockwise / counter-clockwise chosen by staff; `none` = as it is.
 */
export type MugTileTurnChoice = "auto" | "cw" | "ccw" | "none";

/** Quarter turns clockwise given to a file before it is laid as the design: 1 clockwise, -1 counter-clockwise. */
export type MugQuarterTurn = -1 | 0 | 1;

/**
 * The way an automatic turn goes: counter-clockwise. Which way a standing
 * mug file was turned cannot be told from its pixels; we take its top to lie
 * along its right edge — the way our own sheets lay a standard mug (top
 * towards the sheet's right edge) and the way sheet-ready A4 mug templates
 * come — and turn it back counter-clockwise. On a standard sheet (boxes
 * turned clockwise) such a file is then drawn exactly as it was drawn. Every
 * automatic turn is reported, since the top may be on the other side.
 */
export const MUG_AUTO_TURN: MugQuarterTurn = -1;

/** A tile that was turned a quarter before it was laid as the design. */
export interface MugSheetTileTurn {
  index: number;
  direction: "cw" | "ccw";
  /** true: decided by the file's proportions; false: chosen by staff. */
  auto: boolean;
  sourceWidthPx: number;
  sourceHeightPx: number;
}

export interface ComposeMugSheetResult {
  blob: Blob;
  mimeType: "image/png";
  widthPx: number;
  heightPx: number;
  /** Always {@link MUG_SHEET_DPI}. */
  dpi: number;
  layout: MugSheetPlacement;
  /** Label tab of each file (null = none), in input order. */
  tabs: (MugLabelTab | null)[];
  /** Tiles whose aspect ratio drifted beyond {@link ASPECT_TOLERANCE}. */
  warnings: MugSheetTileWarning[];
  /** Tiles given a quarter turn (their top may be on either side: staff check it). */
  turned: MugSheetTileTurn[];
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
 * every sheet the same way. Where the boxes are stacked in rows (17 x 7 cm) a
 * tail sheet fills from the top, which leaves the rest of the paper free and
 * lets the workshop print on offcuts. A one-row sheet fills from the right, so
 * a lone default-size tile sits against the right edge.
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
  // Stacked rows fill from the top edge down, so a part-filled sheet can be
  // printed on a paper offcut; a single row stays against the right edge.
  const firstSlot = rows > 1 ? 0 : capacity - count;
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

// ─── Mixed print sizes on one sheet ─────────────────────────────────────────
//
// When a batch leaves, say, one 21 x 9.6 cm mug and one 17 x 7 cm mug, the
// two go on ONE sheet instead of a half-empty sheet each (owner, 2026-12-18).
// A mixed sheet is a row of columns, left to right; each column holds cut
// boxes of one print size in one orientation, stacked top to bottom. The
// columns stand 0.2 cm apart and are centred on the sheet as a block; each
// column is centred top to bottom. 21 x 9.6 + 17 x 7: a 9.8 cm column with
// the big mug turned 90° (as on its own sheet) and a 7.2 cm column with the
// small mug turned the same way, 17.4 cm wide in all.
//
// A sheet of one size never uses this: it keeps `computeMugSheetLayout`, so
// its trim stays exactly as before.

/** One kind of column: cut boxes of one print size, turned or as printed. */
export interface MugSheetColumnOption {
  /** Index into the list of sizes the options were built for. */
  size: number;
  rotated: boolean;
  /** Cut box and design as placed on the sheet (after rotation). */
  cutWidthPx: number;
  cutHeightPx: number;
  designWidthPx: number;
  designHeightPx: number;
  /** Boxes one column holds, top to bottom. */
  capacity: number;
}

/** Columns can't get narrower than ~3 cm, so 12 is never a real limit on A4. */
const MAX_MIXED_COLUMNS = 12;

function mugSheetGeometryPx(dpi: number) {
  return {
    sheetWidthPx: cmToPx(MUG_SHEET_WIDTH_CM, dpi),
    sheetHeightPx: cmToPx(MUG_SHEET_HEIGHT_CM, dpi),
    gapPx: cmToPx(MUG_SHEET_GAP_CM, dpi),
  };
}

function mugColumnOptions(
  sizes: readonly MugPrintSizeCm[],
  dpi: number,
): MugSheetColumnOption[] {
  const { sheetHeightPx, gapPx } = mugSheetGeometryPx(dpi);
  const out: MugSheetColumnOption[] = [];
  sizes.forEach((size, i) => {
    const cut = mugCutBoxCm(size);
    const along = { cut: cmToPx(cut.widthCm, dpi), design: cmToPx(size.widthCm, dpi) };
    const across = { cut: cmToPx(cut.heightCm, dpi), design: cmToPx(size.heightCm, dpi) };
    // Turned first (the big mug's own orientation), then as printed.
    for (const rotated of [true, false]) {
      const w = rotated ? across : along;
      const h = rotated ? along : across;
      const capacity = fitCount(sheetHeightPx, h.cut, gapPx);
      if (capacity < 1) continue;
      out.push({
        size: i,
        rotated,
        cutWidthPx: w.cut,
        cutHeightPx: h.cut,
        designWidthPx: w.design,
        designHeightPx: h.design,
        capacity,
      });
    }
  });
  return out;
}

/**
 * Every row of columns that fits across the sheet, for these sizes. Columns
 * come in a fixed order (by size, turned before upright), so each set is
 * listed once.
 */
export function mugMixedSheetConfigs(
  sizes: readonly MugPrintSizeCm[],
  dpi: number = MUG_SHEET_DPI,
): MugSheetColumnOption[][] {
  const { sheetWidthPx, gapPx } = mugSheetGeometryPx(dpi);
  const options = mugColumnOptions(sizes, dpi);
  const configs: MugSheetColumnOption[][] = [];
  const cols: MugSheetColumnOption[] = [];
  const walk = (from: number, widthPx: number) => {
    if (cols.length > 0) configs.push([...cols]);
    if (cols.length >= MAX_MIXED_COLUMNS) return;
    for (let o = from; o < options.length; o += 1) {
      const next = widthPx + (cols.length > 0 ? gapPx : 0) + options[o]!.cutWidthPx;
      if (next > sheetWidthPx) continue;
      cols.push(options[o]!);
      walk(o, next);
      cols.pop();
    }
  };
  walk(0, 0);
  return configs;
}

/** Boxes of each size a row of columns holds. */
function configCapacity(config: readonly MugSheetColumnOption[], sizeCount: number): number[] {
  const cap = new Array<number>(sizeCount).fill(0);
  for (const col of config) cap[col.size] += col.capacity;
  return cap;
}

/**
 * What a mixed sheet can hold: one vector per row of columns that puts two or
 * more of these sizes side by side (for 21 x 9.6 + 17 x 7 only [1, 1]).
 */
export function mugMixedSheetCapacities(
  sizes: readonly MugPrintSizeCm[],
  dpi: number = MUG_SHEET_DPI,
): number[][] {
  const seen = new Set<string>();
  const out: number[][] = [];
  for (const config of mugMixedSheetConfigs(sizes, dpi)) {
    const cap = configCapacity(config, sizes.length);
    if (cap.filter((n) => n > 0).length < 2) continue;
    const key = cap.join(",");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cap);
  }
  return out;
}

/** A placed box with its own print size and orientation. */
export interface MugPlacedSlot extends MugSheetSlot {
  rotated: boolean;
  /** The print size this box was laid out for (unrotated). */
  designSizeCm: MugPrintSizeCm;
}

/** Where every file of one sheet goes, whatever the mix of sizes. */
export interface MugSheetPlacement {
  dpi: number;
  sheetWidthPx: number;
  sheetHeightPx: number;
  gapPx: number;
  /** false: one print size, the grid of `computeMugSheetLayout`; true: columns per size. */
  mixed: boolean;
  /** One per input file, in input order. */
  slots: MugPlacedSlot[];
}

/**
 * Slot positions for one sheet holding mugs of different print sizes, one
 * entry of `sizes` per file. Picks the row of columns with the fewest columns
 * (then the narrowest) that holds them all; throws when none does.
 */
export function computeMugMixedSheetLayout(params: {
  sizes: readonly (Partial<MugPrintSizeCm> | null | undefined)[];
  dpi?: number;
}): MugSheetPlacement {
  const dpi = params.dpi ?? MUG_SHEET_DPI;
  if (dpi <= 0) throw new Error(`DPI must be positive, got ${dpi}`);
  if (params.sizes.length < 1) throw new Error("A mug sheet needs at least one file");
  const { sheetWidthPx, sheetHeightPx, gapPx } = mugSheetGeometryPx(dpi);

  // Distinct sizes in order of first appearance → that is the column order.
  const distinct: MugPrintSizeCm[] = [];
  const keys: string[] = [];
  const sizeOfTile = params.sizes.map((raw) => {
    const size = normalizeMugPrintSize(raw);
    const key = mugPrintSizeKey(size);
    let at = keys.indexOf(key);
    if (at < 0) {
      at = keys.length;
      keys.push(key);
      distinct.push(size);
    }
    return at;
  });
  const need = new Array<number>(distinct.length).fill(0);
  for (const s of sizeOfTile) need[s] += 1;

  const widthOf = (config: readonly MugSheetColumnOption[]) =>
    config.reduce((w, c) => w + c.cutWidthPx, 0) + (config.length - 1) * gapPx;
  let chosen: MugSheetColumnOption[] | null = null;
  for (const config of mugMixedSheetConfigs(distinct, dpi)) {
    const cap = configCapacity(config, distinct.length);
    if (!need.every((n, i) => cap[i]! >= n)) continue;
    if (
      !chosen ||
      config.length < chosen.length ||
      (config.length === chosen.length && widthOf(config) < widthOf(chosen))
    ) {
      chosen = config;
    }
  }
  if (!chosen) {
    throw new Error(
      `Mugs ${keys.map((k, i) => `${need[i]} × ${k} cm`).join(" + ")} do not fit one sheet`,
    );
  }

  // Fill each column with the next files of its size, top to bottom.
  const queues = distinct.map((_, s) => sizeOfTile.flatMap((t, i) => (t === s ? [i] : [])));
  const filled = chosen
    .map((col) => ({ col, tiles: queues[col.size]!.splice(0, col.capacity) }))
    .filter((c) => c.tiles.length > 0);
  const blockWidthPx =
    filled.reduce((w, c) => w + c.col.cutWidthPx, 0) + (filled.length - 1) * gapPx;
  const marginXPx = Math.floor((sheetWidthPx - blockWidthPx) / 2);

  const slots: MugPlacedSlot[] = new Array(params.sizes.length);
  let x = marginXPx;
  let index = 0;
  for (const { col, tiles } of filled) {
    const stackPx = tiles.length * col.cutHeightPx + (tiles.length - 1) * gapPx;
    const top = Math.floor((sheetHeightPx - stackPx) / 2);
    const insetX = Math.floor((col.cutWidthPx - col.designWidthPx) / 2);
    const insetY = Math.floor((col.cutHeightPx - col.designHeightPx) / 2);
    tiles.forEach((tile, row) => {
      const y = top + row * (col.cutHeightPx + gapPx);
      slots[tile] = {
        index: index++,
        rotated: col.rotated,
        designSizeCm: distinct[col.size]!,
        cutXPx: x,
        cutYPx: y,
        cutWidthPx: col.cutWidthPx,
        cutHeightPx: col.cutHeightPx,
        designXPx: x + insetX,
        designYPx: y + insetY,
        designWidthPx: col.designWidthPx,
        designHeightPx: col.designHeightPx,
      };
    });
    x += col.cutWidthPx + gapPx;
  }
  return { dpi, sheetWidthPx, sheetHeightPx, gapPx, mixed: true, slots };
}

/**
 * Placement for one sheet, one size per file: a single size keeps the
 * historical grid (`computeMugSheetLayout`, tail sheets included),
 * several sizes go into columns (`computeMugMixedSheetLayout`).
 */
export function computeMugSheetPlacement(params: {
  sizes: readonly (Partial<MugPrintSizeCm> | null | undefined)[];
  dpi?: number;
}): MugSheetPlacement {
  const sizes = params.sizes.map((s) => normalizeMugPrintSize(s));
  const oneSize = sizes.every((s) => mugPrintSizeKey(s) === mugPrintSizeKey(sizes[0] ?? MUG_DEFAULT_DESIGN_SIZE));
  if (!oneSize) return computeMugMixedSheetLayout({ sizes, dpi: params.dpi });
  const layout = computeMugSheetLayout({
    count: sizes.length,
    dpi: params.dpi,
    designSize: sizes[0],
  });
  return {
    dpi: layout.dpi,
    sheetWidthPx: layout.sheetWidthPx,
    sheetHeightPx: layout.sheetHeightPx,
    gapPx: layout.gapPx,
    mixed: false,
    slots: layout.slots.map((slot) => ({
      ...slot,
      rotated: layout.rotated,
      designSizeCm: layout.designSizeCm,
    })),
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
 * Compose `files` into one A4 sheet PNG. Each file has its own print size
 * (`options.designSizes[i]`, else `options.designSize`, default 21 x 9.6 cm):
 * one size keeps the historical grid, several sizes share the sheet in
 * columns (`computeMugSheetPlacement`). Each tile is first given its own
 * quarter turn when it stands across its design (`options.turns[i]`, default
 * `auto`: {@link mugTileQuarterTurn}), then rotated 90° clockwise when its
 * box is turned, scaled to fit its own design area without distortion,
 * centred in its cut box, and framed by the trim outline.
 */
export async function composeMugSheetPng(
  files: readonly File[],
  options: {
    designSize?: Partial<MugPrintSizeCm> | null;
    designSizes?: readonly (Partial<MugPrintSizeCm> | null | undefined)[];
    /** Per file; missing = `auto`. */
    turns?: readonly (MugTileTurnChoice | null | undefined)[];
    /**
     * Label tab per file (`mugSheetLabel.ts`): whom the transfer is for and
     * which mug. null / absent = no tab for that file; no labels at all (the
     * manual tool) = the sheet exactly as before.
     */
    labels?: readonly (MugSheetTabContent | null | undefined)[];
    /**
     * "frame-only": draw the tab outlines but leave the tabs blank — the
     * batch lays the words over the sheet in the PDF instead, so copies of one
     * design keep sharing one sheet image. Default: draw everything.
     */
    labelContent?: "draw" | "frame-only";
  } = {},
): Promise<ComposeMugSheetResult> {
  const layout = computeMugSheetPlacement({
    sizes: files.map((_, i) => options.designSizes?.[i] ?? options.designSize),
  });
  const hasLabels = options.labels?.some((l) => l != null) === true;
  const tabs: (MugLabelTab | null)[] = hasLabels
    ? mugLabelTabs(layout).map((tab, i) => (options.labels?.[i] ? tab : null))
    : layout.slots.map(() => null);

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
    const turned: MugSheetTileTurn[] = [];
    for (let i = 0; i < bitmaps.length; i += 1) {
      const bitmap = bitmaps[i]!;
      const slot = layout.slots[i]!;
      const sourceWidthPx = bitmap.width;
      const sourceHeightPx = bitmap.height;
      if (sourceWidthPx === 0 || sourceHeightPx === 0) {
        throw new Error(`Tile #${i + 1} decoded to zero dimensions`);
      }

      // Each tile against its own print size, as it lies after its own turn.
      const choice = options.turns?.[i] ?? "auto";
      const turn = mugTileQuarterTurn(sourceWidthPx, sourceHeightPx, slot.designSizeCm, choice);
      if (turn !== 0) {
        turned.push({
          index: i,
          direction: turn === 1 ? "cw" : "ccw",
          auto: choice === "auto",
          sourceWidthPx,
          sourceHeightPx,
        });
      }
      const design = mugDesignPx(layout.dpi, slot.designSizeCm);
      const targetAspect = design.width / design.height;
      const aspectRatio = mugLaidAspect(sourceWidthPx, sourceHeightPx, turn);
      if (
        Math.abs(aspectRatio - targetAspect) / targetAspect > ASPECT_TOLERANCE
      ) {
        warnings.push({ index: i, sourceWidthPx, sourceHeightPx, aspectRatio });
      }

      // The file's own turn, then the box's (clockwise when the box is turned).
      const quarters = (((slot.rotated ? 1 : 0) + turn) % 4 + 4) % 4;
      if (quarters === 0) {
        drawUprightContain(ctx, bitmap, slot);
      } else if (quarters === 1) {
        drawRotatedContain(ctx, bitmap, slot, {
          width: slot.designHeightPx,
          height: slot.designWidthPx,
        });
      } else {
        drawQuarterTurnedContain(ctx, bitmap, slot, quarters);
      }
      const tab = tabs[i];
      const label = options.labels?.[i];
      if (tab && label) {
        const box = { x: slot.cutXPx, y: slot.cutYPx, width: slot.cutWidthPx, height: slot.cutHeightPx };
        drawMugBoxWithTabOutline(ctx, box, tab, layout.dpi);
        if (options.labelContent !== "frame-only") {
          drawMugLabelTabContent(ctx, tab, label, layout.dpi);
        }
      } else {
        drawCutOutline(ctx, slot);
      }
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
      tabs,
      warnings,
      turned,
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

/**
 * Draw `bitmap` turned `quarterTurnsCw` quarters clockwise (2 = upside down,
 * 3 = a quarter counter-clockwise) into the slot's design area, contained and
 * centred. Quarters 0 and 1 have their own functions above, whose pixels the
 * sheets have always had.
 */
export function drawQuarterTurnedContain(
  ctx: CanvasRenderingContext2D,
  bitmap: ImageBitmap | HTMLImageElement,
  slot: Omit<MugSheetSlot, "index">,
  quarterTurnsCw: number,
): void {
  const odd = quarterTurnsCw % 2 !== 0;
  // The picture's box before the turn: the design area, sides swapped on a quarter.
  const boxWidth = odd ? slot.designHeightPx : slot.designWidthPx;
  const boxHeight = odd ? slot.designWidthPx : slot.designHeightPx;
  const scale = Math.min(boxWidth / bitmap.width, boxHeight / bitmap.height);
  const drawWidth = bitmap.width * scale;
  const drawHeight = bitmap.height * scale;
  ctx.save();
  ctx.translate(
    slot.designXPx + slot.designWidthPx / 2,
    slot.designYPx + slot.designHeightPx / 2,
  );
  ctx.rotate((quarterTurnsCw * Math.PI) / 2);
  ctx.drawImage(bitmap, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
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
