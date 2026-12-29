import { describe, expect, it } from "vitest";
import { cleanAlphaInPlace, inspectAlpha } from "./cleanAlpha";
import { findPrintProblems } from "./printProblems";

const W = 300;
const H = 200;
type Dot = [r: number, g: number, b: number, a: number];
const GOLD = [246, 190, 80] as const;
const RED = [206, 70, 49] as const;

/** The later layer wins where it is more opaque. */
function paint(...layers: ((x: number, y: number) => Dot)[]): Uint8Array {
  const px = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      for (const layer of layers) {
        const dot = layer(x, y);
        if (dot[3] > px[i + 3]) px.set(dot, i);
      }
    }
  }
  return px;
}
const clamp = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 255);
/** Rectangle with a two-dot smoothed edge. */
const bar = (x0: number, y0: number, x1: number, y1: number, c: readonly number[] = GOLD) => (x: number, y: number): Dot => {
  const d = Math.max(x0 - x, x - x1, y0 - y, y - y1);
  return [c[0], c[1], c[2], clamp(1 - d / 2)];
};
/** Soft blob, `peak` in the middle, gone at the radii. */
const blob = (cx: number, cy: number, rx: number, ry: number, peak: number, c: readonly number[] = RED) => (x: number, y: number): Dot => {
  const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
  return [c[0], c[1], c[2], Math.round(Math.max(0, 1 - d * d) * peak)];
};
const letters = [bar(100, 60, 112, 140), bar(124, 60, 136, 140), bar(100, 138, 136, 144)];
const alphaAt = (px: Uint8Array, x: number, y: number): number => px[(y * W + x) * 4 + 3];
const clean = (px: Uint8Array, strength: "weak" | "normal" | "strong" = "normal"): Uint8Array => {
  const copy = px.slice();
  cleanAlphaInPlace(copy, W, H, { strength });
  return copy;
};
/** Dots printed when nothing is judged a ghost. */
const plain = (px: Uint8Array): number => {
  const copy = px.slice();
  cleanAlphaInPlace(copy, W, H, { report: { ...inspectAlpha(px, W, H), ghosts: false } });
  return solid(copy);
};
const solid = (px: Uint8Array): number => px.filter((a, i) => i % 4 === 3 && a === 255).length;

describe("ghosts and print problems", () => {
  it("removes a coloured streak between two letters, also where it touches them", () => {
    const art = paint(...letters);
    const px = paint(...letters, blob(118, 112, 5, 34, 190));
    expect(alphaAt(px, 118, 112)).toBeGreaterThan(128);
    expect(inspectAlpha(px, W, H).ghosts).toBe(true);
    for (const strength of ["normal", "strong"] as const) {
      const out = clean(px, strength);
      for (let y = 80; y < 134; y++) expect(alphaAt(out, 118, y)).toBe(0);
      // The letters stay, give or take the dots where the streak ran into them.
      expect(Math.abs(solid(out) - solid(clean(art, strength)))).toBeLessThan(40);
    }
    expect(alphaAt(clean(px, "weak"), 118, 112)).toBe(255);
    const found = findPrintProblems(px, W, H);
    expect(found).toMatchObject({ level: "fixable", artworkGrows: false });
    expect(found.boxes).toHaveLength(1);
    expect(found.boxes[0]).toMatchObject({ kind: "removed", stray: false });
  });

  it("finds a stray soft bit at the very top and says that the artwork grows", () => {
    const px = paint(...letters, blob(200, 6, 7, 5, 120, GOLD));
    expect(alphaAt(clean(px), 200, 6)).toBe(0);
    const found = findPrintProblems(px, W, H);
    expect(found).toMatchObject({ level: "fixable", artworkGrows: true });
    expect(found.boxes[0]).toMatchObject({ kind: "removed", stray: true });
    expect(found.boxes[0].y).toBeLessThan(6);
  });

  it("keeps hairlines, tapering tips and small text, and stays silent", () => {
    const hairline = (x: number, y: number): Dot => {
      // Two thirds of a dot wide and slanted: its opacity goes up and down along the way.
      const d = Math.abs(y - 30 - x * 0.13);
      return [...GOLD, x > 20 && x < 280 ? clamp(0.67 - Math.max(0, d - 0.2)) : 0] as Dot;
    };
    const taper = (x: number, y: number): Dot => {
      const half = ((x - 140) / 100) * 4;
      return [...GOLD, x < 140 || x > 240 ? 0 : clamp(half - Math.abs(y - 100) + 0.5)] as Dot;
    };
    const smallText = (x: number, y: number): Dot => {
      const stroke = y >= 160 && y < 169 && x > 60 && x < 200 && (x % 6 < 1.5 || (y === 164 && x % 6 < 4));
      return [40, 40, 40, stroke ? (x % 6 === 0 ? 210 : 120) : 0];
    };
    for (const rule of [hairline, taper, smallText]) {
      const px = paint(...letters, rule);
      expect(inspectAlpha(px, W, H).ghosts).toBe(false);
      expect(solid(clean(px))).toBe(plain(px));
      const found = findPrintProblems(px, W, H);
      expect(found.level).toBe("none");
      expect(found.boxes).toEqual([]);
      expect(found.mask.includes(1)).toBe(false);
    }
  });

  it("keeps a soft stroke in the colour of the artwork next to it (hair, a twig)", () => {
    const px = paint(...letters, blob(150, 100, 5, 30, 180, GOLD));
    expect(inspectAlpha(px, W, H).ghosts).toBe(false);
    expect(alphaAt(clean(px), 150, 100)).toBe(255);
  });

  it("keeps a soft brush stroke that reaches out from the artwork", () => {
    const px = paint(...letters, blob(165, 100, 32, 4, 180));
    expect(inspectAlpha(px, W, H).ghosts).toBe(false);
    expect(alphaAt(clean(px), 180, 100)).toBe(255);
  });

  it("keeps faint text of another colour: many separate bits are not leftovers", () => {
    const faint = Array.from({ length: 8 }, (_, i) => blob(20 + i * 12, 170, 5, 7, 150, [90, 90, 90]));
    const px = paint(bar(10, 150, 120, 156), ...faint);
    expect(inspectAlpha(px, W, H).ghosts).toBe(false);
    expect(alphaAt(clean(px), 20, 170)).toBe(255);
  });

  it("reports a wide glow and a 50 % shape as doubtful, and does not touch them", () => {
    const glow = blob(118, 100, 95, 95, 235);
    const half = (x: number, y: number): Dot => [30, 90, 200, x >= 180 && x < 240 && y >= 60 && y < 120 ? 128 : 0];
    for (const [rule, x, y] of [[glow, 160, 100], [half, 200, 90]] as const) {
      const px = paint(...letters, rule);
      const out = clean(px);
      expect(solid(out)).toBe(plain(px));
      expect(alphaAt(out, x, y)).toBe(255);
      const found = findPrintProblems(px, W, H);
      expect(found.level).toBe("doubtful");
      expect(found.boxes.some((b) => b.kind === "doubtful")).toBe(true);
      expect(found.mask[y * W + x]).toBe(2);
    }
  });

  it("keeps halftone dots", () => {
    const px = paint(...letters, (x, y) => {
      const d = Math.hypot((x % 8) - 4, (y % 8) - 4);
      return [20, 20, 160, x > 150 && x < 290 ? clamp(2.4 - d) : 0];
    });
    expect(solid(clean(px))).toBe(plain(px));
    expect(findPrintProblems(px, W, H).level).toBe("none");
  });

  it("is silent about clean files and ordinary edges, also in an enlarged picture", () => {
    const blurred = (x: number, y: number): Dot => [...GOLD, clamp(0.5 - (Math.hypot(x - 150, y - 100) - 60) / 7)] as Dot;
    for (const px of [paint(...letters), paint(blurred), paint(() => [1, 2, 3, 255]), new Uint8Array(W * H * 4)]) {
      const found = findPrintProblems(px, W, H);
      expect(found).toMatchObject({ level: "none", boxes: [], artworkGrows: false });
      expect(found.mask.some((v) => v !== 0)).toBe(false);
    }
  });

  it("marks as removed only what the cleanup really removes, within twelve boxes", () => {
    const specks = Array.from({ length: 40 }, (_, i) => blob(15 + (i % 10) * 30, 8 + Math.floor(i / 10) * 60, 4, 4, 40));
    const px = paint(...letters, (x) => [255, 255, 255, x > 80 && x < 160 ? 4 : 0], ...specks);
    const before = px.slice();
    const found = findPrintProblems(px, W, H);
    expect(px).toEqual(before);
    expect(found.level).toBe("fixable");
    expect(found.boxes.length).toBeLessThanOrEqual(12);
    const sizes = found.boxes.map((b) => b.width * b.height);
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    const out = clean(px);
    let wrong = 0;
    for (let p = 0; p < W * H; p++) if (found.mask[p] === 1 && (px[p * 4 + 3] === 0 || out[p * 4 + 3] !== 0)) wrong++;
    expect(wrong).toBe(0);
  });

  it("shows a picture with nothing solid as doubtful: the cleanup leaves it alone", () => {
    const px = paint((x, y) => [9, 9, 9, x > 50 && x < 150 && y > 50 && y < 150 ? 40 : 0]);
    expect(findPrintProblems(px, W, H)).toMatchObject({
      level: "doubtful",
      boxes: [{ x: 51, y: 51, width: 99, height: 99, kind: "doubtful" }],
    });
  });
});
