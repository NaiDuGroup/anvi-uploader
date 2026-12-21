import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { traceArtworkContours, traceCacheKey } from "./artwork";
import { cutPreviewCacheKey } from "./previewServer";
import { polygonArea, type TracePoint } from "./trace";

const PX = 10;
/** `w × h` mm at 10 px/mm, shapes in millimetres on a transparent page. */
const sheet = (w: number, h: number, body: string): Promise<Buffer> =>
  sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w * PX}" height="${h * PX}" viewBox="0 0 ${w} ${h}">${body}</svg>`))
    .png()
    .toBuffer();

async function cuts(png: Buffer, w: number, h: number, separate = true): Promise<TracePoint[][]> {
  const r = await traceArtworkContours(png, w, h, { offsetMm: 0.3, ...(separate ? { separate } : {}) });
  if (!r.ok) throw new Error(r.reason);
  return r.contours.cut;
}

function inside(p: TracePoint, poly: readonly TracePoint[]): boolean {
  let r = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) r = !r;
  }
  return r;
}

/** Smallest distance between two different loops (vertex to edge, both ways). */
function minLoopDistance(loops: readonly (readonly TracePoint[])[]): number {
  let min = Number.POSITIVE_INFINITY;
  loops.forEach((l, i) =>
    loops.forEach((m, j) => {
      if (i === j) return;
      for (const p of l) {
        m.forEach((a, k) => {
          const b = m[(k + 1) % m.length]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
          min = Math.min(min, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
        });
      }
    }),
  );
  return min;
}

const box = (l: readonly TracePoint[]) => {
  const x = l.map((p) => p.x);
  const y = l.map((p) => p.y);
  return { x0: Math.min(...x), y0: Math.min(...y), x1: Math.max(...x), y1: Math.max(...y) };
};

describe("«Каждую наклейку отдельно»: a ready sheet", { timeout: 60_000 }, () => {
  it("prod #12029.2: 12 stickers on an A5 page → 12 closed cuts, none within 0.1 mm of another", async () => {
    const png = await readFile(path.join(__dirname, "__fixtures__/ready-sheet-12029-alpha.png"));
    for (const [w, h] of [
      [148, 210],
      [145, 210],
    ] as const) {
      const loops = await cuts(png, w, h);
      expect(loops, `${w}×${h}`).toHaveLength(12);
      expect(minLoopDistance(loops)).toBeGreaterThan(0.1);
      // A 3 × 4 grid of real stickers, each 37–55 mm.
      for (const b of loops.map(box)) {
        expect(b.x1 - b.x0).toBeGreaterThan(35);
        expect(b.y1 - b.y0).toBeGreaterThan(35);
        expect(Math.max(b.x1 - b.x0, b.y1 - b.y0)).toBeLessThan(56);
      }
    }
  });

  it("two stickers 0.77 mm apart (and 0.2 mm): two cuts, where «По форме» joins them", async () => {
    for (const gap of [0.77, 0.2]) {
      const png = await sheet(100, 50, `<rect x="5" y="5" width="40" height="40"/><rect x="${45 + gap}" y="5" width="40" height="40"/>`);
      expect(await cuts(png, 100, 50, false), `shape ${gap}`).toHaveLength(1);
      const loops = await cuts(png, 100, 50);
      expect(loops, `each ${gap}`).toHaveLength(2);
      // Both cuts stay inside their own sticker (0.3 mm): never touch.
      expect(minLoopDistance(loops)).toBeGreaterThan(gap + 0.35);
      for (const l of loops) expect(Math.abs(polygonArea(l))).toBeGreaterThan(39 * 39);
    }
  });

  it("a small dot, heart or thin line near a sticker is cut together with it, in white around it", async () => {
    const png = await sheet(
      80,
      70,
      `<rect x="5" y="5" width="40" height="40"/><circle cx="47.6" cy="12" r="1"/><circle cx="49.5" cy="35" r="3"/><rect x="15" y="47" width="16" height="0.8"/>`,
    );
    const loops = await cuts(png, 80, 70);
    expect(loops).toHaveLength(1);
    const l = loops[0]!;
    // The dots are inside whole, with ~0.5 mm of white outside them.
    for (const p of [
      { x: 48.9, y: 12 },
      { x: 52.8, y: 35 },
      { x: 23, y: 48.1 },
    ]) {
      expect(inside(p, l), JSON.stringify(p)).toBe(true);
    }
    expect(inside({ x: 49.6, y: 12 }, l)).toBe(false);
    // The rest of the sticker keeps its own edge (0.3 mm inside).
    expect(box(l).x0).toBeCloseTo(5.3, 1);
    expect(inside({ x: 47, y: 24 }, l)).toBe(false);
    // Farther than 2.5 mm: on its own, as today.
    const far = await sheet(80, 70, `<rect x="5" y="5" width="40" height="40"/><circle cx="52" cy="12" r="3"/>`);
    expect(await cuts(far, 80, 70)).toHaveLength(2);
  });

  it("a dot between two stickers joins the nearer one and never glues them together", async () => {
    const png = await sheet(100, 50, `<rect x="5" y="5" width="40" height="40"/><circle cx="46.6" cy="25" r="0.8"/><rect x="48.4" y="5" width="40" height="40"/>`);
    const loops = await cuts(png, 100, 50);
    expect(loops).toHaveLength(2);
    expect(minLoopDistance(loops)).toBeGreaterThan(0.1);
    const left = loops.find((l) => box(l).x0 < 10)!;
    const right = loops.find((l) => box(l).x0 > 10)!;
    // The gaps are 0.8 mm to the left and 1 mm to the right.
    expect(inside({ x: 46.6, y: 25 }, left)).toBe(true);
    expect(inside({ x: 46.6, y: 25 }, right)).toBe(false);
  });

  it("white borders of thin parts next to each other keep apart", async () => {
    // Two stickers with 0.5 mm whiskers running 0.5 mm from each other.
    const png = await sheet(
      110,
      40,
      `<rect x="5" y="5" width="30" height="30"/><rect x="35" y="19" width="25" height="0.5"/><rect x="65" y="5" width="30" height="30"/><rect x="42" y="20" width="23" height="0.5"/>`,
    );
    const loops = await cuts(png, 110, 40);
    expect(loops).toHaveLength(2);
    expect(minLoopDistance(loops)).toBeGreaterThan(0.1);
  });

  it("a part inside a hole stays on its sticker; an interlocked neighbour is cut on its own", async () => {
    const ring = await sheet(60, 60, `<path fill-rule="evenodd" d="M5 5h50v50h-50z M15 15h30v30h-30z"/><rect x="22" y="22" width="16" height="16"/>`);
    expect(await cuts(ring, 60, 60)).toHaveLength(1);
    const hook = await sheet(60, 50, `<path d="M5 5h40v8h-30v20h30v8h-40z"/><rect x="18" y="16" width="30" height="14"/>`);
    const loops = await cuts(hook, 60, 50);
    expect(loops).toHaveLength(2);
    expect(minLoopDistance(loops)).toBeGreaterThan(2);
  });

  it("small stickers with no big one near keep the «По форме» rule", async () => {
    const png = await sheet(60, 20, [0, 1, 2, 3].map((i) => `<circle cx="${8 + i * 11}" cy="10" r="4.5"/>`).join(""));
    expect(await cuts(png, 60, 20)).toEqual(await cuts(png, 60, 20, false));
  });

  it("the mode is part of the trace and preview cache keys", () => {
    const buf = new Uint8Array([1, 2, 3]);
    expect(traceCacheKey(buf, 148, 210, 0.3, undefined, true)).not.toBe(traceCacheKey(buf, 148, 210, 0.3));
    const key = (t: Parameters<typeof cutPreviewCacheKey>[3]) => cutPreviewCacheKey("uploads/a.png", 148, 210, t);
    const keys = [key(null), key({ offsetMm: 0.3 }), key({ offsetMm: 0.3, separate: true }), key({ offsetMm: -2, mergeGapMm: 12 })];
    expect(new Set(keys).size).toBe(4);
  });
});
