import { describe, expect, it } from "vitest";
import { dtfPrintSize } from "./dtfPrintSize";

const DPI300 = 300 / 2.54;
const px = (cm: number): number => Math.round(cm * DPI300);

describe("dtfPrintSize", () => {
  it("prints a 21×25 file 1:1 in an A4 zone (order 11419)", () => {
    const size = dtfPrintSize({
      zone: { widthCm: 21, heightCm: 30 },
      canvas: { width: 2480, height: 2953 },
      ink: { width: 2480, height: 2953 },
      unitsPerCm: DPI300,
    });
    expect(size.widthCm).toBeCloseTo(21, 1);
    expect(size.heightCm).toBeCloseTo(25, 1);
  });

  it("ignores the margins around an 11×4 logo (order 11477)", () => {
    const size = dtfPrintSize({
      zone: { widthCm: 11, heightCm: 4 },
      canvas: { width: 1358, height: 531 },
      ink: { width: px(11), height: px(4) },
      unitsPerCm: DPI300,
    });
    expect(size.widthCm).toBeCloseTo(11, 1);
    expect(size.heightCm).toBeCloseTo(4, 1);
  });

  it("keeps intentional margins when the canvas has the zone's proportions", () => {
    const size = dtfPrintSize({
      zone: { widthCm: 21, heightCm: 30 },
      canvas: { width: 2100, height: 3000 },
      ink: { width: 1000, height: 500 },
      unitsPerCm: null,
    });
    expect(size).toEqual({ widthCm: 10, heightCm: 5 });
  });

  it("prints an A4 landscape file landscape in an A4 portrait zone", () => {
    const size = dtfPrintSize({
      zone: { widthCm: 21, heightCm: 30 },
      canvas: { width: px(29.7), height: px(21) },
      ink: { width: px(29.7), height: px(21) },
      unitsPerCm: DPI300,
    });
    expect(size.widthCm).toBeCloseTo(29.7, 1);
    expect(size.heightCm).toBeCloseTo(21, 1);
  });

  it("fits any other file into the zone without stretching", () => {
    for (const unitsPerCm of [null, 72 / 2.54, DPI300]) {
      const size = dtfPrintSize({
        zone: { widthCm: 10, heightCm: 15 },
        canvas: { width: 800, height: 800 },
        ink: { width: 400, height: 200 },
        unitsPerCm,
      });
      expect(size).toEqual({ widthCm: 10, heightCm: 5 });
    }
  });
});
