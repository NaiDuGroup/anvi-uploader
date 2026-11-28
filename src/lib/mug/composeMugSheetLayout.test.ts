import { describe, expect, it } from "vitest";
import { pxToCm } from "@/lib/printDimensions";
import {
  MUG_SHEET_DPI,
  buildMugSheetFileName,
  computeMugSheetLayout,
  mugCutBoxCm,
  mugDesignAspect,
  mugDesignPx,
  mugSheetCapacity,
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

  it("puts a 17 x 7 cm tail sheet on the last slots", () => {
    const full = computeMugSheetLayout({ count: 4, designSize: SMALL });
    const tail = computeMugSheetLayout({ count: 1, designSize: SMALL });
    expect(tail.slots).toEqual([full.slots[3]]);
    expect(computeMugSheetLayout({ count: 3, designSize: SMALL }).slots).toEqual(
      full.slots.slice(1),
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
