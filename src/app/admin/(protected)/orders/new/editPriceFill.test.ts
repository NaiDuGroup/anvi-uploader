import { describe, expect, it } from "vitest";
import { editPriceFill } from "./editPriceFill";

describe("editPriceFill (edit mode price field)", () => {
  it("an empty price is filled from the lines once every line has a price", () => {
    expect(editPriceFill({ currentPrice: null, prevSubtotal: null, subtotal: 520, allLinesPriced: true })).toBe(true);
    // The studio priced the last line: the sum changed, all lines priced.
    expect(editPriceFill({ currentPrice: null, prevSubtotal: 120, subtotal: 520, allLinesPriced: true })).toBe(true);
  });

  it("stays empty while a line has no price, or without a line sum", () => {
    expect(editPriceFill({ currentPrice: null, prevSubtotal: null, subtotal: 120, allLinesPriced: false })).toBe(false);
    expect(editPriceFill({ currentPrice: null, prevSubtotal: null, subtotal: 0, allLinesPriced: true })).toBe(false);
  });

  it("a price equal to the old line sum follows the lines", () => {
    expect(editPriceFill({ currentPrice: 120, prevSubtotal: 120, subtotal: 150, allLinesPriced: true })).toBe(true);
  });

  it("a price typed apart from the lines is never replaced", () => {
    expect(editPriceFill({ currentPrice: 999, prevSubtotal: 120, subtotal: 150, allLinesPriced: true })).toBe(false);
    // First run after loading: the stored price stays.
    expect(editPriceFill({ currentPrice: 999, prevSubtotal: null, subtotal: 150, allLinesPriced: true })).toBe(false);
  });
});
