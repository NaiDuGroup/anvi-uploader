import { describe, expect, it } from "vitest";
import { LAYOUT_MIN_DPI, layoutTarget, validateLayoutSize } from "./imageDimensions";

describe("imageDimensions.validateLayoutSize", () => {
  const expected = layoutTarget(21, 9.6, 300);

  it("the target keeps its centimetres next to the pixels", () => {
    expect(expected).toEqual({ width: 2480, height: 1134, widthCm: 21, heightCm: 9.6, dpi: 300 });
  });

  it("accepts an exact match", () => {
    expect(validateLayoutSize(expected, expected).ok).toBe(true);
  });

  it("accepts a ±2 % drift on both axes", () => {
    expect(
      validateLayoutSize(
        { width: 2480 + 49, height: 1134 - 22 },
        expected,
      ).ok,
    ).toBe(true);
  });

  it("rejects when one axis is well over the tolerance", () => {
    const result = validateLayoutSize(
      { width: 3000, height: 1134 },
      expected,
    );
    expect(result.ok).toBe(false);
    expect(result.actual).toEqual({ width: 3000, height: 1134 });
    expect(result.expected).toEqual(expected);
  });

  it("respects a custom tolerance", () => {
    const within = validateLayoutSize(
      { width: 2604, height: 1134 }, // width ~5 % off: other proportions
      expected,
      0.05,
    );
    expect(within.ok).toBe(true);

    const outside = validateLayoutSize(
      { width: 2604, height: 1134 },
      expected,
      0.02,
    );
    expect(outside.ok).toBe(false);
  });

  it("right proportions pass from 150 dpi, with the dpi noted under 300", () => {
    const pen = layoutTarget(5, 0.6, 300);
    const at = (dpi: number) => layoutTarget(5, 0.6, dpi);
    expect(LAYOUT_MIN_DPI).toBe(150);
    // A file made at exactly 150 dpi (295×35) must not fall under the limit by rounding.
    expect(validateLayoutSize(at(150), pen)).toMatchObject({ ok: true, lowDpi: 150 });
    expect(validateLayoutSize(at(200), pen)).toMatchObject({ ok: true, lowDpi: 200 });
    expect(validateLayoutSize(at(140), pen)).toMatchObject({ ok: false, lowDpi: 140 });
    expect(validateLayoutSize(at(72), pen)).toMatchObject({ ok: false, lowDpi: 72 });
    for (const dpi of [300, 600]) {
      const r = validateLayoutSize(at(dpi), pen);
      expect(r.ok).toBe(true);
      expect(r.lowDpi).toBeUndefined();
    }
    // An upright notebook cover is measured by its height.
    expect(validateLayoutSize(layoutTarget(14, 21.4, 150), layoutTarget(14, 21.4, 300))).toMatchObject({ ok: true, lowDpi: 150 });
  });

  it("other proportions, a turned or an unreadable file are still refused", () => {
    const pen = layoutTarget(5, 0.6, 300);
    for (const [width, height] of [[1181, 354], [71, 591], [591, 80], [0, 0]] as const) {
      const r = validateLayoutSize({ width, height }, pen);
      expect(r.ok).toBe(false);
      expect(r.lowDpi).toBeUndefined();
    }
  });

  it("treats a zero-expected axis as invalid (defensive)", () => {
    expect(
      validateLayoutSize(
        { width: 100, height: 100 },
        { ...expected, width: 0, height: 100 },
      ).ok,
    ).toBe(false);
  });
});
