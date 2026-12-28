import { describe, expect, it } from "vitest";
import { cleanAlphaInPlace, hardenAlphaInPlace, inspectAlpha } from "./cleanAlpha";

const W = 300;
const H = 200;

/** Picture painted by an alpha rule; every dot red, so hidden colour is there too. */
function paint(alpha: (x: number, y: number) => number, w = W, h = H): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      px[i] = 200;
      px[i + 3] = alpha(x, y);
    }
  }
  return px;
}
const at = (px: Uint8Array, x: number, y: number, w = W): number[] => [...px.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];
const inBox = (x: number, y: number, x0: number, y0: number, s: number): boolean => x >= x0 && x < x0 + s && y >= y0 && y < y0 + s;
const EMPTY = [255, 255, 255, 0];

describe("print cleanup", () => {
  it("removes invisible haze and leaves only solid or empty dots", () => {
    const px = paint((x, y) => (inBox(x, y, 50, 50, 80) ? 252 : inBox(x, y, 30, 30, 140) ? 5 : 0));
    const { report, changed } = cleanAlphaInPlace(px, W, H);
    expect(report).toEqual({ semiTransparent: true, haze: true, soft: false, faint: false, ghosts: false });
    expect(changed).toBe(true);
    expect(at(px, 60, 60)).toEqual([200, 0, 0, 255]);
    expect(at(px, 35, 35)).toEqual(EMPTY);
    // Colour hidden under full transparency goes too.
    expect(at(px, 0, 0)).toEqual(EMPTY);
    expect(new Set(px.filter((_, i) => i % 4 === 3))).toEqual(new Set([0, 255]));
  });

  it("does not flag an ordinary smoothed edge", () => {
    const px = paint((x, y) => {
      const d = Math.hypot(x - 150, y - 100) - 70;
      return Math.round(255 * Math.min(1, Math.max(0, 0.5 - d / 2)));
    });
    expect(inspectAlpha(px, W, H)).toEqual({ semiTransparent: true, haze: false, soft: false, faint: false, ghosts: false });
  });

  it("flags a glow, and the strength decides how much of it is printed", () => {
    const glow = (): Uint8Array =>
      paint((x, y) => Math.round(255 * Math.min(1, Math.max(0, 1 - (Math.hypot(x - 150, y - 100) - 40) / 50))));
    expect(inspectAlpha(glow(), W, H).soft).toBe(true);
    const printed = (["weak", "normal", "strong"] as const).map((strength) => {
      const px = glow();
      cleanAlphaInPlace(px, W, H, { strength });
      return px.filter((a, i) => i % 4 === 3 && a === 255).length;
    });
    expect(printed[0]).toBeGreaterThan(printed[1]);
    expect(printed[1]).toBeGreaterThan(printed[2]);
    const off = glow();
    expect(cleanAlphaInPlace(off, W, H, { strength: "off" }).changed).toBe(false);
    expect(off).toEqual(glow());
  });

  it("drops soft dust but keeps solid dots (halftone, full stops) and joined strokes", () => {
    const px = paint((x, y) => {
      if (inBox(x, y, 100, 50, 60)) return 255;
      if (inBox(x, y, 10, 10, 5)) return 120; // 25 px of soft dust
      if (inBox(x, y, 30, 10, 5)) return 255; // 25 px, solid
      if (inBox(x, y, 50, 10, 8)) return 120; // 64 px, soft
      // A one-dot diagonal of 45 dots holds together by its corners.
      if (x - 200 === y - 100 && x >= 200 && x < 245) return 120;
      return 0;
    });
    cleanAlphaInPlace(px, W, H);
    expect(at(px, 12, 12)).toEqual(EMPTY);
    expect(at(px, 32, 12)[3]).toBe(255);
    expect(at(px, 52, 12)[3]).toBe(255);
    expect(at(px, 220, 120)[3]).toBe(255);
  });

  it("measures dust in print size: at 600 dpi it has four times the dots", () => {
    const dust = (): Uint8Array => paint((x, y) => (inBox(x, y, 100, 50, 60) ? 255 : inBox(x, y, 10, 10, 10) ? 120 : 0));
    const at300 = dust();
    cleanAlphaInPlace(at300, W, H, { dpi: 300 });
    expect(at(at300, 12, 12)[3]).toBe(255);
    const at600 = dust();
    cleanAlphaInPlace(at600, W, H, { dpi: 600 });
    expect(at(at600, 12, 12)).toEqual(EMPTY);
  });

  it("joins a group that meets again further down (U shape)", () => {
    // Two 3-dot-wide legs of 21 px each: only together (with the bridge) they pass 40 px.
    const px = paint((x, y) => {
      const leg = (x0: number): boolean => x >= x0 && x < x0 + 3 && y >= 10 && y < 17;
      if (leg(10) || leg(20) || (y === 17 && x >= 10 && x < 23)) return 120;
      return inBox(x, y, 100, 50, 60) ? 255 : 0;
    });
    cleanAlphaInPlace(px, W, H);
    expect(at(px, 11, 11)[3]).toBe(255);
    expect(at(px, 21, 11)[3]).toBe(255);
  });

  it("never erases a faint picture: left as it came and flagged", () => {
    for (const strength of ["weak", "normal", "strong"] as const) {
      const px = paint((x, y) => (inBox(x, y, 50, 50, 100) ? 40 : 0));
      const copy = px.slice();
      const { report, changed } = cleanAlphaInPlace(px, W, H, { strength });
      expect(report).toMatchObject({ faint: true, soft: true });
      expect(changed).toBe(false);
      expect(px).toEqual(copy);
    }
    // Passes the normal look but nothing reaches «strong».
    const px = paint((x, y) => (inBox(x, y, 50, 50, 100) ? 100 : 0));
    expect(cleanAlphaInPlace(px, W, H, { strength: "strong" })).toMatchObject({ changed: false, report: { faint: true } });
    expect(at(px, 60, 60)[3]).toBe(100);
  });

  it("cleans a small logo in a big visible haze instead of calling it faint", () => {
    const px = paint((x, y) => (inBox(x, y, 100, 60, 60) ? 255 : 20));
    expect(cleanAlphaInPlace(px, W, H)).toMatchObject({ changed: true, report: { faint: false, soft: true } });
    expect(at(px, 5, 5)).toEqual(EMPTY);
  });

  it("leaves opaque and hard-edged files byte for byte", () => {
    for (const rule of [() => 255, (x: number) => (x < 100 ? 255 : 0), () => 0]) {
      const px = paint(rule);
      const copy = px.slice();
      expect(cleanAlphaInPlace(px, W, H)).toMatchObject({ changed: false, report: { semiTransparent: false } });
      expect(px).toEqual(copy);
    }
  });

  it("hardens at a threshold", () => {
    const px = new Uint8Array([1, 2, 3, 127, 4, 5, 6, 128]);
    hardenAlphaInPlace(px, 128);
    expect([...px]).toEqual([255, 255, 255, 0, 4, 5, 6, 255]);
  });
});
