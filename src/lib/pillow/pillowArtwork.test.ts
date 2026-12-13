import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { checkPillowArtwork } from "./pillowArtwork";
import { ordinaryJpegSize, rgbPngRows } from "./rawImages";

const S27 = { widthCm: 27, heightCm: 27 };

describe("checkPillowArtwork", () => {
  it("resolution at the print size, warned under 150 dpi", () => {
    expect(checkPillowArtwork({ width: 3189, height: 3189 }, S27)).toEqual({ dpi: 300, lowRes: false, white: null, whiteCm: 0 });
    expect(checkPillowArtwork({ width: 1000, height: 1000 }, S27)).toMatchObject({ dpi: 94, lowRes: true });
    // A wide picture is limited by its long side.
    expect(checkPillowArtwork({ width: 1200, height: 800 }, S27)).toMatchObject({ dpi: 113, lowRes: true, white: "ratio", whiteCm: 4.5 });
  });

  it("a 1–2 % drift leaves a thin white strip and says so; rounding does not", () => {
    expect(checkPillowArtwork({ width: 3425, height: 3390 }, S27)).toMatchObject({ white: "edge", whiteCm: 0.14 });
    expect(checkPillowArtwork({ width: 3189, height: 3187 }, S27)).toMatchObject({ white: null });
    expect(checkPillowArtwork({ width: 0, height: 10 }, S27)).toBeNull();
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
