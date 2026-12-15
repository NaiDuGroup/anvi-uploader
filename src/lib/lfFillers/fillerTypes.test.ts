import { describe, expect, it } from "vitest";
import {
  isLfFillerFileName,
  isLfFillerKind,
  lfFillerFootprint,
  lfFillerKindOfMaterial,
  lfFillerMarginCm,
  lfFillerWarnings,
} from "./fillerTypes";

const raster = (pixelWidth: number, pixelHeight: number) => ({ pixelWidth, pixelHeight, widthMm: null, heightMm: null, pageCount: null });

describe("filler materials", () => {
  it("oracal, canvas and photo paper only", () => {
    expect(lfFillerKindOfMaterial("ORACAL MATT 1.27*50m")).toBe("oracal");
    expect(lfFillerKindOfMaterial("ORACAL GLOSS")).toBe("oracal");
    expect(lfFillerKindOfMaterial("Panza din bumbac 1.07*20m")).toBe("canvas");
    for (const photo of [
      "PHOTO PAPER 200G 1.07*75m",
      "PHOTO PAPER 230g 1.27*30m",
      "Photo Paper SOL WB Prime Art 200g 1.067*75m (80.025 m2)",
      "photopaper 200",
      "Фотобумага матовая 230 г",
      "Hârtie foto 200 g",
      "Fotopapier 260g",
    ]) {
      expect(lfFillerKindOfMaterial(photo)).toBe("photo");
    }
    for (const other of [
      "BANNER MATT 1.37*50m",
      "Foto banner 1.37*50m",
      "Photo banner",
      "BACKLIT 1.27*30m",
      "Paper 100g 1.07*50m",
      "VATMAN A1",
      "",
      null,
    ]) {
      expect(lfFillerKindOfMaterial(other)).toBeNull();
    }
  });

  it("canvas takes 4 cm more on every side", () => {
    expect(lfFillerFootprint({ materialKind: "canvas", widthCm: 30, heightCm: 40 })).toEqual({ widthCm: 38, heightCm: 48 });
    expect(lfFillerFootprint({ materialKind: "oracal", widthCm: 10, heightCm: 15 })).toEqual({ widthCm: 10, heightCm: 15 });
    expect(lfFillerFootprint({ materialKind: "photo", widthCm: 30, heightCm: 40 })).toEqual({ widthCm: 30, heightCm: 40 });
    expect(lfFillerMarginCm("photo")).toBe(0);
  });

  it("knows every kind and nothing else", () => {
    for (const k of ["oracal", "canvas", "photo"]) expect(isLfFillerKind(k)).toBe(true);
    for (const no of ["banner", "Photo", "", null, undefined, 1]) expect(isLfFillerKind(no)).toBe(false);
  });

  it("accepts what the layout PDF embeds", () => {
    for (const ok of ["a.pdf", "b.PNG", "c.jpeg", "d.tif", "x.y.TIFF"]) expect(isLfFillerFileName(ok)).toBe(true);
    for (const no of ["a.svg", "pdf", "b.webp", "c.psd"]) expect(isLfFillerFileName(no)).toBe(false);
  });
});

describe("lfFillerWarnings", () => {
  it("is silent for a good file, whichever way it lies", () => {
    expect(lfFillerWarnings(raster(3000, 4200), { widthCm: 30, heightCm: 42 })).toEqual([]);
    expect(lfFillerWarnings(raster(4200, 3000), { widthCm: 30, heightCm: 42 })).toEqual([]);
  });

  it("warns about other proportions with the size that would fit", () => {
    expect(lfFillerWarnings(raster(3000, 4000), { widthCm: 30, heightCm: 42 })).toEqual([{ code: "aspect", fitsWidthCm: 31.5, fitsHeightCm: 42 }]);
    expect(lfFillerWarnings({ ...raster(0, 0), pixelWidth: null, pixelHeight: null, widthMm: 100, heightMm: 100 }, { widthCm: 15, heightCm: 10 })).toEqual([
      { code: "aspect", fitsWidthCm: 15, fitsHeightCm: 15 },
    ]);
  });

  it("warns about few pixels and extra pages", () => {
    expect(lfFillerWarnings(raster(600, 840), { widthCm: 30, heightCm: 42 })).toEqual([{ code: "lowres", dpi: 51 }]);
    expect(
      lfFillerWarnings({ pixelWidth: null, pixelHeight: null, widthMm: 150, heightMm: 100, pageCount: 3 }, { widthCm: 15, heightCm: 10 }),
    ).toEqual([{ code: "pages", pages: 3 }]);
  });
});
