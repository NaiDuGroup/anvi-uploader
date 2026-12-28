import { describe, expect, it } from "vitest";
import { storedLinePriceStillApplies, type LineSpecSource } from "./lineSpecKey";

const paper = (paperType: string, color = "color", copies = 1): LineSpecSource => ({
  productType: "paper_print",
  files: [{ paperType, color, pageCount: 1, copies } as never],
});
const custom = (name: string, quantity: number): LineSpecSource => ({
  productType: "custom_item",
  files: [],
  customItemData: { name, quantity },
});
const lf = (w: number, h: number, quantity: number, material = "m1"): LineSpecSource => ({
  productType: "large_format_print",
  files: [],
  largeFormatLineData: { materialSnapshot: { id: material, name: "x" }, printWidthCm: w, printHeightCm: h, quantity, totalSellPrice: 999 },
});

describe("dealer edit: does the studio price still apply?", () => {
  it("per piece: kept while the spec is the same (a new quantity multiplies it)", () => {
    expect(storedLinePriceStillApplies(paper("A1", "color", 5), paper("A1", "color", 1), "unit")).toBe(true);
    expect(storedLinePriceStillApplies(custom("Подушка 40×40", 10), custom("Подушка 40×40", 5), "unit")).toBe(true);
  });

  it("per piece: dropped when the format, colour or item changes", () => {
    expect(storedLinePriceStillApplies(paper("A0"), paper("A1"), "unit")).toBe(false);
    expect(storedLinePriceStillApplies(paper("A1", "bw"), paper("A1"), "unit")).toBe(false);
    expect(storedLinePriceStillApplies(custom("Пуф большой", 10), custom("Подушка 40×40", 5), "unit")).toBe(false);
    expect(storedLinePriceStillApplies({ ...custom("x", 1), productType: "paper_print" }, custom("x", 1), "unit")).toBe(false);
  });

  it("line total: needs the same spec AND quantity; pricing figures never count", () => {
    expect(storedLinePriceStillApplies(lf(50, 70, 2), { ...lf(50, 70, 2), largeFormatLineData: { ...(lf(50, 70, 2).largeFormatLineData as object), totalSellPrice: 1 } }, "lineTotal")).toBe(true);
    expect(storedLinePriceStillApplies(lf(50, 70, 3), lf(50, 70, 2), "lineTotal")).toBe(false);
    expect(storedLinePriceStillApplies(lf(60, 70, 2), lf(50, 70, 2), "lineTotal")).toBe(false);
    expect(storedLinePriceStillApplies(lf(50, 70, 2, "m2"), lf(50, 70, 2), "lineTotal")).toBe(false);
  });

  it("banner finishing: the same choice in another key order is no change, another number of eyelets is", () => {
    const banner = (input: object) => ({ ...lf(200, 100, 1), largeFormatLineData: { ...(lf(200, 100, 1).largeFormatLineData as object), finishing: { input } } });
    const stored = banner({ eyelets: { count: 10, mode: "count" }, pockets: ["top"] });
    expect(storedLinePriceStillApplies(banner({ pockets: ["top"], eyelets: { mode: "count", count: 10 } }), stored, "lineTotal")).toBe(true);
    expect(storedLinePriceStillApplies(banner({ pockets: ["top"], eyelets: { mode: "count", count: 11 } }), stored, "lineTotal")).toBe(false);
    expect(storedLinePriceStillApplies(lf(200, 100, 1), stored, "lineTotal")).toBe(false);
  });
});
