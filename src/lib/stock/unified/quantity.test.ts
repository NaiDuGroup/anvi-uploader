import { describe, expect, it } from "vitest";
import { StockUnit } from "./kinds";
import {
  formatQuantity,
  parseQuantityInput,
  quantityInputProblem,
  quantityProblem,
  readQuantity,
  sanitizeQuantityInput,
} from "./quantity";

describe("quantityProblem", () => {
  it("requires whole numbers for pieces and sheets", () => {
    expect(quantityProblem(3, StockUnit.Pieces)).toBeNull();
    expect(quantityProblem(1.5, StockUnit.Pieces)).toBe("must_be_whole");
    expect(quantityProblem(2.5, StockUnit.Sheets)).toBe("must_be_whole");
  });

  it("allows up to 3 decimals for m / ml / g", () => {
    expect(quantityProblem(1.25, StockUnit.Meters)).toBeNull();
    expect(quantityProblem(0.123, StockUnit.Milliliters)).toBeNull();
    expect(quantityProblem(0.1234, StockUnit.Grams)).toBe("too_many_decimals");
  });

  it("rejects zero unless allowed, negatives and non-numbers", () => {
    expect(quantityProblem(0, StockUnit.Pieces)).toBe("not_positive");
    expect(quantityProblem(0, StockUnit.Pieces, { allowZero: true })).toBeNull();
    expect(quantityProblem(-1, StockUnit.Meters)).toBe("negative");
    expect(quantityProblem(Number.NaN, StockUnit.Meters)).toBe("not_a_number");
    expect(quantityProblem(1e9, StockUnit.Pieces)).toBe("too_large");
  });
});

describe("quantity inputs", () => {
  it("keeps what was typed so the error can be shown (never drops a «.» or «-»)", () => {
    expect(sanitizeQuantityInput("1.5")).toBe("1.5");
    expect(sanitizeQuantityInput("1,5")).toBe("1.5");
    expect(sanitizeQuantityInput("-5")).toBe("-5");
    expect(sanitizeQuantityInput("12.5x")).toBe("12.5x");
    expect(sanitizeQuantityInput("1.2.3")).toBe("1.2.3");
    expect(sanitizeQuantityInput("20,00")).toBe("20.00");
    expect(sanitizeQuantityInput("1,23456")).toBe("1.23456");
    expect(sanitizeQuantityInput("1".repeat(40))).toHaveLength(20);
  });

  it("flags what is wrong with a typed field", () => {
    expect(quantityInputProblem("", StockUnit.Pieces)).toBeNull();
    expect(quantityInputProblem("12", StockUnit.Pieces)).toBeNull();
    expect(quantityInputProblem("1.5", StockUnit.Pieces)).toBe("must_be_whole");
    expect(quantityInputProblem("-5", StockUnit.Pieces)).toBe("negative");
    expect(quantityInputProblem("abc", StockUnit.Pieces)).toBe("not_a_number");
    expect(quantityInputProblem("0", StockUnit.Pieces)).toBe("not_positive");
    expect(quantityInputProblem("0", StockUnit.Pieces, { allowZero: true })).toBeNull();
    expect(quantityInputProblem("1.2345", StockUnit.Meters)).toBe("too_many_decimals");
  });

  it("parses with the unit rules", () => {
    expect(parseQuantityInput("12", StockUnit.Pieces)).toBe(12);
    expect(parseQuantityInput("1.5", StockUnit.Pieces)).toBeNull();
    expect(parseQuantityInput("1,5", StockUnit.Meters)).toBe(1.5);
    expect(parseQuantityInput("", StockUnit.Meters)).toBeNull();
    expect(parseQuantityInput("0", StockUnit.Pieces)).toBeNull();
    expect(parseQuantityInput("0", StockUnit.Pieces, { allowZero: true })).toBe(0);
  });

  it("never changes the magnitude of whole-piece counts", () => {
    for (const raw of ["20", "20,00", "20.0", " 20 ", "20,000", "20.000", "\u00a020\t"]) {
      expect(parseQuantityInput(raw, StockUnit.Pieces), raw).toBe(20);
      expect(parseQuantityInput(raw, StockUnit.Sheets), raw).toBe(20);
    }
    expect(parseQuantityInput("1 250", StockUnit.Pieces)).toBe(1250);
    expect(parseQuantityInput("1\u00a0250", StockUnit.Pieces)).toBe(1250);
  });

  it("rejects non-whole, negative and non-numeric text instead of stripping it", () => {
    expect(readQuantity("1.5", StockUnit.Pieces)).toEqual({ kind: "invalid", problem: "must_be_whole" });
    expect(readQuantity("1,5", StockUnit.Pieces)).toEqual({ kind: "invalid", problem: "must_be_whole" });
    expect(readQuantity("-5", StockUnit.Pieces)).toEqual({ kind: "invalid", problem: "negative" });
    expect(readQuantity("-1,5", StockUnit.Meters)).toEqual({ kind: "invalid", problem: "negative" });
    for (const raw of ["abc", "12a", "1.2.3", "1,2,3", "1e3", "0x10", "+5", "1 5", "12 34", "-", ".", ","]) {
      expect(readQuantity(raw, StockUnit.Pieces), raw).toEqual({ kind: "invalid", problem: "not_a_number" });
    }
    expect(readQuantity("   ", StockUnit.Pieces)).toEqual({ kind: "empty" });
    expect(readQuantity("123456789", StockUnit.Pieces)).toEqual({ kind: "invalid", problem: "too_large" });
  });

  it("reads fractional units with up to 3 decimals", () => {
    expect(parseQuantityInput("1,250", StockUnit.Meters)).toBe(1.25);
    expect(parseQuantityInput("1.250", StockUnit.Milliliters)).toBe(1.25);
    expect(parseQuantityInput("0,005", StockUnit.Grams)).toBe(0.005);
    expect(parseQuantityInput(".5", StockUnit.Meters)).toBe(0.5);
    expect(parseQuantityInput("12,", StockUnit.Meters)).toBe(12);
    expect(parseQuantityInput("1 250,5", StockUnit.Grams)).toBe(1250.5);
    expect(readQuantity("1,2345", StockUnit.Meters)).toEqual({ kind: "invalid", problem: "too_many_decimals" });
  });

  it("formats without float noise", () => {
    expect(formatQuantity(0.1 + 0.2)).toBe("0.3");
    expect(formatQuantity(5)).toBe("5");
  });
});
