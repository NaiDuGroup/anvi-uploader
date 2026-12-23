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
import { packMixedStickers } from "./stickerMixedPack";
import { stickerPooledFileOrder, stickerPooledPages } from "./stickerSheetFiles";
import {
  BUSINESS_CARD_LAYOUT_ALGORITHM_VERSION,
  type BusinessCardCustomerType,
  type BusinessCardLineData,
  type SheetPaperSnapshot,
} from "@/lib/businessCard/types";

export const STICKER_SHEET_PRODUCT_TYPE = "sticker_sheet" as const;

export const STICKER_SHAPES = ["circle", "rect", "rounded", "contour"] as const;
export type StickerShape = (typeof STICKER_SHAPES)[number];

/**
 * «Резка» of a «по контуру» sticker:
 *  - «shape»: by the shape (inset 0.3 mm, parts closer than 1 mm together);
 *  - «outline»: ONE outline around the whole design with a white border
 *    (кайма) outside the artwork — letters stay on one sticker;
 *  - «each»: the artwork is a ready sheet of many stickers — each gets its own
 *    cut (inset 0.3 mm), however close it is to the next one (prod #12029.2).
 * «auto» picks «each» for a ready sheet (`readySheet.ts`), else outline when the
 * artwork has ≥ {@link STICKER_AUTO_OUTLINE_MIN_PARTS} parts, else by the shape.
 */
export const STICKER_RESOLVED_CUT_MODES = ["shape", "outline", "each"] as const;
export type StickerCutMode = (typeof STICKER_RESOLVED_CUT_MODES)[number];
export const STICKER_CUT_MODES = ["auto", ...STICKER_RESOLVED_CUT_MODES] as const;
export type StickerCutModeChoice = (typeof STICKER_CUT_MODES)[number];
export const STICKER_AUTO_OUTLINE_MIN_PARTS = 3;
/**
 * «Одним контуром»: the design is closed (dilated, then eroded) with this
 * radius before the kayma — gaps between letters and concavities narrower
 * than 2 × radius are filled, so the cut is one smooth die-cut outline (no
 * deep notches to cut and peel). Max {@link STICKER_OUTLINE_CLOSE_MAX_MM},
 * at most a third of the sticker's short side.
 */
export const STICKER_OUTLINE_CLOSE_MAX_MM = 6;

export function stickerOutlineCloseRadiusMm(widthMm: number, heightMm: number): number {
  return Math.max(1, Math.min(STICKER_OUTLINE_CLOSE_MAX_MM, Math.min(widthMm, heightMm) / 3));
}

/** The mode an «auto» choice resolves to for an artwork of `parts` separate parts that is not a ready sheet. */
export function stickerAutoCutMode(parts: number | null | undefined): StickerCutMode {
  return typeof parts === "number" && parts >= STICKER_AUTO_OUTLINE_MIN_PARTS ? "outline" : "shape";
}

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

/** Sticker side bounds (mm). Min 9: the workshop cuts 0.9 cm stickers (asked 2026-12-21). */
export const STICKER_MIN_SIDE_MM = 9;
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
  /** «Одним контуром с белой каймой»: white border outside the artwork (mm, 1–5). */
  kaymaMm: number;
}

export const STICKER_SHEET_DEFAULTS: StickerSheetSettings = {
  // Inside the A3 / A4 layout page, which itself sits inside the SRA3+ paper (2026-12-15).
  marginMm: 5,
  gapMm: 3,
  kaymaMm: 2,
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
    kaymaMm: num(o.kaymaMm, d.kaymaMm, 1, 5),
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
 *
 * A4+ (owner 2026-12-15: «мы всегда печатаем на A3+»): an A4+ sheet is half
 * of the A3+ one, cut apart after the plotter. Its stickers are laid out on
 * the same A3 page with the same 4 marks; the page holds TWO A4+ halves (top
 * and bottom, 297 × 210 each — 450 / 2 = 225 on the paper), no sticker within
 * {@link STICKER_GUILLOTINE_CLEAR_MM} of the middle line.
 */
export const STICKER_LAYOUT_PAGE_MM: Record<StickerSheetFormat, { widthMm: number; heightMm: number; name: "A3" }> = {
  "A3+": { widthMm: 297, heightMm: 420, name: "A3" },
  "A4+": { widthMm: 297, heightMm: 420, name: "A3" },
};

/** A4+ halves: nothing printed or cut this close to the middle (guillotine) line (mm, each side). */
export const STICKER_GUILLOTINE_CLEAR_MM = 3;

/** Printed A3 pages of a run: A4+ sheets go two per page. */
export function stickerPagesForSheets(sheets: number, format: StickerSheetFormat): number {
  return format === "A4+" ? Math.ceil(sheets / 2) : sheets;
}

/** Sticker grid on a sheet: a business-card style grid minus the cells kept clear of the marks. */
export interface StickerSheetLayout extends BusinessCardSheetLayout {
  /** Grid cells left empty (row × columns + column): they would touch a camera mark or the sheet number. */
  skippedCells: number[];
  /**
   * Every sticker on the printed A3 page (artwork rect, page mm, reading
   * order). A3+: = `placements`. A4+: both halves (2 × `cardsPerSheet`).
   */
  pagePlacements: Array<{ xMm: number; yMm: number; widthMm: number; heightMm: number; rotated: boolean }>;
  /** White border around the artwork in the cut («одним контуром»), mm; 0 = cut by the shape. */
  kaymaMm: number;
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
 * Grid of identical stickers on the A3 layout page ({@link STICKER_LAYOUT_PAGE_MM}):
 * the page minus the margin packed with the gap, both orientations tried. With
 * contour cut (`cut`) stickers never touch the CameraCut marks (squares
 * 5.5–14.5 mm from the page edges at the corners) nor the sheet number
 * bottom-centre, +1 mm: per axis the margin is the setting or the marks'
 * 15.5 mm, the block centred or pushed to either side, cells that would still
 * touch a mark are left empty — whichever fits the most. Print only
 * (`cut: false`): no marks, no number, nothing kept clear.
 *
 * A4+: one grid for one half (297 × 210, the outer edge carries the marks of
 * BOTH halves, the middle side keeps {@link STICKER_GUILLOTINE_CLEAR_MM});
 * the bottom half is the top one mirrored (positions only, artwork upright).
 * `cardsPerSheet` = per A4+ sheet (one half).
 *
 * `kaymaMm` («одним контуром с белой каймой»): the cut runs that far outside
 * the artwork, so the footprint is the artwork + 2 × kayma, footprints at
 * least 1 mm apart (artworks ≥ 2 × kayma + 1 mm), the footprint kept off the
 * marks. Placements are the artwork rects.
 *
 * Placements are in page coordinates (reading order). The ONE per-sheet
 * count of a sticker line: wizard, pricing, board and PDFs.
 */
/**
 * What a sticker page is laid out in: the page (W × PH), the region laid out
 * (the page, or one A4+ half of height H with its outer edge at y = 0) and
 * the zones nothing may touch in that region (CameraCut marks and the sheet
 * number with contour cut; A4+: the bottom half's zones mirrored onto the top).
 */
function stickerLayoutRegion(input: {
  format: StickerSheetFormat;
  cut: boolean;
  pageMm?: { widthMm: number; heightMm: number };
  symmetric?: boolean;
}): { W: number; PH: number; H: number; half: boolean; keepOut: RectMm[] } {
  const page = input.pageMm ?? STICKER_LAYOUT_PAGE_MM[input.format];
  const W = page.widthMm;
  const PH = page.heightMm;
  const half = input.format === "A4+" && !input.pageMm;
  const H = half ? PH / 2 : PH;
  const ownKeepOut = input.cut ? sheetMarkKeepOutRectsMm(W, PH) : [];
  const pageKeepOut = input.symmetric
    ? ownKeepOut.flatMap((r) => [
        r,
        { x0: W - r.x1, x1: W - r.x0, y0: r.y0, y1: r.y1 },
        { x0: r.x0, x1: r.x1, y0: PH - r.y1, y1: PH - r.y0 },
        { x0: W - r.x1, x1: W - r.x0, y0: PH - r.y1, y1: PH - r.y0 },
      ])
    : ownKeepOut;
  const keepOut: RectMm[] = half
    ? pageKeepOut.map((r) => (r.y0 >= PH / 2 ? { x0: r.x0, x1: r.x1, y0: PH - r.y1, y1: PH - r.y0 } : r))
    : pageKeepOut;
  return { W, PH, H, half, keepOut };
}

/** Gap between sticker footprints: the art gap, minus both kaymas (at least 1 mm) with a kayma. */
function stickerFootprintGapMm(gapMm: number, kaymaMm: number): number {
  const artGap = Math.max(0, gapMm);
  return kaymaMm > 0 ? Math.max(artGap - 2 * kaymaMm, 1) : artGap;
}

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
  /** White border outside the artwork (cut «одним контуром»), mm. */
  kaymaMm?: number;
  /**
   * Another layout page (mm, portrait) laid out whole — no A4+ halves
   * (postcards on the Purcell: an A4 plane on real A4+ paper). Default: the
   * sticker page of `format`.
   */
  pageMm?: { widthMm: number; heightMm: number };
  /**
   * Duplex-safe: the block is always centred and the keep-out zones are
   * mirrored both ways (the sheet number also kept clear at the top), so the
   * set of pieces maps onto itself when the sheet is turned or flipped and a
   * back printed 180° registers with the front (postcards on the Purcell).
   */
  symmetric?: boolean;
}): StickerSheetLayout {
  // Region laid out: the page, or one A4+ half (outer edge at y = 0).
  const { W, PH, H, half, keepOut } = stickerLayoutRegion(input);
  const k = Math.max(0, input.kaymaMm ?? 0);
  const artGap = Math.max(0, input.gapMm);
  const gap = stickerFootprintGapMm(input.gapMm, k);
  const baseMargin = Math.max(0, input.marginMm);
  const edge = sheetMarkKeepOutEdgeMm();
  const margins = input.cut ? uniq([baseMargin, Math.max(baseMargin, edge)]) : [baseMargin];
  const farMargin = (m: number) => (half ? STICKER_GUILLOTINE_CLEAR_MM : m);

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
  const touches = (cell: RectMm, kz: RectMm): boolean => {
    if (!rectsOverlap(cell, kz)) return false;
    if (!circle) return true;
    const cx = (cell.x0 + cell.x1) / 2;
    const cy = (cell.y0 + cell.y1) / 2;
    const r = Math.min(cell.x1 - cell.x0, cell.y1 - cell.y0) / 2;
    const dx = Math.max(kz.x0 - cx, 0, cx - kz.x1);
    const dy = Math.max(kz.y0 - cy, 0, cy - kz.y1);
    return dx * dx + dy * dy < r * r - 1e-9;
  };
  const positions = (lo: number, hi: number, size: number, block: number): number[] => {
    const centred = lo + (size - lo - hi - block) / 2;
    if (input.symmetric) return centred >= lo - FIT_EPS ? [centred] : [];
    const list = [centred, lo, size - hi - block];
    // Clear the marks on this axis when there is room for it.
    if (input.cut) list.push(Math.max(lo, edge), size - Math.max(hi, edge) - block);
    return uniq(list).filter((v) => v >= lo - FIT_EPS && v + block <= size - hi + FIT_EPS);
  };
  for (const rotated of [false, true]) {
    const slotW = (rotated ? input.heightMm : input.widthMm) + 2 * k;
    const slotH = (rotated ? input.widthMm : input.heightMm) + 2 * k;
    for (const mx of margins) {
      const columns = fitCount(W - 2 * mx, slotW, gap);
      if (columns === 0) continue;
      const blockW = columns * slotW + (columns - 1) * gap;
      for (const my of margins) {
        const myFar = farMargin(my);
        const rows = fitCount(H - my - myFar, slotH, gap);
        if (rows === 0) continue;
        const blockH = rows * slotH + (rows - 1) * gap;
        for (const x0 of positions(mx, mx, W, blockW)) {
          for (const y0 of positions(my, myFar, H, blockH)) {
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
                  if (keepOut.some((kz) => touches(cell, kz))) skipped.push(r * columns + c);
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
      sheetHeightCm: PH / 10,
      slotWidthCm: input.widthMm / 10,
      slotHeightCm: input.heightMm / 10,
      rotated: false,
      columns: 0,
      rows: 0,
      cardsPerSheet: 0,
      gapCm: artGap / 10,
      marginXCm: 0,
      marginYCm: 0,
      placements: [],
      skippedCells: [],
      pagePlacements: [],
      kaymaMm: k,
    };
  }
  const b = best;
  const skip = new Set(b.skipped);
  // Artwork rects (footprint minus the kayma), half / page coordinates.
  const artW = b.slotW - 2 * k;
  const artH = b.slotH - 2 * k;
  const cells: Array<{ x: number; y: number }> = [];
  for (let r = 0; r < b.rows; r++) {
    for (let c = 0; c < b.columns; c++) {
      if (skip.has(r * b.columns + c)) continue;
      cells.push({ x: b.x0 + c * (b.slotW + gap) + k, y: b.y0 + r * (b.slotH + gap) + k });
    }
  }
  const pagePlacements = cells.map((p) => ({ xMm: p.x, yMm: p.y, widthMm: artW, heightMm: artH, rotated: b.rotated }));
  if (half) {
    // Bottom half: the top one mirrored about the middle line (reading order kept).
    const bottom = cells
      .map((p) => ({ xMm: p.x, yMm: PH - p.y - artH, widthMm: artW, heightMm: artH, rotated: b.rotated }))
      .sort((p, q) => p.yMm - q.yMm || p.xMm - q.xMm);
    pagePlacements.push(...bottom);
  }
  const placements: StickerSheetLayout["placements"][number][] = pagePlacements.slice(0, b.count).map((p, i) => ({
    tileId: `card-${i + 1}`,
    label: `${i + 1}/${b.count}`,
    xCm: p.xMm / 10,
    yCm: p.yMm / 10,
    widthCm: p.widthMm / 10,
    heightCm: p.heightMm / 10,
    rotated: p.rotated,
  }));
  return {
    sheetWidthCm: W / 10,
    sheetHeightCm: PH / 10,
    slotWidthCm: artW / 10,
    slotHeightCm: artH / 10,
    rotated: b.rotated,
    columns: b.columns,
    rows: b.rows,
    cardsPerSheet: b.count,
    gapCm: (gap + 2 * k) / 10,
    marginXCm: (b.x0 + k) / 10,
    marginYCm: (b.y0 + k) / 10,
    placements,
    skippedCells: b.skipped,
    pagePlacements,
    kaymaMm: k,
  };
}

/** One design of a «Пакет файлов»: its ordered size (mm; a circle: the diameter both ways) and copies. */
export interface StickerPackDesign {
  id: string;
  widthMm: number;
  heightMm: number;
  copies: number;
}

/** One sticker of a mixed page: the design's artwork rect on the printed page (mm). */
export interface StickerMixedPlacement {
  fileId: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  /** Artwork turned 90° (its width runs down the page). */
  rotated: boolean;
}

export interface StickerMixedLayout {
  /** false: every design has one size — the ordinary grid of {@link computeStickerSheetLayout}, pooled as before. */
  mixed: boolean;
  /** Every printed page (A4+: both halves), stickers in reading order. */
  pages: StickerMixedPlacement[][];
  /** Sheets of the format (A4+: halves, an even count). */
  sheets: number;
  pieces: number;
  /** Designs whose size fits no page (none of their stickers is placed). */
  unfit: string[];
  sheetWidthCm: number;
  sheetHeightCm: number;
  kaymaMm: number;
  /** The grid of a one-size pack (null when mixed / nothing fits). */
  grid: StickerSheetLayout | null;
  /** Which packing won (mixed only). */
  strategy: string;
  /**
   * «Листов» pack ({@link computeStickerSheetsModeLayout}): every design with
   * its whole sheets of the format (A4+: halves) and its own grid count per
   * sheet, in print order. Absent in «штук».
   */
  designSheets?: StickerPackDesignSheets[];
}

/** One design of a «листов» pack: its sheets of the format (A4+: halves) and stickers per sheet (0 = does not fit). */
export interface StickerPackDesignSheets {
  id: string;
  sheets: number;
  perSheet: number;
}

const SAME_SIZE_MM = 0.05;

function sameSize(a: { widthMm: number; heightMm: number }, b: { widthMm: number; heightMm: number }): boolean {
  return Math.abs(a.widthMm - b.widthMm) <= SAME_SIZE_MM && Math.abs(a.heightMm - b.heightMm) <= SAME_SIZE_MM;
}

/** Sizes of a pack (as ordered, a circle by its diameter), most pieces first: «10×9 ×42 · 7×11 ×16». */
export function stickerPackSizes(
  shape: StickerShape,
  designs: ReadonlyArray<{ widthMm: number; heightMm: number; copies?: number | null }>,
): Array<{ widthMm: number; heightMm: number; pieces: number; designs: number }> {
  const out: Array<{ widthMm: number; heightMm: number; pieces: number; designs: number; first: number }> = [];
  designs.forEach((d, i) => {
    const fp = stickerFootprintMm(shape, d.widthMm, d.heightMm);
    const copies = Math.max(1, Math.floor(d.copies ?? 1));
    const hit = out.find((s) => sameSize(s, fp));
    if (hit) {
      hit.pieces += copies;
      hit.designs += 1;
    } else out.push({ widthMm: fp.widthMm, heightMm: fp.heightMm, pieces: copies, designs: 1, first: i });
  });
  return out
    .sort((a, b) => b.pieces - a.pieces || a.first - b.first)
    .map(({ widthMm, heightMm, pieces, designs: n }) => ({ widthMm, heightMm, pieces, designs: n }));
}

/**
 * What a pack's sheets depend on besides its pieces: a mixed pack its sizes
 * and their pieces, a «листов» pack («sheets:» + the same) its mode — «» for
 * a line of one size counted in pieces (unchanged for every line saved before).
 */
export function stickerPackSizesKey(
  st:
    | {
        mixedSizes?: boolean;
        sizes?: ReadonlyArray<{ widthMm: number; heightMm: number; pieces: number }>;
        pooled?: boolean;
        quantityMode?: StickerQuantityMode;
      }
    | null
    | undefined,
): string {
  const bySheets = st?.pooled === true && st.quantityMode === "sheets";
  if (!st?.mixedSizes && !bySheets) return "";
  const sizes = st?.mixedSizes
    ? (st.sizes ?? []).map((s) => `${Math.round(s.widthMm * 10) / 10}x${Math.round(s.heightMm * 10) / 10}*${s.pieces}`).join(",")
    : "";
  return bySheets ? `sheets:${sizes}` : sizes;
}

/** A «Пакет файлов» counted in whole sheets («листов»): each sheet holds one design only. */
export function stickerLineBySheets(st: { pooled?: boolean; quantityMode?: StickerQuantityMode } | null | undefined): boolean {
  return st?.pooled === true && st.quantityMode === "sheets";
}

/**
 * Stickers of one size on one sheet of the format (A4+: one half) — the
 * single-size grid of {@link computeStickerSheetLayout}; 0 = does not fit.
 * The «листов» count of a pack's design: sheets × this.
 */
export function stickerPerSheetOf(input: {
  format: StickerSheetFormat;
  shape: StickerShape;
  cut: boolean;
  kaymaMm?: number;
  marginMm: number;
  gapMm: number;
  widthMm: number;
  heightMm: number;
}): number {
  const fp = stickerFootprintMm(input.shape, input.widthMm, input.heightMm);
  return computeStickerSheetLayout({
    format: input.format,
    widthMm: fp.widthMm,
    heightMm: fp.heightMm,
    marginMm: input.marginMm,
    gapMm: input.gapMm,
    cut: input.cut,
    shape: input.shape,
    kaymaMm: input.kaymaMm ?? 0,
  }).cardsPerSheet;
}

/**
 * Whole sheets of a «листов» design from its stored pieces: pieces ÷ its
 * count per sheet, rounded up, at least 1 (0 when the size does not fit).
 */
export function stickerSheetsFromCopies(copies: number | null | undefined, perSheet: number): number {
  if (!(perSheet > 0)) return 0;
  return Math.max(1, Math.ceil(Math.max(1, Math.floor(copies ?? 1)) / perSheet));
}

/** True when the designs of a pack are not all of one size (a circle compares diameters). */
export function stickerPackIsMixed(shape: StickerShape, designs: ReadonlyArray<{ widthMm: number; heightMm: number }>): boolean {
  const first = designs[0];
  if (!first) return false;
  const f0 = stickerFootprintMm(shape, first.widthMm, first.heightMm);
  return designs.some((d) => !sameSize(stickerFootprintMm(shape, d.widthMm, d.heightMm), f0));
}

/**
 * «Пакет файлов» laid out on the pages: every design at its own size, its
 * copies consecutive (designs in the given print order). The ONE layout of a
 * sticker pack — wizard, server, board, previews and PDFs.
 *
 * - One size (all designs alike): exactly the grid of
 *   {@link computeStickerSheetLayout}, the pieces poured into its slots in
 *   order (`stickerPooledPages`) — lines saved before mixed sizes print as before.
 * - Mixed sizes: {@link packMixedStickers} on the same page / A4+ half with
 *   the same margins, gap, kayma footprint and keep-out zones (marks, sheet
 *   number; A4+: the guillotine clearance, the bottom half the top one
 *   mirrored), fewest pages; then each size's slots (page by page, reading
 *   order) take that size's designs in order, so a design's copies sit
 *   together. A design ordered the other way round than its slot is turned.
 *   The page count depends only on the sizes and their counts.
 *
 * `minSheets`: never fewer sheets than this (a stored line), empty pages appended.
 *
 * `quantityMode: "sheets"` («листов»): every sheet holds ONE design in its
 * own grid ({@link computeStickerSheetsModeLayout}); absent / «pieces»: as above.
 */
export function computeStickerMixedLayout(input: {
  format: StickerSheetFormat;
  marginMm: number;
  gapMm: number;
  cut: boolean;
  shape: StickerShape;
  kaymaMm?: number;
  designs: readonly StickerPackDesign[];
  minSheets?: number;
  quantityMode?: StickerQuantityMode;
}): StickerMixedLayout {
  if (input.quantityMode === "sheets") return computeStickerSheetsModeLayout(input);
  const format = input.format;
  const k = Math.max(0, input.kaymaMm ?? 0);
  const { W, PH, H, half, keepOut } = stickerLayoutRegion({ format, cut: input.cut });
  const designs = input.designs.map((d) => ({
    id: d.id,
    copies: Math.max(1, Math.floor(d.copies)),
    ...stickerFootprintMm(input.shape, d.widthMm, d.heightMm),
  }));
  const pieces = designs.reduce((s, d) => s + d.copies, 0);
  const base = { pieces, sheetWidthCm: W / 10, sheetHeightCm: PH / 10, kaymaMm: k };
  const withMin = (sheets: number) =>
    Math.max(sheets, input.minSheets && input.minSheets > 0 ? stickerRoundSheets(input.minSheets, format) : 0);
  const padPages = (pages: StickerMixedPlacement[][], sheets: number) => {
    const want = stickerPagesForSheets(sheets, format);
    while (pages.length < want) pages.push([]);
    return pages;
  };

  if (designs.length === 0) {
    return { ...base, mixed: false, pages: [], sheets: 0, unfit: [], grid: null, strategy: "none" };
  }

  if (!stickerPackIsMixed(input.shape, designs)) {
    const first = designs[0]!;
    const grid = computeStickerSheetLayout({
      format,
      widthMm: first.widthMm,
      heightMm: first.heightMm,
      marginMm: input.marginMm,
      gapMm: input.gapMm,
      cut: input.cut,
      shape: input.shape,
      kaymaMm: k,
    });
    if (grid.cardsPerSheet === 0) {
      return { ...base, mixed: false, pages: [], sheets: 0, unfit: designs.map((d) => d.id), grid, strategy: "grid" };
    }
    const sheets = withMin(stickerSheetsForQuantity(pieces, grid.cardsPerSheet, format));
    const slots = grid.pagePlacements;
    const pages = stickerPooledPages(designs, slots.length, stickerPagesForSheets(sheets, format)).map((ids) =>
      ids.map((fileId, i) => ({ fileId, ...slots[i]! })),
    );
    return { ...base, mixed: false, pages, sheets, unfit: [], grid, strategy: "grid" };
  }

  // Mixed: one group per footprint (either way round), its designs in print order.
  const gap = stickerFootprintGapMm(input.gapMm, k);
  const margin = Math.max(0, input.marginMm);
  const area = { x0: margin, y0: margin, x1: W - margin, y1: H - (half ? STICKER_GUILLOTINE_CLEAR_MM : margin) };
  const groups: Array<{ w: number; h: number; count: number; designs: typeof designs }> = [];
  for (const d of designs) {
    const fw = d.widthMm + 2 * k;
    const fh = d.heightMm + 2 * k;
    const g = groups.find(
      (x) =>
        (Math.abs(x.w - fw) <= SAME_SIZE_MM && Math.abs(x.h - fh) <= SAME_SIZE_MM) ||
        (Math.abs(x.w - fh) <= SAME_SIZE_MM && Math.abs(x.h - fw) <= SAME_SIZE_MM),
    );
    if (g) {
      g.count += d.copies;
      g.designs.push(d);
    } else groups.push({ w: fw, h: fh, count: d.copies, designs: [d] });
  }
  const packed = packMixedStickers({ area, keepOut, gap, groups });
  const unfit = groups.flatMap((g, i) => (packed.unplaced[i]! > 0 ? g.designs.map((d) => d.id) : []));

  // Printed pages of slots: a page, or (A4+) half 2p on top and half 2p + 1 mirrored about the middle line below.
  type Slot = { group: number; x: number; y: number; w: number; h: number };
  const slotPages: Slot[][] = [];
  if (half) {
    for (let p = 0; p < Math.ceil(packed.bins.length / 2); p++) {
      const top = packed.bins[2 * p] ?? [];
      const bottom = (packed.bins[2 * p + 1] ?? []).map((sl) => ({ ...sl, y: PH - sl.y - sl.h }));
      slotPages.push([...top, ...bottom]);
    }
  } else {
    for (const bin of packed.bins) slotPages.push([...bin]);
  }
  for (const page of slotPages) page.sort((a, b) => (a.y - b.y > 1e-6 ? 1 : b.y - a.y > 1e-6 ? -1 : a.x - b.x));
  // Each size's slots (page by page, reading order) take its designs in order, copies consecutive.
  const queues = groups.map((g) => g.designs.flatMap((d) => Array.from({ length: d.copies }, () => d)));
  const taken = groups.map(() => 0);
  const pages: StickerMixedPlacement[][] = slotPages.map((page) =>
    page.flatMap((sl) => {
      const d = queues[sl.group]![taken[sl.group]!++];
      if (!d) return [];
      const aw = sl.w - 2 * k;
      const ah = sl.h - 2 * k;
      const asOrdered = Math.abs(aw - d.widthMm) <= SAME_SIZE_MM && Math.abs(ah - d.heightMm) <= SAME_SIZE_MM;
      return [{ fileId: d.id, xMm: sl.x + k, yMm: sl.y + k, widthMm: aw, heightMm: ah, rotated: !asOrdered }];
    }),
  );
  const sheets = withMin(half ? stickerRoundSheets(packed.bins.length, format) : packed.bins.length);
  return { ...base, mixed: true, pages: padPages(pages, sheets), sheets, unfit, grid: null, strategy: packed.strategy };
}

/**
 * «Пакет файлов» counted in whole sheets («листов», the client buys sheets:
 * «5 foi A4» = five A4 sheets of that design, as many stickers as fit). Every
 * sheet of the format holds ONE design in that design's own single-size grid
 * ({@link computeStickerSheetLayout}: same margins, gap, kayma footprint,
 * keep-out zones for the CameraCut marks and the sheet number); a design gets
 * ⌈copies ÷ its count per sheet⌉ sheets (at least 1), every one filled full.
 * Designs take their sheets one after another in the given print order.
 *
 * A3+: a design's sheet = one A3 page. A4+: a sheet = one half of the A3 page
 * (the top half of page p is sheet 2p, the bottom half sheet 2p + 1), so the
 * two halves of a page may hold different designs of different sizes — each
 * half its own grid, the guillotine clearance kept on both; an odd count of
 * halves leaves the last bottom half empty (A4+ is printed and priced in pairs).
 *
 * `mixed`: the designs are not all of one size; `grid`: the one grid of a
 * one-size pack; `designSheets`: each design's sheets and count per sheet.
 */
export function computeStickerSheetsModeLayout(input: {
  format: StickerSheetFormat;
  marginMm: number;
  gapMm: number;
  cut: boolean;
  shape: StickerShape;
  kaymaMm?: number;
  designs: readonly StickerPackDesign[];
  minSheets?: number;
}): StickerMixedLayout {
  const format = input.format;
  const k = Math.max(0, input.kaymaMm ?? 0);
  const page = STICKER_LAYOUT_PAGE_MM[format];
  const designs = input.designs.map((d) => ({
    id: d.id,
    copies: Math.max(1, Math.floor(d.copies)),
    ...stickerFootprintMm(input.shape, d.widthMm, d.heightMm),
  }));
  // One grid per size (a pack usually has one or two).
  const grids: Array<{ widthMm: number; heightMm: number; grid: StickerSheetLayout }> = [];
  const gridOf = (d: { widthMm: number; heightMm: number }): StickerSheetLayout => {
    const hit = grids.find((g) => sameSize(g, d));
    if (hit) return hit.grid;
    const grid = computeStickerSheetLayout({
      format,
      widthMm: d.widthMm,
      heightMm: d.heightMm,
      marginMm: input.marginMm,
      gapMm: input.gapMm,
      cut: input.cut,
      shape: input.shape,
      kaymaMm: k,
    });
    grids.push({ widthMm: d.widthMm, heightMm: d.heightMm, grid });
    return grid;
  };
  const perDesign = designs.map((d) => {
    const grid = gridOf(d);
    const perSheet = grid.cardsPerSheet;
    return { id: d.id, grid, perSheet, sheets: stickerSheetsFromCopies(d.copies, perSheet) };
  });
  const unfit = perDesign.filter((d) => d.perSheet === 0).map((d) => d.id);
  // The sheets in print order: a design's sheets one after another.
  const units = perDesign.flatMap((d) => Array.from({ length: d.sheets }, () => d));
  const placed = (d: (typeof perDesign)[number], slots: StickerSheetLayout["pagePlacements"]): StickerMixedPlacement[] =>
    slots.map((p) => ({ fileId: d.id, xMm: p.xMm, yMm: p.yMm, widthMm: p.widthMm, heightMm: p.heightMm, rotated: p.rotated }));
  const pages: StickerMixedPlacement[][] = [];
  if (format === "A4+") {
    // `pagePlacements` of an A4+ grid: the top half first (`perSheet` stickers), then the bottom half.
    for (let p = 0; p < Math.ceil(units.length / 2); p++) {
      const top = units[2 * p]!;
      const bottom = units[2 * p + 1];
      pages.push([
        ...placed(top, top.grid.pagePlacements.slice(0, top.perSheet)),
        ...(bottom ? placed(bottom, bottom.grid.pagePlacements.slice(bottom.perSheet, 2 * bottom.perSheet)) : []),
      ]);
    }
  } else {
    for (const u of units) pages.push(placed(u, u.grid.pagePlacements.slice(0, u.perSheet)));
  }
  const counted = stickerRoundSheets(units.length, format);
  const sheets = Math.max(counted, input.minSheets && input.minSheets > 0 ? stickerRoundSheets(input.minSheets, format) : 0);
  const wantPages = stickerPagesForSheets(sheets, format);
  while (pages.length < wantPages) pages.push([]);
  const mixed = stickerPackIsMixed(input.shape, designs);
  return {
    mixed,
    pages,
    sheets,
    pieces: perDesign.reduce((s, d) => s + d.sheets * d.perSheet, 0),
    unfit,
    sheetWidthCm: page.widthMm / 10,
    sheetHeightCm: page.heightMm / 10,
    kaymaMm: k,
    grid: !mixed && perDesign[0] && perDesign[0].perSheet > 0 ? perDesign[0].grid : null,
    strategy: "sheets",
    designSheets: perDesign.map((d) => ({ id: d.id, sheets: d.sheets, perSheet: d.perSheet })),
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
  const where =
    input.format === "A4+"
      ? `на половину страницы A3 (${page.widthMm}×${page.heightMm / 2} мм, лист A4+)`
      : `на страницу ${page.name} (${page.widthMm}×${page.heightMm} мм)`;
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
  /**
   * How staff typed the run; the stored `quantity` is always pieces. A
   * «Пакет файлов» with «sheets» is laid out by whole sheets, one design per
   * sheet ({@link computeStickerSheetsModeLayout}); each file's `copies` =
   * its sheets × its own count per sheet.
   */
  quantityMode: StickerQuantityMode;
  /** Margin inside the layout page (mm); lines without `layoutPage` stored it from the SRA3+ paper edge. */
  marginMm: number;
  gapMm: number;
  /**
   * Page the sheet is laid out on (A3 for A3+, A4 for A4+), printed at 100 % on the
   * sticker paper. Absent on lines saved before 2026-12-15 (laid out on the whole SRA3+).
   */
  layoutPage?: "A3" | "A4";
  /** «по контуру» with cut: what was chosen in the wizard (absent on older lines = by shape). */
  cutModeChoice?: StickerCutModeChoice;
  /** The cut actually made: «outline» = one contour with `kaymaMm` white border outside the art, «each» = every sticker of a ready sheet. */
  cutMode?: StickerCutMode;
  kaymaMm?: number;
  /** «Пакет файлов»: several designs on the line, each file with its own copies (pieces pooled on the sheets). */
  pooled?: boolean;
  /**
   * «Пакет файлов» of DIFFERENT sizes: each file has its own size
   * (`File.stickerWidthMm / stickerHeightMm`; absent = `widthMm × heightMm`),
   * all laid out together ({@link computeStickerMixedLayout}). `widthMm ×
   * heightMm` is then the size with the most pieces, `cardsPerSheet` only the
   * average per sheet: counts come from the mixed layout of the files.
   */
  mixedSizes?: boolean;
  /** Mixed sizes: each size as ordered (mm) with its pieces and designs, most pieces first. */
  sizes?: Array<{ widthMm: number; heightMm: number; pieces: number; designs: number }>;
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

/** «10×9 см ×42 · 7×11 ×16 · 9×13 ×16» (circles «Ø5 см ×42 · Ø3 ×16»): the sizes of a mixed pack, in cm. */
export function stickerPackSizesRu(
  shape: StickerShape,
  sizes: ReadonlyArray<{ widthMm: number; heightMm: number; pieces: number }>,
): string {
  const cm = (v: number) => String(Math.round(v) / 10);
  return sizes
    .map((s, i) => {
      const unit = i === 0 ? " см" : "";
      const size = shape === "circle" ? `Ø${cm(s.widthMm)}` : `${cm(s.widthMm)}×${cm(s.heightMm)}`;
      return `${size}${unit} ×${s.pieces}`;
    })
    .join(" · ");
}

/** «A3+ · круг Ø65 · с резкой» / «A4+ (2 на A3+) · …» for the workshop and order views. */
export function stickerSheetSummaryRu(info: StickerSheetLineInfo): string {
  const size =
    info.mixedSizes && info.sizes && info.sizes.length > 0
      ? `разные размеры: ${stickerPackSizesRu(info.shape, info.sizes)}`
      : info.shape === "circle"
        ? `Ø${mm(info.widthMm)}`
        : `${mm(info.widthMm)}×${mm(info.heightMm)} мм`;
  const kayma = stickerLineKaymaMm(info);
  const auto = info.cutModeChoice === "auto" ? " (авто)" : "";
  const cut = !info.cut
    ? "без резки"
    : info.shape !== "contour" || !info.cutModeChoice
      ? "с резкой"
      : kayma > 0
        ? `резка: одним контуром, кайма ${mm(kayma)} мм${auto}`
        : info.cutMode === "each"
          ? `резка: каждую наклейку отдельно${auto}`
          : `резка: по форме${auto}`;
  // A pack of mixed sizes: «прямоугольник · разные размеры: …», else «прямоугольник 65×65 мм».
  const shapeSize = info.mixedSizes && info.sizes && info.sizes.length > 0 ? `${STICKER_SHAPE_LABEL_RU[info.shape]} · ${size}` : `${STICKER_SHAPE_LABEL_RU[info.shape]} ${size}`;
  return [
    normalizeStickerSheetFormat(info.format) === "A4+" ? "A4+ (2 на A3+)" : info.format,
    shapeSize,
    cut,
    // «Листов» pack: the client bought whole sheets, one design on each.
    ...(stickerLineBySheets(info) ? ["по листам: 1 макет на лист"] : []),
  ].join(" · ");
}

/** Paper (A3+ sticker sheets) a stored line consumes; other sheet lines: their sheets. */
export function sheetLinePaperSheets(data: {
  sheetsUsed: number;
  stickerSheet?: { paperSheetsUsed?: number } | null;
  /** Postcards: A4+ sheets (an A3+ sheet = 2); on A3+-only paper, A3+ sheets. */
  postcard?: { paperSheetsUsed?: number } | null;
  /** Business cards / flyers printed on A3+ (`effectiveSheetLine`): A4+ sheets. */
  printSheet?: { paperSheetsUsed: number } | null;
}): number {
  const p = data.stickerSheet?.paperSheetsUsed ?? data.postcard?.paperSheetsUsed ?? data.printSheet?.paperSheetsUsed;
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
  /** Business cards / flyers printed on another sheet than the paper's own. */
  printSheet?: { format: string } | null;
}): 1 | 2 {
  const fmt = normalizeStickerSheetFormat(data.stickerSheet?.format ?? data.postcard?.format ?? data.printSheet?.format);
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
  printSheet?: { format: string } | null;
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
  /** A pooled line with «sheets»: one design per sheet, pieces recomputed from the sheets (`designCopies`). */
  quantityMode: StickerQuantityMode;
  /** Stickers (pieces). In «sheets» mode the caller sends sheets × per sheet. */
  quantity: number;
  customerType: BusinessCardCustomerType;
  settings?: StickerSheetSettings;
  /** «Резка» chosen (contour + cut only); default «auto». */
  cutModeChoice?: StickerCutModeChoice;
  /** What «auto» resolved to from the artwork (wizard); absent → by shape. */
  cutModeResolved?: StickerCutMode;
  /** «Пакет файлов» line (pieces = Σ copies of its files). */
  pooled?: boolean;
  /**
   * «Пакет файлов»: every design (file) with its own size — as ordered, mm, a
   * circle by its diameter; absent = the line's `widthMm × heightMm` — and
   * copies. Designs of different sizes are laid out together
   * ({@link computeStickerMixedLayout}); one size for all is an ordinary line of that size.
   */
  designs?: ReadonlyArray<{ widthMm?: number | null; heightMm?: number | null; copies: number }>;
}

/** The resolved cut mode and kayma of a sticker line (non-contour / no cut → by shape, 0). */
export function stickerCutModeOf(input: {
  shape: StickerShape;
  cut: boolean;
  cutModeChoice?: StickerCutModeChoice;
  cutModeResolved?: StickerCutMode;
  kaymaMm: number;
}): { choice: StickerCutModeChoice | null; mode: StickerCutMode; kaymaMm: number } {
  if (input.shape !== "contour" || !input.cut) return { choice: null, mode: "shape", kaymaMm: 0 };
  const choice = input.cutModeChoice ?? "auto";
  const mode = choice === "auto" ? (input.cutModeResolved ?? "shape") : choice;
  return { choice, mode, kaymaMm: mode === "outline" ? input.kaymaMm : 0 };
}

/** Kayma (mm) a stored line is laid out / cut with. */
export function stickerLineKaymaMm(st: Pick<StickerSheetLineInfo, "shape" | "cut" | "cutMode" | "kaymaMm">): number {
  return st.shape === "contour" && st.cut && st.cutMode === "outline" ? (st.kaymaMm ?? STICKER_SHEET_DEFAULTS.kaymaMm) : 0;
}

/**
 * The persisted sheet-line snapshot of a sticker run (same shape as business
 * cards / flyers plus `stickerSheet`), shared by the server resolver and the
 * wizard so the shown price is the stored one.
 */
export function buildStickerSheetLineData(
  input: StickerSheetBuildInput,
):
  | {
      ok: true;
      data: BusinessCardLineData;
      /**
       * «Листов» pack: each design's pieces as laid out (its whole sheets × its
       * own count per sheet), in `designs` order — what its file's `copies`
       * must be (the server stores these, never the sent ones).
       */
      designCopies?: number[];
    }
  | { ok: false; code: StickerSheetBuildError; /** The size that is out of range / does not fit (mixed packs: that design's). */ sizeMm?: { widthMm: number; heightMm: number } } {
  const settings = input.settings ?? STICKER_SHEET_DEFAULTS;
  const inRange = (v: number) => Number.isFinite(v) && v >= STICKER_MIN_SIDE_MM && v <= STICKER_MAX_SIDE_MM;
  const lineFp = stickerFootprintMm(input.shape, input.widthMm, input.heightMm);
  if (!inRange(lineFp.widthMm) || !inRange(lineFp.heightMm)) return { ok: false, code: "sticker_size_invalid", sizeMm: lineFp };
  if (!Number.isInteger(input.quantity) || input.quantity < 1) return { ok: false, code: "bc_quantity_invalid" };
  if (input.quantity > STICKER_MAX_QUANTITY) return { ok: false, code: "bc_quantity_max" };

  // «Пакет файлов»: every design at its own size (absent = the line's).
  let designs: StickerPackDesign[] | null =
    input.pooled && input.designs && input.designs.length > 0
      ? input.designs.map((d, i) => ({
          id: `d${i}`,
          ...stickerFootprintMm(input.shape, d.widthMm ?? input.widthMm, d.heightMm ?? input.heightMm),
          copies: d.copies,
        }))
      : null;
  for (const d of designs ?? []) {
    if (!inRange(d.widthMm) || !inRange(d.heightMm)) return { ok: false, code: "sticker_size_invalid", sizeMm: { widthMm: d.widthMm, heightMm: d.heightMm } };
  }

  const cutMode = stickerCutModeOf({
    shape: input.shape,
    cut: input.cut,
    cutModeChoice: input.cutModeChoice,
    cutModeResolved: input.cutModeResolved,
    kaymaMm: settings.kaymaMm,
  });
  // «Листов» pack: one design per sheet, each sheet full — the pieces follow from the sheets.
  let bySheetsLayout: StickerMixedLayout | null = null;
  if (designs && input.quantityMode === "sheets") {
    bySheetsLayout = computeStickerSheetsModeLayout({
      format: input.format,
      marginMm: settings.marginMm,
      gapMm: settings.gapMm,
      cut: input.cut,
      shape: input.shape,
      kaymaMm: cutMode.kaymaMm,
      designs,
    });
    const bad = designs.find((d) => bySheetsLayout!.unfit.includes(d.id));
    if (bad || bySheetsLayout.sheets === 0) {
      return { ok: false, code: "sticker_does_not_fit_sheet", sizeMm: bad ? { widthMm: bad.widthMm, heightMm: bad.heightMm } : lineFp };
    }
    const sheetsOf = bySheetsLayout.designSheets!;
    designs = designs.map((d, i) => ({ ...d, copies: sheetsOf[i]!.sheets * sheetsOf[i]!.perSheet }));
    if (bySheetsLayout.pieces > STICKER_MAX_QUANTITY) return { ok: false, code: "bc_quantity_max" };
  }
  const mixed = designs != null && stickerPackIsMixed(input.shape, designs);
  const sizes = designs ? stickerPackSizes(input.shape, designs) : null;
  // One size for every design: that size is the line's (a pack whose files all say 50×50 is a 50×50 line).
  const fp = designs && sizes && sizes.length > 0 ? { widthMm: sizes[0]!.widthMm, heightMm: sizes[0]!.heightMm } : lineFp;
  const gridOf = (size: { widthMm: number; heightMm: number }) =>
    computeStickerSheetLayout({
      format: input.format,
      widthMm: size.widthMm,
      heightMm: size.heightMm,
      marginMm: settings.marginMm,
      gapMm: settings.gapMm,
      cut: input.cut,
      shape: input.shape,
      kaymaMm: cutMode.kaymaMm,
    });
  const layout = gridOf(fp);
  if (layout.cardsPerSheet === 0) return { ok: false, code: "sticker_does_not_fit_sheet", sizeMm: fp };

  let sheetsUsed: number;
  let cardsPerSheet = layout.cardsPerSheet;
  // «Листов»: the stored run is what the sheets hold (Σ sheets × per sheet), never the sent pieces.
  const quantity = bySheetsLayout ? bySheetsLayout.pieces : input.quantity;
  if (bySheetsLayout) {
    sheetsUsed = bySheetsLayout.sheets;
    // Mixed sizes: only the average per sheet (counts come from the layout); one size: its grid.
    if (mixed) cardsPerSheet = Math.ceil(quantity / sheetsUsed);
  } else if (mixed && designs && sizes) {
    // Every size must fit the page by itself (with the marks / number / A4+ clearance).
    for (const sz of sizes) {
      if (gridOf(sz).cardsPerSheet === 0) return { ok: false, code: "sticker_does_not_fit_sheet", sizeMm: { widthMm: sz.widthMm, heightMm: sz.heightMm } };
    }
    const packed = computeStickerMixedLayout({
      format: input.format,
      marginMm: settings.marginMm,
      gapMm: settings.gapMm,
      cut: input.cut,
      shape: input.shape,
      kaymaMm: cutMode.kaymaMm,
      designs,
    });
    if (packed.unfit.length > 0 || packed.sheets === 0) return { ok: false, code: "sticker_does_not_fit_sheet", sizeMm: fp };
    sheetsUsed = packed.sheets;
    // Only the average per sheet of the format: counts of a mixed line come from its layout.
    cardsPerSheet = Math.ceil(input.quantity / sheetsUsed);
  } else {
    sheetsUsed = stickerSheetsForQuantity(input.quantity, layout.cardsPerSheet, input.format);
  }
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
    quantity,
    cardsPerSheet,
    sheetsUsed,
    customerType: input.customerType,
    layout: {
      algorithmVersion: BUSINESS_CARD_LAYOUT_ALGORITHM_VERSION,
      columns: layout.columns,
      rows: layout.rows,
      cardsPerSheet,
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
      // A pack sent «листов» without its designs cannot be laid out by sheets: counted in pieces.
      quantityMode: input.pooled && input.quantityMode === "sheets" && !bySheetsLayout ? "pieces" : input.quantityMode,
      marginMm: settings.marginMm,
      gapMm: settings.gapMm,
      layoutPage: STICKER_LAYOUT_PAGE_MM[input.format].name,
      ...(cutMode.choice ? { cutModeChoice: cutMode.choice, cutMode: cutMode.mode } : {}),
      ...(cutMode.kaymaMm > 0 ? { kaymaMm: cutMode.kaymaMm } : {}),
      ...(input.pooled ? { pooled: true } : {}),
      ...(mixed && sizes ? { mixedSizes: true, sizes } : {}),
      paperSheetsUsed,
      tierMinSheets: pricing.tierMinSheets,
      ...(!mixed && layout.skippedCells.length > 0 ? { skippedCells: layout.skippedCells } : {}),
    },
  };
  return bySheetsLayout && designs ? { ok: true, data, designCopies: designs.map((d) => d.copies) } : { ok: true, data };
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
  /**
   * The `rotated` artwork turns counter-clockwise, as the business card / flyer /
   * postcard sheet raster turns it (stickers turn clockwise).
   */
  turnCounterClockwise?: boolean;
  /** Sticker size as ordered (mm), for the corner radius / artwork. */
  stickerWidthMm?: number;
  stickerHeightMm?: number;
  /** Every sticker on the printed page (artwork rects, mm): drawn instead of the grid (A4+: both halves). */
  pagePlacements?: StickerSheetLayout["pagePlacements"];
  /** «Одним контуром»: white border outside the artwork (mm). */
  kaymaMm?: number;
  /** «По контуру» with cut: how it is cut (absent on older lines = by shape). */
  cutMode?: StickerCutMode;
  /** «Пакет файлов»: several designs pooled over the pages. */
  pooled?: boolean;
  /** «Пакет файлов» of different sizes: `pagePlacements` is the first page, every page is in `mixedPages`. */
  mixedSizes?: boolean;
  /** Mixed sizes: every printed page with the file of each sticker (absent when the files were not at hand). */
  mixedPages?: StickerMixedPlacement[][];
  /** «Листов» pack: every sheet holds one design (`mixedPages` are its pages). */
  bySheets?: boolean;
  /** «Листов» pack: each file's sheets of the format (A4+: halves) and stickers per sheet. */
  designSheets?: StickerPackDesignSheets[];
  /** Printed A3 pages (A4+: two sheets a page). */
  pages?: number;
  /** false: an A4+ page that is NOT two sticker halves (postcards) — no middle line. */
  halves?: boolean;
}

/**
 * Margin of a stored line inside its layout page. Lines saved before the A3
 * page (no `layoutPage`) stored 12 mm from the SRA3+ paper edge; the A3 page
 * itself sits 11.5 / 15 mm inside that paper, so they get today's default.
 */
export function stickerLineLayoutMarginMm(st: Pick<StickerSheetLineInfo, "marginMm" | "layoutPage">): number {
  return st.layoutPage ? st.marginMm : STICKER_SHEET_DEFAULTS.marginMm;
}

/** A file of a stored sticker line as its layout needs it. */
export interface StickerLineFile {
  id: string;
  fileName: string;
  copies?: number | null;
  /** «Пакет файлов» of different sizes: this design's own size (mm); null / absent = the line's. */
  stickerWidthMm?: number | null;
  stickerHeightMm?: number | null;
}

/** Designs of a stored pack: its files in print order with their size (absent = the line's) and copies. */
export function stickerPackDesignsOfLine(
  st: Pick<StickerSheetLineInfo, "shape" | "widthMm" | "heightMm">,
  files: readonly StickerLineFile[],
): StickerPackDesign[] {
  return stickerPooledFileOrder(files).map((f) => ({
    id: f.id,
    ...stickerFootprintMm(st.shape, f.stickerWidthMm ?? st.widthMm, f.stickerHeightMm ?? st.heightMm),
    copies: Math.max(1, Math.floor(f.copies ?? 1)),
  }));
}

/**
 * The layout of a stored «Пакет файлов» of different sizes or counted
 * «листов» (one design per sheet), from its files (never fewer sheets than
 * stored); null for other lines or without files.
 */
export function stickerLineMixedLayout(data: BusinessCardLineData, files: readonly StickerLineFile[] | null | undefined): StickerMixedLayout | null {
  const st = data.stickerSheet;
  const bySheets = stickerLineBySheets(st);
  if (!st || (!st.mixedSizes && !bySheets) || !files || files.length === 0) return null;
  return computeStickerMixedLayout({
    format: normalizeStickerSheetFormat(st.format) ?? "A3+",
    marginMm: stickerLineLayoutMarginMm(st),
    gapMm: st.gapMm,
    cut: st.cut !== false,
    shape: st.shape,
    kaymaMm: stickerLineKaymaMm(st),
    designs: stickerPackDesignsOfLine(st, files),
    minSheets: data.sheetsUsed,
    ...(bySheets ? { quantityMode: "sheets" as const } : {}),
  });
}

/**
 * The own size (mm) of a sticker file to store in `File.stickerWidthMm /
 * stickerHeightMm`: set only on a line of mixed sizes (`stickerSheet.mixedSizes`)
 * — the file's sent size, else the line's — null everywhere else.
 */
export function stickerFileSizeColumns(
  lineData: unknown,
  size: { widthMm: number; heightMm: number } | null | undefined,
): { stickerWidthMm: number | null; stickerHeightMm: number | null } {
  const st = (lineData as { stickerSheet?: StickerSheetLineInfo } | null | undefined)?.stickerSheet;
  if (!st?.mixedSizes) return { stickerWidthMm: null, stickerHeightMm: null };
  const fp = stickerFootprintMm(st.shape, size?.widthMm ?? st.widthMm, size?.heightMm ?? st.heightMm);
  return { stickerWidthMm: fp.widthMm, stickerHeightMm: fp.heightMm };
}

/**
 * What the workshop prints for a stored sticker line: the layout recomputed
 * with the current rule (A3 / A4 page, marks kept clear — lines saved before
 * it may hold another count per sheet now) and the sheets that takes (never
 * fewer than stored, never fewer than needed). A «Пакет файлов» of different
 * sizes (`mixedSizes`) or counted «листов» (one design per sheet) is laid out
 * from its `files` (`mixed`); `layout` is then the grid of its main size only,
 * and without the files the stored sheets stand.
 */
export function stickerSheetPrintLayout(
  data: BusinessCardLineData,
  files?: readonly StickerLineFile[] | null,
): {
  layout: StickerSheetLayout;
  format: StickerSheetFormat;
  sheets: number;
  /** The stored per-sheet count is not what is printed now (old line, re-laid on the A3 page). */
  perSheetChanged: boolean;
  /** Mixed sizes: every page with the file of each sticker. */
  mixed: StickerMixedLayout | null;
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
    kaymaMm: stickerLineKaymaMm(st),
  });
  if (layout.cardsPerSheet === 0) return null;
  if (st.mixedSizes || stickerLineBySheets(st)) {
    const mixed = stickerLineMixedLayout(data, files);
    return { layout, format, sheets: mixed ? mixed.sheets : data.sheetsUsed, perSheetChanged: false, mixed };
  }
  const needed = stickerSheetsForQuantity(data.quantity, layout.cardsPerSheet, format);
  return {
    layout,
    format,
    sheets: Math.max(data.sheetsUsed, needed),
    perSheetChanged: layout.cardsPerSheet !== data.cardsPerSheet,
    mixed: null,
  };
}

/** Preview data of a stored sticker line — the layout the workshop prints (null for other sheet lines). */
export function stickerPreviewFromLineData(
  data: BusinessCardLineData,
  files?: readonly StickerLineFile[] | null,
): StickerSheetPreviewData | null {
  const st = data.stickerSheet;
  const printed = stickerSheetPrintLayout(data, files);
  if (!st || !printed) return null;
  const { layout, format, mixed } = printed;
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
    ...(!mixed && layout.skippedCells.length ? { skippedCells: layout.skippedCells } : {}),
    rotated: layout.rotated,
    stickerWidthMm: st.widthMm,
    stickerHeightMm: st.heightMm,
    pagePlacements: mixed ? (mixed.pages[0] ?? []) : layout.pagePlacements,
    ...(layout.kaymaMm > 0 ? { kaymaMm: layout.kaymaMm } : {}),
    ...(st.shape === "contour" && st.cut && st.cutMode ? { cutMode: st.cutMode } : {}),
    ...(st.pooled ? { pooled: true } : {}),
    ...(st.mixedSizes ? { mixedSizes: true } : {}),
    ...(mixed ? { mixedPages: mixed.pages } : {}),
    ...(stickerLineBySheets(st) ? { bySheets: true } : {}),
    ...(mixed?.designSheets ? { designSheets: mixed.designSheets } : {}),
    pages: mixed ? mixed.pages.length : stickerPagesForSheets(printed.sheets, format),
  };
}
