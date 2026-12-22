import { describe, expect, it } from "vitest";
import { artworkFitsTrim, artworkLacksBleed, exactBleedGeometry, missingBleedGeometry, placedSheetArtwork } from "./sheetArtworkPlacement";

const TRIM = { widthCm: 15, heightCm: 7 };

describe("missingBleedGeometry", () => {
  it("15 × 7 cm at 100 px/cm: canvas 15.4 × 7.4, the file shrunk by 660 / 700 and centred", () => {
    expect(missingBleedGeometry(1500, 700, TRIM, 0.2)).toEqual({
      widthPx: 1540,
      heightPx: 740,
      content: { left: 63, top: 40, width: 1414, height: 660 },
    });
  });

  it("a standing file for a lying card: the same numbers turned", () => {
    expect(missingBleedGeometry(700, 1500, TRIM, 0.2)).toEqual({
      widthPx: 740,
      heightPx: 1540,
      content: { left: 40, top: 63, width: 660, height: 1414 },
    });
  });

  it("the tighter axis clears one bleed on both sides of the cut", () => {
    const g = missingBleedGeometry(1063, 591, { widthCm: 9, heightCm: 5 }, 0.2)!;
    const bandX = (g.widthPx - 1063) / 2;
    const bandY = (g.heightPx - 591) / 2;
    expect(g.content.top).toBeGreaterThanOrEqual(2 * bandY - 1);
    expect(g.content.left).toBeGreaterThanOrEqual(2 * bandX - 1);
    // Even: the picture keeps its proportions.
    expect(g.content.width / g.content.height).toBeCloseTo(1063 / 591, 2);
  });

  it("null for a file that already carries the bleed, a square one, or no bleed at all", () => {
    expect(missingBleedGeometry(1540, 740, TRIM, 0.2)).toBeNull();
    expect(missingBleedGeometry(1000, 1000, { widthCm: 10, heightCm: 10 }, 0.2)).toBeNull();
    expect(missingBleedGeometry(1500, 700, TRIM, 0)).toBeNull();
    expect(artworkLacksBleed(1500, 700, TRIM, 0.2)).toBe(true);
  });
});

describe("exactBleedGeometry", () => {
  it("the file whole at the trim, the bleed around it, either way round", () => {
    expect(exactBleedGeometry(1500, 700, TRIM, 0.2, null)).toEqual({ widthPx: 1540, heightPx: 740, content: { left: 20, top: 20, width: 1500, height: 700 } });
    expect(exactBleedGeometry(700, 1500, TRIM, 0.2, null)).toEqual({ widthPx: 740, heightPx: 1540, content: { left: 20, top: 20, width: 700, height: 1500 } });
    expect(exactBleedGeometry(1540, 740, TRIM, 0.2, null)).toBeNull();
    expect(exactBleedGeometry(1500, 700, TRIM, 0, null)).toBeNull();
  });

  it("nearly square: the real size decides, without one the file is the trim", () => {
    const square = { widthCm: 12, heightCm: 12 };
    const mm = (n: number) => ({ widthMm: n, heightMm: n });
    expect(exactBleedGeometry(1465, 1465, square, 0.2, mm(124))).toBeNull();
    expect(exactBleedGeometry(1417, 1417, square, 0.2, mm(120))?.content.width).toBe(1417);
    expect(exactBleedGeometry(1465, 1465, square, 0.2, null)?.content.width).toBe(1465);
    expect(exactBleedGeometry(1465, 1465, square, 0.2, mm(500))?.content.width).toBe(1465);
  });

  it("only when asked: the sheet and its previews lay the file as ever without it", () => {
    const input = { placement: { widthCm: 15.4, heightCm: 7.4, rotated: false }, trim: TRIM, bleedCm: 0.2, artworkFit: "fill" as const, generatesMissingBleed: true };
    expect(placedSheetArtwork(1500, 700, input).bleed).toEqual(missingBleedGeometry(1500, 700, TRIM, 0.2));
    expect(placedSheetArtwork(1500, 700, { ...input, exactSize: { sizeMm: null } }).bleed).toEqual(exactBleedGeometry(1500, 700, TRIM, 0.2, null));
  });

  it("artworkFitsTrim: the trim or the trim with its bleed", () => {
    expect([[1500, 700], [1540, 740], [700, 1500], [1000, 1000]].map(([w, h]) => artworkFitsTrim(w!, h!, TRIM, 0.2))).toEqual([true, true, true, false]);
  });
});
