import { describe, expect, it } from "vitest";
import {
  LF_CUT_GAP_MM,
  LF_CUT_KEEP_OUT_MM,
  cutFrameNumberLabel,
  cutFrameRollParts,
  cutRollFileLabel,
  shortCutFrameLengthMm,
  cutFrameTilesFromLines,
  cutFramesForUniformPieces,
  planCutFrames,
  type CutFramePlan,
  type CutFrameTile,
} from "./lfCutFrames";
import { packTilesOnSheets } from "./lfSheetLayoutPack";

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
    // Last frame cut short: 9 rows = 9 × 35 + 8 × 3 = 339 mm + 2 × (20 keep-out + 2 box) = 383 → 390 mm, same x.
    expect(plan.frames.slice(0, 13).every((f) => f.lengthMm === 1000)).toBe(true);
    expect(plan.frames[13]!.lengthMm).toBe(390);
    expect(plan.frames[13]!.placements[0]!.xMm).toBeCloseTo(32, 6);
    expect(plan.frames[13]!.placements[0]!.yMm).toBeCloseTo(25.5, 6);
    // Its order box keeps the 2 mm padding inside the keep-out.
    expect(plan.frames[13]!.groups[0]!.yMm).toBeCloseTo(23.5, 6);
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

/** Every piece once, inside its frame's keep-out, ≥ 3 mm from every other piece. */
function expectValidPlan(plan: CutFramePlan, pieces: number): void {
  const ids = plan.frames.flatMap((f) => f.placements.map((p) => p.tileId));
  expect(ids).toHaveLength(pieces);
  expect(new Set(ids).size).toBe(pieces);
  for (const f of plan.frames) {
    for (const p of f.placements) {
      expect(p.xMm).toBeGreaterThanOrEqual(LF_CUT_KEEP_OUT_MM - 1e-9);
      expect(p.yMm).toBeGreaterThanOrEqual(LF_CUT_KEEP_OUT_MM - 1e-9);
      expect(p.xMm + p.widthMm).toBeLessThanOrEqual(plan.frameWidthMm - LF_CUT_KEEP_OUT_MM + 1e-9);
      expect(p.yMm + p.heightMm).toBeLessThanOrEqual(f.lengthMm - LF_CUT_KEEP_OUT_MM + 1e-9);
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
    // Order boxes of one frame never overlap.
    for (let i = 0; i < f.groups.length; i++) {
      for (let j = i + 1; j < f.groups.length; j++) {
        const a = f.groups[i]!;
        const b = f.groups[j]!;
        const overlap =
          a.xMm < b.xMm + b.widthMm - 1e-6 && b.xMm < a.xMm + a.widthMm - 1e-6 && a.yMm < b.yMm + b.heightMm - 1e-6 && b.yMm < a.yMm + a.heightMm - 1e-6;
        expect(overlap).toBe(false);
      }
    }
  }
}

describe("planCutFrames — pooled stream", () => {
  it("two lines 500 + 500 of one order (same size) → 13 full frames + one short frame of 25", () => {
    const plan = planCutFrames([...stickers(500, 10898, 100, 35, "line-a"), ...stickers(500, 10898, 100, 35, "line-b").map((t) => ({ ...t, lineIndex: 2, fileId: `b-${t.fileId}` }))]);
    expect(plan.frames).toHaveLength(14);
    expect(plan.frames.map((f) => f.placements.length)).toEqual([...Array(13).fill(75), 25]);
    // 9 rows: 9 × 38 − 3 + 2 × 22 = 383 → 390 mm.
    expect(plan.frames.map((f) => f.lengthMm)).toEqual([...Array(13).fill(1000), 390]);
    // Line a first, natural order; line b continues on frame 7 right after it.
    expect(plan.frames[6]!.placements[49]!.orderLineId).toBe("line-a");
    expect(plan.frames[6]!.placements[50]!.orderLineId).toBe("line-b");
    expectValidPlan(plan, 1000);
  });

  it("two orders 500 + 500 share frame 7; still 14 frames, the last one short", () => {
    const plan = planCutFrames([...stickers(500, 20001, 100, 35, "b"), ...stickers(500, 20000, 100, 35, "a")]);
    expect(plan.frames).toHaveLength(14);
    const f7 = plan.frames[6]!;
    expect(f7.groups.map((g) => g.orderNumber)).toEqual([20000, 20001]);
    expect(f7.placements.filter((p) => p.orderNumber === 20000)).toHaveLength(50);
    // 50 = 17 rows (643 mm) + 8 mm → 309 mm left = 8 rows of the next order.
    expect(f7.placements.filter((p) => p.orderNumber === 20001)).toHaveLength(24);
    expect(plan.frames[13]!.placements).toHaveLength(26);
    expect(plan.frames[13]!.lengthMm).toBe(390);
    expect(cutFrameNumberLabel(plan, 13)).toBe("20001-14");
    expectValidPlan(plan, 1000);
  });

  it("80 + 40 of two orders → 75 + 45 on 2 frames, the second 660 mm", () => {
    const plan = planCutFrames([...stickers(80, 30001, 100, 35, "a"), ...stickers(40, 30002, 100, 35, "b")]);
    expect(plan.frames.map((f) => f.placements.length)).toEqual([75, 45]);
    // 5 left of A = 2 rows (73 mm), 8 mm, B = 14 rows (529 mm): 610 + 44 = 654 → 660.
    expect(plan.frames.map((f) => f.lengthMm)).toEqual([1000, 660]);
    expect(plan.frames[1]!.groups.map((g) => g.orderNumber)).toEqual([30001, 30002]);
    expect(plan.frames[1]!.placements.every((p) => !p.rotated)).toBe(true);
    expectValidPlan(plan, 120);
  });

  it("mixed sizes of several orders: every piece once, no box overlaps, about as few frames as free MaxRects", () => {
    const tiles = [
      ...stickers(3, 1, 200, 150, "big"),
      ...stickers(50, 2, 40, 40, "small"),
      ...stickers(7, 3, 120, 80, "mid"),
      ...stickers(120, 4, 60, 25, "label"),
      ...stickers(30, 5, 90, 90, "sq"),
      ...stickers(11, 6, 250, 60, "long"),
    ].map((t) => ({ ...t, fileId: `${t.orderNumber}-${t.fileId}` }));
    const plan = planCutFrames(tiles);
    expectValidPlan(plan, tiles.length);
    // Free MaxRects (orders mixed at will) is a lower-bound-ish reference.
    const free = packTilesOnSheets(
      tiles.map((t) => ({ id: t.id, label: t.fileName, widthCm: t.widthMm / 10, heightCm: t.heightMm / 10, allowRotate: true })),
      { sheetWidthCm: 37, sheetHeightCm: 100, marginMm: 20 },
      0.3,
    ).sheets.length;
    expect(plan.frames.length).toBeLessThanOrEqual(free + 1);
    // Orders stay contiguous: along the stream the order number never goes back.
    const seq = plan.frames.flatMap((f) => f.placements.map((p) => p.orderNumber));
    expect(seq).toEqual([...seq].sort((a, b) => a - b));
  });

  it("a small run sits beside a narrow tall block instead of under it", () => {
    const plan = planCutFrames([...stickers(1, 1, 160, 400, "tall"), ...stickers(4, 2, 60, 40, "small")]);
    expect(plan.frames).toHaveLength(1);
    const [a, b] = plan.frames[0]!.groups;
    expect(b!.orderNumber).toBe(2);
    expect(b!.yMm).toBeLessThan(a!.yMm + a!.heightMm);
    expectValidPlan(plan, 5);
  });

  it("short frame: content + 2 × (20 keep-out + 2 box) rounded up to 10 mm, min 150, full length when it saves < 50 mm", () => {
    expect(shortCutFrameLengthMm(339, 1000)).toBe(390);
    expect(shortCutFrameLengthMm(35, 1000)).toBe(150);
    expect(shortCutFrameLengthMm(947, 1000)).toBe(1000);
    expect(shortCutFrameLengthMm(900, 1000)).toBe(950);
    expect(shortCutFrameLengthMm(230, 300)).toBe(300);
    expect(shortCutFrameLengthMm(200, 300)).toBe(250);
    const one = planCutFrames(stickers(75));
    expect(one.frames[0]!.lengthMm).toBe(1000);
    const few = planCutFrames(stickers(2));
    expect(few.frames[0]!.lengthMm).toBe(150);
    expect(few.frames[0]!.placements[0]!.yMm).toBeCloseTo(20 + (110 - 35) / 2, 6);
  });
});

describe("cutFrameRollParts", () => {
  const planOf = (n: number, lastLength = 380): CutFramePlan => ({
    frameWidthMm: 370,
    frameLengthMm: 1000,
    keepOutMm: 20,
    gapMm: 3,
    unplacedTileIds: [],
    frames: Array.from({ length: n }, (_, i) => ({
      index: i,
      lengthMm: i === n - 1 ? lastLength : 1000,
      placements: [{ tileId: `t${i}`, fileId: "f", orderLineId: "l", orderNumber: 10898, xMm: 30, yMm: 30, widthMm: 10, heightMm: 10, rotated: false }],
      groups: [],
      fileIds: ["f"],
    })),
  });

  it("13 frames fit one 4930 mm roll file; 14 split evenly 7 + 7; every file ≤ 5000 mm", () => {
    expect(cutFrameRollParts(planOf(13)).map((p) => [p.frameIndexes.length, p.lengthMm])).toEqual([[13, 4930]]);
    const p14 = cutFrameRollParts(planOf(14));
    expect(p14.map((p) => p.frameIndexes)).toEqual([
      [0, 1, 2, 3, 4, 5, 6],
      [7, 8, 9, 10, 11, 12, 13],
    ]);
    expect(p14.map((p) => p.lengthMm)).toEqual([2650, 2650]);
    for (const n of [1, 27, 40, 100]) {
      const parts = cutFrameRollParts(planOf(n));
      expect(parts.flatMap((p) => p.frameIndexes)).toEqual(Array.from({ length: n }, (_, i) => i));
      expect(parts.every((p) => p.lengthMm <= 5000)).toBe(true);
    }
    expect(cutFrameRollParts(planOf(27)).map((p) => p.frameIndexes.length)).toEqual([9, 9, 9]);
  });

  it("page width = longest frame of the file; names «10898-ROLL-k-framesA-B»", () => {
    const plan = planOf(14);
    const parts = cutFrameRollParts(plan);
    expect(parts.map((p) => p.widthMm)).toEqual([1000, 1000]);
    expect(cutFrameRollParts(planOf(1, 420))[0]!.widthMm).toBe(420);
    expect(cutRollFileLabel(plan, parts[1]!)).toBe("10898-ROLL-2-frames8-14");
  });
});
