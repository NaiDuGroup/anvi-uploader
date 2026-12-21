/**
 * Canvas with white sides in the workshop PDF, checked on rendered pixels:
 * 4 cm of white around the artwork, the artwork exactly on the face, a grey
 * cut line on the outer edge; mirrored pieces on the same roll stay as before.
 */
import { describe, expect, it } from "vitest";
import { PDFDocument, degrees, rgb } from "pdf-lib";
import sharp from "sharp";
import { pdfArtworkToPng } from "@/lib/sheetProduct/pdfArtworkToPng";
import type { GroupTilePackPlacement } from "./groupTilePack";
import { buildRollLayoutPdfBuffer, buildSheetLayoutPdfBuffer, prepareCanvasFaceRaster } from "./rollLayoutPdf";

type Rgb = [number, number, number];
const RED: Rgb = [220, 30, 30];
const GREEN: Rgb = [30, 170, 60];
const BLUE: Rgb = [30, 60, 220];
const YELLOW: Rgb = [235, 205, 30];
const WHITE: Rgb = [255, 255, 255];

/** Four quadrants: red top-left, green top-right, blue bottom-left, yellow bottom-right. */
async function quadrants(w: number, h: number): Promise<Buffer> {
  const raw = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = y < h / 2 ? (x < w / 2 ? RED : GREEN) : x < w / 2 ? BLUE : YELLOW;
      raw.set(c, (y * w + x) * 3);
    }
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

const PX_PER_CM = 20;
const DPI = PX_PER_CM * 2.54;

async function render(pdf: Uint8Array) {
  const { data, info } = await sharp(await pdfArtworkToPng(Buffer.from(pdf), DPI)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (xCm: number, yCm: number): Rgb => {
    const i = (Math.round(yCm * PX_PER_CM) * info.width + Math.round(xCm * PX_PER_CM)) * info.channels;
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  };
  return { at, widthCm: info.width / PX_PER_CM, heightCm: info.height / PX_PER_CM };
}

function near(actual: Rgb, expected: Rgb, label: string) {
  for (let i = 0; i < 3; i++) expect(Math.abs(actual[i]! - expected[i]!), `${label}: ${actual} ≈ ${expected}`).toBeLessThanOrEqual(6);
}

const WRAP = 4;
/** Face 12 × 8 cm → piece 20 × 16 cm; rotated pieces are 16 × 20. */
const FACE = { w: 12, h: 8 };
function placement(tileId: string, xCm: number, yCm: number, rotated = false): GroupTilePackPlacement {
  const w = FACE.w + 2 * WRAP;
  const h = FACE.h + 2 * WRAP;
  return { tileId, label: tileId, xCm, yCm, widthCm: rotated ? h : w, heightCm: rotated ? w : h, rotated };
}

async function roll(
  placements: GroupTilePackPlacement[],
  white: string[],
  asset: { fileName: string; buffer: Buffer },
) {
  const pdf = await buildRollLayoutPdfBuffer({
    printableWidthCm: 50,
    totalAlongCm: 50,
    placements,
    galleryWrapCmByTileId: new Map(placements.filter((p) => !white.includes(p.tileId)).map((p) => [p.tileId, WRAP])),
    whiteEdgeCmByTileId: new Map(white.map((id) => [id, WRAP])),
    getAsset: async (tileId) => ({ tileId, ...asset }),
  });
  return { pdf, ...(await render(pdf)) };
}

/** Colours of a piece's face corners (2 mm inside) and of the margin just outside the face. */
function checkWhitePiece(at: (x: number, y: number) => Rgb, p: GroupTilePackPlacement, corners: [Rgb, Rgb, Rgb, Rgb]) {
  const x0 = p.xCm + WRAP;
  const y0 = p.yCm + WRAP;
  const x1 = p.xCm + p.widthCm - WRAP;
  const y1 = p.yCm + p.heightCm - WRAP;
  const e = 0.2;
  near(at(x0 + e, y0 + e), corners[0], "face top-left");
  near(at(x1 - e, y0 + e), corners[1], "face top-right");
  near(at(x0 + e, y1 - e), corners[2], "face bottom-left");
  near(at(x1 - e, y1 - e), corners[3], "face bottom-right");
  for (const [x, y] of [
    [x0 - e, y0 + 1], [x1 + e, y0 + 1], [x0 + 1, y0 - e], [x0 + 1, y1 + e],
    [p.xCm + 0.3, p.yCm + 0.3], [p.xCm + p.widthCm - 0.3, p.yCm + p.heightCm - 0.3],
  ] as const) {
    near(at(x, y), WHITE, `margin at ${x},${y}`);
  }
}

describe("white canvas edge on the roll PDF", () => {
  it("white and mirrored pieces share a roll, each with its own margin", async () => {
    const file = { fileName: "a.png", buffer: await quadrants(600, 400) };
    const white = placement("w", 1, 1);
    const mirror = placement("m", 25, 1);
    const { at } = await roll([white, mirror], ["w"], file);
    checkWhitePiece(at, white, [RED, GREEN, BLUE, YELLOW]);
    // The mirrored piece: same face, margin filled with the picture.
    near(at(mirror.xCm + WRAP + 0.2, mirror.yCm + WRAP + 0.2), RED, "mirror face");
    near(at(mirror.xCm + 0.3, mirror.yCm + 0.3), RED, "mirror margin top-left");
    near(at(mirror.xCm + mirror.widthCm - 0.3, mirror.yCm + mirror.heightCm - 0.3), YELLOW, "mirror margin bottom-right");
  });

  it("a rotated piece turns the same way as a mirrored one", async () => {
    const file = { fileName: "a.png", buffer: await quadrants(600, 400) };
    const white = placement("w", 1, 1, true);
    const mirror = placement("m", 20, 1, true);
    const { at } = await roll([white, mirror], ["w"], file);
    // Turned counter-clockwise: the right side of the picture is on top.
    checkWhitePiece(at, white, [GREEN, YELLOW, RED, BLUE]);
    const e = WRAP + 0.2;
    near(at(mirror.xCm + e, mirror.yCm + e), GREEN, "mirror top-left");
    near(at(mirror.xCm + mirror.widthCm - e, mirror.yCm + mirror.heightCm - e), BLUE, "mirror bottom-right");
  });

  it("a file already stored in the turned orientation is not turned again", async () => {
    const file = { fileName: "a.png", buffer: await quadrants(400, 600) };
    const white = placement("w", 1, 1, true);
    const { at } = await roll([white], ["w"], file);
    checkWhitePiece(at, white, [RED, GREEN, BLUE, YELLOW]);
  });

  it("applies the EXIF rotation, as the mirror does", async () => {
    // Stored 400×600 with orientation 6 (turn clockwise to view) = a 600×400 picture.
    const stored = await sharp(await quadrants(400, 600)).jpeg({ quality: 100, chromaSubsampling: "4:4:4" }).withMetadata({ orientation: 6 }).toBuffer();
    const file = { fileName: "phone.jpg", buffer: stored };
    const white = placement("w", 1, 1);
    const mirror = placement("m", 25, 1);
    const { at } = await roll([white, mirror], ["w"], file);
    checkWhitePiece(at, white, [BLUE, RED, YELLOW, GREEN]);
    near(at(mirror.xCm + WRAP + 0.2, mirror.yCm + WRAP + 0.2), BLUE, "mirror face top-left");
  });

  it("transparent artwork lies on white", async () => {
    const clear = await sharp({ create: { width: 600, height: 400, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const { kind, buffer } = await prepareCanvasFaceRaster(clear, "logo.png", 12, 8);
    expect(kind).toBe("png");
    const px = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
    expect(px.info.channels).toBe(3);
    expect([px.data[0], px.data[1], px.data[2]]).toEqual(WHITE);
  });

  it("draws a light-grey line inside the outer edge, 0.2 mm, instead of the black one", async () => {
    const file = { fileName: "a.png", buffer: await quadrants(60, 40) };
    const p = placement("w", 1, 1);
    const pdf = await buildRollLayoutPdfBuffer({
      printableWidthCm: 22, totalAlongCm: 18, placements: [p],
      whiteEdgeCmByTileId: new Map([["w", WRAP]]),
      getAsset: async (tileId) => ({ tileId, ...file }),
    });
    // 200 px per cm: the piece starts at px 200, the line is 4 px wide.
    const { data, info } = await sharp(await pdfArtworkToPng(Buffer.from(pdf), 508)).extract({ left: 190, top: 1600, width: 30, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const row = Array.from({ length: info.width }, (_, x) => data[x * info.channels]!);
    expect(row.slice(0, 9).every((v) => v === 255), `outside: ${row}`).toBe(true);
    expect(row[12]!).toBeGreaterThan(180);
    expect(row[12]!).toBeLessThan(200);
    const inked = row.filter((v) => v < 250).length;
    expect(inked).toBeGreaterThanOrEqual(4);
    expect(inked).toBeLessThanOrEqual(6);
    expect(row.slice(16).every((v) => v === 255), `inside: ${row}`).toBe(true);
  });

  it("never enlarges a small file and leaves a plain one byte for byte", async () => {
    const small = await quadrants(60, 40);
    expect((await prepareCanvasFaceRaster(small, "s.png", 120, 80)).buffer).toBe(small);
    // 12 × 8 cm at 300 dpi = 1417 px: a bigger source is capped, proportions kept.
    const big = await prepareCanvasFaceRaster(await quadrants(3000, 2000), "b.png", 12, 8);
    const meta = await sharp(big.buffer).metadata();
    expect([meta.width, meta.height]).toEqual([1417, 945]);
  });

  it("works on the sheet layout too", async () => {
    const buffer = await quadrants(600, 400);
    const white = placement("w", 1, 1);
    const mirror = placement("m", 1, 18);
    const pdf = await buildSheetLayoutPdfBuffer({
      sheetWidthCm: 22, sheetHeightCm: 36, sheets: [[white, mirror]],
      galleryWrapCmByTileId: new Map([["m", WRAP]]),
      whiteEdgeCmByTileId: new Map([["w", WRAP]]),
      getAsset: async (tileId) => ({ tileId, fileName: "a.png", buffer }),
    });
    const { at } = await render(pdf);
    checkWhitePiece(at, white, [RED, GREEN, BLUE, YELLOW]);
    near(at(1.3, 18.3), RED, "mirror margin");
  });
});

describe("PDF artwork on canvas", () => {
  const cm = (v: number) => (v / 2.54) * 72;
  async function pdfArtwork(rotate = 0): Promise<Buffer> {
    const doc = await PDFDocument.create();
    // Seen as 12 × 8 whatever its /Rotate.
    const turned = rotate % 180 !== 0;
    const w = cm(turned ? 8 : 12);
    const h = cm(turned ? 12 : 8);
    const page = doc.addPage([w, h]);
    const c = (v: Rgb) => rgb(v[0] / 255, v[1] / 255, v[2] / 255);
    page.drawRectangle({ x: 0, y: h / 2, width: w / 2, height: h / 2, color: c(RED) });
    page.drawRectangle({ x: w / 2, y: h / 2, width: w / 2, height: h / 2, color: c(GREEN) });
    page.drawRectangle({ x: 0, y: 0, width: w / 2, height: h / 2, color: c(BLUE) });
    page.drawRectangle({ x: w / 2, y: 0, width: w / 2, height: h / 2, color: c(YELLOW) });
    page.setRotation(degrees(rotate));
    return Buffer.from(await doc.save());
  }

  it("white: the page sits inside the face, natural and rotated", async () => {
    const file = { fileName: "a.pdf", buffer: await pdfArtwork() };
    const natural = placement("n", 1, 1);
    const rotated = placement("r", 25, 1, true);
    const { at } = await roll([natural, rotated], ["n", "r"], file);
    checkWhitePiece(at, natural, [RED, GREEN, BLUE, YELLOW]);
    checkWhitePiece(at, rotated, [GREEN, YELLOW, RED, BLUE]);
  });

  it.each([
    [90, [BLUE, RED, YELLOW, GREEN]],
    [180, [YELLOW, BLUE, GREEN, RED]],
    [270, [GREEN, YELLOW, RED, BLUE]],
  ] as [number, [Rgb, Rgb, Rgb, Rgb]][])("white: a page with /Rotate %i is placed as it is seen", async (rotate, corners) => {
    const file = { fileName: "a.pdf", buffer: await pdfArtwork(rotate) };
    const p = placement("n", 1, 1);
    const { at } = await roll([p], ["n"], file);
    checkWhitePiece(at, p, corners);
  });

  it("mirror: the page sits on the face and is mirrored into the wrap, /Rotate honoured", async () => {
    for (const rotate of [0, 90]) {
      const file = { fileName: "a.pdf", buffer: await pdfArtwork(rotate) };
      const p = placement("m", 1, 1);
      const { at } = await roll([p], [], file);
      const x0 = p.xCm + WRAP;
      const y0 = p.yCm + WRAP;
      const x1 = p.xCm + p.widthCm - WRAP;
      const y1 = p.yCm + p.heightCm - WRAP;
      // The face holds the page exactly (not stretched over the wrap)…
      const corners = rotate === 0 ? [RED, GREEN, BLUE, YELLOW] : [BLUE, RED, YELLOW, GREEN];
      near(at(x0 + 0.2, y0 + 0.2), corners[0]!, `face top-left /Rotate ${rotate}`);
      near(at(x1 - 0.2, y0 + 0.2), corners[1]!, `face top-right /Rotate ${rotate}`);
      near(at(x0 + 0.2, y1 - 0.2), corners[2]!, `face bottom-left /Rotate ${rotate}`);
      near(at(x1 - 0.2, y1 - 0.2), corners[3]!, `face bottom-right /Rotate ${rotate}`);
      // …and the wrap mirrors it: just outside each corner, the same colour.
      near(at(x0 - 0.2, y0 - 0.2), corners[0]!, `wrap top-left /Rotate ${rotate}`);
      near(at(x1 + 0.2, y1 + 0.2), corners[3]!, `wrap bottom-right /Rotate ${rotate}`);
    }
  });
});

describe("file lying the other way than the ordered size, tile not rotated", () => {
  // 8 × 12 cm file on a 12 × 8 cm face: a quarter turn counter-clockwise puts
  // its top-right (green) into the top-left; squeezed, red would stay there.
  it.each(["white", "mirror", "plain", "border"])("turns the picture instead of squeezing it: %s", async (mode) => {
    const buffer = await quadrants(160, 240);
    const tile = mode === "plain" ? { ...placement("a", 0, 0), widthCm: 12, heightCm: 8 } : placement("a", 0, 0);
    const margin = new Map([["a", WRAP]]);
    const pdf = await buildRollLayoutPdfBuffer({
      printableWidthCm: 30,
      totalAlongCm: 30,
      placements: [tile],
      ...(mode === "white" ? { whiteEdgeCmByTileId: margin } : {}),
      ...(mode === "mirror" ? { galleryWrapCmByTileId: margin } : {}),
      ...(mode === "border" ? { borderCmByTileId: margin } : {}),
      getAsset: async (tileId) => ({ tileId, fileName: "a.png", buffer }),
    });
    const { at } = await render(pdf);
    const o = mode === "plain" ? 0 : WRAP;
    near(at(o + 1.5, o + 1.5), GREEN, "top-left");
    near(at(o + 10.5, o + 1.5), YELLOW, "top-right");
    near(at(o + 1.5, o + 6.5), RED, "bottom-left");
    near(at(o + 10.5, o + 6.5), BLUE, "bottom-right");
  });
});
