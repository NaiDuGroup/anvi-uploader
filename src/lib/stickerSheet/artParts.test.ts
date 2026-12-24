import { describe, expect, it } from "vitest";
import { stickerArtPartsFromRgba, stickerArtTraceFromRgba, stickerPartsRasterSize, stickerResolvedCut } from "./artParts";

/** Files that are not ready sheets (those: `readySheet.test.ts`). */
const resolved = (parts: readonly number[]) => stickerResolvedCut(parts.map((p) => ({ parts: p, readySheet: false })));

/** Transparent raster with opaque black rectangles (px). */
function raster(w: number, h: number, rects: Array<[number, number, number, number]>): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (const [x0, y0, x1, y1] of rects) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d[(y * w + x) * 4 + 3] = 255;
  }
  return d;
}

describe("«Резка» · «Авто»: parts of the artwork", () => {
  // 200 × 100 px printed at 100 × 50 mm (2 px/mm).
  it("one shape → 1 part → by shape", () => {
    const n = stickerArtPartsFromRgba(raster(200, 100, [[20, 20, 180, 80]]), 200, 100, 100, 50);
    expect(n).toBe(1);
    expect(resolved([n]).mode).toBe("shape");
  });

  it("three letters apart → 3 parts → one outline", () => {
    const rgba = raster(200, 100, [
      [10, 20, 50, 80],
      [80, 20, 120, 80],
      [150, 20, 190, 80],
    ]);
    const n = stickerArtPartsFromRgba(rgba, 200, 100, 100, 50);
    expect(n).toBe(3);
    expect(resolved([1, n])).toEqual({ mode: "outline", parts: 3 });
  });

  it("parts closer than 1 mm count as one", () => {
    // 1 px gap = 0.5 mm.
    const rgba = raster(200, 100, [
      [10, 20, 60, 80],
      [61, 20, 110, 80],
      [111, 20, 160, 80],
    ]);
    expect(stickerArtPartsFromRgba(rgba, 200, 100, 100, 50)).toBe(1);
  });

  it("an opaque / empty raster counts as one part", () => {
    const opaque = new Uint8ClampedArray(100 * 50 * 4).fill(255);
    expect(stickerArtPartsFromRgba(opaque, 100, 50, 100, 50)).toBe(1);
    expect(stickerArtPartsFromRgba(new Uint8ClampedArray(100 * 50 * 4), 100, 50, 100, 50)).toBe(1);
  });

  it("two parts stay by shape; the long side is scaled to 400 px", () => {
    expect(resolved([2, 2]).mode).toBe("shape");
    expect(resolved([])).toEqual({ mode: "shape", parts: 1 });
    expect(stickerPartsRasterSize(4000, 2000)).toEqual({ w: 400, h: 200 });
    expect(stickerPartsRasterSize(300, 120)).toEqual({ w: 300, h: 120 });
  });
});

/** Opaque raster (no transparency, as a JPG): `bg` everywhere, `fg` in the rectangles (px); `noise` = JPEG-like ±noise on the background. */
function opaque(
  w: number,
  h: number,
  bg: [number, number, number],
  fg: [number, number, number],
  rects: Array<[number, number, number, number]>,
  noise = 0,
): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inside = rects.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);
      const c = inside ? fg : bg;
      const n = inside ? 0 : ((x * 7 + y * 13) % (2 * noise + 1)) - noise;
      d[i] = c[0] + n;
      d[i + 1] = c[1] + n;
      d[i + 2] = c[2] + n;
      d[i + 3] = 255;
    }
  }
  return d;
}

describe("«По контуру»: can the cut follow the artwork", () => {
  // 200 × 100 px printed at 90 × 45 mm.
  it("an opaque label whose picture runs to the edges → the cut falls back to the rounded rectangle", () => {
    const label = opaque(200, 100, [200, 40, 40], [20, 20, 120], [[20, 20, 180, 80]]);
    // A JPG (no alpha channel) and a PNG without transparency alike.
    expect(stickerArtTraceFromRgba(label, 200, 100, 90, 45, false)).toEqual({ parts: 1, cutFallback: true });
    expect(stickerArtTraceFromRgba(label, 200, 100, 90, 45, true)).toEqual({ parts: 1, cutFallback: true });
    // A light but coloured (cream) background is never keyed out either.
    const cream = opaque(200, 100, [235, 200, 150], [20, 20, 120], [[20, 20, 180, 80]]);
    expect(stickerArtTraceFromRgba(cream, 200, 100, 90, 45, false).cutFallback).toBe(true);
  });

  it("a transparent background around the shape → traced, no fallback", () => {
    const png = raster(200, 100, [[20, 20, 180, 80]]);
    expect(stickerArtTraceFromRgba(png, 200, 100, 90, 45)).toEqual({ parts: 1, cutFallback: false });
  });

  it("a plain white background around the shape (JPG) → keyed out, no fallback", () => {
    const jpg = opaque(200, 100, [252, 252, 252], [20, 20, 120], [[20, 20, 180, 80]], 3);
    expect(stickerArtTraceFromRgba(jpg, 200, 100, 90, 45, false)).toEqual({ parts: 1, cutFallback: false });
    const letters = opaque(200, 100, [255, 255, 255], [0, 0, 0], [
      [10, 20, 50, 80],
      [80, 20, 120, 80],
      [150, 20, 190, 80],
    ]);
    expect(stickerArtTraceFromRgba(letters, 200, 100, 90, 45, false)).toEqual({ parts: 3, cutFallback: false });
  });

  it("an empty raster is no «no transparent background» case", () => {
    expect(stickerArtTraceFromRgba(new Uint8ClampedArray(200 * 100 * 4), 200, 100, 90, 45)).toEqual({ parts: 1, cutFallback: false });
  });
});
