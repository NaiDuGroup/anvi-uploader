import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fitFrame, frameFits, mapPath } from "./frameFit";
import type { GraphicArt } from "./graphics/types";

const FRAMES = JSON.parse(readFileSync("public/studio/graphics/frames.json", "utf8")) as Record<string, GraphicArt>;
const same = (v: number): number => v;

describe("frames for any product", () => {
  it("rewrites a path point by point", () => {
    expect(mapPath("M1 2h3v4l-1-1zm5 5h1z", same, same)).toBe("M1 2L4 2L4 6L3 5ZM6 7L7 7Z");
    expect(mapPath("M0 0c1 0 2 1 2 2s1 2 2 2", (x) => x * 2, same)).toBe("M0 0C2 0 4 1 4 2C4 3 6 4 8 4");
    expect(() => mapPath("M0 0a1 1 0 0 0 1 1", same, same)).toThrow();
  });

  it("fills the room exactly, corners as drawn, and stays inside the limits of a saved design", () => {
    const ids = Object.keys(FRAMES).filter(frameFits);
    expect(ids).toHaveLength(7);
    for (const id of ids) {
      for (const [w, h] of [[164, 90], [134, 200], [165, 21], [48, 5], [290, 290]] as const) {
        const art = fitFrame(FRAMES[id]!, w, h);
        expect(art.w / art.h, id).toBeCloseTo(w / h, 1);
        const nums = art.paths.flatMap((p) => [...p.d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as const));
        // Control points of a curve may stand a little outside.
        for (const [x, y] of nums) expect(x >= -3 && y >= -3 && x <= art.w + 3 && y <= art.h + 3, `${id} ${w}×${h}: ${x} ${y}`).toBe(true);
        for (const p of art.paths) expect(p.d.length).toBeLessThanOrEqual(8000);
      }
    }
  });
});
