import { describe, expect, it } from "vitest";
import { PUZZLES } from "../../../scripts/seed-puzzles";
import { cmToPx } from "@/lib/printDimensions";
import { checkExactArtwork } from "./puzzleArtwork";
import {
  flatSheetCardSpec,
  flatSheetProfile,
  printFileSizeCm,
  type SizeCm,
} from "@/lib/sublimation/flatSheet";
import { computeFlatSheetLayout } from "@/lib/sublimation/flatSheetLayout";
import { sublimationStockLinePrice } from "@/lib/sublimation/sublimationLineCalc";
import type { SublimationLineFacts, WorkshopBoardFile, WorkshopBoardLine, WorkshopBoardSection } from "@/lib/workshopBoard/types";
import { puzzlesDict } from "@/lib/i18n/puzzles";
import {
  PUZZLE_SHEET_DPI,
  puzzleBatchFromSection,
  puzzleLineTiles,
  puzzleSheetCapacity,
  puzzleSheetCounts,
  puzzleSheetGeometry,
  sectionHasPuzzles,
  splitPuzzleTilesIntoSheets,
} from "./puzzleBatch";

const PROMO: SizeCm = { widthCm: 29.6, heightCm: 41.1 };
const OLD_A3: SizeCm = { widthCm: 43, heightCm: 31 };
const A4: SizeCm = { widthCm: 30.7, heightCm: 22 };
const MAGNET: SizeCm = { widthCm: 19.5, heightCm: 28.5 };
const MAGNET_A3: SizeCm = { widthCm: 28.7, heightCm: 31.7 };
const HEART: SizeCm = { widthCm: 24.6, heightCm: 20.6 };

describe("puzzle sizes", () => {
  it("print file = blank + bleed on every side, for the six formats of the seed", () => {
    const files = PUZZLES.map((p) => printFileSizeCm({ widthCm: p.blankWidthCm, heightCm: p.blankHeightCm }, p.bleedMm));
    expect(files).toEqual([PROMO, OLD_A3, A4, MAGNET, MAGNET_A3, HEART]);
  });

  it("card attributes: blank, bleed and sheet (A3 when not set or unknown)", () => {
    expect(flatSheetCardSpec({ blankWidthCm: 29, blankHeightCm: 40.5, bleedMm: 3, sheetFormat: "a3plus" })).toEqual({
      blank: { widthCm: 29, heightCm: 40.5 },
      bleedMm: 3,
      sheet: "a3plus",
    });
    expect(flatSheetCardSpec({ bleedMm: 0, sheetFormat: "a2" })).toEqual({ blank: null, bleedMm: 0, sheet: "a3" });
    expect(flatSheetCardSpec(null)).toEqual({ blank: null, bleedMm: null, sheet: "a3" });
  });

  it("profiles: puzzles exact size and dealer price required, pillows unchanged", () => {
    expect(flatSheetProfile("puzzles")).toMatchObject({ kind: "puzzle", sizing: "exact", dealerPriceRequired: true });
    expect(flatSheetProfile("pillows")).toMatchObject({ kind: "pillow", sizing: "artwork", dealerPriceRequired: false });
    expect(flatSheetProfile("mugs")).toBeNull();
  });

  it("the order shows both sizes", () => {
    const ru = puzzlesDict("ru");
    expect(ru.sizes("29 × 40,5 см", "29,6 × 41,1 см")).toBe("пазл 29 × 40,5 см, файл 29,6 × 41,1 см");
    expect(ru.sizes(null, "43 × 31 см")).toBe("файл 43 × 31 см");
  });
});

describe("artwork proportions and resolution", () => {
  const px = (cm: SizeCm, dpi: number) => ({ width: Math.round((cm.widthCm / 2.54) * dpi), height: Math.round((cm.heightCm / 2.54) * dpi) });

  it("a file of the print-file proportions at 300 dpi is fine, either way round", () => {
    expect(checkExactArtwork(px(PROMO, 300), PROMO)).toMatchObject({ ratioOff: false, lowRes: false, turned: false, dpi: 300 });
    const lying = checkExactArtwork(px({ widthCm: 41.1, heightCm: 29.6 }, 300), PROMO)!;
    expect(lying).toMatchObject({ ratioOff: false, turned: true, lowRes: false });
  });

  it("other proportions (a 40 × 30 file on the 29.6 × 41.1 puzzle) and low resolution are warned about", () => {
    const c = checkExactArtwork(px({ widthCm: 40, heightCm: 30 }, 300), PROMO)!;
    expect(c.ratioOff).toBe(true);
    expect(c.turned).toBe(true);
    expect(checkExactArtwork(px(MAGNET, 100), MAGNET)).toMatchObject({ lowRes: true, ratioOff: false, dpi: 100 });
    expect(checkExactArtwork({ width: 0, height: 10 }, PROMO)).toBeNull();
    expect(checkExactArtwork(null, PROMO)).toBeNull();
  });
});

describe("puzzle sheet layout (300 DPI, no allowance, 0.2 cm apart)", () => {
  it("how many of each format fit A3 and A3+", () => {
    const a3 = [PROMO, OLD_A3, A4, MAGNET, MAGNET_A3, HEART].map((s) => puzzleSheetCapacity(s, "a3"));
    const a3plus = [PROMO, OLD_A3, A4, MAGNET, MAGNET_A3, HEART].map((s) => puzzleSheetCapacity(s, "a3plus"));
    expect(a3).toEqual([1, 0, 1, 2, 1, 2]);
    expect(a3plus).toEqual([1, 1, 2, 2, 1, 2]);
  });

  it("two hearts share an A3 at their exact (rectangular) file size, one above the other, apart", () => {
    const l = computeFlatSheetLayout({ count: 2, size: HEART, geometry: puzzleSheetGeometry("a3"), dpi: PUZZLE_SHEET_DPI });
    const [a, b] = l.slots;
    expect(l.slots).toHaveLength(2);
    expect([a!.designWidthPx, a!.designHeightPx].sort()).toEqual([cmToPx(24.6, 300), cmToPx(20.6, 300)].sort());
    for (const s of [a!, b!]) {
      expect(s.designXPx).toBeGreaterThanOrEqual(0);
      expect(s.designYPx).toBeGreaterThanOrEqual(0);
      expect(s.designXPx + s.designWidthPx).toBeLessThanOrEqual(l.sheetWidthPx);
      expect(s.designYPx + s.designHeightPx).toBeLessThanOrEqual(l.sheetHeightPx);
    }
    expect(b!.designYPx).toBeGreaterThanOrEqual(a!.designYPx + a!.designHeightPx + cmToPx(0.2, 300));
  });

  it("two magnetic puzzles share an A3, turned, at their exact size, inside the sheet and apart", () => {
    const l = computeFlatSheetLayout({ count: 2, size: MAGNET, geometry: puzzleSheetGeometry("a3"), dpi: PUZZLE_SHEET_DPI });
    expect(l.rotated).toBe(true);
    expect([l.sheetWidthPx, l.sheetHeightPx]).toEqual([3508, 4961]);
    const [a, b] = l.slots;
    expect([a!.designWidthPx, a!.designHeightPx]).toEqual([cmToPx(28.5, 300), cmToPx(19.5, 300)]);
    expect(a!.designXPx).toBeGreaterThanOrEqual(0);
    expect(b!.designYPx).toBeGreaterThanOrEqual(a!.designYPx + a!.designHeightPx + cmToPx(0.2, 300));
    expect(b!.designYPx + b!.designHeightPx).toBeLessThanOrEqual(l.sheetHeightPx);
  });

  it("the PROMO file fills an A3 at its exact size; 43 × 31 is refused on A3, fits A3+ turned", () => {
    const promo = computeFlatSheetLayout({ count: 1, size: PROMO, geometry: puzzleSheetGeometry("a3"), dpi: 300 });
    expect([promo.slots[0]!.designWidthPx, promo.slots[0]!.designHeightPx]).toEqual([cmToPx(29.6, 300), cmToPx(41.1, 300)]);
    expect(() => computeFlatSheetLayout({ count: 1, size: OLD_A3, geometry: puzzleSheetGeometry("a3"), dpi: 300 })).toThrow(
      "does not fit the sheet",
    );
    expect(computeFlatSheetLayout({ count: 1, size: OLD_A3, geometry: puzzleSheetGeometry("a3plus"), dpi: 300 }).rotated).toBe(true);
  });
});

// ─── Board → prints ─────────────────────────────────────────────────────────

let n = 0;
const file = (copies = 1, id = `f${(n += 1)}`): WorkshopBoardFile => ({
  id,
  fileName: `${id}.png`,
  fileUrl: id,
  copies,
  color: "color",
  paperType: "sublimation",
  pageCount: null,
});

function line(facts: Partial<SublimationLineFacts>, files: WorkshopBoardFile[], over: Partial<WorkshopBoardLine> = {}): WorkshopBoardLine {
  const id = `l${(n += 1)}`;
  return {
    uid: id,
    orderId: `o-${id}`,
    orderLineId: id,
    orderNumber: n,
    status: "SENT_TO_WORKSHOP",
    lineStatus: "WAITING",
    facts: { kind: "sublimation", data: { categoryCode: "puzzles", itemName: "Пазл", quantity: 1, printSize: PROMO, ...facts } },
    files,
    ...over,
  } as unknown as WorkshopBoardLine;
}
const section = (lines: WorkshopBoardLine[]): WorkshopBoardSection =>
  ({ key: "sublimation_print", productType: "sublimation_print", groups: [{ key: "g", lines }] }) as unknown as WorkshopBoardSection;

describe("puzzleLineTiles / puzzleBatchFromSection", () => {
  it("one print per piece at the line's file size and the card's sheet", () => {
    const r = puzzleLineTiles(line({ quantity: 2, printSize: MAGNET, sheet: "a3plus" }, [file(1, "m")]));
    expect("tiles" in r && r.tiles.map((t) => [t.file.id, t.printSize, t.sheet])).toEqual([
      ["m", MAGNET, "a3plus"],
      ["m", MAGNET, "a3plus"],
    ]);
  });

  it("a file larger than the sheet waits with its reason; no size = an old line", () => {
    expect(puzzleLineTiles(line({ printSize: OLD_A3 }, [file()]))).toEqual({ problem: { code: "too_big", sheet: "a3", size: OLD_A3 } });
    expect("tiles" in puzzleLineTiles(line({ printSize: OLD_A3, sheet: "a3plus" }, [file()]))).toBe(true);
    expect(puzzleLineTiles(line({ printSize: undefined }, [file()]))).toEqual({ problem: { code: "no_size" } });
    expect(puzzleLineTiles(line({}, []))).toEqual({ problem: { code: "no_file" } });
    expect(puzzleLineTiles(line({}, [file()], { noPrice: true }))).toEqual({ problem: { code: "no_price" } });
    expect(puzzlesDict("ru").sheets.problem({ code: "too_big", sheet: "a3", size: OLD_A3 })).toContain("не помещается на лист A3");
  });

  it("heart lines from the shop: three hearts make one A3 of two and one of one", () => {
    const hearts = line({ quantity: 3, printSize: HEART, sheet: "a3", itemName: "Пазл сердце 24 × 20 см, 52 детали" }, [file(1, "h")]);
    const b = puzzleBatchFromSection(section([hearts]));
    expect(b.problems).toEqual([]);
    expect(b.sheets.map((s) => s.map((t) => t.file.id))).toEqual([["h", "h"], ["h"]]);
    expect(b.sheets.flat().every((t) => t.printSize === HEART && t.sheet === "a3")).toBe(true);
    expect(puzzleSheetCounts(b.sheets)).toEqual({ a3: 2 });
  });

  it("sheets: one size and sheet each, as many as fit, in board order", () => {
    const magnets = line({ quantity: 3, printSize: MAGNET }, [file(1, "m")]);
    const promo = line({ quantity: 1 }, [file(1, "p")]);
    const tooBig = line({ printSize: OLD_A3 }, [file(1, "o")]);
    const printing = line({}, [file(1, "x")], { lineStatus: "PRINTING" });
    const pillow = line({ categoryCode: "pillows" }, [file(1, "pl")]);
    const b = puzzleBatchFromSection(section([magnets, promo, tooBig, printing, pillow]));
    expect(b.sheets.map((s) => s.map((t) => t.file.id))).toEqual([["m", "m"], ["m"], ["p"]]);
    expect(b.problems.map((p) => p.problem.code)).toEqual(["too_big"]);
    expect(b.skippedCount).toBe(1);
    expect(puzzleSheetCounts(b.sheets)).toEqual({ a3: 3 });
    expect(puzzlesDict("ru").sheets.sheetCount(puzzleSheetCounts(b.sheets))).toBe("Будет собрано: 1 PDF · 3 листа A3");
    expect(sectionHasPuzzles(section([pillow]))).toBe(false);
    expect(splitPuzzleTilesIntoSheets([])).toEqual([]);
  });
});

describe("dealer price", () => {
  const card = { priceTiers: [{ minQty: 1, priceMdl: 220 }], dealerPriceMdl: null, dealerPriceRequired: true };
  it("a puzzle without a dealer price is never sold to a dealer at retail: the studio prices it", () => {
    expect(sublimationStockLinePrice(card, 1, "dealer", false)).toMatchObject({ priceNotSet: true, unitPriceMdl: 0 });
    expect(sublimationStockLinePrice(card, 1, "retail", false)).toMatchObject({ unitPriceMdl: 220 });
    expect(sublimationStockLinePrice({ ...card, dealerPriceMdl: 150 }, 1, "dealer", false)).toMatchObject({ unitPriceMdl: 150 });
  });
});
