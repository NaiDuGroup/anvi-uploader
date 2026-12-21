import { describe, expect, it } from "vitest";
import { stickerPreviewCacheKey } from "./StickerSheetBoardParts";

const base = {
  shape: "contour" as const,
  format: "A3+" as const,
  cut: true,
  sheetWidthCm: 29.7,
  sheetHeightCm: 42,
  marginMm: 5,
  columns: 3,
  rows: 17,
  slotWidthCm: 9,
  slotHeightCm: 2,
  gapCm: 0.3,
  marginXCm: 0.9,
  marginYCm: 1.6,
  stickerWidthMm: 90,
  stickerHeightMm: 20,
  summaryRu: "",
  printPerSheet: 51,
  printSheets: 1,
  perSheetChanged: false,
};

describe("sticker board preview cache key", () => {
  it("changes with anything the trace / layout depends on, so «Обновить» shows an edited line", () => {
    const k = stickerPreviewCacheKey("l", "f", base);
    expect(stickerPreviewCacheKey("l", "f", { ...base })).toBe(k);
    for (const patch of [
      { stickerWidthMm: 80 },
      { stickerHeightMm: 25 },
      { shape: "rounded" as const },
      { format: "A4+" as const },
      { cut: false },
      { marginMm: 7 },
      { gapCm: 0.4 },
      { cutMode: "shape" as const },
      { cutMode: "each" as const },
    ]) {
      expect(stickerPreviewCacheKey("l", "f", { ...base, ...patch }), JSON.stringify(patch)).not.toBe(k);
    }
    expect(stickerPreviewCacheKey("l", "f2", base)).not.toBe(k);
  });
});
