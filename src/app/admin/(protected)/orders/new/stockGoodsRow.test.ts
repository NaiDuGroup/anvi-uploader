import { describe, expect, it } from "vitest";
import type { StockGoodsJson } from "@/lib/stockItem/stockItemCatalog";
import { savedGoodsHeld, stockGoodsLeft, stockGoodsLineInput, stockGoodsUnitPriceMdl } from "./stockGoodsRow";

const data = (quantity: number) => ({ names: { ru: "К", ro: "C", en: "B" }, variantLabel: null, sku: "S", quantity });
const line = (id: string, stockVariantId: string, quantity: number, productType = "stock_item") => ({
  id,
  productType,
  stockVariantId,
  stockItemData: data(quantity),
});

describe("«Товар со склада» rows", () => {
  it("line input: goods required, comment trimmed", () => {
    expect(stockGoodsLineInput({ variantId: "v", comment: "  " })).toEqual({ variantId: "v" });
    expect(stockGoodsLineInput({ variantId: "v", comment: " a " })).toEqual({ variantId: "v", comment: "a" });
    expect(() => stockGoodsLineInput(null)).toThrow("stock_item_variant_required");
  });

  it("price of one piece by price type; none on the card = empty", () => {
    const item = { priceTiers: [{ minQty: 1, priceMdl: 12 }, { minQty: 50, priceMdl: 9 }], dealerPriceMdl: 8 } as StockGoodsJson;
    expect(stockGoodsUnitPriceMdl(item, "retail")).toBe(12);
    expect(stockGoodsUnitPriceMdl(item, "dealer")).toBe(8);
    expect(stockGoodsUnitPriceMdl({ ...item, priceTiers: [], dealerPriceMdl: null }, "retail")).toBeNull();
    expect(stockGoodsUnitPriceMdl(undefined, "retail")).toBeNull();
  });

  it("an edit counts what the saved order holds, not what it waits for", () => {
    const lines = [line("a", "v", 34), line("b", "v", 6), line("c", "w", 2), line("m", "v", 9, "mug")];
    expect([...savedGoodsHeld(lines, {})]).toEqual([["v", 40], ["w", 2]]);
    const wait = { needsProcurement: true, procurementMeta: { kind: "stock_variant", variantId: "v", orderLineId: "b" } };
    expect([...savedGoodsHeld(lines, wait)]).toEqual([["v", 34], ["w", 2]]);
  });

  it("left = shelf + held − the other rows", () => {
    const rows = [
      { id: "1", variantId: "v", quantity: 30 },
      { id: "2", variantId: "v", quantity: 5 },
      { id: "3", variantId: "w", quantity: 7 },
    ];
    expect(stockGoodsLeft("1", "v", 16, new Map([["v", 34]]), rows)).toBe(45);
    expect(stockGoodsLeft("2", "v", 16, new Map(), rows)).toBe(0);
  });
});
