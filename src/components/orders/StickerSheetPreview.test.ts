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

const image = (data: StickerSheetPreviewData, artPx?: { width: number; height: number }): string =>
  renderToStaticMarkup(createElement(StickerSheetPreview, { data, imageUrl: "blob:art", artPx })).match(/<image[^>]*>/)![0];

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

  it("stickers: a picture stored the other way round is turned counter-clockwise into the ordered size, as printed", () => {
    // Ordered 104 × 154 (upright slot): a lying 1540 × 1040 px file.
    const upright = image(slot({}), { width: 1540, height: 1040 });
    expect(upright).toContain('width="154"');
    expect(upright).toContain('height="104"');
    expect(upright).toContain('transform="translate(10 20) translate(0 154) rotate(-90)"');
    // The grid turned (ordered 154 × 104 standing on the sheet as 104 × 154): the two turns cancel.
    const turned = image(slot({ rotated: true }), { width: 1040, height: 1540 });
    expect(turned).toContain('width="104"');
    expect(turned).toContain('height="154"');
    expect(turned).toContain('transform="translate(114 20) rotate(90) translate(0 104) rotate(-90)"');
    // A picture of the ordered proportions is drawn as before.
    expect(image(slot({}), { width: 1040, height: 1540 })).toContain('transform="translate(10 20)"');
  });

  it("postcards (turnCounterClockwise set) follow their sheet raster only, never the picture's own proportions", () => {
    const img = image(slot({ turnCounterClockwise: false }), { width: 1540, height: 1040 });
    expect(img).toContain('width="104"');
    expect(img).toContain('transform="translate(10 20)"');
  });

  it("a ready sheet («каждую отдельно») has no cut line around its edge until the traced cuts are known", () => {
    const svg = (over: Partial<StickerSheetPreviewData>, cutPathD?: string) =>
      renderToStaticMarkup(createElement(StickerSheetPreview, { data: slot({ shape: "contour", cut: true, ...over }), cutPathD }));
    const RED = "#e11d48";
    expect(svg({})).toContain(RED);
    expect(svg({ cutMode: "each" })).not.toContain(RED);
    expect(svg({ cutMode: "each" }, "M1 1L9 1L9 9Z")).toContain(RED);
  });
});
