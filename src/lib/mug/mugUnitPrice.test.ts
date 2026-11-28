import { describe, expect, it } from "vitest";
import {
  mugPickerPriceLabel,
  mugPriceTiers,
  mugTierListLabel,
  mugUnitPriceMdl,
  mugViewerPriceTiers,
} from "./mugUnitPrice";

/** The 180 ml mug: 1 → 120, 2 → 90, 10 → 70; dealer 60 at any quantity. */
const SMALL = {
  sellPrice: 120,
  dealerPrice: 60,
  priceTiers: [
    { minQty: 10, priceMdl: 70 },
    { minQty: 1, priceMdl: 120 },
    { minQty: 2, priceMdl: 90 },
  ],
};

/** A classic 330 ml mug: one price, no tiers. */
const PLAIN = { sellPrice: 100, dealerPrice: 80, priceTiers: null };

describe("mugUnitPriceMdl — tiered mug", () => {
  it("retail: the tier the line quantity reaches", () => {
    expect(mugUnitPriceMdl(SMALL, 1, "retail")).toBe(120);
    expect(mugUnitPriceMdl(SMALL, 2, "retail")).toBe(90);
    expect(mugUnitPriceMdl(SMALL, 9, "retail")).toBe(90);
    expect(mugUnitPriceMdl(SMALL, 10, "retail")).toBe(70);
    expect(mugUnitPriceMdl(SMALL, 500, "retail")).toBe(70);
    expect(mugUnitPriceMdl(SMALL, 0, "retail")).toBe(120);
  });

  it("dealer: dealer price when lower than the tier (60 at any quantity)", () => {
    for (const q of [1, 2, 10, 100]) expect(mugUnitPriceMdl(SMALL, q, "dealer")).toBe(60);
  });

  it("dealer: the tier when it is cheaper than the dealer price, or no dealer price", () => {
    expect(mugUnitPriceMdl({ ...SMALL, dealerPrice: 80 }, 1, "dealer")).toBe(80);
    expect(mugUnitPriceMdl({ ...SMALL, dealerPrice: 80 }, 10, "dealer")).toBe(70);
    expect(mugUnitPriceMdl({ ...SMALL, dealerPrice: null }, 2, "dealer")).toBe(90);
  });
});

describe("mugUnitPriceMdl — mug without tiers behaves as before", () => {
  it("retail: sellPrice at any quantity", () => {
    expect(mugUnitPriceMdl(PLAIN, 1, "retail")).toBe(100);
    expect(mugUnitPriceMdl(PLAIN, 50, "retail")).toBe(100);
    expect(mugUnitPriceMdl({ ...PLAIN, sellPrice: null }, 3, "retail")).toBeNull();
  });

  it("dealer: dealerPrice; without one null, or retail with dealerFallback", () => {
    expect(mugUnitPriceMdl(PLAIN, 3, "dealer")).toBe(80);
    // Even a dealer price above retail is kept (old rule).
    expect(mugUnitPriceMdl({ ...PLAIN, dealerPrice: 130 }, 3, "dealer")).toBe(130);
    expect(mugUnitPriceMdl({ ...PLAIN, dealerPrice: null }, 3, "dealer")).toBeNull();
    expect(mugUnitPriceMdl({ ...PLAIN, dealerPrice: null }, 3, "dealer", { dealerFallback: "retail" })).toBe(100);
  });

  it("ignores broken or unpriced tier JSON", () => {
    expect(mugPriceTiers("nope")).toEqual([]);
    expect(mugPriceTiers([{ minQty: 2, priceMdl: 90 }])).toEqual([]); // no 1-piece step
    expect(mugUnitPriceMdl({ ...PLAIN, priceTiers: [{ minQty: 1, priceMdl: 0 }] }, 5, "retail")).toBe(100);
  });
});

describe("viewer tiers and labels", () => {
  it("dealer tiers are capped by the dealer price and merged", () => {
    expect(mugViewerPriceTiers(SMALL, "retail")).toEqual([
      { minQty: 1, priceMdl: 120 },
      { minQty: 2, priceMdl: 90 },
      { minQty: 10, priceMdl: 70 },
    ]);
    expect(mugViewerPriceTiers(SMALL, "dealer")).toEqual([{ minQty: 1, priceMdl: 60 }]);
    expect(mugViewerPriceTiers(PLAIN, "retail")).toEqual([]);
  });

  it("pickers show «от 70» for a tiered mug, the one price otherwise", () => {
    const tiers = mugViewerPriceTiers(SMALL, "retail");
    expect(mugPickerPriceLabel({ sellPrice: 120, priceTiers: tiers }, "MDL", "ru")).toMatch(/^от 70/);
    expect(mugPickerPriceLabel({ sellPrice: 120, priceTiers: tiers }, "MDL", "ro")).toMatch(/^de la 70/);
    expect(mugPickerPriceLabel({ sellPrice: 60, priceTiers: [{ minQty: 1, priceMdl: 60 }] }, "MDL", "ru")).toMatch(/^60/);
    expect(mugPickerPriceLabel({ sellPrice: 100 }, "MDL", "ru")).toMatch(/^100/);
    expect(mugPickerPriceLabel({ sellPrice: null }, "MDL", "ru")).toBeNull();
    expect(mugTierListLabel(tiers, "MDL", "ru")).toMatch(/^от 1 — 120.*от 2 — 90.*от 10 — 70/);
    expect(mugTierListLabel([], "MDL", "ru")).toBeNull();
  });
});
