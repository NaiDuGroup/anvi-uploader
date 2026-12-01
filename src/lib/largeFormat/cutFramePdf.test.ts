import { inflateSync } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { analyticContourPath, polygonPath } from "./contourGeometry";
import { traceAlphaContours } from "./contourTrace";
import { prepareCutArtwork } from "./cutFrameArtwork";
import { MM_TO_PT, buildCutFrameCutPdf, buildCutFramePrintPdf, buildCutRollPdf, cutFrameMarkCentresMm } from "./cutFramePdf";
import { planCutFrames, type CutFrameTile } from "./lfCutFrames";

const cut = { shape: "rounded" as const, radiusMm: 3 };

function tiles(n: number): CutFrameTile[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `l::f${i % 3}::${i}`,
    fileId: `f${i % 3}`,
    fileName: `${i + 1}.png`,
    orderLineId: "l",
    orderNumber: 10898,
    lineIndex: 1,
    widthMm: 100,
    heightMm: 35,
  }));
}

/** Inflated content streams only. */
function pdfContent(bytes: Uint8Array): string {
  const full = pdfText(bytes);
  const raw = Buffer.from(bytes).toString("latin1");
  return full.slice(raw.length);
}

/** Raw text of a PDF with every Flate stream inflated. */
function pdfText(bytes: Uint8Array): string {
  const buf = Buffer.from(bytes);
  const latin = buf.toString("latin1");
  let out = latin;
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

function mediaBox(bytes: Uint8Array): string {
  return /\/MediaBox\s*\[([^\]]+)\]/.exec(Buffer.from(bytes).toString("latin1"))![1]!.trim();
}

const artworkSizeMm = () => ({ widthMm: 100, heightMm: 35 });

async function stickerPng(): Promise<Buffer> {
  // 100×35 mm at 100 ppi with a transparent 3 mm margin around an opaque rectangle.
  const w = 394;
  const h = 138;
  const m = 12;
  return sharp({ create: { width: w, height: h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      {
        input: await sharp({ create: { width: w - 2 * m, height: h - 2 * m, channels: 4, background: { r: 200, g: 30, b: 30, alpha: 1 } } })
          .png()
          .toBuffer(),
        left: m,
        top: m,
      },
    ])
    .png()
    .toBuffer();
}

describe("cut frame PDFs", () => {
  const plan = planCutFrames(tiles(75));
  const common = {
    plan,
    frameIndex: 0,
    frameLabel: "10898-3",
    artworkSizeMm,
    cutPath: () => analyticContourPath(100, 35, cut, "cut"),
  };

  it("CUT: only closed red 1 pt strokes — no image, no text, no fill, no other colour", async () => {
    const bytes = await buildCutFrameCutPdf(common);
    const text = pdfText(bytes);
    expect(text).not.toMatch(/\/Subtype\s*\/Image/);
    expect(text).not.toMatch(/\/BaseFont/);
    expect(text).not.toMatch(/\/Type\s*\/Font/);
    expect(text).not.toMatch(/\bBT\b/);
    expect(text).not.toMatch(/\bDo\b/);
    const content = pdfContent(bytes);
    expect(content).not.toMatch(/^(f|F|f\*|B|B\*|b|b\*|sh)$/m);
    expect(text).toContain("0.89 0.024 0.075 RG");
    expect(text).toContain("1 w");
    expect(text).not.toMatch(/\brg\b/);
    expect((text.match(/\nS\n/g) ?? []).length + (text.match(/\nS$/g) ?? []).length).toBeGreaterThanOrEqual(75);
    expect((text.match(/\bh\n/g) ?? []).length).toBe(75);
    // Only one stroke colour.
    expect(new Set(text.match(/[\d.]+ [\d.]+ [\d.]+ RG/g))).toEqual(new Set(["0.89 0.024 0.075 RG"]));
  });

  it("PRINT and CUT share the MediaBox (370 × 1000 mm)", async () => {
    const png = await stickerPng();
    const art = await prepareCutArtwork(png, "1.png", { widthMm: 100, heightMm: 35 }, cut, { needArtwork: true });
    const printBytes = await buildCutFramePrintPdf({ ...common, getArtwork: async () => art.artwork });
    const cutBytes = await buildCutFrameCutPdf(common);
    expect(mediaBox(printBytes)).toBe(mediaBox(cutBytes));
    const [, , w, h] = mediaBox(printBytes).split(/\s+/).map(Number);
    expect(w).toBeCloseTo(370 * MM_TO_PT, 2);
    expect(h).toBeCloseTo(1000 * MM_TO_PT, 2);
  });

  it("PRINT: artwork, marks, frame number, order box + label, no red", async () => {
    const png = await stickerPng();
    const art = await prepareCutArtwork(png, "1.png", { widthMm: 100, heightMm: 35 }, cut, { needArtwork: true });
    expect(art.artwork.kind).toBe("jpeg");
    const bytes = await buildCutFramePrintPdf({ ...common, getArtwork: async () => art.artwork });
    const text = pdfText(bytes);
    // 3 distinct files → 3 image XObjects, 75 draws.
    expect((text.match(/\/Subtype\s*\/Image/g) ?? []).length).toBe(3);
    expect((text.match(/ Do\n/g) ?? []).length).toBe(75);
    expect(text).not.toContain("0.89 0.024 0.075");
    expect(text).toContain("Helvetica-Bold");
    expect(text).toContain("1 1 0 rg");
    expect(text).toContain("0.114 0.114 0.106 rg");
    // Frame number «10898-3» (hex-encoded by pdf-lib) and «#10898».
    expect(text).toContain(Buffer.from("10898-3").toString("hex").toUpperCase());
    expect(text).toContain(Buffer.from("#10898").toString("hex").toUpperCase());
    // No outline unless asked.
    expect(text).not.toContain("0 0 0 RG");
    const withOutline = pdfText(
      await buildCutFramePrintPdf({ ...common, getArtwork: async () => art.artwork, outlinePath: () => analyticContourPath(100, 35, cut, "edge") }),
    );
    expect(withOutline).toContain("0 0 0 RG");
    expect(withOutline).toContain("0.25 w");
  });

  it("marks: 4 centres 10 mm from both edges, squares 9 mm", async () => {
    expect(cutFrameMarkCentresMm(370, 1000)).toEqual([
      { x: 10, y: 10 },
      { x: 360, y: 10 },
      { x: 10, y: 990 },
      { x: 360, y: 990 },
    ]);
    const png = await stickerPng();
    const art = await prepareCutArtwork(png, "1.png", { widthMm: 100, heightMm: 35 }, cut, { needArtwork: true });
    const text = pdfText(await buildCutFramePrintPdf({ ...common, getArtwork: async () => art.artwork }));
    // Bottom-left square spans 5.5 → 14.5 mm; its path starts at the top-left corner (5.5, 14.5 from the bottom).
    const nums = [...text.matchAll(/([\d.]+) ([\d.]+) m\n/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(nums.some(([x, y]) => Math.abs(x! - 5.5 * MM_TO_PT) < 1e-6 && Math.abs(y! - 14.5 * MM_TO_PT) < 1e-6)).toBe(true);
    // Top-right circle: centre (360, 10) mm → right point (362.5, 990 from the bottom).
    expect(nums.some(([x, y]) => Math.abs(x! - 362.5 * MM_TO_PT) < 1e-6 && Math.abs(y! - 990 * MM_TO_PT) < 1e-6)).toBe(true);
  });
});

describe("short last frame + roll PDF", () => {
  // 100 pieces: 75 on frame 1, 25 (9 rows) on a 390 mm frame 2.
  const plan = planCutFrames(tiles(100));
  const common = (frameIndex: number) => ({
    plan,
    frameIndex,
    frameLabel: `10898-${frameIndex + 1}`,
    artworkSizeMm,
    cutPath: () => analyticContourPath(100, 35, cut, "cut"),
  });

  it("PRINT and CUT of the short frame share its own MediaBox (370 × 390 mm); marks at its real corners", async () => {
    expect(plan.frames.map((f) => f.lengthMm)).toEqual([1000, 390]);
    const png = await stickerPng();
    const art = await prepareCutArtwork(png, "1.png", { widthMm: 100, heightMm: 35 }, cut, { needArtwork: true });
    const printBytes = await buildCutFramePrintPdf({ ...common(1), getArtwork: async () => art.artwork });
    const cutBytes = await buildCutFrameCutPdf(common(1));
    expect(mediaBox(printBytes)).toBe(mediaBox(cutBytes));
    const [, , w, h] = mediaBox(printBytes).split(/\s+/).map(Number);
    expect(w).toBeCloseTo(370 * MM_TO_PT, 2);
    expect(h).toBeCloseTo(390 * MM_TO_PT, 2);
    const text = pdfText(printBytes);
    const nums = [...text.matchAll(/([\d.]+) ([\d.]+) m\n/g)].map((m) => [Number(m[1]), Number(m[2])]);
    // Top-right circle centre (360, 10) mm from the top → right point (362.5, 380) from the bottom.
    expect(nums.some(([x, y]) => Math.abs(x! - 362.5 * MM_TO_PT) < 1e-6 && Math.abs(y! - 380 * MM_TO_PT) < 1e-6)).toBe(true);
    // Every cut path inside the short page.
    const cutNums = [...pdfText(cutBytes).matchAll(/([\d.]+) ([\d.]+) [ml]\n/g)].map((m) => Number(m[2]));
    expect(Math.max(...cutNums)).toBeLessThanOrEqual((390 - 20) * MM_TO_PT + 1e-6);
  });

  it("ROLL: frames embedded (not re-rastered), turned 90°, stacked with 10 mm gaps and grey guide lines", async () => {
    const png = await stickerPng();
    const art = await prepareCutArtwork(png, "1.png", { widthMm: 100, heightMm: 35 }, cut, { needArtwork: true });
    const frames = [];
    for (const i of [0, 1]) frames.push({ bytes: await buildCutFramePrintPdf({ ...common(i), getArtwork: async () => art.artwork }) });
    const roll = await buildCutRollPdf(frames);
    const [, , w, h] = mediaBox(roll).split(/\s+/).map(Number);
    // Width = longest frame (1000), length = 2 × 370 + 10.
    expect(w).toBeCloseTo(1000 * MM_TO_PT, 2);
    expect(h).toBeCloseTo(750 * MM_TO_PT, 2);
    const text = pdfText(roll);
    // Same 3 images as each frame PDF, once per frame — no new raster.
    expect((text.match(/\/Subtype\s*\/Image/g) ?? []).length).toBe(6);
    expect((text.match(/\/Subtype\s*\/Form/g) ?? []).length).toBe(2);
    // Guide line: grey 0.25 pt.
    expect(text).toContain("0.6 0.6 0.6 RG");
    expect(text).toContain("0.25 w");
    // 90° CCW: cos ≈ 0, sin = 1.
    expect(text).toMatch(/[\d.e-]+ 1 -1 [\d.e-]+ 0 0 cm/);
    await expect(buildCutRollPdf([])).rejects.toThrow();
  });
});

describe("traced contour", () => {
  it("rect PNG with a transparent margin → rectangle inset by 0.3 mm", async () => {
    const png = await stickerPng();
    const traced = await traceAlphaContours(png, 100, 35, 0.3);
    expect(traced).not.toBeNull();
    const bbox = (pts: { x: number; y: number }[]) => ({
      x0: Math.min(...pts.map((p) => p.x)),
      x1: Math.max(...pts.map((p) => p.x)),
      y0: Math.min(...pts.map((p) => p.y)),
      y1: Math.max(...pts.map((p) => p.y)),
    });
    const mmPerPx = 100 / 394;
    const edge = bbox(traced!.edge);
    expect(edge.x0).toBeCloseTo(12 * mmPerPx, 0);
    expect(edge.x1).toBeCloseTo(100 - 12 * mmPerPx, 0);
    const c = bbox(traced!.cut);
    expect(c.x0 - edge.x0).toBeGreaterThan(0.15);
    expect(c.x0 - edge.x0).toBeLessThan(0.45);
    expect(edge.y1 - c.y1).toBeGreaterThan(0.15);
    expect(edge.y1 - c.y1).toBeLessThan(0.45);
    // RDP: a rectangle stays a handful of points.
    expect(traced!.cut.length).toBeLessThan(40);
    expect(polygonPath(traced!.cut).at(-1)).toEqual({ op: "Z" });
  });

  it("opaque artwork → no trace (rectangle fallback)", async () => {
    const jpg = await sharp({ create: { width: 100, height: 35, channels: 3, background: { r: 1, g: 2, b: 3 } } }).jpeg().toBuffer();
    expect(await traceAlphaContours(jpg, 100, 35, 0.3)).toBeNull();
    const art = await prepareCutArtwork(jpg, "a.jpg", { widthMm: 100, heightMm: 35 }, { shape: "traced" }, { needArtwork: false });
    expect(art.tracedFallback).toBe(true);
    expect(art.cutPath).toEqual(analyticContourPath(100, 35, { shape: "rect" }, "cut"));
  });

  it("artwork stored portrait for a landscape order is turned to match", async () => {
    const png = await sharp(await stickerPng()).rotate(90).png().toBuffer();
    const art = await prepareCutArtwork(png, "p.png", { widthMm: 100, heightMm: 35 }, cut, { needArtwork: true });
    const meta = await sharp(Buffer.from(art.artwork.bytes)).metadata();
    expect(meta.width! > meta.height!).toBe(true);
  });
});
