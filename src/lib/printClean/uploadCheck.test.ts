import { describe, expect, it } from "vitest";
import { boxRegion, canCheckPicked, drawRegion, MARK_REMOVED, MAX_PLACES, pickedPrintMethod, wholeRegion, type CheckedPixels } from "./uploadCheck";
import { findPrintProblems } from "./printProblems";

/** 4×1: solid red, haze (blue, alpha 2), empty, half green. */
const PIC: CheckedPixels = {
  px: new Uint8ClampedArray([255, 0, 0, 255, 0, 0, 255, 2, 9, 9, 9, 0, 0, 255, 0, 128]),
  width: 4,
  height: 1,
  kept: new Uint8Array([1, 0, 0, 1]),
  mask: new Uint8Array([0, 1, 0, 2]),
};
const ALL = { x: 0, y: 0, width: 4, height: 1 };
const dot = (out: Uint8ClampedArray, i: number): number[] => Array.from(out.subarray(i * 4, i * 4 + 4));

describe("which files are checked", () => {
  it("goes by how the line is printed", () => {
    expect(["dtf_apparel", "uv_dtf"].map(pickedPrintMethod)).toEqual(["film", "film"]);
    expect(["uv_print", "notebook", "pen"].map(pickedPrintMethod)).toEqual(["uv", "uv", "uv"]);
    for (const other of ["mug", "sublimation_print", "paper_print", "large_format_print", "sticker_sheet", "custom_item", null]) {
      expect(pickedPrintMethod(other)).toBeNull();
    }
  });

  it("takes PNG and WebP of a sensible weight", () => {
    const file = (name: string, type: string, size = 1000) => ({ name, type, size });
    expect(canCheckPicked(file("Logo.PNG", ""))).toBe(true);
    expect(canCheckPicked(file("image", "image/webp"))).toBe(true);
    for (const f of [file("a.pdf", "application/pdf"), file("a.tif", "image/tiff"), file("a.jpg", "image/jpeg"), file("a.png", "image/png", 0), file("a.png", "image/png", 2e8)]) {
      expect(canCheckPicked(f)).toBe(false);
    }
  });
});

describe("the pictures", () => {
  it("screen: as in the file", () => {
    const out = drawRegion(PIC, "screen", ALL, 4, 1, false);
    expect(dot(out, 0)).toEqual([255, 0, 0, 255]);
    expect(out[7]).toBe(2);
    expect(out[11]).toBe(0);
    expect(dot(out, 3)).toEqual([0, 255, 0, 128]);
  });

  it("not cleaned: every dot solid over white, empty stays empty", () => {
    const out = drawRegion(PIC, "raw", ALL, 4, 1, false);
    expect(dot(out, 1)).toEqual([253, 253, 255, 255]);
    expect(out[11]).toBe(0);
    expect(dot(out, 3)).toEqual([127, 255, 127, 255]);
  });

  it("cleaned: only the dots that stay, solid", () => {
    const out = drawRegion(PIC, "clean", ALL, 4, 1, true);
    expect(out[7]).toBe(0);
    expect(out[15]).toBe(255);
    expect(dot(drawRegion(PIC, "clean", ALL, 4, 1, false), 3)).toEqual([0, 255, 0, 255]);
  });

  it("one marked dot still shows when the picture is shrunk", () => {
    const n = 100;
    const mask = new Uint8Array(n * n);
    mask[5050] = 1;
    const px = new Uint8ClampedArray(n * n * 4);
    px[5050 * 4 + 3] = 1;
    const out = drawRegion({ px, width: n, height: n, kept: new Uint8Array(n * n), mask }, "screen", { x: 0, y: 0, width: n, height: n }, 10, 10, true);
    const marked = Array.from({ length: 100 }, (_, i) => dot(out, i)).filter((d) => d[3]! > 100);
    expect(marked).toHaveLength(1);
    expect(marked[0]![0]).toBeCloseTo(MARK_REMOVED[0], -1);
  });

  it("outside the picture there is nothing", () => {
    const out = drawRegion(PIC, "screen", { x: -4, y: -1, width: 12, height: 3 }, 12, 3, true);
    expect(out.filter((_, i) => i % 4 === 3 && out[i]! > 0)).toHaveLength(3);
    expect(dot(out, 12 + 4)).toEqual([255, 0, 0, 255]);
  });
});

describe("what the window shows", () => {
  it("the whole picture in the shape of the window", () => {
    const r = wholeRegion(300, 2000, 2);
    expect(r.width / r.height).toBeCloseTo(2);
    expect(r.height).toBeCloseTo(2080);
    expect(r.x + r.width / 2).toBeCloseTo(150);
  });

  it("a speck with its surroundings in the middle", () => {
    const r = boxRegion({ x: 10, y: 20, width: 2, height: 2 }, { width: 1000, height: 1000 }, 1);
    expect(r).toEqual({ x: -89, y: -79, width: 200, height: 200 });
  });
});

it("MAX_PLACES is where the search stops counting", () => {
  const n = 1200;
  const px = new Uint8ClampedArray(n * n * 4);
  const square = (x0: number, y0: number, size: number, alpha: number): void => {
    for (let y = y0; y < y0 + size; y++) for (let x = x0; x < x0 + size; x++) px.set([200, 30, 30, alpha], (y * n + x) * 4);
  };
  square(500, 500, 200, 255);
  // 5×5 faint patches, the middle one lies on the artwork.
  for (let i = 0; i < 25; i++) if (i !== 12) square(60 + (i % 5) * 260, 60 + Math.floor(i / 5) * 260, 24, 6);
  expect(findPrintProblems(px, n, n, 300).boxes).toHaveLength(MAX_PLACES);
});
