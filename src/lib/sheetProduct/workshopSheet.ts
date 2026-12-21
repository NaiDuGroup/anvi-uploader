/**
 * The sheet a business card / postcard / flyer line is printed on: the
 * workshop's «Лист: A4+ | A3+» on the board (`OrderLine.workshopSheet`), or
 * the default. Production only: the client's price never follows it.
 *
 * A line is STORED as it was laid out when it was saved: postcards on the sheet
 * the price picked, business cards and flyers on A4+. {@link effectiveSheetLine}
 * turns the stored line into the one really printed; everything that prints,
 * counts sheets or takes paper reads that one, never the stored numbers.
 *
 * Default: postcards — their stored sheet; business cards and flyers priced by
 * the sheet rule — the sheet the price recommends; lines from before the rule
 * and list-price lines — as stored. So an older line stays exactly as it was
 * until somebody presses the switch.
 *
 * Pure and client-safe.
 */

import { isA3NativePaper } from "@/lib/businessCard/a3NativePaper";
import { computeBusinessCardSheetLayout, type BusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import { businessCardTrimSize } from "@/lib/businessCard/parseBusinessCardLineData";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import { planPostcardPack, postcardPackSheetCount } from "@/lib/postcard/postcardPack";
import { POSTCARD_DEFAULTS, postcardCutPrintLayout, type PostcardWorkshopCut } from "@/lib/postcard/postcard";
import { priceSheetRun, SHEET_FORMATS, SHEET_FORMAT_SPECS, type SheetFormat } from "./sheetPrice";

export function isWorkshopSheet(v: unknown): v is SheetFormat {
  return v === "A4+" || v === "A3+";
}

const CHOICE_TYPES: readonly string[] = ["business_card", "flyer", "postcard"];
const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.05;

/** The sheet the stored numbers of a line are for. */
function storedFormat(data: BusinessCardLineData): SheetFormat {
  return data.postcard?.format ?? "A4+";
}

function gridOn(data: BusinessCardLineData, format: SheetFormat): BusinessCardSheetLayout {
  const spec = SHEET_FORMAT_SPECS[format];
  return computeBusinessCardSheetLayout({
    sheetWidthCm: spec.widthCm,
    sheetHeightCm: spec.heightCm,
    cardWidthCm: data.cardWidthCm,
    cardHeightCm: data.cardHeightCm,
  });
}

/**
 * Whether the workshop may choose the sheet: not for sticker sheets, whole
 * sheets (the client asked for that very sheet), A3+-only papers, papers that
 * are not stocked as A4+, and sizes that fit only one of the two.
 */
export function hasSheetChoice(productType: string, data: BusinessCardLineData): boolean {
  if (!CHOICE_TYPES.includes(productType) || data.stickerSheet || data.postcard?.wholeSheet) return false;
  const { sheetWidthCm: w, sheetHeightCm: h } = data.paperSnapshot;
  if (data.postcard?.a3NativePaper || isA3NativePaper(data.paperSnapshot)) return false;
  const a4 = SHEET_FORMAT_SPECS["A4+"];
  if (!data.postcard && !(near(Math.min(w, h), a4.widthCm) && near(Math.max(w, h), a4.heightCm))) return false;
  return SHEET_FORMATS.every((f) => gridOn(data, f).cardsPerSheet > 0);
}

/** The sheet printed on when nobody chose. */
export function defaultWorkshopSheet(productType: string, data: BusinessCardLineData): SheetFormat {
  if (data.postcard || !hasSheetChoice(productType, data)) return storedFormat(data);
  const p = data.sheetPricing;
  return p && !p.listPrice ? p.format : storedFormat(data);
}

/** The sheet the line is printed on. */
export function workshopSheetFormat(productType: string, data: BusinessCardLineData, workshopSheet: string | null | undefined): SheetFormat {
  return isWorkshopSheet(workshopSheet) && hasSheetChoice(productType, data) ? workshopSheet : defaultWorkshopSheet(productType, data);
}

/** The line laid out on `format`; the very stored data when that is its own sheet. */
function onSheet(data: BusinessCardLineData, format: SheetFormat): BusinessCardLineData {
  if (format === storedFormat(data)) return data;
  const spec = SHEET_FORMAT_SPECS[format];
  const grid = gridOn(data, format);
  const perSheet = grid.cardsPerSheet;
  const pack = data.postcard?.pack;
  const sheetsUsed = pack ? postcardPackSheetCount(planPostcardPack({ ...pack, perSheet })) : Math.ceil(data.quantity / perSheet);
  const paperSheetsUsed = sheetsUsed * spec.a4Equivalent;
  const paperCostMdl = Math.round(paperSheetsUsed * (data.avgPaperCostPerSheetSnapshot ?? 0) * 100) / 100;
  return {
    ...data,
    cardsPerSheet: perSheet,
    sheetsUsed,
    layout: {
      algorithmVersion: data.layout.algorithmVersion,
      columns: grid.columns,
      rows: grid.rows,
      cardsPerSheet: perSheet,
      rotated: grid.rotated,
      gapCm: grid.gapCm,
      marginXCm: grid.marginXCm,
      marginYCm: grid.marginYCm,
      slotWidthCm: grid.slotWidthCm,
      slotHeightCm: grid.slotHeightCm,
    },
    paperCostMdl,
    estimatedProfitMdl: Math.round((data.totalSellPriceMdl - paperCostMdl) * 100) / 100,
    ...(data.postcard
      ? { postcard: { ...data.postcard, format, sheetWidthCm: spec.widthCm, sheetHeightCm: spec.heightCm, paperSheetsUsed } }
      : { printSheet: { format, widthCm: spec.widthCm, heightCm: spec.heightCm, paperSheetsUsed } }),
  };
}

/**
 * The stored line as it is printed: grid, sheets, sheet size and paper on the
 * chosen (or default) sheet. Amounts sold never differ from the stored ones.
 */
export function effectiveSheetLine(
  productType: string,
  data: BusinessCardLineData,
  workshopSheet: string | null | undefined,
): BusinessCardLineData {
  return onSheet(data, workshopSheetFormat(productType, data, workshopSheet));
}

export interface SheetTake {
  format: SheetFormat;
  /** Pieces per printed sheet and printed sheets of `format`. */
  perSheet: number;
  sheets: number;
}

/** «Лист» of a line for the board. */
export interface WorkshopSheetFacts extends SheetTake {
  /** The other sheet and what it would take; absent = nothing to choose. */
  other?: SheetTake;
  /** The cheaper of the two to produce (only with a choice). */
  cheaper?: SheetFormat;
  /** «Лист целиком»: the client cuts. */
  whole?: true;
}

/** What the line takes on `format`; on the Purcell the marks rule decides. Null = does not fit there. */
function takeOn(data: BusinessCardLineData, format: SheetFormat, cut: PostcardWorkshopCut | null): SheetTake | null {
  const d = onSheet(data, format);
  if (cut === "purcell") {
    const p = postcardCutPrintLayout(d, cut);
    return p ? { format, perSheet: p.cut.layout.cardsPerSheet, sheets: p.sheets } : null;
  }
  return { format, perSheet: d.cardsPerSheet, sheets: d.sheetsUsed };
}

/** The sheet that costs less: by the price made on it, by today's rule for older lines, by paper on the Purcell. */
function cheaperSheet(data: BusinessCardLineData, a4: SheetTake, a3: SheetTake, cut: PostcardWorkshopCut | null): SheetFormat {
  if (cut === "purcell") return a3.sheets * SHEET_FORMAT_SPECS["A3+"].a4Equivalent < a4.sheets ? "A3+" : "A4+";
  if (data.sheetPricing) return data.sheetPricing.format;
  const trim = businessCardTrimSize(data);
  const pack = data.postcard?.pack;
  const price = priceSheetRun({
    trimWidthCm: trim.widthCm,
    trimHeightCm: trim.heightCm,
    quantity: data.quantity,
    sides: data.sides,
    customerType: data.customerType,
    paper: data.paperSnapshot,
    settings: POSTCARD_DEFAULTS,
    finishing: { lamination: data.postcard?.lamination ?? data.flyerLamination?.finish ?? null },
    sheetsFor: pack ? (perSheet) => postcardPackSheetCount(planPostcardPack({ ...pack, perSheet })) : null,
  });
  return price?.sheet.format ?? "A4+";
}

/** What the board says about the sheet of a line; null for sticker sheets (they say it themselves). */
export function workshopSheetFacts(
  productType: string,
  data: BusinessCardLineData,
  workshopSheet: string | null | undefined,
  /** The effective cut of a postcard line ({@link postcardWorkshopCut}). */
  cut: PostcardWorkshopCut | null,
): WorkshopSheetFacts | null {
  if (data.stickerSheet || !CHOICE_TYPES.includes(productType)) return null;
  const format = workshopSheetFormat(productType, data, workshopSheet);
  const mine = takeOn(data, format, cut) ?? takeOn(data, format, null)!;
  if (!hasSheetChoice(productType, data)) return { ...mine, ...(data.postcard?.wholeSheet ? { whole: true } : {}) };
  const other = takeOn(data, format === "A4+" ? "A3+" : "A4+", cut);
  if (!other) return mine;
  const [a4, a3] = format === "A4+" ? [mine, other] : [other, mine];
  return { ...mine, other, cheaper: cheaperSheet(data, a4, a3, cut) };
}

/**
 * The workshop's choice after an order edit: kept while the size, run, sides,
 * paper and (packs) the plan are the same, else dropped — another run has
 * another recommendation.
 */
export function workshopSheetAfterEdit(
  prev: { productType: string; data: BusinessCardLineData | null; workshopSheet: string | null },
  next: { productType: string; data: BusinessCardLineData | null },
): SheetFormat | null {
  const { data: a, workshopSheet } = prev;
  const b = next.data;
  if (!isWorkshopSheet(workshopSheet) || !a || !b || prev.productType !== next.productType) return null;
  const ta = businessCardTrimSize(a);
  const tb = businessCardTrimSize(b);
  const packKey = (d: BusinessCardLineData): string => JSON.stringify([
      d.postcard?.pack?.separateSets,
      d.postcard?.pack?.assembly != null,
      d.postcard?.pack?.cards.map((c) => [c.copies, c.group]),
    ]);
  const same =
    a.paperSnapshot.id === b.paperSnapshot.id &&
    a.quantity === b.quantity &&
    a.sides === b.sides &&
    Math.abs(ta.widthCm - tb.widthCm) < 0.001 &&
    Math.abs(ta.heightCm - tb.heightCm) < 0.001 &&
    (a.postcard?.wholeSheet ?? false) === (b.postcard?.wholeSheet ?? false) &&
    packKey(a) === packKey(b);
  return same ? workshopSheet : null;
}
