import { describe, expect, it } from "vitest";
import { averageCostAfterImport, priceBelowSuggested, roundSalePrice, suggestSalePrices } from "./salePrice";

describe("import sale prices", () => {
  it("cost × 4 retail, × 2.5 dealer, whole lei rounded up", () => {
    expect(suggestSalePrices(8.33)).toEqual({ retail: 34, dealer: 21 });
    expect(suggestSalePrices(10)).toEqual({ retail: 40, dealer: 25 });
    expect(suggestSalePrices(0.29)).toEqual({ retail: 2, dealer: 1 });
    expect(suggestSalePrices(null)).toBeNull();
    expect(suggestSalePrices(0)).toBeNull();
    expect(roundSalePrice(25.0000001)).toBe(25);
  });

  it("projects the average cost before posting, reads it after", () => {
    expect(averageCostAfterImport({ posted: false, stockQuantity: 10, currentUnitCostMdl: 10, importQuantity: 30, importUnitCostMdl: 20 })).toBe(17.5);
    expect(averageCostAfterImport({ posted: false, stockQuantity: 0, currentUnitCostMdl: 10, importQuantity: 5, importUnitCostMdl: 20 })).toBe(20);
    expect(averageCostAfterImport({ posted: true, stockQuantity: 40, currentUnitCostMdl: 17.5, importQuantity: 30, importUnitCostMdl: 20 })).toBe(17.5);
  });

  it("flags a set price below the suggestion; tiers skip the retail check", () => {
    const s = { retail: 40, dealer: 25 };
    expect(priceBelowSuggested({ sellPrice: 39, dealerPrice: 30, hasPriceTiers: false }, s)).toBe(true);
    expect(priceBelowSuggested({ sellPrice: 40, dealerPrice: 25, hasPriceTiers: false }, s)).toBe(false);
    expect(priceBelowSuggested({ sellPrice: 10, dealerPrice: 25, hasPriceTiers: true }, s)).toBe(false);
    expect(priceBelowSuggested({ sellPrice: null, dealerPrice: null, hasPriceTiers: false }, s)).toBe(false);
  });
});
