/**
 * «Наклейки на листе» (sticker sheets): self-adhesive paper (Fedrigoni 45×64,
 * cut in half → A3+ 32×45 cm) printed on the Ricoh and contour-cut on the
 * Purcell ZD350. The operator lays the sheet out and adds the registration
 * marks in Camera Cut, so the app only counts how many stickers fit, how many
 * sheets that takes, and prices / costs the run.
 *
 * Owner's decisions, 2026-11-07 (all numbers in {@link STICKER_SHEET_DEFAULTS},
 * overridable through `AccountingSettings.productionCosts.stickerSheet`):
 *  - retail per A3+ sheet with contour cut, VAT included, tier by the line's
 *    sheet count: 1–9 → 50, 10–29 → 40, 30–99 → 31, 100–299 → 25, 300+ → 18;
 *  - print only (no cut) = × 0.6;
 *  - dealer: 24 per A3+ with cut, flat (no tiers), no cut × 0.6;
 *  - line totals in whole lei.
 *
 * A4+ (owner, 2026-11-07, «A4 минимум 2»): the production unit is always the
 * A3+ sheet. A4+ (22.5 × 32) is exactly half of it: two A4+ are printed on one
 * A3+ and cut apart after the plotter, so A4+ is ordered in pairs — at least 2,
 * an odd count rounds up. One pair = one A3+ at the same tier: A4+ sheet = half
 * the A3+ price, tier by A3+ sheets (A4+ ÷ 2); stock writes off one A3+ sticker
 * sheet per pair; toner = 2 clicks per pair (1 per A4+).
 *
 * Lines saved before the rename stored format "A4" — read as "A4+"
 * ({@link normalizeStickerSheetFormat}).
 */

import type { BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import { rectsOverlap, sheetMarkKeepOutEdgeMm, sheetMarkKeepOutRectsMm, type RectMm } from "@/lib/cutContour/marks";
import {
  BUSINESS_CARD_LAYOUT_ALGORITHM_VERSION,
  type BusinessCardCustomerType,
  type BusinessCardLineData,
  type SheetPaperSnapshot,
} from "@/lib/businessCard/types";

export const STICKER_SHEET_PRODUCT_TYPE = "sticker_sheet" as const;

export const STICKER_SHAPES = ["circle", "rect", "rounded", "contour"] as const;
export type StickerShape = (typeof STICKER_SHAPES)[number];

export const STICKER_SHEET_FORMATS = ["A3+", "A4+"] as const;
export type StickerSheetFormat = (typeof STICKER_SHEET_FORMATS)[number];

/** Stored / sent format → current one: the pre-rename "A4" is A4+; unknown → null. */
export function normalizeStickerSheetFormat(raw: unknown): StickerSheetFormat | null {
  if (raw === "A4" || raw === "A4+") return "A4+";
  if (raw === "A3+") return "A3+";
  return null;
}

/** A4+ is printed two per A3+ sheet, so it is ordered in pairs (min 2). */
export function stickerSheetsPerPrintSheet(format: StickerSheetFormat): 1 | 2 {
  return format === "A4+" ? 2 : 1;
}

/** Sheets of the format actually ordered: A4+ rounded up to an even count (min 2). */
export function stickerRoundSheets(sheets: number, format: StickerSheetFormat): number {
  if (!(sheets > 0)) return 0;
  const whole = Math.ceil(sheets);
  const k = stickerSheetsPerPrintSheet(format);
  return Math.ceil(whole / k) * k;
}

export const STICKER_QUANTITY_MODES = ["pieces", "sheets"] as const;
export type StickerQuantityMode = (typeof STICKER_QUANTITY_MODES)[number];

/** Printed sheet sizes (portrait, cm) and the share of one A3+ sticker sheet each takes. */
export const STICKER_SHEET_FORMAT_SPECS: Record<
  StickerSheetFormat,
  { widthCm: number; heightCm: number; paperShare: number }
> = {
  "A3+": { widthCm: 32, heightCm: 45, paperShare: 1 },
  // Same A4+ the Ricoh papers use (22.5 × 32): half an A3+ sticker sheet.
  "A4+": { widthCm: 22.5, heightCm: 32, paperShare: 0.5 },
};

/** Sticker side bounds (mm). */
export const STICKER_MIN_SIDE_MM = 10;
export const STICKER_MAX_SIDE_MM = 420;
/** Pieces cap per line (300 A3+ sheets of 1 cm stickers is far above it). */
export const STICKER_MAX_QUANTITY = 100_000;

export interface StickerPriceTier {
  /** Lowest sheet count (A3+ equivalents) this rate applies from. */
  minSheets: number;
  /** MDL per A3+ sheet with contour cut, VAT included. */
  pricePerSheetMdl: number;
}

export interface StickerSheetSettings {
  /**
   * Blank edge inside the layout page (A3 / A4, see {@link STICKER_LAYOUT_PAGE_MM}) on every side (mm).
   * The marks are kept clear on their own (corner cells skipped), so this can be small.
   */
  marginMm: number;
  /** Gap between neighbouring stickers (mm). */
  gapMm: number;
  retailTiers: readonly StickerPriceTier[];
  /** Dealer, per A3+ sheet with cut (flat). */
  dealerPricePerSheetMdl: number;
  /** Print only, no contour cut: multiplier on the cut price. */
  noCutFactor: number;
  /** A4+ sheet: multiplier on the A3+ price of the same tier. */
  a4Factor: number;
}

export const STICKER_SHEET_DEFAULTS: StickerSheetSettings = {
  // Inside the A3 / A4 layout page, which itself sits inside the SRA3+ paper (2026-12-15).
  marginMm: 5,
  gapMm: 3,
  retailTiers: [
    { minSheets: 1, pricePerSheetMdl: 50 },
    { minSheets: 10, pricePerSheetMdl: 40 },
    { minSheets: 30, pricePerSheetMdl: 31 },
    { minSheets: 100, pricePerSheetMdl: 25 },
    { minSheets: 300, pricePerSheetMdl: 18 },
  ],
  dealerPricePerSheetMdl: 24,
  noCutFactor: 0.6,
  a4Factor: 0.5,
};

function num(v: unknown, fallback: number, min = 0, max = Number.POSITIVE_INFINITY): number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : fallback;
}

/** Settings from `productionCosts.stickerSheet` (any missing / bad field → default). */
export function parseStickerSheetSettings(raw: unknown): StickerSheetSettings {
  const d = STICKER_SHEET_DEFAULTS;
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return d;
  const o = raw as Record<string, unknown>;
  const tiers = Array.isArray(o.retailTiers)
    ? o.retailTiers
        .map((t) => {
          const r = (t ?? {}) as Record<string, unknown>;
          return {
            minSheets: num(r.minSheets, Number.NaN, 1),
            pricePerSheetMdl: num(r.pricePerSheetMdl, Number.NaN, 0),
          };
        })
        .filter((t) => Number.isFinite(t.minSheets) && Number.isFinite(t.pricePerSheetMdl))
        .sort((a, b) => a.minSheets - b.minSheets)
    : [];
  return {
    marginMm: num(o.marginMm, d.marginMm, 0, 50),
    gapMm: num(o.gapMm, d.gapMm, 0, 50),
    retailTiers: tiers.length > 0 && tiers[0]!.minSheets === 1 ? tiers : d.retailTiers,
    dealerPricePerSheetMdl: num(o.dealerPricePerSheetMdl, d.dealerPricePerSheetMdl, 0),
    noCutFactor: num(o.noCutFactor, d.noCutFactor, 0, 1),
    a4Factor: num(o.a4Factor, d.a4Factor, 0, 1),
  };
}

/** Sticker paper rows of the sheet paper catalog (by name: «самоклейка», «autoadeziv», «sticker»…). */
export function isStickerSheetPaper(paper: { name: string }): boolean {
  return /самокле|наклей|autoadeziv|adeziv|sticker/i.test(paper.name);
}

/** Sticker footprint (mm): a circle is its diameter both ways. */
export function stickerFootprintMm(
  shape: StickerShape,
  widthMm: number,
  heightMm: number,
): { widthMm: number; heightMm: number } {
  return shape === "circle" ? { widthMm, heightMm: widthMm } : { widthMm, heightMm };
}

/**
 * The page the workshop lays a sticker sheet out on (mm, portrait). The Ricoh
 * Pro C5200s cannot print near the paper edge, so marks 10 mm from the SRA3+
 * edge get lost: the layout is built on plain A3 (297 × 420) and that page is
 * printed at 100 % centred on the SRA3+ (320 × 450) sticker paper — the
 * owner's own CameraCut files are A3 with the marks 10 mm from the A3 edges.
 * A4+ (half an SRA3+, 225 × 320) by analogy: an A4 page (210 × 297).
 */
export const STICKER_LAYOUT_PAGE_MM: Record<StickerSheetFormat, { widthMm: number; heightMm: number; name: "A3" | "A4" }> = {
  "A3+": { widthMm: 297, heightMm: 420, name: "A3" },
  "A4+": { widthMm: 210, heightMm: 297, name: "A4" },
};

/** Sticker grid on a sheet: a business-card style grid minus the cells kept clear of the marks. */
export interface StickerSheetLayout extends BusinessCardSheetLayout {
  /** Grid cells left empty (row × columns + column): they would touch a camera mark or the sheet number. */
  skippedCells: number[];
}

const FIT_EPS = 1e-6;

function fitCount(availableMm: number, slotMm: number, gapMm: number): number {
  if (!(slotMm > 0) || !(availableMm > 0)) return 0;
  return Math.max(0, Math.floor((availableMm + gapMm + FIT_EPS) / (slotMm + gapMm)));
}

function uniq(values: number[]): number[] {
  const out: number[] = [];
  for (const v of values) if (!out.some((o) => Math.abs(o - v) < 1e-6)) out.push(v);
  return out;
}

/**
 * Grid of identical stickers on one layout page ({@link STICKER_LAYOUT_PAGE_MM}:
 * A3 for «A3+», A4 for «A4+»): the page minus the margin packed with the gap,
 * both orientations tried. With contour cut (`cut`) stickers never touch the
 * CameraCut marks (squares 5.5–14.5 mm from the page edges at the corners)
 * nor the sheet number bottom-centre, +1 mm: per axis the margin is the
 * setting or the marks' 15.5 mm, the block centred or pushed to either side,
 * cells that would still touch a mark are left empty — whichever fits the
 * most. Print only (`cut: false`): no marks, no number, nothing kept clear.
 * Placements are in page coordinates (reading order). The ONE per-sheet
 * count of a sticker line: wizard, pricing, board and PDFs.
 */
export function computeStickerSheetLayout(input: {
  format: StickerSheetFormat;
  widthMm: number;
  heightMm: number;
  marginMm: number;
  gapMm: number;
  /** Contour cut: marks + number printed, kept clear. */
  cut: boolean;
  /** A circle is tested by its real outline against the marks (its cell corners may cover them). */
  shape?: StickerShape;
}): StickerSheetLayout {
  const page = STICKER_LAYOUT_PAGE_MM[input.format];
  const W = page.widthMm;
  const H = page.heightMm;
  const gap = Math.max(0, input.gapMm);
  const baseMargin = Math.max(0, input.marginMm);
  const keepOut = input.cut ? sheetMarkKeepOutRectsMm(W, H) : [];
  const edge = sheetMarkKeepOutEdgeMm();
  const margins = input.cut ? uniq([baseMargin, Math.max(baseMargin, edge)]) : [baseMargin];

  type Cand = {
    rotated: boolean;
    slotW: number;
    slotH: number;
    columns: number;
    rows: number;
    x0: number;
    y0: number;
    skipped: number[];
    count: number;
  };
  let best: Cand | null = null;
  const circle = input.shape === "circle";
  const touches = (cell: RectMm, k: RectMm): boolean => {
    if (!rectsOverlap(cell, k)) return false;
    if (!circle) return true;
    const cx = (cell.x0 + cell.x1) / 2;
    const cy = (cell.y0 + cell.y1) / 2;
    const r = Math.min(cell.x1 - cell.x0, cell.y1 - cell.y0) / 2;
    const dx = Math.max(k.x0 - cx, 0, cx - k.x1);
    const dy = Math.max(k.y0 - cy, 0, cy - k.y1);
    return dx * dx + dy * dy < r * r - 1e-9;
  };
  const positions = (m: number, size: number, block: number): number[] => {
    const centred = m + (size - 2 * m - block) / 2;
    const list = [centred, m, size - m - block];
    // Clear the marks on this axis when there is room for it.
    if (input.cut) list.push(Math.max(m, edge), size - Math.max(m, edge) - block);
    return uniq(list).filter((v) => v >= m - FIT_EPS && v + block <= size - m + FIT_EPS);
  };
  for (const rotated of [false, true]) {
    const slotW = rotated ? input.heightMm : input.widthMm;
    const slotH = rotated ? input.widthMm : input.heightMm;
    for (const mx of margins) {
      const columns = fitCount(W - 2 * mx, slotW, gap);
      if (columns === 0) continue;
      const blockW = columns * slotW + (columns - 1) * gap;
      for (const my of margins) {
        const rows = fitCount(H - 2 * my, slotH, gap);
        if (rows === 0) continue;
        const blockH = rows * slotH + (rows - 1) * gap;
        for (const x0 of positions(mx, W, blockW)) {
          for (const y0 of positions(my, H, blockH)) {
            const skipped: number[] = [];
            if (keepOut.length > 0) {
              for (let r = 0; r < rows; r++) {
                for (let c = 0; c < columns; c++) {
                  const cell = {
                    x0: x0 + c * (slotW + gap),
                    y0: y0 + r * (slotH + gap),
                    x1: x0 + c * (slotW + gap) + slotW,
                    y1: y0 + r * (slotH + gap) + slotH,
                  };
                  if (keepOut.some((k) => touches(cell, k))) skipped.push(r * columns + c);
                }
              }
            }
            const count = columns * rows - skipped.length;
            if (
              !best ||
              count > best.count ||
              (count === best.count && skipped.length < best.skipped.length)
            ) {
              best = { rotated, slotW, slotH, columns, rows, x0, y0, skipped, count };
            }
          }
        }
      }
    }
  }

  if (!best || best.count === 0) {
    return {
      sheetWidthCm: W / 10,
      sheetHeightCm: H / 10,
      slotWidthCm: input.widthMm / 10,
      slotHeightCm: input.heightMm / 10,
      rotated: false,
      columns: 0,
      rows: 0,
      cardsPerSheet: 0,
      gapCm: gap / 10,
      marginXCm: 0,
      marginYCm: 0,
      placements: [],
      skippedCells: [],
    };
  }
  const b = best;
  const skip = new Set(b.skipped);
  const placements: StickerSheetLayout["placements"][number][] = [];
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < b.columns; c++) {
      if (skip.has(r * b.columns + c)) continue;
      const index = placements.length + 1;
      placements.push({
        tileId: `card-${index}`,
        label: `${index}/${b.count}`,
        xCm: (b.x0 + c * (b.slotW + gap)) / 10,
        yCm: (b.y0 + r * (b.slotH + gap)) / 10,
        widthCm: b.slotW / 10,
        heightCm: b.slotH / 10,
        rotated: b.rotated,
      });
    }
  }
  return {
    sheetWidthCm: W / 10,
    sheetHeightCm: H / 10,
    slotWidthCm: b.slotW / 10,
    slotHeightCm: b.slotH / 10,
    rotated: b.rotated,
    columns: b.columns,
    rows: b.rows,
    cardsPerSheet: b.count,
    gapCm: gap / 10,
    marginXCm: b.x0 / 10,
    marginYCm: b.y0 / 10,
    placements,
    skippedCells: b.skipped,
  };
}

/**
 * Why a sticker does not fit its layout page, in Russian, for the wizard and
 * the PDF route (instead of «0 на листе» / a raw code).
 */
export function stickerDoesNotFitMessageRu(input: {
  format: StickerSheetFormat;
  widthMm: number;
  heightMm: number;
  cut: boolean;
  marginMm: number;
}): string {
  const page = STICKER_LAYOUT_PAGE_MM[input.format];
  const size = `${mmLabel(input.widthMm)}×${mmLabel(input.heightMm)} мм`;
  const where = `на страницу ${page.name} (${page.widthMm}×${page.heightMm} мм)`;
  const why = input.cut
    ? `вместе с метками резки (по углам ${mmLabel(sheetMarkKeepOutEdgeMm())} мм от края) и номером листа`
    : `с полями ${mmLabel(input.marginMm)} мм`;
  const hint = input.format === "A4+" ? " Уменьшите размер или выберите A3+." : " Уменьшите размер.";
  return `Наклейка ${size} не помещается ${where} ${why}.${hint}`;
}

/**
 * The artwork's proportions differ from the sticker size by more than 3 %
 * (either orientation): it is stretched to the size. Client-safe twin of
 * `isAspectMismatch` in `@/lib/cutContour/artwork`.
 */
export function stickerArtAspectMismatch(imgW: number, imgH: number, wMm: number, hMm: number): boolean {
  if (!(imgW > 0 && imgH > 0 && wMm > 0 && hMm > 0)) return false;
  const a = imgW / imgH;
  const off = Math.min(Math.abs(Math.log(a / (wMm / hMm))), Math.abs(Math.log(a / (hMm / wMm))));
  return off > Math.log(1.03);
}

function mmLabel(v: number): string {
  return String(Math.round(v * 10) / 10);
}

/** Corner radius (mm) of a «rounded» sticker — the preview and the cut line agree. */
export function stickerCornerRadiusMm(widthMm: number, heightMm: number): number {
  return Math.min(widthMm, heightMm) * 0.15;
}

/** Sheets for a run in pieces (whole sheets, rounded up; A4+ to an even count). */
export function stickerSheetsForQuantity(
  quantity: number,
  perSheet: number,
  format: StickerSheetFormat = "A3+",
): number {
  if (!(quantity > 0) || !(perSheet > 0)) return 0;
  return stickerRoundSheets(Math.ceil(quantity / perSheet), format);
}

export interface StickerSheetPricing {
  /** Sell rate per printed sheet of the chosen format (MDL, may have bani). */
  pricePerSheetMdl: number;
  /** Whole lei. */
  totalSellPriceMdl: number;
  /** Retail tier the run fell into (min A3+ sheets); null for dealers. */
  tierMinSheets: number | null;
}

/** A3+ equivalents of a run: A4+ sheets count as half (a pair = one A3+). */
export function stickerA3Equivalent(sheets: number, format: StickerSheetFormat): number {
  return sheets * STICKER_SHEET_FORMAT_SPECS[format].paperShare;
}

export function computeStickerSheetPricing(input: {
  sheets: number;
  format: StickerSheetFormat;
  cut: boolean;
  customerType: BusinessCardCustomerType;
  settings?: StickerSheetSettings;
}): StickerSheetPricing {
  const s = input.settings ?? STICKER_SHEET_DEFAULTS;
  const sheets = stickerRoundSheets(Math.max(0, input.sheets), input.format);
  let base: number;
  let tierMinSheets: number | null = null;
  if (input.customerType === "dealer") {
    base = s.dealerPricePerSheetMdl;
  } else {
    const equivalent = stickerA3Equivalent(sheets, input.format);
    const tier =
      [...s.retailTiers].reverse().find((t) => equivalent >= t.minSheets) ?? s.retailTiers[0]!;
    base = tier.pricePerSheetMdl;
    tierMinSheets = tier.minSheets;
  }
  const rate =
    base * (input.cut ? 1 : s.noCutFactor) * (input.format === "A4+" ? s.a4Factor : 1);
  const pricePerSheetMdl = Math.round(rate * 100) / 100;
  return {
    pricePerSheetMdl,
    totalSellPriceMdl: Math.round(sheets * rate),
    tierMinSheets,
  };
}

/** Frozen on `BusinessCardLineData.stickerSheet`. */
export interface StickerSheetLineInfo {
  shape: StickerShape;
  /** Contour cut on the Purcell; false = print only. */
  cut: boolean;
  format: StickerSheetFormat;
  /** Sticker size (mm); a circle stores its diameter in both. */
  widthMm: number;
  heightMm: number;
  /** How staff typed the run; the stored `quantity` is always pieces. */
  quantityMode: StickerQuantityMode;
  /** Margin inside the layout page (mm); lines without `layoutPage` stored it from the SRA3+ paper edge. */
  marginMm: number;
  gapMm: number;
  /**
   * Page the sheet is laid out on (A3 for A3+, A4 for A4+), printed at 100 % on the
   * sticker paper. Absent on lines saved before 2026-12-15 (laid out on the whole SRA3+).
   */
  layoutPage?: "A3" | "A4";
  /** A3+ sticker sheets written off (one per A4+ pair). */
  paperSheetsUsed: number;
  tierMinSheets: number | null;
  /** Grid cells left empty next to the camera marks / sheet number (absent on lines saved before 2026-12). */
  skippedCells?: number[];
}

export const STICKER_SHAPE_LABEL_RU: Record<StickerShape, string> = {
  circle: "круг",
  rect: "прямоугольник",
  rounded: "скруглённые углы",
  contour: "по контуру",
};

function mm(v: number): string {
  return String(Math.round(v * 10) / 10);
}

/** «A3+ · круг Ø65 · с резкой» / «A4+ (2 на A3+) · …» for the workshop and order views. */
export function stickerSheetSummaryRu(info: StickerSheetLineInfo): string {
  const size =
    info.shape === "circle" ? `Ø${mm(info.widthMm)}` : `${mm(info.widthMm)}×${mm(info.heightMm)} мм`;
  return [
    normalizeStickerSheetFormat(info.format) === "A4+" ? "A4+ (2 на A3+)" : info.format,
    `${STICKER_SHAPE_LABEL_RU[info.shape]} ${size}`,
    info.cut ? "с резкой" : "без резки",
  ].join(" · ");
}

/** Paper (A3+ sticker sheets) a stored line consumes; other sheet lines: their sheets. */
export function sheetLinePaperSheets(data: {
  sheetsUsed: number;
  stickerSheet?: { paperSheetsUsed?: number } | null;
  /** Postcards: A4+ sheets (an A3+ sheet = 2); on A3+-only paper, A3+ sheets. */
  postcard?: { paperSheetsUsed?: number } | null;
}): number {
  const p = data.stickerSheet?.paperSheetsUsed ?? data.postcard?.paperSheetsUsed;
  return typeof p === "number" && Number.isFinite(p) && p >= 0 ? p : data.sheetsUsed;
}

/** A4+ (22.5 × 32 cm), the largest sheet the Ricoh counts as one click (page). */
export const RICOH_ONE_CLICK_MAX_SHEET_CM = { widthCm: 22.5, heightCm: 32 } as const;

/**
 * Ricoh clicks (A4 pages) per printed sheet side: a sheet larger in area than
 * A4+ (A3, A3+ 32×45) counts as 2, anything up to A4+ as 1. The printed sheet
 * is the sticker format (A4+ / A3+) for sticker lines, else the paper's sheet.
 * Two A4+ share one A3+, so an A4+ pair is 2 clicks, like the A3+ it is printed on.
 */
export function sheetLineClicksPerSide(data: {
  paperSnapshot?: { sheetWidthCm: number; sheetHeightCm: number } | null;
  stickerSheet?: { format?: StickerSheetFormat | string } | null;
  /** Postcards: printed on A4+ or A3+ (same sizes as the sticker formats). */
  postcard?: { format?: string } | null;
}): 1 | 2 {
  const fmt = normalizeStickerSheetFormat(data.stickerSheet?.format ?? data.postcard?.format);
  const spec = fmt ? STICKER_SHEET_FORMAT_SPECS[fmt] : undefined;
  const w = spec?.widthCm ?? data.paperSnapshot?.sheetWidthCm;
  const h = spec?.heightCm ?? data.paperSnapshot?.sheetHeightCm;
  if (!(typeof w === "number" && w > 0 && typeof h === "number" && h > 0)) return 1;
  const oneClickArea = RICOH_ONE_CLICK_MAX_SHEET_CM.widthCm * RICOH_ONE_CLICK_MAX_SHEET_CM.heightCm;
  return w * h > oneClickArea + 0.01 ? 2 : 1;
}

/**
 * Toner a stored sheet line writes off, in Ricoh clicks (A4 pages — the
 * cartridge yield is quoted per page): sheets × sides × clicks per side.
 * 10 A3+ sticker sheets = 20, 10 A4+ stickers (5 pairs) = 10, 10 double-sided A4+ cards = 20.
 */
export function sheetLineTonerClicks(data: {
  sheetsUsed: number;
  sides?: "one" | "two" | null;
  paperSnapshot?: { sheetWidthCm: number; sheetHeightCm: number } | null;
  stickerSheet?: { format?: StickerSheetFormat | string } | null;
  postcard?: { format?: string } | null;
}): number {
  const sheets = Number.isFinite(data.sheetsUsed) && data.sheetsUsed > 0 ? data.sheetsUsed : 0;
  return sheets * (data.sides === "two" ? 2 : 1) * sheetLineClicksPerSide(data);
}

export type StickerSheetBuildError =
  | "sticker_size_invalid"
  | "sticker_does_not_fit_sheet"
  | "bc_quantity_invalid"
  | "bc_quantity_max";

export interface StickerSheetBuildInput {
  paperSnapshot: SheetPaperSnapshot;
  /** Weighted-average cost per A3+ sticker sheet; null → catalog hint. */
  avgPaperCostPerSheet: number | null;
  shape: StickerShape;
  widthMm: number;
  heightMm: number;
  cut: boolean;
  format: StickerSheetFormat;
  quantityMode: StickerQuantityMode;
  /** Stickers (pieces). In «sheets» mode the caller sends sheets × per sheet. */
  quantity: number;
  customerType: BusinessCardCustomerType;
  settings?: StickerSheetSettings;
}

/**
 * The persisted sheet-line snapshot of a sticker run (same shape as business
 * cards / flyers plus `stickerSheet`), shared by the server resolver and the
 * wizard so the shown price is the stored one.
 */
export function buildStickerSheetLineData(
  input: StickerSheetBuildInput,
): { ok: true; data: BusinessCardLineData } | { ok: false; code: StickerSheetBuildError } {
  const settings = input.settings ?? STICKER_SHEET_DEFAULTS;
  const fp = stickerFootprintMm(input.shape, input.widthMm, input.heightMm);
  const inRange = (v: number) => Number.isFinite(v) && v >= STICKER_MIN_SIDE_MM && v <= STICKER_MAX_SIDE_MM;
  if (!inRange(fp.widthMm) || !inRange(fp.heightMm)) return { ok: false, code: "sticker_size_invalid" };
  if (!Number.isInteger(input.quantity) || input.quantity < 1) return { ok: false, code: "bc_quantity_invalid" };
  if (input.quantity > STICKER_MAX_QUANTITY) return { ok: false, code: "bc_quantity_max" };

  const layout = computeStickerSheetLayout({
    format: input.format,
    widthMm: fp.widthMm,
    heightMm: fp.heightMm,
    marginMm: settings.marginMm,
    gapMm: settings.gapMm,
    cut: input.cut,
    shape: input.shape,
  });
  if (layout.cardsPerSheet === 0) return { ok: false, code: "sticker_does_not_fit_sheet" };

  const sheetsUsed = stickerSheetsForQuantity(input.quantity, layout.cardsPerSheet, input.format);
  const pricing = computeStickerSheetPricing({
    sheets: sheetsUsed,
    format: input.format,
    cut: input.cut,
    customerType: input.customerType,
    settings,
  });
  const paperSheetsUsed = stickerA3Equivalent(sheetsUsed, input.format);
  const avg = input.avgPaperCostPerSheet;
  const costPerSheet =
    typeof avg === "number" && Number.isFinite(avg) && avg > 0 ? avg : Math.max(0, input.paperSnapshot.costPerSheet);
  const paperCostMdl = Math.round(paperSheetsUsed * costPerSheet * 100) / 100;

  const data: BusinessCardLineData = {
    paperSnapshot: input.paperSnapshot,
    cardWidthCm: fp.widthMm / 10,
    cardHeightCm: fp.heightMm / 10,
    presetId: "custom",
    cardTrimWidthCm: fp.widthMm / 10,
    cardTrimHeightCm: fp.heightMm / 10,
    bleedCm: 0,
    sides: "one",
    quantity: input.quantity,
    cardsPerSheet: layout.cardsPerSheet,
    sheetsUsed,
    customerType: input.customerType,
    layout: {
      algorithmVersion: BUSINESS_CARD_LAYOUT_ALGORITHM_VERSION,
      columns: layout.columns,
      rows: layout.rows,
      cardsPerSheet: layout.cardsPerSheet,
      rotated: layout.rotated,
      gapCm: layout.gapCm,
      marginXCm: layout.marginXCm,
      marginYCm: layout.marginYCm,
      slotWidthCm: layout.slotWidthCm,
      slotHeightCm: layout.slotHeightCm,
    },
    pricePerSheetMdl: pricing.pricePerSheetMdl,
    totalSellPriceMdl: pricing.totalSellPriceMdl,
    paperCostMdl,
    avgPaperCostPerSheetSnapshot: costPerSheet,
    estimatedProfitMdl: Math.round((pricing.totalSellPriceMdl - paperCostMdl) * 100) / 100,
    stickerSheet: {
      shape: input.shape,
      cut: input.cut,
      format: input.format,
      widthMm: fp.widthMm,
      heightMm: fp.heightMm,
      quantityMode: input.quantityMode,
      marginMm: settings.marginMm,
      gapMm: settings.gapMm,
      layoutPage: STICKER_LAYOUT_PAGE_MM[input.format].name,
      paperSheetsUsed,
      tierMinSheets: pricing.tierMinSheets,
      ...(layout.skippedCells.length > 0 ? { skippedCells: layout.skippedCells } : {}),
    },
  };
  return { ok: true, data };
}

/** What the small sheet preview draws (layout page to scale, camera marks, sticker grid). */
export interface StickerSheetPreviewData {
  shape: StickerShape;
  format: StickerSheetFormat;
  cut: boolean;
  /** The layout page (A3 / A4), not the paper. */
  sheetWidthCm: number;
  sheetHeightCm: number;
  marginMm: number;
  columns: number;
  rows: number;
  slotWidthCm: number;
  slotHeightCm: number;
  gapCm: number;
  marginXCm: number;
  marginYCm: number;
  /** Grid cells left empty (row × columns + column). */
  skippedCells?: readonly number[];
  /** Stickers turned 90° on the sheet (artwork width runs down). */
  rotated?: boolean;
  /** Sticker size as ordered (mm), for the corner radius / artwork. */
  stickerWidthMm?: number;
  stickerHeightMm?: number;
}

/**
 * Margin of a stored line inside its layout page. Lines saved before the A3
 * page (no `layoutPage`) stored 12 mm from the SRA3+ paper edge; the A3 page
 * itself sits 11.5 / 15 mm inside that paper, so they get today's default.
 */
export function stickerLineLayoutMarginMm(st: Pick<StickerSheetLineInfo, "marginMm" | "layoutPage">): number {
  return st.layoutPage ? st.marginMm : STICKER_SHEET_DEFAULTS.marginMm;
}

/**
 * What the workshop prints for a stored sticker line: the layout recomputed
 * with the current rule (A3 / A4 page, marks kept clear — lines saved before
 * it may hold another count per sheet now) and the sheets that takes (never
 * fewer than stored, never fewer than needed).
 */
export function stickerSheetPrintLayout(data: BusinessCardLineData): {
  layout: StickerSheetLayout;
  format: StickerSheetFormat;
  sheets: number;
  /** The stored per-sheet count is not what is printed now (old line, re-laid on the A3 page). */
  perSheetChanged: boolean;
} | null {
  const st = data.stickerSheet;
  if (!st) return null;
  const format = normalizeStickerSheetFormat(st.format) ?? "A3+";
  const layout = computeStickerSheetLayout({
    format,
    widthMm: st.widthMm,
    heightMm: st.heightMm,
    marginMm: stickerLineLayoutMarginMm(st),
    gapMm: st.gapMm,
    cut: st.cut !== false,
    shape: st.shape,
  });
  if (layout.cardsPerSheet === 0) return null;
  const needed = stickerSheetsForQuantity(data.quantity, layout.cardsPerSheet, format);
  return {
    layout,
    format,
    sheets: Math.max(data.sheetsUsed, needed),
    perSheetChanged: layout.cardsPerSheet !== data.cardsPerSheet,
  };
}

/** Preview data of a stored sticker line — the layout the workshop prints (null for other sheet lines). */
export function stickerPreviewFromLineData(data: BusinessCardLineData): StickerSheetPreviewData | null {
  const st = data.stickerSheet;
  const printed = stickerSheetPrintLayout(data);
  if (!st || !printed) return null;
  const { layout, format } = printed;
  return {
    shape: st.shape,
    format,
    cut: st.cut,
    sheetWidthCm: layout.sheetWidthCm,
    sheetHeightCm: layout.sheetHeightCm,
    marginMm: stickerLineLayoutMarginMm(st),
    columns: layout.columns,
    rows: layout.rows,
    slotWidthCm: layout.slotWidthCm,
    slotHeightCm: layout.slotHeightCm,
    gapCm: layout.gapCm,
    marginXCm: layout.marginXCm,
    marginYCm: layout.marginYCm,
    ...(layout.skippedCells.length ? { skippedCells: layout.skippedCells } : {}),
    rotated: layout.rotated,
    stickerWidthMm: st.widthMm,
    stickerHeightMm: st.heightMm,
  };
}
