import { describe, expect, it } from "vitest";
import { rectsOverlap, sheetMarkKeepOutRectsMm, type LineMm } from "@/lib/cutContour/marks";
import { cornerTicksMm } from "./cornerTicks";
import { computeStickerSheetLayout } from "./stickerSheet";

const A3 = { widthMm: 297, heightMm: 420 };
/** The line as printed (0.5 pt ≈ 0.18 mm wide). */
const inked = (l: LineMm) => ({ x0: l.x0 - 0.1, y0: l.y0 - 0.1, x1: l.x1 + 0.1, y1: l.y1 + 0.1 });

describe("guillotine ticks of ready sheets", () => {
  it("two short lines outside every corner; a shared gap is not drawn twice", () => {
    const one = cornerTicksMm([{ xMm: 50, yMm: 60, widthMm: 100, heightMm: 80 }], A3, []);
    expect(one).toHaveLength(8);
    expect(one).toContainEqual({ x0: 45.5, y0: 60, x1: 49.5, y1: 60 });
    expect(one).toContainEqual({ x0: 50, y0: 55.5, x1: 50, y1: 59.5 });
    expect(one).toContainEqual({ x0: 150.5, y0: 140, x1: 154.5, y1: 140 });
    const two = cornerTicksMm(
      [
        { xMm: 50, yMm: 60, widthMm: 100, heightMm: 80 },
        { xMm: 50, yMm: 143, widthMm: 100, heightMm: 80 },
      ],
      A3,
      [],
    );
    // 16 minus the two vertical ticks both sheets have in the 3 mm gap (0.5 mm off each).
    expect(two).toHaveLength(14);
    expect(two).toContainEqual({ x0: 50, y0: 140.5, x1: 50, y1: 142.5 });
  });

  it("never on a sheet, a camera mark or the sheet number, never off the page — any size", () => {
    const keepOut = sheetMarkKeepOutRectsMm(A3.widthMm, A3.heightMm);
    for (const [w, h] of [
      [148, 210],
      [145, 210],
      [200, 140],
      [105, 148],
      [70, 100],
      [280, 380],
      [95, 130],
      [286, 409],
    ] as const) {
      const p = computeStickerSheetLayout({ format: "A3+", widthMm: w, heightMm: h, marginMm: 5, gapMm: 3, cut: true, shape: "contour" }).pagePlacements;
      const ticks = cornerTicksMm(p, A3, keepOut);
      if (p.length === 0) continue;
      for (const t of ticks) {
        const name = `${w}×${h} ${JSON.stringify(t)}`;
        expect(Math.hypot(t.x1 - t.x0, t.y1 - t.y0), name).toBeGreaterThanOrEqual(1 - 1e-6);
        expect(Math.min(t.x0, t.y0), name).toBeGreaterThanOrEqual(0);
        expect(t.x1 <= A3.widthMm && t.y1 <= A3.heightMm, name).toBe(true);
        for (const s of p) {
          expect(rectsOverlap(inked(t), { x0: s.xMm, y0: s.yMm, x1: s.xMm + s.widthMm, y1: s.yMm + s.heightMm }), name).toBe(false);
        }
        for (const k of keepOut) expect(rectsOverlap(t, k), name).toBe(false);
      }
      if (w === 148 || w === 145) expect(ticks.length, `${w}`).toBe(14);
    }
  });
});
