import { PDFDocument, rgb } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { cmToPx } from "@/lib/printDimensions";
import { computeBusinessCardSheetLayout } from "./businessCardSheetLayout";
import {
  BUSINESS_CARD_ARTWORK_NOT_RASTER,
  BUSINESS_CARD_SHEET_DPI,
  buildBusinessCardSheetPngs,
  businessCardBlockRectPx,
  shouldTurnSheetArtwork,
} from "./businessCardSheetPng";

const layout = computeBusinessCardSheetLayout({
  sheetWidthCm: 22.5,
  sheetHeightCm: 32,
  cardWidthCm: 9.4,
  cardHeightCm: 5.4,
});

async function redArtwork(): Promise<Buffer> {
  return sharp({
    create: {
      width: cmToPx(9.4, BUSINESS_CARD_SHEET_DPI),
      height: cmToPx(5.4, BUSINESS_CARD_SHEET_DPI),
      channels: 3,
      background: { r: 255, g: 0, b: 0 },
    },
  })
    .png()
    .toBuffer();
}

interface RawImage {
  data: Buffer;
  width: number;
  height: number;
  channels: number;
}

async function raw(png: Buffer): Promise<RawImage> {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height, channels: info.channels };
}

function pixel(img: RawImage, x: number, y: number): [number, number, number] {
  const i = (y * img.width + x) * img.channels;
  return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!];
}

describe("buildBusinessCardSheetPngs", () => {
  it("renders the full sheet at 300 DPI with one cut line around the block", async () => {
    expect(layout.columns * layout.rows).toBe(12);
    const [front] = await buildBusinessCardSheetPngs({
      layout,
      sides: [{ label: "front", fileName: "card.png", buffer: await redArtwork() }],
    });
    const img = await raw(front!.png);
    expect(img.width).toBe(cmToPx(22.5, BUSINESS_CARD_SHEET_DPI));
    expect(img.height).toBe(cmToPx(32, BUSINESS_CARD_SHEET_DPI));

    const block = businessCardBlockRectPx(layout);
    const midY = block.top + Math.round(block.height / 2);
    // Outer edge of the block: grey cut line.
    expect(pixel(img, block.left + 1, midY)).toEqual([153, 153, 153]);
    // Outside the block: white sheet.
    expect(pixel(img, block.left - 5, midY)).toEqual([255, 255, 255]);

    // Seam between the first two cards: artwork only, no inner line.
    const first = layout.placements[0]!;
    const seamX = cmToPx(first.xCm + first.widthCm, BUSINESS_CARD_SHEET_DPI);
    const rowMidY = cmToPx(first.yCm + first.heightCm / 2, BUSINESS_CARD_SHEET_DPI);
    expect(pixel(img, seamX, rowMidY)).toEqual([255, 0, 0]);
    expect(pixel(img, seamX - 1, rowMidY)).toEqual([255, 0, 0]);
  });

  it("turns the reverse sheet by 180°", async () => {
    const artwork = await redArtwork();
    const [front, back] = await buildBusinessCardSheetPngs({
      layout,
      sides: [
        { label: "front", fileName: "a.png", buffer: artwork },
        { label: "back", fileName: "b.png", buffer: artwork, rotateDeg: 180 },
      ],
    });
    const expected = await raw(await sharp(front!.png).rotate(180).png().toBuffer());
    const actual = await raw(back!.png);
    expect(actual.data.equals(expected.data)).toBe(true);
  });

  it("rejects artwork that is neither PDF nor raster", async () => {
    await expect(
      buildBusinessCardSheetPngs({
        layout,
        sides: [{ label: "front", fileName: "card.cdr", buffer: Buffer.from("RIFF0000CDR") }],
      }),
    ).rejects.toThrow(BUSINESS_CARD_ARTWORK_NOT_RASTER);
  });
});

describe("buildBusinessCardSheetPngs with generated bleed", () => {
  // One upright 15 × 7 flyer (15.4 × 7.4 with bleed) on a sheet just big enough.
  const flyerLayout = computeBusinessCardSheetLayout({
    sheetWidthCm: 16,
    sheetHeightCm: 8,
    cardWidthCm: 15.4,
    cardHeightCm: 7.4,
  });

  /** Trim-sized artwork: white with a 1 mm black strip along the left edge. */
  async function trimArtworkWithLeftStrip(): Promise<Buffer> {
    const width = cmToPx(15, BUSINESS_CARD_SHEET_DPI);
    const height = cmToPx(7, BUSINESS_CARD_SHEET_DPI);
    return sharp({
      create: { width, height, channels: 3, background: { r: 255, g: 255, b: 255 } },
    })
      .composite([
        {
          input: {
            create: {
              width: cmToPx(0.1, BUSINESS_CARD_SHEET_DPI),
              height,
              channels: 3,
              background: { r: 0, g: 0, b: 0 },
            },
          },
          left: 0,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
  }

  it("shrinks trim-sized flyer artwork into the safe zone and continues the edge outwards", async () => {
    expect(flyerLayout.cardsPerSheet).toBe(1);
    expect(flyerLayout.rotated).toBe(false);
    const [front] = await buildBusinessCardSheetPngs({
      layout: flyerLayout,
      sides: [
        { label: "front", fileName: "flyer.png", buffer: await trimArtworkWithLeftStrip() },
      ],
      generateMissingBleed: { trim: { widthCm: 15, heightCm: 7 }, bleedCm: 0.2 },
    });
    const img = await raw(front!.png);
    const cell = flyerLayout.placements[0]!;
    const midY = cmToPx(cell.yCm + cell.heightCm / 2, BUSINESS_CARD_SHEET_DPI);
    const at = (offsetCm: number): [number, number, number] =>
      pixel(img, cmToPx(cell.xCm + offsetCm, BUSINESS_CARD_SHEET_DPI), midY);

    // 15 × 7 cm shrinks by (7 − 0.4) / 7 and sits centred in 15.4 × 7.4 cm, so
    // the strip starts ≈ 6.3 mm from the cell edge and is ≈ 0.94 mm wide.
    // Everything outside it continues the strip, never the white beyond it.
    const isDark = (rgb: [number, number, number]): boolean => rgb.every((c) => c < 64);
    expect(isDark(at(0.1))).toBe(true);
    expect(isDark(at(0.4))).toBe(true);
    expect(at(0.67)).toEqual([0, 0, 0]);
    expect(at(0.85)).toEqual([255, 255, 255]);
  }, 30_000);
});

/** 15 × 7 cm PDF page filled red. */
async function redFlyerPdf(): Promise<Buffer> {
  const ptPerCm = 72 / 2.54;
  const doc = await PDFDocument.create();
  const page = doc.addPage([15 * ptPerCm, 7 * ptPerCm]);
  page.drawRectangle({
    x: 0,
    y: 0,
    width: page.getWidth(),
    height: page.getHeight(),
    color: rgb(1, 0, 0),
  });
  return Buffer.from(await doc.save());
}

describe("buildBusinessCardSheetPngs with PDF artwork", () => {
  it("rasterises a trim-sized flyer PDF and fills the sheet cell", async () => {
    const flyerLayout = computeBusinessCardSheetLayout({
      sheetWidthCm: 16,
      sheetHeightCm: 8,
      cardWidthCm: 15.4,
      cardHeightCm: 7.4,
    });
    const [front] = await buildBusinessCardSheetPngs({
      layout: flyerLayout,
      sides: [{ label: "front", fileName: "flyer.pdf", buffer: await redFlyerPdf() }],
      generateMissingBleed: { trim: { widthCm: 15, heightCm: 7 }, bleedCm: 0.2 },
    });
    const img = await raw(front!.png);
    const cell = flyerLayout.placements[0]!;
    const midY = cmToPx(cell.yCm + cell.heightCm / 2, BUSINESS_CARD_SHEET_DPI);
    // Inside the generated bleed band and in the middle: the artwork colour.
    expect(pixel(img, cmToPx(cell.xCm + 0.1, BUSINESS_CARD_SHEET_DPI), midY)).toEqual([255, 0, 0]);
    expect(
      pixel(img, cmToPx(cell.xCm + cell.widthCm / 2, BUSINESS_CARD_SHEET_DPI), midY),
    ).toEqual([255, 0, 0]);
  });

  it("a flyer PDF whose crop box hides its own bleed (crop = trim) prints that bleed, not a generated one", async () => {
    const flyerLayout = computeBusinessCardSheetLayout({ sheetWidthCm: 16, sheetHeightCm: 8, cardWidthCm: 15.4, cardHeightCm: 7.4 });
    // Media 15.4 × 7.4 cm: a green 2 mm bleed around a red 15 × 7 trim; trim box = crop box.
    const ptPerCm = 72 / 2.54;
    const b = 0.2 * ptPerCm;
    const doc = await PDFDocument.create();
    const page = doc.addPage([15.4 * ptPerCm, 7.4 * ptPerCm]);
    page.drawRectangle({ x: 0, y: 0, width: page.getWidth(), height: page.getHeight(), color: rgb(0, 1, 0) });
    page.drawRectangle({ x: b, y: b, width: 15 * ptPerCm, height: 7 * ptPerCm, color: rgb(1, 0, 0) });
    page.setTrimBox(b, b, 15 * ptPerCm, 7 * ptPerCm);
    page.setCropBox(b, b, 15 * ptPerCm, 7 * ptPerCm);
    const [front] = await buildBusinessCardSheetPngs({
      layout: flyerLayout,
      sides: [{ label: "front", fileName: "flyer.pdf", buffer: Buffer.from(await doc.save()) }],
      generateMissingBleed: { trim: { widthCm: 15, heightCm: 7 }, bleedCm: 0.2 },
    });
    const img = await raw(front!.png);
    const cell = flyerLayout.placements[0]!;
    const midY = cmToPx(cell.yCm + cell.heightCm / 2, BUSINESS_CARD_SHEET_DPI);
    const at = (offsetCm: number) => pixel(img, cmToPx(cell.xCm + offsetCm, BUSINESS_CARD_SHEET_DPI), midY);
    // The file's own bleed in the band, its trim unshrunk from 2 mm on.
    expect(at(0.1)).toEqual([0, 255, 0]);
    expect(at(0.25)).toEqual([255, 0, 0]);
  });

  it("whole-sheet postcard: an A4 PDF, either way round, prints at its real size in the middle of A4+ (10 cm stays 10 cm); a drawn bleed is cut off", async () => {
    const sheetLayout = computeBusinessCardSheetLayout({ sheetWidthCm: 22.5, sheetHeightCm: 32, cardWidthCm: 22.5, cardHeightCm: 32 });
    const pt = 72 / 2.54;
    for (const [w, h] of [[21, 29.7], [29.7, 21], [22.5, 32], [22.9, 32.4]] as const) {
      const doc = await PDFDocument.create();
      const page = doc.addPage([w * pt, h * pt]);
      page.drawRectangle({ x: 0, y: 0, width: w * pt, height: h * pt, color: rgb(1, 0, 0) });
      page.drawCircle({ x: (w * pt) / 2, y: (h * pt) / 2, size: 5 * pt, color: rgb(0, 0, 1) });
      const [front] = await buildBusinessCardSheetPngs({
        layout: sheetLayout,
        sides: [{ label: "front", fileName: "a4.pdf", buffer: Buffer.from(await doc.save()) }],
        outline: false,
        bleedCm: 0,
      });
      const img = await raw(front!.png);
      const cx = Math.round(img.width / 2);
      const cy = Math.round(img.height / 2);
      for (const [x, y] of [[2, 2], [img.width - 3, 2], [2, img.height - 3], [img.width - 3, img.height - 3]]) {
        expect(pixel(img, x!, y!), `${w}×${h} corner`).toEqual(Math.min(w, h) < 22 ? [255, 255, 255] : [255, 0, 0]);
      }
      let across = 0;
      let down = 0;
      for (let x = 0; x < img.width; x++) if (pixel(img, x, cy)[0]! < 128) across++;
      for (let y = 0; y < img.height; y++) if (pixel(img, cx, y)[0]! < 128) down++;
      const cm = (n: number) => (n / 300) * 2.54;
      expect(Math.abs(cm(across) - 10)).toBeLessThan(0.02);
      expect(Math.abs(cm(down) - 10)).toBeLessThan(0.02);
      if (Math.min(w, h) < 22) {
        // White margins (22.5 − 21) / 2 and (32 − 29.7) / 2 cm, the same on both sides.
        const red = (x: number, y: number) => pixel(img, x, y)[1]! < 128;
        let l = 0;
        let r = 0;
        let t = 0;
        while (!red(l, cy)) l++;
        while (!red(img.width - 1 - r, cy)) r++;
        while (!red(cx, t)) t++;
        expect(cm(l)).toBeCloseTo(0.75, 1);
        expect(cm(r)).toBeCloseTo(0.75, 1);
        expect(cm(t)).toBeCloseTo(1.15, 1);
      }
    }
  }, 30_000);

  describe("whole-sheet postcard, a picture", { timeout: 60_000 }, () => {
    const A4_PLUS = { widthCm: 22.5, heightCm: 32 };
    const A3_PLUS = { widthCm: 32, heightCm: 45 };

    /** A red page of `wCm × hCm` drawn at `pxPerInch`, a 10 × 5 cm blue block in its middle and a green corner top left. */
    function pagePicture(wCm: number, hCm: number, pxPerInch: number): sharp.Sharp {
      const n = (cm: number) => Math.round((cm / 2.54) * pxPerInch);
      const svg =
        `<svg xmlns="http://www.w3.org/2000/svg" width="${n(wCm)}" height="${n(hCm)}">` +
        `<rect width="100%" height="100%" fill="#f00"/>` +
        `<rect x="${n(wCm / 2 - 5)}" y="${n(hCm / 2 - 2.5)}" width="${n(10)}" height="${n(5)}" fill="#00f"/>` +
        `<rect width="${n(3)}" height="${n(3)}" fill="#0f0"/></svg>`;
      return sharp(Buffer.from(svg)).removeAlpha();
    }

    async function print(buffer: Buffer, sheet = A4_PLUS, fileName = "sheet.jpg", rotateDeg?: 0 | 180): Promise<RawImage> {
      const [side] = await buildBusinessCardSheetPngs({
        layout: computeBusinessCardSheetLayout({ sheetWidthCm: sheet.widthCm, sheetHeightCm: sheet.heightCm, cardWidthCm: sheet.widthCm, cardHeightCm: sheet.heightCm }),
        sides: [{ label: "front", fileName, buffer, rotateDeg }],
        outline: false,
        bleedCm: 0,
      });
      return raw(side!.png);
    }

    /** Box of the pixels `ink` accepts, mm: size and distance to each sheet edge. */
    function box(img: RawImage, ink: (p: [number, number, number]) => boolean) {
      let l = img.width, t = img.height, r = -1, b = -1;
      for (let y = 0; y < img.height; y += 1) {
        for (let x = 0; x < img.width; x += 1) {
          if (!ink(pixel(img, x, y))) continue;
          l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
        }
      }
      const mm = (n: number) => (n / 300) * 25.4;
      return { w: mm(r - l + 1), h: mm(b - t + 1), left: mm(l), right: mm(img.width - 1 - r), top: mm(t), bottom: mm(img.height - 1 - b) };
    }
    const notWhite = (p: [number, number, number]) => Math.min(...p) < 128;
    const blue = (p: [number, number, number]) => p[2] > 128 && p[0] < 128 && p[1] < 128;
    const green = (p: [number, number, number]) => p[1] > 128 && p[0] < 128 && p[2] < 128;

    /** The page 1:1 in the middle of the standing sheet, its 10 × 5 cm block (turned with a lying file) unscaled. */
    function expectRealSize(img: RawImage, page: [number, number], sheet: { widthCm: number; heightCm: number }, lying: boolean) {
      const near = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(0.2);
      const whole = box(img, notWhite);
      near(whole.w, page[0]);
      near(whole.h, page[1]);
      near(whole.left, (sheet.widthCm * 10 - page[0]) / 2);
      near(whole.right, whole.left);
      near(whole.top, (sheet.heightCm * 10 - page[1]) / 2);
      near(whole.bottom, whole.top);
      const block = box(img, blue);
      near(block.w, lying ? 50 : 100);
      near(block.h, lying ? 100 : 50);
    }

    it("A4 at 300 dpi (order #12029) or at 150 dpi prints 210 × 297 mm on A4+, centred, standing or lying", async () => {
      for (const dpi of [300, 150]) {
        for (const [w, h] of [[29.7, 21], [21, 29.7]] as const) {
          const jpg = await pagePicture(w, h, dpi).withMetadata({ density: dpi }).jpeg({ quality: 95 }).toBuffer();
          expectRealSize(await print(jpg), [210, 297], A4_PLUS, w > h);
        }
      }
    });

    it("A4 pixels without a dpi, or with a default 72, count as A4 (JPG, PNG)", async () => {
      const page = pagePicture(21, 29.7, 300);
      const noDpi = await page.clone().jpeg({ quality: 95 }).toBuffer();
      const png72 = await page.clone().withMetadata({ density: 72 }).png().toBuffer();
      expectRealSize(await print(noDpi), [210, 297], A4_PLUS, false);
      expectRealSize(await print(png72, A4_PLUS, "sheet.png"), [210, 297], A4_PLUS, false);
    });

    it("a photo turned by its EXIF is measured and printed as it is seen", async () => {
      // Stored lying, orientation 6: seen standing (21 × 29.7).
      const jpg = await pagePicture(29.7, 21, 300).withMetadata({ density: 300, orientation: 6 }).jpeg({ quality: 95 }).toBuffer();
      const img = await print(jpg);
      expectRealSize(img, [210, 297], A4_PLUS, true);
      // The stored top left corner is seen top right.
      const corner = box(img, green);
      expect(corner.right).toBeCloseTo(7.5, 0);
      expect(corner.top).toBeCloseTo(11.5, 0);
    });

    it("two different densities in the file: each side by its own", async () => {
      // 29.7 × 21 cm at 300 dpi across, 150 down.
      const squeezed = await pagePicture(29.7, 21, 300).resize(3508, 1240, { fit: "fill" }).withMetadata({ density: 300 }).png().toBuffer();
      const at = squeezed.indexOf("pHYs", 0, "latin1");
      const data = Buffer.from(squeezed);
      data.writeUInt32BE(Math.round(150 / 0.0254), at + 8);
      expectRealSize(await print(data, A4_PLUS, "scan.png"), [210, 297], A4_PLUS, true);
    });

    it("A3 on A3+", async () => {
      const jpg = await pagePicture(42, 29.7, 200).withMetadata({ density: 200 }).jpeg({ quality: 95 }).toBuffer();
      expectRealSize(await print(jpg, A3_PLUS), [297, 420], A3_PLUS, true);
    });

    it("the reverse (turned 180°) lies on the front: same place, same size", async () => {
      const jpg = await pagePicture(21, 29.7, 300).withMetadata({ density: 300 }).jpeg({ quality: 95 }).toBuffer();
      const back = await print(jpg, A4_PLUS, "back.jpg", 180);
      expectRealSize(back, [210, 297], A4_PLUS, false);
      expect(box(back, green).right).toBeCloseTo(7.5, 0);
    });

    it("a picture made for the whole sheet covers it, a pixel or two short as well; one with a bleed loses only the overhang", async () => {
      for (const [w, h] of [[32, 22.5], [22.5, 32], [31.96, 22.45], [32.6, 23.1]] as const) {
        const img = await print(await pagePicture(w, h, 300).withMetadata({ density: 300 }).jpeg({ quality: 95 }).toBuffer());
        for (const [x, y] of [[img.width - 1, 0], [0, img.height - 1], [img.width - 1, img.height - 1], [0, img.height / 2], [img.width / 2, 0]]) {
          expect(notWhite(pixel(img, Math.floor(x!), Math.floor(y!))), `${w}×${h} at ${x},${y}`).toBe(true);
        }
        const block = box(img, blue);
        expect(Math.abs(Math.max(block.w, block.h) - 100)).toBeLessThan(0.2);
      }
    });

    it("a picture whose size is not known (4000 × 3000 at 72 dpi) fills the sheet as before", async () => {
      const photo = pagePicture(40, 30, 254).withMetadata({ density: 72 });
      const img = await print(await photo.png().toBuffer(), A4_PLUS, "photo.png");
      const whole = box(img, notWhite);
      expect(whole.w).toBeCloseTo(225, 0);
      expect(whole.h).toBeCloseTo(320, 0);
      // 10 cm of 40 across, stretched over 32 cm.
      expect(box(img, blue).h).toBeCloseTo(80, 0);
    });

    it("the same A4 picture on a piece with bleed is not touched by the rule", async () => {
      const jpg = await pagePicture(21, 29.7, 300).withMetadata({ density: 300 }).jpeg({ quality: 95 }).toBuffer();
      const [side] = await buildBusinessCardSheetPngs({
        layout: computeBusinessCardSheetLayout({ sheetWidthCm: 22.5, sheetHeightCm: 32, cardWidthCm: 22.5, cardHeightCm: 32 }),
        sides: [{ label: "front", fileName: "a4.jpg", buffer: jpg }],
        outline: false,
      });
      const whole = box(await raw(side!.png), notWhite);
      expect(whole.w).toBeCloseTo(225, 0);
      expect(whole.h).toBeCloseTo(320, 0);
    });
  });

  it("a line printed without bleed (whole-sheet postcard, bleedCm 0): a PDF's own bleed stays out, its trim fills the sheet", async () => {
    // A4+ sheet 22.5 × 32: one piece = the sheet. The file: trim = the sheet, a green 3 mm bleed around it.
    const sheetLayout = computeBusinessCardSheetLayout({ sheetWidthCm: 22.5, sheetHeightCm: 32, cardWidthCm: 22.5, cardHeightCm: 32 });
    const ptPerCm = 72 / 2.54;
    const b = 0.3 * ptPerCm;
    for (const cropToTrim of [false, true]) {
      const doc = await PDFDocument.create();
      const page = doc.addPage([22.5 * ptPerCm + 2 * b, 32 * ptPerCm + 2 * b]);
      page.drawRectangle({ x: 0, y: 0, width: page.getWidth(), height: page.getHeight(), color: rgb(0, 1, 0) });
      page.drawRectangle({ x: b, y: b, width: 22.5 * ptPerCm, height: 32 * ptPerCm, color: rgb(1, 0, 0) });
      page.setTrimBox(b, b, 22.5 * ptPerCm, 32 * ptPerCm);
      if (cropToTrim) page.setCropBox(b, b, 22.5 * ptPerCm, 32 * ptPerCm);
      const [front] = await buildBusinessCardSheetPngs({
        layout: sheetLayout,
        sides: [{ label: "front", fileName: "sheet.pdf", buffer: Buffer.from(await doc.save()) }],
        outline: false,
        bleedCm: 0,
      });
      const img = await raw(front!.png);
      // No green band squeezed in at the sheet's edge.
      for (const [x, y] of [[2, img.height / 2], [img.width - 3, img.height / 2], [img.width / 2, 2], [img.width / 2, img.height - 3]]) {
        expect(pixel(img, Math.round(x!), Math.round(y!)), `crop to trim ${cropToTrim}`).toEqual([255, 0, 0]);
      }
    }
  });
});

describe("buildBusinessCardSheetPngs — artwork fit (storefront cards)", { timeout: 60_000 }, () => {
  /** Square artwork: top half red, bottom half blue. */
  async function squareArtwork(): Promise<Buffer> {
    const size = 600;
    const half = await sharp({ create: { width: size, height: size / 2, channels: 3, background: { r: 0, g: 0, b: 255 } } })
      .png()
      .toBuffer();
    return sharp({ create: { width: size, height: size, channels: 3, background: { r: 255, g: 0, b: 0 } } })
      .composite([{ input: half, left: 0, top: size / 2 }])
      .png()
      .toBuffer();
  }

  /** Pixel at (fx, fy) of the first card slot, as fractions of the slot. */
  const sheets = new Map<string, Promise<RawImage>>();
  async function slotPixel(fit: "fill" | "cover" | "contain", fx: number, fy: number) {
    if (!sheets.has(fit)) {
      sheets.set(
        fit,
        squareArtwork()
          .then((buffer) =>
            buildBusinessCardSheetPngs({ layout, sides: [{ label: "front", fileName: "square.png", buffer }], artworkFit: fit }),
          )
          .then(([front]) => raw(front!.png)),
      );
    }
    const img = await sheets.get(fit)!;
    const p = layout.placements[0]!;
    const x = cmToPx(p.xCm + p.widthCm * fx, BUSINESS_CARD_SHEET_DPI);
    const y = cmToPx(p.yCm + p.heightCm * fy, BUSINESS_CARD_SHEET_DPI);
    return pixel(img, x, y);
  }

  it("the 94×54 card sits turned in its slot on A4+", () => {
    expect(layout.rotated).toBe(true);
  });

  it("cover: the square face turns with the card and fills it (top of the art = one long edge of the slot)", async () => {
    // Turned counter-clockwise: the art's top (red) is on the slot's left, its bottom (blue) on the right.
    expect(await slotPixel("cover", 0.1, 0.5)).toEqual([255, 0, 0]);
    expect(await slotPixel("cover", 0.9, 0.5)).toEqual([0, 0, 255]);
    // Filled to the card's ends (cropped, not white).
    const end = await slotPixel("cover", 0.25, 0.02);
    expect(end).toEqual([255, 0, 0]);
  });

  it("contain: the whole square inside the card with white margins at the card's ends", async () => {
    expect(await slotPixel("contain", 0.25, 0.05)).toEqual([255, 255, 255]);
    expect(await slotPixel("contain", 0.75, 0.95)).toEqual([255, 255, 255]);
    expect(await slotPixel("contain", 0.1, 0.5)).toEqual([255, 0, 0]);
    expect(await slotPixel("contain", 0.9, 0.5)).toEqual([0, 0, 255]);
  });

  it("fill (studio lines, default) stays as before: stretched over the slot, not turned", async () => {
    expect(await slotPixel("fill", 0.5, 0.1)).toEqual([255, 0, 0]);
    expect(await slotPixel("fill", 0.5, 0.9)).toEqual([0, 0, 255]);
  });
});

describe("buildBusinessCardSheetPngs — a vertical design for a horizontal card", { timeout: 60_000 }, () => {
  // 9 × 5 card (9.4 × 5.4 with bleed) on SRA3: the grid stands upright.
  const uprightLayout = computeBusinessCardSheetLayout({
    sheetWidthCm: 32,
    sheetHeightCm: 45,
    cardWidthCm: 9.4,
    cardHeightCm: 5.4,
  });

  /** The client's file stands (5.4 × 9.4 cm at 300 DPI): top half red, bottom half blue. */
  async function verticalArtwork(): Promise<Buffer> {
    const width = cmToPx(5.4, BUSINESS_CARD_SHEET_DPI);
    const height = cmToPx(9.4, BUSINESS_CARD_SHEET_DPI);
    const bottom = await sharp({ create: { width, height: height - Math.round(height / 2), channels: 3, background: { r: 0, g: 0, b: 255 } } })
      .png()
      .toBuffer();
    return sharp({ create: { width, height, channels: 3, background: { r: 255, g: 0, b: 0 } } })
      .composite([{ input: bottom, left: 0, top: Math.round(height / 2) }])
      .png()
      .toBuffer();
  }

  const sheets = new Map<string, Promise<RawImage>>();
  async function slotPixel(fit: "fill" | "cover" | "contain", fx: number, fy: number) {
    if (!sheets.has(fit)) {
      sheets.set(
        fit,
        verticalArtwork()
          .then((buffer) =>
            buildBusinessCardSheetPngs({ layout: uprightLayout, sides: [{ label: "front", fileName: "v.png", buffer }], artworkFit: fit }),
          )
          .then(([front]) => raw(front!.png)),
      );
    }
    const img = await sheets.get(fit)!;
    const p = uprightLayout.placements[0]!;
    return pixel(
      img,
      cmToPx(p.xCm + p.widthCm * fx, BUSINESS_CARD_SHEET_DPI),
      cmToPx(p.yCm + p.heightCm * fy, BUSINESS_CARD_SHEET_DPI),
    );
  }

  it("the grid stands upright on SRA3", () => {
    expect(uprightLayout.rotated).toBe(false);
  });

  // Turned counter-clockwise: the design's top (red) on the card's left, its bottom (blue) on the right —
  // not squashed (red above blue) and not cut down to its middle.
  for (const fit of ["fill", "cover", "contain"] as const) {
    it(`${fit}: the design is turned with the card, not squashed or cut`, async () => {
      expect(await slotPixel(fit, 0.1, 0.5)).toEqual([255, 0, 0]);
      expect(await slotPixel(fit, 0.9, 0.5)).toEqual([0, 0, 255]);
      // Both halves reach the card's long edges.
      expect(await slotPixel(fit, 0.25, 0.05)).toEqual([255, 0, 0]);
      expect(await slotPixel(fit, 0.75, 0.95)).toEqual([0, 0, 255]);
    });
  }
});

describe("shouldTurnSheetArtwork", () => {
  const upright = { widthCm: 9.4, heightCm: 5.4, rotated: false };
  const turned = { widthCm: 5.4, heightCm: 9.4, rotated: true };

  it("turns a file lying the other way in an upright slot, whatever the fit", () => {
    for (const fit of ["fill", "cover", "contain"] as const) {
      expect(shouldTurnSheetArtwork(638, 1110, upright, fit)).toBe(true);
      expect(shouldTurnSheetArtwork(1110, 638, upright, fit)).toBe(false);
    }
  });

  it("leaves a square file upright in an upright slot", () => {
    for (const fit of ["fill", "cover", "contain"] as const) {
      expect(shouldTurnSheetArtwork(1200, 1200, upright, fit)).toBe(false);
    }
  });

  it("keeps the turned-slot rules: fill by proportions, cover / contain with the card", () => {
    expect(shouldTurnSheetArtwork(1110, 638, turned, "fill")).toBe(true);
    expect(shouldTurnSheetArtwork(638, 1110, turned, "fill")).toBe(false);
    expect(shouldTurnSheetArtwork(1200, 1200, turned, "fill")).toBe(false);
    expect(shouldTurnSheetArtwork(1200, 1200, turned, "cover")).toBe(true);
    expect(shouldTurnSheetArtwork(638, 1110, turned, "cover")).toBe(false);
  });
});
