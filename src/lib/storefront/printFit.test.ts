import { PDFDocument, degrees } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { betterPhotoSize, docFit, docImageDpi, photoCrop } from "./printFit";
import { readPdfInfo } from "./printFiles";

describe("photoCrop", () => {
  it("a 3:2 photo on 10×15 is not cut, either way up", () => {
    expect(photoCrop({ width: 6000, height: 4000 }, "10x15")!.pct).toBe(0);
    expect(photoCrop({ width: 4000, height: 6000 }, "10x15")!.pct).toBe(0);
  });
  it("a long strip on 9×13 loses a third (order 11270), from its width", () => {
    const c = photoCrop({ width: 1241, height: 562 }, "9x13")!;
    expect(c.pct).toBe(35);
    expect(c.keep.height).toBe(1);
    expect(c.keep.width).toBeCloseTo(0.654, 2);
  });
  it("a phone photo (4:3) on 10×15 loses its long edges", () => {
    expect(photoCrop({ width: 4032, height: 3024 }, "10x15")!.keep).toEqual({ width: 1, height: expect.closeTo(0.889, 2) });
    expect(photoCrop({ width: 3024, height: 4032 }, "10x15")!.keep.height).toBe(1);
  });
  it("the polaroid is measured on the window of its orientation", () => {
    // Portrait 6.5×8: a taller photo loses its top and bottom, a square one its sides.
    expect(photoCrop({ width: 650, height: 800 }, "polaroid")!.pct).toBe(0);
    expect(photoCrop({ width: 1000, height: 1500 }, "polaroid")).toEqual({ pct: 18, keep: { width: 1, height: expect.closeTo(0.821, 2) } });
    expect(photoCrop({ width: 1000, height: 1000 }, "polaroid")).toEqual({ pct: 19, keep: { width: expect.closeTo(0.8125, 3), height: 1 } });
    // Landscape 9×5.5: a phone photo loses its top and bottom, a panorama its ends.
    expect(photoCrop({ width: 900, height: 550 }, "polaroid")!.pct).toBe(0);
    expect(photoCrop({ width: 4000, height: 3000 }, "polaroid")).toEqual({ pct: 19, keep: { width: 1, height: expect.closeTo(0.815, 2) } });
    expect(photoCrop({ width: 4000, height: 2000 }, "polaroid")).toEqual({ pct: 18, keep: { width: expect.closeTo(0.818, 2), height: 1 } });
  });
  it("unknown size → null", () => {
    expect(photoCrop(null, "10x15")).toBeNull();
    expect(photoCrop({ width: 0, height: 10 }, "10x15")).toBeNull();
  });
});

describe("betterPhotoSize", () => {
  it("3:2 on 25×30 → 20×30 (nothing cut), 16:9 → 25×38; a fitting photo, the polaroid and a strip get none", () => {
    expect(betterPhotoSize({ width: 6000, height: 4000 }, "25x30")).toBe("20x30");
    expect(betterPhotoSize({ width: 6400, height: 3600 }, "25x30", true)).toBe("25x38");
    expect(betterPhotoSize({ width: 6000, height: 4000 }, "10x15")).toBeNull();
    expect(betterPhotoSize({ width: 3024, height: 4032 }, "10x15")).toBeNull();
    expect(betterPhotoSize({ width: 6000, height: 4000 }, "polaroid")).toBeNull();
    expect(betterPhotoSize({ width: 1241, height: 562 }, "9x13")).toBeNull();
  });
});

describe("docFit", () => {
  it("A4 (portrait, landscape) and Letter are A4", () => {
    for (const p of [{ width: 210, height: 297 }, { width: 297, height: 210 }, { width: 215.9, height: 279.4 }])
      expect(docFit(p, false, "A4")).toEqual({ kind: "ok" });
  });
  it("another page size is told, with the format to switch to when we have it", () => {
    expect(docFit({ width: 150, height: 210 }, false, "A4")).toEqual({ kind: "other", suggest: null });
    expect(docFit({ width: 297, height: 420 }, false, "A4")).toEqual({ kind: "other", suggest: "A3" });
    expect(docFit({ width: 210, height: 297 }, false, "A3")).toEqual({ kind: "other", suggest: "A4" });
    expect(docFit({ width: 210, height: 297 }, true, "A4")).toEqual({ kind: "mixed" });
    expect(docFit(null, false, "A4")).toBeNull();
  });
});

it("docImageDpi: the picture is fitted whole", () => {
  expect(docImageDpi({ width: 2480, height: 3508 }, "A4")).toBe(300);
  expect(docImageDpi({ width: 1280, height: 960 }, "A4")).toBe(116);
});

describe("readPdfInfo", () => {
  const mm = (v: number) => (v * 72) / 25.4;
  it("reads pages and the page size; a turned page is the same size", async () => {
    const d = await PDFDocument.create();
    d.addPage([mm(150), mm(210)]);
    d.addPage([mm(210), mm(150)]);
    d.addPage([mm(150), mm(210)]).setRotation(degrees(90));
    const i = (await readPdfInfo(await d.save()))!;
    expect(i.pages).toBe(3);
    expect(Math.round(i.pageMm!.width)).toBe(150);
    expect(i.mixed).toBe(false);
  });
  it("mixed sizes; a broken file → null", async () => {
    const d = await PDFDocument.create();
    d.addPage([mm(210), mm(297)]);
    d.addPage([mm(297), mm(420)]);
    expect((await readPdfInfo(await d.save()))!.mixed).toBe(true);
    expect(await readPdfInfo(new TextEncoder().encode("%PDF-1.7 broken"))).toBeNull();
  });
});
