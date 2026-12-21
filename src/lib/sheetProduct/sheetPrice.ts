/**
 * THE price of a cut sheet product — business cards, postcards / cards, flyers
 * — for retail and dealers, on every entry point (staff and dealer wizard,
 * cabinet, storefront, Studio, quotes). Same size, paper, sides and quantity →
 * same price, whatever the product is called (owner, 2026-12-21).
 *
 * By sheets and guillotine cuts:
 *  1. the size + 2 mm bleed is laid on both sheets the Ricoh prints, A4+
 *     22.5 × 32 and A3+ 32 × 45 (= 2 A4+ of paper and of print);
 *  2. print = A4+ sheets × the paper's rate, × 1.25 when both sides are
 *     printed; retail gets a step off the rate by A4+ sheets, and a smaller run
 *     never costs more than a bigger one;
 *  3. cutting = cuts × stacks × rate; cuts = 2 × (columns + rows) − 2 (12 for
 *     the 4 × 3 sheet of business cards), a stack is up to 50 sheets;
 *  4. the cheaper sheet sets the price and is the recommended one;
 *  5. finishing, the line minimum, rounding up to 5 lei;
 *  6. a 9 × 5 / 8.5 × 5.5 card without lamination never costs more than 850 lei
 *     per 1000, for clients and dealers alike (not on A3+-only textured paper).
 * A whole sheet (the client cuts) has no cutting, minimum or rounding to 5.
 * Exceptions (owner 2026-12-21): an item named in «Исключения из формулы»
 * (`settings.priceExceptions`, e.g. invitations and menus 10 / 25 lei a piece)
 * costs quantity × its price per piece instead of print and cutting; the
 * sheet is still chosen and laid out by the formula; lamination is the price
 * list's pouch per piece (`pouchLamination.ts`, the smallest of A6…A3 the
 * piece fits; larger than A3 laminated → the formula), creasing and corners as
 * the formula adds them;
 * the line minimum applies, no rounding to 5 and no 850 per 1000. Not for
 * whole sheets and A3+-only (textured) papers.
 * All numbers are settings: `POSTCARD_DEFAULTS` (`productionCosts.postcard`).
 *
 * Pure and client-safe: the server and the forms call this very function.
 */

import { computeBusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import { isA3NativePaper } from "@/lib/businessCard/a3NativePaper";
import type { BusinessCardSides } from "@/lib/businessCard/businessCardConstants";
import type { BusinessCardCustomerType, SheetPaperSnapshot } from "@/lib/businessCard/types";
import type { PostcardLamination, PostcardSettings } from "@/lib/postcard/postcard";
import { POUCH_LAMINATION_MDL, pouchSizeFor } from "./pouchLamination";

/** The price exception a line was priced by: its item and the price per piece. */
export interface SheetPriceException {
  item: string;
  perPieceMdl: number;
}

export const SHEET_FORMATS = ["A4+", "A3+"] as const;
export type SheetFormat = (typeof SHEET_FORMATS)[number];

/** Printed sheet (portrait, cm) and how many A4+ sheets of the paper it takes. */
export const SHEET_FORMAT_SPECS: Record<SheetFormat, { widthCm: number; heightCm: number; a4Equivalent: 1 | 2 }> = {
  "A4+": { widthCm: 22.5, heightCm: 32, a4Equivalent: 1 },
  "A3+": { widthCm: 32, heightCm: 45, a4Equivalent: 2 },
};

/** Bleed per side of every cut sheet product (cm). */
const BLEED_CM = 0.2;

/** Standard business card sizes the «1000 = 850 lei» price is for (cm, short × long). */
const CAPPED_TRIMS_CM: readonly (readonly [number, number])[] = [
  [5, 9],
  [5.5, 8.5],
];

/** What the price reads of a paper. */
export type SheetPriceRates = Pick<SheetPaperSnapshot, "retailPricePerSheet" | "dealerPricePerSheet"> &
  Partial<
    Pick<
      SheetPaperSnapshot,
      "name" | "sheetWidthCm" | "sheetHeightCm" | "retailPriceTwoSidesPerSheet" | "dealerPriceTwoSidesPerSheet"
    >
  >;

export interface SheetPriceFinishing {
  lamination?: PostcardLamination | null;
  creaseLines?: number;
  roundedCorners?: boolean;
}

export interface SheetPriceInput {
  /** Finished size (cm); ignored for a whole sheet. */
  trimWidthCm: number;
  trimHeightCm: number;
  /** Pieces; whole sheets: sheets. */
  quantity: number;
  sides: BusinessCardSides;
  customerType: BusinessCardCustomerType;
  paper: SheetPriceRates;
  settings: PostcardSettings;
  finishing?: SheetPriceFinishing | null;
  /** «Лист целиком»: the sheet the client asked for, not cut by the studio. */
  wholeSheet?: SheetFormat | null;
  /** «Пакет файлов»: sheets its plan takes when one sheet holds `perSheet` pieces. */
  sheetsFor?: ((perSheet: number) => number) | null;
  /**
   * What the item is (a postcard purpose: `invitation`, `menu`…): an item with a
   * row in `settings.priceExceptions` is priced by it ({@link sheetPriceException}).
   */
  priceItem?: string | null;
}

/** The run on one of the two sheets. */
export interface SheetPriceSheet {
  format: SheetFormat;
  perSheet: number;
  columns: number;
  rows: number;
  /** Printed sheets of `format`. */
  sheets: number;
  /** The same in A4+ sheets (A3+ = 2). */
  a4Sheets: number;
  /** Guillotine cuts per stack and stacks to cut. */
  cuts: number;
  stacks: number;
  printMdl: number;
  cutMdl: number;
}

export interface SheetPrice {
  /** False: the paper has no price, the total is 0. */
  priced: boolean;
  totalMdl: number;
  /** The cheaper sheet: it sets the price and is the one to print on. */
  sheet: SheetPriceSheet;
  /** Every sheet the size fits (the workshop may print on another one). */
  options: SheetPriceSheet[];
  laminationMdl: number;
  creaseMdl: number;
  cornersMdl: number;
  /** The «850 lei per 1000» price applied. */
  capped: boolean;
  /** A3+-only paper, both sides, no two-side price on its card: one side × 2. */
  twoSidesRateFallback: boolean;
  /** Priced by «Исключения из формулы» instead of print and cutting. */
  exception: SheetPriceException | null;
}

/** Frozen on the order line: the sheet the price was made on and what it consists of. */
export interface SheetLinePricing extends SheetPriceSheet {
  laminationMdl: number;
  creaseMdl: number;
  cornersMdl: number;
  capped?: true;
  /** A calendar / block: its spirals, on top of this price (`buildPostcardLineData`). */
  bindingMdl?: number;
  /** The line was sold at the shop's list price, not at this one. */
  listPrice?: true;
  /** Priced by a price exception (per piece), not by the sheet formula. */
  exception?: SheetPriceException;
}

const r2 = (n: number): number => Math.round(n * 100) / 100;
const roundUp = (n: number, step: number): number => (step > 0 ? r2(Math.ceil(n / step - 1e-9) * step) : r2(n));

/**
 * Columns and rows of the size on a sheet. Turned the other way round the same
 * size may hold as many cards with another number of cuts: the fewer cuts
 * count, so 3 × 9 and 9 × 3 cost the same.
 */
function gridOn(format: SheetFormat, input: SheetPriceInput): { columns: number; rows: number } {
  if (input.wholeSheet) return { columns: 1, rows: 1 };
  const spec = SHEET_FORMAT_SPECS[format];
  const grow = (cm: number): number => Math.round((cm + 2 * BLEED_CM) * 1000) / 1000;
  const grids = [
    [input.trimWidthCm, input.trimHeightCm] as const,
    [input.trimHeightCm, input.trimWidthCm] as const,
  ].map(([w, h]) =>
    computeBusinessCardSheetLayout({
      sheetWidthCm: spec.widthCm,
      sheetHeightCm: spec.heightCm,
      cardWidthCm: grow(w),
      cardHeightCm: grow(h),
    }),
  );
  return grids[1]!.columns + grids[1]!.rows < grids[0]!.columns + grids[0]!.rows ? grids[1]! : grids[0]!;
}

/** Print price of a sheet for the line's paper, or null when the paper has none. */
function printPricer(input: SheetPriceInput): { print: (s: { sheets: number; a4Sheets: number }) => number; twoSidesRateFallback: boolean } | null {
  const { paper, settings: s } = input;
  const dealer = input.customerType === "dealer";
  const two = input.sides === "two";
  const rate = dealer ? paper.dealerPricePerSheet : paper.retailPricePerSheet;
  if (!(rate > 0)) return null;
  if (isA3NativePaper(paper)) {
    // Its card holds the price of a whole A3+ sheet, one side and both.
    const both = dealer ? paper.dealerPriceTwoSidesPerSheet : paper.retailPriceTwoSidesPerSheet;
    const hasBoth = typeof both === "number" && both > 0;
    const perSheet = !two ? rate : hasBoth ? both : rate * 2;
    return { print: ({ sheets }) => sheets * perSheet, twoSidesRateFallback: two && !hasBoth };
  }
  const steps = dealer ? [{ minPasses: 1, discountMdl: 0 }] : s.retailTierSteps;
  const factor = two ? s.twoSidesPrintFactor : 1;
  return {
    // 48 sheets at 12 never cost more than 50 at 10: every step is tried from its first sheet.
    print: ({ a4Sheets }) =>
      Math.min(...steps.map((t) => Math.max(a4Sheets, t.minPasses) * Math.max(0, rate - t.discountMdl))) * factor,
    twoSidesRateFallback: false,
  };
}

function isCappedCard(input: SheetPriceInput): boolean {
  if (input.wholeSheet || (input.finishing?.lamination ?? "none") !== "none") return false;
  // The price of an outside printer on ordinary card: textured sheets are printed here and cost more.
  if (isA3NativePaper(input.paper)) return false;
  const short = Math.min(input.trimWidthCm, input.trimHeightCm);
  const long = Math.max(input.trimWidthCm, input.trimHeightCm);
  return CAPPED_TRIMS_CM.some(([a, b]) => Math.abs(short - a) < 0.001 && Math.abs(long - b) < 0.001);
}

/**
 * The exception the line is priced by, or null: no item or no row for it,
 * a whole sheet, an A3+-only paper, a laminated piece larger than the A3
 * pouch, or a dealer when the row has no dealer price for these sides
 * (dealers then keep the formula).
 */
export function sheetPriceException(
  input: Pick<
    SheetPriceInput,
    "priceItem" | "customerType" | "sides" | "wholeSheet" | "paper" | "settings" | "trimWidthCm" | "trimHeightCm" | "finishing"
  >,
): SheetPriceException | null {
  if (!input.priceItem || input.wholeSheet || isA3NativePaper(input.paper)) return null;
  const laminated = (input.finishing?.lamination ?? "none") !== "none";
  if (laminated && !pouchSizeFor(input.trimWidthCm, input.trimHeightCm)) return null;
  const row = (input.settings.priceExceptions ?? []).find((r) => r.item === input.priceItem);
  if (!row) return null;
  const two = input.sides === "two";
  const per =
    input.customerType === "dealer" ? (two ? row.dealerTwoMdl : row.dealerOneMdl) : two ? row.retailTwoMdl : row.retailOneMdl;
  return typeof per === "number" && per > 0 ? { item: row.item, perPieceMdl: per } : null;
}

/** The price of a run, or null when the quantity or the size is not one we can lay out. */
export function priceSheetRun(input: SheetPriceInput): SheetPrice | null {
  const exception = sheetPriceException(input);
  return priceRun(input, !exception && isCappedCard(input), exception);
}

function priceRun(input: SheetPriceInput, capped: boolean, exception: SheetPriceException | null = null): SheetPrice | null {
  const { settings: s, quantity, wholeSheet } = input;
  if (!Number.isInteger(quantity) || quantity < 1) return null;
  const dealer = input.customerType === "dealer";
  const pricer = printPricer(input);
  const native = isA3NativePaper(input.paper);
  const formats: readonly SheetFormat[] = native ? ["A3+"] : wholeSheet ? [wholeSheet] : SHEET_FORMATS;
  const lamination = input.finishing?.lamination ?? "none";
  const laminationRate = lamination === "none" ? 0 : (dealer ? s.laminationDealer : s.laminationRetail)[lamination];

  const options: SheetPriceSheet[] = [];
  for (const format of formats) {
    const { columns, rows } = gridOn(format, input);
    const perSheet = columns * rows;
    if (perSheet === 0) continue;
    const sheets = input.sheetsFor ? input.sheetsFor(perSheet) : Math.ceil(quantity / perSheet);
    const a4Sheets = sheets * SHEET_FORMAT_SPECS[format].a4Equivalent;
    const cuts = wholeSheet ? 0 : 2 * (columns + rows) - 2;
    const stacks = wholeSheet ? 0 : Math.ceil(sheets / s.cutStackSheets);
    options.push({
      format,
      perSheet,
      columns,
      rows,
      sheets,
      a4Sheets,
      cuts,
      stacks,
      printMdl: pricer ? r2(pricer.print({ sheets, a4Sheets })) : 0,
      cutMdl: pricer ? r2(cuts * stacks * (dealer ? s.cutRateDealerMdl : s.cutRateRetailMdl)) : 0,
    });
  }
  if (options.length === 0) return null;

  // Lamination is charged by the sheet too, so it takes part in the choice. A tie keeps A4+.
  const sheetCost = (o: SheetPriceSheet): number => o.printMdl + o.cutMdl + o.a4Sheets * laminationRate;
  const cheapest = (list: SheetPriceSheet[]) => list.reduce((a, b) => (sheetCost(b) < sheetCost(a) - 1e-9 ? b : a));
  // Without a paper price: the sheet that takes less paper.
  const sheet = pricer ? cheapest(options) : options.reduce((a, b) => (b.a4Sheets < a.a4Sheets ? b : a));
  const empty = { sheet, options, laminationMdl: 0, creaseMdl: 0, cornersMdl: 0, capped: false, twoSidesRateFallback: false, exception: null };
  // A price exception does not need the paper's rate.
  if (!pricer && !exception) return { ...empty, priced: false, totalMdl: 0 };

  const creaseLines = Math.max(0, input.finishing?.creaseLines ?? 0);
  const laminationMdl = r2(sheet.a4Sheets * laminationRate);
  const creaseMdl =
    creaseLines > 0
      ? r2(Math.max(quantity * creaseLines * (dealer ? s.creasePerLineDealerMdl : s.creasePerLineRetailMdl), s.creaseMinimumMdl))
      : 0;
  const cornersMdl =
    input.finishing?.roundedCorners && !wholeSheet
      ? r2(quantity * (dealer ? s.roundedCornersDealerMdl : s.roundedCornersRetailMdl))
      : 0;
  const finishing = laminationMdl + creaseMdl + cornersMdl;
  const minimum = dealer ? s.minimumLineDealerMdl : s.minimumLineRetailMdl;
  if (exception) {
    // The pieces at the exception's price; lamination by the pouch per piece (as the shop always
    // sold invitations and menus, dealers alike), creasing and corners as the formula; the line
    // minimum, nothing rounded. The line's «print» is the pieces at that price; no guillotine.
    const pouch = lamination === "none" ? null : pouchSizeFor(input.trimWidthCm, input.trimHeightCm);
    const pouchMdl = pouch && lamination !== "none" ? r2(quantity * POUCH_LAMINATION_MDL[pouch][lamination]) : 0;
    return {
      ...empty,
      sheet: { ...sheet, printMdl: r2(quantity * exception.perPieceMdl), cutMdl: 0 },
      priced: true,
      totalMdl: r2(Math.max(quantity * exception.perPieceMdl + pouchMdl + creaseMdl + cornersMdl, minimum)),
      laminationMdl: pouchMdl,
      creaseMdl,
      cornersMdl,
      exception,
    };
  }
  if (!pricer) return { ...empty, priced: false, totalMdl: 0 };
  const sum = sheet.printMdl + sheet.cutMdl + finishing;
  let totalMdl = wholeSheet ? Math.round(sum) : roundUp(Math.max(sum, minimum), s.roundingStepMdl);

  let capApplied = false;
  if (capped) {
    const thousands = Math.floor(quantity / 1000);
    const rest = quantity % 1000;
    let cap = s.smallCardCapPer1000Mdl * Math.ceil(quantity / 1000);
    if (thousands > 0 && rest > 0) {
      const restPrice = priceRun({ ...input, quantity: rest, finishing: null, sheetsFor: null }, false)!;
      cap = Math.min(cap, s.smallCardCapPer1000Mdl * thousands + restPrice.totalMdl);
    }
    // Corners and creases come on top of the 850.
    cap = roundUp(cap + finishing, s.roundingStepMdl);
    if (cap < totalMdl) {
      totalMdl = cap;
      capApplied = true;
    }
  }
  return {
    ...empty,
    priced: true,
    totalMdl,
    laminationMdl,
    creaseMdl,
    cornersMdl,
    capped: capApplied,
    twoSidesRateFallback: pricer.twoSidesRateFallback,
  };
}

/** The part of a price an order line keeps (`BusinessCardLineData.sheetPricing`). */
export function sheetLinePricingOf(p: SheetPrice): SheetLinePricing {
  return {
    ...p.sheet,
    laminationMdl: p.laminationMdl,
    creaseMdl: p.creaseMdl,
    cornersMdl: p.cornersMdl,
    ...(p.capped ? { capped: true as const } : {}),
    ...(p.exception ? { exception: { ...p.exception } } : {}),
  };
}

/** The biggest run that takes the same sheets, hence the same price («52 instead of 50») — unless the 850 per 1000 applied. */
export function fullLastSheetQuantity(sheet: Pick<SheetPriceSheet, "sheets" | "perSheet">): number {
  return sheet.sheets * sheet.perSheet;
}
