import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream, type PDFPage } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { computeBusinessCardSheetLayout } from "@/lib/businessCard/businessCardSheetLayout";
import { BUSINESS_CARD_SHEET_DPI, buildButtSheetPngs } from "@/lib/businessCard/businessCardSheetPng";
import { buildSheetPdf } from "@/lib/businessCard/businessCardSheetPdf";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import { cmToPx } from "@/lib/printDimensions";
import {
  BUTT_BAND_MM,
  BUTT_MARK_LENGTH_MM,
  BUTT_MARK_OFFSET_MM,
  buttCropMarksMm,
  buttSheetGeometry,
  sheetWorkshopLayout,
} from "./buttCut";
import { buttSheetLinePages } from "./lineSheetPrint";

const A4PLUS = { sheetWidthCm: 22.5, sheetHeightCm: 32 };
const footprint = (wMm: number, hMm: number, bleedMm = 2) => ({ cardWidthCm: (wMm + 2 * bleedMm) / 10, cardHeightCm: (hMm + 2 * bleedMm) / 10 });

describe("buttSheetGeometry", () => {
  it("90 × 50 business cards, 4 × 3 turned on A4+", () => {
    const layout = computeBusinessCardSheetLayout({ ...A4PLUS, ...footprint(90, 50) });
    expect(layout).toMatchObject({ columns: 4, rows: 3, rotated: true, cardsPerSheet: 12 });
    const g = buttSheetGeometry(layout, 0.2);
    expect(g).toMatchObject({ columns: 4, rows: 3, rotated: true, cellWidthMm: 50, cellHeightMm: 90 });
    expect(g.cells).toHaveLength(12);
    expect(g.block).toEqual({ xMm: 12.5, yMm: 25, widthMm: 200, heightMm: 270 });
    expect(g.band).toEqual({ xMm: 10.5, yMm: 23, widthMm: 204, heightMm: 274 });
    expect(g.cutXsMm).toEqual([12.5, 62.5, 112.5, 162.5, 212.5]);
    expect(g.cutYsMm).toEqual([25, 115, 205, 295]);
    // Butted: each cell starts where the previous one ends.
    expect(g.cells[1]!.xMm).toBe(g.cells[0]!.xMm + 50);
    expect(g.cells[4]!.yMm).toBe(g.cells[0]!.yMm + 90);

    const marks = buttCropMarksMm(g);
    expect(marks).toHaveLength((5 + 4) * 2);
    // Top mark of the first cut line: 1 mm above the band, 4 mm long.
    expect(marks[0]).toEqual({ x1Mm: 12.5, y1Mm: 23 - BUTT_MARK_OFFSET_MM, x2Mm: 12.5, y2Mm: 23 - BUTT_MARK_OFFSET_MM - BUTT_MARK_LENGTH_MM });
    for (const m of marks) {
      for (const v of [m.x1Mm, m.x2Mm]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(225);
      }
      for (const v of [m.y1Mm, m.y2Mm]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(320);
      }
      // Never inside the band.
      const inside = (x: number, y: number) => x > g.band.xMm && x < g.band.xMm + g.band.widthMm && y > g.band.yMm && y < g.band.yMm + g.band.heightMm;
      expect(inside(m.x1Mm, m.y1Mm) || inside(m.x2Mm, m.y2Mm)).toBe(false);
    }
  });

  it("85 × 55 business cards: 2 × 5 upright, block centred", () => {
    const layout = computeBusinessCardSheetLayout({ ...A4PLUS, ...footprint(85, 55) });
    expect(layout).toMatchObject({ columns: 2, rows: 5, rotated: false });
    const g = buttSheetGeometry(layout, 0.2);
    expect(g.block).toEqual({ xMm: 27.5, yMm: 22.5, widthMm: 170, heightMm: 275 });
    expect(g.band.widthMm).toBe(170 + 2 * BUTT_BAND_MM);
    expect(buttCropMarksMm(g)).toHaveLength((3 + 6) * 2);
  });

  it("A6 flyers: 2 × 2, marks cut short at the sheet edge", () => {
    const layout = computeBusinessCardSheetLayout({ ...A4PLUS, ...footprint(105, 148) });
    expect(layout).toMatchObject({ columns: 2, rows: 2, rotated: false });
    const g = buttSheetGeometry(layout, 0.2);
    expect(g.block).toEqual({ xMm: 7.5, yMm: 12, widthMm: 210, heightMm: 296 });
    const marks = buttCropMarksMm(g);
    // Left margin 7.5 − 2 band − 1 gap = 4.5 mm: the 4 mm mark fits; top margin 12 − 3 = 9 mm.
    const leftMarks = marks.filter((m) => m.y1Mm === m.y2Mm && m.x2Mm < m.x1Mm && m.x1Mm < 10);
    expect(leftMarks).toHaveLength(3);
    expect(leftMarks[0]).toMatchObject({ x1Mm: 4.5, x2Mm: 0.5 });
  });

  it("no margin left → marks dropped, never off the sheet", () => {
    const layout = computeBusinessCardSheetLayout({ sheetWidthCm: 10.9, sheetHeightCm: 15.2, ...footprint(105, 148) });
    const g = buttSheetGeometry(layout, 0.2);
    for (const m of buttCropMarksMm(g)) {
      expect(Math.min(m.x1Mm, m.x2Mm)).toBeGreaterThanOrEqual(0);
      expect(Math.max(m.x1Mm, m.x2Mm)).toBeLessThanOrEqual(109);
    }
  });
});

describe("sheetWorkshopLayout", () => {
  const base = { paperSnapshot: {}, bleedCm: 0.2, sides: "one" } as unknown as BusinessCardLineData;
  it("business cards / flyers: bleed by default, butt when stored", () => {
    expect(sheetWorkshopLayout("business_card", base, null, null)).toBe("bleed");
    expect(sheetWorkshopLayout("flyer", base, "butt", null)).toBe("butt");
    expect(sheetWorkshopLayout("business_card", base, "nonsense", null)).toBe("bleed");
  });
  it("postcards: only on the guillotine, never a whole sheet", () => {
    const pc = (o: object) => ({ ...base, postcard: { wholeSheet: false, figuredCut: false, ...o } }) as unknown as BusinessCardLineData;
    expect(sheetWorkshopLayout("postcard", pc({}), "butt", null)).toBe("butt");
    expect(sheetWorkshopLayout("postcard", pc({}), "butt", "purcell")).toBeNull();
    expect(sheetWorkshopLayout("postcard", pc({ wholeSheet: true }), "butt", null)).toBeNull();
  });
  it("sticker sheets, no bleed, no data → null", () => {
    expect(sheetWorkshopLayout("sticker_sheet", { ...base, stickerSheet: {} } as unknown as BusinessCardLineData, "butt", null)).toBeNull();
    expect(sheetWorkshopLayout("flyer", { ...base, bleedCm: 0 }, "butt", null)).toBeNull();
    expect(sheetWorkshopLayout("flyer", null, "butt", null)).toBeNull();
  });
});

async function pageContent(doc: PDFDocument, page: PDFPage): Promise<string> {
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
  return streams
    .map((s) => (s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString("latin1") : ""))
    .join("\n");
}

describe("butt sheet raster + PDF", { timeout: 60_000 }, () => {
  it("90 × 50 two-sided: page size unchanged, band in each side's colour, marks on the front only", async () => {
    const layout = computeBusinessCardSheetLayout({ ...A4PLUS, ...footprint(90, 50) });
    const butt = buttSheetGeometry(layout, 0.2);
    const art = (c: { r: number; g: number; b: number }) =>
      sharp({ create: { width: cmToPx(9.4, 300), height: cmToPx(5.4, 300), channels: 3, background: c } }).png().toBuffer();
    const sides = await buildButtSheetPngs({
      layout,
      butt,
      trim: { widthCm: 9, heightCm: 5 },
      bleedCm: 0.2,
      sides: [
        { label: "front", fileName: "f.png", buffer: await art({ r: 20, g: 40, b: 110 }), bandRgb: [20, 40, 110] },
        { label: "back", fileName: "b.png", buffer: await art({ r: 200, g: 30, b: 30 }), bandRgb: [200, 30, 30] },
      ],
    });
    // Raster: white margin, band colour 1 mm outside the block, card colour inside.
    const px = async (png: Buffer, xMm: number, yMm: number) => {
      const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
      const x = cmToPx(xMm / 10, BUSINESS_CARD_SHEET_DPI);
      const y = cmToPx(yMm / 10, BUSINESS_CARD_SHEET_DPI);
      const i = (y * info.width + x) * info.channels;
      return [data[i], data[i + 1], data[i + 2]];
    };
    expect(await px(sides[0]!.png, 5, 5)).toEqual([255, 255, 255]);
    expect(await px(sides[0]!.png, butt.block.xMm - 1, 100)).toEqual([20, 40, 110]);
    expect(await px(sides[0]!.png, butt.block.xMm + 1, 100)).toEqual([20, 40, 110]);
    expect(await px(sides[1]!.png, butt.block.xMm - 1, 100)).toEqual([200, 30, 30]);
    // No grey outline at the block edge.
    expect(await px(sides[0]!.png, butt.band.xMm + 0.1, 150)).toEqual([20, 40, 110]);

    const bytes = await buildSheetPdf(sides.map((s) => s.png), buttSheetLinePages(butt, 2), { landscape: true });
    const doc = await PDFDocument.load(bytes);
    const pages = doc.getPages();
    expect(pages).toHaveLength(2);
    for (const page of pages) {
      // Same as the bleed layout: the A4+ sheet laid landscape.
      expect((page.getWidth() * 25.4) / 72).toBeCloseTo(320, 3);
      expect((page.getHeight() * 25.4) / 72).toBeCloseTo(225, 3);
    }
    const front = await pageContent(doc, pages[0]!);
    const back = await pageContent(doc, pages[1]!);
    expect(front.match(/ l\n/g) ?? []).toHaveLength(buttCropMarksMm(butt).length);
    expect(front).toContain("0.3 w");
    expect(back.match(/ l\n/g) ?? []).toHaveLength(0);
  });

  it("trim-size artwork is used whole; artwork with bleed has it cropped", async () => {
    const layout = computeBusinessCardSheetLayout({ ...A4PLUS, ...footprint(90, 50) });
    const butt = buttSheetGeometry(layout, 0.2);
    // Card with bleed: 2 mm red bleed, blue inside the trim.
    const withBleed = await sharp({ create: { width: cmToPx(9.4, 300), height: cmToPx(5.4, 300), channels: 3, background: { r: 255, g: 0, b: 0 } } })
      .composite([{ input: { create: { width: cmToPx(9, 300), height: cmToPx(5, 300), channels: 3, background: { r: 0, g: 0, b: 255 } } }, left: cmToPx(0.2, 300), top: cmToPx(0.2, 300) }])
      .png()
      .toBuffer();
    const [sheet] = await buildButtSheetPngs({
      layout,
      butt,
      trim: { widthCm: 9, heightCm: 5 },
      bleedCm: 0.2,
      sides: [{ label: "front", fileName: "f.png", buffer: withBleed, bandRgb: [0, 0, 255] }],
    });
    const { data, info } = await sharp(sheet!.png).raw().toBuffer({ resolveWithObject: true });
    const at = (xMm: number, yMm: number) => {
      const i = (cmToPx(yMm / 10, 300) * info.width + cmToPx(xMm / 10, 300)) * info.channels;
      return [data[i], data[i + 1], data[i + 2]];
    };
    // Just inside a card and at an inner card boundary: no red bleed left.
    expect(at(butt.block.xMm + 0.3, butt.block.yMm + 0.3)).toEqual([0, 0, 255]);
    expect(at(butt.cutXsMm[1]! - 0.2, butt.block.yMm + 40)).toEqual([0, 0, 255]);
    expect(at(butt.cutXsMm[1]! + 0.2, butt.block.yMm + 40)).toEqual([0, 0, 255]);

    // Trim-size artwork (90 × 50) with a 1 mm green rim: kept whole, so the rim sits at the cut.
    const trimSized = await sharp({ create: { width: cmToPx(9, 300), height: cmToPx(5, 300), channels: 3, background: { r: 0, g: 160, b: 0 } } })
      .composite([{ input: { create: { width: cmToPx(8.8, 300), height: cmToPx(4.8, 300), channels: 3, background: { r: 0, g: 0, b: 255 } } }, left: cmToPx(0.1, 300), top: cmToPx(0.1, 300) }])
      .png()
      .toBuffer();
    const [sheet2] = await buildButtSheetPngs({
      layout,
      butt,
      trim: { widthCm: 9, heightCm: 5 },
      bleedCm: 0.2,
      sides: [{ label: "front", fileName: "t.png", buffer: trimSized, bandRgb: [0, 160, 0] }],
    });
    const raw2 = await sharp(sheet2!.png).raw().toBuffer({ resolveWithObject: true });
    const at2 = (xMm: number, yMm: number) => {
      const i = (cmToPx(yMm / 10, 300) * raw2.info.width + cmToPx(xMm / 10, 300)) * raw2.info.channels;
      return [raw2.data[i], raw2.data[i + 1], raw2.data[i + 2]];
    };
    expect(at2(butt.block.xMm + 0.4, butt.block.yMm + 40)).toEqual([0, 160, 0]);
    expect(at2(butt.block.xMm + 3, butt.block.yMm + 40)).toEqual([0, 0, 255]);
  });
});
