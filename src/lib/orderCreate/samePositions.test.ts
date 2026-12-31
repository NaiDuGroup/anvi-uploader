import { describe, expect, it } from "vitest";
import { samePositions, type PositionLine } from "./samePositions";

type F = PositionLine["files"][number];
const f = (copies = 1, over: Partial<F> = {}): F => ({ copies, paperType: null, color: "color", pageCount: null, ...over });
const mug = (files: F[], variant = "v1"): PositionLine => ({ productType: "mug", stockVariantId: variant, files });
const lf = (files: F[], over: Record<string, unknown> = {}): PositionLine => ({
  productType: "large_format_print",
  files,
  largeFormatLineData: {
    materialSnapshot: { id: "m1", name: "ORACAL" },
    materialFamilyKey: "ORACAL MATT",
    printWidthCm: 30,
    printHeightCm: 40,
    quantity: files.reduce((s, x) => s + x.copies, 0),
    customerType: "dealer",
    calculatedLinearMeters: 1,
    materialCost: 1,
    materialSellPrice: 1,
    printSellPrice: 1,
    totalSellPrice: 100,
    estimatedProfit: 1,
    ...over,
  },
});
const custom = (name: string, quantity: number, files: F[] = [], comment?: string): PositionLine => ({
  productType: "custom_item",
  customItemData: { name, quantity, ...(comment ? { comment } : {}) },
  files,
});
const card = (over: Record<string, unknown> = {}, files: F[] = [f(), f()]): PositionLine => ({
  productType: "business_card",
  files,
  businessCardLineData: {
    paperSnapshot: { id: "p1", name: "350", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 1, retailPricePerSheet: 14, dealerPricePerSheet: 10 },
    cardWidthCm: 9.4,
    cardHeightCm: 5.4,
    cardTrimWidthCm: 9,
    cardTrimHeightCm: 5,
    sides: "two",
    quantity: 100,
    cardsPerSheet: 24,
    sheetsUsed: 5,
    customerType: "dealer",
    layout: { algorithmVersion: 1, columns: 3, rows: 8, cardsPerSheet: 24, rotated: false, gapCm: 0, marginXCm: 1, marginYCm: 1, slotWidthCm: 9.4, slotHeightCm: 5.4 },
    pricePerSheetMdl: 20,
    totalSellPriceMdl: 100,
    paperCostMdl: 5,
    avgPaperCostPerSheetSnapshot: 1,
    estimatedProfitMdl: 95,
    ...over,
  },
});

describe("samePositions: the price stays", () => {
  it("the same lines, in any order", () => {
    expect(samePositions([mug([f(2)]), lf([f(3)])], [lf([f(3)]), mug([f(2)])])).toBe(true);
    expect(samePositions([], [])).toBe(true);
  });

  it("one stored line of two files that comes back as a line per file", () => {
    expect(samePositions([mug([f(2)]), mug([f(3)])], [mug([f(2), f(3)])])).toBe(true);
    expect(samePositions([lf([f(1)]), lf([f(1)])], [lf([f(1), f(1)])])).toBe(true);
  });

  it("a large-format line of one file: its pieces are the quantity, not the copies of the file", () => {
    expect(samePositions([lf([f(4)])], [lf([f(1)], { quantity: 4 })])).toBe(true);
    expect(samePositions([lf([f(4)])], [lf([f(1)], { quantity: 3 })])).toBe(false);
  });

  it("«Другое изделие»: its artwork comes later, is replaced or removed", () => {
    expect(samePositions([custom("Подушка", 1, [f()])], [custom("Подушка", 1)])).toBe(true);
    expect(samePositions([custom("Подушка", 1)], [custom("Подушка", 1, [f(), f()])])).toBe(true);
    expect(samePositions([custom("Подушка", 1, [f()], "50×50 ")], [custom("Подушка", 1, [], "50×50")])).toBe(true);
  });

  it("the black outline of a contour cut costs nothing", () => {
    const cut = (outline: boolean) => lf([f()], { contourCut: { enabled: true, shape: "rounded", radiusMm: 3, outline } });
    expect(samePositions([cut(true)], [cut(false)])).toBe(true);
  });

  it("catalog prices, costs and the tier of the stored line do not matter", () => {
    expect(samePositions([lf([f(1)])], [lf([f(1)], { totalSellPrice: 5, materialCost: 9, customerType: "retail" })])).toBe(true);
    expect(samePositions([card()], [card({ customerType: "retail", totalSellPriceMdl: 7, pricePerSheetMdl: 1 })])).toBe(true);
  });
});

describe("samePositions: priced anew", () => {
  it.each<[string, PositionLine[], PositionLine[]]>([
    ["a line added", [mug([f()]), mug([f()])], [mug([f()])]],
    ["a line removed", [mug([f()])], [mug([f()]), custom("Подушка", 1)]],
    ["copies", [mug([f(3)])], [mug([f(2)])]],
    ["the same total in other copies", [mug([f(1)]), mug([f(3)])], [mug([f(2)]), mug([f(2)])]],
    ["another mug", [mug([f()], "v2")], [mug([f()])]],
    ["another product", [{ productType: "pen", stockVariantId: "v1", files: [f()] }], [mug([f()])]],
    ["size", [lf([f()], { printWidthCm: 31 })], [lf([f()])]],
    ["material", [lf([f()], { materialFamilyKey: "BANNER" })], [lf([f()])]],
    ["name of «Другое изделие»", [custom("Плед", 1)], [custom("Подушка", 1)]],
    ["pieces of «Другое изделие»", [custom("Подушка", 2)], [custom("Подушка", 1)]],
    ["its comment, where the size is", [custom("Подушка", 1, [], "150×200 см")], [custom("Подушка", 1, [], "50×50")]],
    [
      "corner radius of a contour cut",
      [lf([f()], { contourCut: { enabled: true, shape: "rounded", radiusMm: 1, outline: false } })],
      [lf([f()], { contourCut: { enabled: true, shape: "rounded", radiusMm: 25, outline: false } })],
    ],
    ["contour cut taken off", [lf([f()])], [lf([f()], { contourCut: { enabled: true, shape: "rect", outline: false } })]],
    [
      "lamination of a flyer",
      [{ ...card(), productType: "flyer" }],
      [{ ...card({ flyerLamination: { finish: "gloss", perSheetMdl: 15, laminationMdl: 75 } }), productType: "flyer" }],
    ],
    ["run of the cards", [card({ quantity: 200 })], [card()]],
    ["paper of the cards", [card({ paperSnapshot: { id: "p2", name: "300", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 1, retailPricePerSheet: 1, dealerPricePerSheet: 1 } })], [card()]],
    ["one of two equal card lines changed", [card(), card({ quantity: 200 })], [card(), card()]],
    ["the back of the cards dropped", [card({}, [f()])], [card()]],
    ["paper size of a print", [{ productType: "paper_print", files: [f(1, { paperType: "A3" })] }], [{ productType: "paper_print", files: [f(1, { paperType: "A4" })] }]],
    ["pages of a print", [{ productType: "paper_print", files: [f(1, { pageCount: 5 })] }], [{ productType: "paper_print", files: [f(1, { pageCount: 2 })] }]],
  ])("%s", (_name, next, prev) => {
    expect(samePositions(next, prev)).toBe(false);
  });

  it("the second side of a notebook", () => {
    const nb = (files: F[]): PositionLine => ({ productType: "notebook", stockVariantId: "n1", files });
    const two = [f(5, { paperType: "notebook:front" }), f(5, { paperType: "notebook:back" })];
    expect(samePositions([nb(two)], [nb([...two].reverse())])).toBe(true);
    expect(samePositions([nb(two)], [nb([f(5)])])).toBe(false);
    expect(samePositions([nb([f(5, { paperType: "notebook_layout" })])], [nb([f(5)])])).toBe(true);
  });

  it("sheet data that cannot be read is priced anew", () => {
    expect(samePositions([card()], [{ productType: "business_card", files: [f(), f()], businessCardLineData: null }])).toBe(false);
  });
});
