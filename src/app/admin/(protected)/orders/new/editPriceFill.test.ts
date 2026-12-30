import { describe, expect, it } from "vitest";
import { editPriceFill, trackEditPrice, type EditPriceTrack } from "./editPriceFill";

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

describe("the price through several changes of the lines (as the wizard's effect runs them)", () => {
  type Step =
    | number
    /** `sum` with an unpriced line, `waits` = «Без цены» rules. */
    | { sum: number; unpriced?: boolean; waits?: boolean }
    /** The staff type in the price field. */
    | { typed: string };

  /** Loads an order with `price`, applies the steps; the price field after each one. */
  function run(price: string, steps: readonly Step[]): string[] {
    let field = price;
    let auto = price;
    let track: EditPriceTrack | null = null;
    return steps.map((step) => {
      if (typeof step === "object" && "typed" in step) {
        field = step.typed;
        return field;
      }
      const { sum, unpriced = false, waits = false } = typeof step === "number" ? { sum: step } : step;
      const now = { subtotal: sum, allLinesPriced: !unpriced, unpricedWaits: waits };
      const before: EditPriceTrack | null = track;
      const next = trackEditPrice(before, now);
      track = next.track;
      if (!next.changed) return field;
      const action = editPriceFill({
        currentPrice: field === "" ? null : Number(field),
        prevSubtotal: before?.base ?? null,
        prevAllLinesPriced: before?.allLinesPriced ?? null,
        priceTyped: field !== auto,
        ...now,
      });
      if (action !== "keep") field = auto = action === "clear" ? "" : sum.toFixed(2);
      return field;
    });
  }

  it("#12559: rows deleted one by one, then new ones → the price of the new lines, not 150", () => {
    expect(run("750.00", [750, 600, 450, 300, 150, 0, 284])).toEqual([
      "750.00",
      "600.00",
      "450.00",
      "300.00",
      "150.00",
      // No lines: the price is not erased.
      "150.00",
      "284.00",
    ]);
  });

  it("all rows deleted at once, then new ones", () => {
    expect(run("750.00", [750, 0, 284])).toEqual(["750.00", "750.00", "284.00"]);
    // Back and forth, and a new row that costs nothing until it is filled in.
    expect(run("750.00", [750, 0, 0, 284, 0, 750]).at(-1)).toBe("750.00");
  });

  it("a price set apart from the lines stays, before and after the sum was 0", () => {
    expect(run("999.00", [750, 0, 284]).at(-1)).toBe("999.00");
    expect(run("750.00", [750, { typed: "700" }, 0, 284]).at(-1)).toBe("700");
    expect(run("750.00", [750, 0, { typed: "300" }, 284, 500]).at(-1)).toBe("300");
  });

  it("an order without a price is filled after the sum was 0; one of 0 lei follows its lines", () => {
    expect(run("", [{ sum: 0, unpriced: true }, 0, 284]).at(-1)).toBe("284.00");
    expect(run("0.00", [0, 284]).at(-1)).toBe("284.00");
  });

  describe("«Без цены» rules", () => {
    const waiting = (sum: number): Step => ({ sum, unpriced: true, waits: true });

    it("deleted rows, then a line the studio prices: the old sum goes empty, the new price fills it", () => {
      expect(run("500.00", [500, 0, waiting(0), { sum: 600, waits: true }])).toEqual(["500.00", "500.00", "", "600.00"]);
    });

    it("the old amount typed while a line waits is the staff's price: the line's price does not replace it", () => {
      expect(run("400.00", [{ sum: 400, waits: true }, waiting(0), { typed: "400" }, { sum: 500, waits: true }])).toEqual([
        "400.00",
        "",
        "400",
        "400",
      ]);
    });
  });
});
