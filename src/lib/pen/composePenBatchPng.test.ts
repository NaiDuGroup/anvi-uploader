import { beforeAll, describe, expect, it, vi } from "vitest";
import { parseNotebookColorFromFileName } from "@/lib/notebook/parseNotebookColorFromFileName";
import { canvasDomStubs, colourAt, discBox, rgbaOf, testCard, testFile, turnedClockwise } from "@/lib/workshopBatches/canvasBatchTestKit";
import {
  PEN_BATCH_COLS,
  PEN_BATCH_MAX_FILES,
  PEN_BATCH_MIN_FILES,
  PEN_GAP_H_PX,
  PEN_GAP_V_PX,
  PEN_SLOT_HEIGHT_PX,
  PEN_SLOT_WIDTH_PX,
  PEN_STANDARD_GEOMETRY,
  buildPenBatchFileName,
  composePenBatchPng,
  computePenBatchGrid,
  planPenTile,
} from "./composePenBatchPng";
import { PEN_PRESET_LONG, geometryFromCm } from "./penBatchPresets";

const STEP_H = PEN_SLOT_WIDTH_PX + PEN_GAP_H_PX;
const STEP_V = PEN_SLOT_HEIGHT_PX + PEN_GAP_V_PX;

describe("computePenBatchGrid", () => {
  it("places 2 pens in a single row of 2 columns", () => {
    const grid = computePenBatchGrid(2);
    expect(grid.cols).toBe(2);
    expect(grid.rows).toBe(1);
    expect(grid.slots).toHaveLength(2);
    expect(grid.slots[0]).toMatchObject({ row: 0, col: 0, xPx: 0, yPx: 0 });
    expect(grid.slots[1]).toMatchObject({ row: 0, col: 1, xPx: STEP_H, yPx: 0 });
  });

  it("places 3 pens across a single full row", () => {
    const grid = computePenBatchGrid(3);
    expect(grid.cols).toBe(3);
    expect(grid.rows).toBe(1);
    expect(grid.slots[2]).toMatchObject({ row: 0, col: 2, xPx: 2 * STEP_H, yPx: 0 });
  });

  it("wraps to row 2 for the 4th pen", () => {
    const grid = computePenBatchGrid(4);
    expect(grid.rows).toBe(2);
    expect(grid.slots[3]).toMatchObject({ row: 1, col: 0, xPx: 0, yPx: STEP_V });
  });

  it("matches the printer software totals for 9 pens (3x3 grid, 41.81 x 7.63 cm)", () => {
    const grid = computePenBatchGrid(9);
    expect(grid.cols).toBe(3);
    expect(grid.rows).toBe(3);
    // 3 * 591 + 2 * 1583 = 4939 px = 41.81 cm at 300 DPI
    expect(grid.canvasWidthPx).toBe(4939);
    // 3 * 71 + 2 * 344 = 901 px = 7.63 cm at 300 DPI
    expect(grid.canvasHeightPx).toBe(901);
    // Physical size in cm rounds to the printer software values (41.811 x 7.623),
    // with the ~0.01 cm slack from px<->cm rounding at 300 DPI.
    const widthCm = (grid.canvasWidthPx * 2.54) / 300;
    const heightCm = (grid.canvasHeightPx * 2.54) / 300;
    expect(widthCm).toBeCloseTo(41.81, 1);
    expect(heightCm).toBeCloseTo(7.63, 1);
  });

  it("uses 4 rows for the 12-pen maximum", () => {
    const grid = computePenBatchGrid(12);
    expect(grid.cols).toBe(3);
    expect(grid.rows).toBe(4);
    // Bottom-right slot origin: row 3, col 2.
    expect(grid.slots[11]).toMatchObject({
      row: 3,
      col: 2,
      xPx: 2 * STEP_H,
      yPx: 3 * STEP_V,
    });
    // Canvas: 4939 x (4*71 + 3*344) = 4939 x 1316
    expect(grid.canvasWidthPx).toBe(4939);
    expect(grid.canvasHeightPx).toBe(1316);
  });

  it("rejects counts outside [PEN_BATCH_MIN_FILES, PEN_BATCH_MAX_FILES]", () => {
    expect(() => computePenBatchGrid(PEN_BATCH_MIN_FILES - 1)).toThrow();
    expect(() => computePenBatchGrid(PEN_BATCH_MAX_FILES + 1)).toThrow();
    expect(() => computePenBatchGrid(1.5)).toThrow();
  });

  it("keeps every slot inside the canvas bounds", () => {
    for (let n = PEN_BATCH_MIN_FILES; n <= PEN_BATCH_MAX_FILES; n += 1) {
      const grid = computePenBatchGrid(n);
      for (const slot of grid.slots) {
        expect(slot.xPx + slot.widthPx).toBeLessThanOrEqual(grid.canvasWidthPx);
        expect(slot.yPx + slot.heightPx).toBeLessThanOrEqual(grid.canvasHeightPx);
      }
    }
  });

  it("always uses exactly 3 columns (physical jig constraint)", () => {
    expect(PEN_BATCH_COLS).toBe(3);
    for (let n = PEN_BATCH_COLS + 1; n <= PEN_BATCH_MAX_FILES; n += 1) {
      expect(computePenBatchGrid(n).cols).toBe(PEN_BATCH_COLS);
    }
  });

  describe("alternate (long-pen) geometry", () => {
    // Mirror the PEN_PRESET_LONG definition in penBatchPresets.ts:
    //   7.5 × 0.5 cm with 2.9 / 10.6 cm gaps @ 300 DPI, 3 columns.
    const LONG_GEOMETRY = {
      dpi: 300,
      cols: 3,
      slotWidthPx: 886,   // 7.5 cm
      slotHeightPx: 59,   // 0.5 cm
      gapHPx: 343,        // 2.9 cm
      gapVPx: 1252,       // 10.6 cm
    } as const;

    it("3 pens on a single row match the physical layout", () => {
      const grid = computePenBatchGrid(3, LONG_GEOMETRY);
      expect(grid.cols).toBe(3);
      expect(grid.rows).toBe(1);
      // 3 * 886 + 2 * 343 = 3344 px = 28.31 cm at 300 DPI
      expect(grid.canvasWidthPx).toBe(3344);
      expect(grid.canvasHeightPx).toBe(59);
      // Each slot carries the long-pen size (not the default 591 x 71).
      expect(grid.slots[0]).toMatchObject({
        widthPx: 886,
        heightPx: 59,
        xPx: 0,
      });
      expect(grid.slots[2]!.xPx).toBe(2 * (886 + 343));
    });

    it("7 pens wrap to 3 rows with the vertical gap applied", () => {
      const grid = computePenBatchGrid(7, LONG_GEOMETRY);
      expect(grid.rows).toBe(3);
      // Last slot (row 2, col 0): y = 2 * (59 + 1252) = 2622
      expect(grid.slots[6]).toMatchObject({ row: 2, col: 0, xPx: 0, yPx: 2622 });
      // Canvas height = 3 * 59 + 2 * 1252 = 2681
      expect(grid.canvasHeightPx).toBe(2681);
    });
  });
});

describe("buildPenBatchFileName", () => {
  it("uses the pen-batch prefix and preserves drop order", () => {
    const parsed = [
      parseNotebookColorFromFileName("pix_rosu_set_daniela.png"),
      parseNotebookColorFromFileName("pix_negru_set_ivan.png"),
      parseNotebookColorFromFileName("pix_albastru_set_maria.png"),
    ];
    const fileName = buildPenBatchFileName(parsed, new Date(2026, 8, 30));
    expect(fileName).toBe("pen-batch_rosu_negru_albastru_20260930.png");
  });

  it("keeps the order-number prefix when it is present", () => {
    const parsed = [
      parseNotebookColorFromFileName("8228-negru-pen.png"),
      parseNotebookColorFromFileName("8229-rosu-pen.png"),
    ];
    const fileName = buildPenBatchFileName(parsed, new Date(2026, 8, 30));
    expect(fileName).toBe("pen-batch_8228-negru_8229-rosu_20260930.png");
  });

  it("falls back to unknown-N when colour and number are missing", () => {
    const parsed = [
      parseNotebookColorFromFileName("random-1.png"),
      parseNotebookColorFromFileName("random-2.png"),
    ];
    const fileName = buildPenBatchFileName(parsed, new Date(2026, 8, 30));
    expect(fileName).toBe("pen-batch_unknown-1_unknown-2_20260930.png");
  });
});

describe("planPenTile", () => {
  it("scales a file of the slot's proportions over the slot, untouched when exact", () => {
    expect(planPenTile(591, 71)).toEqual({ turned: false, fit: "fill", drawXPx: 0, drawYPx: 0, drawWidthPx: 591, drawHeightPx: 71, marginMm: 0, resized: false });
    // 600 dpi, same shape: scaled down, reported as another size.
    expect(planPenTile(1182, 142)).toMatchObject({ turned: false, fit: "fill", drawWidthPx: 591, drawHeightPx: 71, resized: true });
    // 1.4 % taller: within 2 %, scaled over the slot, not reported.
    expect(planPenTile(591, 72)).toMatchObject({ fit: "fill", resized: false });
  });

  it("turns a file that lies the other way", () => {
    expect(planPenTile(71, 591)).toEqual({ turned: true, fit: "fill", drawXPx: 0, drawYPx: 0, drawWidthPx: 591, drawHeightPx: 71, marginMm: 0, resized: false });
  });

  it("fits a file of other proportions whole and centred instead of stretching it (5 % is no longer silent)", () => {
    expect(planPenTile(591, 75)).toEqual({ turned: false, fit: "contain", drawXPx: 16, drawYPx: 0, drawWidthPx: 559, drawHeightPx: 71, marginMm: 1.4, resized: true });
    // The pen designer's 4 × 1.5 cm canvas in a 5 × 0.6 cm slot.
    expect(planPenTile(472, 177)).toMatchObject({ turned: false, fit: "contain", drawWidthPx: 189, drawHeightPx: 71, marginMm: 17 });
  });

  it("fits standard 5 × 0.6 files whole into the long 7.5 × 0.5 slot", () => {
    const long = geometryFromCm(PEN_PRESET_LONG);
    expect(planPenTile(591, 71, long)).toMatchObject({ turned: false, fit: "contain", drawWidthPx: 491, drawHeightPx: 59, drawXPx: 198 });
  });
});

describe("composePenBatchPng", () => {
  beforeAll(() => {
    const stubs = canvasDomStubs();
    vi.stubGlobal("document", stubs.document);
    vi.stubGlobal("createImageBitmap", stubs.createImageBitmap);
  });

  it("draws a turned file upright and a 5 % taller one whole, with no stretch", async () => {
    const exact = await testCard(591, 71, { dpi: 300 });
    const lying = await turnedClockwise(exact, 300);
    const taller = await testCard(591, 75, { dpi: 300 });
    const r = await composePenBatchPng([testFile(exact, "a.png"), testFile(lying, "b.png"), testFile(taller, "c.png")], { geometry: PEN_STANDARD_GEOMETRY });
    expect(r.warnings).toEqual([
      { index: 1, actualWidthPx: 71, actualHeightPx: 591, turned: true, fit: "fill", marginMm: 0 },
      { index: 2, actualWidthPx: 591, actualHeightPx: 75, turned: false, fit: "contain", marginMm: 1.4 },
    ]);
    const img = await rgbaOf(r.blob);
    for (const slot of r.grid.slots.slice(0, 2)) {
      expect(colourAt(img, slot.xPx + 3, slot.yPx + 18), `slot ${slot.index} left band`).toBe("green");
      expect(colourAt(img, slot.xPx + 200, slot.yPx + 10), `slot ${slot.index} top`).toBe("red");
      expect(colourAt(img, slot.xPx + 200, slot.yPx + 60), `slot ${slot.index} bottom`).toBe("blue");
      const disc = discBox(img, slot.xPx, slot.yPx, slot.widthPx, slot.heightPx)!;
      expect(Math.abs(disc.w - disc.h), `slot ${slot.index} disc ${disc.w}x${disc.h}`).toBeLessThanOrEqual(2);
    }
    const third = r.grid.slots[2]!;
    expect(colourAt(img, third.xPx + 5, third.yPx + 35)).toBe("transparent");
    expect(colourAt(img, third.xPx + 20, third.yPx + 35)).toBe("green");
    const disc = discBox(img, third.xPx, third.yPx, third.widthPx, third.heightPx)!;
    expect(Math.abs(disc.w - disc.h)).toBeLessThanOrEqual(2);
  });
});
