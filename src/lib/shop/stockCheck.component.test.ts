import { describe, expect, it } from "vitest";
import type { PublicQuoteLineInput } from "@/lib/publicQuote/publicQuoteSchema";
import { findStockShortage, shopStockDemands } from "./stockCheck";

const pillow = (variantId: string, quantity: number) =>
  ({ kind: "sublimation", variantId, quantity }) as PublicQuoteLineInput;

describe("shop stock check of assembled items", () => {
  const components = new Map([
    ["satin", { variantId: "insert", quantity: 1 }],
    ["sequin", { variantId: "insert", quantity: 2 }],
  ]);

  it("two covers share one insert: the line that runs out of inserts is reported in pillows", () => {
    const demands = shopStockDemands([pillow("satin", 3), pillow("sequin", 2)], [], components);
    const stock = (insert: number) => new Map([["satin", 10], ["sequin", 10], ["insert", insert]]);
    expect(findStockShortage(demands, stock(7))).toBeNull();
    expect(findStockShortage(demands, stock(6))).toEqual({ index: 1, available: 1 });
    expect(findStockShortage(demands, stock(2))).toEqual({ index: 0, available: 2 });
  });

  it("items without a component ask only for themselves", () => {
    expect(shopStockDemands([pillow("jug", 2)], [], components)).toEqual([{ index: 0, variantId: "jug", quantity: 2 }]);
  });
});
