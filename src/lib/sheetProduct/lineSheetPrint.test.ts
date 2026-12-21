import { inflateSync } from "node:zlib";
import sharp from "sharp";
import { PDFDocument, PDFName, PDFRawStream, PDFRef } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildSheetPdf } from "@/lib/businessCard/businessCardSheetPdf";
import { buildPostcardLineData, POSTCARD_DEFAULTS, type PostcardOptions } from "@/lib/postcard/postcard";
import type { SheetPaperSnapshot } from "@/lib/businessCard/types";
import { buildPostcardCutPdf, sheetLineGeometry, sheetLinePdfPages } from "./lineSheetPrint";

const MM = 72 / 25.4;
const paper = {
  id: "p300",
  name: "A4+ 300gr",
  gsm: 300,
  sheetWidthCm: 22.5,
  sheetHeightCm: 32,
  costPerSheet: 2,
  retailPricePerSheet: 12,
  dealerPricePerSheet: 8,
} as unknown as SheetPaperSnapshot;

function postcard(o: Partial<PostcardOptions>, quantity: number, sides: "one" | "two" = "one", presetId = "pc_a6", w = 10.5, h = 14.8) {
  const r = buildPostcardLineData({
    paperSnapshot: paper,
    avgPaperCostPerSheet: null,
    presetId: presetId as never,
    trimWidthCm: w,
    trimHeightCm: h,
    sides,
    quantity,
    options: { purpose: "postcard", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false, ...o },
    customerType: "retail",
    settings: POSTCARD_DEFAULTS,
  });
  if (!r.ok) throw new Error(r.code);
  return r.data;
}

async function png(): Promise<Buffer> {
  return sharp({ create: { width: 30, height: 40, channels: 3, background: { r: 200, g: 40, b: 40 } } }).png().toBuffer();
}

/** Decoded content of every content stream of a page. */
function pageContent(doc: PDFDocument, index: number): string {
  const page = doc.getPage(index);
  const contents = page.node.Contents();
  const refs: PDFRef[] = [];
  if (contents instanceof PDFRef) refs.push(contents);
  else if (contents && "asArray" in contents) refs.push(...(contents as unknown as { asArray(): PDFRef[] }).asArray());
  const out: string[] = [];
  for (const r of refs.length ? refs : []) {
    const s = doc.context.lookup(r);
    if (s instanceof PDFRawStream) {
      const filter = s.dict.get(PDFName.of("Filter"));
      out.push((filter ? inflateSync(Buffer.from(s.contents)) : Buffer.from(s.contents)).toString("latin1"));
    } else if (s && "getContentsString" in (s as object)) {
      out.push((s as unknown as { getContentsString(): string }).getContentsString());
    }
  }
  return out.join("\n");
}

describe("sheet line PDF pages", () => {
  it("guillotine two-sided: front/back per sheet, slug on the fronts only, rasters by index", () => {
    const data = postcard({}, 40, "two");
    const line = { orderNumber: 11472, lineNumber: 2, data };
    const geometry = sheetLineGeometry(line);
    expect(geometry.cut).toBeNull();
    expect(geometry.sheets).toBe(10);
    const { pages, slugsSkipped } = sheetLinePdfPages({ line, geometry, imageBase: 4 });
    expect(slugsSkipped).toBe(0);
    expect(pages).toHaveLength(20);
    expect(pages.map((p) => p.image).slice(0, 4)).toEqual([4, 5, 4, 5]);
    expect(pages[0]!.slug?.text).toBe("#11472.2  A6 x40  sheet 1/10");
    expect(pages[4]!.slug?.text).toBe("#11472.2  A6 x40  sheet 3/10");
    expect(pages[1]!.slug ?? null).toBeNull();
    expect(pages.every((p) => !p.marksMm && !p.windowMm)).toBe(true);
  });

  it("Purcell: marks + slug on the fronts, the plane as the window when asked", () => {
    const data = postcard({}, 9, "two");
    const line = { orderNumber: 7, lineNumber: 1, data, workshopCut: "purcell" };
    const geometry = sheetLineGeometry(line);
    expect(geometry.cut).not.toBeNull();
    expect(geometry.layout.cardsPerSheet).toBe(2);
    expect(geometry.sheets).toBe(5);
    const { pages } = sheetLinePdfPages({ line, geometry, imageBase: 0, window: true });
    expect(pages).toHaveLength(10);
    expect(pages[0]!.marksMm).toEqual({ xMm: 7.5, yMm: 11.5, widthMm: 210, heightMm: 297 });
    expect(pages[0]!.windowMm).toEqual(pages[0]!.marksMm);
    expect(pages[1]!.marksMm).toBeUndefined();
    expect(pages[1]!.slug ?? null).toBeNull();
    expect(pages[0]!.slug!.yMm).toBeCloseTo(11.5 + 297 - 11.1, 6);
  });

  it("builds landscape A4+ pages, one raster object per distinct image, marks 10 mm from the plane", async () => {
    const data = postcard({}, 6, "one");
    const line = { orderNumber: 7, lineNumber: 1, data, workshopCut: "purcell" };
    const geometry = sheetLineGeometry(line);
    const { pages } = sheetLinePdfPages({ line, geometry, imageBase: 0 });
    const bytes = await buildSheetPdf([await png()], pages, { landscape: true });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    for (const p of doc.getPages()) {
      expect(p.getWidth()).toBeCloseTo(320 * MM, 2);
      expect(p.getHeight()).toBeCloseTo(225 * MM, 2);
    }
    // One image XObject in the whole file.
    const images = doc.context
      .enumerateIndirectObjects()
      .filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype"))?.toString() === "/Image");
    expect(images).toHaveLength(1);
    const c = pageContent(doc, 0);
    // Turned 90°, the plane offset (7.5, 320 − 11.5 − 297 = 11.5 mm), then the marks.
    expect(c).toContain("0 -1 1 0 0 637.79");
    expect(c).toMatch(/1 0 0 1 21\.259\d* 32\.598\d* cm/);
    // Mark square of the first mark: centre 10 mm → 5.5..14.5 mm on the plane.
    expect(c).toMatch(/15\.59\d* 826\.29\d* m/);
    expect(c).toContain("BT");
  });

  it("windowed page = the cut plane (A4 210 × 297), portrait", async () => {
    const data = postcard({}, 2, "one");
    const line = { orderNumber: 7, lineNumber: 1, data, workshopCut: "purcell" };
    const geometry = sheetLineGeometry(line);
    const { pages } = sheetLinePdfPages({ line, geometry, imageBase: 0, window: true });
    const doc = await PDFDocument.load(await buildSheetPdf([await png()], pages));
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(210 * MM, 2);
    expect(doc.getPage(0).getHeight()).toBeCloseTo(297 * MM, 2);
    // The sheet raster is moved by −plane offset so the plane fills the page.
    expect(pageContent(doc, 0)).toMatch(/1 0 0 1 -21\.259\d* -32\.598\d* cm/);
  });

  it("CUT: one plane page, only closed red 1 pt strokes (no image, no text, no fill)", async () => {
    // 8 × 13: ten on an A3+, four on an A4+ — the price puts it on A3+.
    const data = postcard({}, 200, "one", "custom", 8, 13);
    expect(data.postcard!.format).toBe("A3+");
    const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
    const bytes = await buildPostcardCutPdf({ cut: geometry.cut!, orderNumber: 7, orderLineId: "x" });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getWidth()).toBeCloseTo(297 * MM, 2);
    expect(doc.getPage(0).getHeight()).toBeCloseTo(420 * MM, 2);
    const c = pageContent(doc, 0);
    expect(c).not.toMatch(/\bDo\b|\bBT\b|\bf\b|\bre\b/);
    expect(c).toContain("0.89 0.024 0.075 RG");
    expect(c).toContain("1 w");
    const strokes = c.match(/\bS\b/g) ?? [];
    expect(strokes).toHaveLength(geometry.layout.cardsPerSheet);
    expect((c.match(/\bh\b/g) ?? []).length).toBe(geometry.layout.cardsPerSheet);
  });
});
