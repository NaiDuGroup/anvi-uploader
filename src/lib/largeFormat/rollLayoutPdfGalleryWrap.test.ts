/**
 * Canvas gallery wrap in the workshop PDF, checked on rendered pixels: the
 * picture fills the face exactly and the 4 cm wrap all round is the face
 * mirrored across each edge — for rasters and PDFs, natural and rotated tiles,
 * files stored the other way round and phone photos with an EXIF turn.
 */
import { describe, expect, it } from "vitest";
import { PDFDocument, PDFName, PDFNumber, PDFRawStream, rgb } from "pdf-lib";
import sharp from "sharp";
import { pdfArtworkToPng } from "@/lib/sheetProduct/pdfArtworkToPng";
import type { GroupTilePackPlacement } from "./groupTilePack";
import { buildRollLayoutPdfBuffer, prepareRollLayoutRaster } from "./rollLayoutPdf";

type Rgb = [number, number, number];
const BLACK: Rgb = [0, 0, 0];
const GREEN: Rgb = [30, 170, 60];
const RED: Rgb = [220, 30, 30];
const BLUE: Rgb = [30, 60, 220];
const WHITE: Rgb = [255, 255, 255];

/** Edge stripes 1 cm wide: black left, green top, red right, blue bottom (left/right win the corners). */
function stripeAt(xCm: number, yCm: number, wCm: number, hCm: number): Rgb {
  if (xCm < 1) return BLACK;
  if (xCm >= wCm - 1) return RED;
  if (yCm < 1) return GREEN;
  if (yCm >= hCm - 1) return BLUE;
  return WHITE;
}

const ART_PX_PER_CM = 25;

/** The picture as a PNG, `wCm × hCm` as seen. */
async function stripesPng(wCm: number, hCm: number, pxPerCm = ART_PX_PER_CM): Promise<Buffer> {
  const w = wCm * pxPerCm;
  const h = hCm * pxPerCm;
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      raw.set(stripeAt((x + 0.5) / pxPerCm, (y + 0.5) / pxPerCm, wCm, hCm), (y * w + x) * 3);
    }
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

/** The same picture as a vector PDF page (`scale` < 1: drawn smaller, e.g. 1:4). */
async function stripesPdf(wCm: number, hCm: number, scale = 1): Promise<Buffer> {
  const pt = (v: number) => (v / 2.54) * 72 * scale;
  const doc = await PDFDocument.create();
  const page = doc.addPage([pt(wCm), pt(hCm)]);
  const c = (v: Rgb) => rgb(v[0] / 255, v[1] / 255, v[2] / 255);
  page.drawRectangle({ x: 0, y: 0, width: pt(wCm), height: pt(hCm), color: c(WHITE) });
  page.drawRectangle({ x: 0, y: pt(hCm - 1), width: pt(wCm), height: pt(1), color: c(GREEN) });
  page.drawRectangle({ x: 0, y: 0, width: pt(wCm), height: pt(1), color: c(BLUE) });
  page.drawRectangle({ x: 0, y: 0, width: pt(1), height: pt(hCm), color: c(BLACK) });
  page.drawRectangle({ x: pt(wCm - 1), y: 0, width: pt(1), height: pt(hCm), color: c(RED) });
  return Buffer.from(await doc.save());
}

const PX_PER_CM = 20;

async function render(pdf: Uint8Array) {
  const png = await pdfArtworkToPng(Buffer.from(pdf), PX_PER_CM * 2.54);
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return (xCm: number, yCm: number): Rgb => {
    const i = (Math.round(yCm * PX_PER_CM) * info.width + Math.round(xCm * PX_PER_CM)) * info.channels;
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  };
}

function near(actual: Rgb, expected: Rgb, label: string) {
  for (let i = 0; i < 3; i++) {
    expect(Math.abs(actual[i]! - expected[i]!), `${label}: ${actual} ≈ ${expected}`).toBeLessThanOrEqual(12);
  }
}

const WRAP = 4;
const FACE = { w: 12, h: 8 };

function tile(rotated: boolean): GroupTilePackPlacement {
  const w = FACE.w + 2 * WRAP;
  const h = FACE.h + 2 * WRAP;
  return { tileId: "c", label: "c", xCm: 1, yCm: 1, widthCm: rotated ? h : w, heightCm: rotated ? w : h, rotated };
}

async function canvasRoll(t: GroupTilePackPlacement, asset: { fileName: string; buffer: Buffer }) {
  const pdf = await buildRollLayoutPdfBuffer({
    printableWidthCm: 30,
    totalAlongCm: 30,
    placements: [t],
    galleryWrapCmByTileId: new Map([[t.tileId, WRAP]]),
    getAsset: async (tileId) => ({ tileId, ...asset }),
  });
  return render(pdf);
}

/**
 * Expected colour at a point of the piece: in the wrap the point is first
 * mirrored into the face; the face point is then traced back into the picture
 * (`pic` = the picture as seen, W × H cm), as is or turned counter-clockwise
 * (the picture's top on the face's left, its right on top).
 */
function expectedAt(
  t: GroupTilePackPlacement,
  xCm: number,
  yCm: number,
  pic: { w: number; h: number; turned: boolean },
): Rgb {
  const x0 = t.xCm + WRAP;
  const y0 = t.yCm + WRAP;
  const fw = t.widthCm - 2 * WRAP;
  const fh = t.heightCm - 2 * WRAP;
  let fx = xCm - x0;
  let fy = yCm - y0;
  if (fx < 0) fx = -fx;
  if (fx > fw) fx = 2 * fw - fx;
  if (fy < 0) fy = -fy;
  if (fy > fh) fy = 2 * fh - fy;
  const [px, py] = pic.turned ? [pic.w - fy, fx] : [fx, fy];
  return stripeAt(px, py, pic.w, pic.h);
}

/** Points away from stripe boundaries: inside the face, in each band and each corner. */
function probes(t: GroupTilePackPlacement): [number, number][] {
  const x0 = t.xCm + WRAP;
  const y0 = t.yCm + WRAP;
  const x1 = t.xCm + t.widthCm - WRAP;
  const y1 = t.yCm + t.heightCm - WRAP;
  const xs = [t.xCm + 0.5, x0 - 2, x0 - 0.5, x0 + 0.5, x0 + 2, (x0 + x1) / 2, x1 - 2, x1 - 0.5, x1 + 0.5, x1 + 2, t.xCm + t.widthCm - 0.5];
  const ys = [t.yCm + 0.5, y0 - 2, y0 - 0.5, y0 + 0.5, y0 + 2, (y0 + y1) / 2, y1 - 2, y1 - 0.5, y1 + 0.5, y1 + 2, t.yCm + t.heightCm - 0.5];
  return xs.flatMap((x) => ys.map((y) => [x, y] as [number, number]));
}

const AS_IS = { w: FACE.w, h: FACE.h, turned: false };
const TURNED = { w: FACE.w, h: FACE.h, turned: true };

describe("canvas gallery wrap: the face mirrored into the wrap", () => {
  it.each([
    ["png", false],
    ["png", true],
    ["pdf", false],
    ["pdf", true],
  ] as const)("%s, tile rotated: %s", async (kind, rotated) => {
    const buffer = kind === "png" ? await stripesPng(FACE.w, FACE.h) : await stripesPdf(FACE.w, FACE.h);
    const t = tile(rotated);
    const at = await canvasRoll(t, { fileName: `a.${kind}`, buffer });
    const pic = rotated ? TURNED : AS_IS;
    for (const [x, y] of probes(t)) near(at(x, y), expectedAt(t, x, y, pic), `${kind} ${rotated ? "rot" : "nat"} @${x},${y}`);
  });

  it("a file stored the other way round is turned once, on the face, and mirrored around it", async () => {
    // 8 × 12 picture for a 12 × 8 face, tile not rotated: a quarter turn counter-clockwise.
    const buffer = await stripesPng(FACE.h, FACE.w);
    const t = tile(false);
    const at = await canvasRoll(t, { fileName: "a.png", buffer });
    // The picture is 8 × 12 as seen.
    for (const [x, y] of probes(t)) near(at(x, y), expectedAt(t, x, y, { w: FACE.h, h: FACE.w, turned: true }), `turned @${x},${y}`);
  });

  it("a phone photo stored with EXIF orientation 6 is placed as it is seen", async () => {
    // Seen as 12 × 8 (stripes as usual); stored turned counter-clockwise with "turn clockwise to view".
    const seen = await stripesPng(FACE.w, FACE.h);
    const stored = await sharp(seen).rotate(-90).jpeg({ quality: 100, chromaSubsampling: "4:4:4" }).withMetadata({ orientation: 6 }).toBuffer();
    const t = tile(false);
    const at = await canvasRoll(t, { fileName: "phone.jpg", buffer: stored });
    for (const [x, y] of probes(t)) near(at(x, y), expectedAt(t, x, y, AS_IS), `exif6 @${x},${y}`);
  });
});

describe("canvas gallery wrap: sources far above 300 DPI, PDFs at any scale", () => {
  it("a photo of 1000 DPI keeps its face and an exact wrap (the cap comes before the margin)", async () => {
    const t = tile(false);
    const at = await canvasRoll(t, { fileName: "big.png", buffer: await stripesPng(FACE.w, FACE.h, 400) });
    for (const [x, y] of probes(t)) near(at(x, y), expectedAt(t, x, y, AS_IS), `1000dpi @${x},${y}`);
  });

  it("a PDF drawn at 1:4 gets 300 DPI of the canvas, as a JPEG", async () => {
    const t = tile(false);
    const pdf = await buildRollLayoutPdfBuffer({
      printableWidthCm: 30,
      totalAlongCm: 30,
      placements: [t],
      galleryWrapCmByTileId: new Map([[t.tileId, WRAP]]),
      getAsset: async (tileId) => ({ tileId, fileName: "small.pdf", buffer: await stripesPdf(FACE.w, FACE.h, 0.25) }),
    });
    const at = await render(pdf);
    for (const [x, y] of probes(t)) near(at(x, y), expectedAt(t, x, y, AS_IS), `1:4 @${x},${y}`);
    const doc = await PDFDocument.load(pdf);
    const images = doc.context
      .enumerateIndirectObjects()
      .map(([, o]) => o)
      .filter((o): o is PDFRawStream => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"));
    expect(images).toHaveLength(1);
    const img = images[0]!.dict;
    expect(img.get(PDFName.of("Filter"))).toBe(PDFName.of("DCTDecode"));
    const width = (img.get(PDFName.of("Width")) as PDFNumber).asNumber();
    // The whole slot (face + wrap) at 300 DPI.
    expect(Math.abs(width - Math.round(((FACE.w + 2 * WRAP) / 2.54) * 300))).toBeLessThanOrEqual(2);
  });
});

describe("prepareRollLayoutRaster", () => {
  it("keeps a file that fits as it is, whichever way it lies", async () => {
    const input = await stripesPng(8, 12); // 200 × 300 px
    const out = await prepareRollLayoutRaster(input, "banner.png", 12, 8, false);
    expect(out.buffer).toBe(input);
  });

  it("caps at 300 DPI of the slot without halving a file that lies the other way", async () => {
    // A 12 × 8 cm slot at 300 DPI is 1417 × 945 px; a 1000 × 1400 px file standing
    // upright fits once turned, so it must not be shrunk to 945 px high.
    const tall = await sharp({ create: { width: 1000, height: 1400, channels: 3, background: { r: 255, g: 255, b: 255 } } }).png().toBuffer();
    const out = await prepareRollLayoutRaster(tall, "tall.png", 12, 8, false);
    const meta = await sharp(out.buffer).metadata();
    expect([meta.width, meta.height]).toEqual([1000, 1400]);
  });
});

describe("canvas gallery wrap: no seam where the face meets the wrap", () => {
  it.each(["png", "pdf"] as const)("%s: a plain red picture stays plain red along every edge of the face", async (kind) => {
    const red: Rgb = [200, 30, 30];
    const buffer =
      kind === "png"
        ? await sharp({ create: { width: 300, height: 200, channels: 3, background: { r: red[0], g: red[1], b: red[2] } } }).png().toBuffer()
        : await (async () => {
            const doc = await PDFDocument.create();
            const pt = (v: number) => (v / 2.54) * 72;
            doc.addPage([pt(12), pt(8)]).drawRectangle({ x: 0, y: 0, width: pt(12), height: pt(8), color: rgb(red[0] / 255, red[1] / 255, red[2] / 255) });
            return Buffer.from(await doc.save());
          })();
    // Odd offsets so the face edges fall between pixels when rendered.
    const t: GroupTilePackPlacement = { tileId: "c", label: "c", xCm: 1.037, yCm: 1.013, widthCm: 20, heightCm: 16, rotated: false };
    const pdf = await buildRollLayoutPdfBuffer({
      printableWidthCm: 30,
      totalAlongCm: 30,
      placements: [t],
      galleryWrapCmByTileId: new Map([["c", WRAP]]),
      getAsset: async (tileId) => ({ tileId, fileName: `a.${kind}`, buffer }),
    });
    const png = await pdfArtworkToPng(Buffer.from(pdf), 50 * 2.54);
    const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = (xCm: number, yCm: number): Rgb => {
      const i = (Math.round(yCm * 50) * info.width + Math.round(xCm * 50)) * info.channels;
      return [data[i]!, data[i + 1]!, data[i + 2]!];
    };
    const x0 = t.xCm + WRAP;
    const x1 = t.xCm + t.widthCm - WRAP;
    const y0 = t.yCm + WRAP;
    const y1 = t.yCm + t.heightCm - WRAP;
    // Every pixel across each edge line (± 3 px), along the whole edge.
    for (let d = -3; d <= 3; d++) {
      const off = d / 50;
      for (let s = 0.3; s < 7.7; s += 0.02) {
        near(px(x0 + off, y0 + s), red, `left edge @${s}`);
        near(px(x1 + off, y0 + s), red, `right edge @${s}`);
      }
      for (let s = 0.3; s < 11.7; s += 0.02) {
        near(px(x0 + s, y0 + off), red, `top edge @${s}`);
        near(px(x0 + s, y1 + off), red, `bottom edge @${s}`);
      }
    }
  });
});
