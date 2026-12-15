import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { clearCutTraceCache, prepareCutArtwork, traceCutFile } from "./artwork";
import { roundedRectPath } from "@/lib/largeFormat/contourGeometry";
import { polygonArea, traceArtworkContours, type TracePoint } from "./trace";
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

  it("a shape with a hole is cut along its outside only; specks are dropped", async () => {
    const ring = await alphaPng(1000, 1000, `<circle cx="500" cy="500" r="300" fill="none" stroke="#000" stroke-width="200"/><rect x="20" y="20" width="8" height="8" fill="#000"/>`);
    const res = await traceArtworkContours(ring, 100, 100, { offsetMm: 0.3 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // One outer loop (no cut around the hole, the 0.8×0.8 mm speck is not cut).
    expect(res.contours.cut).toHaveLength(1);
    expect(res.contours.edge).toHaveLength(1);
    const b = bbox(res.contours.cut);
    expect(b.x0).toBeGreaterThan(9.5);
    expect(b.x1).toBeLessThan(90.5);
    expect(inside({ x: 50, y: 50 }, res.contours.cut[0]!)).toBe(true);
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
