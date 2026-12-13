import { describe, expect, it } from "vitest";
import { walkInThermosPrice } from "./walkInPrice";

describe("walk-in thermos price", () => {
  it("is the card's price times the pieces, or its run-size price", () => {
    expect(walkInThermosPrice({ price: 220 }, 3)).toEqual({ unitPrice: 220, total: 660 });
    expect(walkInThermosPrice({ price: 220, tiers: [{ minQty: 1, maxQty: 9, price: 220 }, { minQty: 10, maxQty: null, price: 200 }] }, 10)).toEqual({ unitPrice: 200, total: 2000 });
    expect(walkInThermosPrice({ price: null }, 1)).toBeNull();
  });
});
