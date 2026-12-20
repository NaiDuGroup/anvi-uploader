import { describe, expect, it } from "vitest";
import { NOTEBOOK_BATCH_DPI, notebookTrustedDpi, planNotebookTiles, type NotebookTileSource } from "./notebookBatchPlan";

/** A5 hardcover cover at 300 dpi (14 × 21.4 cm). */
const A5: NotebookTileSource = { widthPx: 1654, heightPx: 2528, dpi: 300 };
const A5_PRINT = { widthCm: 14, heightCm: 21.4 };

describe("planNotebookTiles: manual tool (no print size)", () => {
  it("keeps covers made at 300 dpi 1:1 in a slot of their size, no warnings", () => {
    const plan = planNotebookTiles([A5, A5, A5, A5]);
    expect(plan.dpi).toBe(300);
    expect(plan.orientation).toBe("portrait");
    expect([plan.slotWidthPx, plan.slotHeightPx]).toEqual([1654, 2528]);
    for (const t of plan.tiles) {
      expect(t).toMatchObject({ turned: false, boxWidthPx: 1654, boxHeightPx: 2528, drawXPx: 0, drawYPx: 0, drawWidthPx: 1654, drawHeightPx: 2528, dpi: 300 });
      expect(t.warnings).toEqual([]);
    }
  });

  it("turns a cover saved lying upright; the slot does not grow", () => {
    const plan = planNotebookTiles([A5, { widthPx: 2528, heightPx: 1654, dpi: 300 }, A5, A5]);
    expect([plan.slotWidthPx, plan.slotHeightPx]).toEqual([1654, 2528]);
    expect(plan.tiles[1]).toMatchObject({ turned: true, boxWidthPx: 1654, boxHeightPx: 2528, drawWidthPx: 1654, drawHeightPx: 2528 });
    expect(plan.tiles[1]!.warnings).toEqual([{ kind: "turned" }]);
    expect(plan.tiles[0]!.turned).toBe(false);
  });

  it("prints a 150-dpi cover at its size (not half), flagged as low resolution", () => {
    const plan = planNotebookTiles([A5, { widthPx: 827, heightPx: 1264, dpi: 150 }]);
    expect(plan.tiles[1]).toMatchObject({ boxWidthPx: 1654, boxHeightPx: 2528, dpi: 150 });
    expect(plan.tiles[1]!.warnings).toEqual([{ kind: "low_resolution", dpi: 150 }]);
  });

  it("ignores a 72 / 96 dpi written by phones and Canva: the batch stays 300 dpi, the cover 1:1", () => {
    for (const dpi of [72, 96, null]) {
      const plan = planNotebookTiles([{ ...A5, dpi }, A5]);
      expect(plan.dpi).toBe(NOTEBOOK_BATCH_DPI);
      expect(plan.tiles[0]).toMatchObject({ boxWidthPx: 1654, boxHeightPx: 2528, dpi: 300 });
      expect(plan.tiles[0]!.warnings).toEqual([]);
    }
  });

  it("never enlarges a cover on a guess: a smaller one is reported against the others", () => {
    const plan = planNotebookTiles([A5, { widthPx: 827, heightPx: 1264, dpi: null }]);
    expect(plan.tiles[1]).toMatchObject({ boxWidthPx: 827, boxHeightPx: 1264 });
    expect(plan.tiles[1]!.warnings).toEqual([{ kind: "other_size", widthCm: 7, heightCm: 10.7, refWidthCm: 14, refHeightCm: 21.4 }]);
    expect(plan.tiles[0]!.warnings).toEqual([]);
  });

  it("names the odd cover out, not the others, even when it is the bigger one", () => {
    const plan = planNotebookTiles([A5, A5, { widthPx: 1800, heightPx: 2528, dpi: 300 }, A5]);
    expect([plan.slotWidthPx, plan.slotHeightPx]).toEqual([1800, 2528]);
    expect(plan.tiles.map((t) => t.warnings.map((w) => w.kind))).toEqual([[], [], ["other_size"], []]);
    expect(plan.tiles[2]!.warnings[0]).toEqual({ kind: "other_size", widthCm: 15.2, heightCm: 21.4, refWidthCm: 14, refHeightCm: 21.4 });
  });

  it("lays a batch of lying covers landscape (a landscape notebook) without turning them", () => {
    const L = { widthPx: 2528, heightPx: 1654, dpi: 300 };
    const plan = planNotebookTiles([L, L]);
    expect(plan.orientation).toBe("landscape");
    expect(plan.tiles.every((t) => !t.turned)).toBe(true);
    expect([plan.slotWidthPx, plan.slotHeightPx]).toEqual([2528, 1654]);
  });

  it("leaves a nearly square file as it is", () => {
    const plan = planNotebookTiles([A5, { widthPx: 2100, heightPx: 2000, dpi: 300 }]);
    expect(plan.tiles[1]!.turned).toBe(false);
  });

  it("refuses an empty picture", () => {
    expect(() => planNotebookTiles([A5, { widthPx: 0, heightPx: 10, dpi: null }])).toThrow(/zero/);
  });
});

describe("planNotebookTiles: board batch (print size of the order line)", () => {
  it("draws a cover of the print size 1:1", () => {
    const plan = planNotebookTiles([
      { ...A5, printSizeCm: A5_PRINT },
      { ...A5, printSizeCm: A5_PRINT },
    ]);
    expect(plan.tiles[0]).toMatchObject({ boxWidthPx: 1654, boxHeightPx: 2528, drawWidthPx: 1654, drawHeightPx: 2528, dpi: 300 });
    expect(plan.tiles[0]!.warnings).toEqual([]);
  });

  it("sizes every file by the print size, whatever dpi it states (150 dpi → full size, low resolution)", () => {
    const plan = planNotebookTiles([
      { ...A5, dpi: 72, printSizeCm: A5_PRINT },
      { widthPx: 827, heightPx: 1264, dpi: null, printSizeCm: A5_PRINT },
    ]);
    expect(plan.tiles[0]).toMatchObject({ boxWidthPx: 1654, drawWidthPx: 1654, dpi: 300 });
    expect(plan.tiles[1]).toMatchObject({ boxWidthPx: 1654, boxHeightPx: 2528, drawWidthPx: 1654, drawHeightPx: 2528 });
    expect(plan.tiles[1]!.dpi).toBeCloseTo(150, 0);
    expect(plan.tiles[1]!.warnings).toEqual([{ kind: "low_resolution", dpi: 150 }]);
  });

  it("fits a file of other proportions whole and centred instead of stretching it", () => {
    const plan = planNotebookTiles([
      { ...A5, printSizeCm: A5_PRINT },
      { widthPx: 1654, heightPx: 2400, dpi: 300, printSizeCm: A5_PRINT },
    ]);
    const t = plan.tiles[1]!;
    expect(t).toMatchObject({ boxWidthPx: 1654, boxHeightPx: 2528, drawXPx: 0, drawYPx: 64, drawWidthPx: 1654, drawHeightPx: 2400 });
    expect(t.warnings).toEqual([{ kind: "fitted", marginMm: 5.4 }]);
  });

  it("stretches a file within 2 % of the print size over it", () => {
    const plan = planNotebookTiles([{ widthPx: 1654, heightPx: 2500, dpi: 300, printSizeCm: A5_PRINT }, { ...A5, printSizeCm: A5_PRINT }]);
    expect(plan.tiles[0]).toMatchObject({ drawXPx: 0, drawYPx: 0, drawWidthPx: 1654, drawHeightPx: 2528 });
    expect(plan.tiles[0]!.warnings).toEqual([]);
  });

  it("turns a cover uploaded lying and draws it at the print size", () => {
    const plan = planNotebookTiles([
      { ...A5, printSizeCm: A5_PRINT },
      { widthPx: 2528, heightPx: 1654, dpi: 300, printSizeCm: A5_PRINT },
    ]);
    expect(plan.tiles[1]).toMatchObject({ turned: true, boxWidthPx: 1654, boxHeightPx: 2528, drawWidthPx: 1654, drawHeightPx: 2528 });
    expect(plan.tiles[1]!.warnings).toEqual([{ kind: "turned" }]);
    expect([plan.slotWidthPx, plan.slotHeightPx]).toEqual([1654, 2528]);
  });

  it("lays a print size typed the other way round (21.4 × 14) like the covers", () => {
    const swapped = { widthCm: 21.4, heightCm: 14 };
    const plan = planNotebookTiles([
      { ...A5, printSizeCm: swapped },
      { ...A5, printSizeCm: swapped },
    ]);
    expect(plan.orientation).toBe("portrait");
    expect(plan.tiles[0]).toMatchObject({ turned: false, boxWidthPx: 1654, boxHeightPx: 2528 });
  });

  it("keeps a landscape notebook landscape", () => {
    const print = { widthCm: 29.7, heightCm: 21 };
    const file = { widthPx: 3508, heightPx: 2480, dpi: 300, printSizeCm: print };
    const plan = planNotebookTiles([file, file]);
    expect(plan.orientation).toBe("landscape");
    expect(plan.tiles[0]).toMatchObject({ turned: false, boxWidthPx: 3508, boxHeightPx: 2480 });
  });

  it("reports a smaller notebook in a batch of bigger ones", () => {
    const plan = planNotebookTiles([
      { ...A5, printSizeCm: A5_PRINT },
      { widthPx: 1240, heightPx: 1748, dpi: 300, printSizeCm: { widthCm: 10.5, heightCm: 14.8 } },
    ]);
    expect(plan.tiles[1]!.warnings).toEqual([{ kind: "other_size", widthCm: 10.5, heightCm: 14.8, refWidthCm: 14, refHeightCm: 21.4 }]);
  });
});

describe("notebookTrustedDpi", () => {
  it("believes print resolutions only", () => {
    expect(notebookTrustedDpi(299.9994)).toBe(300);
    expect(notebookTrustedDpi(150)).toBe(150);
    expect(notebookTrustedDpi(72)).toBeNull();
    expect(notebookTrustedDpi(96)).toBeNull();
    expect(notebookTrustedDpi(null)).toBeNull();
    expect(notebookTrustedDpi(5000)).toBeNull();
  });
});
