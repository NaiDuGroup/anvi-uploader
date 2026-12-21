import { inflateSync } from "node:zlib";
import sharp from "sharp";
import { PDFDocument, PDFName, PDFRawStream, PDFRef } from "pdf-lib";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SheetPaperSnapshot } from "@/lib/businessCard/types";
import { buildPostcardLineData, POSTCARD_DEFAULTS } from "@/lib/postcard/postcard";
import type { PostcardCutLayout } from "@/lib/postcard/postcard";
import { shapedTrim, shapedTrimPrint } from "@/lib/sheetProduct/shapedTrim";
import { clearPostcardCutShapeCache, postcardCardThumb, postcardCutShape, type PostcardCutShape } from "./postcardCutShape";

const stored = new Map<string, Buffer>();
vi.mock("@/lib/largeFormat/readOrderFileBuffer", () => ({
  readOrderFileBuffer: vi.fn(async (url: string) => stored.get(url) ?? null),
}));

const { buildPostcardCutPdf, renderSheetLineRasters, sheetLineGeometry, sheetLinePostcardCutShape } = await import(
  "@/lib/sheetProduct/lineSheetPrint"
);

const PX_PER_MM = 300 / 25.4;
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

/** #11868.1: 7 × 7 cm postcards, two-sided, A4+, ×12. */
function roundCardData(quantity = 12, w = 7, h = 7) {
  const r = buildPostcardLineData({
    paperSnapshot: paper,
    avgPaperCostPerSheet: null,
    presetId: "custom" as never,
    trimWidthCm: w,
    trimHeightCm: h,
    sides: "two",
    quantity,
    options: { purpose: "postcard", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
    customerType: "retail",
    settings: POSTCARD_DEFAULTS,
  });
  if (!r.ok) throw new Error(r.code);
  return r.data;
}

function svgPng(widthPx: number, heightPx: number, body: string, background = "none"): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}"><rect width="100%" height="100%" fill="${background}"/>${body}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** 874 × 874 px = 74 mm @ 300 dpi: a full-size circle, transparent corners (as #11868.1). */
const roundPng = () => svgPng(874, 874, `<circle cx="437" cy="437" r="437" fill="#2a6fdb"/><circle cx="437" cy="437" r="300" fill="#ffffff"/>`);

function line(data: ReturnType<typeof roundCardData>, front: Buffer, back?: Buffer) {
  stored.set("u/front", front);
  stored.set("u/back", back ?? front);
  return {
    id: "line-1",
    productType: "postcard" as const,
    orderNumber: 11868,
    lineNumber: 1,
    data,
    files: [
      { id: "a-front", fileName: "front.png", fileUrl: "u/front", paperType: null },
      { id: "b-back", fileName: "back.png", fileUrl: "u/back", paperType: null },
    ],
    workshopCut: "purcell",
  };
}

function bbox(loops: Array<Array<{ x: number; y: number }>>) {
  const pts = loops.flat();
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

/** Non-white bbox of card `i` on the PRINT raster (paper sheet, 300 dpi), footprint-local mm. */
async function inkBoxMm(raster: Buffer, cut: PostcardCutLayout, i: number) {
  const p = cut.planePlacements[i]!;
  const left = Math.round((cut.offset.xMm + p.xMm) * PX_PER_MM);
  const top = Math.round((cut.offset.yMm + p.yMm) * PX_PER_MM);
  const width = Math.round(p.widthMm * PX_PER_MM);
  const height = Math.round(p.heightMm * PX_PER_MM);
  const { data, info } = await sharp(raster).extract({ left, top, width, height }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const j = (y * info.width + x) * 3;
      if (data[j]! > 235 && data[j + 1]! > 235 && data[j + 2]! > 235) continue;
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
    }
  }
  return { x0: x0 / PX_PER_MM, y0: y0 / PX_PER_MM, x1: x1 / PX_PER_MM, y1: y1 / PX_PER_MM };
}

function traced(s: PostcardCutShape): Extract<PostcardCutShape, { kind: "traced" }> {
  if (s.kind !== "traced") throw new Error(`not traced: ${s.reason}`);
  return s;
}

/** Decoded content of the page's content streams. */
function pageContent(doc: PDFDocument, index: number): string {
  const contents = doc.getPage(index).node.Contents();
  const refs: PDFRef[] = [];
  if (contents instanceof PDFRef) refs.push(contents);
  else if (contents && "asArray" in contents) refs.push(...(contents as unknown as { asArray(): PDFRef[] }).asArray());
  return refs
    .map((r) => {
      const s = doc.context.lookup(r);
      if (!(s instanceof PDFRawStream)) return "";
      const filter = s.dict.get(PDFName.of("Filter"));
      return (filter ? inflateSync(Buffer.from(s.contents)) : Buffer.from(s.contents)).toString("latin1");
    })
    .join("\n");
}

beforeEach(() => {
  clearPostcardCutShapeCache();
  stored.clear();
});

describe("Purcell postcard cut by shape", () => {
  it("round transparent PNG 74 mm with 2 mm bleed → a 70 mm circle (the trim), centred in the footprint", async () => {
    const data = roundCardData();
    const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
    const fp = geometry.cut!.planePlacements[0]!;
    expect(fp.widthMm).toBeCloseTo(74, 6);
    const s = traced(await sheetLinePostcardCutShape(line(data, await roundPng()), geometry));
    expect(s.loops).toHaveLength(1);
    expect(s.insetMm).toBe(2);
    expect(s.trimSizedFile).toBe(false);
    const b = bbox(s.loops);
    expect(b.x1 - b.x0).toBeGreaterThan(69.7);
    expect(b.x1 - b.x0).toBeLessThan(70.3);
    expect(b.y1 - b.y0).toBeGreaterThan(69.7);
    expect(b.y1 - b.y0).toBeLessThan(70.3);
    // Round: every point 35 ± 0.3 mm from the card centre.
    for (const p of s.loops[0]!) expect(Math.abs(Math.hypot(p.x - 37, p.y - 37) - 35)).toBeLessThan(0.3);
  });

  it("white-background JPEG → trim rectangle (no keying of white for postcards)", async () => {
    const data = roundCardData();
    const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
    const jpeg = await sharp(await svgPng(874, 874, `<circle cx="437" cy="437" r="300" fill="#d22"/>`, "#ffffff")).jpeg().toBuffer();
    const s = await sheetLinePostcardCutShape(line(data, jpeg), geometry);
    expect(s).toEqual({ kind: "rect", reason: "no_alpha" });
  });

  it("opaque PNG (alpha channel, all opaque, white around a circle) → trim rectangle", async () => {
    const data = roundCardData();
    const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
    const opaque = await sharp(await svgPng(874, 874, `<circle cx="437" cy="437" r="300" fill="#d22"/>`, "#ffffff")).ensureAlpha().png().toBuffer();
    expect((await sharp(opaque).metadata()).hasAlpha).toBe(true);
    expect(await sheetLinePostcardCutShape(line(data, opaque), geometry)).toEqual({ kind: "rect", reason: "opaque" });
  });

  it("star with alpha → traced star (not a rectangle, not a circle)", async () => {
    const data = roundCardData();
    const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
    const pts = Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 === 0 ? 437 : 200;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      return `${437 + r * Math.cos(a)},${437 + r * Math.sin(a)}`;
    }).join(" ");
    const s = traced(await sheetLinePostcardCutShape(line(data, await svgPng(874, 874, `<polygon points="${pts}" fill="#e90"/>`)), geometry));
    expect(s.loops).toHaveLength(1);
    // Tips reach the file edge (the bleed): inset = bleed.
    expect(s.insetMm).toBe(2);
    const b = bbox(s.loops);
    // Inside the art, inside the footprint, much narrower than the trim square at the top tip.
    expect(b.x0).toBeGreaterThan(2);
    expect(b.x1).toBeLessThan(72);
    const loop = s.loops[0]!;
    let area = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i]!;
      const c = loop[(i + 1) % loop.length]!;
      area += a.x * c.y - c.x * a.y;
    }
    expect(Math.abs(area) / 2).toBeLessThan(0.5 * 70 * 70);
    expect(loop.length).toBeGreaterThan(10);
  });

  it("star inside the trim area (tips 4 mm from the file edge) → sticker inset 0.3 mm, tips kept", async () => {
    const data = roundCardData();
    const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
    const pts = Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 === 0 ? 390 : 170;
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      return `${437 + r * Math.cos(a)},${437 + r * Math.sin(a)}`;
    }).join(" ");
    const s = traced(await sheetLinePostcardCutShape(line(data, await svgPng(874, 874, `<polygon points="${pts}" fill="#e90"/>`)), geometry));
    expect(s.insetMm).toBeCloseTo(0.3, 6);
    // Top tip at 437 − 390 px = 4.0 mm from the file edge: only the sharp-tip trim (< 2 mm), no 2 mm inset on top.
    expect(bbox(s.loops).y0).toBeLessThan(6.2);
  });

  it("rounded square with alpha → traced rounded square at the trim", async () => {
    const data = roundCardData();
    const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
    const rr = await svgPng(874, 874, `<rect x="0" y="0" width="874" height="874" rx="150" fill="#0a7"/>`);
    const s = traced(await sheetLinePostcardCutShape(line(data, rr), geometry));
    const b = bbox(s.loops);
    expect(b.x1 - b.x0).toBeCloseTo(70, 0);
    // A corner point is cut off: (2.5, 2.5) is outside the shape → no loop point that close to the corner.
    expect(s.loops[0]!.some((p) => Math.hypot(p.x - 2, p.y - 2) < 3)).toBe(false);
  });

  it("shape drawn at the trim size (a 9 × 5 cm oval) → cut at exactly 9 × 5 cm, its colour carried past the cut, no white rim, on either grid, turned or not", async () => {
    const rotations = new Set<boolean>();
    for (const [tw, th] of [[9, 5], [5, 9]] as const) {
      const data = roundCardData(12, tw, th);
      const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
      const cut = geometry.cut!;
      rotations.add(cut.layout.placements[0]!.rotated);
      for (const [w, h] of [[1063, 591], [591, 1063]] as const) {
        const oval = await svgPng(w, h, `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" fill="#2a6fdb"/>`);
        const printLine = line(data, oval);
        const s = traced(await sheetLinePostcardCutShape(printLine, geometry));
        expect(s.trimSizedFile).toBe(true);
        expect(s.insetMm).toBe(0);
        const b = bbox(s.loops);
        expect(Math.abs(Math.max(b.x1 - b.x0, b.y1 - b.y0) - 90)).toBeLessThan(0.2);
        expect(Math.abs(Math.min(b.x1 - b.x0, b.y1 - b.y0) - 50)).toBeLessThan(0.2);
        // Front and back, every point of the cut: ink 1 mm outside it as well as 1 mm inside.
        const fp = cut.planePlacements[0]!;
        const c = { x: fp.widthMm / 2, y: fp.heightMm / 2 };
        const rasters = await renderSheetLineRasters(printLine, geometry);
        expect(rasters).toHaveLength(2);
        const { data: px, info } = await sharp(rasters[0]!).raw().toBuffer({ resolveWithObject: true });
        for (const p of s.loops[0]!) {
          const len = Math.hypot(p.x - c.x, p.y - c.y);
          for (const d of [-1, 0, 1]) {
            const x = Math.round((cut.offset.xMm + fp.xMm + c.x + ((p.x - c.x) * (len + d)) / len) * PX_PER_MM);
            const y = Math.round((cut.offset.yMm + fp.yMm + c.y + ((p.y - c.y) * (len + d)) / len) * PX_PER_MM);
            const k = (y * info.width + x) * info.channels;
            expect([Math.abs(px[k]! - 42), Math.abs(px[k + 1]! - 111), Math.abs(px[k + 2]! - 219)].every((v) => v < 12), `${tw}×${th} ${w}×${h} ${d} mm`).toBe(true);
          }
        }
        // The picture itself keeps its size: ink = the oval + one 2 mm bleed.
        const ink = await inkBoxMm(rasters[0]!, cut, 0);
        expect(Math.abs(Math.max(ink.x1 - ink.x0, ink.y1 - ink.y0) - 94)).toBeLessThan(0.3);
      }
    }
    expect([...rotations].sort()).toEqual([false, true]);
  }, 120_000);

  it("a large shape (28 × 20 cm) prints at 300 dpi and is cut at its exact size", async () => {
    const big = await svgPng(3307, 2362, `<ellipse cx="1653.5" cy="1181" rx="1653.5" ry="1181" fill="#2a6fdb"/>`);
    const trim = { widthCm: 28, heightCm: 20 };
    const shape = (await shapedTrim(big, trim, 0.2))!;
    expect([shape.widthPx, shape.heightPx]).toEqual([3354, 2409]);
    const b = bbox(shape.loops);
    expect(Math.abs(b.x1 - b.x0 - 280)).toBeLessThan(0.3);
    expect(Math.abs(b.y1 - b.y0 - 200)).toBeLessThan(0.3);
    const meta = await sharp(await shapedTrimPrint(shape, 0.2)).metadata();
    expect([meta.width, meta.height]).toEqual([3354, 2409]);
  }, 60_000);

  it("a mark in a trim-size shape prints at its real size and place; a guillotine line keeps the shrunk rectangle", async () => {
    const data = roundCardData(12, 9, 5);
    // A 40 mm bar in a 90 mm oval.
    const oval = await svgPng(1063, 591, `<ellipse cx="531.5" cy="295.5" rx="531.5" ry="295.5" fill="#2a6fdb"/><rect x="${531.5 - 236.2}" y="260" width="472.4" height="70" fill="#ff0000"/>`);
    const purcell = line(data, oval);
    const barMm = async (raster: Buffer) => {
      const { data: px, info } = await sharp(raster).removeAlpha().raw().toBuffer({ resolveWithObject: true });
      let best = 0;
      const red = (x: number, y: number) => px[(y * info.width + x) * 3]! > 200 && px[(y * info.width + x) * 3 + 1]! < 60;
      for (let y = 0; y < info.height; y += 5) for (let x = 0, run = 0; x < info.width; x++) best = Math.max(best, (run = red(x, y) ? run + 1 : 0));
      for (let x = 0; x < info.width; x += 5) for (let y = 0, run = 0; y < info.height; y++) best = Math.max(best, (run = red(x, y) ? run + 1 : 0));
      return best / PX_PER_MM;
    };
    const [cutPrint] = await renderSheetLineRasters(purcell, sheetLineGeometry(purcell));
    expect(Math.abs((await barMm(cutPrint!)) - 40)).toBeLessThan(0.2);
    const guillotine = { ...purcell, workshopCut: "guillotine" };
    const geometry = sheetLineGeometry(guillotine);
    expect(geometry.cut).toBeNull();
    const [plain] = await renderSheetLineRasters(guillotine, geometry);
    expect(await barMm(plain!)).toBeLessThan(38);
  }, 120_000);

  it("file made at the trim size, opaque but for a stray pixel → trim rectangle (not a shrunk one)", async () => {
    const data = roundCardData(12, 9, 5);
    const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
    const almost = await svgPng(1063, 591, `<rect x="0" y="1" width="1063" height="590" fill="#2a6fdb"/><rect x="1" y="0" width="1062" height="1" fill="#2a6fdb"/>`);
    expect(await sheetLinePostcardCutShape(line(data, almost), geometry)).toEqual({ kind: "rect", reason: "opaque" });
  }, 30_000);

  it("board thumbnail of a trim-size file: the picture at its real size, under the cut", async () => {
    const data = roundCardData(12, 9, 5);
    // An oval 3 mm inside the file's edge.
    const printLine = line(data, await svgPng(1063, 591, `<ellipse cx="531.5" cy="295.5" rx="496" ry="260" fill="#2a6fdb"/>`));
    const geometry = sheetLineGeometry(printLine);
    const fp = geometry.cut!.planePlacements[0]!;
    const slot = geometry.layout.placements[0]!;
    const preview = {
      buffer: stored.get("u/front")!,
      fileName: "front.png",
      footprintMm: { widthMm: fp.widthMm, heightMm: fp.heightMm },
      placement: { widthCm: slot.widthCm, heightCm: slot.heightCm, rotated: slot.rotated },
      trim: { widthCm: 9, heightCm: 5 },
      bleedCm: 0.2,
      artworkFit: "fill" as const,
      generatesMissingBleed: true,
    };
    const thumb = await postcardCardThumb(preview, 470);
    const { data: px, info } = await sharp(Buffer.from(thumb!.split(",")[1]!, "base64")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        if (px[(y * info.width + x) * 4 + 3]! < 128) continue;
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1);
      }
    }
    const mmPerPx = fp.widthMm / info.width;
    const b = bbox(traced(await postcardCutShape(preview)).loops);
    for (const d of [b.x0 - x0 * mmPerPx, b.y0 - y0 * mmPerPx, x1 * mmPerPx - b.x1, y1 * mmPerPx - b.y1]) {
      expect(Math.abs(d)).toBeLessThan(0.3);
    }
  }, 30_000);

  it("rounded corners of 1 mm (≈ the trim) → trim rectangle", async () => {
    const data = roundCardData();
    const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
    const rr = await svgPng(874, 874, `<rect x="0" y="0" width="874" height="874" rx="12" fill="#0a7"/>`);
    expect(await sheetLinePostcardCutShape(line(data, rr), geometry)).toEqual({ kind: "rect", reason: "opaque" });
  });

  it("CUT pdf: one closed red path per card, at the PRINT's art (traced circles inside the printed circles)", async () => {
    const data = roundCardData();
    const printLine = line(data, await roundPng());
    const geometry = sheetLineGeometry(printLine);
    const cut = geometry.cut!;
    const shape = await sheetLinePostcardCutShape(printLine, geometry);
    const bytes = await buildPostcardCutPdf({ cut, orderNumber: 11868, orderLineId: "line-1", bleedMm: 2, shape });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
    const c = pageContent(doc, 0);
    expect(c).not.toMatch(/\bDo\b|\bBT\b|\bf\b|\bre\b/);
    expect(c).toContain("0.89 0.024 0.075 RG");
    expect((c.match(/\bS\b/g) ?? []).length).toBe(cut.planePlacements.length);
    expect((c.match(/\bh\b/g) ?? []).length).toBe(cut.planePlacements.length);
    // Every path point (pt, PDF y up) → plane mm; the union of the circles = placements inset by 2 mm.
    const H = cut.plane.heightMm;
    const nums = [...c.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) [ml]\b/g)].map((m) => ({ x: Number(m[1]) / MM, y: H - Number(m[2]) / MM }));
    expect(nums.length).toBeGreaterThan(cut.planePlacements.length * 20);
    const xs = cut.planePlacements.map((p) => p.xMm);
    const ys = cut.planePlacements.map((p) => p.yMm);
    expect(Math.min(...nums.map((p) => p.x))).toBeCloseTo(Math.min(...xs) + 2, 0);
    expect(Math.min(...nums.map((p) => p.y))).toBeCloseTo(Math.min(...ys) + 2, 0);
    expect(Math.max(...nums.map((p) => p.x))).toBeCloseTo(Math.max(...xs) + 72, 0);

    // PRINT raster (paper sheet): just inside every cut circle is ink, 2.5 mm outside is white paper.
    const [front] = await renderSheetLineRasters(printLine, geometry);
    const { data: px, info } = await sharp(front!).raw().toBuffer({ resolveWithObject: true });
    const at = (xMm: number, yMm: number) => {
      const i = (Math.round(yMm * PX_PER_MM) * info.width + Math.round(xMm * PX_PER_MM)) * info.channels;
      return [px[i]!, px[i + 1]!, px[i + 2]!];
    };
    const isInk = (rgb: number[]) => rgb[2]! > 150 && rgb[0]! < 120;
    const isWhite = (rgb: number[]) => rgb.every((v) => v > 245);
    for (const p of cut.planePlacements) {
      const cx = cut.offset.xMm + p.xMm + p.widthMm / 2;
      const cy = cut.offset.yMm + p.yMm + p.heightMm / 2;
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4 + 0.3;
        expect(isInk(at(cx + 34.5 * Math.cos(a), cy + 34.5 * Math.sin(a)))).toBe(true);
        expect(isWhite(at(cx + 37.5 * Math.cos(a), cy + 37.5 * Math.sin(a)))).toBe(true);
      }
    }
  });

  it("CUT pdf without a shape: trim rectangles, as before", async () => {
    const data = roundCardData();
    const geometry = sheetLineGeometry({ data, workshopCut: "purcell" });
    const bytes = await buildPostcardCutPdf({ cut: geometry.cut!, orderNumber: 1, orderLineId: "x", bleedMm: 2, shape: { kind: "rect", reason: "no_alpha" } });
    const c = pageContent(await PDFDocument.load(bytes), 0);
    // 4 corners per card: m + 3 l (+ closing), no curves.
    expect(c).not.toMatch(/\bc\b/);
    expect((c.match(/\bS\b/g) ?? []).length).toBe(geometry.cut!.planePlacements.length);
  });
});
