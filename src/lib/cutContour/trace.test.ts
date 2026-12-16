import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { clearCutTraceCache, prepareCutArtwork, traceArtworkContours, traceCutFile } from "./artwork";
import { roundedRectPath } from "@/lib/largeFormat/contourGeometry";
import { CUT_THIN_HALO_MM, CUT_VISIBLE_ALPHA, polygonArea, type TracePoint } from "./trace";
import { alphaPng, ribbonBannerPng } from "./testShapes";

const bbox = (loops: TracePoint[][]) => {
  const pts = loops.flat();
  return {
    x0: Math.min(...pts.map((p) => p.x)),
    x1: Math.max(...pts.map((p) => p.x)),
    y0: Math.min(...pts.map((p) => p.y)),
    y1: Math.max(...pts.map((p) => p.y)),
  };
};

function inside(pt: TracePoint, poly: readonly TracePoint[]): boolean {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}

describe("cut by shape: tracer", () => {
  it("ribbon banner 90×20 mm: one loop following the banner, not its rectangle", async () => {
    const png = await ribbonBannerPng();
    const res = await traceArtworkContours(png, 90, 20, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.contours.cut).toHaveLength(1);
    // Sharp tail tips are rounded quietly: no «тонкие места» note.
    expect(res.contours.thinPartsWidened).toBe(false);
    const cut = res.contours.cut[0]!;
    const area = Math.abs(polygonArea(cut));
    // Much less than the 90×20 rectangle (the corners and notches are transparent).
    expect(area).toBeLessThan(90 * 20 * 0.85);
    expect(area).toBeGreaterThan(90 * 20 * 0.4);
    // The tail notch (x ≈ 5.9 mm × 90/1063… at the middle height) is outside the cut.
    expect(inside({ x: (40 / 1063) * 90, y: (150 / 236) * 20 }, cut)).toBe(false);
    // The band centre is inside.
    expect(inside({ x: 45, y: 9 }, cut)).toBe(true);
    // The top-left corner of the rectangle is outside.
    expect(inside({ x: 1, y: 1 }, cut)).toBe(false);
  });

  it("two islands far apart → two cut loops; closer than 1 mm → one", async () => {
    // 100×50 mm at 10 px/mm.
    const far = await alphaPng(1000, 500, `<rect x="50" y="50" width="350" height="400" fill="#000"/><rect x="600" y="50" width="350" height="400" fill="#000"/>`);
    const a = await traceArtworkContours(far, 100, 50, { offsetMm: 0.3 });
    expect(a.ok && a.contours.cut.length).toBe(2);
    // 0.6 mm apart (6 px) → joined.
    const near = await alphaPng(1000, 500, `<rect x="50" y="50" width="447" height="400" fill="#000"/><rect x="503" y="50" width="447" height="400" fill="#000"/>`);
    const b = await traceArtworkContours(near, 100, 50, { offsetMm: 0.3 });
    expect(b.ok && b.contours.cut.length).toBe(1);
  });

  it("a shape with a hole is cut along its outside only; a visible speck is kept, an invisible one dropped", async () => {
    const ring = await alphaPng(
      1000,
      1000,
      `<circle cx="500" cy="500" r="300" fill="none" stroke="#000" stroke-width="200"/><rect x="20" y="20" width="8" height="8" fill="#000"/><rect x="960" y="960" width="1" height="1" fill="#000" fill-opacity="0.15"/>`,
    );
    const res = await traceArtworkContours(ring, 100, 100, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // The ring: one outer loop (no cut around the hole). The 0.8×0.8 mm speck is printed ink:
    // its own loop with a white border (≥ 1 mm). The 0.1 mm 15 % dot is not.
    expect(res.contours.cut).toHaveLength(2);
    const [ringLoop, speck] = [...res.contours.cut].sort((a, b) => Math.abs(polygonArea(b)) - Math.abs(polygonArea(a)));
    const b = bbox([ringLoop!]);
    expect(b.x0).toBeGreaterThan(9.5);
    expect(b.x1).toBeLessThan(90.5);
    expect(inside({ x: 50, y: 50 }, ringLoop!)).toBe(true);
    expect(inside({ x: 2.4, y: 2.4 }, speck!)).toBe(true);
    const sb = bbox([speck!]);
    expect(sb.x1 - sb.x0).toBeGreaterThanOrEqual(1.5);
    expect(res.contours.thinPartsWidened).toBe(true);
  });

  it("negative offset = outward white border", async () => {
    const png = await alphaPng(1000, 500, `<rect x="100" y="100" width="800" height="300" fill="#000"/>`);
    const inward = await traceArtworkContours(png, 100, 50, { offsetMm: 0.3 });
    const outward = await traceArtworkContours(png, 100, 50, { offsetMm: -2 });
    expect(inward.ok && outward.ok).toBe(true);
    if (!inward.ok || !outward.ok) return;
    const bi = bbox(inward.contours.cut);
    const bo = bbox(outward.contours.cut);
    expect(bi.x0).toBeGreaterThan(10);
    expect(bo.x0).toBeCloseTo(8, 0);
    expect(bo.x1).toBeCloseTo(92, 0);
    expect(bo.y0).toBeCloseTo(8, 0);
  });

  it("opaque PNG / JPEG / PDF → fallback to the analytic shape, flagged", async () => {
    const opaque = await sharp({ create: { width: 200, height: 100, channels: 4, background: { r: 9, g: 9, b: 9, alpha: 1 } } }).png().toBuffer();
    expect(await traceArtworkContours(opaque, 100, 50, { offsetMm: 0.3 })).toEqual({ ok: false, reason: "opaque" });
    const jpeg = await sharp({ create: { width: 200, height: 100, channels: 3, background: { r: 9, g: 9, b: 9 } } }).jpeg().toBuffer();
    // One colour all over: keying would remove everything → the line's shape, flagged.
    expect(await traceCutFile(jpeg, "a.jpg", { widthMm: 100, heightMm: 50 }, 0.3)).toEqual({ ok: false, reason: "no_alpha" });
    const analytic = roundedRectPath(0.3, 0.3, 99.7, 49.7, 5);
    const art = await prepareCutArtwork(
      jpeg,
      "a.jpg",
      { widthMm: 100, heightMm: 50 },
      { analyticCut: analytic, analyticEdge: analytic, trace: { offsetMm: 0.3 } },
      { needArtwork: false },
    );
    expect(art.tracedFallback).toBe(true);
    expect(art.fallbackReason).toBe("no_alpha");
    expect(art.cutPath).toBe(analytic);
    const pdf = Buffer.from("%PDF-1.4\n%fake\n");
    expect(await traceCutFile(pdf, "a.pdf", { widthMm: 100, heightMm: 50 }, 0.3)).toEqual({ ok: false, reason: "vector" });
  });

  it("caches a trace per file bytes, size and offset", async () => {
    clearCutTraceCache();
    const png = await ribbonBannerPng(532, 118);
    const t0 = performance.now();
    const a = await traceCutFile(png, "r.png", { widthMm: 90, heightMm: 20 }, 0.3);
    const t1 = performance.now();
    const b = await traceCutFile(png, "r.png", { widthMm: 90, heightMm: 20 }, 0.3);
    const t2 = performance.now();
    expect(b).toBe(a);
    expect(t2 - t1).toBeLessThan(t1 - t0);
    const c = await traceCutFile(png, "r.png", { widthMm: 90, heightMm: 20 }, -1);
    expect(c).not.toBe(a);
  });
});

/** Extent of the loop along a vertical (or horizontal) line through `at` (mm). */
function crossSpan(loop: readonly TracePoint[], at: number, axis: "x" | "y" = "x"): number {
  const hits: number[] = [];
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i]!;
    const b = loop[j]!;
    const [a0, a1, b0, b1] = axis === "x" ? [a.x, a.y, b.x, b.y] : [a.y, a.x, b.y, b.x];
    if (a0 > at !== b0 > at) hits.push(a1 + ((at - a0) * (b1 - a1)) / (b0 - a0));
  }
  return hits.length >= 2 ? Math.max(...hits) - Math.min(...hits) : 0;
}

describe("cut by shape: thin parts are never sliced or dropped (≥ 1 mm cut)", () => {
  // 50×50 mm at 20 px/mm.
  const PX = 20;
  for (const w of [0.5, 0.8, 1.0, 1.2]) {
    it(`a lone ${w} mm bar → its own cut ≥ 1 mm wide around the whole bar`, async () => {
      const png = await alphaPng(50 * PX, 50 * PX, `<rect x="${5 * PX}" y="${25 * PX}" width="${40 * PX}" height="${w * PX}" fill="#000"/>`);
      const res = await traceArtworkContours(png, 50, 50, { offsetMm: 0.3 });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.contours.cut).toHaveLength(1);
      const loop = res.contours.cut[0]!;
      expect(loop.length).toBeGreaterThanOrEqual(3);
      expect(Math.abs(polygonArea(loop))).toBeGreaterThan(40 * w);
      for (const x of [6, 15, 25, 35, 44]) expect(crossSpan(loop, x), `x=${x}`).toBeGreaterThanOrEqual(1);
      // The whole bar (ends included) is inside the cut.
      for (const x of [5.1, 25, 44.9]) expect(inside({ x, y: 25 + w / 2 }, loop)).toBe(true);
      expect(res.contours.thinPartsWidened).toBe(true);
    });
  }

  it("0.5 / 0.65 / 0.7 mm hairlines are not dropped", async () => {
    const body = [0.5, 0.65, 0.7]
      .map((w, i) => `<rect x="${5 * PX}" y="${(10 + i * 10) * PX}" width="${40 * PX}" height="${w * PX}" fill="#000"/>`)
      .join("");
    const res = await traceArtworkContours(await alphaPng(50 * PX, 50 * PX, body), 50, 50, { offsetMm: 0.3 });
    expect(res.ok && res.contours.cut.length).toBe(3);
  });

  it("a 0.8 mm neck between two discs: one piece, the neck cut ≥ 1 mm wide", async () => {
    const png = await alphaPng(
      50 * PX,
      50 * PX,
      `<circle cx="${15 * PX}" cy="${25 * PX}" r="${10 * PX}" fill="#c00"/><rect x="${15 * PX}" y="${24.6 * PX}" width="${33 * PX}" height="${0.8 * PX}" fill="#000"/><circle cx="${45 * PX}" cy="${25 * PX}" r="${3 * PX}" fill="#c00"/>`,
    );
    const res = await traceArtworkContours(png, 50, 50, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.contours.cut).toHaveLength(1);
    const loop = res.contours.cut[0]!;
    expect(inside({ x: 32, y: 25 }, loop)).toBe(true);
    expect(crossSpan(loop, 32)).toBeGreaterThanOrEqual(1);
    expect(res.contours.thinPartsWidened).toBe(true);
  });

  it("a plain wide shape keeps the exact 0.3 mm inset and is not flagged", async () => {
    const png = await alphaPng(50 * PX, 50 * PX, `<rect x="${10 * PX}" y="${10 * PX}" width="${30 * PX}" height="${20 * PX}" fill="#000"/>`);
    const res = await traceArtworkContours(png, 50, 50, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.contours.thinPartsWidened).toBe(false);
    const b = bbox(res.contours.cut);
    expect(b.x0).toBeCloseTo(10.3, 1);
    expect(b.x1).toBeCloseTo(39.7, 1);
    // 20 − 2 × 0.3, within the 0.1 mm simplification.
    expect(Math.abs(crossSpan(res.contours.cut[0]!, 25) - 19.4)).toBeLessThan(0.15);
  });
});

describe("cut by shape: the visible edge (shadows, glows)", () => {
  const PX = 20;
  it(`alpha threshold ≈ 10 % (${CUT_VISIBLE_ALPHA}/255)`, () => {
    expect(CUT_VISIBLE_ALPHA / 255).toBeGreaterThan(0.09);
    expect(CUT_VISIBLE_ALPHA / 255).toBeLessThan(0.11);
  });

  it("a 60 % drop shadow is inside the cut (was cut through)", async () => {
    const png = await alphaPng(
      50 * PX,
      50 * PX,
      `<rect x="${13 * PX}" y="${13 * PX}" width="${30 * PX}" height="${30 * PX}" fill="#000" fill-opacity="0.6"/><rect x="${10 * PX}" y="${10 * PX}" width="${30 * PX}" height="${30 * PX}" fill="#c00"/>`,
    );
    const res = await traceArtworkContours(png, 50, 50, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.contours.cut).toHaveLength(1);
    const b = bbox(res.contours.cut);
    expect(b.x1).toBeCloseTo(42.7, 1);
    expect(b.y1).toBeCloseTo(42.7, 1);
  });

  it("a 30 % glow around a shape is inside the cut (was dropped)", async () => {
    const png = await alphaPng(
      50 * PX,
      50 * PX,
      `<circle cx="${25 * PX}" cy="${25 * PX}" r="${15 * PX}" fill="#fc0" fill-opacity="0.3"/><circle cx="${25 * PX}" cy="${25 * PX}" r="${10 * PX}" fill="#c00"/>`,
    );
    const res = await traceArtworkContours(png, 50, 50, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const b = bbox(res.contours.cut);
    expect(b.x1 - b.x0).toBeCloseTo(29.4, 0);
  });

  it("antialiasing moves a hard edge by < 0.1 mm", async () => {
    // A 20.05 mm square at 20 px/mm: its right / bottom edge is a half-covered pixel.
    const png = await alphaPng(50 * PX, 50 * PX, `<rect x="${10 * PX}" y="${10 * PX}" width="${20.05 * PX}" height="${20.05 * PX}" fill="#000"/>`);
    const res = await traceArtworkContours(png, 50, 50, { offsetMm: 0 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const b = bbox(res.contours.edge);
    expect(Math.abs(b.x0 - 10)).toBeLessThan(0.1);
    expect(Math.abs(b.x1 - 30.05)).toBeLessThan(0.1);
  });
});

describe("cut by shape: opaque white background keyed out", () => {
  const PX = 12;
  const logoSvg = (bg: string, inset = 0) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${60 * PX}" height="${40 * PX}">` +
    `<rect x="${inset}" y="${inset}" width="${60 * PX - 2 * inset}" height="${40 * PX - 2 * inset}" fill="${bg}"/>` +
    `<ellipse cx="${30 * PX}" cy="${20 * PX}" rx="${22 * PX}" ry="${14 * PX}" fill="#1d4ed8"/>` +
    // White text inside: an inner white, not background.
    `<rect x="${24 * PX}" y="${17 * PX}" width="${12 * PX}" height="${6 * PX}" fill="#fff"/></svg>`;

  it("white-background JPEG → traced by its shape, flagged backgroundRemoved; inner white stays", async () => {
    const jpeg = await sharp(Buffer.from(logoSvg("#ffffff"))).flatten({ background: "#fff" }).jpeg({ quality: 80 }).toBuffer();
    clearCutTraceCache();
    const res = await traceCutFile(jpeg, "logo.jpg", { widthMm: 60, heightMm: 40 }, 0.3);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.contours.backgroundRemoved).toBe(true);
    expect(res.contours.cut).toHaveLength(1);
    const area = Math.abs(polygonArea(res.contours.cut[0]!));
    // Ellipse 22×14 inset 0.3: π·21.7·13.7 ≈ 934 mm² (the rectangle would be 2400).
    expect(area).toBeGreaterThan(880);
    expect(area).toBeLessThan(990);
    expect(inside({ x: 30, y: 20 }, res.contours.cut[0]!)).toBe(true);
    expect(inside({ x: 2, y: 2 }, res.contours.cut[0]!)).toBe(false);
  });

  it("white art on a PNG with a 1 px transparent border → keyed too (was a silent rectangle)", async () => {
    const png = await sharp(Buffer.from(logoSvg("#ffffff", 1))).png().toBuffer();
    const res = await traceArtworkContours(png, 60, 40, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.contours.backgroundRemoved).toBe(true);
    expect(Math.abs(polygonArea(res.contours.cut[0]!))).toBeLessThan(1000);
  });

  it("a coloured background is never keyed (only near-white)", async () => {
    const png = await sharp(Buffer.from(logoSvg("#f5e6c8"))).jpeg({ quality: 90 }).toBuffer();
    expect(await traceArtworkContours(png, 60, 40, { offsetMm: 0.3 })).toEqual({ ok: false, reason: "no_alpha" });
  });

  it("full-bleed solid blue 50×33 PNG keeps its rectangle (fallback, colour not removed)", async () => {
    const blue = await sharp({ create: { width: 591, height: 390, channels: 4, background: { r: 29, g: 78, b: 216, alpha: 1 } } }).png().toBuffer();
    expect(await traceArtworkContours(blue, 50, 33, { offsetMm: 0.3 })).toEqual({ ok: false, reason: "opaque" });
  });

  it("full-bleed coloured design with a 1 px transparent border keeps its rectangle", async () => {
    const design = await sharp(Buffer.from(logoSvg("#16a34a"))).png().toBuffer();
    const framed = await sharp(design).extend({ top: 1, bottom: 1, left: 1, right: 1, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    expect(await traceArtworkContours(framed, 50, 33, { offsetMm: 0.3 })).toEqual({ ok: false, reason: "opaque" });
  });

  it("a photo (no uniform border) falls back to the line's shape, flagged; ≈ full rectangle never counts as traced", async () => {
    const noise = Buffer.alloc(300 * 200 * 3);
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) % 251;
    const photo = await sharp(noise, { raw: { width: 300, height: 200, channels: 3 } }).jpeg().toBuffer();
    expect(await traceArtworkContours(photo, 60, 40, { offsetMm: 0.3 })).toEqual({ ok: false, reason: "no_alpha" });
    // The same photo with a 1 px transparent border: alpha gives the whole rectangle → fallback, not «traced».
    const framed = await sharp(photo).extend({ top: 1, bottom: 1, left: 1, right: 1, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
    expect(await traceArtworkContours(framed, 60, 40, { offsetMm: 0.3 })).toEqual({ ok: false, reason: "opaque" });
  });
});

describe("cut by shape: file types", () => {
  it("WebP (with alpha) traces like PNG; unknown bytes → Russian unsupported error", async () => {
    const webp = await sharp(await ribbonBannerPng()).webp({ lossless: true }).toBuffer();
    const res = await traceCutFile(webp, "ribbon.webp", { widthMm: 90, heightMm: 20 }, 0.3);
    expect(res.ok && res.contours.cut.length).toBe(1);
    await expect(traceCutFile(Buffer.from("hello"), "a.cdr", { widthMm: 90, heightMm: 20 }, 0.3)).rejects.toThrow(/не читается как картинка/);
  });

  it("prepareCutArtwork reports stretched art (> 3 % off the ordered size)", async () => {
    const png = await ribbonBannerPng(1063, 236);
    const shape = { analyticCut: roundedRectPath(0, 0, 90, 20, 0), analyticEdge: roundedRectPath(0, 0, 90, 20, 0), trace: null };
    expect((await prepareCutArtwork(png, "r.png", { widthMm: 90, heightMm: 20 }, shape, { needArtwork: false })).aspectMismatch).toBe(false);
    expect((await prepareCutArtwork(png, "r.png", { widthMm: 90, heightMm: 30 }, shape, { needArtwork: false })).aspectMismatch).toBe(true);
  });
});

/** Farthest any point of the cut lies outside the art (alpha ≥ visible), in mm. */
async function maxOutsideArtMm(png: Buffer, widthMm: number, loops: TracePoint[][]): Promise<number> {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H } = info;
  const pxPerMm = W / widthMm;
  const art = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && data[(y * W + x) * 4 + 3]! >= CUT_VISIBLE_ALPHA;
  const r = Math.ceil(0.5 * pxPerMm) + 2;
  let worst = 0;
  for (const loop of loops) {
    for (let k = 0; k < loop.length; k++) {
      const a = loop[k]!;
      const b = loop[(k + 1) % loop.length]!;
      const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * pxPerMm * 2) + 1;
      for (let s = 0; s < n; s++) {
        // Pixel centres at (i + 0.5) / pxPerMm mm.
        const x = (a.x + ((b.x - a.x) * s) / n) * pxPerMm - 0.5;
        const y = (a.y + ((b.y - a.y) * s) / n) * pxPerMm - 0.5;
        let best = Number.POSITIVE_INFINITY;
        for (let yy = Math.floor(y) - r; yy <= Math.ceil(y) + r; yy++) {
          for (let xx = Math.floor(x) - r; xx <= Math.ceil(x) + r; xx++) {
            if (art(xx, yy)) best = Math.min(best, Math.hypot(xx - x, yy - y));
          }
        }
        // A pixel covers ±0.5 px around its centre.
        worst = Math.max(worst, Math.max(0, best - 0.5) / pxPerMm);
      }
    }
  }
  return worst;
}

describe("cut by shape: the thin-parts note", () => {
  it("not for sharp corners (a 5-point star); a 0.6 mm × 3 mm stub on a square is trimmed, not flagged", async () => {
    const PX = 20;
    const star = Array.from({ length: 10 }, (_, i) => {
      const r = i % 2 ? 10 : 20; // tips ≈ 53°: under 1 mm wide for only ~1 mm
      const a = (Math.PI / 5) * i - Math.PI / 2;
      return `${(25 + r * Math.cos(a)) * PX},${(25 + r * Math.sin(a)) * PX}`;
    }).join(" ");
    const s = await traceArtworkContours(await alphaPng(50 * PX, 50 * PX, `<polygon points="${star}" fill="#000"/>`), 50, 50, { offsetMm: 0.3 });
    expect(s.ok && s.contours.thinPartsWidened).toBe(false);
    const stub = await alphaPng(
      50 * PX,
      50 * PX,
      `<rect x="${10 * PX}" y="${10 * PX}" width="${20 * PX}" height="${20 * PX}" fill="#000"/><rect x="${30 * PX}" y="${19.7 * PX}" width="${3 * PX}" height="${0.6 * PX}" fill="#000"/>`,
    );
    const t = await traceArtworkContours(stub, 50, 50, { offsetMm: 0.3 });
    expect(t.ok).toBe(true);
    if (!t.ok) return;
    // Attached at one place: a protrusion, trimmed (a white flap outside the art would be worse).
    expect(t.contours.thinPartsWidened).toBe(false);
    expect(t.contours.cut).toHaveLength(1);
    expect(bbox(t.contours.cut).x1).toBeLessThan(30);
  });
});

describe("cut by shape: tips attached to the shape are trimmed, never hooked outward", () => {
  it("real ribbon #11669.5 (90×20 mm): the cut stays inside the art at the sharp tips, no note", async () => {
    // Alpha of the client's PNG (rebuilt from the print file), 1063×236.
    const png = await readFile(path.join(__dirname, "__fixtures__/ribbon-11669-5-alpha.png"));
    const res = await traceArtworkContours(png, 90, 20, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.contours.cut).toHaveLength(1);
    expect(res.contours.thinPartsWidened).toBe(false);
    // Was 0.56 mm (a hook of white film at both upper tips).
    expect(await maxOutsideArtMm(png, 90, res.contours.cut)).toBeLessThanOrEqual(0.1);
  });

  it("an 8-point star with 18° spikes: trimmed inside the art, one loop, no note", async () => {
    const PX = 20;
    const star = Array.from({ length: 16 }, (_, i) => {
      const r = i % 2 ? 6 : 20; // tip ≈ 18° (< 28°): under 1 mm wide for ~3 mm
      const a = (Math.PI / 8) * i - Math.PI / 2;
      return `${(25 + r * Math.cos(a)) * PX},${(25 + r * Math.sin(a)) * PX}`;
    }).join(" ");
    const png = await alphaPng(50 * PX, 50 * PX, `<polygon points="${star}" fill="#000"/>`);
    const res = await traceArtworkContours(png, 50, 50, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.contours.cut).toHaveLength(1);
    expect(res.contours.thinPartsWidened).toBe(false);
    expect(await maxOutsideArtMm(png, 50, res.contours.cut)).toBeLessThanOrEqual(0.1);
    // Still a star: the cut reaches well into the spikes (not a disc of the core).
    const b = bbox(res.contours.cut);
    expect(b.y0).toBeLessThan(25 - 14);
  });

  it("a long attached stroke (0.6 × 6 mm) is a design element: widened with the note, not trimmed", async () => {
    const PX = 20;
    const png = await alphaPng(
      50 * PX,
      50 * PX,
      `<rect x="${10 * PX}" y="${10 * PX}" width="${20 * PX}" height="${20 * PX}" fill="#000"/><rect x="${30 * PX}" y="${19.7 * PX}" width="${6 * PX}" height="${0.6 * PX}" fill="#000"/>`,
    );
    const res = await traceArtworkContours(png, 50, 50, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.contours.thinPartsWidened).toBe(true);
    expect(res.contours.cut).toHaveLength(1);
    expect(inside({ x: 35.9, y: 20 }, res.contours.cut[0]!)).toBe(true);
    expect(crossSpan(res.contours.cut[0]!, 34)).toBeGreaterThanOrEqual(1);
  });

  for (const wMm of [0.9, 1.2]) {
    it(`a ${wMm} × 6 mm attached stroke (inset cut would be < 1 mm): widened, ≥ 1 mm everywhere, within the border`, async () => {
      const PX = 20;
      const png = await alphaPng(
        50 * PX,
        50 * PX,
        `<rect x="${10 * PX}" y="${10 * PX}" width="${20 * PX}" height="${20 * PX}" fill="#000"/><rect x="${30 * PX}" y="${(20 - wMm / 2) * PX}" width="${6 * PX}" height="${wMm * PX}" fill="#000"/>`,
      );
      const res = await traceArtworkContours(png, 50, 50, { offsetMm: 0.3 });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      expect(res.contours.thinPartsWidened).toBe(true);
      expect(res.contours.cut).toHaveLength(1);
      const loop = res.contours.cut[0]!;
      for (const x of [30.5, 31, 32, 33, 34, 35, 35.9]) expect(crossSpan(loop, x), `x=${x}`).toBeGreaterThanOrEqual(1);
      expect(inside({ x: 35.9, y: 20 }, loop)).toBe(true);
      expect(await maxOutsideArtMm(png, 50, res.contours.cut)).toBeLessThanOrEqual(CUT_THIN_HALO_MM + 0.1);
    });
  }

  it("a thin neck still gets its white border (outside the art)", async () => {
    const PX = 20;
    const neck = await alphaPng(
      50 * PX,
      50 * PX,
      `<circle cx="${15 * PX}" cy="${25 * PX}" r="${10 * PX}" fill="#000"/><rect x="${15 * PX}" y="${24.6 * PX}" width="${33 * PX}" height="${0.8 * PX}" fill="#000"/><circle cx="${45 * PX}" cy="${25 * PX}" r="${3 * PX}" fill="#000"/>`,
    );
    const n = await traceArtworkContours(neck, 50, 50, { offsetMm: 0.3 });
    expect(n.ok && (await maxOutsideArtMm(neck, 50, n.contours.cut))).toBeGreaterThan(0.2);
  });
});
