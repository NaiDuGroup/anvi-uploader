import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { pillowSheetCapacity } from "./composePillowSheetPng";
import { checkPillowArtwork, pillowArtworkSize, pillowFileShrink, pillowFilesProblem } from "./pillowArtwork";
import { ordinaryJpegSize, rgbPngRows } from "./rawImages";

describe("print size of a pillow picture", () => {
  const size = (width: number, height: number) => {
    const s = pillowArtworkSize({ width, height });
    return s && [s.widthCm, s.heightCm];
  };
  it("its own proportions, as large as fits 29 × 36 cm either way round", () => {
    expect(size(3425, 3425)).toEqual([29, 29]);
    expect(size(3425, 4252)).toEqual([29, 36]);
    expect(size(4252, 3425)).toEqual([36, 29]);
    // A photo 3:4 is held by the height, A3 proportions by the height too, a 4:5 one by the width.
    expect(size(3000, 4000)).toEqual([27, 36]);
    expect(size(2000, 1000)).toEqual([36, 18]);
    expect(size(4000, 4200)).toEqual([29, 30.45]);
    expect(size(0, 10)).toBeNull();
  });

  it("every shape fits an A3 sheet with its margin", () => {
    for (const [w, h] of [[1, 1], [29, 36], [36, 29], [9, 16], [16, 9], [1, 5], [5, 1], [100, 101]] as const) {
      const s = pillowArtworkSize({ width: w * 100, height: h * 100 })!;
      expect(pillowSheetCapacity(s), `${w}:${h}`).toBeGreaterThanOrEqual(1);
      expect(s.widthCm / s.heightCm).toBeCloseTo(w / h, 1);
    }
  });

  it("resolution at that size, warned under 150 dpi", () => {
    // 40 × 40 cm of 300 dpi.
    expect(checkPillowArtwork({ width: 4724, height: 4724 })).toEqual({ size: { widthCm: 29, heightCm: 29 }, dpi: 414, lowRes: false });
    expect(checkPillowArtwork({ width: 1200, height: 800 })).toMatchObject({ dpi: 85, lowRes: true });
    expect(checkPillowArtwork({ width: 0, height: 10 })).toBeNull();
  });
});

describe("a file larger than it prints", () => {
  const shrink = (pixelWidth: number, pixelHeight: number, dpi: number | null) => pillowFileShrink({ pixelWidth, pixelHeight, dpi });
  it("40 × 40 cm at 300 dpi prints 29 × 29", () => {
    expect(shrink(4724, 4724, 300)).toEqual({ fileCm: { widthCm: 40, heightCm: 40 }, printCm: { widthCm: 29, heightCm: 29 }, shrunk: true });
  });
  it("60 × 90 prints 24 × 36, 90 × 60 prints 36 × 24", () => {
    expect(shrink(7087, 10630, 300)).toMatchObject({ fileCm: { widthCm: 60, heightCm: 90 }, printCm: { widthCm: 24, heightCm: 36 }, shrunk: true });
    expect(shrink(10630, 7087, 300)).toMatchObject({ fileCm: { widthCm: 90, heightCm: 60 }, printCm: { widthCm: 36, heightCm: 24 }, shrunk: true });
  });
  it("a file of its print size or smaller is not shrunk; half a centimetre of rounding is not news", () => {
    expect(shrink(3425, 4252, 300)).toMatchObject({ printCm: { widthCm: 29, heightCm: 36 }, shrunk: false });
    // 29.4 × 29.4 cm: within the tolerance.
    expect(shrink(3472, 3472, 300)?.shrunk).toBe(false);
    // 20 × 20 cm is enlarged to 29 × 29, never «shrunk».
    expect(shrink(2362, 2362, 300)).toMatchObject({ fileCm: { widthCm: 20, heightCm: 20 }, printCm: { widthCm: 29, heightCm: 29 }, shrunk: false });
  });
  it("unknown without a dpi or pixels", () => {
    expect(shrink(4724, 4724, null)).toBeNull();
    expect(shrink(4724, 4724, 0)).toBeNull();
    expect(shrink(0, 4724, 300)).toBeNull();
    expect(pillowFileShrink(null)).toBeNull();
  });
});

describe("image bytes that go into the PDF untouched", () => {
  const base = () => sharp({ create: { width: 64, height: 48, channels: 3, background: "#c43" } });
  const size = { width: 64, height: 48 };

  it("ordinary JPEG: baseline or progressive, sRGB or no profile", async () => {
    expect(ordinaryJpegSize(await base().jpeg().toBuffer())).toEqual(size);
    expect(ordinaryJpegSize(await base().jpeg({ progressive: true }).toBuffer())).toEqual(size);
    expect(ordinaryJpegSize(await base().jpeg().withIccProfile("srgb").toBuffer())).toEqual(size);
    expect(ordinaryJpegSize(await base().jpeg().withMetadata({ orientation: 1 }).toBuffer())).toEqual(size);
  });

  it("everything else goes through the canvas", async () => {
    const jpeg = await base().jpeg().toBuffer();
    const bad: Buffer[] = [
      await base().jpeg().withMetadata({ orientation: 6 }).toBuffer(),
      await base().toColourspace("cmyk").jpeg().toBuffer(),
      await base().toColourspace("b-w").jpeg().toBuffer(),
      await base().jpeg().withIccProfile("p3").toBuffer(),
      jpeg.subarray(0, jpeg.length - 10),
      await base().png().toBuffer(),
      Buffer.from("not a picture"),
    ];
    expect(bad.map((b) => ordinaryJpegSize(b))).toEqual(bad.map(() => null));
  });

  it("rows of an RGB PNG; none for RGBA", async () => {
    const png = rgbPngRows(await base().png().toBuffer());
    expect(png).toMatchObject(size);
    expect(png!.rows.length).toBeGreaterThan(10);
    expect(rgbPngRows(await base().ensureAlpha(0.5).png().toBuffer())).toBeNull();
  });
});

describe("pillowFilesProblem", () => {
  const f = (side?: string, fileName = "a.JPG", fileKey = "uploads/1-a.jpg") => ({ fileName, fileKey, ...(side ? { side } : {}) });
  it("one picture per printed side, nothing else", () => {
    expect(pillowFilesProblem(1, [f()])).toBeNull();
    expect(pillowFilesProblem(1, [f("front")])).toBeNull();
    expect(pillowFilesProblem(2, [f("back"), f("front")])).toBeNull();
    expect(pillowFilesProblem(1, [])).toBe("required");
    expect(pillowFilesProblem(1, [f("back")])).toBe("required");
    expect(pillowFilesProblem(2, [f("front")])).toBe("required");
    expect(pillowFilesProblem(2, [f("back"), f("back")])).toBe("required");
    expect(pillowFilesProblem(1, [f(), f()])).toBe("too_many");
    expect(pillowFilesProblem(1, [f("front"), f("back")])).toBe("too_many");
    expect(pillowFilesProblem(2, [f("front"), f("back"), f("back")])).toBe("too_many");
  });
  it("pictures only, by the name and by what was stored", () => {
    for (const ok of ["a.png", "a.jpeg", "a.webp", "фото 1.jpg"]) expect(pillowFilesProblem(1, [f("front", ok)])).toBeNull();
    for (const bad of ["a.pdf", "a.tif", "a.zip", "a", "a.jpg.exe"]) expect(pillowFilesProblem(1, [f("front", bad)]), bad).toBe("not_image");
    expect(pillowFilesProblem(1, [f("front", "a.png", "uploads/1-a.pdf")])).toBe("not_image");
  });
});
