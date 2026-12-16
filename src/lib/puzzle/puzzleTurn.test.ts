import { deflateSync } from "node:zlib";
import { PDFDocument, PDFRawStream, decodePDFRawStream, PDFArray } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { cmToPx } from "@/lib/printDimensions";
import { puzzlesDict } from "@/lib/i18n/puzzles";
import { computeFlatSheetLayout, drawPlan } from "@/lib/sublimation/flatSheetLayout";
import { FlatSheetPdf, type FlatSheetPdfImage } from "@/lib/sublimation/flatSheetPdf";
import type { SizeCm } from "@/lib/sublimation/flatSheet";
import { checkExactArtwork } from "./puzzleArtwork";
import { puzzleSheetGeometry } from "./puzzleSheet";
import { puzzleArtworkTexts } from "./puzzleText";

const PROMO: SizeCm = { widthCm: 29.6, heightCm: 41.1 };
const A4: SizeCm = { widthCm: 30.7, heightCm: 22 };
const MAGNET: SizeCm = { widthCm: 19.5, heightCm: 28.5 };
const px = (w: number, h: number, dpi = 300) => ({ width: Math.round((w / 2.54) * dpi), height: Math.round((h / 2.54) * dpi) });

/** What the sheet PDF does with a picture (runPuzzleSectionBatch → flatSheetPdf.placedImage). */
function placed(pic: { width: number; height: number }, size: SizeCm) {
  const layout = computeFlatSheetLayout({ count: 1, size, geometry: puzzleSheetGeometry("a3"), dpi: 300 });
  const check = checkExactArtwork(pic, size)!;
  const slot = layout.slots[0]!;
  const box = { width: slot.designWidthPx, height: slot.designHeightPx };
  const rotate = layout.rotated !== check.turned;
  return { layout, check, box, plan: drawPlan(pic, box, rotate, check.fit === "contain" ? "contain" : "cover") };
}

describe("a picture lying the other way from the puzzle file", () => {
  it("landscape 41.1 × 29.6 on PROMO: turned, fills the whole file, no white field", () => {
    const { layout, check, box, plan } = placed(px(41.1, 29.6), PROMO);
    expect(layout.rotated).toBe(false);
    expect(check).toMatchObject({ turned: true, fit: "exact", ratioOff: false, lowRes: false });
    expect(plan.rotate).toBe(true);
    expect(Math.abs(plan.footprint.width - box.width)).toBeLessThan(2);
    expect(Math.abs(plan.footprint.height - box.height)).toBeLessThan(2);
  });

  it("portrait 22 × 30.7 on A4 (whose file is turned on A3): drawn upright in the turned slot, full", () => {
    const { layout, check, box, plan } = placed(px(22, 30.7), A4);
    expect(layout.rotated).toBe(true);
    expect(check).toMatchObject({ turned: true, fit: "exact" });
    expect(plan.rotate).toBe(false);
    expect([box.width, box.height]).toEqual([cmToPx(22, 300), cmToPx(30.7, 300)]);
    expect(Math.abs(plan.footprint.width - box.width)).toBeLessThan(2);
    expect(Math.abs(plan.footprint.height - box.height)).toBeLessThan(2);
  });

  it("40 × 30 (#11591) on PROMO: turned, full bleed, about 4 % cut off — said as a warning with «повёрнуто»", () => {
    const pic = px(40, 30, 150);
    const { check, box, plan } = placed(pic, PROMO);
    expect(check).toMatchObject({ turned: true, fit: "cover", ratioOff: true });
    expect(check.crop).toBeGreaterThan(0.03);
    expect(check.crop).toBeLessThan(0.05);
    expect(plan.footprint.width).toBeGreaterThanOrEqual(box.width - 1);
    expect(plan.footprint.height).toBeGreaterThanOrEqual(box.height - 1);
    const texts = puzzleArtworkTexts({ pixelWidth: pic.width, pixelHeight: pic.height }, PROMO, puzzlesDict("ru"), "ru");
    expect(texts[0]).toContain("повёрнуто");
    expect(texts[1]).toContain("обрежется 4 %");
    expect(texts.join(" ")).not.toContain("белые поля");
  });

  it("far off proportions (a square on PROMO) are fitted whole with white fields", () => {
    const pic = px(30, 30);
    const { check, box, plan } = placed(pic, PROMO);
    expect(check).toMatchObject({ fit: "contain", turned: false });
    expect(plan.footprint.height).toBeLessThan(box.height);
    expect(puzzleArtworkTexts({ pixelWidth: pic.width, pixelHeight: pic.height }, PROMO, puzzlesDict("ru"), "ru").join(" ")).toContain("белые поля");
  });
});

describe("sheet PDF: prints at their exact size", () => {
  /** Image draw matrices (a = width, d = height, e/f = position) of each page, in cm. */
  async function draws(bytes: Uint8Array, digits = 2) {
    const doc = await PDFDocument.load(bytes);
    return doc.getPages().map((page) => {
      const contents = page.node.Contents();
      const streams = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
      const text = streams
        .map((s) => (s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString("latin1") : ""))
        .join("\n");
      const cm = (n: string) => Math.round((Number(n) / 72) * 2.54 * 10 ** digits) / 10 ** digits;
      return {
        page: [cm(String(page.getWidth())), cm(String(page.getHeight()))],
        images: [...text.matchAll(/([\d.]+) 0 0 ([\d.]+) ([\d.-]+) ([\d.-]+) cm/g)].map((m) => [cm(m[1]!), cm(m[2]!), cm(m[3]!), cm(m[4]!)]),
      };
    });
  }
  const image = (size: SizeCm, slot: { designWidthPx: number; designHeightPx: number }): FlatSheetPdfImage => {
    const rowBytes = slot.designWidthPx * 3 + 1;
    return {
      bytes: deflateSync(Buffer.alloc(rowBytes * slot.designHeightPx)),
      width: slot.designWidthPx,
      height: slot.designHeightPx,
      kind: "png",
      fill: true,
      size,
      aspectOff: false,
    };
  };

  it("two magnetic puzzles on A3 and a PROMO: 28.5 × 19.5 (turned) twice, 29.6 × 41.1 once, inside the page", async () => {
    const pdf = await FlatSheetPdf.create("t", puzzleSheetGeometry("a3"), 300);
    const mLayout = computeFlatSheetLayout({ count: 2, size: MAGNET, geometry: puzzleSheetGeometry("a3"), dpi: 300 });
    const m = image(MAGNET, mLayout.slots[0]!);
    await pdf.addSheet([m, m]);
    const pLayout = computeFlatSheetLayout({ count: 1, size: PROMO, geometry: puzzleSheetGeometry("a3"), dpi: 300 });
    await pdf.addSheet([image(PROMO, pLayout.slots[0]!)]);
    const [magnets, promo] = await draws(await pdf.save());
    expect(magnets!.page).toEqual([29.7, 42]);
    expect(magnets!.images).toHaveLength(2);
    for (const [w, h, x, y] of magnets!.images) {
      expect(Math.abs(w! - 28.5)).toBeLessThan(0.02);
      expect(Math.abs(h! - 19.5)).toBeLessThan(0.02);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x! + w!).toBeLessThanOrEqual(29.7);
    }
    const [[w, h]] = promo!.images as [number[]];
    expect(Math.abs(w! - 29.6)).toBeLessThan(0.02);
    expect(Math.abs(h! - 41.1)).toBeLessThan(0.02);
  });

  it("15 Christmas balls on an A4: each drawn at exactly 5.4 × 5.4 cm (not 54.02 mm of whole pixels), inside the page", async () => {
    const BALL: SizeCm = { widthCm: 5.4, heightCm: 5.4 };
    const pdf = await FlatSheetPdf.create("t", puzzleSheetGeometry("a4"), 300);
    const layout = computeFlatSheetLayout({ count: 15, size: BALL, geometry: puzzleSheetGeometry("a4"), dpi: 300 });
    const b = image(BALL, layout.slots[0]!);
    await pdf.addSheet(Array(15).fill(b), puzzleSheetGeometry("a4"));
    const [sheet] = await draws(await pdf.save(), 4);
    expect(sheet!.page).toEqual([21, 29.7]);
    expect(sheet!.images).toHaveLength(15);
    for (const [w, h, x, y] of sheet!.images) {
      expect([w, h]).toEqual([5.4, 5.4]);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x! + w!).toBeLessThanOrEqual(21);
      expect(y! + h!).toBeLessThanOrEqual(29.7);
    }
  });
});
