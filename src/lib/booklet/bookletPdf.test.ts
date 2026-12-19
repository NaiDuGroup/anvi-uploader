import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { PDFDict, PDFDocument, PDFName, PDFRawStream, rgb } from "pdf-lib";
import { pdfArtworkToPng } from "@/lib/sheetProduct/pdfArtworkToPng";
import { bookletGeometry, planBooklet } from "./bookletImposition";
import { buildBookletPdf, type BookletPdfSource } from "./bookletPdf";
import { judgeBookletImage, measureBookletPdf } from "./bookletSource";

const PT = 72 / 25.4;
const geometry = bookletGeometry();

type Colour = [number, number, number];
const RED: Colour = [220, 30, 30];
const BLUE: Colour = [30, 60, 220];
const GREEN: Colour = [20, 170, 60];
const YELLOW: Colour = [240, 200, 20];
const MAGENTA: Colour = [200, 40, 200];

/**
 * A vector A5 page: one flat colour on the trim, `edge` in a 1 mm band along the trim edge, `bleed` beyond it;
 * `head` a 15 mm band along the top inside the edge, `left` a 10 mm band along the left side below it.
 */
async function pdfPage(
  fill: Colour,
  opts: { bleedMm: number; edge?: Colour; bleed?: Colour; head?: Colour; left?: Colour },
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const e = opts.bleedMm;
  const page = doc.addPage([(148 + 2 * e) * PT, (210 + 2 * e) * PT]);
  const c = (v: Colour) => rgb(v[0] / 255, v[1] / 255, v[2] / 255);
  if (e > 0) page.drawRectangle({ x: 0, y: 0, width: page.getWidth(), height: page.getHeight(), color: c(opts.bleed ?? fill) });
  if (opts.edge) page.drawRectangle({ x: e * PT, y: e * PT, width: 148 * PT, height: 210 * PT, color: c(opts.edge) });
  const inset = opts.edge ? 1 : 0;
  page.drawRectangle({ x: (e + inset) * PT, y: (e + inset) * PT, width: (148 - 2 * inset) * PT, height: (210 - 2 * inset) * PT, color: c(fill) });
  if (opts.head) {
    page.drawRectangle({ x: (e + inset) * PT, y: (e + 210 - inset - 15) * PT, width: (148 - 2 * inset) * PT, height: 15 * PT, color: c(opts.head) });
  }
  if (opts.left) {
    page.drawRectangle({ x: (e + inset) * PT, y: (e + inset) * PT, width: 10 * PT, height: (210 - 2 * inset - 15) * PT, color: c(opts.left) });
  }
  return doc.save();
}

async function pngPage(fill: Colour, widthPx: number, heightPx: number): Promise<Uint8Array> {
  return sharp({ create: { width: widthPx, height: heightPx, channels: 3, background: { r: fill[0], g: fill[1], b: fill[2] } } })
    .png()
    .toBuffer();
}

async function sourceOfPdf(key: string, bytes: Uint8Array): Promise<BookletPdfSource> {
  const [v] = await measureBookletPdf(bytes);
  if (!v || !v.ok) throw new Error("bad test page");
  const { pageIndex, mediaBox, rotation, trim, bleedMm } = v.page;
  return { kind: "pdf", fileKey: key, load: async () => bytes, pageIndex, mediaBox, rotation, trim, bleedMm };
}

/** Render page `index` of a PDF at `dpi`; returns raw RGB + width. */
async function renderPage(pdf: Uint8Array, index: number, dpi: number): Promise<{ data: Buffer; width: number; height: number }> {
  const src = await PDFDocument.load(pdf);
  const one = await PDFDocument.create();
  const [copied] = await one.copyPages(src, [index]);
  one.addPage(copied!);
  const png = await pdfArtworkToPng(Buffer.from(await one.save()), dpi);
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** Pixel at a point of the LANDSCAPE page as the operator sees it (mm, top-left origin, y down; 320 × 225). */
function colourAt(r: { data: Buffer; width: number }, xMm: number, yMm: number, dpi: number): Colour {
  const lx = Math.round((xMm / 25.4) * dpi);
  const ly = Math.round((yMm / 25.4) * dpi);
  const i = (ly * r.width + lx) * 3;
  return [r.data[i]!, r.data[i + 1]!, r.data[i + 2]!];
}

const near = (a: Colour, b: Colour) => a.every((v, i) => Math.abs(v - b[i]!) < 40);

describe("buildBookletPdf", () => {
  it("lays the leaves out on landscape A4+ pages, all upright, backs behind their fronts, bleed kept or mirrored", async () => {
    // P1 cover; P2 red (PDF, 2 mm bleed: yellow, blue head band); P3 blue (PDF, no bleed, green edge,
    // red head band, yellow band on the left); P4 green PNG (no bleed); P5 magenta PNG (+2 mm).
    const p2 = await pdfPage(RED, { bleedMm: 2, bleed: YELLOW, head: BLUE });
    const p3 = await pdfPage(BLUE, { bleedMm: 0, edge: GREEN, head: RED, left: YELLOW });
    const p4 = await pngPage(GREEN, 874, 1240);
    const p5 = await pngPage(MAGENTA, 1795, 2528);
    expect(judgeBookletImage(874, 1240)).toEqual({ ok: true, bleedMm: 0 });
    expect(judgeBookletImage(1795, 2528)).toEqual({ ok: true, bleedMm: 2 });
    const cover = await pngPage(YELLOW, 874, 1240);
    const sources: BookletPdfSource[] = [
      { kind: "png", fileKey: "c", load: async () => cover, bleedMm: 0 },
      await sourceOfPdf("p2", p2),
      await sourceOfPdf("p3", p3),
      { kind: "png", fileKey: "p4", load: async () => p4, bleedMm: 0 },
      { kind: "png", fileKey: "p5", load: async () => p5, bleedMm: 2 },
    ];
    const plan = planBooklet({ pageCount: 5, backCover: false, copies: 1 });
    // 4 inner pages → 2 leaves → 1 sheet: leaf 1 (p2/p3) in slot 0, leaf 2 (p4/p5) in slot 1.
    const pdf = await buildBookletPdf({ geometry, sheets: plan.block!.sheets, sources, pageCount: 5 });
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(2);
    const { width, height } = doc.getPage(0).getSize();
    expect(width / PT).toBeCloseTo(320, 1);
    expect(height / PT).toBeCloseTo(225, 1);

    // The PDF pages went in as vectors (form XObjects), not pictures.
    const kinds: string[] = [];
    doc.context.enumerateIndirectObjects().forEach(([, obj]) => {
      const dict = obj instanceof PDFRawStream ? obj.dict : obj instanceof PDFDict ? obj : null;
      const sub = dict?.get(PDFName.of("Subtype"));
      if (sub) kinds.push(String(sub));
    });
    expect(kinds.filter((k) => k === "/Form")).toHaveLength(2);
    expect(kinds.filter((k) => k === "/Image")).toHaveLength(2);

    const dpi = 150;
    const front = await renderPage(pdf, 0, dpi);
    const back = await renderPage(pdf, 1, dpi);
    // Landscape page: trims of the right half x 162…310, of the left half x 10…158; y 7.5…217.5.
    const R = 236;
    const L = 84;
    // Front: leaf 1 on the right (P2, head band at the top), leaf 2 on the left (P4).
    expect(near(colourAt(front, R, 112.5, dpi), RED)).toBe(true);
    expect(near(colourAt(front, R, 15, dpi), BLUE)).toBe(true);
    expect(near(colourAt(front, R, 205, dpi), RED)).toBe(true);
    expect(near(colourAt(front, L, 112.5, dpi), GREEN)).toBe(true);
    // Back, turned over left to right: leaf 1's back (P3) on the LEFT, behind P2; leaf 2's back (P5) on the right.
    expect(near(colourAt(back, L, 112.5, dpi), BLUE)).toBe(true);
    expect(near(colourAt(back, R, 112.5, dpi), MAGENTA)).toBe(true);
    // P3 upright and not mirrored: head band at the top, left band on the left.
    expect(near(colourAt(back, L, 15, dpi), RED)).toBe(true);
    expect(near(colourAt(back, L, 205, dpi), BLUE)).toBe(true);
    expect(near(colourAt(back, 16, 112.5, dpi), YELLOW)).toBe(true);
    expect(near(colourAt(back, 152, 112.5, dpi), BLUE)).toBe(true);
    // P2 keeps its own (yellow) bleed: 1 mm outside the trim at its right edge.
    expect(near(colourAt(front, 311, 55.5, dpi), YELLOW)).toBe(true);
    // P3 had none: its edge is mirrored into the bleed (right edge, trim at x = 158) — the 1 mm
    // green band next to the trim, then the blue it borders, at the outer edge.
    expect(near(colourAt(back, 158.5, 55.5, dpi), GREEN)).toBe(true);
    expect(near(colourAt(back, 157.5, 55.5, dpi), GREEN)).toBe(true);
    expect(near(colourAt(back, 159.4, 55.5, dpi), BLUE)).toBe(true);
    // No seam where the mirror meets the page.
    expect(near(colourAt(back, 158, 55.5, dpi), GREEN)).toBe(true);
    // Outside the block: white paper.
    expect(near(colourAt(front, 2, 2, dpi), [255, 255, 255])).toBe(true);
    expect(near(colourAt(back, 318, 2, dpi), [255, 255, 255])).toBe(true);
  }, 60_000);

  it("embeds a page used twice (pairs, covers) once", async () => {
    const p = await pngPage(RED, 874, 1240);
    const plan = planBooklet({ pageCount: 1, backCover: false, copies: 2 });
    const pdf = await buildBookletPdf({
      geometry,
      sheets: plan.cover.sheets,
      sources: [{ kind: "png", fileKey: "c", load: async () => p, bleedMm: 0 }],
      pageCount: 1,
    });
    const doc = await PDFDocument.load(pdf);
    expect(doc.getPageCount()).toBe(1);
    let images = 0;
    doc.context.enumerateIndirectObjects().forEach(([, obj]) => {
      if (obj instanceof PDFRawStream && String(obj.dict.get(PDFName.of("Subtype"))) === "/Image") images++;
    });
    expect(images).toBe(1);
  });
});
