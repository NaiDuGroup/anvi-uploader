import { describe, expect, it } from "vitest";
import { declaredPictureSizeMm, pictureSizeOnSheet, realSizeMarginsCm, wholeSheetPictureSize, type PictureFacts } from "./wholeSheet";

const A4_PLUS = { widthCm: 22.5, heightCm: 32 };
const A3_PLUS = { widthCm: 32, heightCm: 45 };
const mm = (px: number, dpi: number): number => Math.round((px / dpi) * 254) / 10;
const pic = (w: number, h: number, dpi: number | null = null, dpiXY?: [number, number]): PictureFacts => ({
  pixelWidth: w,
  pixelHeight: h,
  dpi,
  widthMm: dpi ? mm(w, dpi) : null,
  heightMm: dpi ? mm(h, dpi) : null,
  ...(dpiXY ? { dpiXY } : {}),
});

describe("wholeSheetPictureSize", () => {
  it("the file's own dpi: A4 on A4+ (order #12029: 3508 × 2480 at 300), A3 on A3+, either way round, any dpi", () => {
    expect(wholeSheetPictureSize(pic(3508, 2480, 300), A4_PLUS)).toEqual({ widthCm: 29.7, heightCm: 21 });
    expect(wholeSheetPictureSize(pic(2480, 3508, 300), A4_PLUS)).toEqual({ widthCm: 21, heightCm: 29.7 });
    expect(wholeSheetPictureSize(pic(1240, 1754, 150), A4_PLUS)).toEqual({ widthCm: 21, heightCm: 29.7 });
    const screen = wholeSheetPictureSize(pic(794, 1123, 96), A4_PLUS)!;
    expect(screen.widthCm).toBeCloseTo(21, 1);
    expect(screen.heightCm).toBeCloseTo(29.7, 1);
    expect(wholeSheetPictureSize(pic(4961, 3508, 300), A3_PLUS)).toEqual({ widthCm: 42, heightCm: 29.7 });
  });

  it("no dpi, or the 72 / 96 of a program that does not know: exactly A4 / A3 pixels are that paper", () => {
    for (const dpi of [null, 72, 96, 72.01]) {
      for (const [w, h] of [[2480, 3508], [4961, 7016], [1654, 2339], [1240, 1754], [2482, 3506]] as const) {
        expect(wholeSheetPictureSize(pic(w, h, dpi), A4_PLUS), `${w}×${h} at ${dpi}`).toEqual({ widthCm: 21, heightCm: 29.7 });
        expect(wholeSheetPictureSize(pic(h, w, dpi), A4_PLUS)).toEqual({ widthCm: 29.7, heightCm: 21 });
      }
      expect(wholeSheetPictureSize(pic(3508, 4961, dpi), A3_PLUS)).toEqual({ widthCm: 29.7, heightCm: 42 });
    }
  });

  it("not known, or not this sheet's: null (fitted to the sheet as before)", () => {
    expect(wholeSheetPictureSize(pic(4000, 3000, 72), A4_PLUS)).toBeNull();
    expect(wholeSheetPictureSize(pic(4000, 3000), A4_PLUS)).toBeNull();
    expect(wholeSheetPictureSize(pic(2483, 3508), A4_PLUS)).toBeNull();
    // A4 on A3+, A3 on A4+.
    expect(wholeSheetPictureSize(pic(2480, 3508, 300), A3_PLUS)).toBeNull();
    expect(wholeSheetPictureSize(pic(2480, 3508), A3_PLUS)).toBeNull();
    expect(wholeSheetPictureSize(pic(3508, 4961), A4_PLUS)).toBeNull();
    // A dpi somebody chose is believed: A4 pixels at 240 dpi are 26 × 37 cm.
    expect(wholeSheetPictureSize(pic(2480, 3508, 240), A4_PLUS)).toBeNull();
    // The whole sheet without a dpi: fitted, which is its size.
    expect(wholeSheetPictureSize(pic(3780, 2657), A4_PLUS)).toBeNull();
    // More than 3 % over the sheet.
    expect(wholeSheetPictureSize(pic(3780, 2800, 300), A4_PLUS)).toBeNull();
  });

  it("two different densities: each axis by its own", () => {
    // 29.7 × 21 cm scanned at 300 across, 150 down.
    const scan = pic(3508, 1240, 300, [300, 150]);
    expect(declaredPictureSizeMm(scan)).toEqual({ widthMm: 297, heightMm: 210 });
    expect(wholeSheetPictureSize(scan, A4_PLUS)).toEqual({ widthCm: 29.7, heightCm: 21 });
    // Stored, the true size is kept without the densities.
    expect(wholeSheetPictureSize({ ...pic(3508, 1240, 300), widthMm: 297, heightMm: 210 }, A4_PLUS)).toEqual({ widthCm: 29.7, heightCm: 21 });
  });
});

describe("pictureSizeOnSheet", () => {
  it("a side within rounding of the sheet's takes the sheet's; real margins and an overhang stay", () => {
    expect(pictureSizeOnSheet({ widthCm: 31.95, heightCm: 22.44 }, A4_PLUS)).toEqual({ widthCm: 32, heightCm: 22.5 });
    expect(pictureSizeOnSheet({ widthCm: 22.44, heightCm: 32.4 }, A4_PLUS)).toEqual({ widthCm: 22.5, heightCm: 32.4 });
    expect(pictureSizeOnSheet({ widthCm: 29.7, heightCm: 21 }, A4_PLUS)).toEqual({ widthCm: 29.7, heightCm: 21 });
    // Exactly the sizes the margins hint is silent about.
    expect(realSizeMarginsCm({ widthCm: 31.95, heightCm: 22.44 }, A4_PLUS)).toBeNull();
  });
});
