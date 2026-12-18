import { PDFDocument, rgb } from "pdf-lib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { colourDistance, detectEdgeFlatColour, rgbHex, sideEdgeVerdict, type EdgeFlatResult, type Rgb } from "./edgeFlatColour";

/** Business card 90 × 50 + 2 mm bleed at 300 DPI (11.811 px/mm). */
const PX_PER_MM = 300 / 25.4;
const BIZ = { trim: { widthCm: 9, heightCm: 5 }, bleedCm: 0.2 };
const W = Math.round(94 * PX_PER_MM);
const H = Math.round(54 * PX_PER_MM);
const mm = (v: number): number => Math.round(v * PX_PER_MM);

type Overlay = { left: number; top: number; width: number; height: number; colour: { r: number; g: number; b: number } };

function card(
  background: { r: number; g: number; b: number },
  overlays: Overlay[] = [],
  size: { width: number; height: number } = { width: W, height: H },
): sharp.Sharp {
  return sharp({ create: { width: size.width, height: size.height, channels: 3, background } }).composite(
    overlays.map((o) => ({
      input: { create: { width: o.width, height: o.height, channels: 3, background: o.colour } },
      left: o.left,
      top: o.top,
    })),
  );
}

const DARK_BLUE = { r: 20, g: 40, b: 110 };
const WHITE = { r: 255, g: 255, b: 255 };
const BLACK = { r: 0, g: 0, b: 0 };

/** Deterministic noise (xorshift). */
function noise(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 10_000) / 10_000;
  };
}

function rawImage(width: number, height: number, pixel: (x: number, y: number) => [number, number, number]): sharp.Sharp {
  const data = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      const i = (y * width + x) * 3;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } });
}

describe("detectEdgeFlatColour", { timeout: 30_000 }, () => {
  it("flat dark blue JPEG (with bleed) → flat, median colour", async () => {
    const buf = await card(DARK_BLUE, [{ left: mm(20), top: mm(15), width: mm(50), height: mm(20), colour: WHITE }]).jpeg({ quality: 85 }).toBuffer();
    const r = await detectEdgeFlatColour(buf, BIZ);
    expect(r.flat).toBe(true);
    expect(r.hasBleed).toBe(true);
    expect(colourDistance(r.colour!, [20, 40, 110])).toBeLessThanOrEqual(3);
  });

  it("white PNG with a logo in the middle → flat white", async () => {
    const buf = await card(WHITE, [{ left: mm(30), top: mm(15), width: mm(30), height: mm(20), colour: BLACK }]).png().toBuffer();
    const r = await detectEdgeFlatColour(buf, BIZ);
    expect(r).toMatchObject({ flat: true, colour: [255, 255, 255] });
  });

  it("near-white with JPEG noise → still flat", async () => {
    const rnd = noise(7);
    const buf = await rawImage(W, H, () => {
      const n = Math.round((rnd() - 0.5) * 14);
      return [246 + n, 244 + n, 240 + Math.round((rnd() - 0.5) * 10)];
    })
      .jpeg({ quality: 70 })
      .toBuffer();
    const r = await detectEdgeFlatColour(buf, BIZ);
    expect(r.flat).toBe(true);
    expect(colourDistance(r.colour!, [246, 244, 240])).toBeLessThanOrEqual(4);
  });

  it("horizontal gradient → not flat", async () => {
    const buf = await rawImage(W, H, (x) => {
      const t = x / W;
      return [Math.round(30 + 180 * t), 80, Math.round(200 - 100 * t)];
    })
      .png()
      .toBuffer();
    const r = await detectEdgeFlatColour(buf, BIZ);
    expect(r.flat).toBe(false);
    expect(r.colour).not.toBeNull();
  });

  it("a gentle gradient (20 levels across the card) → not flat", async () => {
    const buf = await rawImage(W, H, (x) => {
      const v = Math.round(200 + (20 * x) / W);
      return [v, v, v];
    })
      .jpeg({ quality: 90 })
      .toBuffer();
    expect((await detectEdgeFlatColour(buf, BIZ)).flat).toBe(false);
  });

  it("photo to the edge → not flat", async () => {
    const rnd = noise(42);
    // Blotchy «photo»: coarse random blocks, blurred.
    const cells = 24;
    const grid = Array.from({ length: cells * cells }, () => [rnd() * 255, rnd() * 255, rnd() * 255]);
    const buf = await rawImage(W, H, (x, y) => {
      const c = grid[Math.min(cells - 1, Math.floor((y / H) * cells)) * cells + Math.min(cells - 1, Math.floor((x / W) * cells))]!;
      return [Math.round(c[0]!), Math.round(c[1]!), Math.round(c[2]!)];
    })
      .blur(8)
      .jpeg({ quality: 85 })
      .toBuffer();
    expect((await detectEdgeFlatColour(buf, BIZ)).flat).toBe(false);
  });

  it("thin frame 1.5 mm inside the cut → not flat", async () => {
    // Frame 0.5 mm wide, 1.5 mm inside the trim (bleed 2 mm): at 3.5 mm from the file edge.
    const o = mm(3.5);
    const t = mm(0.5);
    const buf = await card(WHITE, [
      { left: o, top: o, width: W - 2 * o, height: t, colour: BLACK },
      { left: o, top: H - o - t, width: W - 2 * o, height: t, colour: BLACK },
      { left: o, top: o, width: t, height: H - 2 * o, colour: BLACK },
      { left: W - o - t, top: o, width: t, height: H - 2 * o, colour: BLACK },
    ])
      .png()
      .toBuffer();
    const r = await detectEdgeFlatColour(buf, BIZ);
    expect(r.flat).toBe(false);
    expect(r.reason).toBe("edge_varies");
  });

  it("1 px white hairline round a dark blue card → flat (export seam ignored)", async () => {
    const buf = await card(WHITE, [{ left: 1, top: 1, width: W - 2, height: H - 2, colour: DARK_BLUE }]).png().toBuffer();
    const r = await detectEdgeFlatColour(buf, BIZ);
    expect(r.flat).toBe(true);
    expect(colourDistance(r.colour!, [20, 40, 110])).toBeLessThanOrEqual(2);
  });

  it("text-like marks within 3 mm of the cut → not flat", async () => {
    // A line of «letters» 1.8 mm high, 1.2 mm inside the bottom trim line (bleed 2 mm).
    const glyphs: Overlay[] = [];
    for (let i = 0; i < 18; i++) {
      glyphs.push({ left: mm(25 + i * 2.2), top: H - mm(2 + 1.2 + 1.8), width: mm(1.2), height: mm(1.8), colour: BLACK });
    }
    const buf = await card(WHITE, glyphs).png().toBuffer();
    const r = await detectEdgeFlatColour(buf, BIZ);
    expect(r.flat).toBe(false);
    expect(r.edge).toBe("bottom");
  });

  it("text 6 mm inside the cut does not count", async () => {
    const glyphs: Overlay[] = [];
    for (let i = 0; i < 18; i++) {
      glyphs.push({ left: mm(25 + i * 2.2), top: H - mm(2 + 6 + 1.8), width: mm(1.2), height: mm(1.8), colour: BLACK });
    }
    const buf = await card(WHITE, glyphs).png().toBuffer();
    expect((await detectEdgeFlatColour(buf, BIZ)).flat).toBe(true);
  });

  it("each edge flat but two colours (top half red, bottom half blue) → not flat", async () => {
    const buf = await card({ r: 200, g: 20, b: 20 }, [{ left: 0, top: Math.round(H / 2), width: W, height: H - Math.round(H / 2), colour: DARK_BLUE }])
      .png()
      .toBuffer();
    expect((await detectEdgeFlatColour(buf, BIZ)).flat).toBe(false);
  });

  it("trim-size file (90 × 50, no bleed) → flat, hasBleed false", async () => {
    const size = { width: Math.round(90 * PX_PER_MM), height: Math.round(50 * PX_PER_MM) };
    const buf = await card(DARK_BLUE, [], size).png().toBuffer();
    const r = await detectEdgeFlatColour(buf, BIZ);
    expect(r).toMatchObject({ flat: true, hasBleed: false });
  });

  it("PDF artwork with a flat background → flat", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([(94 * 72) / 25.4, (54 * 72) / 25.4]);
    page.drawRectangle({ x: 0, y: 0, width: page.getWidth(), height: page.getHeight(), color: rgb(0.9, 0.1, 0.3) });
    page.drawRectangle({ x: 60, y: 40, width: 100, height: 40, color: rgb(1, 1, 1) });
    const r = await detectEdgeFlatColour(Buffer.from(await doc.save()), BIZ);
    expect(r.flat).toBe(true);
    expect(colourDistance(r.colour!, [230, 26, 77])).toBeLessThanOrEqual(3);
  });

  it("garbage bytes → unreadable, not flat", async () => {
    const r = await detectEdgeFlatColour(Buffer.from("not an image"), BIZ);
    expect(r).toMatchObject({ flat: false, reason: "unreadable", colour: null });
  });
});

describe("sideEdgeVerdict", () => {
  const flat = (c: Rgb): EdgeFlatResult => ({ flat: true, colour: c, reason: null, hasBleed: true });
  it("all flat and alike → flat", () => {
    expect(sideEdgeVerdict([flat([10, 10, 10]), flat([14, 12, 10])]).flat).toBe(true);
  });
  it("two flat designs in different colours → designs_differ", () => {
    expect(sideEdgeVerdict([flat([10, 10, 10]), flat([200, 10, 10])])).toMatchObject({ flat: false, reason: "designs_differ" });
  });
  it("one design not flat → not flat, band colour of the first", () => {
    const r = sideEdgeVerdict([flat([1, 2, 3]), { flat: false, colour: [9, 9, 9], reason: "edge_varies", hasBleed: true }]);
    expect(r).toMatchObject({ flat: false, colour: [1, 2, 3], reason: "edge_varies" });
  });
  it("rgbHex", () => {
    expect(rgbHex([20, 40, 110])).toBe("#14286e");
  });
});
