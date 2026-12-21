/**
 * PDF artwork on contour-cut frames and sticker sheets (one PRINT builder),
 * checked on rendered pixels: only the trim box goes on the piece, a media box
 * that does not start at 0,0 is not shifted away, a page with /Rotate is placed
 * as it is seen, and a square file is never turned by rounding noise.
 */
import { describe, expect, it } from "vitest";
import { PDFDocument, degrees, rgb } from "pdf-lib";
import sharp from "sharp";
import { isSwapped } from "@/lib/cutContour/artwork";
import { pdfArtworkToPng } from "@/lib/sheetProduct/pdfArtworkToPng";
import { prepareCutArtwork } from "./cutFrameArtwork";
import { buildCutFramePrintPdf } from "./cutFramePdf";
import { planCutFrames, type CutFramePlan, type CutFrameTile } from "./lfCutFrames";

type Rgb = [number, number, number];
const RED: Rgb = [220, 30, 30];
const GREEN: Rgb = [30, 170, 60];
const BLUE: Rgb = [30, 60, 220];
const YELLOW: Rgb = [235, 205, 30];
const MAGENTA: Rgb = [230, 0, 200];

const W = 100;
const H = 35;
const pt = (mm: number) => (mm / 25.4) * 72;
const c = (v: Rgb) => rgb(v[0] / 255, v[1] / 255, v[2] / 255);

/** Quadrants of a W × H mm artwork, drawn at (ox, oy) mm in raw page coordinates. */
function drawQuadrants(page: ReturnType<PDFDocument["addPage"]>, ox: number, oy: number, w = W, h = H) {
  page.drawRectangle({ x: pt(ox), y: pt(oy + h / 2), width: pt(w / 2), height: pt(h / 2), color: c(RED) });
  page.drawRectangle({ x: pt(ox + w / 2), y: pt(oy + h / 2), width: pt(w / 2), height: pt(h / 2), color: c(GREEN) });
  page.drawRectangle({ x: pt(ox), y: pt(oy), width: pt(w / 2), height: pt(h / 2), color: c(BLUE) });
  page.drawRectangle({ x: pt(ox + w / 2), y: pt(oy), width: pt(w / 2), height: pt(h / 2), color: c(YELLOW) });
}

const PX_PER_MM = 4;

/** Build the PRINT pdf of one 100 × 35 mm sticker and sample it in artwork mm (u right, v down). */
async function printed(file: Uint8Array) {
  const tile: CutFrameTile = {
    id: "l::f::0",
    fileId: "f",
    fileName: "a.pdf",
    orderLineId: "l",
    orderNumber: 1,
    lineIndex: 1,
    widthMm: W,
    heightMm: H,
  };
  const plan = planCutFrames([tile]);
  const line = { widthMm: W, heightMm: H } as never;
  const prepared = await prepareCutArtwork(Buffer.from(file), "a.pdf", line, { shape: "rounded", radiusMm: 3 }, { needArtwork: true });
  const bytes = await buildCutFramePrintPdf({
    plan,
    frameIndex: 0,
    frameLabel: "1",
    getArtwork: async () => prepared.artwork,
    artworkSizeMm: () => ({ widthMm: W, heightMm: H }),
  } as never);
  const png = await pdfArtworkToPng(Buffer.from(bytes), PX_PER_MM * 25.4);
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const p = plan.frames[0]!.placements[0]!;
  return (u: number, v: number): Rgb => {
    const [x, y] = p.rotated ? [p.xMm + H - v, p.yMm + u] : [p.xMm + u, p.yMm + v];
    const i = (Math.round(y * PX_PER_MM) * info.width + Math.round(x * PX_PER_MM)) * info.channels;
    return [data[i]!, data[i + 1]!, data[i + 2]!];
  };
}

function near(actual: Rgb, expected: Rgb, label: string) {
  for (let i = 0; i < 3; i++) {
    expect(Math.abs(actual[i]! - expected[i]!), `${label}: ${actual} ≈ ${expected}`).toBeLessThanOrEqual(14);
  }
}

function expectQuadrants(at: (u: number, v: number) => Rgb, label: string) {
  near(at(1, 1), RED, `${label} top-left edge`);
  near(at(W - 1, 1), GREEN, `${label} top-right edge`);
  near(at(1, H - 1), BLUE, `${label} bottom-left edge`);
  near(at(W - 1, H - 1), YELLOW, `${label} bottom-right edge`);
  near(at(W / 2 - 2, H / 4), RED, `${label} left of the middle`);
  near(at(W / 2 + 2, H / 4), GREEN, `${label} right of the middle`);
}

describe("PDF artwork on contour-cut frames / sticker sheets", () => {
  it("only the trim box goes on the piece (bleed stays outside, art not shrunk)", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([pt(W + 10), pt(H + 10)]);
    page.drawRectangle({ x: 0, y: 0, width: pt(W + 10), height: pt(H + 10), color: c(MAGENTA) });
    drawQuadrants(page, 5, 5);
    page.setTrimBox(pt(5), pt(5), pt(W), pt(H));
    expectQuadrants(await printed(await doc.save()), "bleed");
  });

  it("a media box that does not start at 0,0 is not shifted out of the piece", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([pt(300), pt(300)]);
    drawQuadrants(page, 50, 60);
    page.setMediaBox(pt(50), pt(60), pt(W), pt(H));
    expectQuadrants(await printed(await doc.save()), "offset");
  });

  it("a page with /Rotate 90 is placed as it is seen", async () => {
    // Raw 35 × 100 mm, shown turned clockwise = 100 × 35 mm. Draw it so that it is seen as the quadrants.
    const doc = await PDFDocument.create();
    const page = doc.addPage([pt(H), pt(W)]);
    // Seen top-left (red) is the raw page's bottom-left after a clockwise turn, and so on.
    page.drawRectangle({ x: 0, y: 0, width: pt(H / 2), height: pt(W / 2), color: c(RED) });
    page.drawRectangle({ x: 0, y: pt(W / 2), width: pt(H / 2), height: pt(W / 2), color: c(GREEN) });
    page.drawRectangle({ x: pt(H / 2), y: 0, width: pt(H / 2), height: pt(W / 2), color: c(BLUE) });
    page.drawRectangle({ x: pt(H / 2), y: pt(W / 2), width: pt(H / 2), height: pt(W / 2), color: c(YELLOW) });
    page.setRotation(degrees(90));
    const bytes = await doc.save();
    // The file as a viewer shows it really is the quadrants.
    const seen = await sharp(await pdfArtworkToPng(Buffer.from(bytes), 100)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    expect(seen.info.width).toBeGreaterThan(seen.info.height);
    const i = (Math.round(seen.info.height * 0.25) * seen.info.width + Math.round(seen.info.width * 0.25)) * seen.info.channels;
    near([seen.data[i]!, seen.data[i + 1]!, seen.data[i + 2]!], RED, "viewer top-left");
    expectQuadrants(await printed(bytes), "/Rotate 90");
  });
});

describe("isSwapped", () => {
  it("never turns a square file, whatever the order (no rounding-noise ties)", () => {
    for (const [w, h] of [[60, 40], [40, 60], [90, 50], [50, 90], [70, 33]]) {
      expect(isSwapped(1000, 1000, w!, h!)).toBe(false);
    }
  });

  it("still turns a file that lies the other way", () => {
    expect(isSwapped(400, 600, 60, 40)).toBe(true);
    expect(isSwapped(600, 400, 60, 40)).toBe(false);
  });
});

/**
 * A file that lies the other way than the ordered size (100 × 35 mm seen, ordered 35 × 100,
 * staff typed the size the other way): turned a quarter counter-clockwise into the ordered
 * size; a slot the layout turned draws that clockwise, so the two turns cancel and it
 * prints on its slot as it is seen — never upside down.
 */
describe("a file lying the other way than the ordered size", () => {
  const ORDER = { widthMm: H, heightMm: W }; // 35 × 100 standing

  async function lyingFiles(): Promise<Array<{ name: string; bytes: Buffer }>> {
    // PNG 100 × 35 mm as seen.
    const k = 4;
    const half = (v: Rgb) => ({ create: { width: (W / 2) * k, height: (H / 2) * k, channels: 3 as const, background: { r: v[0], g: v[1], b: v[2] } } });
    const tiles = await Promise.all([RED, GREEN, BLUE, YELLOW].map((v) => sharp(half(v)).png().toBuffer()));
    const png = await sharp({ create: { width: W * k, height: H * k, channels: 3, background: { r: 255, g: 255, b: 255 } } })
      .composite([
        { input: tiles[0]!, left: 0, top: 0 },
        { input: tiles[1]!, left: (W / 2) * k, top: 0 },
        { input: tiles[2]!, left: 0, top: (H / 2) * k },
        { input: tiles[3]!, left: (W / 2) * k, top: (H / 2) * k },
      ])
      .png()
      .toBuffer();
    // PDF page 100 × 35 mm.
    const flat = await PDFDocument.create();
    drawQuadrants(flat.addPage([pt(W), pt(H)]), 0, 0);
    // PDF stored 35 × 100 with /Rotate 90: seen 100 × 35 (as in the test above).
    const turned = await PDFDocument.create();
    const page = turned.addPage([pt(H), pt(W)]);
    page.drawRectangle({ x: 0, y: 0, width: pt(H / 2), height: pt(W / 2), color: c(RED) });
    page.drawRectangle({ x: 0, y: pt(W / 2), width: pt(H / 2), height: pt(W / 2), color: c(GREEN) });
    page.drawRectangle({ x: pt(H / 2), y: 0, width: pt(H / 2), height: pt(W / 2), color: c(BLUE) });
    page.drawRectangle({ x: pt(H / 2), y: pt(W / 2), width: pt(H / 2), height: pt(W / 2), color: c(YELLOW) });
    page.setRotation(degrees(90));
    return [
      { name: "a.png", bytes: png },
      { name: "a.pdf", bytes: Buffer.from(await flat.save()) },
      { name: "r.pdf", bytes: Buffer.from(await turned.save()) },
    ];
  }

  /** PRINT pdf of one piece of the ordered size at (10, 10) mm; sampler in page mm. */
  async function printedOn(file: { name: string; bytes: Buffer }, rotated: boolean) {
    const placement = { tileId: "t", fileId: "f", orderLineId: "l", orderNumber: 1, xMm: 10, yMm: 10, widthMm: rotated ? W : H, heightMm: rotated ? H : W, rotated };
    const plan: CutFramePlan = { frameWidthMm: 130, frameLengthMm: 130, keepOutMm: 0, gapMm: 0, unplacedTileIds: [], frames: [{ index: 0, lengthMm: 130, placements: [placement], groups: [], fileIds: ["f"] }] };
    const prepared = await prepareCutArtwork(file.bytes, file.name, ORDER, { shape: "rounded", radiusMm: 3 }, { needArtwork: true });
    const bytes = await buildCutFramePrintPdf({ plan, frameIndex: 0, frameLabel: "", marks: false, getArtwork: async () => prepared.artwork, artworkSizeMm: () => ORDER } as never);
    const { data, info } = await sharp(await pdfArtworkToPng(Buffer.from(bytes), PX_PER_MM * 25.4)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    return (x: number, y: number): Rgb => {
      const i = (Math.round((10 + y) * PX_PER_MM) * info.width + Math.round((10 + x) * PX_PER_MM)) * info.channels;
      return [data[i]!, data[i + 1]!, data[i + 2]!];
    };
  }

  it("is judged swapped", () => {
    expect(isSwapped(1000, 350, ORDER.widthMm, ORDER.heightMm)).toBe(true);
  });

  it("on a slot the layout turned it prints upright, as it is seen (PNG, PDF, PDF with /Rotate)", async () => {
    for (const file of await lyingFiles()) {
      const at = await printedOn(file, true); // slot 100 wide × 35 tall
      near(at(3, 3), RED, `${file.name} top-left`);
      near(at(W - 3, 3), GREEN, `${file.name} top-right`);
      near(at(3, H - 3), BLUE, `${file.name} bottom-left`);
      near(at(W - 3, H - 3), YELLOW, `${file.name} bottom-right`);
    }
  });

  it("on an upright slot it is a pure quarter turn (counter-clockwise: its top on the slot's left)", async () => {
    for (const file of await lyingFiles()) {
      const at = await printedOn(file, false); // slot 35 wide × 100 tall
      near(at(3, 3), GREEN, `${file.name} top-left`);
      near(at(H - 3, 3), YELLOW, `${file.name} top-right`);
      near(at(3, W - 3), RED, `${file.name} bottom-left`);
      near(at(H - 3, W - 3), BLUE, `${file.name} bottom-right`);
    }
  });
});
