import { describe, expect, it } from "vitest";
import { editPriceFill } from "./editPriceFill";

describe("editPriceFill (edit mode price field)", () => {
  it("an empty price is filled from the lines once every line has a price", () => {
    expect(editPriceFill({ currentPrice: null, prevSubtotal: null, subtotal: 520, allLinesPriced: true })).toBe("fill");
    // The studio priced the last line: the sum changed, all lines priced.
    expect(editPriceFill({ currentPrice: null, prevSubtotal: 120, subtotal: 520, allLinesPriced: true })).toBe("fill");
  });

  it("stays empty while a line has no price, or without a line sum", () => {
    expect(editPriceFill({ currentPrice: null, prevSubtotal: null, subtotal: 120, allLinesPriced: false })).toBe("keep");
    expect(editPriceFill({ currentPrice: null, prevSubtotal: null, subtotal: 0, allLinesPriced: true })).toBe("keep");
  });

  it("a price equal to the old line sum follows the lines", () => {
    expect(editPriceFill({ currentPrice: 120, prevSubtotal: 120, subtotal: 150, allLinesPriced: true })).toBe("fill");
  });

  it("a price typed apart from the lines is never replaced", () => {
    expect(editPriceFill({ currentPrice: 999, prevSubtotal: 120, subtotal: 150, allLinesPriced: true })).toBe("keep");
    // First run after loading: the stored price stays.
    expect(editPriceFill({ currentPrice: 999, prevSubtotal: null, subtotal: 150, allLinesPriced: true })).toBe("keep");
  });

  describe("a dealer line loses its price (second side without a dealer surcharge)", () => {
    const change = { prevSubtotal: 500, subtotal: 100, allLinesPriced: false, prevAllLinesPriced: true, unpricedWaits: true };

    it("a price that was the line sum goes empty, never the sum of the other lines", () => {
      expect(editPriceFill({ ...change, currentPrice: 500 })).toBe("clear");
      // Pillows only: nothing is priced any more.
      expect(editPriceFill({ ...change, currentPrice: 400, prevSubtotal: 400, subtotal: 0 })).toBe("clear");
      // Still unpriced on the next change: nothing comes back by itself.
      expect(editPriceFill({ ...change, currentPrice: null, prevAllLinesPriced: false })).toBe("keep");
      // Second side off again: the sum returns.
      expect(editPriceFill({ ...change, currentPrice: null, subtotal: 500, allLinesPriced: true })).toBe("fill");
    });

    it("a price the staff typed stays", () => {
      expect(editPriceFill({ ...change, currentPrice: 500, priceTyped: true })).toBe("keep");
      expect(editPriceFill({ ...change, currentPrice: 450 })).toBe("keep");
      // Equal to the priced lines by chance: still not followed while a line waits.
      expect(editPriceFill({ ...change, currentPrice: 100, prevSubtotal: 100, subtotal: 150, prevAllLinesPriced: false })).toBe("keep");
    });

    it("retail orders keep following the lines as before", () => {
      expect(editPriceFill({ ...change, currentPrice: 500, unpricedWaits: false })).toBe("fill");
    });
  });
});
