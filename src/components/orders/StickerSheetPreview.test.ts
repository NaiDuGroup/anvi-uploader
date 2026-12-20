import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { StickerSheetPreviewData } from "@/lib/stickerSheet/stickerSheet";
import { StickerSheetPreview } from "./StickerSheetPreview";

/** One 10.4 × 15.4 cm slot at 1, 2 cm on an A4+ page. */
const slot = (over: Partial<StickerSheetPreviewData>): StickerSheetPreviewData => ({
  shape: "rect",
  format: "A4+",
  halves: false,
  cut: false,
  sheetWidthCm: 22.5,
  sheetHeightCm: 32,
  marginMm: 0,
  columns: 1,
  rows: 1,
  slotWidthCm: 10.4,
  slotHeightCm: 15.4,
  gapCm: 0,
  marginXCm: 1,
  marginYCm: 2,
  ...over,
});

const image = (data: StickerSheetPreviewData): string =>
  renderToStaticMarkup(createElement(StickerSheetPreview, { data, imageUrl: "blob:art" })).match(/<image[^>]*>/)![0];

describe("StickerSheetPreview artwork placement", () => {
  it("not turned: the picture fills the slot as it is", () => {
    const img = image(slot({}));
    expect(img).toContain('width="104"');
    expect(img).toContain('height="154"');
    expect(img).toContain('transform="translate(10 20)"');
  });

  it("postcards: a lying picture in a standing slot is turned counter-clockwise, as the sheet prints it", () => {
    const img = image(slot({ rotated: true, turnCounterClockwise: true }));
    // Drawn 154 × 104 (its own proportions), its top on the slot's left edge.
    expect(img).toContain('width="154"');
    expect(img).toContain('height="104"');
    expect(img).toContain('transform="translate(10 174) rotate(-90)"');
  });

  it("stickers keep their clockwise turn", () => {
    expect(image(slot({ rotated: true }))).toContain('transform="translate(114 20) rotate(90)"');
  });
});
