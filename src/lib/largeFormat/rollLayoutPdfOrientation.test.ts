/**
 * The roll PDF places every file as people see it: phone photos with any EXIF
 * orientation (mirrored ones too), PDF pages with /Rotate, PDFs with a bleed
 * (only the trim box goes on the piece), PDFs whose media box does not start
 * at 0,0 — in the browser builder (pass-through) and the server one (sharp).
 * Checked on rendered pixels against the file as a viewer shows it.
 */
import { describe, expect, it } from "vitest";
import { PDFDocument, degrees, rgb } from "pdf-lib";
import sharp from "sharp";
import { pdfArtworkToPng } from "@/lib/sheetProduct/pdfArtworkToPng";
import type { GroupTilePackPlacement } from "./groupTilePack";
import { buildRollLayoutPdfBuffer as buildInBrowser } from "./rollLayoutPdfCore";
import { buildRollLayoutPdfBuffer as buildOnServer } from "./rollLayoutPdf";
import { layoutArtworkFits } from "./lfArtworkFit";

type Rgb = [number, number, number];
const RED: Rgb = [220, 30, 30];
const GREEN: Rgb = [30, 170, 60];
const BLUE: Rgb = [30, 60, 220];
const YELLOW: Rgb = [235, 205, 30];
const MAGENTA: Rgb = [230, 0, 200];

/** Four quadrants (red, green / blue, yellow), w × h px. */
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

/** Colour sampler of a PNG (or a rendered PDF) by fractions of its size. */
async function sampler(png: Buffer) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return {
    width: info.width,
    height: info.height,
    at: (fx: number, fy: number): Rgb => {
      const x = Math.min(info.width - 1, Math.round(fx * info.width));
      const y = Math.min(info.height - 1, Math.round(fy * info.height));
      const i = (y * info.width + x) * info.channels;
      return [data[i]!, data[i + 1]!, data[i + 2]!];
    },
  };
}

function near(actual: Rgb, expected: Rgb, label: string, tol = 14) {
  for (let i = 0; i < 3; i++) {
    expect(Math.abs(actual[i]! - expected[i]!), `${label}: ${actual} ≈ ${expected}`).toBeLessThanOrEqual(tol);
  }
}

const SPOTS: [number, number][] = [
  [0.1, 0.1], [0.4, 0.1], [0.6, 0.1], [0.9, 0.1],
  [0.1, 0.4], [0.9, 0.4], [0.1, 0.6], [0.9, 0.6],
  [0.1, 0.9], [0.4, 0.9], [0.6, 0.9], [0.9, 0.9],
];

type Build = typeof buildInBrowser;

/** Place the file alone on a tile of `wCm × hCm` and sample the tile. */
async function placed(build: Build, file: { fileName: string; buffer: Buffer }, wCm: number, hCm: number, rotated = false) {
  const t: GroupTilePackPlacement = { tileId: "a", label: "a", xCm: 1, yCm: 1, widthCm: wCm, heightCm: hCm, rotated };
  const pdf = await build({
    printableWidthCm: wCm + 2,
    totalAlongCm: hCm + 2,
    placements: [t],
    getAsset: async (tileId) => ({ tileId, ...file }),
  });
  const page = await sampler(await pdfArtworkToPng(Buffer.from(pdf), PX_PER_CM * 2.54));
  return (fx: number, fy: number) => page.at((1 + fx * wCm) / (wCm + 2), (1 + fy * hCm) / (hCm + 2));
}

const BUILDERS: [string, Build][] = [
  ["browser", buildInBrowser],
  ["server", buildOnServer],
];

describe("phone photos: every EXIF orientation is placed as it is seen", () => {
  it.each(BUILDERS.flatMap(([name, build]) => [1, 2, 3, 4, 5, 6, 7, 8].map((o) => [name, o, build] as const)))(
    "%s, orientation %i",
    async (_name, orientation, build) => {
      // Stored 300 × 200 px; seen 300 × 200 (1–4) or 200 × 300 (5–8).
      const stored = await sharp(await quadrants(300, 200))
        .jpeg({ quality: 100, chromaSubsampling: "4:4:4" })
        .withMetadata({ orientation })
        .toBuffer();
      const seen = await sampler(await sharp(stored).rotate().png().toBuffer());
      const wCm = seen.width / 20;
      const hCm = seen.height / 20;
      const at = await placed(build, { fileName: "phone.jpg", buffer: stored }, wCm, hCm);
      for (const [fx, fy] of SPOTS) near(at(fx, fy), seen.at(fx, fy), `o${orientation} @${fx},${fy}`);
    },
  );
});

describe("PNG with an EXIF orientation (eXIf chunk)", () => {
  it.each(BUILDERS.flatMap(([name, build]) => [3, 6, 8].map((o) => [name, o, build] as const)))(
    "%s, orientation %i: placed as it is seen, as the planner reads it",
    async (_name, orientation, build) => {
      const stored = await sharp(await quadrants(300, 200)).withMetadata({ orientation }).png().toBuffer();
      expect((await sharp(stored).metadata()).orientation).toBe(orientation);
      const seen = await sampler(await sharp(stored).rotate().png().toBuffer());
      const at = await placed(build, { fileName: "screen.png", buffer: stored }, seen.width / 20, seen.height / 20);
      for (const [fx, fy] of SPOTS) near(at(fx, fy), seen.at(fx, fy), `png o${orientation} @${fx},${fy}`);
    },
  );
});

describe("copies of one file", () => {
  it.each(BUILDERS)("%s: ten copies put the picture in the PDF once", async (_name, build) => {
    const buffer = await quadrants(300, 200);
    const placements: GroupTilePackPlacement[] = Array.from({ length: 10 }, (_, i) => ({
      tileId: `t${i}`, label: `t${i}`, xCm: 1 + (i % 5) * 16, yCm: 1 + Math.floor(i / 5) * 11, widthCm: 15, heightCm: 10, rotated: false,
    }));
    const pdf = await build({
      printableWidthCm: 82,
      totalAlongCm: 24,
      placements,
      getAsset: async (tileId) => ({ tileId, fileName: "a.png", buffer }),
    });
    const images = Buffer.from(pdf).toString("latin1").match(/\/Subtype\s*\/Image/g) ?? [];
    expect(images).toHaveLength(1);
  });
});

describe("PDF pages", () => {
  const pt = (cm: number) => (cm / 2.54) * 72;
  const c = (v: Rgb) => rgb(v[0] / 255, v[1] / 255, v[2] / 255);

  /** 12 × 8 cm page of quadrants (raw page coordinates), optionally with /Rotate. */
  async function quadrantPage(rotate: number): Promise<Buffer> {
    const doc = await PDFDocument.create();
    const w = pt(12);
    const h = pt(8);
    const page = doc.addPage([w, h]);
    page.drawRectangle({ x: 0, y: h / 2, width: w / 2, height: h / 2, color: c(RED) });
    page.drawRectangle({ x: w / 2, y: h / 2, width: w / 2, height: h / 2, color: c(GREEN) });
    page.drawRectangle({ x: 0, y: 0, width: w / 2, height: h / 2, color: c(BLUE) });
    page.drawRectangle({ x: w / 2, y: 0, width: w / 2, height: h / 2, color: c(YELLOW) });
    page.setRotation(degrees(rotate));
    return Buffer.from(await doc.save());
  }

  it.each(BUILDERS.flatMap(([name, build]) => [0, 90, 180, 270].map((r) => [name, r, build] as const)))(
    "%s: /Rotate %i is placed as it is seen",
    async (_name, rotate, build) => {
      const file = await quadrantPage(rotate);
      const seen = await sampler(await pdfArtworkToPng(file, PX_PER_CM * 2.54));
      const turned = rotate % 180 !== 0;
      const at = await placed(build, { fileName: "a.pdf", buffer: file }, turned ? 8 : 12, turned ? 12 : 8);
      for (const [fx, fy] of SPOTS) near(at(fx, fy), seen.at(fx, fy), `/Rotate ${rotate} @${fx},${fy}`);
    },
  );

  it.each(BUILDERS)("%s: only the trim box goes on the piece (bleed and marks stay outside)", async (_name, build) => {
    // 12 × 8 trim, 1 cm of magenta bleed / marks around it in the media box.
    const doc = await PDFDocument.create();
    const page = doc.addPage([pt(14), pt(10)]);
    page.drawRectangle({ x: 0, y: 0, width: pt(14), height: pt(10), color: c(MAGENTA) });
    page.drawRectangle({ x: pt(1), y: pt(5), width: pt(6), height: pt(4), color: c(RED) });
    page.drawRectangle({ x: pt(7), y: pt(5), width: pt(6), height: pt(4), color: c(GREEN) });
    page.drawRectangle({ x: pt(1), y: pt(1), width: pt(6), height: pt(4), color: c(BLUE) });
    page.drawRectangle({ x: pt(7), y: pt(1), width: pt(6), height: pt(4), color: c(YELLOW) });
    page.setTrimBox(pt(1), pt(1), pt(12), pt(8));
    const at = await placed(build, { fileName: "bleed.pdf", buffer: Buffer.from(await doc.save()) }, 12, 8);
    near(at(0.01, 0.02), RED, "top-left edge");
    near(at(0.99, 0.02), GREEN, "top-right edge");
    near(at(0.01, 0.98), BLUE, "bottom-left edge");
    near(at(0.99, 0.98), YELLOW, "bottom-right edge");
    // Not shrunk: the quadrant line is still in the middle.
    near(at(0.47, 0.25), RED, "left of the middle");
    near(at(0.53, 0.25), GREEN, "right of the middle");
  });

  it.each(BUILDERS)("%s: a media box that does not start at 0,0 is not shifted out of the piece", async (_name, build) => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([pt(30), pt(30)]);
    page.drawRectangle({ x: pt(5), y: pt(9), width: pt(6), height: pt(4), color: c(RED) });
    page.drawRectangle({ x: pt(11), y: pt(9), width: pt(6), height: pt(4), color: c(GREEN) });
    page.drawRectangle({ x: pt(5), y: pt(5), width: pt(6), height: pt(4), color: c(BLUE) });
    page.drawRectangle({ x: pt(11), y: pt(5), width: pt(6), height: pt(4), color: c(YELLOW) });
    page.setMediaBox(pt(5), pt(5), pt(12), pt(8));
    const at = await placed(build, { fileName: "cropped.pdf", buffer: Buffer.from(await doc.save()) }, 12, 8);
    for (const [fx, fy, want] of [
      [0.25, 0.25, RED], [0.75, 0.25, GREEN], [0.25, 0.75, BLUE], [0.75, 0.75, YELLOW],
    ] as const) {
      near(at(fx, fy), want, `@${fx},${fy}`);
    }
  });
});

describe("the planner's prediction matches the PDF", () => {
  it.each(BUILDERS)("%s: a nearly square phone photo with EXIF 6 is turned (or not) exactly as predicted", async (_name, build) => {
    // Seen 300 × 315 px (stored 315 × 300, orientation 6) on a 30 × 40 tile.
    const stored = await sharp(await quadrants(315, 300))
      .jpeg({ quality: 100, chromaSubsampling: "4:4:4" })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const seenPng = await sharp(stored).rotate().png().toBuffer();
    const seen = await sampler(seenPng);
    const fits = layoutArtworkFits({
      placements: [{ tileId: "a", widthCm: 30, heightCm: 40, rotated: false }],
      tiles: new Map([["a", { borderCm: 0, galleryWrapCm: 0 }]]),
      fileIdByTileId: new Map([["a", "f"]]),
      // File facts store the size as seen.
      metaByFileId: new Map([["f", { sizeBytes: 1, pixelWidth: seen.width, pixelHeight: seen.height, dpi: null, widthMm: null, heightMm: null, pageCount: null, metaStatus: "ok" }]]),
    });
    expect(fits.byTileId.get("a")?.turned).toBe(false);
    const at = await placed(build, { fileName: "phone.jpg", buffer: stored }, 30, 40);
    // Not turned: the picture is seen upright, stretched over the tile.
    for (const [fx, fy] of SPOTS) near(at(fx, fy), seen.at(fx, fy), `@${fx},${fy}`);
  });
});
