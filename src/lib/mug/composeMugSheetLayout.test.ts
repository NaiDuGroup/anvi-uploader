import { describe, expect, it } from "vitest";
import { pxToCm } from "@/lib/printDimensions";
import {
  MUG_SHEET_DPI,
  buildMugSheetFileName,
  computeMugMixedSheetLayout,
  computeMugSheetLayout,
  computeMugSheetPlacement,
  mugCutBoxCm,
  mugMixedSheetCapacities,
  mugDesignAspect,
  mugDesignPx,
  mugPrintSizeTurned,
  mugSheetCapacity,
  normalizeMugPrintSize,
} from "./composeMugSheetPng";

/**
 * Golden numbers for the A4 sublimation sheet at 300 DPI. These are the
 * coordinates the workshop trims against, so they are pinned explicitly
 * rather than recomputed from the constants.
 */
describe("computeMugSheetLayout", () => {
  it("builds a 2480 x 3508 px A4 sheet at 300 DPI", () => {
    const layout = computeMugSheetLayout({ count: 2 });
    expect(layout.dpi).toBe(MUG_SHEET_DPI);
    expect(layout.sheetWidthPx).toBe(2480);
    expect(layout.sheetHeightPx).toBe(3508);
    expect(pxToCm(layout.sheetWidthPx, 300)).toBeCloseTo(21.0, 1);
    expect(pxToCm(layout.sheetHeightPx, 300)).toBeCloseTo(29.7, 1);
  });

  it("places two 24 x 9.8 cm cut boxes side by side with a 0.2 cm gap", () => {
    const layout = computeMugSheetLayout({ count: 2 });
    const [left, right] = layout.slots;

    expect(layout.slots).toHaveLength(2);
    expect(layout.gapPx).toBe(24);

    // Rotated 90°: 9.8 cm across, 24 cm down.
    for (const slot of layout.slots) {
      expect(slot.cutWidthPx).toBe(1157);
      expect(slot.cutHeightPx).toBe(2835);
      expect(pxToCm(slot.cutWidthPx, 300)).toBeCloseTo(9.8, 1);
      expect(pxToCm(slot.cutHeightPx, 300)).toBeCloseTo(24.0, 1);
    }

    expect(left!.cutXPx).toBe(71);
    expect(right!.cutXPx).toBe(1252);
    expect(right!.cutXPx - (left!.cutXPx + left!.cutWidthPx)).toBe(24);
    expect(left!.cutYPx).toBe(336);
    expect(right!.cutYPx).toBe(336);
  });

  it("centres the pair on the sheet", () => {
    const layout = computeMugSheetLayout({ count: 2 });
    const right = layout.slots[1]!;

    expect(layout.marginXPx).toBe(71);
    expect(layout.marginYPx).toBe(336);
    // Right margin may absorb one extra pixel from the floor division.
    const rightMargin =
      layout.sheetWidthPx - (right.cutXPx + right.cutWidthPx);
    expect(rightMargin).toBe(71);
    const bottomMargin =
      layout.sheetHeightPx - (right.cutYPx + right.cutHeightPx);
    expect(bottomMargin).toBe(337);
  });

  it("centres the 21 x 9.6 cm design inside its cut box", () => {
    const layout = computeMugSheetLayout({ count: 2 });
    for (const slot of layout.slots) {
      expect(slot.designWidthPx).toBe(1134);
      expect(slot.designHeightPx).toBe(2480);
      expect(slot.designXPx - slot.cutXPx).toBe(11);
      expect(slot.designYPx - slot.cutYPx).toBe(177);
      expect(pxToCm(slot.designWidthPx, 300)).toBeCloseTo(9.6, 1);
      expect(pxToCm(slot.designHeightPx, 300)).toBeCloseTo(21.0, 1);
    }
  });

  it("right-aligns the tail sheet's single box on the slot 1 coordinates", () => {
    const full = computeMugSheetLayout({ count: 2 });
    const tail = computeMugSheetLayout({ count: 1 });

    expect(tail.slots).toHaveLength(1);
    expect(tail.marginXPx).toBe(full.marginXPx);
    expect(tail.slots[0]).toEqual(full.slots[1]);
    expect(tail.slots[0]!.index).toBe(1);
    expect(tail.slots[0]!.cutXPx).toBe(1252);

    const rightMargin =
      tail.sheetWidthPx - (tail.slots[0]!.cutXPx + tail.slots[0]!.cutWidthPx);
    const leftMargin = tail.slots[0]!.cutXPx;
    expect(rightMargin).toBe(71);
    expect(leftMargin).toBeGreaterThan(rightMargin);
  });

  it("rejects counts outside 1-2 and non-integers", () => {
    expect(() => computeMugSheetLayout({ count: 0 })).toThrow(/between 1 and 2/);
    expect(() => computeMugSheetLayout({ count: 3 })).toThrow(/between 1 and 2/);
    expect(() => computeMugSheetLayout({ count: 1.5 })).toThrow(/integer/);
  });

  it("scales with DPI", () => {
    const layout = computeMugSheetLayout({ count: 2, dpi: 600 });
    expect(layout.sheetWidthPx).toBe(4961);
    expect(layout.sheetHeightPx).toBe(7016);
    expect(layout.gapPx).toBe(47);
    expect(layout.slots[0]!.cutWidthPx).toBe(2315);
  });
});

/** The small 180 ml mug: print area 17 x 7 cm. */
const SMALL = { widthCm: 17, heightCm: 7 };

describe("computeMugSheetLayout — per-mug print size", () => {
  it("gives the default layout for an explicit 21 x 9.6 cm size", () => {
    expect(
      computeMugSheetLayout({ count: 2, designSize: { widthCm: 21, heightCm: 9.6 } }),
    ).toEqual(computeMugSheetLayout({ count: 2 }));
    const layout = computeMugSheetLayout({ count: 2 });
    expect(layout.rotated).toBe(true);
    expect(layout.capacity).toBe(2);
    expect(layout.cutBoxCm).toEqual({ widthCm: 24, heightCm: 9.8 });
  });

  it("falls back to 21 x 9.6 cm for a missing or broken size", () => {
    const def = computeMugSheetLayout({ count: 2 });
    expect(computeMugSheetLayout({ count: 2, designSize: null })).toEqual(def);
    expect(
      computeMugSheetLayout({ count: 2, designSize: { widthCm: 0, heightCm: 7 } }),
    ).toEqual(def);
  });

  it("reads a size typed the other way round with the wrap along the width (9.6 x 21 = 21 x 9.6)", () => {
    expect(mugPrintSizeTurned({ widthCm: 9.6, heightCm: 21 })).toBe(true);
    expect(mugPrintSizeTurned({ widthCm: 21, heightCm: 9.6 })).toBe(false);
    expect(normalizeMugPrintSize({ widthCm: 9.6, heightCm: 21 })).toEqual({ widthCm: 21, heightCm: 9.6 });
    expect(normalizeMugPrintSize({ widthCm: 7, heightCm: 17 })).toEqual({ widthCm: 17, heightCm: 7 });
    // Before: 1 per A4 and the 1.5 cm seam allowance on the 21 cm sides (a 12.6 x 21.2 box).
    expect(mugSheetCapacity({ widthCm: 9.6, heightCm: 21 })).toBe(2);
    expect(mugSheetCapacity({ widthCm: 7, heightCm: 17 })).toBe(4);
    expect(mugCutBoxCm({ widthCm: 9.6, heightCm: 21 })).toEqual({ widthCm: 24, heightCm: 9.8 });
    expect(computeMugSheetLayout({ count: 2, designSize: { widthCm: 9.6, heightCm: 21 } })).toEqual(
      computeMugSheetLayout({ count: 2 }),
    );
    expect(computeMugSheetPlacement({ sizes: [{ widthCm: 9.6, heightCm: 21 }, { widthCm: 21, heightCm: 9.6 }] }).mixed).toBe(false);
  });

  it("adds the same allowance to 17 x 7 cm: a 20 x 7.2 cm cut box", () => {
    expect(mugCutBoxCm(SMALL)).toEqual({ widthCm: 20, heightCm: 7.2 });
    const layout = computeMugSheetLayout({ count: 4, designSize: SMALL });
    expect(layout.cutBoxCm).toEqual({ widthCm: 20, heightCm: 7.2 });
    for (const slot of layout.slots) {
      expect(slot.cutWidthPx).toBe(2362);
      expect(slot.cutHeightPx).toBe(850);
      expect(pxToCm(slot.cutWidthPx, 300)).toBeCloseTo(20, 1);
      expect(pxToCm(slot.cutHeightPx, 300)).toBeCloseTo(7.2, 1);
      expect(slot.designWidthPx).toBe(2008);
      expect(slot.designHeightPx).toBe(827);
      expect(slot.designXPx - slot.cutXPx).toBe(177);
      expect(slot.designYPx - slot.cutYPx).toBe(11);
    }
  });

  it("stacks four 17 x 7 cm mugs upright on one A4, 0.2 cm apart, centred", () => {
    expect(mugSheetCapacity(SMALL)).toBe(4);
    const layout = computeMugSheetLayout({ count: 4, designSize: SMALL });
    expect(layout.rotated).toBe(false);
    expect(layout.columns).toBe(1);
    expect(layout.rows).toBe(4);
    expect(layout.capacity).toBe(4);
    expect(layout.slots.map((s) => s.index)).toEqual([0, 1, 2, 3]);
    expect(layout.slots.map((s) => s.cutXPx)).toEqual([59, 59, 59, 59]);
    expect(layout.slots.map((s) => s.cutYPx)).toEqual([18, 892, 1766, 2640]);
    for (let i = 1; i < 4; i += 1) {
      const prev = layout.slots[i - 1]!;
      expect(layout.slots[i]!.cutYPx - (prev.cutYPx + prev.cutHeightPx)).toBe(24);
    }
    const last = layout.slots[3]!;
    expect(layout.sheetWidthPx - (last.cutXPx + last.cutWidthPx)).toBe(59);
    expect(layout.sheetHeightPx - (last.cutYPx + last.cutHeightPx)).toBe(18);
  });

  it("fills a 17 x 7 cm tail sheet from the top (printed on offcuts)", () => {
    const full = computeMugSheetLayout({ count: 4, designSize: SMALL });
    const tail = computeMugSheetLayout({ count: 1, designSize: SMALL });
    expect(tail.slots).toEqual([full.slots[0]]);
    expect(tail.slots[0]!.cutYPx).toBe(18);
    expect(computeMugSheetLayout({ count: 2, designSize: SMALL }).slots).toEqual(full.slots.slice(0, 2));
    expect(computeMugSheetLayout({ count: 3, designSize: SMALL }).slots).toEqual(
      full.slots.slice(0, 3),
    );
  });

  it("caps the count at the size's capacity", () => {
    expect(() => computeMugSheetLayout({ count: 5, designSize: SMALL })).toThrow(
      /between 1 and 4/,
    );
    expect(mugSheetCapacity()).toBe(2);
  });

  it("rejects a print size that does not fit A4", () => {
    expect(mugSheetCapacity({ widthCm: 30, heightCm: 10 })).toBe(0);
    expect(() =>
      computeMugSheetLayout({ count: 1, designSize: { widthCm: 30, heightCm: 10 } }),
    ).toThrow(/does not fit/);
  });

  it("checks the aspect ratio against the mug's own size", () => {
    expect(mugDesignAspect(undefined)).toBeCloseTo(21 / 9.6, 6);
    expect(mugDesignAspect(SMALL)).toBeCloseTo(17 / 7, 6);
    expect(mugDesignPx(300, SMALL)).toEqual({ width: 2008, height: 827 });
  });
});

describe("mixed print sizes on one sheet", () => {
  const BIG = { widthCm: 21, heightCm: 9.6 };

  it("a sheet of one size keeps today's grid exactly", () => {
    for (const [size, count] of [
      [BIG, 1],
      [BIG, 2],
      [SMALL, 1],
      [SMALL, 3],
      [SMALL, 4],
    ] as const) {
      const grid = computeMugSheetLayout({ count, designSize: size });
      const placement = computeMugSheetPlacement({ sizes: Array(count).fill(size) });
      expect(placement.mixed).toBe(false);
      expect(placement.slots).toEqual(
        grid.slots.map((slot) => ({ ...slot, rotated: grid.rotated, designSizeCm: size })),
      );
    }
    // Missing sizes are the default mug, not a mix.
    expect(computeMugSheetPlacement({ sizes: [null, BIG] }).mixed).toBe(false);
  });

  it("only one of each fits side by side: 21 x 9.6 + 17 x 7", () => {
    expect(mugMixedSheetCapacities([BIG, SMALL])).toEqual([[1, 1]]);
  });

  it("puts one standard and one 180 ml mug on one A4, both turned, centred", () => {
    const p = computeMugMixedSheetLayout({ sizes: [BIG, SMALL] });
    expect(p.mixed).toBe(true);
    expect(p.sheetWidthPx).toBe(2480);
    expect(p.sheetHeightPx).toBe(3508);
    const [big, small] = p.slots;

    // Standard mug: the same 9.8 x 24 cm turned box as on its own sheet.
    expect(big).toMatchObject({
      rotated: true,
      designSizeCm: BIG,
      cutWidthPx: 1157,
      cutHeightPx: 2835,
      designWidthPx: 1134,
      designHeightPx: 2480,
      cutYPx: 336,
    });
    // Small mug: 7.2 x 20 cm, turned the same way.
    expect(small).toMatchObject({
      rotated: true,
      designSizeCm: SMALL,
      cutWidthPx: 850,
      cutHeightPx: 2362,
      designWidthPx: 827,
      designHeightPx: 2008,
    });
    // 0.2 cm apart, the pair centred across the sheet, each centred top to bottom.
    expect(small!.cutXPx - (big!.cutXPx + big!.cutWidthPx)).toBe(24);
    const left = big!.cutXPx;
    const right = p.sheetWidthPx - (small!.cutXPx + small!.cutWidthPx);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    expect(left).toBe(224);
    const top = small!.cutYPx;
    const bottom = p.sheetHeightPx - (small!.cutYPx + small!.cutHeightPx);
    expect(Math.abs(top - bottom)).toBeLessThanOrEqual(1);
    // Each design centred in its own cut box.
    for (const slot of p.slots) {
      expect(slot.designXPx - slot.cutXPx).toBe(Math.floor((slot.cutWidthPx - slot.designWidthPx) / 2));
      expect(slot.designYPx - slot.cutYPx).toBe(Math.floor((slot.cutHeightPx - slot.designHeightPx) / 2));
    }
    // Inside the sheet, no overlap.
    expect(small!.cutXPx + small!.cutWidthPx).toBeLessThanOrEqual(p.sheetWidthPx);
  });

  it("keeps the input order of slots and orders columns by first appearance", () => {
    const p = computeMugSheetPlacement({ sizes: [SMALL, BIG] });
    expect(p.mixed).toBe(true);
    expect(p.slots[0]!.designSizeCm).toEqual(SMALL);
    expect(p.slots[1]!.designSizeCm).toEqual(BIG);
    expect(p.slots[0]!.cutXPx).toBeLessThan(p.slots[1]!.cutXPx);
  });

  it("refuses a mix that does not fit one sheet", () => {
    expect(() => computeMugMixedSheetLayout({ sizes: [BIG, BIG, SMALL] })).toThrow(/do not fit/);
    expect(() => computeMugMixedSheetLayout({ sizes: [BIG, SMALL, SMALL] })).toThrow(/do not fit/);
  });

  it("stacks several boxes of a smaller size in one column", () => {
    // A hypothetical 10 x 5 cm print next to the standard mug: 13 x 5.2 cm boxes.
    const MINI = { widthCm: 10, heightCm: 5 };
    const caps = mugMixedSheetCapacities([BIG, MINI]);
    expect(caps.length).toBeGreaterThan(0);
    const best = caps.reduce((a, b) => (b[1]! > a[1]! && b[0]! >= 1 ? b : a));
    const sizes = [BIG, ...Array(best[1]).fill(MINI)];
    const p = computeMugMixedSheetLayout({ sizes });
    const boxes = p.slots;
    for (let i = 0; i < boxes.length; i += 1) {
      const a = boxes[i]!;
      expect(a.cutXPx).toBeGreaterThanOrEqual(0);
      expect(a.cutYPx).toBeGreaterThanOrEqual(0);
      expect(a.cutXPx + a.cutWidthPx).toBeLessThanOrEqual(p.sheetWidthPx);
      expect(a.cutYPx + a.cutHeightPx).toBeLessThanOrEqual(p.sheetHeightPx);
      for (let j = i + 1; j < boxes.length; j += 1) {
        const b = boxes[j]!;
        const apart =
          a.cutXPx + a.cutWidthPx + p.gapPx <= b.cutXPx ||
          b.cutXPx + b.cutWidthPx + p.gapPx <= a.cutXPx ||
          a.cutYPx + a.cutHeightPx + p.gapPx <= b.cutYPx ||
          b.cutYPx + b.cutHeightPx + p.gapPx <= a.cutYPx;
        expect(apart).toBe(true);
      }
    }
  });
});

describe("mugDesignPx", () => {
  it("returns the unrotated 21 x 9.6 cm artwork size", () => {
    expect(mugDesignPx()).toEqual({ width: 2480, height: 1134 });
  });
});

describe("buildMugSheetFileName", () => {
  const date = new Date(2026, 9, 5);

  it("keys slots by order number", () => {
    expect(buildMugSheetFileName([8231, 8244], date)).toBe(
      "mug-sheet_8231_8244_20261005.png",
    );
  });

  it("falls back to the slot position when the order is unknown", () => {
    expect(buildMugSheetFileName([null, 8244], date)).toBe(
      "mug-sheet_slot1_8244_20261005.png",
    );
  });

  it("handles a single-tile tail sheet", () => {
    expect(buildMugSheetFileName([8231], date)).toBe(
      "mug-sheet_8231_20261005.png",
    );
  });
});
