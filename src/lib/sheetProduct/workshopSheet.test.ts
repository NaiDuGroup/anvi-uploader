import { describe, expect, it } from "vitest";
import { computeBusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import { toSheetLinePublicSummary } from "@/lib/businessCard/sheetLinePublicSummary";
import { BUSINESS_CARD_LAYOUT_ALGORITHM_VERSION, type BusinessCardLineData, type SheetPaperSnapshot } from "@/lib/businessCard/types";
import { buildPostcardLineData, POSTCARD_DEFAULTS, postcardPackSheetsOfLine, type PostcardOptions } from "@/lib/postcard/postcard";
import type { PostcardPackData } from "@/lib/postcard/postcardPack";
import { sheetLinePaperSheets, sheetLineTonerClicks } from "@/lib/stickerSheet/stickerSheet";
import { lineHistorySummary, type RawOrderLine } from "@/lib/workshopBoard/groupLines";
import { sheetLineGeometry } from "./lineSheetPrint";
import { priceSheetRun, sheetLinePricingOf } from "./sheetPrice";
import { defaultWorkshopSheet, effectiveSheetLine, hasSheetChoice, workshopSheetAfterEdit, workshopSheetFacts } from "./workshopSheet";

const paper: SheetPaperSnapshot = {
  id: "p105", name: "A4+ 105gr", gsm: 105, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 1, retailPricePerSheet: 10, dealerPricePerSheet: 7,
};
const textured: SheetPaperSnapshot = { ...paper, id: "gesso", name: "Tintoretto Gesso 300g", sheetWidthCm: 32, sheetHeightCm: 45, retailPricePerSheet: 36, dealerPricePerSheet: 30 };

/** A postcard as the order stores it: 8 × 13 × 200 two-sided goes on A3+, 10 a sheet. */
function postcard(o: { w?: number; h?: number; qty?: number; options?: Partial<PostcardOptions>; pack?: PostcardPackData; paper?: SheetPaperSnapshot } = {}): BusinessCardLineData {
  const built = buildPostcardLineData({
    paperSnapshot: o.paper ?? paper,
    avgPaperCostPerSheet: 0.5,
    presetId: "custom",
    trimWidthCm: o.w ?? 8,
    trimHeightCm: o.h ?? 13,
    sides: "two",
    quantity: o.qty ?? 200,
    options: { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false, ...o.options },
    customerType: "dealer",
    pack: o.pack ?? null,
  });
  if (!built.ok) throw new Error(built.code);
  return built.data;
}

/** A business card / flyer as `resolveSheetProductLine` stores it: laid out on A4+, the recommended sheet beside. */
function card(o: { w?: number; h?: number; qty?: number; pricing?: boolean; listPrice?: boolean; paper?: SheetPaperSnapshot } = {}): BusinessCardLineData {
  const [w, h, quantity] = [o.w ?? 8, o.h ?? 13, o.qty ?? 200];
  const paperSnapshot = o.paper ?? paper;
  const grid = computeBusinessCardSheetLayout({ sheetWidthCm: 22.5, sheetHeightCm: 32, cardWidthCm: w + 0.4, cardHeightCm: h + 0.4 });
  const sheetsUsed = Math.ceil(quantity / grid.cardsPerSheet);
  const price = priceSheetRun({ trimWidthCm: w, trimHeightCm: h, quantity, sides: "two", customerType: "dealer", paper: paperSnapshot, settings: POSTCARD_DEFAULTS })!;
  const { placements: _p, sheetWidthCm: _w, sheetHeightCm: _h, ...layout } = grid;
  void _p; void _w; void _h;
  return {
    paperSnapshot, cardWidthCm: w + 0.4, cardHeightCm: h + 0.4, presetId: "custom", cardTrimWidthCm: w, cardTrimHeightCm: h, bleedCm: 0.2,
    sides: "two", quantity, cardsPerSheet: grid.cardsPerSheet, sheetsUsed, customerType: "dealer",
    layout: { algorithmVersion: BUSINESS_CARD_LAYOUT_ALGORITHM_VERSION, ...layout },
    pricePerSheetMdl: price.totalMdl / sheetsUsed, pricePerCardMdl: price.totalMdl / quantity, totalSellPriceMdl: price.totalMdl,
    paperCostMdl: sheetsUsed * 0.5, avgPaperCostPerSheetSnapshot: 0.5, estimatedProfitMdl: price.totalMdl - sheetsUsed * 0.5,
    ...(o.pricing === false ? {} : { sheetPricing: { ...sheetLinePricingOf(price), ...(o.listPrice ? { listPrice: true as const } : {}) } }),
  };
}

/** Everything a consumer reads of the printed sheet. */
const printed = (type: string, data: BusinessCardLineData, sheet: string | null = null) => {
  const d = effectiveSheetLine(type, data, sheet);
  const g = sheetLineGeometry({ data: d });
  return {
    perSheet: d.cardsPerSheet, sheets: d.sheetsUsed, paper: sheetLinePaperSheets(d), toner: sheetLineTonerClicks(d),
    page: [g.layout.sheetWidthCm, g.layout.sheetHeightCm], onPage: g.layout.placements.length, printSheets: g.sheets, format: g.format,
  };
};
const ON_A3 = { perSheet: 10, sheets: 20, paper: 40, toner: 80, page: [32, 45], onPage: 10, printSheets: 20, format: "A3+" };
const ON_A4 = { perSheet: 4, sheets: 50, paper: 50, toner: 100, page: [22.5, 32], onPage: 4, printSheets: 50 };

describe("8 × 13 × 200 two-sided on both sheets", () => {
  it("postcard: A3+ by default, A4+ when switched; the sold amounts stay", () => {
    const data = postcard();
    expect(printed("postcard", data)).toEqual(ON_A3);
    expect(printed("postcard", data, "A4+")).toEqual({ ...ON_A4, format: "A4+" });
    const switched = effectiveSheetLine("postcard", data, "A4+");
    expect(switched.postcard).toMatchObject({ format: "A4+", sheetWidthCm: 22.5, sheetHeightCm: 32, paperSheetsUsed: 50 });
    for (const k of ["totalSellPriceMdl", "pricePerCardMdl", "pricePerSheetMdl", "sheetPricing", "quantity", "paperSnapshot"] as const) expect(switched[k]).toEqual(data[k]);
    expect(switched).toMatchObject({ paperCostMdl: 25, estimatedProfitMdl: 335 });
  });

  it.each(["business_card", "flyer"])("%s: stored on A4+, printed on the recommended A3+; A4+ when switched", (type) => {
    const data = card();
    expect(data).toMatchObject({ cardsPerSheet: 4, sheetsUsed: 50 });
    expect(printed(type, data)).toEqual(ON_A3);
    // On its own stored sheet the line is the stored one.
    expect(effectiveSheetLine(type, data, "A4+")).toBe(data);
    expect(printed(type, data, "A4+")).toEqual({ ...ON_A4, format: null });
    expect(effectiveSheetLine(type, data, null).totalSellPriceMdl).toBe(360);
  });

  it("what the board says: the sheet, the cheaper one and what the other would take", () => {
    for (const [type, data] of [["postcard", postcard()], ["flyer", card()]] as const) {
      expect(workshopSheetFacts(type, data, null, null)).toEqual({
        format: "A3+", perSheet: 10, sheets: 20, other: { format: "A4+", perSheet: 4, sheets: 50 }, cheaper: "A3+",
      });
      expect(workshopSheetFacts(type, data, "A4+", null)).toEqual({
        format: "A4+", perSheet: 4, sheets: 50, other: { format: "A3+", perSheet: 10, sheets: 20 }, cheaper: "A3+",
      });
    }
  });

  it("a run of whole A4+ sheets is never printed short on A3+", () => {
    for (const [w, h, qty] of [[9, 5, 108], [9, 5, 100], [10.5, 14.8, 52], [8, 13, 12]] as const) {
      const d = effectiveSheetLine("business_card", card({ w, h, qty }), "A3+");
      expect(d.cardsPerSheet * d.sheetsUsed).toBeGreaterThanOrEqual(qty);
      expect(d.quantity).toBe(qty);
    }
  });
});

describe("lines that stay as they are", () => {
  it("a business card / flyer from before the rule: A4+ until the switch, which then works", () => {
    const old = card({ pricing: false });
    expect(defaultWorkshopSheet("flyer", old)).toBe("A4+");
    expect(effectiveSheetLine("flyer", old, null)).toBe(old);
    // The cheaper sheet is still told, by today's rule and the line's own paper rate.
    expect(workshopSheetFacts("flyer", old, null, null)).toMatchObject({ format: "A4+", cheaper: "A3+" });
    expect(printed("flyer", old, "A3+")).toEqual(ON_A3);
  });

  it("an old postcard keeps its stored sheet", () => {
    const { sheetPricing: _s, ...old } = effectiveSheetLine("postcard", postcard(), "A4+");
    void _s;
    expect(effectiveSheetLine("postcard", old, null)).toBe(old);
    expect(workshopSheetFacts("postcard", old, null, null)).toMatchObject({ format: "A4+", cheaper: "A3+" });
  });

  it("a storefront line at a list price: A4+ by default", () => {
    const data = card({ listPrice: true });
    expect(defaultWorkshopSheet("business_card", data)).toBe("A4+");
    expect(printed("business_card", data, "A3+")).toEqual(ON_A3);
  });
});

describe("no choice, just the fact", () => {
  it.each([
    ["whole sheet", postcard({ qty: 7, options: { wholeSheet: true, format: "A3+" } }), { format: "A3+", perSheet: 1, sheets: 7, whole: true }],
    ["textured A3+-only paper", postcard({ paper: textured }), { format: "A3+", perSheet: 10, sheets: 20 }],
    ["fits only A3+", postcard({ w: 29.7, h: 42, qty: 3 }), { format: "A3+", perSheet: 1, sheets: 3 }],
  ] as const)("%s", (_name, data, want) => {
    expect(hasSheetChoice("postcard", data)).toBe(false);
    expect(workshopSheetFacts("postcard", data, "A4+", null)).toEqual(want);
    // A stray stored choice changes nothing.
    expect(effectiveSheetLine("postcard", data, "A4+")).toBe(data);
  });

  it("textured paper writes off its own A3+ sheets", () => {
    expect(printed("postcard", postcard({ paper: textured }))).toMatchObject({ sheets: 20, paper: 20, toner: 80 });
  });

  it("a paper not stocked as A4+, sticker sheets and other products", () => {
    expect(hasSheetChoice("flyer", card({ paper: { ...paper, sheetWidthCm: 21, sheetHeightCm: 29.7 } }))).toBe(false);
    const sticker = { ...card(), stickerSheet: { format: "A4+" } } as unknown as BusinessCardLineData;
    expect(workshopSheetFacts("sticker_sheet", sticker, null, null)).toBeNull();
    expect(effectiveSheetLine("sticker_sheet", sticker, "A3+")).toBe(sticker);
  });
});

describe("Purcell and «Пакет файлов»", () => {
  it("Purcell: both sheets counted by the marks rule, the cheaper by paper", () => {
    const f = workshopSheetFacts("postcard", postcard(), null, "purcell")!;
    const a3 = sheetLineGeometry({ data: effectiveSheetLine("postcard", postcard(), "A3+"), workshopCut: "purcell" });
    const a4 = sheetLineGeometry({ data: effectiveSheetLine("postcard", postcard(), "A4+"), workshopCut: "purcell" });
    expect(f).toMatchObject({ format: "A3+", perSheet: a3.layout.cardsPerSheet, sheets: a3.sheets });
    expect(f.other).toEqual({ format: "A4+", perSheet: a4.layout.cardsPerSheet, sheets: a4.sheets });
    expect([a3.cut!.plane, a4.cut!.plane]).toEqual([{ widthMm: 297, heightMm: 420 }, { widthMm: 210, heightMm: 297 }]);
    expect(f.cheaper).toBe(a3.sheets * 2 < a4.sheets ? "A3+" : "A4+");
  });

  it("Purcell: an A4 card does not fit the A4 cut plane → no switch", () => {
    expect(workshopSheetFacts("postcard", postcard({ w: 21, h: 29.7, qty: 5 }), "A3+", "purcell")).toEqual(expect.not.objectContaining({ other: expect.anything() }));
  });

  it("a pack: the plan is made anew for the sheet, every copy printed", () => {
    const pack: PostcardPackData = {
      separateSets: true,
      cards: ["a", "b"].flatMap((group) => Array.from({ length: 5 }, (_, i) => ({ front: `${group}${i}`, back: `${group}b`, copies: 4, group }))),
    };
    const data = postcard({ w: 5.5, h: 8, pack });
    for (const [sheet, perSheet] of [["A4+", 10], ["A3+", 25]] as const) {
      const d = effectiveSheetLine("postcard", data, sheet);
      expect(d.cardsPerSheet).toBe(perSheet);
      const plan = postcardPackSheetsOfLine(d);
      expect(plan.reduce((n, s) => n + s.count, 0)).toBe(d.sheetsUsed);
      expect(plan.reduce((n, s) => n + s.count * s.cells.filter((c) => c != null).length, 0)).toBe(40);
      expect(d.postcard!.pack).toEqual(pack);
    }
    expect(effectiveSheetLine("postcard", data, "A4+").sheetsUsed).toBe(4);
    expect(effectiveSheetLine("postcard", data, "A3+").sheetsUsed).toBe(2);
  });
});

describe("order edits, history, client views", () => {
  const prev = { productType: "flyer", data: card(), workshopSheet: "A4+" };
  it.each([
    ["the same run", card(), "A4+"],
    ["another run", card({ qty: 204 }), null],
    ["another size", card({ w: 9, h: 13 }), null],
    ["other sides", { ...card(), sides: "one" as const }, null],
    ["another paper", card({ paper: { ...paper, id: "p150" } }), null],
  ] as const)("%s", (_name, data, want) => {
    expect(workshopSheetAfterEdit(prev, { productType: "flyer", data })).toBe(want);
  });

  it("another product or nothing chosen → nothing to keep", () => {
    expect(workshopSheetAfterEdit(prev, { productType: "business_card", data: card() })).toBeNull();
    expect(workshopSheetAfterEdit({ ...prev, workshopSheet: null }, { productType: "flyer", data: card() })).toBeNull();
  });

  it("the sheet is not an option of the order: no «other options» in the edit history", () => {
    for (const [productType, data] of [["flyer", card()], ["postcard", postcard()]] as const) {
      const key = (workshopSheet: string) =>
        lineHistorySummary({ id: "l", productType, files: [], businessCardLineData: data, workshopSheet } as unknown as RawOrderLine)!.optionsKey;
      expect(key("A3+")).toBe(key("A4+"));
    }
  });

  it("staff see the printed sheets, clients nothing about sheets", () => {
    const staff = toSheetLinePublicSummary(card(), { production: true, printed: { productType: "flyer", workshopSheet: null } })!;
    expect(staff).toMatchObject({ sheetsUsed: 20, cardsPerSheet: 10, sheetFormat: "A3+", quantity: 200 });
    for (const data of [card(), postcard()]) {
      const client = toSheetLinePublicSummary(data, { production: false })!;
      expect(JSON.stringify(client)).not.toMatch(/A3\+|A4\+ ·|sheetsUsed|cardsPerSheet|sheetPricing|sheetFormat/);
      expect(client.postcardRu ?? "").not.toMatch(/A[34]\+/);
    }
  });
});
