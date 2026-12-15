import { inflateSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MM_TO_PT } from "@/lib/largeFormat/cutFramePdf";
import { ribbonBannerPng } from "@/lib/cutContour/testShapes";
import { buildStickerSheetLineData, type StickerShape } from "./stickerSheet";
import { CutArtworkUnsupportedError } from "@/lib/cutContour/artwork";
import { StickerSheetPdfError, buildStickerSheetPdf, stickerSheetPdfFileName } from "./stickerSheetCutPdf";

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
    const common = { data, orderNumber: 11637, lineNumber: 1, orderLineId: "l1", file };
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
    const cut = await buildStickerSheetPdf({ data, orderNumber: 11669, lineNumber: 2, orderLineId: "l", file, kind: "cut" });
    expect(cut.tracedFallback).toBe(false);
    expect(cut.perSheet).toBe(51);
    expect(cut.sheets).toBe(1);
    const ct = pdfText(cut.bytes, true);
    expect((ct.match(/\bh\n/g) ?? []).length).toBe(51);
    expect((ct.match(/ l\n/g) ?? []).length / 51).toBeGreaterThan(20);

    const jpeg = await sharp({ create: { width: 300, height: 67, channels: 3, background: { r: 1, g: 2, b: 3 } } }).jpeg().toBuffer();
    const fb = await buildStickerSheetPdf({ data, orderNumber: 11669, lineNumber: 2, orderLineId: "l", file: { id: "j", fileName: "b.jpg", buffer: jpeg }, kind: "cut" });
    expect(fb.tracedFallback).toBe(true);
    expect((pdfText(fb.bytes, true).match(/ c\n/g) ?? []).length).toBe(51 * 4);
  });

  it("circle → circle path; print only (no cut) → no marks, no CUT file", async () => {
    const data = line("circle", 65, 65, 24, false);
    const file = { id: "f1", fileName: "a.png", buffer: await opaquePng(300, 300) };
    const print = await buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", file, kind: "print" });
    const pt = pdfText(print.bytes);
    expect(pt).not.toContain("1 1 0 rg");
    // No marks → no sheet number either, and nothing kept clear: 24 Ø65 on the A3 page.
    expect(print.perSheet).toBe(24);
    expect(pt).not.toMatch(/\bTj\b/);
    await expect(buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", file, kind: "cut" })).rejects.toThrow(
      "sticker_sheet_no_cut",
    );
    const withCut = line("circle", 65, 65, 23, true);
    const cut = await buildStickerSheetPdf({ data: withCut, orderNumber: 1, lineNumber: 1, orderLineId: "l", file, kind: "cut" });
    expect(cut.perSheet).toBe(23);
    const ct = pdfText(cut.bytes, true);
    expect((ct.match(/ c\n/g) ?? []).length).toBe(23 * 4);
    expect((ct.match(/ l\n/g) ?? []).length).toBe(0);
  });

  it("A4+ page is A4 210 × 297 mm, marks 10 mm from the A4 edges", async () => {
    const data = line("rect", 40, 40, 48, true, "A4+");
    const file = { id: "f1", fileName: "a.png", buffer: await opaquePng(200, 200) };
    const print = await buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", file, kind: "print" });
    const [, , w, h] = mediaBoxes(print.bytes)[0]!;
    expect(w).toBeCloseTo(210 * MM_TO_PT, 2);
    expect(h).toBeCloseTo(297 * MM_TO_PT, 2);
    expect(pageCount(print.bytes)).toBe(print.sheets);
    const moves = [...pdfText(print.bytes, true).matchAll(/([\d.]+) ([\d.]+) m\n/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(moves.some(([a, b]) => Math.abs(a! - (210 - 14.5) * MM_TO_PT) < 1e-2 && Math.abs(b! - 14.5 * MM_TO_PT) < 1e-2)).toBe(true);
  });

  it("a sticker that does not fit: Russian message, not a raw code", async () => {
    const data = line("rect", 100, 100, 10);
    const bad = { ...data, stickerSheet: { ...data.stickerSheet!, widthMm: 295, heightMm: 410 } };
    const file = { id: "f1", fileName: "a.png", buffer: await opaquePng(100, 100) };
    const err = await buildStickerSheetPdf({ data: bad, orderNumber: 1, lineNumber: 1, orderLineId: "l", file, kind: "print" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StickerSheetPdfError);
    expect((err as StickerSheetPdfError).messageRu).toMatch(/^Наклейка 295×410 мм не помещается на страницу A3/);
  });

  it("WebP artwork is read for PRINT and CUT; an unreadable file is a Russian error, not a crash", async () => {
    const data = line("contour", 90, 20, 51);
    const webp = await sharp(await ribbonBannerPng()).webp({ lossless: true }).toBuffer();
    const file = { id: "w", fileName: "banner.webp", buffer: webp };
    const cut = await buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", file, kind: "cut" });
    expect(cut.tracedFallback).toBe(false);
    const print = await buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", file, kind: "print" });
    expect(pageCount(print.bytes)).toBe(1);
    const junk = { id: "x", fileName: "a.cdr", buffer: Buffer.from("not an image at all") };
    await expect(buildStickerSheetPdf({ data, orderNumber: 1, lineNumber: 1, orderLineId: "l", file: junk, kind: "print" })).rejects.toBeInstanceOf(
      CutArtworkUnsupportedError,
    );
  });
});
