import { describe, expect, it } from "vitest";
import { packGroupTiles, type GroupTilePackPlacement } from "@/lib/largeFormat/groupTilePack";
import { splitRollLayoutParts } from "@/lib/largeFormat/rollLayoutParts";
import {
  fillLeftovers,
  fillerAreas,
  fillerCapacity,
  fillerLayoutSignature,
  fillerParts,
  fillerPlacementProblem,
  fillerReplacements,
  fillersOnPart,
  type FillerDesignCandidate,
  type FillerLayout,
  type FillerPiece,
} from "./fillerPack";
import { lfFillerFootprint } from "./fillerTypes";

const GAP = 1;
const EPS = 1e-5;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function layoutOf(sizes: Array<[number, number]>, width: number, maxPart = 500): FillerLayout {
  const packed = packGroupTiles(
    sizes.map(([widthCm, heightCm], i) => ({ id: `c${i}::1`, label: `${i}`, widthCm, heightCm, allowRotate: true })),
    width,
    GAP,
  );
  expect(packed.unplacedTileIds).toEqual([]);
  const parts = splitRollLayoutParts(packed.placements, width, packed.totalAlongCm, maxPart, GAP);
  return {
    placements: packed.placements,
    printableWidthCm: width,
    totalAlongCm: packed.totalAlongCm,
    gapCm: GAP,
    parts: fillerParts(packed.placements, parts, packed.totalAlongCm, maxPart),
  };
}

const design = (id: string, widthCm: number, heightCm: number, over: Partial<FillerDesignCandidate> = {}) =>
  ({ id, title: id, widthCm, heightCm, stockLimit: 10, onShelf: 0, ...over }) satisfies FillerDesignCandidate;

/** Free room between two pieces on at least one axis. */
function apart(a: GroupTilePackPlacement, b: GroupTilePackPlacement): number {
  return Math.max(
    b.xCm - (a.xCm + a.widthCm),
    a.xCm - (b.xCm + b.widthCm),
    b.yCm - (a.yCm + a.heightCm),
    a.yCm - (b.yCm + b.heightCm),
  );
}

function expectValid(layout: FillerLayout, pieces: readonly FillerPiece[], designs: readonly FillerDesignCandidate[]) {
  const all: GroupTilePackPlacement[] = [...layout.placements, ...pieces];
  for (const p of pieces) {
    for (const o of all) if (o.tileId !== p.tileId) expect(apart(p, o)).toBeGreaterThanOrEqual(GAP - EPS);
    expect(p.xCm).toBeGreaterThanOrEqual(-EPS);
    expect(p.xCm + p.widthCm).toBeLessThanOrEqual(layout.printableWidthCm + EPS);
    const part = layout.parts[p.partIndex]!;
    expect(part.usable).toBe(true);
    expect(p.yCm).toBeGreaterThanOrEqual(part.startCm + GAP / 2 - EPS);
    expect(p.yCm + p.heightCm).toBeLessThanOrEqual(part.endCm - GAP / 2 + EPS);
    expect(p.yCm + p.heightCm).toBeLessThanOrEqual(layout.totalAlongCm + EPS);
    const d = designs.find((x) => x.id === p.designId)!;
    expect([p.widthCm, p.heightCm]).toEqual(p.rotated ? [d.heightCm, d.widthCm] : [d.widthCm, d.heightCm]);
  }
  expect(new Set(all.map((p) => p.tileId)).size).toBe(all.length);
  for (const d of designs) {
    const n = pieces.filter((p) => p.designId === d.id).length;
    expect(n).toBeLessThanOrEqual(Math.max(0, d.stockLimit - d.onShelf));
  }
}

describe("fillLeftovers", () => {
  it("real case: three 30×42 canvases on a 102 cm roll leave a quarter for one more picture", () => {
    const client = lfFillerFootprint({ materialKind: "canvas", widthCm: 30, heightCm: 42 });
    expect(client).toEqual({ widthCm: 38, heightCm: 50 });
    const layout = layoutOf([[38, 50], [38, 50], [38, 50]], 102);
    expect(layout.totalAlongCm).toBeCloseTo(78, 5);
    for (const [w, h] of [[30, 42], [30, 40]] as const) {
      const f = lfFillerFootprint({ materialKind: "canvas", widthCm: w, heightCm: h });
      const designs = [design("pic", f.widthCm, f.heightCm)];
      const res = fillLeftovers(layout, designs);
      expect(res.pieces).toHaveLength(1);
      expectValid(layout, res.pieces, designs);
    }
  });

  it("keeps every hard rule on random layouts", () => {
    let filled = 0;
    for (let seed = 1; seed <= 250; seed++) {
      const r = rng(seed * 7919);
      const int = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
      const width = [100, 102, 122, 157][int(0, 3)]!;
      const maxPart = [120, 200, 500][int(0, 2)]!;
      const sizes = Array.from({ length: int(1, 24) }, (): [number, number] => [int(5, 100), int(5, 110)]);
      // Pieces as wide as the roll and fractional sizes happen too.
      if (seed % 5 === 0) sizes.push([width, int(10, 40)]);
      if (seed % 3 === 0) sizes.push([int(10, 60) + 0.5, int(10, 60) + 0.3]);
      const layout = layoutOf(sizes, width, maxPart);
      const before = JSON.stringify(layout);
      const designs = Array.from({ length: int(1, 8) }, (_, i) =>
        design(`d${i}`, int(6, 60), int(6, 60), { stockLimit: int(1, 12), onShelf: int(0, 12) }),
      );
      const res = fillLeftovers(layout, designs);
      expectValid(layout, res.pieces, designs);
      expect(JSON.stringify(layout)).toBe(before);
      expect(fillLeftovers(layout, [...designs].reverse())).toEqual(res);
      expect(res.reason === null).toBe(res.pieces.length > 0);
      filled += res.pieces.length;

      // Filling again around what is there adds nothing it should not.
      const half = res.pieces.slice(0, Math.floor(res.pieces.length / 2));
      const again = fillLeftovers(layout, designs, half);
      expect(again.pieces.slice(0, half.length)).toEqual(half);
      expectValid(layout, again.pieces, designs);

      // Replacing any filler keeps the rules as well.
      for (const p of res.pieces.slice(0, 3)) {
        for (const { piece } of fillerReplacements(layout, designs, res.pieces, p.tileId)) {
          expect(piece.tileId).toBe(p.tileId);
          expect(piece.designId).not.toBe(p.designId);
          expectValid(layout, res.pieces.map((x) => (x.tileId === p.tileId ? piece : x)), designs);
        }
      }

      // Part pages: the fillers lie inside their page, clear of its client pieces.
      const pages = splitRollLayoutParts(layout.placements, width, layout.totalAlongCm, maxPart, GAP);
      pages.forEach((page, i) => {
        const mine = fillersOnPart(res.pieces, layout.parts[i]!, i);
        expect(fillerPlacementProblem(page, page.placements, mine)).toBeNull();
      });
    }
    expect(filled).toBeGreaterThan(500);
  });

  it("leaves no spot that still takes a design with copies left", () => {
    const layout = layoutOf([[60, 40], [30, 70], [20, 20]], 122);
    const designs = [design("a", 12, 15, { stockLimit: 200 }), design("b", 25, 30, { stockLimit: 200 })];
    const res = fillLeftovers(layout, designs);
    expect(fillLeftovers(layout, designs, res.pieces).reason).toBe("nothing_fits");
  });

  it("uses large designs first, the emptiest shelf among similar ones, and spreads them", () => {
    const layout = layoutOf([[80, 80]], 157);
    const designs = [
      design("big-1", 30, 40, { onShelf: 2 }),
      design("big-2", 30, 40),
      design("big-3", 30, 42),
      design("sign", 10, 15),
    ];
    const ids = fillLeftovers(layout, designs).pieces.map((p) => p.designId);
    expect(new Set(ids.slice(0, 2))).toEqual(new Set(["big-2", "big-3"]));
    expect(ids).toContain("big-1");
    expect(ids).toContain("sign");
    expect(ids.indexOf("big-1")).toBeLessThan(ids.indexOf("sign"));
  });

  it("a large design close to its limit gives way to a small one with an empty shelf", () => {
    const layout = layoutOf([[70, 50]], 122);
    const res = fillLeftovers(layout, [design("big", 40, 45, { onShelf: 9 }), design("small", 20, 20)]);
    expect(res.pieces[0]!.designId).toBe("small");
  });

  it("says why nothing was placed", () => {
    const layout = layoutOf([[121, 30]], 122);
    expect(fillLeftovers(layout, []).reason).toBe("no_designs");
    expect(fillLeftovers(layout, [design("a", 10, 10, { onShelf: 10 })]).reason).toBe("limits_reached");
    expect(fillLeftovers(layout, [design("a", 10, 10)]).reason).toBe("nothing_fits");
    const open = layoutOf([[50, 30]], 122);
    const full = fillLeftovers(open, [design("a", 10, 10, { stockLimit: 2 })]);
    expect(full.pieces).toHaveLength(2);
    expect(fillLeftovers(open, [design("a", 10, 10, { stockLimit: 2 })], full.pieces).reason).toBe("limits_reached");
  });

  it("puts nothing on a part longer than one PDF page", () => {
    const layout = layoutOf([[60, 620]], 102);
    expect(layout.parts).toHaveLength(1);
    expect(layout.parts[0]!.usable).toBe(false);
    expect(fillLeftovers(layout, [design("a", 20, 20)]).reason).toBe("nothing_fits");
  });

  it("stays fast for 200 pieces on many metres", () => {
    const r = rng(42);
    const sizes = Array.from({ length: 200 }, (): [number, number] => [10 + Math.floor(r() * 50), 10 + Math.floor(r() * 60)]);
    const layout = layoutOf(sizes, 157);
    const designs = Array.from({ length: 40 }, (_, i) => design(`d${i}`, 5 + (i % 20), 6 + (i % 17), { stockLimit: 50 }));
    const t0 = performance.now();
    const res = fillLeftovers(layout, designs);
    const ms = performance.now() - t0;
    expectValid(layout, res.pieces, designs);
    expect(res.pieces.length).toBeGreaterThan(5);
    expect(ms).toBeLessThan(3000);
  });
});

describe("helpers", () => {
  it("capacity never goes below zero", () => {
    expect(fillerCapacity(design("a", 1, 1, { stockLimit: 5, onShelf: 9 }), 0)).toBe(0);
    expect(fillerCapacity(design("a", 1, 1, { stockLimit: 5, onShelf: 2 }), 2)).toBe(1);
  });

  it("areas: free of client pieces and filled", () => {
    const layout = layoutOf([[38, 50], [38, 50], [38, 50]], 102);
    const pieces = fillLeftovers(layout, [design("pic", 38, 50)]).pieces;
    const a = fillerAreas(layout, pieces);
    expect(a.freeM2).toBeCloseTo((102 * 78 - 3 * 1900) / 10_000, 5);
    expect(a.filledM2).toBeCloseTo(0.19, 5);
    expect(a.filledPct).toBeCloseTo((1900 / 2256) * 100, 4);
  });

  it("the signature follows the client layout", () => {
    const a = layoutOf([[38, 50], [38, 50]], 102);
    const b = layoutOf([[38, 50], [38, 51]], 102);
    expect(fillerLayoutSignature(a, "canvas")).toBe(fillerLayoutSignature(a, "canvas"));
    expect(fillerLayoutSignature(a, "canvas")).not.toBe(fillerLayoutSignature(b, "canvas"));
  });

  it("finds fillers off the page or over a client piece", () => {
    const at = (tileId: string, xCm: number, yCm: number): GroupTilePackPlacement => ({
      tileId, label: "", xCm, yCm, widthCm: 10, heightCm: 10, rotated: false,
    });
    const page = { widthCm: 50, heightCm: 20 };
    expect(fillerPlacementProblem(page, [at("c", 0, 0)], [at("f", 11, 0)])).toBeNull();
    expect(fillerPlacementProblem(page, [at("c", 0, 0)], [at("f", 5, 5)])).toBe("overlap");
    expect(fillerPlacementProblem(page, [], [at("f", 11, 0), at("g", 12, 0)])).toBe("overlap");
    expect(fillerPlacementProblem(page, [], [at("f", 41, 0)])).toBe("outside");
    expect(fillerPlacementProblem(page, [], [at("f", 0, 11)])).toBe("outside");
  });
});
