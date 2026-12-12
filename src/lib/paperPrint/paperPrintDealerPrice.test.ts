import { describe, expect, it } from "vitest";
import { paperPrintDealerLineTotalMdl, pickPaperPrintDealerPaper } from "./paperPrintDealerPrice";

const paper = { dealerPricePerSheet: 7 };
const f = (copies: number, paperType: string, color = "color", pageCount?: number) => ({ copies, paperType, color, pageCount });

describe("paperPrintDealerLineTotalMdl", () => {
  it("pools the pieces of one format across the files of a line", () => {
    // Two A6 files ×1 → 2 pieces → one sheet side.
    expect(paperPrintDealerLineTotalMdl([f(1, "A6"), f(1, "A6")], paper)).toBe(7);
    // Three A5 files ×1 → ceil(3/2) = 2 sides.
    expect(paperPrintDealerLineTotalMdl([f(1, "A5"), f(1, "A5"), f(1, "A5")], paper)).toBe(14);
    // Formats are pooled apart: A6 ×1 + A5 ×1 → 1 + 1 sides.
    expect(paperPrintDealerLineTotalMdl([f(1, "A6"), f(1, "A5")], paper)).toBe(14);
  });

  it("counts every page of every copy", () => {
    expect(paperPrintDealerLineTotalMdl([f(2, "A4", "color", 3)], paper)).toBe(42);
  });

  it("null when a file is not covered (B&W, A3, custom) or no paper", () => {
    expect(paperPrintDealerLineTotalMdl([f(1, "A6"), f(1, "A6", "bw")], paper)).toBeNull();
    expect(paperPrintDealerLineTotalMdl([f(1, "A3")], paper)).toBeNull();
    expect(paperPrintDealerLineTotalMdl([f(1, "other:10x15")], paper)).toBeNull();
    expect(paperPrintDealerLineTotalMdl([f(1, "A4")], null)).toBeNull();
  });
});

describe("pickPaperPrintDealerPaper", () => {
  const p = (name: string, gsm: number | null, dealer: number, w = 22.5, h = 32, isActive = true) => ({
    id: name, name, gsm, sheetWidthCm: w, sheetHeightCm: h, dealerPricePerSheet: dealer, isActive, sortOrder: 0,
  });
  it("the lightest active regular paper with a dealer price", () => {
    expect(pickPaperPrintDealerPaper([p("A4+ 300gr", null, 8), p("A4+ 105gr", null, 7), p("A4+ 90gr", 90, 0)])?.name).toBe("A4+ 105gr");
    expect(pickPaperPrintDealerPaper([p("Tintoretto 300g", 300, 36, 32, 45), p("A3+ самоклейка", null, 24, 32, 45)])).toBeNull();
  });
});
