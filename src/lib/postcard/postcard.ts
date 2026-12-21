/**
 * «Открытки и карточки» (`postcard`): postcards, invitations, diplomas,
 * certificates, vouchers, cards, bookmarks… on the A4+ sheet papers
 * (`sheet_papers`, 105–350 g), printed on the Ricoh, imposed in a grid with a
 * 2 mm bleed and cut on the guillotine (or contour-cut on the Purcell).
 *
 * Owner's decisions, 2026-11-07 (all numbers in {@link POSTCARD_DEFAULTS},
 * overridable through `AccountingSettings.productionCosts.postcard`):
 *  - sheet A4+ 22.5 × 32 (the paper as stocked) or A3+ 32 × 45 for A3 items and
 *    whole A3 sheets; an A3+ sheet writes off 2 A4+ of the same paper and is
 *    priced as 2 A4+ passes; toner — 2 clicks per A3+ side;
 *  - print, per A4+ pass (sheet × side), retail: the paper's catalogue rate
 *    (`retail_price_per_sheet`: 105–150 g → 10, 200–300 g → 12, 350 g → 14)
 *    minus a step by the line's total A4+ passes: 1–49 → −0, 50–199 → −2,
 *    200+ → −3 (300 g: 12 / 10 / 9; 150 g: 10 / 8 / 7; 350 g: 14 / 12 / 11);
 *    dealer: the paper's `dealer_price_per_sheet` per pass, flat;
 *  - lamination per A4+ sheet, always both sides: gloss 15 / matt 25 (dealer 10 / 16);
 *  - creasing 1 lei per line per piece (dealer 0.7), at least 20 lei per line;
 *  - rounded corners 0.5 per piece (dealer 0.35);
 *  - figured cut on the Purcell +10 per A4+ sheet (dealer 5), with camera
 *    marks and a 3 mm gap (as sticker sheets); since 2026-12-16 laid out on
 *    the printable A4 / A3 cut plane ({@link POSTCARD_CUT_PLANE_MM}), cards
 *    3 mm (bleed) from its edges and clear of the marks;
 *  - line minimum 30 lei retail / 20 dealer when the studio cuts; «лист
 *    целиком» (the client cuts) — no cutting, no minimum;
 *  - whole-lei line totals.
 *
 * A3+-only papers ({@link isA3NativePaper}: stocked as whole 32 × 45 sheets,
 * e.g. textured «Tintoretto Gesso 300g», added 2026-11-17): always A3+, priced
 * per A3+ sheet — `retail/dealer_price_per_sheet` for one side,
 * `*_price_two_sides_per_sheet` for both (null → one side × 2), no retail tier
 * step — and 1 paper sheet written off per A3+ sheet. Finishing still counts
 * an A3+ sheet as 2 A4+; toner 2 clicks per side as any A3+.
 */

import { computeBusinessCardSheetLayout, sheetsForQuantity, type BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import {
  BUSINESS_CARD_LAYOUT_ALGORITHM_VERSION,
  type BusinessCardCustomerType,
  type BusinessCardLineData,
  type SheetPaperSnapshot,
} from "@/lib/businessCard/types";
import type { BusinessCardSides } from "@/lib/businessCard/businessCardConstants";
import { computeStickerSheetLayout, type StickerSheetPreviewData } from "@/lib/stickerSheet/stickerSheet";
import { isA3NativePaper } from "@/lib/businessCard/a3NativePaper";
import { placedSheetArtwork, type BusinessCardArtworkFit } from "@/lib/sheetProduct/sheetArtworkPlacement";
import {
  POSTCARD_PACK_MAX_CARDS,
  planPostcardPack,
  postcardPackPieces,
  postcardPackSheetCount,
  type PostcardPackData,
  type PostcardPackSheet,
} from "./postcardPack";

export const POSTCARD_PRODUCT_TYPE = "postcard" as const;

/** Bleed per side (cm), as flyers: artwork at the finished size gets it generated. */
export const POSTCARD_BLEED_CM = 0.2;
export const POSTCARD_MIN_SIDE_CM = 3;
/** A3 (29.7 × 42) is the largest finished size; it goes on an A3+ sheet. */
export const POSTCARD_MAX_SIDE_CM = 42;
export const POSTCARD_MAX_QUANTITY = 20000;
export const POSTCARD_SHEET_PRESETS = [1, 5, 10, 25, 50, 100] as const;

/**
 * Finished sizes (cm, after cutting). The id is frozen on the order line, so
 * never reuse one for a different size. A folded A5 is printed and cut as its
 * A4 spread, folded on a crease line.
 */
export const POSTCARD_PRESETS = [
  { id: "pc_a6", name: "A6", trimWidthCm: 10.5, trimHeightCm: 14.8 },
  { id: "pc_10x15", trimWidthCm: 10, trimHeightCm: 15 },
  { id: "pc_a5", name: "A5", trimWidthCm: 14.8, trimHeightCm: 21 },
  { id: "pc_dl", name: "DL", trimWidthCm: 9.9, trimHeightCm: 21 },
  { id: "pc_a4", name: "A4", trimWidthCm: 21, trimHeightCm: 29.7 },
  { id: "pc_a3", name: "A3", trimWidthCm: 29.7, trimHeightCm: 42 },
  { id: "pc_75x10", trimWidthCm: 7.5, trimHeightCm: 10 },
  { id: "pc_13x18", trimWidthCm: 13, trimHeightCm: 18 },
  { id: "pc_12x12", trimWidthCm: 12, trimHeightCm: 12 },
  { id: "pc_14x14", trimWidthCm: 14, trimHeightCm: 14 },
  { id: "pc_bookmark", name: "Закладка", trimWidthCm: 5, trimHeightCm: 15 },
  { id: "pc_folded_a5", name: "A5 сложенная (разворот A4)", trimWidthCm: 21, trimHeightCm: 29.7 },
] as const;

export type PostcardPreset = (typeof POSTCARD_PRESETS)[number];
export type PostcardPresetId = PostcardPreset["id"] | "custom";
export const POSTCARD_PRESET_IDS = [...POSTCARD_PRESETS.map((p) => p.id), "custom"] as const;
export const POSTCARD_DEFAULT_PRESET_ID: PostcardPresetId = "pc_a6";
/** The folded preset: picking it sets one crease line. */
export const POSTCARD_FOLDED_PRESET_ID = "pc_folded_a5" as const;

export const POSTCARD_PURPOSES = [
  "postcard",
  "invitation",
  "diploma",
  "certificate",
  "voucher",
  "card",
  "bookmark",
  "other",
] as const;
export type PostcardPurpose = (typeof POSTCARD_PURPOSES)[number];

/** The size a purpose starts with (only a default — the size stays free). */
export const POSTCARD_PURPOSE_DEFAULT_PRESET: Record<PostcardPurpose, PostcardPresetId | null> = {
  postcard: "pc_a6",
  invitation: "pc_a5",
  diploma: "pc_a4",
  certificate: "pc_a4",
  voucher: "pc_dl",
  card: "pc_75x10",
  bookmark: "pc_bookmark",
  other: null,
};

export const POSTCARD_PURPOSE_LABEL_RU: Record<PostcardPurpose, string> = {
  postcard: "Открытка",
  invitation: "Приглашение",
  diploma: "Диплом",
  certificate: "Сертификат",
  voucher: "Ваучер",
  card: "Карточка",
  bookmark: "Закладка",
  other: "Другое",
};

export const POSTCARD_SHEET_FORMATS = ["A4+", "A3+"] as const;
export type PostcardSheetFormat = (typeof POSTCARD_SHEET_FORMATS)[number];

/** Printed sheet (portrait, cm) and how many A4+ sheets of the paper it writes off. */
export const POSTCARD_SHEET_FORMAT_SPECS: Record<
  PostcardSheetFormat,
  { widthCm: number; heightCm: number; a4Equivalent: 1 | 2 }
> = {
  "A4+": { widthCm: 22.5, heightCm: 32, a4Equivalent: 1 },
  "A3+": { widthCm: 32, heightCm: 45, a4Equivalent: 2 },
};

export const POSTCARD_LAMINATIONS = ["none", "gloss", "matte"] as const;
export type PostcardLamination = (typeof POSTCARD_LAMINATIONS)[number];
export const POSTCARD_MAX_CREASE_LINES = 3;

export interface PostcardTierStep {
  /** Lowest A4+ pass count (sheets × sides) of the line this step applies from. */
  minPasses: number;
  /** Lei off the paper's retail rate per pass. */
  discountMdl: number;
}

export interface PostcardSettings {
  retailTierSteps: readonly PostcardTierStep[];
  /** Lamination per A4+ sheet, both sides. */
  laminationRetail: { gloss: number; matte: number };
  laminationDealer: { gloss: number; matte: number };
  creasePerLineRetailMdl: number;
  creasePerLineDealerMdl: number;
  /** Minimum creasing charge per order line when creasing is on. */
  creaseMinimumMdl: number;
  roundedCornersRetailMdl: number;
  roundedCornersDealerMdl: number;
  /** Figured cut on the Purcell, per A4+ sheet. */
  figuredCutRetailMdl: number;
  figuredCutDealerMdl: number;
  /** Line minimum when the studio cuts (not for whole sheets). */
  minimumLineRetailMdl: number;
  minimumLineDealerMdl: number;
  /**
   * Figured cut: margin of the card footprints (trim + bleed) from the cut
   * plane edge, and the gap between footprints (mm). Before 2026-12-16 the
   * margin was 12 mm from the PAPER edge.
   */
  figuredCutMarginMm: number;
  figuredCutGapMm: number;
}

export const POSTCARD_DEFAULTS: PostcardSettings = {
  retailTierSteps: [
    { minPasses: 1, discountMdl: 0 },
    { minPasses: 50, discountMdl: 2 },
    { minPasses: 200, discountMdl: 3 },
  ],
  laminationRetail: { gloss: 15, matte: 25 },
  laminationDealer: { gloss: 10, matte: 16 },
  creasePerLineRetailMdl: 1,
  creasePerLineDealerMdl: 0.7,
  creaseMinimumMdl: 20,
  roundedCornersRetailMdl: 0.5,
  roundedCornersDealerMdl: 0.35,
  figuredCutRetailMdl: 10,
  figuredCutDealerMdl: 5,
  minimumLineRetailMdl: 30,
  minimumLineDealerMdl: 20,
  figuredCutMarginMm: 3,
  figuredCutGapMm: 3,
};

function num(v: unknown, fallback: number, min = 0, max = Number.POSITIVE_INFINITY): number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : fallback;
}

function pair(v: unknown, d: { gloss: number; matte: number }): { gloss: number; matte: number } {
  const o = v != null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  return { gloss: num(o.gloss, d.gloss), matte: num(o.matte, d.matte) };
}

/** Settings from `productionCosts.postcard` (any missing / bad field → default). */
export function parsePostcardSettings(raw: unknown): PostcardSettings {
  const d = POSTCARD_DEFAULTS;
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return d;
  const o = raw as Record<string, unknown>;
  const steps = Array.isArray(o.retailTierSteps)
    ? o.retailTierSteps
        .map((t) => {
          const r = (t ?? {}) as Record<string, unknown>;
          return { minPasses: num(r.minPasses, Number.NaN, 1), discountMdl: num(r.discountMdl, Number.NaN, 0) };
        })
        .filter((t) => Number.isFinite(t.minPasses) && Number.isFinite(t.discountMdl))
        .sort((a, b) => a.minPasses - b.minPasses)
    : [];
  return {
    retailTierSteps: steps.length > 0 && steps[0]!.minPasses === 1 ? steps : d.retailTierSteps,
    laminationRetail: pair(o.laminationRetail, d.laminationRetail),
    laminationDealer: pair(o.laminationDealer, d.laminationDealer),
    creasePerLineRetailMdl: num(o.creasePerLineRetailMdl, d.creasePerLineRetailMdl),
    creasePerLineDealerMdl: num(o.creasePerLineDealerMdl, d.creasePerLineDealerMdl),
    creaseMinimumMdl: num(o.creaseMinimumMdl, d.creaseMinimumMdl),
    roundedCornersRetailMdl: num(o.roundedCornersRetailMdl, d.roundedCornersRetailMdl),
    roundedCornersDealerMdl: num(o.roundedCornersDealerMdl, d.roundedCornersDealerMdl),
    figuredCutRetailMdl: num(o.figuredCutRetailMdl, d.figuredCutRetailMdl),
    figuredCutDealerMdl: num(o.figuredCutDealerMdl, d.figuredCutDealerMdl),
    minimumLineRetailMdl: num(o.minimumLineRetailMdl, d.minimumLineRetailMdl),
    minimumLineDealerMdl: num(o.minimumLineDealerMdl, d.minimumLineDealerMdl),
    figuredCutMarginMm: num(o.figuredCutMarginMm, d.figuredCutMarginMm, 0, 50),
    figuredCutGapMm: num(o.figuredCutGapMm, d.figuredCutGapMm, 0, 50),
  };
}

/** What changes the price / imposition beyond paper, size, sides and run. */
export interface PostcardOptions {
  purpose: PostcardPurpose;
  /** Requested sheet; an item that does not fit A4+ goes on A3+. */
  format: PostcardSheetFormat;
  /** «Лист целиком (сами порежем)»: the piece is the whole sheet, quantity in sheets. */
  wholeSheet: boolean;
  lamination: PostcardLamination;
  creaseLines: number;
  roundedCorners: boolean;
  figuredCut: boolean;
}

/**
 * Whole sheets carry no cutting work: rounded corners are dropped. The figured
 * cut is never an order option any more (owner, 2026-12-16): the workshop picks
 * guillotine / Purcell on the board ({@link postcardWorkshopCut}), so a line is
 * always priced and laid out for the guillotine. `figuredCut` stays on the type
 * only for lines stored before that.
 */
export function normalizePostcardOptions(o: PostcardOptions): PostcardOptions {
  const creaseLines = Math.max(0, Math.min(POSTCARD_MAX_CREASE_LINES, Math.round(o.creaseLines || 0)));
  return o.wholeSheet
    ? { ...o, creaseLines, roundedCorners: false, figuredCut: false }
    : { ...o, creaseLines, figuredCut: false };
}

/** How the workshop cuts a postcard line (production only, never the price). */
export const POSTCARD_WORKSHOP_CUTS = ["guillotine", "purcell"] as const;
export type PostcardWorkshopCut = (typeof POSTCARD_WORKSHOP_CUTS)[number];

export function isPostcardWorkshopCut(v: unknown): v is PostcardWorkshopCut {
  return v === "guillotine" || v === "purcell";
}

/**
 * The workshop's cut of a stored postcard line: the board choice
 * (`OrderLine.workshopCut`) when set, else Purcell for a line ordered with
 * «Резка на Purcell» before 2026-12-16, else the guillotine. Null for lines
 * that are not cut at all (whole sheet) or not postcards. A «Пакет файлов»
 * is guillotine only, whatever the line was cut on before it became one.
 */
export function postcardWorkshopCut(
  data: Pick<BusinessCardLineData, "postcard"> | null | undefined,
  stored: string | null | undefined,
): PostcardWorkshopCut | null {
  const pc = data?.postcard;
  if (!pc || pc.wholeSheet) return null;
  if (pc.pack) return "guillotine";
  if (isPostcardWorkshopCut(stored)) return stored;
  return pc.figuredCut ? "purcell" : "guillotine";
}

/**
 * Grid of one postcard size on a sheet: trim + 2 mm bleed, shared cut lines
 * (gap 0) centred on the sheet; figured cut keeps the camera-mark margin and a
 * gap. A whole sheet is one piece the size of the sheet.
 */
export function computePostcardLayout(input: {
  format: PostcardSheetFormat;
  trimWidthCm: number;
  trimHeightCm: number;
  wholeSheet: boolean;
  figuredCut: boolean;
  settings?: PostcardSettings;
}): BusinessCardSheetLayout {
  const s = input.settings ?? POSTCARD_DEFAULTS;
  const spec = POSTCARD_SHEET_FORMAT_SPECS[input.format];
  if (input.wholeSheet) {
    return computeBusinessCardSheetLayout({
      sheetWidthCm: spec.widthCm,
      sheetHeightCm: spec.heightCm,
      cardWidthCm: spec.widthCm,
      cardHeightCm: spec.heightCm,
    });
  }
  const grow = (cm: number): number => Math.round((cm + 2 * POSTCARD_BLEED_CM) * 1000) / 1000;
  const cardWidthCm = grow(input.trimWidthCm);
  const cardHeightCm = grow(input.trimHeightCm);
  if (!input.figuredCut) {
    return computeBusinessCardSheetLayout({ sheetWidthCm: spec.widthCm, sheetHeightCm: spec.heightCm, cardWidthCm, cardHeightCm });
  }
  return computePostcardCutLayout({ ...input, settings: s }).layout;
}

/**
 * Purcell (CameraCut) layout page of a postcard sheet (mm, portrait): the
 * Ricoh cannot print near the paper edge, so — as sticker sheets — the cut
 * sheet is laid out on a plain page printed at 100 % centred on the paper,
 * with the 4 camera marks 10 mm from THAT page's edges. A3+ → A3 297 × 420
 * on SRA3+ 320 × 450 (as stickers). A4+ → A4 210 × 297 on the real A4+
 * 225 × 320 paper (postcards are not cut from A3+ halves) — ASSUMPTION
 * 2026-12-16, to be checked by a workshop test print + cut.
 */
export const POSTCARD_CUT_PLANE_MM: Record<PostcardSheetFormat, { widthMm: number; heightMm: number; name: "A4" | "A3" }> = {
  "A4+": { widthMm: 210, heightMm: 297, name: "A4" },
  "A3+": { widthMm: 297, heightMm: 420, name: "A3" },
};

/** Top-left of the cut plane on the paper sheet (mm): the plane is centred. */
export function postcardCutPlaneOffsetMm(format: PostcardSheetFormat): { xMm: number; yMm: number } {
  const spec = POSTCARD_SHEET_FORMAT_SPECS[format];
  const plane = POSTCARD_CUT_PLANE_MM[format];
  return { xMm: (spec.widthCm * 10 - plane.widthMm) / 2, yMm: (spec.heightCm * 10 - plane.heightMm) / 2 };
}

export interface PostcardCutLayout {
  format: PostcardSheetFormat;
  plane: { widthMm: number; heightMm: number };
  /** Plane top-left on the paper (mm). */
  offset: { xMm: number; yMm: number };
  /** Card footprints (trim + bleed) on the PLANE (mm, reading order); the trim is `bleedMm` inside. */
  planePlacements: Array<{ xMm: number; yMm: number; widthMm: number; heightMm: number; rotated: boolean }>;
  /** Grid cells left empty: they would touch a camera mark or the sheet number. */
  skippedCells: number[];
  /** The same cards on the paper sheet (cm) — what the sheet raster, the count and the price use. */
  layout: BusinessCardSheetLayout;
}

/**
 * Grid of a figured-cut (Purcell) postcard: card footprints (trim + 2 mm
 * bleed) `figuredCutGapMm` apart on the cut plane ({@link POSTCARD_CUT_PLANE_MM}),
 * `figuredCutMarginMm` from the plane edges, never touching the camera marks
 * nor the sheet number (the sticker-sheet rule, `computeStickerSheetLayout`).
 * The ONE per-sheet count of a figured-cut postcard: wizard, pricing, board and PDFs.
 */
export function computePostcardCutLayout(input: {
  format: PostcardSheetFormat;
  trimWidthCm: number;
  trimHeightCm: number;
  settings?: PostcardSettings;
}): PostcardCutLayout {
  const s = input.settings ?? POSTCARD_DEFAULTS;
  const plane = POSTCARD_CUT_PLANE_MM[input.format];
  const offset = postcardCutPlaneOffsetMm(input.format);
  const spec = POSTCARD_SHEET_FORMAT_SPECS[input.format];
  const grow = (cm: number): number => Math.round((cm + 2 * POSTCARD_BLEED_CM) * 1000) / 1000;
  const cardWmm = grow(input.trimWidthCm) * 10;
  const cardHmm = grow(input.trimHeightCm) * 10;
  const st = computeStickerSheetLayout({
    format: "A3+",
    pageMm: plane,
    widthMm: cardWmm,
    heightMm: cardHmm,
    marginMm: s.figuredCutMarginMm,
    gapMm: s.figuredCutGapMm,
    cut: true,
    shape: "rect",
    // Two-sided cards: the back (printed 180°) must land on the same cards.
    symmetric: true,
  });
  const r4 = (n: number) => Math.round(n * 10000) / 10000;
  const toSheetCm = (mm: number, off: number) => r4((mm + off) / 10);
  const layout: BusinessCardSheetLayout = {
    sheetWidthCm: spec.widthCm,
    sheetHeightCm: spec.heightCm,
    slotWidthCm: st.slotWidthCm,
    slotHeightCm: st.slotHeightCm,
    rotated: st.rotated,
    columns: st.columns,
    rows: st.rows,
    cardsPerSheet: st.cardsPerSheet,
    gapCm: st.gapCm,
    marginXCm: st.cardsPerSheet > 0 ? toSheetCm(st.marginXCm * 10, offset.xMm) : 0,
    marginYCm: st.cardsPerSheet > 0 ? toSheetCm(st.marginYCm * 10, offset.yMm) : 0,
    placements: st.placements.map((p) => ({
      ...p,
      xCm: toSheetCm(p.xCm * 10, offset.xMm),
      yCm: toSheetCm(p.yCm * 10, offset.yMm),
    })),
  };
  return {
    format: input.format,
    plane: { widthMm: plane.widthMm, heightMm: plane.heightMm },
    offset,
    planePlacements: st.pagePlacements,
    skippedCells: st.skippedCells,
    layout,
  };
}

/**
 * The sheet the line is printed on: the requested one, or A3+ when the item
 * does not fit A4+ (an A3 diploma). A whole sheet is exactly the chosen one.
 */
export function resolvePostcardLayout(
  raw: Parameters<typeof computePostcardLayout>[0] & {
    /** A3+-only paper ({@link isA3NativePaper}): the sheet is always A3+. */
    a3NativePaper?: boolean;
  },
): {
  format: PostcardSheetFormat;
  layout: BusinessCardSheetLayout;
} {
  const { a3NativePaper, ...rest } = raw;
  const input = a3NativePaper ? { ...rest, format: "A3+" as const } : rest;
  const layout = computePostcardLayout(input);
  if (layout.cardsPerSheet > 0 || input.wholeSheet || input.format === "A3+") {
    return { format: input.format, layout };
  }
  return { format: "A3+", layout: computePostcardLayout({ ...input, format: "A3+" }) };
}

export interface PostcardPricingBreakdown {
  printMdl: number;
  laminationMdl: number;
  creaseMdl: number;
  cornersMdl: number;
  figuredCutMdl: number;
  /** Lifted to the line minimum. */
  minimumUpliftMdl: number;
}

export interface PostcardPricing {
  /** A4+ sheets (A3+ = 2) — what per-sheet finishing (lamination, figured cut) counts. */
  a4Sheets: number;
  /** Paper sheets written off: `a4Sheets`, or the A3+ sheets for an A3+-only paper. */
  paperSheetsUsed: number;
  /** A4+ passes: a4Sheets × sides; A3+-only paper: printed A3+ sheets (sides are in the rate). */
  passes: number;
  /** Print rate per A4+ pass (MDL); A3+-only paper: per A3+ sheet for the line's sides. */
  printRatePerPassMdl: number;
  /** Printed on an A3+-only paper: priced per A3+ sheet. */
  a3NativePaper: boolean;
  /** A3+-only paper, both sides, no two-side price set: the rate is one side × 2. */
  twoSidesRateFallback: boolean;
  /** Retail step the line fell into (min passes); null for dealers. */
  tierMinPasses: number | null;
  breakdown: PostcardPricingBreakdown;
  /** Whole lei. */
  totalSellPriceMdl: number;
}

export function computePostcardPricing(input: {
  paper: Pick<SheetPaperSnapshot, "retailPricePerSheet" | "dealerPricePerSheet"> &
    Partial<
      Pick<
        SheetPaperSnapshot,
        "name" | "sheetWidthCm" | "sheetHeightCm" | "retailPriceTwoSidesPerSheet" | "dealerPriceTwoSidesPerSheet"
      >
    >;
  /** Printed sheets of `format`. */
  sheets: number;
  format: PostcardSheetFormat;
  sides: BusinessCardSides;
  quantity: number;
  options: PostcardOptions;
  customerType: BusinessCardCustomerType;
  settings?: PostcardSettings;
}): PostcardPricing {
  const s = input.settings ?? POSTCARD_DEFAULTS;
  const o = normalizePostcardOptions(input.options);
  const dealer = input.customerType === "dealer";
  const native = isA3NativePaper(input.paper);
  const format: PostcardSheetFormat = native ? "A3+" : input.format;
  const sheets = Math.max(0, Math.ceil(input.sheets));
  const a4Sheets = sheets * POSTCARD_SHEET_FORMAT_SPECS[format].a4Equivalent;
  const paperSheetsUsed = native ? sheets : a4Sheets;
  const passes = native ? sheets : a4Sheets * (input.sides === "two" ? 2 : 1);
  const qty = Math.max(0, input.quantity);

  let rate: number;
  let tierMinPasses: number | null = null;
  let twoSidesRateFallback = false;
  if (native) {
    // Flat per A3+ sheet: one side, or the two-side price (unset → one side × 2).
    const one = Math.max(0, dealer ? input.paper.dealerPricePerSheet : input.paper.retailPricePerSheet);
    const twoRaw = dealer ? input.paper.dealerPriceTwoSidesPerSheet : input.paper.retailPriceTwoSidesPerSheet;
    if (input.sides === "two") {
      twoSidesRateFallback = !(typeof twoRaw === "number" && twoRaw > 0);
      rate = one > 0 ? (twoSidesRateFallback ? one * 2 : (twoRaw as number)) : 0;
    } else {
      rate = one;
    }
  } else if (dealer) {
    rate = Math.max(0, input.paper.dealerPricePerSheet);
  } else {
    const step = [...s.retailTierSteps].reverse().find((t) => passes >= t.minPasses) ?? s.retailTierSteps[0]!;
    const base = Math.max(0, input.paper.retailPricePerSheet);
    // A paper without a retail rate stays unpriced (0), never negative.
    rate = base > 0 ? Math.max(0, base - step.discountMdl) : 0;
    tierMinPasses = step.minPasses;
  }

  const lam = dealer ? s.laminationDealer : s.laminationRetail;
  const printMdl = passes * rate;
  const laminationMdl = o.lamination === "none" ? 0 : a4Sheets * lam[o.lamination];
  const creaseRaw = qty * o.creaseLines * (dealer ? s.creasePerLineDealerMdl : s.creasePerLineRetailMdl);
  const creaseMdl = o.creaseLines > 0 ? Math.max(creaseRaw, s.creaseMinimumMdl) : 0;
  const cornersMdl = o.roundedCorners ? qty * (dealer ? s.roundedCornersDealerMdl : s.roundedCornersRetailMdl) : 0;
  const figuredCutMdl = o.figuredCut ? a4Sheets * (dealer ? s.figuredCutDealerMdl : s.figuredCutRetailMdl) : 0;
  const sum = Math.round(printMdl + laminationMdl + creaseMdl + cornersMdl + figuredCutMdl);
  // Unpriced paper (rate 0): no minimum either — a minimum alone is no price.
  const minimum = o.wholeSheet || !(rate > 0) ? 0 : dealer ? s.minimumLineDealerMdl : s.minimumLineRetailMdl;
  const total = Math.max(sum, Math.round(minimum));
  const r2 = (n: number) => Math.round(n * 100) / 100;
  return {
    a4Sheets,
    paperSheetsUsed,
    passes,
    printRatePerPassMdl: r2(rate),
    a3NativePaper: native,
    twoSidesRateFallback,
    tierMinPasses,
    breakdown: {
      printMdl: r2(printMdl),
      laminationMdl: r2(laminationMdl),
      creaseMdl: r2(creaseMdl),
      cornersMdl: r2(cornersMdl),
      figuredCutMdl: r2(figuredCutMdl),
      minimumUpliftMdl: total - sum,
    },
    totalSellPriceMdl: total,
  };
}

/** Frozen on `BusinessCardLineData.postcard`. */
export interface PostcardLineInfo extends PostcardOptions {
  /** Printed sheet size of `format` (cm): the workshop layout uses it, not the paper's A4+. */
  sheetWidthCm: number;
  sheetHeightCm: number;
  /** Mark margin / gap (mm) of a figured-cut grid; 0 for the guillotine grid. */
  marginMm: number;
  gapMm: number;
  /** Paper sheets written off: A4+ sheets (A3+ = 2), or A3+ sheets of an A3+-only paper. */
  paperSheetsUsed: number;
  /** A4+ passes; A3+-only paper: printed A3+ sheets. */
  passes: number;
  /** Per A4+ pass; A3+-only paper: per A3+ sheet for the line's sides. */
  printRatePerPassMdl: number;
  /** Printed on an A3+-only paper (priced and written off per A3+ sheet). Absent on older lines. */
  a3NativePaper?: boolean;
  /** A3+-only paper, two sides, priced as one side × 2 (no two-side price set). */
  twoSidesRateFallback?: boolean;
  tierMinPasses: number | null;
  breakdown: PostcardPricingBreakdown;
  /** «Пакет файлов»: many designs on the line, printed by {@link postcardPackSheetsOfLine}. Absent = one design. */
  pack?: PostcardPackData;
}

export type PostcardBuildError =
  | "bc_size_invalid"
  | "bc_card_does_not_fit_sheet"
  | "bc_quantity_invalid"
  | "bc_quantity_max"
  | "postcard_pack_whole_sheet"
  | "postcard_pack_cards";

export interface PostcardBuildInput {
  paperSnapshot: SheetPaperSnapshot;
  /** Weighted-average cost per A4+ sheet; null → catalogue hint. */
  avgPaperCostPerSheet: number | null;
  presetId: PostcardPresetId;
  trimWidthCm: number;
  trimHeightCm: number;
  sides: BusinessCardSides;
  /** Pieces; whole sheets: sheets. */
  quantity: number;
  options: PostcardOptions;
  customerType: BusinessCardCustomerType;
  settings?: PostcardSettings;
  /**
   * «Пакет файлов»: the sheet plan of the pack decides the sheets, and its
   * cards decide the quantity (Σ copies) and the sides (`sides` / `quantity`
   * above are then ignored). Null / absent = one design, as ever.
   */
  pack?: PostcardPackData | null;
}

/**
 * The persisted sheet-line snapshot of a postcard run (the business card /
 * flyer shape plus `postcard`), shared by the server resolver and the wizard
 * so the shown price is the stored one.
 */
export function buildPostcardLineData(
  input: PostcardBuildInput,
): { ok: true; data: BusinessCardLineData } | { ok: false; code: PostcardBuildError } {
  const settings = input.settings ?? POSTCARD_DEFAULTS;
  // The request's `postcard` block may carry its pack: it is stored from `input.pack` only.
  const options = normalizePostcardOptions(withoutPack(input.options));
  const pack = input.pack ?? null;
  if (pack && options.wholeSheet) return { ok: false, code: "postcard_pack_whole_sheet" };
  if (pack && (pack.cards.length < 1 || pack.cards.length > POSTCARD_PACK_MAX_CARDS)) return { ok: false, code: "postcard_pack_cards" };
  const quantity = pack ? postcardPackPieces(pack.cards) : input.quantity;
  const sides: BusinessCardSides = pack ? postcardPackSides(pack) : input.sides;
  const inRange = (v: number) => Number.isFinite(v) && v >= POSTCARD_MIN_SIDE_CM && v <= POSTCARD_MAX_SIDE_CM;
  if (!options.wholeSheet && (!inRange(input.trimWidthCm) || !inRange(input.trimHeightCm))) {
    return { ok: false, code: "bc_size_invalid" };
  }
  if (!Number.isInteger(quantity) || quantity < 1) return { ok: false, code: "bc_quantity_invalid" };
  if (quantity > POSTCARD_MAX_QUANTITY) return { ok: false, code: "bc_quantity_max" };

  const a3NativePaper = isA3NativePaper(input.paperSnapshot);
  const { format, layout } = resolvePostcardLayout({
    a3NativePaper,
    format: options.format,
    trimWidthCm: input.trimWidthCm,
    trimHeightCm: input.trimHeightCm,
    wholeSheet: options.wholeSheet,
    figuredCut: options.figuredCut,
    settings,
  });
  if (layout.cardsPerSheet === 0) return { ok: false, code: "bc_card_does_not_fit_sheet" };

  const spec = POSTCARD_SHEET_FORMAT_SPECS[format];
  const sheetsUsed = pack
    ? postcardPackSheetCount(planPostcardPack({ ...pack, perSheet: layout.cardsPerSheet }))
    : sheetsForQuantity(quantity, layout.cardsPerSheet);
  const pricing = computePostcardPricing({
    paper: input.paperSnapshot,
    sheets: sheetsUsed,
    format,
    sides,
    quantity,
    options: { ...options, format },
    customerType: input.customerType,
    settings,
  });
  const avg = input.avgPaperCostPerSheet;
  const costPerSheet =
    typeof avg === "number" && Number.isFinite(avg) && avg > 0 ? avg : Math.max(0, input.paperSnapshot.costPerSheet);
  const paperCostMdl = Math.round(pricing.paperSheetsUsed * costPerSheet * 100) / 100;
  const trimW = options.wholeSheet ? spec.widthCm : input.trimWidthCm;
  const trimH = options.wholeSheet ? spec.heightCm : input.trimHeightCm;
  const bleedCm = options.wholeSheet ? 0 : POSTCARD_BLEED_CM;
  const r2 = (n: number) => Math.round(n * 100) / 100;

  const data: BusinessCardLineData = {
    paperSnapshot: input.paperSnapshot,
    cardWidthCm: Math.round((trimW + 2 * bleedCm) * 1000) / 1000,
    cardHeightCm: Math.round((trimH + 2 * bleedCm) * 1000) / 1000,
    presetId: options.wholeSheet ? "custom" : input.presetId,
    cardTrimWidthCm: trimW,
    cardTrimHeightCm: trimH,
    bleedCm,
    sides,
    quantity,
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
    // Average per printed sheet of `format`, all finishing included (informational).
    pricePerSheetMdl: sheetsUsed > 0 ? r2(pricing.totalSellPriceMdl / sheetsUsed) : 0,
    pricePerCardMdl: r2(pricing.totalSellPriceMdl / quantity),
    totalSellPriceMdl: pricing.totalSellPriceMdl,
    paperCostMdl,
    avgPaperCostPerSheetSnapshot: costPerSheet,
    estimatedProfitMdl: r2(pricing.totalSellPriceMdl - paperCostMdl),
    postcard: {
      ...options,
      format,
      sheetWidthCm: spec.widthCm,
      sheetHeightCm: spec.heightCm,
      marginMm: options.figuredCut ? settings.figuredCutMarginMm : 0,
      gapMm: options.figuredCut ? settings.figuredCutGapMm : 0,
      paperSheetsUsed: pricing.paperSheetsUsed,
      passes: pricing.passes,
      printRatePerPassMdl: pricing.printRatePerPassMdl,
      ...(pricing.a3NativePaper
        ? { a3NativePaper: true, ...(pricing.twoSidesRateFallback ? { twoSidesRateFallback: true } : {}) }
        : {}),
      tierMinPasses: pricing.tierMinPasses,
      breakdown: pricing.breakdown,
      ...(pack ? { pack: freezePack(pack) } : {}),
    },
  };
  return { ok: true, data };
}

/** Two-sided as soon as one card has a back (a card without one prints a blank back). */
export function postcardPackSides(pack: Pick<PostcardPackData, "cards">): BusinessCardSides {
  return pack.cards.some((c) => c.back != null) ? "two" : "one";
}

function withoutPack(options: PostcardOptions & { pack?: unknown }): PostcardOptions {
  const { pack: _pack, ...rest } = options;
  void _pack;
  return rest;
}

/** Only the known fields go into the stored line. */
function freezePack(pack: PostcardPackData): PostcardPackData {
  return {
    separateSets: pack.separateSets,
    cards: pack.cards.map((c) => ({ front: c.front, back: c.back, copies: c.copies, group: c.group })),
  };
}

/**
 * Plan + price of a «Пакет файлов» in one call, from the very builder the
 * server saves with: the wizard shows exactly what is stored. For the «смешать
 * все наборы» comparison call it twice with the other `separateSets`.
 */
export function quotePostcardPack(
  input: Omit<PostcardBuildInput, "sides" | "quantity" | "pack"> & { pack: PostcardPackData },
):
  | { ok: true; data: BusinessCardLineData; sheets: PostcardPackSheet[]; sheetsUsed: number; pieces: number; totalMdl: number }
  | { ok: false; code: PostcardBuildError } {
  const built = buildPostcardLineData({ ...input, sides: postcardPackSides(input.pack), quantity: postcardPackPieces(input.pack.cards) });
  if (!built.ok) return built;
  return {
    ok: true,
    data: built.data,
    sheets: postcardPackSheetsOfLine(built.data),
    sheetsUsed: built.data.sheetsUsed,
    pieces: built.data.quantity,
    totalMdl: built.data.totalSellPriceMdl,
  };
}

/** The distinct sheets a stored pack line prints, in print order; empty for a line without a pack. */
export function postcardPackSheetsOfLine(data: Pick<BusinessCardLineData, "postcard" | "cardsPerSheet">): PostcardPackSheet[] {
  const pack = data.postcard?.pack;
  return pack ? planPostcardPack({ ...pack, perSheet: data.cardsPerSheet }) : [];
}

function cmLabel(v: number): string {
  return String(Math.round(v * 10) / 10).replace(".", ",");
}

/** «Приглашение · A5 сложенная 21×29,7 · A3+» for lists and the workshop card. */
export function postcardSummaryRu(data: Pick<BusinessCardLineData, "postcard" | "presetId" | "cardTrimWidthCm" | "cardTrimHeightCm">): string {
  const pc = data.postcard;
  if (!pc) return "";
  const preset = POSTCARD_PRESETS.find((p) => p.id === data.presetId);
  const size = pc.wholeSheet
    ? `лист ${pc.format} целиком`
    : `${preset && "name" in preset ? `${preset.name} ` : ""}${cmLabel(data.cardTrimWidthCm ?? 0)}×${cmLabel(data.cardTrimHeightCm ?? 0)} см`;
  return [POSTCARD_PURPOSE_LABEL_RU[pc.purpose] ?? pc.purpose, size, pc.wholeSheet ? null : pc.format].filter(Boolean).join(" · ");
}

/** Finishing only, short: «ламинация мат · биговка 1 · скругление» (the cut is the workshop's, see the steps). */
export function postcardFinishingRu(pc: PostcardLineInfo): string {
  return [
    pc.lamination === "gloss" ? "ламинация глянец" : pc.lamination === "matte" ? "ламинация мат" : null,
    pc.creaseLines > 0 ? `биговка ${pc.creaseLines}` : null,
    pc.roundedCorners ? "скругление углов" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Workshop steps in order: печать → ламинация → резка / фигурная резка →
 * биговка → скругление (a whole sheet is not cut).
 */
export function postcardStepsRu(
  data: Pick<BusinessCardLineData, "postcard" | "sheetsUsed" | "sides" | "quantity" | "cardsPerSheet" | "paperSnapshot">,
  /** The workshop's cut ({@link postcardWorkshopCut}); omitted → the stored line's default. */
  workshopCut?: PostcardWorkshopCut | null,
  /** Purcell: what the PRINT holds (marks rule), when it differs from the order. */
  purcellPrint?: { sheets: number; perSheet: number } | null,
): string[] {
  const pc = data.postcard;
  if (!pc) return [];
  const cutBy = workshopCut === undefined ? postcardWorkshopCut(data, null) : workshopCut;
  const purcell = cutBy === "purcell" && !pc.wholeSheet;
  const printSheets = purcell && purcellPrint ? purcellPrint.sheets : data.sheetsUsed;
  const sheets = `${printSheets} л. ${pc.format}`;
  const steps = [`Печать Ricoh: ${sheets}, ${data.sides === "two" ? "2 стор." : "1 стор."}`];
  if (pc.lamination !== "none") steps.push(`Ламинация ${pc.lamination === "gloss" ? "глянец" : "мат"} (2 стор.): ${sheets}`);
  if (pc.wholeSheet) steps.push("Не резать — клиент режет сам");
  else if (purcell) steps.push(`Резка Purcell: ${sheets}, ${purcellPrint?.perSheet ?? data.cardsPerSheet} на листе`);
  else {
    // «Пакет файлов» of several sets: decks cut apart must stay apart, mixed ones are sorted after the cut.
    const sets = pc.pack ? new Set(pc.pack.cards.map((c) => c.group)).size : 0;
    const after = sets < 2 ? "" : pc.pack!.separateSets ? ", наборы не смешивать" : ", потом разложить по наборам";
    steps.push(`Гильотина: ${data.cardsPerSheet} на листе → ${data.quantity} шт${after}`);
  }
  if (pc.creaseLines > 0) steps.push(`Биговка: ${pc.creaseLines} ${pc.creaseLines === 1 ? "линия" : "линии"} × ${data.quantity}`);
  if (pc.roundedCorners) steps.push(`Скругление углов: ${data.quantity} шт`);
  return steps;
}

/** What {@link samePostcardPricing} compares: the options, and for a pack the passes its sheet plan takes. */
type PostcardPriceDrivers = PostcardOptions & Partial<Pick<PostcardLineInfo, "pack" | "passes">>;

/** Price-driving options of two stored lines are the same (purpose is only a label). */
export function samePostcardPricing(a: PostcardPriceDrivers | undefined | null, b: PostcardPriceDrivers | undefined | null): boolean {
  if (!a || !b) return !a && !b;
  // A pack is priced by the sheets of its plan: other sets or copies may take
  // more sheets for the same number of cards. File names and sets alone do not count.
  if ((a.pack || b.pack) && a.passes !== b.passes) return false;
  return (
    a.format === b.format &&
    a.wholeSheet === b.wholeSheet &&
    a.lamination === b.lamination &&
    a.creaseLines === b.creaseLines &&
    a.roundedCorners === b.roundedCorners
    // `figuredCut` is not compared: it is no longer an order option (always false now), so an
    // old Purcell line re-saved without other changes keeps its stored price.
  );
}

/**
 * The small sheet preview (to scale). Figured cut: the cut plane (A4 / A3)
 * with its camera marks and the cards as the PRINT pdf lays them out;
 * otherwise the paper sheet with the stored grid. With `artwork` (the front
 * file's upright pixels) the picture is turned in its slot exactly as the
 * sheet raster turns it ({@link placedSheetArtwork}), so the form shows what
 * prints instead of the picture squashed into the slot.
 */
export function postcardSheetPreview(input: {
  format: PostcardSheetFormat;
  trimWidthCm: number;
  trimHeightCm: number;
  wholeSheet: boolean;
  figuredCut: boolean;
  roundedCorners: boolean;
  /** The guillotine grid (paper sheet, cm). */
  layout: Pick<
    BusinessCardSheetLayout,
    "columns" | "rows" | "slotWidthCm" | "slotHeightCm" | "gapCm" | "marginXCm" | "marginYCm"
  > & { rotated?: boolean };
  settings?: PostcardSettings;
  /** The front file's pixels, EXIF orientation applied. */
  artwork?: { widthPx: number; heightPx: number } | null;
  /** As the line's sheet raster fits it (order-form lines: `fill`). */
  artworkFit?: BusinessCardArtworkFit;
}): StickerSheetPreviewData {
  const shape = input.roundedCorners && !input.wholeSheet ? "rounded" : "rect";
  // The sheet raster's turn of the artwork in the first slot. `turnCounterClockwise`
  // is always set (true / false): the preview then follows this turn only, never
  // the sticker rule that turns a picture by its own proportions.
  const turned = (placement: { widthCm: number; heightCm: number; rotated: boolean }): Partial<StickerSheetPreviewData> =>
    input.artwork &&
    placedSheetArtwork(input.artwork.widthPx, input.artwork.heightPx, {
      placement,
      trim: { widthCm: input.trimWidthCm, heightCm: input.trimHeightCm },
      bleedCm: input.wholeSheet ? 0 : POSTCARD_BLEED_CM,
      artworkFit: input.artworkFit ?? "fill",
      // A whole sheet is printed as drawn (no bleed).
      generatesMissingBleed: !input.wholeSheet,
    }).turn
      ? { rotated: true, turnCounterClockwise: true }
      : { turnCounterClockwise: false };
  if (input.figuredCut && !input.wholeSheet) {
    const s = input.settings ?? POSTCARD_DEFAULTS;
    const cut = computePostcardCutLayout({ format: input.format, trimWidthCm: input.trimWidthCm, trimHeightCm: input.trimHeightCm, settings: s });
    const first = cut.planePlacements[0];
    const slot = cut.layout.placements[0];
    return {
      ...(slot ? turned(slot) : { turnCounterClockwise: false }),
      shape,
      format: input.format,
      halves: false,
      cut: true,
      sheetWidthCm: cut.plane.widthMm / 10,
      sheetHeightCm: cut.plane.heightMm / 10,
      marginMm: Math.max(0.1, s.figuredCutMarginMm),
      columns: cut.layout.columns,
      rows: cut.layout.rows,
      slotWidthCm: cut.layout.slotWidthCm,
      slotHeightCm: cut.layout.slotHeightCm,
      gapCm: cut.layout.gapCm,
      marginXCm: first ? first.xMm / 10 : 0,
      marginYCm: first ? first.yMm / 10 : 0,
      pagePlacements: cut.planePlacements,
    };
  }
  const spec = POSTCARD_SHEET_FORMAT_SPECS[input.format];
  return {
    shape,
    format: input.format,
    halves: false,
    cut: false,
    sheetWidthCm: spec.widthCm,
    sheetHeightCm: spec.heightCm,
    marginMm: 0,
    columns: input.layout.columns,
    rows: input.layout.rows,
    slotWidthCm: input.layout.slotWidthCm,
    slotHeightCm: input.layout.slotHeightCm,
    gapCm: input.layout.gapCm,
    marginXCm: input.layout.marginXCm,
    marginYCm: input.layout.marginYCm,
    ...turned({ widthCm: input.layout.slotWidthCm, heightCm: input.layout.slotHeightCm, rotated: input.layout.rotated === true }),
  };
}

/** The board preview of a stored line ({@link postcardSheetPreview}). */
export function postcardPreviewFromLineData(
  data: BusinessCardLineData,
  /** The workshop's cut ({@link postcardWorkshopCut}); omitted → the stored line's default. */
  workshopCut?: PostcardWorkshopCut | null,
): StickerSheetPreviewData | null {
  const pc = data.postcard;
  if (!pc) return null;
  const cutBy = workshopCut === undefined ? postcardWorkshopCut(data, null) : workshopCut;
  return postcardSheetPreview({
    format: pc.format,
    trimWidthCm: data.cardTrimWidthCm ?? data.cardWidthCm - 2 * (data.bleedCm ?? POSTCARD_BLEED_CM),
    trimHeightCm: data.cardTrimHeightCm ?? data.cardHeightCm - 2 * (data.bleedCm ?? POSTCARD_BLEED_CM),
    wholeSheet: pc.wholeSheet,
    figuredCut: cutBy === "purcell",
    roundedCorners: pc.roundedCorners,
    layout: data.layout,
    settings: { ...POSTCARD_DEFAULTS, figuredCutGapMm: pc.gapMm || POSTCARD_DEFAULTS.figuredCutGapMm },
  });
}

/**
 * What the workshop prints for a postcard line it cuts on the Purcell: the cut
 * layout computed with today's marks rule and the sheets that takes (never
 * fewer than stored — the order is priced for the guillotine grid, Purcell
 * usually needs more). Null for guillotine / whole-sheet lines.
 */
export function postcardCutPrintLayout(
  data: BusinessCardLineData,
  /** The workshop's cut ({@link postcardWorkshopCut}); omitted → the stored line's default. */
  workshopCut?: PostcardWorkshopCut | null,
): {
  cut: PostcardCutLayout;
  sheets: number;
  perSheetChanged: boolean;
} | null {
  const pc = data.postcard;
  const cutBy = workshopCut === undefined ? postcardWorkshopCut(data, null) : workshopCut;
  if (!pc || cutBy !== "purcell" || pc.wholeSheet) return null;
  const trimW = data.cardTrimWidthCm ?? data.cardWidthCm - 2 * (data.bleedCm ?? POSTCARD_BLEED_CM);
  const trimH = data.cardTrimHeightCm ?? data.cardHeightCm - 2 * (data.bleedCm ?? POSTCARD_BLEED_CM);
  const cut = computePostcardCutLayout({
    format: pc.format,
    trimWidthCm: trimW,
    trimHeightCm: trimH,
    settings: { ...POSTCARD_DEFAULTS, figuredCutGapMm: pc.gapMm || POSTCARD_DEFAULTS.figuredCutGapMm },
  });
  if (cut.layout.cardsPerSheet === 0) return null;
  const needed = sheetsForQuantity(data.quantity, cut.layout.cardsPerSheet);
  return {
    cut,
    sheets: Math.max(data.sheetsUsed, needed),
    perSheetChanged: cut.layout.cardsPerSheet !== data.cardsPerSheet,
  };
}
