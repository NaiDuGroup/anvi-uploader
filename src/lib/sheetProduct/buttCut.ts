/**
 * «Раскладка: С припусками | Стык в стык» of a guillotine sheet line
 * (business cards, flyers, postcards) — the workshop's choice on the board
 * (`OrderLine.workshopLayout`), production only: price, cards per sheet,
 * sheets and the paper write-off never change.
 *
 * «Стык в стык» (butt cut): when the artwork edge is one flat colour, the
 * cards are laid at the TRIM size with no gap (each inner cut separates two
 * cards at once, no waste strips), the block centred on the same sheet with
 * the same columns × rows × turn as the stored grid, and a {@link BUTT_BAND_MM}
 * band of that colour around the whole block. Short crop marks in the sheet
 * margins (front page only) show every cut line.
 */

import type { BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import { postcardWorkshopCut } from "@/lib/postcard/postcard";
import { sheetProductConfig, type SheetProductType } from "./sheetProductConfig";

/** Band of the edge colour around the butted block (mm). */
export const BUTT_BAND_MM = 2;
/** Crop marks start this far outside the band (mm). */
export const BUTT_MARK_OFFSET_MM = 1;
/** Crop mark length (mm); cut short at the sheet edge. */
export const BUTT_MARK_LENGTH_MM = 4;
/** Marks shorter than this after the sheet edge are dropped (mm). */
export const BUTT_MARK_MIN_MM = 1;
/** Crop mark line width (pt), black. */
export const BUTT_MARK_WIDTH_PT = 0.3;

export const SHEET_WORKSHOP_LAYOUTS = ["bleed", "butt"] as const;
export type SheetWorkshopLayout = (typeof SHEET_WORKSHOP_LAYOUTS)[number];

export function isSheetWorkshopLayout(v: unknown): v is SheetWorkshopLayout {
  return v === "bleed" || v === "butt";
}

/**
 * Whether the line can be laid out «стык в стык»: business cards, flyers and
 * postcards cut on the guillotine with a bleed. Not sticker sheets, whole
 * sheets, postcards on the Purcell (it cuts every card), a postcard «Пакет
 * файлов», or shop packs without bleed.
 */
export function sheetWorkshopLayoutApplies(
  productType: string,
  data: BusinessCardLineData | null | undefined,
  workshopCut: string | null | undefined,
): boolean {
  if (!data) return false;
  if (productType !== "business_card" && productType !== "flyer" && productType !== "postcard") return false;
  if (data.stickerSheet) return false;
  // «Пакет файлов»: every card has an edge of its own colour, always «С припусками».
  if (data.postcard?.pack) return false;
  if (productType === "postcard" || data.postcard) {
    if (postcardWorkshopCut(data, workshopCut) !== "guillotine") return false;
  }
  const bleedCm = data.bleedCm ?? sheetProductConfig(productType as SheetProductType).bleedCm;
  return bleedCm > 0;
}

/**
 * The layout the workshop builds for a stored line: null when the choice does
 * not apply (see {@link sheetWorkshopLayoutApplies}); else the stored value,
 * «С припусками» by default.
 */
export function sheetWorkshopLayout(
  productType: string,
  data: BusinessCardLineData | null | undefined,
  stored: string | null | undefined,
  workshopCut: string | null | undefined,
): SheetWorkshopLayout | null {
  if (!sheetWorkshopLayoutApplies(productType, data, workshopCut)) return null;
  return stored === "butt" ? "butt" : "bleed";
}

export interface MmRect {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}

export interface ButtSheetGeometry {
  sheetWidthMm: number;
  sheetHeightMm: number;
  columns: number;
  rows: number;
  /** Cards turned 90° on the sheet (as in the stored grid). */
  rotated: boolean;
  /** One card at the trim size, in sheet orientation (mm). */
  cellWidthMm: number;
  cellHeightMm: number;
  /** The butted cards, reading order (mm, top-left origin). */
  cells: MmRect[];
  block: MmRect;
  /** Block + {@link BUTT_BAND_MM} on every side. */
  band: MmRect;
  /** Every vertical / horizontal cut line (block edges and inner card boundaries), mm. */
  cutXsMm: number[];
  cutYsMm: number[];
}

const round3 = (v: number): number => Math.round(v * 1000) / 1000;

/**
 * The butted sheet from the stored grid (`layout`: footprint slots = trim +
 * bleed): same columns × rows × turn, cells shrunk by the bleed, gap 0, the
 * block centred on the sheet.
 */
export function buttSheetGeometry(layout: BusinessCardSheetLayout, bleedCm: number, bandMm = BUTT_BAND_MM): ButtSheetGeometry {
  const sheetWidthMm = round3(layout.sheetWidthCm * 10);
  const sheetHeightMm = round3(layout.sheetHeightCm * 10);
  const bleedMm = Math.max(0, bleedCm) * 10;
  const cellWidthMm = round3(layout.slotWidthCm * 10 - 2 * bleedMm);
  const cellHeightMm = round3(layout.slotHeightCm * 10 - 2 * bleedMm);
  const { columns, rows } = layout;
  const blockW = round3(columns * cellWidthMm);
  const blockH = round3(rows * cellHeightMm);
  const x0 = round3((sheetWidthMm - blockW) / 2);
  const y0 = round3((sheetHeightMm - blockH) / 2);
  const cells: MmRect[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++) {
      cells.push({ xMm: round3(x0 + c * cellWidthMm), yMm: round3(y0 + r * cellHeightMm), widthMm: cellWidthMm, heightMm: cellHeightMm });
    }
  }
  return {
    sheetWidthMm,
    sheetHeightMm,
    columns,
    rows,
    rotated: layout.rotated,
    cellWidthMm,
    cellHeightMm,
    cells,
    block: { xMm: x0, yMm: y0, widthMm: blockW, heightMm: blockH },
    band: { xMm: round3(x0 - bandMm), yMm: round3(y0 - bandMm), widthMm: round3(blockW + 2 * bandMm), heightMm: round3(blockH + 2 * bandMm) },
    cutXsMm: Array.from({ length: columns + 1 }, (_, i) => round3(x0 + i * cellWidthMm)),
    cutYsMm: Array.from({ length: rows + 1 }, (_, i) => round3(y0 + i * cellHeightMm)),
  };
}

export interface MarkLineMm {
  x1Mm: number;
  y1Mm: number;
  x2Mm: number;
  y2Mm: number;
}

/**
 * Crop marks of a butted sheet (mm, top-left origin): for every cut line a
 * short stroke in the margin on both ends, starting {@link BUTT_MARK_OFFSET_MM}
 * outside the band, {@link BUTT_MARK_LENGTH_MM} long, cut short at the sheet
 * edge (dropped when under {@link BUTT_MARK_MIN_MM}).
 */
export function buttCropMarksMm(g: ButtSheetGeometry): MarkLineMm[] {
  const marks: MarkLineMm[] = [];
  const top = g.band.yMm - BUTT_MARK_OFFSET_MM;
  const bottom = g.band.yMm + g.band.heightMm + BUTT_MARK_OFFSET_MM;
  const left = g.band.xMm - BUTT_MARK_OFFSET_MM;
  const right = g.band.xMm + g.band.widthMm + BUTT_MARK_OFFSET_MM;
  const push = (m: MarkLineMm): void => {
    const len = Math.hypot(m.x2Mm - m.x1Mm, m.y2Mm - m.y1Mm);
    if (len >= BUTT_MARK_MIN_MM - 1e-9) marks.push({ x1Mm: round3(m.x1Mm), y1Mm: round3(m.y1Mm), x2Mm: round3(m.x2Mm), y2Mm: round3(m.y2Mm) });
  };
  for (const x of g.cutXsMm) {
    push({ x1Mm: x, y1Mm: top, x2Mm: x, y2Mm: Math.max(0, top - BUTT_MARK_LENGTH_MM) });
    push({ x1Mm: x, y1Mm: bottom, x2Mm: x, y2Mm: Math.min(g.sheetHeightMm, bottom + BUTT_MARK_LENGTH_MM) });
  }
  for (const y of g.cutYsMm) {
    push({ x1Mm: left, y1Mm: y, x2Mm: Math.max(0, left - BUTT_MARK_LENGTH_MM), y2Mm: y });
    push({ x1Mm: right, y1Mm: y, x2Mm: Math.min(g.sheetWidthMm, right + BUTT_MARK_LENGTH_MM), y2Mm: y });
  }
  // A mark that would start outside the sheet (no margin at all) has length ≤ 0 and is dropped above.
  return marks.filter((m) => m.y1Mm >= 0 && m.y1Mm <= g.sheetHeightMm && m.x1Mm >= 0 && m.x1Mm <= g.sheetWidthMm);
}
