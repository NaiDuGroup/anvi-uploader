import { describe, expect, it, vi } from "vitest";
import type { FlatSheetImageOptions } from "@/lib/sublimation/flatSheetPdf";

const captured = vi.hoisted(() => [] as FlatSheetImageOptions[]);
vi.mock("@/lib/sublimation/flatSheetPdf", () => ({
  prepareFlatSheetImage: async (_file: File, opts: FlatSheetImageOptions) => {
    captured.push(opts);
    const size = opts.sizeOf({ width: 1, height: 1 });
    return { bytes: new Uint8Array(1), width: 1, height: 1, kind: "png", fill: true, size, aspectOff: false };
  },
  FlatSheetPdf: {
    create: async () => ({ pageCount: 0, sizeWith: () => 0, addSheet: async () => {}, save: async () => new Uint8Array() }),
  },
}));

import type { PuzzleTile } from "@/lib/puzzle/puzzleBatch";
import { puzzleSheetsProduct } from "./runPuzzleSectionBatch";

const tile = (over: Partial<PuzzleTile>): PuzzleTile => ({
  orderId: "o",
  orderNumber: 1,
  orderLineId: "l",
  side: null,
  file: { id: `f${captured.length}`, fileName: "p.png", fileUrl: "k", copies: 1, color: "color", paperType: null, pageCount: null },
  printSize: { widthCm: 29.6, heightCm: 41.1 },
  sheet: "a3",
  ...over,
});

/** How the sheets place a picture of `px` for this tile of this product. */
async function placement(kind: "puzzle" | "xmas_ball", t: PuzzleTile, px: { width: number; height: number }) {
  const book = await puzzleSheetsProduct(1e12, kind).startBook();
  await book.add([new File(["x"], "p.png")], [t]);
  return captured[captured.length - 1]!.placement!(px);
}

describe("puzzle / ball sheets: the placement each tile gets", () => {
  it("a heart tile keeps a standing photo upright; a rectangle turns it", async () => {
    const heart = { widthCm: 24.6, heightCm: 20.6 };
    expect(await placement("puzzle", tile({ printSize: heart, shape: "heart" }), { width: 1500, height: 2000 })).toEqual({
      turned: false,
      fit: "contain",
    });
    expect(await placement("puzzle", tile({ printSize: heart }), { width: 1500, height: 2000 })).toMatchObject({ turned: true });
    expect(await placement("puzzle", tile({}), { width: 2427, height: 1748 })).toEqual({ turned: true, fit: "exact" });
  });

  it("a Christmas ball covers its round insert; a puzzle far off is still contained", async () => {
    const ball = tile({ printSize: { widthCm: 5.4, heightCm: 5.4 }, sheet: "a4" });
    expect(await placement("xmas_ball", ball, { width: 800, height: 600 })).toEqual({ turned: false, fit: "cover" });
    expect(await placement("xmas_ball", ball, { width: 1280, height: 720 })).toEqual({ turned: false, fit: "cover" });
    expect(await placement("puzzle", tile({}), { width: 2000, height: 2000 })).toEqual({ turned: false, fit: "contain" });
  });
});
