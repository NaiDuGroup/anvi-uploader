import { describe, expect, it } from "vitest";
import { effectivePaperCostPerSheet, isBusinessCardPackRun, sheetLineMoney } from "./businessCardLinePricing";

const PAPER = { costPerSheet: 3 };

describe("sheetLineMoney", () => {
  it("averages the total per sheet and per piece, costs the paper once for both sides", () => {
    expect(
      sheetLineMoney({ totalSellPriceMdl: 120, quantity: 100, sheetsUsed: 9, paper: PAPER, avgPaperCostPerSheet: 2 }),
    ).toEqual({
      pricePerSheetMdl: 13.33,
      pricePerCardMdl: 1.2,
      totalSellPriceMdl: 120,
      paperCostMdl: 18,
      avgPaperCostPerSheetSnapshot: 2,
      estimatedProfitMdl: 102,
    });
  });

  it("an unpriced line stays at 0 per sheet, which every reader takes for «no price»", () => {
    expect(
      sheetLineMoney({ totalSellPriceMdl: 0, quantity: 100, sheetsUsed: 9, paper: PAPER, avgPaperCostPerSheet: null }),
    ).toMatchObject({ pricePerSheetMdl: 0, pricePerCardMdl: 0, paperCostMdl: 27 });
  });
});

describe("effectivePaperCostPerSheet", () => {
  it("prefers the weighted average, falls back to the catalog hint without receipts", () => {
    expect(effectivePaperCostPerSheet(PAPER, 2.5)).toBe(2.5);
    expect(effectivePaperCostPerSheet(PAPER, null)).toBe(3);
    expect(effectivePaperCostPerSheet(PAPER, 0)).toBe(3);
  });
});

describe("isBusinessCardPackRun", () => {
  it("only retail business cards take the shop's packs as they are", () => {
    expect(isBusinessCardPackRun("business_card", "retail", 100)).toBe(true);
    expect(isBusinessCardPackRun("business_card", "retail", 150)).toBe(false);
    expect(isBusinessCardPackRun("business_card", "dealer", 100)).toBe(false);
    expect(isBusinessCardPackRun("flyer", "retail", 100)).toBe(false);
  });
});
