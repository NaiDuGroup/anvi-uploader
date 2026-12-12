import { describe, expect, it } from "vitest";
import { paperPrintDealerLineTotalMdl, paperPrintDealerPooledLineTotalsMdl, pickPaperPrintDealerPaper } from "./paperPrintDealerPrice";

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

describe("paperPrintDealerPooledLineTotalsMdl (order level: one file per line)", () => {
  it("two A6 lines ×1 share one printed side: 7 split 3.5 + 3.5, not 7 + 7", () => {
    expect(paperPrintDealerPooledLineTotalsMdl([[f(1, "A6")], [f(1, "A6")]], paper)).toEqual([3.5, 3.5]);
  });

  it("splits by pieces, bani, the remainder on the last line; totals add up", () => {
    // A6: 1 + 2 = 3 pieces → 1 side = 7 → 2.33 + 4.67.
    const t = paperPrintDealerPooledLineTotalsMdl([[f(1, "A6")], [f(2, "A6")]], paper);
    expect(t).toEqual([2.33, 4.67]);
    expect((t[0] ?? 0) + (t[1] ?? 0)).toBeCloseTo(7, 5);
  });

  it("formats pool apart; uncovered and non-pooled lines stay null", () => {
    expect(
      paperPrintDealerPooledLineTotalsMdl([[f(1, "A6")], [f(1, "A5")], [f(1, "A6", "bw")], null, [f(1, "A6")]], paper),
    ).toEqual([3.5, 7, null, null, 3.5]);
  });
});
