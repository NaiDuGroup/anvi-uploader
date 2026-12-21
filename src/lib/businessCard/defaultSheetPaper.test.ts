import { describe, expect, it } from "vitest";
import { defaultSheetPaperId, sheetPaperAfterTypeChange, sheetPaperGsm } from "./defaultSheetPaper";

const a4 = (id: string, name: string, gsm: number | null = null) => ({ id, name, gsm, sheetWidthCm: 22.5, sheetHeightCm: 32 });
const PAPERS = [
  a4("105", "A4+ 105gr"),
  a4("150", "A4+ 150gr", 150),
  a4("300", "A4+ 300gr"),
  a4("350", "A4+ 350gr"),
  { id: "textured", name: "Tintoretto Gesso 300g", gsm: 300, sheetWidthCm: 32, sheetHeightCm: 45 },
];

describe("paper a new line starts with", () => {
  it("business cards 350 g, postcards 300 g, flyers the first of the list", () => {
    expect(defaultSheetPaperId("business_card", PAPERS)).toBe("350");
    expect(defaultSheetPaperId("postcard", PAPERS)).toBe("300");
    expect(defaultSheetPaperId("flyer", PAPERS)).toBe("105");
    expect(defaultSheetPaperId("paper_print", PAPERS)).toBe("105");
  });

  it("without that weight: the nearest one, the heavier of two; without weights: the first; no paper: none", () => {
    expect(defaultSheetPaperId("business_card", PAPERS.slice(0, 3))).toBe("300");
    expect(defaultSheetPaperId("postcard", [a4("250", "A4+ 250gr"), a4("350", "A4+ 350gr")])).toBe("350");
    expect(defaultSheetPaperId("postcard", [a4("x", "Mat"), a4("y", "Glossy")])).toBe("x");
    // Textured A3+-only paper is never picked by itself.
    expect(defaultSheetPaperId("postcard", PAPERS.slice(4))).toBeNull();
    expect(defaultSheetPaperId("business_card", [])).toBeNull();
  });

  it("reads the weight from the field or the name", () => {
    expect(sheetPaperGsm(a4("a", "A4+ 350gr"))).toBe(350);
    expect(sheetPaperGsm(a4("a", "A4+ 350gr", 340))).toBe(340);
    expect(sheetPaperGsm(a4("a", "Картон 300 г/м²"))).toBe(300);
    expect(sheetPaperGsm(a4("a", "A4+"))).toBeNull();
  });
});

describe("changing the product type of a row", () => {
  const after = (from: string, paperId: string | null, to: string) => sheetPaperAfterTypeChange({ productType: from, paperId }, to, PAPERS);

  it("a paper the row only started with gives way to the usual one", () => {
    expect(after("paper_print", "105", "business_card")).toBe("350");
    expect(after("paper_print", null, "postcard")).toBe("300");
    expect(after("business_card", "350", "postcard")).toBe("300");
    expect(after("postcard", "300", "flyer")).toBe("105");
  });

  it("a paper picked by hand stays", () => {
    expect(after("flyer", "150", "business_card")).toBe("150");
    expect(after("business_card", "300", "postcard")).toBe("300");
    expect(after("postcard", "350", "flyer")).toBe("350");
  });
});
