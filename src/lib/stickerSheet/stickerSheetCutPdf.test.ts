import { readFile } from "node:fs/promises";
import path from "node:path";
import { inflateSync } from "node:zlib";
import sharp from "sharp";
import { PDFArray, PDFDocument, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { MM_TO_PT } from "@/lib/largeFormat/cutFramePdf";
import { alphaPng, ribbonBannerPng } from "@/lib/cutContour/testShapes";
import { buildStickerSheetLineData, computeStickerSheetLayout, stickerFileSizeColumns, stickerSheetPrintLayout, type StickerShape } from "./stickerSheet";
import { CutArtworkUnsupportedError } from "@/lib/cutContour/artwork";
import { StickerSheetPdfError, buildStickerSheetPdf, stickerSheetPdfFileName, stickerTraceRequest } from "./stickerSheetCutPdf";
import { stickerOutlineCloseRadiusMm } from "./stickerSheet";
import { traceCutFile } from "@/lib/cutContour/artwork";

/** Raw PDF + every inflated stream (`contentOnly`: the inflated streams alone). */
function pdfText(bytes: Uint8Array, contentOnly = false): string {
  const buf = Buffer.from(bytes);
  const latin = buf.toString("latin1");
  let out = contentOnly ? "" : latin;
  const re = /stream\r?\n/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(latin))) {
    const start = m.index + m[0].length;
    const end = latin.indexOf("endstream", start);
    if (end < 0) break;
    try {
      out += "\n" + inflateSync(buf.subarray(start, end)).toString("latin1");
    } catch {
      /* not flate */
    }
  }
  return out;
}

const pageCount = (bytes: Uint8Array) => (Buffer.from(bytes).toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
const mediaBoxes = (bytes: Uint8Array) =>
  [...Buffer.from(bytes).toString("latin1").matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)].map((m) => m[1]!.trim().split(/\s+/).map(Number));

function line(shape: StickerShape, w: number, h: number, quantity: number, cut = true, format: "A3+" | "A4+" = "A3+") {
  const r = buildStickerSheetLineData({
    paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
    avgPaperCostPerSheet: null,
    shape,
    widthMm: w,
    heightMm: h,
    cut,
    format,
    quantityMode: "pieces",
    quantity,
    customerType: "retail",
  });
  if (!r.ok) throw new Error(r.code);
  return r.data;
}

/** Every page's content stream(s), inflated (pdf-lib), in page order. */
async function pageContents(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes);
  return doc.getPages().map((pg) => {
    const c = pg.node.Contents();
    const streams = c instanceof PDFArray ? c.asArray().map((r) => doc.context.lookup(r)) : [c];
    return streams.map((st) => Buffer.from(decodePDFRawStream(st as PDFRawStream).decode()).toString("latin1")).join("\n");
  });
}

/** Artwork drawn on a PRINT page: its rect in mm from the page top (unrotated placements). */
function drawnArt(content: string, pageHeightMm: number): Array<{ x: number; y: number; w: number; h: number }> {
  const k = MM_TO_PT;
  const n = String.raw`(-?[\d.]+)`;
  const re = new RegExp(String.raw`${n} ${n} ${n} ${n} ${n} ${n} cm\n/CutArt[^\s]* Do`, "g");
  return [...content.matchAll(re)].map((m) => {
    const [a, , , d, e, f] = m.slice(1, 7).map(Number) as [number, number, number, number, number, number];
    return { x: e / k, y: pageHeightMm - (f + d) / k, w: a / k, h: d / k };
  });
}

async function opaquePng(w: number, h: number): Promise<Buffer> {
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 40, g: 90, b: 200, alpha: 1 } } }).png().toBuffer();
}

describe("sticker sheet PDFs", () => {
  it("file names are ASCII: stickers-<order>-<line>-A3plus-<n>sheets-print/cut.pdf", () => {
    expect(stickerSheetPdfFileName(11669, 2, "A3+", 10, "print")).toBe("stickers-11669-2-A3plus-10sheets-print.pdf");
    expect(stickerSheetPdfFileName(11669, 2, "A4+", 4, "cut")).toBe("stickers-11669-2-A4plus-4sheets-cut.pdf");
  });

  it("PRINT: page = A3, one page per sheet, artwork once, marks + numbers, no red; CUT: one page, red strokes only, same spots", async () => {
    const data = line("rect", 50, 33, 200); // 56 per sheet → 4 sheets
    expect(data.sheetsUsed).toBe(4);
    const file = { id: "f1", fileName: "a.png", buffer: await opaquePng(591, 390) };
    const common = { data, orderNumber: 11637, lineNumber: 1, orderLineId: "l1", files: [file] };
    const print = await buildStickerSheetPdf({ ...common, kind: "print" });
    const cut = await buildStickerSheetPdf({ ...common, kind: "cut" });
    expect(print.sheets).toBe(4);
    expect(print.perSheet).toBe(56);
    expect([print.pageWidthMm, print.pageHeightMm]).toEqual([297, 420]);
    expect(print.fileName).toBe("stickers-11637-1-A3plus-4sheets-print.pdf");
    expect(pageCount(print.bytes)).toBe(4);
    expect(pageCount(cut.bytes)).toBe(1);
    for (const [, , w, h] of [...mediaBoxes(print.bytes), ...mediaBoxes(cut.bytes)]) {
      expect(w).toBeCloseTo(297 * MM_TO_PT, 2);
      expect(h).toBeCloseTo(420 * MM_TO_PT, 2);
    }
    const pt = pdfText(print.bytes);
    expect((pt.match(/\/Subtype\s*\/Image/g) ?? []).length).toBe(1);
    expect((pt.match(/ Do\n/g) ?? []).length).toBe(56 * 4);
    // Marks: 9 mm squares centred 10 mm from the A3 page edges (5.5–14.5 mm).
    const k0 = MM_TO_PT;
    const page1 = pdfText(print.bytes, true);
    const pageMoves = [...page1.matchAll(/([\d.]+) ([\d.]+) m\n/g)].map((m) => [Number(m[1]), Number(m[2])]);
    for (const [x, y] of [
      [5.5, 420 - 5.5],
      [297 - 14.5, 420 - 5.5],
      [5.5, 14.5],
      [297 - 14.5, 14.5],
    ]) {
      expect(pageMoves.some(([a, b]) => Math.abs(a! - x! * k0) < 1e-2 && Math.abs(b! - y! * k0) < 1e-2), `mark ${x},${y}`).toBe(true);
    }
    expect(pt).not.toContain("0.89 0.024 0.075");
    expect(pt).toContain("1 1 0 rg");
    expect(pt).toContain(Buffer.from("11637-1 3/4").toString("hex").toUpperCase());

    expect(pdfText(cut.bytes)).not.toMatch(/\/Subtype\s*\/Image/);
    const ct = pdfText(cut.bytes, true);
    expect(ct).not.toMatch(/\bBT\b/);
    expect(ct).not.toMatch(/\bDo\b/);
    expect(ct).not.toMatch(/\brg\b/);
    expect(new Set(ct.match(/[\d.]+ [\d.]+ [\d.]+ RG/g))).toEqual(new Set(["0.89 0.024 0.075 RG"]));
    expect((ct.match(/\bh\n/g) ?? []).length).toBe(56);

    // Piece N: the image's corner in PRINT ↔ the cut rectangle's start (inset 0.3 mm) in CUT.
    const k = MM_TO_PT;
    const firstPage = pdfText(print.bytes, true);
    const cms = [...firstPage.matchAll(/([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) cm\n/g)]
      .map((m) => m.slice(1).map(Number))
      .slice(0, 56);
    const moves = [...ct.matchAll(/([\d.]+) ([\d.]+) m\n/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(moves).toHaveLength(56);
    // Turned 90° (33 across, 50 down): image matrix [0 −W·k H·k 0 x·k (Hp−y)·k], cut starts at local (0.3, 0.3).
    for (const [a, b, c, d, e, f] of cms) {
      expect(a).toBeCloseTo(0, 6);
      expect(d).toBeCloseTo(0, 6);
      expect(b).toBeCloseTo(-50 * k, 3);
      expect(c).toBeCloseTo(33 * k, 3);
      // Local (0.3, 0.3) → page (x + 33 − 0.3, y + 0.3).
      const want = [e! + 32.7 * k, f! - 0.3 * k];
      expect(moves.some(([x, y]) => Math.abs(x! - want[0]!) < 1e-3 && Math.abs(y! - want[1]!) < 1e-3)).toBe(true);
    }
  });

  it("«по контуру» traces the ribbon (many points per piece); JPEG falls back to rounded corners, flagged", async () => {
    const data = line("contour", 90, 20, 51);
    const file = { id: "f1", fileName: "banner.png", buffer: await ribbonBannerPng() };
    const cut = await buildStickerSheetPdf({ data, orderNumber: 11669, lineNumber: 2, orderLineId: "l", files: [file], kind: "cut" });
    expect(cut.tracedFallback).toBe(false);
    expect(cut.perSheet).toBe(51);
    expect(cut.sheets).toBe(1);
    const ct = pdfText(cut.bytes, true);
    expect((ct.match(/\bh\n/g) ?? []).length).toBe(51);
    expect((ct.match(/ l\n/g) ?? []).length / 51).toBeGreaterThan(20);

    const jpeg = await sharp({ create: { width: 300, height: 67, channels: 3, background: { r: 1, g: 2, b: 3 } } }).jpeg().toBuffer();
    const fb = await buildStickerSheetPdf({ data, orderNumber: 11669, lineNumber: 2, orderLineId: "l", files: [{ id: "j", fileName: "b.jpg", buffer: jpeg }], kind: "cut" });
    expect(fb.tracedFallback).toBe(true);
    expect((pdfText(fb.bytes, true).match(/ c\n/g) ?? []).length).toBe(51 * 4);
  });

  it("circle → circle path; print only (no cut) → no marks, no CUT file", async () => {
    const data = line("circle", 65, 65, 24, false);
    const file = { id: "f1", fileName: "a.png", buffer: await opaquePng(300, 300) };
    const print = await buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [file], kind: "print" });
    const pt = pdfText(print.bytes);
    expect(pt).not.toContain("1 1 0 rg");
    // No marks → no sheet number either, and nothing kept clear: 24 Ø65 on the A3 page.
    expect(print.perSheet).toBe(24);
    expect(pt).not.toMatch(/\bTj\b/);
    await expect(buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [file], kind: "cut" })).rejects.toThrow(
      "sticker_sheet_no_cut",
    );
    const withCut = line("circle", 65, 65, 23, true);
    const cut = await buildStickerSheetPdf({ data: withCut, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [file], kind: "cut" });
    expect(cut.perSheet).toBe(23);
    const ct = pdfText(cut.bytes, true);
    expect((ct.match(/ c\n/g) ?? []).length).toBe(23 * 4);
    expect((ct.match(/ l\n/g) ?? []).length).toBe(0);
  });

  it("A4+: two halves on one A3 page (pages = pairs), shared marks, grey trim ticks in PRINT only", async () => {
    const data = line("rect", 40, 40, 60, true, "A4+");
    expect(data.cardsPerSheet).toBe(24);
    expect(data.sheetsUsed).toBe(4); // 60 / 24 → 3 → pairs: 4 A4+
    const file = { id: "f1", fileName: "a.png", buffer: await opaquePng(200, 200) };
    const print = await buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [file], kind: "print" });
    expect(print.pages).toBe(2);
    expect(pageCount(print.bytes)).toBe(2);
    const [, , w, h] = mediaBoxes(print.bytes)[0]!;
    expect(w).toBeCloseTo(297 * MM_TO_PT, 2);
    expect(h).toBeCloseTo(420 * MM_TO_PT, 2);
    const pt = pdfText(print.bytes, true);
    expect((pt.match(/ Do\n/g) ?? []).length).toBe(2 * 2 * 24);
    // Marks at the A3 corners; the trim tick at the middle (y = 210 mm) at both edges, grey.
    const moves = [...pt.matchAll(/([\d.]+) ([\d.]+) m\n/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(moves.some(([a, b]) => Math.abs(a! - (297 - 14.5) * MM_TO_PT) < 1e-2 && Math.abs(b! - 14.5 * MM_TO_PT) < 1e-2)).toBe(true);
    expect(moves.some(([a, b]) => Math.abs(a!) < 1e-2 && Math.abs(b! - 210 * MM_TO_PT) < 1e-2)).toBe(true);
    expect(pt).toContain("0.6 0.6 0.6 RG");
    const cut = await buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [file], kind: "cut" });
    const ct = pdfText(cut.bytes, true);
    expect(ct).not.toContain("0.6 0.6 0.6 RG");
    expect((ct.match(/\bh\n/g) ?? []).length).toBe(2 * 24);
  });

  it("«одним контуром»: the cut runs the kayma outside the artwork, letters bridged into one outline", async () => {
    // Three letters 2 mm apart on a transparent 60×20 mm artwork.
    const PX = 10;
    const letters = await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${60 * PX}" height="${20 * PX}">` +
          [0, 1, 2].map((i) => `<rect x="${(4 + i * 18) * PX}" y="${4 * PX}" width="${16 * PX}" height="${12 * PX}" fill="#111"/>`).join("") +
          `</svg>`,
      ),
    )
      .png()
      .toBuffer();
    const r = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "contour",
      widthMm: 60,
      heightMm: 20,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 10,
      customerType: "retail",
      cutModeChoice: "outline",
    });
    if (!r.ok) throw new Error(r.code);
    const file = { id: "f", fileName: "abc.png", buffer: letters };
    const cut = await buildStickerSheetPdf({ data: r.data, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [file], kind: "cut" });
    expect(cut.tracedFallback).toBe(false);
    const ct = pdfText(cut.bytes, true);
    // One closed loop per sticker (the 3 letters are one outline).
    expect((ct.match(/\bh\n/g) ?? []).length).toBe(cut.perSheet);
    const shapeData = { ...r.data, stickerSheet: { ...r.data.stickerSheet!, cutModeChoice: "shape" as const, cutMode: "shape" as const, kaymaMm: undefined } };
    const byShape = await buildStickerSheetPdf({ data: shapeData, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [file], kind: "cut" });
    // By shape: each letter its own loop.
    expect((pdfText(byShape.bytes, true).match(/\bh\n/g) ?? []).length).toBe(3 * byShape.perSheet);
  });

  it("«одним контуром»: gaps between letters are filled — one smooth die-cut outline, no deep notches", async () => {
    // Three bars 10 mm wide, 3 mm apart, 30 mm tall on a 60×40 mm sticker (like «ANVI» letters).
    const PX = 10;
    const bars = await sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="${60 * PX}" height="${40 * PX}">` +
          [0, 1, 2].map((i) => `<rect x="${(11 + i * 13) * PX}" y="${5 * PX}" width="${10 * PX}" height="${30 * PX}" fill="#111"/>`).join("") +
          `</svg>`,
      ),
    )
      .png()
      .toBuffer();
    const req = stickerTraceRequest({ shape: "contour", cut: true, cutMode: "outline", kaymaMm: 2, widthMm: 60, heightMm: 40 });
    expect(req).toEqual({ offsetMm: -2, mergeGapMm: 12 });
    expect(stickerOutlineCloseRadiusMm(30, 12)).toBe(4);
    const r = await traceCutFile(bars, "bars.png", { widthMm: 60, heightMm: 40 }, req!.offsetMm, { mergeGapMm: req!.mergeGapMm });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.contours.cut).toHaveLength(1);
    const loop = r.contours.cut[0]!;
    // The block 36 × 30 mm grown by the 2 mm kayma ≈ 40 × 34 (rounded corners): the notches are gone.
    const area = Math.abs(loop.reduce((a, p, i) => a + p.x * loop[(i + 1) % loop.length]!.y - loop[(i + 1) % loop.length]!.x * p.y, 0) / 2);
    expect(area).toBeGreaterThan(40 * 34 * 0.95);
    // The cut passes above the gap between bars at the kayma, not down into it.
    const ysAtGap = loop.filter((p) => Math.abs(p.x - 22) < 1).map((p) => p.y);
    expect(Math.max(...ysAtGap.filter((y) => y < 20))).toBeLessThan(4);
  });

  it("«каждую отдельно» (prod #12029.2): 24 closed red cuts on a page of 2 sheets; PRINT has grey ticks at the sheet corners", { timeout: 60_000 }, async () => {
    const buffer = await readFile(path.join(process.cwd(), "src/lib/cutContour/__fixtures__/ready-sheet-12029-alpha.png"));
    const r = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "contour",
      widthMm: 145,
      heightMm: 210,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 30,
      customerType: "retail",
      cutModeChoice: "auto",
      cutModeResolved: "each",
    });
    if (!r.ok) throw new Error(r.code);
    const common = { orderNumber: 12029, lineNumber: 2, orderLineId: "l", files: [{ id: "f", fileName: "sheet.png", buffer }] };
    const cut = await buildStickerSheetPdf({ ...common, data: r.data, kind: "cut" });
    expect([cut.perSheet, cut.sheets, cut.tracedFallback]).toEqual([2, 15, false]);
    const ct = pdfText(cut.bytes, true);
    expect((ct.match(/\bh\n/g) ?? []).length).toBe(24);
    // Only red strokes: no ticks, no text, no picture.
    expect(new Set(ct.match(/[\d.]+ [\d.]+ [\d.]+ RG/g))).toEqual(new Set(["0.89 0.024 0.075 RG"]));
    expect(ct).not.toMatch(/\bBT\b|\bDo\b|\brg\b/);

    const print = await buildStickerSheetPdf({ ...common, data: r.data, kind: "print" });
    const pt = pdfText(print.bytes, true);
    const grey = /0\.6 0\.6 0\.6 RG\n[\d.]+ w\n([\s\S]*?)\nQ/.exec(pt);
    expect(grey).not.toBeNull();
    const ticks = [...grey![1]!.matchAll(/([\d.]+) ([\d.]+) m\n([\d.]+) ([\d.]+) l\nS/g)].map((m) => m.slice(1).map((v) => Number(v) / MM_TO_PT));
    expect(ticks).toHaveLength(14);
    // 210 × 145 mm sheets, centred: none of the ticks is on them.
    const slots = stickerSheetPrintLayout(r.data)!.layout.pagePlacements;
    for (const [x0, y0, x1, y1] of ticks as [number, number, number, number][]) {
      for (const s of slots) {
        const top = 420 - s.yMm;
        const off = Math.max(x0, x1) < s.xMm - 0.4 || Math.min(x0, x1) > s.xMm + s.widthMm + 0.4 || Math.min(y0, y1) > top + 0.4 || Math.max(y0, y1) < top - s.heightMm - 0.4;
        expect(off, JSON.stringify([x0, y0, x1, y1])).toBe(true);
      }
    }
    // The other modes print no ticks.
    for (const cutMode of ["shape", "outline"] as const) {
      const data = { ...r.data, stickerSheet: { ...r.data.stickerSheet!, cutModeChoice: cutMode, cutMode } };
      const other = await buildStickerSheetPdf({ ...common, data, kind: "print" });
      expect(pdfText(other.bytes, true), cutMode).not.toContain("0.6 0.6 0.6 RG");
    }
  });

  it("«Пакет файлов»: designs pooled over the pages (copies consecutive); CUT has a page per PRINT page", async () => {
    const colours = ["#c00", "#0a0", "#00c"];
    const files = await Promise.all(
      colours.map(async (c, i) => ({
        id: `f${i}`,
        fileName: `design${i + 1}.png`,
        buffer: await sharp({ create: { width: 300, height: 270, channels: 4, background: c } }).png().toBuffer(),
        copies: [5, 4, 3][i]!,
      })),
    );
    const data = { ...line("rect", 100, 90, 12), stickerSheet: { ...line("rect", 100, 90, 12).stickerSheet!, pooled: true } };
    expect(data.cardsPerSheet).toBe(9);
    expect(data.sheetsUsed).toBe(2);
    const print = await buildStickerSheetPdf({ data, orderNumber: 7, lineNumber: 1, orderLineId: "l", files, kind: "print" });
    expect(print.pages).toBe(2);
    const pt = pdfText(print.bytes);
    // 3 images, embedded once each; 12 pieces drawn in all.
    expect((pt.match(/\/Subtype\s*\/Image/g) ?? []).length).toBe(3);
    expect((pdfText(print.bytes, true).match(/ Do\n/g) ?? []).length).toBe(12);
    expect(pt).toContain(Buffer.from("7-1 2/2").toString("hex").toUpperCase());
    const cut = await buildStickerSheetPdf({ data, orderNumber: 7, lineNumber: 1, orderLineId: "l", files, kind: "cut" });
    expect(pageCount(cut.bytes)).toBe(2);
    expect((pdfText(cut.bytes, true).match(/\bh\n/g) ?? []).length).toBe(12);
  });

  it("a sticker that does not fit: Russian message, not a raw code", async () => {
    const data = line("rect", 100, 100, 10);
    const bad = { ...data, stickerSheet: { ...data.stickerSheet!, widthMm: 295, heightMm: 410 } };
    const file = { id: "f1", fileName: "a.png", buffer: await opaquePng(100, 100) };
    const err = await buildStickerSheetPdf({ data: bad, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [file], kind: "print" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StickerSheetPdfError);
    expect((err as StickerSheetPdfError).messageRu).toMatch(/^Наклейка 295×410 мм не помещается на страницу A3/);
  });

  it("WebP artwork is read for PRINT and CUT; an unreadable file is a Russian error, not a crash", async () => {
    const data = line("contour", 90, 20, 51);
    const webp = await sharp(await ribbonBannerPng()).webp({ lossless: true }).toBuffer();
    const file = { id: "w", fileName: "banner.webp", buffer: webp };
    const cut = await buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [file], kind: "cut" });
    expect(cut.tracedFallback).toBe(false);
    const print = await buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [file], kind: "print" });
    expect(pageCount(print.bytes)).toBe(1);
    const junk = { id: "x", fileName: "a.cdr", buffer: Buffer.from("not an image at all") };
    await expect(buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", files: [junk], kind: "print" })).rejects.toBeInstanceOf(
      CutArtworkUnsupportedError,
    );
  });

  it("«Пакет файлов» of mixed sizes (#11730): every design at its own size, a PRINT and a CUT page per sheet, cut lines per sticker", async () => {
    const designs = [
      ...Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, w: 100, h: 90, copies: i < 2 ? 5 : 4 })),
      { id: "b0", w: 70, h: 110, copies: 8 },
      { id: "b1", w: 70, h: 110, copies: 8 },
      { id: "c0", w: 90, h: 130, copies: 8 },
      { id: "c1", w: 90, h: 130, copies: 8 },
    ];
    const r = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "rect",
      widthMm: 100,
      heightMm: 90,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 74,
      customerType: "retail",
      pooled: true,
      designs: designs.map((d) => ({ widthMm: d.w, heightMm: d.h, copies: d.copies })),
    });
    if (!r.ok) throw new Error(r.code);
    expect(r.data.sheetsUsed).toBe(8);
    const files = await Promise.all(
      designs.map(async (d) => ({
        id: d.id,
        fileName: `${d.id}.png`,
        copies: d.copies,
        stickerWidthMm: d.w,
        stickerHeightMm: d.h,
        buffer: await opaquePng(d.w * 4, d.h * 4),
      })),
    );
    const common = { data: r.data, orderNumber: 11730, lineNumber: 1, orderLineId: "l", files };
    const print = await buildStickerSheetPdf({ ...common, kind: "print" });
    expect(print.sheets).toBe(8);
    expect(print.pages).toBe(8);
    expect(print.aspectMismatch).toBe(false);
    expect(pageCount(print.bytes)).toBe(8);
    const pt = pdfText(print.bytes);
    expect((pt.match(/\/Subtype\s*\/Image/g) ?? []).length).toBe(14);
    expect((pdfText(print.bytes, true).match(/ Do\n/g) ?? []).length).toBe(74);
    expect(pt).toContain(Buffer.from("11730-1 8/8").toString("hex").toUpperCase());
    const cut = await buildStickerSheetPdf({ ...common, kind: "cut" });
    expect(pageCount(cut.bytes)).toBe(8);
    // One closed red path per sticker.
    expect((pdfText(cut.bytes, true).match(/\bh\n/g) ?? []).length).toBe(74);
    // Same file name rule (sheets of the format).
    expect(print.fileName).toBe("stickers-11730-1-A3plus-8sheets-print.pdf");
  });

  it("mixed pack: a design whose size no longer fits the page is a Russian error naming it", async () => {
    const r = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "rect",
      widthMm: 100,
      heightMm: 90,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 3,
      customerType: "retail",
      pooled: true,
      designs: [{ copies: 2 }, { widthMm: 50, heightMm: 50, copies: 1 }],
    });
    if (!r.ok) throw new Error(r.code);
    const files = [
      { id: "x", fileName: "x.png", copies: 2, stickerWidthMm: 100, stickerHeightMm: 90, buffer: await opaquePng(100, 90) },
      { id: "y", fileName: "y.png", copies: 1, stickerWidthMm: 300, stickerHeightMm: 300, buffer: await opaquePng(100, 100) },
    ];
    const err = await buildStickerSheetPdf({ data: r.data, orderNumber: 1, lineNumber: 1, orderLineId: "l", files, kind: "print" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StickerSheetPdfError);
    expect((err as StickerSheetPdfError).messageRu).toMatch(/^Наклейка 300×300 мм не помещается/);
  });

  it("mixed pack «по контуру»: each design traced at its own size (a 9×2 cm banner and a 5×5 cm disc), a cut per sticker", async () => {
    const r = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "contour",
      widthMm: 90,
      heightMm: 20,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 13,
      customerType: "retail",
      cutModeChoice: "shape",
      pooled: true,
      designs: [{ copies: 7 }, { widthMm: 50, heightMm: 50, copies: 6 }],
    });
    if (!r.ok) throw new Error(r.code);
    expect(r.data.stickerSheet?.mixedSizes).toBe(true);
    const disc = await alphaPng(500, 500, '<circle cx="250" cy="250" r="240" fill="#1d4ed8"/>');
    const files = [
      { id: "banner", fileName: "banner.png", copies: 7, stickerWidthMm: 90, stickerHeightMm: 20, buffer: await ribbonBannerPng() },
      { id: "disc", fileName: "disc.png", copies: 6, stickerWidthMm: 50, stickerHeightMm: 50, buffer: disc },
    ];
    const cut = await buildStickerSheetPdf({ data: r.data, orderNumber: 5, lineNumber: 1, orderLineId: "l", files, kind: "cut" });
    expect(cut.tracedFallback).toBe(false);
    expect(cut.aspectMismatch).toBe(false);
    expect(cut.pages).toBe(1);
    // Each traced sticker is one closed path.
    expect((pdfText(cut.bytes, true).match(/\bh\n/g) ?? []).length).toBe(13);
    // Each cut's extent: 7 banners traced at 90×20 (the ribbon ~85.6×16.5, either way round), 6 discs at 50×50
    // (a 96 % circle, inset 0.3 → ~47.4) — each at its own size, the disc not stretched to the banner's.
    const boxes = pdfText(cut.bytes, true)
      .split(/\bh\n/)
      .map((chunk) => [...chunk.matchAll(/([\d.]+) ([\d.]+) [ml]\n/g)].map((m) => [Number(m[1]) / MM_TO_PT, Number(m[2]) / MM_TO_PT]))
      .filter((pts) => pts.length > 2)
      .map((pts) => {
        const xs = pts.map((p) => p[0]!);
        const ys = pts.map((p) => p[1]!);
        const w = Math.max(...xs) - Math.min(...xs);
        const h = Math.max(...ys) - Math.min(...ys);
        return [Math.max(w, h), Math.min(w, h)];
      });
    expect(boxes).toHaveLength(13);
    const banners = boxes.filter(([a, b]) => Math.abs(a! - 85.6) < 1 && Math.abs(b! - 16.5) < 1);
    const discs = boxes.filter(([a, b]) => Math.abs(a! - 47.4) < 1 && Math.abs(b! - 47.4) < 1);
    expect([banners.length, discs.length]).toEqual([7, 6]);
  });

  it("«листов» pack on A4+: each A4 half one design in its own grid — sizes per half, odd half empty; CUT matches PRINT", async () => {
    // a: 3 cm ×2 sheets, b: 4 cm ×1, c: 3.5 cm ×2 → 5 halves → 6 A4+ (3 A3 pages), the last bottom half empty.
    const designs = [
      { id: "a", d: 30, sheets: 2 },
      { id: "b", d: 40, sheets: 1 },
      { id: "c", d: 35, sheets: 2 },
    ];
    const per = (d: number) =>
      computeStickerSheetLayout({ format: "A4+", widthMm: d, heightMm: d, marginMm: 5, gapMm: 3, cut: true, shape: "circle" }).cardsPerSheet;
    const r = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "circle",
      widthMm: 30,
      heightMm: 30,
      cut: true,
      format: "A4+",
      quantityMode: "sheets",
      quantity: designs.reduce((s2, x) => s2 + x.sheets * per(x.d), 0),
      customerType: "retail",
      pooled: true,
      designs: designs.map((x) => ({ widthMm: x.d, heightMm: x.d, copies: x.sheets * per(x.d) })),
    });
    if (!r.ok) throw new Error(r.code);
    expect(r.data.sheetsUsed).toBe(6);
    const files = await Promise.all(
      designs.map(async (x, i) => ({
        id: x.id,
        fileName: `${i + 1}.png`,
        copies: r.designCopies![i]!,
        ...stickerFileSizeColumns(r.data, { widthMm: x.d, heightMm: x.d }),
        buffer: await opaquePng(x.d * 4, x.d * 4),
      })),
    );
    const common = { data: r.data, orderNumber: 12112, lineNumber: 1, orderLineId: "l", files };
    const print = await buildStickerSheetPdf({ ...common, kind: "print" });
    expect(print.pages).toBe(3);
    expect(print.fileName).toBe("stickers-12112-1-A4plus-6sheets-print.pdf");
    const H = 420;
    const pages = (await pageContents(print.bytes)).map((c) => drawnArt(c, H));
    expect(pages).toHaveLength(3);
    // [top size, top count, bottom size, bottom count] per page.
    const halvesOf = (arts: ReturnType<typeof drawnArt>) => {
      const top = arts.filter((a) => a.y + a.h <= H / 2 - 3 + 1e-3);
      const bottom = arts.filter((a) => a.y >= H / 2 + 3 - 1e-3);
      expect(top.length + bottom.length).toBe(arts.length);
      const size = (xs: typeof arts) => [...new Set(xs.map((a) => Math.round(a.w)))];
      return [size(top), top.length, size(bottom), bottom.length];
    };
    expect(pages.map(halvesOf)).toEqual([
      [[30], per(30), [30], per(30)],
      [[40], per(40), [35], per(35)],
      [[35], per(35), [], 0],
    ]);
    expect(pdfText(print.bytes)).toContain(Buffer.from("12112-1 3/3").toString("hex").toUpperCase());
    // CUT: a page per PRINT page, one closed red path per sticker, in the same halves.
    const cut = await buildStickerSheetPdf({ ...common, kind: "cut" });
    const cutPages = await pageContents(cut.bytes);
    expect(cutPages).toHaveLength(3);
    const n = String.raw`(-?[\d.]+)`;
    const cutHalves = cutPages.map((c) => {
      const starts = [...c.matchAll(new RegExp(String.raw`${n} ${n} m\n`, "g"))].map((m) => H - Number(m[2]) / MM_TO_PT);
      expect((c.match(/\bh\n/g) ?? []).length).toBe(starts.length);
      return [starts.filter((y) => y < H / 2).length, starts.filter((y) => y >= H / 2).length];
    });
    expect(cutHalves).toEqual([
      [per(30), per(30)],
      [per(40), per(35)],
      [per(35), 0],
    ]);
  });
});

