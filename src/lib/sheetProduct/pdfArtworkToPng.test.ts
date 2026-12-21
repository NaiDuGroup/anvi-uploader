import { PDFDocument, degrees, rgb } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { pdfPageMeta } from "@/lib/files/pdfPageMeta";
import {
  SHEET_ARTWORK_PDF_UNREADABLE,
  isPdfArtwork,
  pdfArtworkToPng,
} from "./pdfArtworkToPng";

const PT_PER_CM = 72 / 2.54;

/** 15 × 7 cm page filled red. */
async function redFlyerPdf(): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([15 * PT_PER_CM, 7 * PT_PER_CM]);
  page.drawRectangle({
    x: 0,
    y: 0,
    width: page.getWidth(),
    height: page.getHeight(),
    color: rgb(1, 0, 0),
  });
  return Buffer.from(await doc.save());
}

/**
 * Print PDF of a 9 × 5 cm card: media box 9.4 × 5.4 with a green 2 mm bleed,
 * trim box 9 × 5 (red top half, blue bottom half); `crop` = the crop box too.
 */
async function cardWithBleedPdf(opts: { cropToTrim: boolean; rotate?: 90 }): Promise<Buffer> {
  const b = 0.2 * PT_PER_CM;
  const w = 9 * PT_PER_CM;
  const h = 5 * PT_PER_CM;
  const doc = await PDFDocument.create();
  const page = doc.addPage([w + 2 * b, h + 2 * b]);
  page.drawRectangle({ x: 0, y: 0, width: w + 2 * b, height: h + 2 * b, color: rgb(0, 1, 0) });
  page.drawRectangle({ x: b, y: b + h / 2, width: w, height: h / 2, color: rgb(1, 0, 0) });
  page.drawRectangle({ x: b, y: b, width: w, height: h / 2, color: rgb(0, 0, 1) });
  page.setTrimBox(b, b, w, h);
  if (opts.cropToTrim) page.setCropBox(b, b, w, h);
  if (opts.rotate) page.setRotation(degrees(opts.rotate));
  return Buffer.from(await doc.save());
}

async function rgbAt(png: Buffer, fx: number, fy: number): Promise<{ width: number; height: number; rgb: number[] }> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const i = (Math.floor(info.height * fy) * info.width + Math.floor(info.width * fx)) * info.channels;
  return { width: info.width, height: info.height, rgb: [data[i]!, data[i + 1]!, data[i + 2]!] };
}

describe("pdfArtworkToPng", () => {
  it("renders the first page at 300 DPI", async () => {
    const pdf = await redFlyerPdf();
    expect(isPdfArtwork(pdf)).toBe(true);

    const png = await pdfArtworkToPng(pdf, 300);
    const { data, info } = await sharp(png)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info.width).toBe(1772);
    expect(info.height).toBe(827);
    const i = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
    expect([data[i], data[i + 1], data[i + 2]]).toEqual([255, 0, 0]);
  });

  it("renders embedded images (scratch canvases, not just vector paint)", async () => {
    const bluePng = await sharp({
      create: { width: 60, height: 28, channels: 3, background: { r: 0, g: 0, b: 255 } },
    })
      .png()
      .toBuffer();
    const doc = await PDFDocument.create();
    const page = doc.addPage([15 * PT_PER_CM, 7 * PT_PER_CM]);
    const image = await doc.embedPng(bluePng);
    page.drawImage(image, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });

    const png = await pdfArtworkToPng(Buffer.from(await doc.save()), 300);
    const { data, info } = await sharp(png)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const i = (Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels;
    expect([data[i], data[i + 1], data[i + 2]]).toEqual([0, 0, 255]);
  });

  it("a card PDF whose crop box hides the bleed (crop = trim) is rendered with it, as the upload check measured it", async () => {
    const pdf = await cardWithBleedPdf({ cropToTrim: true });
    const meta = await pdfPageMeta(pdf);
    expect(meta).toMatchObject({ widthMm: 90, heightMm: 50, mediaWidthMm: 94, mediaHeightMm: 54 });
    const png = await pdfArtworkToPng(pdf, 300);
    // 9.4 × 5.4 cm at 300 DPI, the bleed (green) at the edge, the trim's halves inside.
    const corner = await rgbAt(png, 0.005, 0.005);
    expect([corner.width, corner.height]).toEqual([1110, 638]);
    expect(corner.rgb).toEqual([0, 255, 0]);
    expect((await rgbAt(png, 0.5, 0.25)).rgb).toEqual([255, 0, 0]);
    expect((await rgbAt(png, 0.5, 0.75)).rgb).toEqual([0, 0, 255]);
  });

  it("the same with /Rotate 90: turned like a viewer turns it, bleed kept", async () => {
    const png = await pdfArtworkToPng(await cardWithBleedPdf({ cropToTrim: true, rotate: 90 }), 300);
    const corner = await rgbAt(png, 0.005, 0.005);
    expect([corner.width, corner.height]).toEqual([638, 1110]);
    expect(corner.rgb).toEqual([0, 255, 0]);
    // Turned clockwise: the trim's top (red) on the right.
    expect((await rgbAt(png, 0.75, 0.5)).rgb).toEqual([255, 0, 0]);
    expect((await rgbAt(png, 0.25, 0.5)).rgb).toEqual([0, 0, 255]);
  });

  it("a print PDF whose crop box already holds the bleed renders as before; a plain page has no bleed box", async () => {
    const png = await pdfArtworkToPng(await cardWithBleedPdf({ cropToTrim: false }), 300);
    const corner = await rgbAt(png, 0.005, 0.005);
    expect([corner.width, corner.height]).toEqual([1110, 638]);
    expect(corner.rgb).toEqual([0, 255, 0]);
    const plain = await pdfPageMeta(await redFlyerPdf());
    expect(plain).toEqual({ widthMm: 150, heightMm: 70, pageCount: 1 });
  });

  /**
   * A 9 × 5 cm card exported with crop marks: green 2 mm bleed, 6 mm white mark
   * area around it with cyan marks (media 10.6 × 6.6). `bleedBox`: the page
   * declares its bleed box; `crop`: its crop box.
   */
  async function cardWithMarksPdf(opts: { bleedBox: boolean; crop?: "trim" | "bleed" | "media" }): Promise<Buffer> {
    const b = 0.2 * PT_PER_CM;
    const m = 0.6 * PT_PER_CM;
    const w = 9 * PT_PER_CM;
    const h = 5 * PT_PER_CM;
    const doc = await PDFDocument.create();
    const page = doc.addPage([w + 2 * (b + m), h + 2 * (b + m)]);
    page.drawRectangle({ x: m, y: m, width: w + 2 * b, height: h + 2 * b, color: rgb(0, 1, 0) });
    page.drawRectangle({ x: m + b, y: m + b + h / 2, width: w, height: h / 2, color: rgb(1, 0, 0) });
    page.drawRectangle({ x: m + b, y: m + b, width: w, height: h / 2, color: rgb(0, 0, 1) });
    // Crop marks in the outer white band.
    for (const x of [m + b, m + b + w]) page.drawRectangle({ x: x - 1, y: 0, width: 2, height: m * 0.6, color: rgb(0, 1, 1) });
    page.setTrimBox(m + b, m + b, w, h);
    if (opts.bleedBox) page.setBleedBox(m, m, w + 2 * b, h + 2 * b);
    if (opts.crop === "trim") page.setCropBox(m + b, m + b, w, h);
    if (opts.crop === "bleed") page.setCropBox(m, m, w + 2 * b, h + 2 * b);
    if (opts.crop === "media") page.setCropBox(0, 0, w + 2 * (b + m), h + 2 * (b + m));
    return Buffer.from(await doc.save());
  }

  for (const crop of [undefined, "trim", "bleed", "media"] as const) {
    it(`crop marks never print: a declared bleed box is rendered (crop box ${crop ?? "absent"}), and measured the same`, async () => {
      const pdf = await cardWithMarksPdf({ bleedBox: true, crop });
      expect(await pdfPageMeta(pdf)).toMatchObject({ widthMm: 90, heightMm: 50, mediaWidthMm: 94, mediaHeightMm: 54 });
      const png = await pdfArtworkToPng(pdf, 300);
      const corner = await rgbAt(png, 0.003, 0.003);
      expect([corner.width, corner.height]).toEqual([1110, 638]);
      expect(corner.rgb).toEqual([0, 255, 0]);
      expect((await rgbAt(png, 0.5, 0.25)).rgb).toEqual([255, 0, 0]);
    });
  }

  it("crop marks around an undeclared bleed: the media box reaches too far to be bleed — the trim box prints", async () => {
    const pdf = await cardWithMarksPdf({ bleedBox: false });
    const meta = await pdfPageMeta(pdf);
    expect(meta).toEqual({ widthMm: 90, heightMm: 50, pageCount: 1 });
    const png = await pdfArtworkToPng(pdf, 300);
    const corner = await rgbAt(png, 0.003, 0.003);
    expect([corner.width, corner.height]).toEqual([1063, 591]);
    expect(corner.rgb).toEqual([255, 0, 0]);
  });

  it("a crop box holding the marks (written = media box) is not taken for the bleed", async () => {
    const pdf = await cardWithMarksPdf({ bleedBox: false, crop: "media" });
    expect((await pdfPageMeta(pdf)).mediaWidthMm).toBeUndefined();
    expect((await rgbAt(await pdfArtworkToPng(pdf, 300), 0.5, 0.5)).width).toBe(1063);
  });

  it("a media box within 5 mm of the trim box is its bleed; 6 mm is not", async () => {
    for (const [bleedMm, bleed] of [[5, true], [6, false]] as const) {
      const e = (bleedMm / 10) * PT_PER_CM;
      const doc = await PDFDocument.create();
      const page = doc.addPage([9 * PT_PER_CM + 2 * e, 5 * PT_PER_CM + 2 * e]);
      page.setTrimBox(e, e, 9 * PT_PER_CM, 5 * PT_PER_CM);
      const meta = await pdfPageMeta(Buffer.from(await doc.save()));
      expect(meta.mediaWidthMm, `${bleedMm} mm`).toBe(bleed ? 90 + 2 * bleedMm : undefined);
    }
  });

  it("`bleed: false` (a line printed without bleed): the trim box only, whatever the page declares", async () => {
    for (const pdf of [await cardWithBleedPdf({ cropToTrim: true }), await cardWithBleedPdf({ cropToTrim: false }), await cardWithMarksPdf({ bleedBox: true })]) {
      const png = await pdfArtworkToPng(pdf, 300, { bleed: false });
      const corner = await rgbAt(png, 0.003, 0.003);
      expect([corner.width, corner.height]).toEqual([1063, 591]);
      expect(corner.rgb).toEqual([255, 0, 0]);
    }
  });

  it("reports a broken PDF with a stable code", async () => {
    await expect(
      pdfArtworkToPng(Buffer.from("%PDF-1.7 not really a pdf"), 300),
    ).rejects.toThrow(SHEET_ARTWORK_PDF_UNREADABLE);
  });
});
