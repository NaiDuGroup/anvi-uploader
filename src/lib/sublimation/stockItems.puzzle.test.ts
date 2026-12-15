import { describe, expect, it } from "vitest";
import { sublimationStockItemsFromStockItems, type SublimationStockItemRow } from "./stockItems";

const category = { code: "puzzles", nameRo: "Puzzle", nameRu: "Пазлы", nameEn: "Puzzles", sortOrder: 31, isActive: true, printMethods: ["sublimation"] };
const row = (sku: string, attributes: unknown): SublimationStockItemRow =>
  ({
    id: sku,
    sku,
    nameRo: sku,
    nameRu: sku,
    nameEn: sku,
    sortOrder: 0,
    isActive: true,
    attributes,
    category,
    variants: [{ id: `${sku}-v`, sku: `${sku}-v`, label: null, options: {}, isActive: true, sortOrder: 0, stockQuantity: 1, avgCost: null, purchaseCost: null, sellPrice: 220, dealerPrice: null, priceTiers: null }],
  }) as unknown as SublimationStockItemRow;

describe("puzzle cards in the order menus", () => {
  it("a puzzle without a print size (old migration card) is never offered", () => {
    const items = sublimationStockItemsFromStockItems([
      row("PUZZLE", {}),
      row("PUZZLE-PROMO-A3-300", { printWidthCm: 29.6, printHeightCm: 41.1, blankWidthCm: 29, blankHeightCm: 40.5, bleedMm: 3 }),
    ]);
    expect(items.map((i) => i.sku)).toEqual(["PUZZLE-PROMO-A3-300-v"]);
    expect(items[0]).toMatchObject({ dealerPriceRequired: true, puzzle: { sheet: "a3" } });
  });
});
