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
        zone: { widthCm: 15, heightCm: 10 },
        canvas: { width: 800, height: 800 },
        ink: { width: 400, height: 100 },
        unitsPerCm,
      });
      expect(size).toEqual({ widthCm: 15, heightCm: 3.75 });
    }
  });

  it("fits ink that lies the other way into the turned zone: the film has no up", () => {
    for (const unitsPerCm of [null, 72 / 2.54, DPI300]) {
      const size = dtfPrintSize({
        zone: { widthCm: 10, heightCm: 15 },
        canvas: { width: 800, height: 800 },
        ink: { width: 400, height: 200 },
        unitsPerCm,
      });
      expect(size).toEqual({ widthCm: 15, heightCm: 7.5 });
    }
  });

  it("prints a 3:2 landscape photo 30×20 in an A4 portrait zone, not 21×14", () => {
    for (const unitsPerCm of [null, 72 / 2.54]) {
      const size = dtfPrintSize({
        zone: { widthCm: 21, heightCm: 30 },
        canvas: { width: 3000, height: 2000 },
        ink: { width: 3000, height: 2000 },
        unitsPerCm,
      });
      expect(size.widthCm).toBeCloseTo(30, 6);
      expect(size.heightCm).toBeCloseTo(20, 6);
    }
  });

  it("prints a portrait file 20×30 when width and height were swapped in the order (30×21)", () => {
    const size = dtfPrintSize({
      zone: { widthCm: 30, heightCm: 21 },
      canvas: { width: 2000, height: 3000 },
      ink: { width: 2000, height: 3000 },
      unitsPerCm: null,
    });
    expect(size.widthCm).toBeCloseTo(20, 6);
    expect(size.heightCm).toBeCloseTo(30, 6);
  });

  it("fills a 10×30 strip with a turned 3000×1050 file (28.6×10, not 10×3.5)", () => {
    const size = dtfPrintSize({
      zone: { widthCm: 10, heightCm: 30 },
      canvas: { width: 3000, height: 1050 },
      ink: { width: 3000, height: 1050 },
      unitsPerCm: null,
    });
    expect(size.widthCm).toBeCloseTo(28.571, 2);
    expect(size.heightCm).toBeCloseTo(10, 6);
  });

  it("keeps a nearly square file in the zone as typed", () => {
    const size = dtfPrintSize({
      zone: { widthCm: 21, heightCm: 30 },
      canvas: { width: 1050, height: 1000 },
      ink: { width: 1050, height: 1000 },
      unitsPerCm: null,
    });
    expect(size.widthCm).toBeCloseTo(21, 6);
    expect(size.heightCm).toBeCloseTo(20, 6);
  });

  it("fits trimmed ink of a transparent file into the turned zone too", () => {
    const size = dtfPrintSize({
      zone: { widthCm: 11, heightCm: 30 },
      canvas: { width: 4000, height: 4000 },
      ink: { width: 3000, height: 1000 },
      unitsPerCm: null,
    });
    expect(size.widthCm).toBeCloseTo(30, 6);
    expect(size.heightCm).toBeCloseTo(10, 6);
  });
});
