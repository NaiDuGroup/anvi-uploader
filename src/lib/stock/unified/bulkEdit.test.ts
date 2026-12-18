import { describe, expect, it } from "vitest";
import {
  adjustPrice,
  buildCsv,
  countsFromCsv,
  markupPercent,
  parseCsv,
  stockBulkPriceSchema,
  stocktakeImport,
  stocktakeTarget,
} from "./bulkEdit";

describe("stocktakeTarget", () => {
  it("sets the counted quantity when nothing moved meanwhile", () => {
    expect(stocktakeTarget(10, 7, 10)).toBe(7);
  });
  it("keeps sales made after the count", () => {
    // counted 7 while the book said 10; 2 sold since then (book now 8) → 5 on the shelf
    expect(stocktakeTarget(8, 7, 10)).toBe(5);
  });
  it("never goes below zero", () => {
    expect(stocktakeTarget(0, 0, 3)).toBe(0);
  });
  it("rounds fractional units", () => {
    expect(stocktakeTarget(12.3456, 10.1, 12.3456)).toBe(10.1);
  });
});

describe("prices", () => {
  it("markup over cost", () => {
    expect(markupPercent(150, 100)).toBe(50);
    expect(markupPercent(150, null)).toBeNull();
    expect(markupPercent(null, 100)).toBeNull();
  });
  it("percent change rounds to whole lei or a step", () => {
    expect(adjustPrice(99, 10)).toBe(109);
    expect(adjustPrice(99, 10, 5)).toBe(110);
    expect(adjustPrice(100, -100)).toBe(0);
  });
  it("rejects an update with no fields", () => {
    const id = "6f1c2b8e-1f1a-4c1d-9a3e-0a0b0c0d0e0f";
    expect(stockBulkPriceSchema.safeParse({ updates: [{ variantId: id }] }).success).toBe(false);
    expect(stockBulkPriceSchema.safeParse({ updates: [{ variantId: id, dealerPrice: null }] }).success).toBe(true);
  });
});

describe("csv", () => {
  it("round-trips quotes, separators and Cyrillic", () => {
    const text = buildCsv([
      ["Артикул", "Название", "Факт"],
      ["MUG-1", 'Кружка "белая"; 330', 5],
    ]);
    expect(text.startsWith("﻿")).toBe(true);
    expect(parseCsv(text)).toEqual([
      ["Артикул", "Название", "Факт"],
      ["MUG-1", 'Кружка "белая"; 330', "5"],
    ]);
  });
  it("reads comma-separated files and finds the columns by header", () => {
    const rows = parseCsv("SKU,Name,Counted\nA-1,x,3\nA-2,y,\n");
    const counts = countsFromCsv(rows, { sku: ["артикул", "sku"], counted: ["факт", "counted"] });
    expect(counts).toEqual(new Map([["A-1", "3"]]));
  });
  it("returns null when the columns are missing", () => {
    expect(countsFromCsv([["a", "b"]], { sku: ["sku"], counted: ["counted"] })).toBeNull();
  });
});

describe("stocktakeImport", () => {
  const rows = [
    { variantId: "v-pcs", sku: "MUG-1", unit: "pcs" },
    { variantId: "v-sheet", sku: "PAPER-A4", unit: "sheet" },
    { variantId: "v-m", sku: "ROLL-1", unit: "m" },
    { variantId: "v-g", sku: "INK-1", unit: "g" },
  ];

  it("reads Excel numbers without changing their size", () => {
    const res = stocktakeImport(
      new Map([
        ["mug-1", "20,00"],
        ["PAPER-A4", "20,000"],
        ["ROLL-1", "1,250"],
        ["INK-1", "0"],
      ]),
      rows,
    );
    expect(res.counts).toEqual([
      { variantId: "v-pcs", text: "20" },
      { variantId: "v-sheet", text: "20" },
      { variantId: "v-m", text: "1.25" },
      { variantId: "v-g", text: "0" },
    ]);
    expect(res.rejected).toEqual([]);
    expect(res.unknownSkus).toEqual([]);
  });

  it("lists wrong counts instead of loading a guessed number", () => {
    const res = stocktakeImport(
      new Map([
        ["MUG-1", "1.5"],
        ["PAPER-A4", "-5"],
        ["ROLL-1", "abc"],
        ["INK-1", "1,2345"],
        ["NOPE", "3"],
      ]),
      rows,
    );
    expect(res.counts).toEqual([]);
    expect(res.unknownSkus).toEqual(["NOPE"]);
    expect(res.rejected).toEqual([
      { sku: "MUG-1", text: "1.5", problem: "must_be_whole" },
      { sku: "PAPER-A4", text: "-5", problem: "negative" },
      { sku: "ROLL-1", text: "abc", problem: "not_a_number" },
      { sku: "INK-1", text: "1,2345", problem: "too_many_decimals" },
    ]);
  });

  it("works on a real «;» sheet from Excel", () => {
    const found = countsFromCsv(parseCsv("\ufeffАртикул;Название;Факт\r\nMUG-1;Кружка;20,00\r\nROLL-1;Рулон;1,250\r\n"), {
      sku: ["артикул"],
      counted: ["факт"],
    })!;
    expect(stocktakeImport(found, rows).counts).toEqual([
      { variantId: "v-pcs", text: "20" },
      { variantId: "v-m", text: "1.25" },
    ]);
  });
});
