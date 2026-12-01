import { describe, expect, it } from "vitest";
import {
  LF_CUT_GAP_MM,
  LF_CUT_KEEP_OUT_MM,
  cutFrameNumberLabel,
  cutFrameTilesFromLines,
  cutFramesForUniformPieces,
  planCutFrames,
  type CutFrameTile,
} from "./lfCutFrames";

function stickers(n: number, order = 10898, w = 100, h = 35, line = "line-a"): CutFrameTile[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `${line}::f${i + 1}::1`,
    fileId: `f${order}-${i + 1}`,
    fileName: `${i + 1}.png`,
    orderLineId: line,
    orderNumber: order,
    lineIndex: 1,
    widthMm: w,
    heightMm: h,
  }));
}

describe("planCutFrames — 10898 reference (100×35 on 370×1000)", () => {
  it("3 columns × 25 rows = 75 per frame, not rotated, group centred like the proven prototype", () => {
    const plan = planCutFrames(stickers(75));
    expect(plan.frames).toHaveLength(1);
    const f = plan.frames[0]!;
    expect(f.placements).toHaveLength(75);
    expect(f.placements.every((p) => !p.rotated && p.widthMm === 100 && p.heightMm === 35)).toBe(true);
    const xs = [...new Set(f.placements.map((p) => p.xMm))].sort((a, b) => a - b);
    const ys = [...new Set(f.placements.map((p) => p.yMm))].sort((a, b) => a - b);
    expect(xs).toHaveLength(3);
    expect(ys).toHaveLength(25);
    // Prototype: X0 = 20 + (330 − 306) / 2 = 32, Y0 = 20 + (960 − 947) / 2 = 26.5.
    expect(xs[0]).toBeCloseTo(32, 6);
    expect(ys[0]).toBeCloseTo(26.5, 6);
    expect(xs[1]! - xs[0]!).toBeCloseTo(103, 6);
    expect(ys[1]! - ys[0]!).toBeCloseTo(38, 6);
    // Row-major from the top-left: 1.png top-left, 3.png top-right, 4.png second row.
    expect(f.placements[0]!.fileId).toBe("f10898-1");
    expect(f.placements[2]!.xMm).toBeCloseTo(238, 6);
    expect(f.placements[3]!.yMm).toBeCloseTo(64.5, 6);
    // Group box 2 mm around the block.
    expect(f.groups).toEqual([{ orderNumber: 10898, xMm: 30, yMm: 24.5, widthMm: 310, heightMm: 951 }]);
  });

  it("500 → 7 frames, 1000 → 14 frames", () => {
    expect(planCutFrames(stickers(500)).frames).toHaveLength(7);
    const plan = planCutFrames(stickers(1000));
    expect(plan.frames).toHaveLength(14);
    expect(plan.frames.slice(0, 13).every((f) => f.placements.length === 75)).toBe(true);
    expect(plan.frames[13]!.placements).toHaveLength(25);
    // Partial frame keeps the full-frame grid position (top rows, same x).
    expect(plan.frames[13]!.placements[0]!.yMm).toBeCloseTo(26.5, 6);
    expect(cutFramesForUniformPieces(100, 35, 1000)).toBe(14);
    expect(cutFramesForUniformPieces(100, 35, 75)).toBe(1);
    expect(cutFramesForUniformPieces(100, 35, 76)).toBe(2);
  });

  it("every piece exactly once, inside the keep-out, ≥ 3 mm apart", () => {
    const plan = planCutFrames(stickers(160, 1, 47, 61));
    const ids = plan.frames.flatMap((f) => f.placements.map((p) => p.tileId));
    expect(new Set(ids).size).toBe(160);
    for (const f of plan.frames) {
      for (const p of f.placements) {
        expect(p.xMm).toBeGreaterThanOrEqual(LF_CUT_KEEP_OUT_MM - 1e-9);
        expect(p.yMm).toBeGreaterThanOrEqual(LF_CUT_KEEP_OUT_MM - 1e-9);
        expect(p.xMm + p.widthMm).toBeLessThanOrEqual(370 - LF_CUT_KEEP_OUT_MM + 1e-9);
        expect(p.yMm + p.heightMm).toBeLessThanOrEqual(1000 - LF_CUT_KEEP_OUT_MM + 1e-9);
      }
      for (let i = 0; i < f.placements.length; i++) {
        for (let j = i + 1; j < f.placements.length; j++) {
          const a = f.placements[i]!;
          const b = f.placements[j]!;
          const sepX = Math.max(b.xMm - (a.xMm + a.widthMm), a.xMm - (b.xMm + b.widthMm));
          const sepY = Math.max(b.yMm - (a.yMm + a.heightMm), a.yMm - (b.yMm + b.heightMm));
          expect(Math.max(sepX, sepY)).toBeGreaterThanOrEqual(LF_CUT_GAP_MM - 1e-6);
        }
      }
    }
  });

  it("is deterministic: input order does not matter, file names sorted naturally", () => {
    const tiles = stickers(30);
    const a = planCutFrames(tiles);
    const b = planCutFrames([...tiles].reverse());
    expect(b).toEqual(a);
    const order = a.frames[0]!.placements.map((p) => p.fileId);
    expect(order.slice(0, 11)).toEqual(Array.from({ length: 11 }, (_, i) => `f10898-${i + 1}`));
  });

  it("groups per order: two orders stacked on one frame, each with its box", () => {
    const plan = planCutFrames([...stickers(10, 20001, 50, 50, "l2"), ...stickers(5, 20000, 50, 50, "l1")]);
    expect(plan.frames).toHaveLength(1);
    const f = plan.frames[0]!;
    expect(f.groups.map((g) => g.orderNumber)).toEqual([20000, 20001]);
    const [g1, g2] = f.groups;
    expect(g2!.yMm).toBeGreaterThan(g1!.yMm + g1!.heightMm);
    expect(cutFrameNumberLabel(plan, 0)).toBe("20000-1");
  });

  it("mixed sizes in one order use MaxRects and stay inside the frame", () => {
    const tiles = [...stickers(6, 5, 120, 80, "a"), ...stickers(9, 5, 40, 40, "b")].map((t, i) => ({ ...t, id: `${t.id}-${i}` }));
    const plan = planCutFrames(tiles);
    const placed = plan.frames.flatMap((f) => f.placements);
    expect(placed).toHaveLength(15);
    expect(plan.unplacedTileIds).toEqual([]);
  });

  it("pieces larger than a frame are reported, not placed", () => {
    const plan = planCutFrames(stickers(1, 1, 400, 400));
    expect(plan.frames).toHaveLength(0);
    expect(plan.unplacedTileIds).toHaveLength(1);
  });

  it("frame length setting changes rows per frame", () => {
    const plan = planCutFrames(stickers(75), { frameLengthMm: 500 });
    // (460 + 3) / 38 = 12 rows → 36 per frame.
    expect(plan.frames.map((f) => f.placements.length)).toEqual([36, 36, 3]);
  });

  it("plans 1000 bulk files quickly", () => {
    const lines = [
      {
        orderLineId: "bulk",
        orderNumber: 1,
        lineIndex: 1,
        widthMm: 100,
        heightMm: 35,
        quantity: 1000,
        files: Array.from({ length: 1000 }, (_, i) => ({ id: `f${i}`, fileName: `sticker-${i + 1}.png`, copies: 3 })),
      },
    ];
    const t0 = Date.now();
    const tiles = cutFrameTilesFromLines(lines);
    // Bulk line: one piece per file whatever `copies` says.
    expect(tiles).toHaveLength(1000);
    const plan = planCutFrames(tiles);
    expect(plan.frames).toHaveLength(14);
    expect(plan.frames[0]!.placements[1]!.fileId).toBe("f1");
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it("a line with one file and quantity N repeats it N times", () => {
    const tiles = cutFrameTilesFromLines([
      { orderLineId: "x", orderNumber: 7, lineIndex: 1, widthMm: 50, heightMm: 50, quantity: 12, files: [{ id: "only", fileName: "logo.png", copies: 1 }] },
    ]);
    expect(tiles).toHaveLength(12);
    expect(new Set(tiles.map((t) => t.fileId))).toEqual(new Set(["only"]));
    expect(planCutFrames(tiles).frames[0]!.fileIds).toEqual(["only"]);
  });
});
