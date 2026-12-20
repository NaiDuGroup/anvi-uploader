import { describe, expect, it } from "vitest";
import type { FileMetaJson } from "@/lib/files/fileMetaFormat";
import {
  artworkShape,
  layoutArtworkFits,
  lfArtworkFit,
  lfStretchLevel,
} from "./lfArtworkFit";

function raster(pixelWidth: number, pixelHeight: number): FileMetaJson {
  return {
    sizeBytes: 1000,
    pixelWidth,
    pixelHeight,
    dpi: null,
    widthMm: null,
    heightMm: null,
    pageCount: null,
    metaStatus: "ok",
  };
}

const slot = (widthCm: number, heightCm: number, rotated = false) => ({ widthCm, heightCm, rotated });

describe("lfArtworkFit", () => {
  it("a file lying the other way than the order is turned, not stretched", () => {
    // Ordered 100×50, the client's file stands (50×100): natural tile.
    const fit = lfArtworkFit({ width: 600, height: 1200 }, slot(100, 50));
    expect(fit.turned).toBe(true);
    expect(fit.stretchPct).toBeCloseTo(0, 6);
  });

  it("the same file in a tile the packer rotated fits as it is", () => {
    const fit = lfArtworkFit({ width: 600, height: 1200 }, slot(50, 100, true));
    expect(fit.turned).toBe(false);
    expect(fit.stretchPct).toBeCloseTo(0, 6);
  });

  it("a file matching the order needs nothing", () => {
    const fit = lfArtworkFit({ width: 1200, height: 600 }, slot(100, 50));
    expect(fit).toEqual({ turned: false, stretchPct: 0 });
  });

  it("other proportions are stretched by the ratio of the two aspects", () => {
    // 3:2 photo ordered as 2:1 → 2 / 1.5 = +33 %.
    expect(lfArtworkFit({ width: 900, height: 600 }, slot(100, 50)).stretchPct).toBeCloseTo(33.33, 1);
    // 3:2 photo ordered as 100×70 → 1.5 / 1.4286 = +5 %.
    expect(lfArtworkFit({ width: 3000, height: 2000 }, slot(100, 70)).stretchPct).toBeCloseTo(5, 1);
  });

  it("a nearly square file stays unturned (as in the PDF) and the stretch says so", () => {
    // Face 100×90 lies; the file barely stands (1000×1050): the PDF does not turn it.
    const fit = lfArtworkFit({ width: 1000, height: 1050 }, slot(100, 90));
    expect(fit.turned).toBe(false);
    expect(fit.stretchPct).toBeCloseTo(16.67, 1);
  });
});

describe("lfStretchLevel", () => {
  it("flags above 2 %, red from 10 %", () => {
    expect(lfStretchLevel(0)).toBe("none");
    expect(lfStretchLevel(2)).toBe("none");
    expect(lfStretchLevel(2.1)).toBe("warn");
    expect(lfStretchLevel(9.9)).toBe("warn");
    expect(lfStretchLevel(10)).toBe("strong");
  });
});

describe("artworkShape", () => {
  it("takes pixels for a raster and the page for a PDF", () => {
    expect(artworkShape(raster(1800, 1200))).toEqual({ width: 1800, height: 1200 });
    expect(
      artworkShape({ ...raster(0, 0), pixelWidth: null, pixelHeight: null, widthMm: 1000, heightMm: 500 }),
    ).toEqual({ width: 1000, height: 500 });
  });

  it("knows nothing about unread or unsupported files", () => {
    expect(artworkShape(null)).toBeNull();
    expect(artworkShape({ ...raster(100, 100), metaStatus: "unsupported" })).toBeNull();
    expect(artworkShape({ ...raster(0, 0), pixelWidth: null, pixelHeight: null })).toBeNull();
  });
});

describe("layoutArtworkFits", () => {
  const tiles = new Map([
    ["banner::1", { borderCm: 4, galleryWrapCm: 0 }],
    ["photo::1", { borderCm: 0, galleryWrapCm: 0 }],
    ["psd::1", { borderCm: 0, galleryWrapCm: 0 }],
    ["slow::1", { borderCm: 0, galleryWrapCm: 0 }],
  ]);
  const fileIdByTileId = new Map([
    ["banner::1", "f-banner"],
    ["photo::1", "f-photo"],
    ["psd::1", "f-psd"],
    ["slow::1", "f-slow"],
  ]);
  const placements = [
    // BANNER 100×50 + 4 cm white border → 108×58 tile; the file is exactly 2:1.
    { tileId: "banner::1", widthCm: 108, heightCm: 58, rotated: false },
    // 100×50 face, 3:2 photo.
    { tileId: "photo::1", widthCm: 50, heightCm: 100, rotated: true },
    { tileId: "psd::1", widthCm: 40, heightCm: 30, rotated: false },
    { tileId: "slow::1", widthCm: 40, heightCm: 30, rotated: false },
  ];
  const metaByFileId = new Map<string, FileMetaJson | null>([
    ["f-banner", raster(2000, 1000)],
    ["f-photo", raster(900, 600)],
    ["f-psd", null],
  ]);

  const fits = layoutArtworkFits({ placements, tiles, fileIdByTileId, metaByFileId });

  it("measures the face inside the white border", () => {
    expect(fits.byTileId.get("banner::1")?.stretchPct).toBeCloseTo(0, 6);
  });

  it("measures a rotated tile in its rotated orientation", () => {
    const photo = fits.byTileId.get("photo::1")!;
    expect(photo.turned).toBe(true);
    expect(photo.stretchPct).toBeCloseTo(33.33, 1);
  });

  it("keeps loading and unreadable files apart", () => {
    expect([...fits.loadingFileIds]).toEqual(["f-slow"]);
    expect([...fits.uncheckedFileIds]).toEqual(["f-psd"]);
    expect(fits.byTileId.has("psd::1")).toBe(false);
    expect(fits.byTileId.has("slow::1")).toBe(false);
  });
});
