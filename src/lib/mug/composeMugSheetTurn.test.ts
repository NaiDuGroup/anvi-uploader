import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MUG_AUTO_TURN,
  composeMugSheetPng,
  mugAspectDrifts,
  mugLaidAspect,
  mugTileQuarterTurn,
} from "./composeMugSheetPng";
import { installSheetCanvas, readPicture, readPng, testPicture } from "./sheetCanvasTestKit";

/**
 * A mug file that stands across its print area (the design turned 90°, which
 * the upload check accepts either way round) used to be contained unturned:
 * a sideways band of ~1/5 of the wrap. It is turned a quarter now, and every
 * turn is reported, since its top may be on the other side.
 */

const STD = { widthCm: 21, heightCm: 9.6 };
const SMALL = { widthCm: 17, heightCm: 7 };

describe("mugTileQuarterTurn", () => {
  it("turns a file that clearly stands across the design, counter-clockwise by default", () => {
    expect(MUG_AUTO_TURN).toBe(-1);
    expect(mugTileQuarterTurn(1134, 2480, STD)).toBe(-1);
    expect(mugTileQuarterTurn(827, 2008, SMALL)).toBe(-1);
    // A standing file off by 33 % is still turned (it then letterboxes the other way).
    expect(mugTileQuarterTurn(1508, 2480, STD)).toBe(-1);
  });

  it("leaves files that lie with the wrap, nearly square files and bad sizes", () => {
    expect(mugTileQuarterTurn(2480, 1134, STD)).toBe(0);
    expect(mugTileQuarterTurn(2480, 1508, STD)).toBe(0);
    expect(mugTileQuarterTurn(1000, 1000, STD)).toBe(0);
    expect(mugTileQuarterTurn(1000, 1050, STD)).toBe(0);
    expect(mugTileQuarterTurn(0, 100, STD)).toBe(0);
  });

  it("staff's choice wins", () => {
    expect(mugTileQuarterTurn(1134, 2480, STD, "cw")).toBe(1);
    expect(mugTileQuarterTurn(2480, 1134, STD, "ccw")).toBe(-1);
    expect(mugTileQuarterTurn(1134, 2480, STD, "none")).toBe(0);
  });

  it("the aspect check reads the file as it is laid", () => {
    expect(mugAspectDrifts(mugLaidAspect(1134, 2480, -1), STD)).toBe(false);
    expect(mugAspectDrifts(mugLaidAspect(1134, 2480, 0), STD)).toBe(true);
    expect(mugAspectDrifts(mugLaidAspect(2480, 1508, 0), STD)).toBe(true);
  });
});

describe("composeMugSheetPng: turned files", () => {
  let restore: () => void;
  beforeAll(() => {
    restore = installSheetCanvas();
  });
  afterAll(() => restore());

  async function compose(files: File[], sizes: { widthCm: number; heightCm: number }[], turns?: ("auto" | "cw" | "ccw" | "none")[]) {
    const res = await composeMugSheetPng(files, { designSizes: sizes, turns });
    const raw = await readPng(res.blob);
    const tiles = res.layout.slots.map((s) =>
      readPicture(raw, { x: s.designXPx, y: s.designYPx, w: s.designWidthPx, h: s.designHeightPx }),
    );
    return { res, tiles };
  }

  it("standard 21 × 9.6: a standing file fills the wrap with its top where a lying one has it", async () => {
    // 2480 × 1134 px = 21 × 9.6 cm at 300 dpi; the second is the same design turned clockwise.
    const { res, tiles } = await compose(
      [await testPicture(2480, 1134, "lying.png"), await testPicture(1134, 2480, "standing.png", 1)],
      [STD, STD],
    );
    expect(res.layout.slots.map((s) => s.rotated)).toEqual([true, true]);
    for (const t of tiles) {
      expect(t.cover.w).toBeGreaterThan(0.99);
      expect(t.cover.h).toBeGreaterThan(0.99);
      // A turned box puts the design's top along the sheet's right edge.
      expect(t.up).toBe("right");
      expect(t.mirrored).toBe(false);
    }
    expect(res.warnings).toEqual([]);
    expect(res.turned).toEqual([{ index: 1, direction: "ccw", auto: true, sourceWidthPx: 1134, sourceHeightPx: 2480 }]);
  });

  it("small 17 × 7 (boxes as printed) and a mixed sheet: the standing files come out upright and full", async () => {
    const small = await compose(
      [await testPicture(2008, 827, "s.png"), await testPicture(827, 2008, "s-standing.png", 1)],
      [SMALL, SMALL],
    );
    expect(small.res.layout.slots.map((s) => s.rotated)).toEqual([false, false]);
    expect(small.tiles.map((t) => t.up)).toEqual(["up", "up"]);
    expect(small.tiles[1]!.cover.w).toBeGreaterThan(0.99);
    expect(small.res.turned.map((t) => t.index)).toEqual([1]);

    const mixed = await compose(
      [await testPicture(1134, 2480, "std-standing.png", 1), await testPicture(827, 2008, "s-standing.png", 1)],
      [STD, SMALL],
    );
    expect(mixed.tiles.map((t) => [t.up, t.cover.w > 0.99 && t.cover.h > 0.99])).toEqual([
      ["right", true],
      ["right", true],
    ]);
    expect(mixed.res.turned.map((t) => t.direction)).toEqual(["ccw", "ccw"]);
  });

  it("staff can turn the other way or keep the file as it is", async () => {
    const standing = await testPicture(1134, 2480, "standing.png", 1);
    const { res, tiles } = await compose([standing, standing], [STD, STD], ["cw", "none"]);
    // Clockwise from a file whose top is on its right: upside down on the sheet.
    expect(tiles[0]!.up).toBe("left");
    expect(tiles[0]!.cover.h).toBeGreaterThan(0.99);
    // As it is: the old narrow band, said as a proportions warning.
    expect(tiles[1]!.cover.h).toBeLessThan(0.25);
    expect(res.turned).toEqual([{ index: 0, direction: "cw", auto: false, sourceWidthPx: 1134, sourceHeightPx: 2480 }]);
    expect(res.warnings.map((w) => w.index)).toEqual([1]);
  });

  it("a file that already fits is drawn exactly as before (the same pixels with or without the turn rule)", async () => {
    const files = [await testPicture(2480, 1134, "a.png"), await testPicture(2008, 827, "b.png")];
    const auto = await composeMugSheetPng(files, { designSizes: [STD, SMALL] });
    const asIs = await composeMugSheetPng(files, { designSizes: [STD, SMALL], turns: ["none", "none"] });
    expect(auto.turned).toEqual([]);
    expect(Buffer.from(await auto.blob.arrayBuffer()).equals(Buffer.from(await asIs.blob.arrayBuffer()))).toBe(true);
  });

  it("a nearly square file is not turned: it is letterboxed and said", async () => {
    const { res, tiles } = await compose([await testPicture(1000, 1000, "square.png")], [STD]);
    expect(res.turned).toEqual([]);
    expect(res.warnings.map((w) => w.index)).toEqual([0]);
    expect(tiles[0]!.up).toBe("right");
  });
});
