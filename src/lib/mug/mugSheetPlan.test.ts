import { describe, expect, it } from "vitest";
import { oneSizePerSheetCount, planMugSheets } from "./mugSheetPlan";

/** Standard (2 per sheet) and 180 ml (4 per sheet); one of each fits together. */
const CAPS = [2, 4];
const MIXED = [[1, 1]];
const count = (big: number, small: number) => planMugSheets([big, small], CAPS, MIXED).length;

describe("planMugSheets", () => {
  it("gives the owner's page counts", () => {
    expect(count(1, 1)).toBe(1);
    expect(count(1, 5)).toBe(2);
    expect(count(3, 1)).toBe(2);
    expect(count(2, 2)).toBe(2);
    expect(count(0, 0)).toBe(0);
  });

  it("mixes only when that saves a sheet", () => {
    const plan = planMugSheets([2, 2], CAPS, MIXED);
    expect(plan.every((s) => !s.mixed)).toBe(true);
    expect(planMugSheets([1, 2], CAPS, MIXED).every((s) => !s.mixed)).toBe(true);
    expect(planMugSheets([1, 1], CAPS, MIXED)).toEqual([{ counts: [1, 1], mixed: true }]);
  });

  it("never has more sheets than one size per sheet, and places every mug", () => {
    for (let a = 0; a <= 12; a += 1) {
      for (let b = 0; b <= 12; b += 1) {
        const plan = planMugSheets([a, b], CAPS, MIXED);
        expect(plan.length).toBeLessThanOrEqual(oneSizePerSheetCount([a, b], CAPS));
        expect(plan.reduce((n, s) => n + s.counts[0]!, 0)).toBe(a);
        expect(plan.reduce((n, s) => n + s.counts[1]!, 0)).toBe(b);
        for (const s of plan) {
          expect(s.counts[0]).toBeLessThanOrEqual(2);
          expect(s.counts[1]).toBeLessThanOrEqual(4);
          if (s.mixed) expect(s.counts).toEqual([1, 1]);
        }
      }
    }
  });

  it("finds the fewest sheets even when full one-size sheets are not the answer", () => {
    // Made-up geometry: a sheet holds 2 A, 4 B, or 1 A + 3 B together.
    // 2 A + 6 B: two mixed sheets beat A-sheet + B-sheet + B tail.
    expect(oneSizePerSheetCount([2, 6], [2, 4])).toBe(3);
    const plan = planMugSheets([2, 6], [2, 4], [[1, 3]]);
    expect(plan).toHaveLength(2);
  });

  it("handles big batches without blowing up", () => {
    const plan = planMugSheets([301, 405], CAPS, MIXED);
    expect(plan.length).toBe(oneSizePerSheetCount([301, 405], CAPS) - 1);
  });

  it("rejects a size that does not fit", () => {
    expect(() => planMugSheets([1], [0], [])).toThrow(/does not fit/);
  });
});
