import { describe, expect, it } from "vitest";
import {
  buildPostcardLineData,
  parsePostcardSettings,
  parsePriceExceptions,
  POSTCARD_DEFAULTS,
  PRICE_EXCEPTION_DEFAULTS,
  type PostcardOptions,
  type PostcardSettings,
  type PriceException,
} from "@/lib/postcard/postcard";
import { keepStoredSheetLinePricing } from "@/lib/businessCard/keepStoredSheetLinePricing";
import type { SheetPaperSnapshot } from "@/lib/businessCard/types";
import { priceExceptionSchema } from "@/lib/validations";
import { priceSheetRun, sheetLinePricingOf, sheetPriceException, type SheetPriceInput } from "./sheetPrice";

/**
 * «Исключения из формулы» (owner 2026-12-21): invitations and menus 10 / 25 lei
 * a piece instead of the sheet formula; the formula stays for everything else.
 */

const HEAVY = { retailPricePerSheet: 12, dealerPricePerSheet: 8 };
const TEXTURED = {
  name: "Tintoretto Gesso 300g",
  sheetWidthCm: 32,
  sheetHeightCm: 45,
  retailPricePerSheet: 36,
  dealerPricePerSheet: 30,
  retailPriceTwoSidesPerSheet: 42,
  dealerPriceTwoSidesPerSheet: null,
};
const A5 = [14.8, 21] as const;

const run = (quantity: number, more: Partial<SheetPriceInput> = {}) =>
  priceSheetRun({
    trimWidthCm: A5[0],
    trimHeightCm: A5[1],
    quantity,
    sides: "one",
    customerType: "retail",
    paper: HEAVY,
    settings: POSTCARD_DEFAULTS,
    priceItem: "invitation",
    ...more,
  })!;

const withRows = (rows: readonly PriceException[]): PostcardSettings => ({ ...POSTCARD_DEFAULTS, priceExceptions: rows });

describe("the exception price", () => {
  it("50 invitations: 500 one side, 1250 both sides; no cuts, no rounding to 5", () => {
    const one = run(50);
    expect(one.totalMdl).toBe(500);
    expect(one.exception).toEqual({ item: "invitation", perPieceMdl: 10 });
    expect(one.sheet).toMatchObject({ printMdl: 500, cutMdl: 0 });
    expect(run(50, { sides: "two" }).totalMdl).toBe(1250);
    expect(run(7).totalMdl).toBe(70);
    expect(run(3, { sides: "two" }).totalMdl).toBe(75);
  });

  it("menus too; any other purpose and no item: the formula", () => {
    expect(run(50, { priceItem: "menu" }).totalMdl).toBe(500);
    expect(run(50, { priceItem: "postcard" }).exception).toBeNull();
    expect(run(50, { priceItem: "postcard" }).totalMdl).toBe(run(50, { priceItem: null }).totalMdl);
    // 300 g A5 × 50: 25 A4+ × 12 + 2 cuts → 305.
    expect(run(50, { priceItem: null }).totalMdl).toBe(305);
  });

  it("one piece: the line minimum (30 retail)", () => {
    expect(run(1).totalMdl).toBe(30);
    expect(run(2).totalMdl).toBe(30);
    expect(run(3).totalMdl).toBe(30);
    expect(run(4).totalMdl).toBe(40);
  });

  it("lamination by the price list's pouch per piece (as the shop sold them); creasing and corners as the formula", () => {
    // 50 A5: matte 20 a piece = 1000 → 500 + 1000; gloss 10 a piece → 1000.
    const matte = run(50, { finishing: { lamination: "matte" } });
    expect(matte.laminationMdl).toBe(1000);
    expect(matte.totalMdl).toBe(1500);
    expect(run(50, { finishing: { lamination: "gloss" } }).totalMdl).toBe(1000);
    // The smallest pouch the piece fits, either way round: A6 5 / 10, 12 × 17 → A5, A4, A3.
    expect(run(50, { trimWidthCm: 10.5, trimHeightCm: 14.8, finishing: { lamination: "gloss" } }).laminationMdl).toBe(250);
    expect(run(50, { trimWidthCm: 14.8, trimHeightCm: 10.5, finishing: { lamination: "matte" } }).laminationMdl).toBe(500);
    expect(run(10, { trimWidthCm: 12, trimHeightCm: 17, finishing: { lamination: "gloss" } }).laminationMdl).toBe(100);
    expect(run(10, { trimWidthCm: 21, trimHeightCm: 29.7, finishing: { lamination: "matte" } }).laminationMdl).toBe(250);
    expect(run(10, { trimWidthCm: 42, trimHeightCm: 29.7, finishing: { lamination: "matte" } }).laminationMdl).toBe(350);
    // Larger than the A3 pouch and laminated: no exception, the formula.
    const big = run(10, { trimWidthCm: 30, trimHeightCm: 42, finishing: { lamination: "matte" } });
    expect(big.exception).toBeNull();
    expect(big.totalMdl).toBe(run(10, { trimWidthCm: 30, trimHeightCm: 42, finishing: { lamination: "matte" }, priceItem: null }).totalMdl);
    expect(run(10, { trimWidthCm: 30, trimHeightCm: 42 }).totalMdl).toBe(100);
    // Crease 1 lei a line a piece (at least 20), corners 0.5 a piece; nothing rounded.
    expect(run(30, { finishing: { creaseLines: 1 } }).totalMdl).toBe(330);
    expect(run(5, { finishing: { creaseLines: 1 } }).totalMdl).toBe(70);
    expect(run(31, { finishing: { roundedCorners: true } }).totalMdl).toBe(325.5);
  });

  it("the sheet is still the formula's (the workshop prints by sheets)", () => {
    const ex = run(50);
    const formula = run(50, { priceItem: null });
    expect(ex.sheet).toMatchObject({ format: formula.sheet.format, sheets: formula.sheet.sheets, perSheet: formula.sheet.perSheet });
    expect(sheetLinePricingOf(ex)).toMatchObject({ exception: { item: "invitation", perPieceMdl: 10 }, sheets: 25 });
    expect(sheetLinePricingOf(formula).exception).toBeUndefined();
  });

  it("the 850 per 1000 does not apply: 1000 invitations 9 × 5 = 10 000", () => {
    expect(run(1000, { trimWidthCm: 9, trimHeightCm: 5 }).totalMdl).toBe(10000);
    expect(run(1000, { trimWidthCm: 9, trimHeightCm: 5 }).capped).toBe(false);
  });

  it("a paper without a rate is still priced by the exception", () => {
    expect(run(50, { paper: { retailPricePerSheet: 0, dealerPricePerSheet: 0 } })).toMatchObject({ priced: true, totalMdl: 500 });
  });
});

describe("dealers", () => {
  it("no dealer price: dealers keep the formula", () => {
    const d = run(50, { customerType: "dealer" });
    expect(d.exception).toBeNull();
    expect(d.totalMdl).toBe(run(50, { customerType: "dealer", priceItem: null }).totalMdl);
  });

  it("with a dealer price: the exception, the dealer minimum 20", () => {
    const settings = withRows([{ item: "invitation", retailOneMdl: 10, retailTwoMdl: 25, dealerOneMdl: 7, dealerTwoMdl: 18 }]);
    expect(run(50, { customerType: "dealer", settings }).totalMdl).toBe(350);
    expect(run(50, { customerType: "dealer", sides: "two", settings }).totalMdl).toBe(900);
    expect(run(1, { customerType: "dealer", settings }).totalMdl).toBe(20);
    // No dealer pouch rate: the same 20 a piece for A5 matte.
    expect(run(50, { customerType: "dealer", settings, finishing: { lamination: "matte" } }).totalMdl).toBe(1350);
  });

  it("a dealer price for one side only: two sides stay on the formula", () => {
    const settings = withRows([{ item: "menu", retailOneMdl: 10, retailTwoMdl: 25, dealerOneMdl: 6, dealerTwoMdl: null }]);
    const at = { trimWidthCm: 14.8, trimHeightCm: 21, paper: HEAVY, settings, customerType: "dealer" as const, priceItem: "menu" };
    expect(sheetPriceException({ ...at, sides: "one" })).toEqual({ item: "menu", perPieceMdl: 6 });
    expect(sheetPriceException({ ...at, sides: "two" })).toBeNull();
  });
});

describe("where exceptions do not apply", () => {
  it("whole sheets: the formula", () => {
    const whole = run(10, { wholeSheet: "A4+" });
    expect(whole.exception).toBeNull();
    expect(whole.totalMdl).toBe(120);
  });

  it("A3+-only textured paper: the formula (18 / 41 on request)", () => {
    const tex = run(50, { paper: TEXTURED });
    expect(tex.exception).toBeNull();
    expect(tex.totalMdl).toBe(run(50, { paper: TEXTURED, priceItem: null }).totalMdl);
  });

  it("an empty list in the settings: everything on the formula", () => {
    expect(run(50, { settings: withRows([]) }).totalMdl).toBe(305);
  });
});

describe("settings", () => {
  it("missing: the code fallback 10 / 25 for invitations and menus, dealers on the formula", () => {
    expect(PRICE_EXCEPTION_DEFAULTS).toEqual([
      { item: "invitation", retailOneMdl: 10, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null },
      { item: "menu", retailOneMdl: 10, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null },
    ]);
    expect(parsePostcardSettings(null).priceExceptions).toEqual(PRICE_EXCEPTION_DEFAULTS);
    expect(parsePostcardSettings({}).priceExceptions).toEqual(PRICE_EXCEPTION_DEFAULTS);
    expect(parsePostcardSettings({ priceExceptions: "x" }).priceExceptions).toEqual(PRICE_EXCEPTION_DEFAULTS);
    expect(parsePostcardSettings({ priceExceptions: [] }).priceExceptions).toEqual([]);
  });

  it("a changed price is read: 12 a piece", () => {
    const settings = parsePostcardSettings({
      priceExceptions: [{ item: "invitation", retailOneMdl: 12, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null }],
    });
    expect(run(50, { settings }).totalMdl).toBe(600);
    // Menus are not in that list any more: the formula.
    expect(run(50, { settings, priceItem: "menu" }).totalMdl).toBe(305);
  });

  it("parse drops negatives, zeros, garbage, unknown items and repeats", () => {
    const good = { item: "invitation", retailOneMdl: 10.5, retailTwoMdl: 25, dealerOneMdl: 7, dealerTwoMdl: null };
    expect(
      parsePriceExceptions([
        good,
        { ...good, item: "menu", retailOneMdl: -1 },
        { ...good, item: "menu", retailTwoMdl: 0 },
        { ...good, item: "menu", dealerOneMdl: -3 },
        { ...good, item: "menu", retailOneMdl: "10" },
        { ...good, item: "menu", retailOneMdl: Number.NaN },
        { ...good, item: "poster" },
        { ...good, retailOneMdl: 99 },
        null,
        "menu",
        [1, 2],
      ]),
    ).toEqual([good]);
    expect(parsePriceExceptions([{ item: "diploma", retailOneMdl: 20, retailTwoMdl: 40 }])).toEqual([
      { item: "diploma", retailOneMdl: 20, retailTwoMdl: 40, dealerOneMdl: null, dealerTwoMdl: null },
    ]);
  });

  it("the save schema refuses negatives, zeros, text and unknown items", () => {
    const good = { item: "menu", retailOneMdl: 10, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null };
    expect(priceExceptionSchema.safeParse(good).success).toBe(true);
    expect(priceExceptionSchema.safeParse({ ...good, retailOneMdl: -10 }).success).toBe(false);
    expect(priceExceptionSchema.safeParse({ ...good, retailTwoMdl: 0 }).success).toBe(false);
    expect(priceExceptionSchema.safeParse({ ...good, dealerOneMdl: "7" }).success).toBe(false);
    expect(priceExceptionSchema.safeParse({ ...good, item: "poster" }).success).toBe(false);
    expect(priceExceptionSchema.safeParse({ ...good, extra: 1 }).success).toBe(false);
  });
});

describe("postcard lines and edits", () => {
  const paper: SheetPaperSnapshot = {
    id: "p300", name: "A4+ 300gr", gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 0.6, retailPricePerSheet: 12, dealerPricePerSheet: 8,
  };
  const opts = (o: Partial<PostcardOptions> = {}): PostcardOptions => ({
    purpose: "invitation", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false, ...o,
  });
  const line = (o: Partial<PostcardOptions> = {}, settings: PostcardSettings = POSTCARD_DEFAULTS, quantity = 50) => {
    const built = buildPostcardLineData({
      paperSnapshot: paper, avgPaperCostPerSheet: 0.6, presetId: "pc_a5", trimWidthCm: 14.8, trimHeightCm: 21,
      sides: "one", quantity, options: opts(o), customerType: "retail", settings,
    });
    if (!built.ok) throw new Error(built.code);
    return built.data;
  };

  it("the stored line says it was priced by the exception; sheets and paper as the formula lays them out", () => {
    const d = line();
    expect(d.totalSellPriceMdl).toBe(500);
    expect(d.pricePerCardMdl).toBe(10);
    expect(d.sheetPricing?.exception).toEqual({ item: "invitation", perPieceMdl: 10 });
    expect(d.sheetsUsed).toBe(25);
    expect(d.paperCostMdl).toBe(15);
    expect(line({ purpose: "menu" }).totalSellPriceMdl).toBe(500);
  });

  it("an unchanged line keeps its price after the setting changed (10 → 12); a change re-prices", () => {
    const sold = line();
    const twelve = withRows([{ item: "invitation", retailOneMdl: 12, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null }]);
    expect(keepStoredSheetLinePricing(line({}, twelve), sold).totalSellPriceMdl).toBe(500);
    expect(keepStoredSheetLinePricing(line({}, twelve, 60), sold).totalSellPriceMdl).toBe(720);
    // Removed from the settings: the unchanged line keeps 500 all the same.
    expect(keepStoredSheetLinePricing(line({}, withRows([])), sold).totalSellPriceMdl).toBe(500);
  });

  it("another purpose re-prices when one side of it is an exception", () => {
    const sold = line();
    expect(keepStoredSheetLinePricing(line({ purpose: "postcard" }), sold).totalSellPriceMdl).toBe(305);
    expect(keepStoredSheetLinePricing(line({ purpose: "menu" }), sold).totalSellPriceMdl).toBe(500);
    expect(keepStoredSheetLinePricing(line({ purpose: "menu" }), sold).postcard?.purpose).toBe("menu");
    const postcard = { ...line({ purpose: "postcard" }), totalSellPriceMdl: 999 };
    expect(keepStoredSheetLinePricing(line({ purpose: "invitation" }), postcard).totalSellPriceMdl).toBe(500);
    expect(keepStoredSheetLinePricing(line({ purpose: "voucher" }), postcard).totalSellPriceMdl).toBe(999);
  });
});
