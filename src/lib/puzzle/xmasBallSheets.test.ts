import { describe, expect, it } from "vitest";
import { XMAS_BALLS, xmasBallAttributes, xmasBallPrice } from "../../../scripts/seed-xmas-balls";
import { cmToPx } from "@/lib/printDimensions";
import { exactSheetDict } from "@/lib/i18n/puzzles";
import { lineArtworkRule } from "@/lib/files/lineArtwork";
import {
  exactFlatSheetKind,
  flatSheetCardSpec,
  flatSheetProfile,
  isFlatSheetCategory,
  type SizeCm,
} from "@/lib/sublimation/flatSheet";
import { computeFlatSheetLayout } from "@/lib/sublimation/flatSheetLayout";
import { stockItemPrintArea } from "@/lib/uv/stockItems";
import type { SublimationLineFacts, WorkshopBoardFile, WorkshopBoardLine, WorkshopBoardSection } from "@/lib/workshopBoard/types";
import { checkExactArtwork } from "./puzzleArtwork";
import {
  PUZZLE_SHEET_DPI,
  puzzleBatchFromSection,
  puzzleSheetCapacity,
  puzzleSheetCounts,
  puzzleSheetGeometry,
  sectionHasPuzzles,
} from "./puzzleBatch";
import { puzzleArtworkTexts, puzzleSizesText } from "./puzzleText";

const BALL: SizeCm = { widthCm: 5.4, heightCm: 5.4 };

describe("Christmas ball cards", () => {
  it("insert Ø 50 + 2 mm bleed = 54 × 54 mm file on A4; price = cost × 3 for retail and dealers", () => {
    for (const row of XMAS_BALLS) {
      const attrs = xmasBallAttributes(row);
      expect(stockItemPrintArea(attrs)).toEqual(BALL);
      expect(flatSheetCardSpec(attrs)).toEqual({ blank: { widthCm: 5, heightCm: 5 }, bleedMm: 2, sheet: "a4" });
      expect(attrs.supplierSku).toBe(row.supplierCode);
    }
    expect(XMAS_BALLS.map((r) => [r.sku, xmasBallPrice(r)])).toEqual([
      ["XMAS-BALL-ANGEL-ROSE", 93],
      ["XMAS-BALL-FLOWER-RED", 93],
      ["XMAS-BALL-FLOWER-GREEN", 93],
      ["XMAS-BALL-GOLD", 84],
    ]);
  });

  it("profile: exact size like puzzles, its own kind, a flat-sheet category", () => {
    expect(flatSheetProfile("xmas_balls")).toMatchObject({ kind: "xmas_ball", sizing: "exact" });
    expect(exactFlatSheetKind("xmas_balls")).toBe("xmas_ball");
    expect(exactFlatSheetKind("puzzles")).toBe("puzzle");
    expect(exactFlatSheetKind("pillows")).toBeNull();
    expect(isFlatSheetCategory("xmas_balls")).toBe(true);
    // The UV «christmas» category (Stamina) stays what it was.
    expect(flatSheetProfile("christmas")).toBeNull();
  });

  it("sizes in words: round insert, square file", () => {
    expect(puzzleSizesText({ widthCm: 5, heightCm: 5 }, BALL, "ru", "xmas_ball")).toBe("вставка Ø 5 см, файл 5,4 × 5,4 см");
    expect(puzzleSizesText({ widthCm: 5, heightCm: 5 }, BALL, "ro", "xmas_ball")).toBe("insert Ø 5 cm, fișier 5,4 × 5,4 cm");
    // Puzzles keep their words.
    expect(puzzleSizesText({ widthCm: 29, heightCm: 40.5 }, { widthCm: 29.6, heightCm: 41.1 }, "ru")).toBe(
      "пазл 29 × 40,5 см, файл 29,6 × 41,1 см",
    );
  });
});

describe("artwork: a square of any size fills the 54 × 54 file", () => {
  const sq = (mm: number, dpi: number) => Math.round((mm / 25.4) * dpi);

  it("50 × 50 mm and 54 × 54 mm files at 300 dpi are both «exact», neither refused nor warned", () => {
    for (const mm of [50, 54]) {
      const px = { width: sq(mm, 300), height: sq(mm, 300) };
      expect(checkExactArtwork(px, BALL)).toMatchObject({ fit: "exact", ratioOff: false, turned: false, lowRes: false });
      expect(puzzleArtworkTexts({ pixelWidth: px.width, pixelHeight: px.height }, BALL, exactSheetDict("xmas_ball", "ru"), "ru")).toEqual([]);
    }
  });

  it("not square: filled whatever the proportions (the round insert cuts the corners anyway), what is cut off is said", () => {
    const p = exactSheetDict("xmas_ball", "ru");
    const opts = { kind: "xmas_ball" } as const;
    const near = puzzleArtworkTexts({ pixelWidth: 700, pixelHeight: 660 }, BALL, p, "ru", opts);
    expect(near.join(" ")).toContain("обрежется 6 %");
    // A 4:3 photo used to be fitted whole: white caps inside the ball.
    expect(checkExactArtwork({ width: 800, height: 600 }, BALL, opts)).toMatchObject({ fit: "cover", crop: 0.25, turned: false });
    const far = puzzleArtworkTexts({ pixelWidth: 1200, pixelHeight: 600 }, BALL, p, "ru", opts);
    expect(far).toEqual(["Картинка не квадратная (файл 5,4 × 5,4 см): заполнит весь круг, по краям обрежется 50 %"]);
    expect(far.join(" ")).not.toContain("белые поля");
    // Puzzles keep the white fields for a picture far off.
    expect(checkExactArtwork({ width: 800, height: 600 }, BALL)).toMatchObject({ fit: "contain" });
  });

  it("the exact-size refusal rule does not apply to balls (their pictures are scaled, as puzzles)", () => {
    const data = { source: "stock", item: { categoryCode: "xmas_balls", itemId: "i" }, printSize: BALL };
    expect(lineArtworkRule({ productType: "sublimation_print", sublimationLineData: data } as never)).toBeNull();
    // An ordinary sublimation blank of the same size keeps the refusal rule.
    const keychain = { ...data, item: { categoryCode: "keychains", itemId: "k" } };
    expect(lineArtworkRule({ productType: "sublimation_print", sublimationLineData: keychain } as never)).not.toBeNull();
  });
});

describe("A4 sheet of balls (300 DPI, 2 mm apart, no outline)", () => {
  it("15 balls fit an A4 (3 × 5), each exactly 54 × 54 mm, inside the sheet", () => {
    expect(puzzleSheetCapacity(BALL, "a4")).toBe(15);
    const l = computeFlatSheetLayout({ count: 15, size: BALL, geometry: puzzleSheetGeometry("a4"), dpi: PUZZLE_SHEET_DPI });
    expect(l.rotated).toBe(false);
    expect([l.sheetWidthPx, l.sheetHeightPx]).toEqual([cmToPx(21, 300), cmToPx(29.7, 300)]);
    for (const s of l.slots) {
      expect([s.designWidthPx, s.designHeightPx]).toEqual([cmToPx(5.4, 300), cmToPx(5.4, 300)]);
      expect(s.designXPx).toBeGreaterThanOrEqual(0);
      expect(s.designYPx + s.designHeightPx).toBeLessThanOrEqual(l.sheetHeightPx);
    }
  });
});

// ─── Board → prints ─────────────────────────────────────────────────────────

let n = 0;
const file = (id = `f${(n += 1)}`): WorkshopBoardFile => ({
  id,
  fileName: `${id}.png`,
  fileUrl: id,
  copies: 1,
  color: "color",
  paperType: "sublimation",
  pageCount: null,
});

function line(facts: Partial<SublimationLineFacts>, files: WorkshopBoardFile[]): WorkshopBoardLine {
  const id = `l${(n += 1)}`;
  return {
    uid: id,
    orderId: "o-1",
    orderLineId: id,
    orderNumber: 11708,
    status: "SENT_TO_WORKSHOP",
    lineStatus: "WAITING",
    facts: {
      kind: "sublimation",
      data: { categoryCode: "xmas_balls", itemName: "Ёлочный шар", quantity: 1, printSize: BALL, sheet: "a4", ...facts },
    },
    files,
  } as unknown as WorkshopBoardLine;
}
const section = (lines: WorkshopBoardLine[]): WorkshopBoardSection =>
  ({ key: "sublimation_print", productType: "sublimation_print", groups: [{ key: "g", lines }] }) as unknown as WorkshopBoardSection;

describe("ball batch from the board", () => {
  it("balls and puzzles go to their own batches; 16 balls = 2 A4 sheets", () => {
    const balls = line({ quantity: 16 }, [file("b")]);
    const puzzle = line({ categoryCode: "puzzles", printSize: { widthCm: 29.6, heightCm: 41.1 }, sheet: "a3" }, [file("p")]);
    const s = section([balls, puzzle]);
    expect(sectionHasPuzzles(s, "xmas_ball")).toBe(true);
    const b = puzzleBatchFromSection(s, "xmas_ball");
    expect(b.tiles.map((t) => t.file.id)).toEqual(Array(16).fill("b"));
    expect(b.sheets.map((x) => x.length)).toEqual([15, 1]);
    expect(puzzleSheetCounts(b.sheets)).toEqual({ a4: 2 });
    expect(exactSheetDict("xmas_ball", "ru").sheets.sheetCount(puzzleSheetCounts(b.sheets))).toBe("Будет собрано: 1 PDF · 2 листа A4");
    expect(puzzleBatchFromSection(s).tiles.map((t) => t.file.id)).toEqual(["p"]);
    expect(sectionHasPuzzles(section([balls]))).toBe(false);
  });
});
