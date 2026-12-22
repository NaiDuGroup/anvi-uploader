import { describe, expect, it } from "vitest";
import {
  applyLfSizePresetOverride,
  findMatchingLfSizePreset,
  lfLineMayMatchSizePreset,
  lfSizePresetIdForPricing,
  lfSizePresetsApplyTo,
  selectLfSizePresetPriceMdl,
} from "./lfPresetPricing";

describe("selectLfSizePresetPriceMdl", () => {
  it("returns retail price for retail customers", () => {
    expect(
      selectLfSizePresetPriceMdl({ retailPriceMdl: 310, dealerPriceMdl: 230 }, "retail"),
    ).toBe(310);
  });
  it("returns dealer price for dealer customers", () => {
    expect(
      selectLfSizePresetPriceMdl({ retailPriceMdl: 310, dealerPriceMdl: 230 }, "dealer"),
    ).toBe(230);
  });
});

describe("applyLfSizePresetOverride", () => {
  const basePricing = {
    calculatedLinearMeters: 0.4,
    materialCost: 17,
    materialSellPrice: 38,
    printSellPrice: 0,
    totalSellPrice: 38,
    estimatedProfit: 21,
  };

  it("replaces total with preset × quantity (single piece)", () => {
    const out = applyLfSizePresetOverride({
      pricing: basePricing,
      presetPriceMdl: 310,
      quantity: 1,
    });
    expect(out.totalSellPrice).toBe(310);
    expect(out.materialSellPrice).toBe(310);
    expect(out.printSellPrice).toBe(0);
  });

  it("multiplies preset price by quantity", () => {
    const out = applyLfSizePresetOverride({
      pricing: basePricing,
      presetPriceMdl: 310,
      quantity: 3,
    });
    expect(out.totalSellPrice).toBe(930);
    expect(out.materialSellPrice).toBe(930);
  });

  it("keeps materialCost untouched (COGS for profit)", () => {
    const out = applyLfSizePresetOverride({
      pricing: basePricing,
      presetPriceMdl: 310,
      quantity: 2,
    });
    expect(out.materialCost).toBe(17);
    expect(out.calculatedLinearMeters).toBe(0.4);
  });

  it("subtracts ink COGS from profit when provided", () => {
    const out = applyLfSizePresetOverride({
      pricing: basePricing,
      presetPriceMdl: 310,
      quantity: 1,
      inkCostMdl: 12,
    });
    /** 310 sell − 17 material − 12 ink = 281. */
    expect(out.estimatedProfit).toBe(281);
  });

  it("never adds ink markup to printSellPrice (preset wins)", () => {
    const pricingWithInk = {
      ...basePricing,
      printSellPrice: 50,
      totalSellPrice: 88,
    };
    const out = applyLfSizePresetOverride({
      pricing: pricingWithInk,
      presetPriceMdl: 200,
      quantity: 1,
    });
    expect(out.printSellPrice).toBe(0);
    expect(out.totalSellPrice).toBe(200);
  });

  it("clamps negative quantity to 0 (defensive)", () => {
    const out = applyLfSizePresetOverride({
      pricing: basePricing,
      presetPriceMdl: 310,
      quantity: -5,
    });
    expect(out.totalSellPrice).toBe(0);
    expect(out.materialSellPrice).toBe(0);
  });

  it("clamps negative preset price to 0", () => {
    const out = applyLfSizePresetOverride({
      pricing: basePricing,
      presetPriceMdl: -100,
      quantity: 2,
    });
    expect(out.totalSellPrice).toBe(0);
  });

  it("rounds preset price to integer MDL", () => {
    const out = applyLfSizePresetOverride({
      pricing: basePricing,
      presetPriceMdl: 309.7,
      quantity: 1,
    });
    expect(out.totalSellPrice).toBe(310);
  });
});

describe("findMatchingLfSizePreset («прайс главнее»)", () => {
  const presets = [
    { id: "a", widthCm: 25, heightCm: 38, retailPriceMdl: 40, dealerPriceMdl: 30, isActive: true },
    { id: "b", widthCm: 30, heightCm: 42, retailPriceMdl: 90, dealerPriceMdl: 70, isActive: true },
    { id: "c", widthCm: 50, heightCm: 70, retailPriceMdl: 160, dealerPriceMdl: 0, isActive: true },
    { id: "d", widthCm: 60, heightCm: 80, retailPriceMdl: 220, dealerPriceMdl: 180, isActive: false },
  ];
  it("matches the exact size in either orientation", () => {
    expect(findMatchingLfSizePreset(presets, 30, 42)?.id).toBe("b");
    expect(findMatchingLfSizePreset(presets, 42, 30)?.id).toBe("b");
    expect(findMatchingLfSizePreset(presets, 30, 42, "retail")?.id).toBe("b");
  });
  it("never matches for a dealer (billed per metre)", () => {
    expect(findMatchingLfSizePreset(presets, 30, 42, "dealer")).toBeNull();
    expect(findMatchingLfSizePreset(presets, 25, 38, "dealer")).toBeNull();
  });
  it("tolerates 0.05 cm, not more", () => {
    expect(findMatchingLfSizePreset(presets, 30.05, 41.95)?.id).toBe("b");
    expect(findMatchingLfSizePreset(presets, 30, 42.1)).toBeNull();
    expect(findMatchingLfSizePreset(presets, 30, 43)).toBeNull();
    expect(findMatchingLfSizePreset(presets, 29, 42)).toBeNull();
  });
  it("skips inactive presets and presets without a price for the tier", () => {
    expect(findMatchingLfSizePreset(presets, 60, 80)).toBeNull();
    expect(findMatchingLfSizePreset(presets, 50, 70, "retail")?.id).toBe("c");
    expect(findMatchingLfSizePreset(presets, 50, 70, "dealer")).toBeNull();
  });
  it("lfSizePresetIdForPricing: the picked id for retail, none for a dealer", () => {
    expect(lfSizePresetIdForPricing({ customerType: "retail", lfSizePresetId: "b" })).toBe("b");
    expect(lfSizePresetIdForPricing({ customerType: "dealer", lfSizePresetId: "b" })).toBeNull();
    expect(lfSizePresetIdForPricing({ customerType: "retail" })).toBeNull();
    expect(lfSizePresetsApplyTo("retail")).toBe(true);
    expect(lfSizePresetsApplyTo("dealer")).toBe(false);
  });
  it("prefers the same orientation over a turned duplicate", () => {
    const both = [
      { id: "turned", widthCm: 42, heightCm: 30 },
      { id: "same", widthCm: 30, heightCm: 42 },
    ];
    expect(findMatchingLfSizePreset(both, 30, 42)?.id).toBe("same");
    expect(findMatchingLfSizePreset(both, 42, 30)?.id).toBe("turned");
  });
  it("ignores invalid sizes", () => {
    expect(findMatchingLfSizePreset(presets, Number.NaN, 42)).toBeNull();
    expect(findMatchingLfSizePreset(presets, 0, 42)).toBeNull();
  });
});

describe("lfLineMayMatchSizePreset", () => {
  it("only one concrete material, no contour cut, no roll-up set", () => {
    expect(lfLineMayMatchSizePreset({ largeFormatMaterialId: "m" })).toBe(true);
    expect(lfLineMayMatchSizePreset({ materialFamilyKey: "ORACAL MATT" })).toBe(false);
    expect(lfLineMayMatchSizePreset({ largeFormatMaterialId: "m", contourCut: { enabled: true } })).toBe(false);
    expect(lfLineMayMatchSizePreset({ largeFormatMaterialId: "m", lfKit: "rollup_80x200" })).toBe(false);
  });
});
