import { describe, it, expect } from "vitest";
import {
  packGroupTiles,
  orderSequenceTiles,
  type GroupTilePackTile,
  GROUP_TILE_PACK_DEFAULT_GAP_CM,
} from "./groupTilePack";

const GAP = GROUP_TILE_PACK_DEFAULT_GAP_CM;

function tile(
  id: string,
  w: number,
  h: number,
  allowRotate = true,
): GroupTilePackTile {
  return { id, label: id, widthCm: w, heightCm: h, allowRotate };
}

/** True if the inner rects of two placements (inflated by gap/2 on each side) overlap. */
function overlapsWithGap(
  a: { xCm: number; yCm: number; widthCm: number; heightCm: number },
  b: { xCm: number; yCm: number; widthCm: number; heightCm: number },
  gap: number,
): boolean {
  const half = gap / 2;
  const aL = a.xCm - half;
  const aR = a.xCm + a.widthCm + half;
  const aT = a.yCm - half;
  const aB = a.yCm + a.heightCm + half;
  const bL = b.xCm - half;
  const bR = b.xCm + b.widthCm + half;
  const bT = b.yCm - half;
  const bB = b.yCm + b.heightCm + half;
  return aL < bR - 1e-6 && bL < aR - 1e-6 && aT < bB - 1e-6 && bT < aB - 1e-6;
}

describe("packGroupTiles", () => {
  it("empty input → empty result", () => {
    const result = packGroupTiles([], 100, GAP);
    expect(result.placements).toHaveLength(0);
    expect(result.totalAlongCm).toBe(0);
    expect(result.unplacedTileIds).toHaveLength(0);
  });

  it("single tile → rotated to the orientation that uses less roll", () => {
    // 40×60 on a 100 wide strip: rotating to 60×40 cuts roll usage to 40+gap.
    const result = packGroupTiles([tile("a", 40, 60)], 100, GAP);
    expect(result.placements).toHaveLength(1);
    expect(result.totalAlongCm).toBeCloseTo(40 + GAP, 6);
    const p = result.placements[0]!;
    expect(p.widthCm).toBe(60);
    expect(p.heightCm).toBe(40);
    expect(p.rotated).toBe(true);
    expect(p.xCm).toBeCloseTo(GAP / 2, 6);
    expect(p.yCm).toBeCloseTo(GAP / 2, 6);
  });

  it("two identical 40×60 tiles → side-by-side natural beats rotation", () => {
    // Two 40×60 (inflated 45) side-by-side fit in 100, total length = 65.
    // Rotating either would make the strip wider (65), forcing them to stack.
    const result = packGroupTiles(
      [tile("a", 40, 60), tile("b", 40, 60)],
      100,
      GAP,
    );
    expect(result.placements).toHaveLength(2);
    expect(result.totalAlongCm).toBeCloseTo(60 + GAP, 6);
  });

  it("two tiles that don't fit side-by-side in natural orientation → packer rotates to save length", () => {
    // 60×30 natural needs inflated width 65; two side-by-side = 130 > 100.
    // Rotated to 30×60 inflated 35; two side-by-side = 70, both fit.
    const result = packGroupTiles(
      [tile("a", 60, 30), tile("b", 60, 30)],
      100,
      GAP,
    );
    expect(result.placements).toHaveLength(2);
    expect(result.totalAlongCm).toBeCloseTo(60 + GAP, 6);
  });

  it("tile wider than printableWidth but fits when rotated → rotated placement", () => {
    const result = packGroupTiles([tile("a", 90, 40)], 80, GAP);
    expect(result.placements).toHaveLength(1);
    expect(result.unplacedTileIds).toHaveLength(0);
    const p = result.placements[0]!;
    expect(p.rotated).toBe(true);
    expect(p.widthCm).toBe(40);
    expect(p.heightCm).toBe(90);
  });

  it("tile exceeding printableWidth in any orientation → unplaced", () => {
    const result = packGroupTiles([tile("a", 90, 85)], 80, GAP);
    expect(result.placements).toHaveLength(0);
    expect(result.unplacedTileIds).toEqual(["a"]);
    expect(result.totalAlongCm).toBe(0);
  });

  it("non-rotatable tile is left unplaced if natural orientation doesn't fit", () => {
    const result = packGroupTiles([tile("a", 90, 40, false)], 80, GAP);
    expect(result.unplacedTileIds).toEqual(["a"]);
  });

  it("backfills dead space under a tall tile (production case)", () => {
    // Real prod scenario on ORACAL GLOSS 1.27×50m:
    //   - 1× 250×21 banner (rotates to 21×250)
    //   - 1× 60×45
    //   - 1× 21×30
    //   - 2× 35×50
    // Printable width = 122 cm, gap = 5 cm.
    //
    // The old shelf-FFDH would put 250×21 (rotated) + 60×45 + 21×30 on one
    // shelf of height 255 cm, then a second shelf for the two 35×50 tiles,
    // wasting > 200 cm of length below the 60×45 / 21×30 tiles.
    //
    // A skyline packer can fit every smaller tile *next to* the 250×21
    // banner, so total length should not exceed 21 + 5 = 26 banner slot
    // length, i.e. ~250 cm + gap padding.
    const tiles: GroupTilePackTile[] = [
      tile("banner", 250, 21),
      tile("a", 60, 45),
      tile("b", 21, 30),
      tile("c1", 35, 50),
      tile("c2", 35, 50),
    ];
    const result = packGroupTiles(tiles, 122, 5);
    expect(result.unplacedTileIds).toHaveLength(0);
    // Must beat the shelf-FFDH lower bound by a healthy margin.
    expect(result.totalAlongCm).toBeLessThan(310);
    expect(result.totalAlongCm).toBeLessThanOrEqual(255 + 1e-6);
  });

  it("no two placements overlap (incl. gap)", () => {
    const tiles: GroupTilePackTile[] = [
      tile("1", 80, 120),
      tile("2", 60, 80),
      tile("3", 30, 50),
      tile("4", 40, 60),
      tile("5", 20, 30),
      tile("6", 50, 70),
      tile("7", 25, 25),
    ];
    const result = packGroupTiles(tiles, 160, GAP);
    expect(result.unplacedTileIds).toHaveLength(0);
    for (let i = 0; i < result.placements.length; i++) {
      for (let j = i + 1; j < result.placements.length; j++) {
        expect(
          overlapsWithGap(result.placements[i]!, result.placements[j]!, GAP),
        ).toBe(false);
      }
    }
    for (const p of result.placements) {
      expect(p.xCm).toBeGreaterThanOrEqual(GAP / 2 - 1e-6);
      expect(p.yCm).toBeGreaterThanOrEqual(GAP / 2 - 1e-6);
      expect(p.xCm + p.widthCm).toBeLessThanOrEqual(160 - GAP / 2 + 1e-6);
    }
  });

  it("totalAlongCm ≤ naïve length for any non-trivial input", () => {
    const tiles: GroupTilePackTile[] = [
      tile("1", 80, 120),
      tile("2", 60, 80),
      tile("3", 30, 50),
      tile("4", 40, 60),
      tile("5", 20, 30),
      tile("6", 50, 70),
    ];
    const printableWidthCm = 160;
    const result = packGroupTiles(tiles, printableWidthCm, GAP);
    const naive = tiles.reduce((sum, t) => {
      const fitsNatural = t.widthCm + GAP <= printableWidthCm;
      const h = fitsNatural ? t.heightCm : t.widthCm;
      return sum + h + GAP;
    }, 0);
    expect(result.totalAlongCm).toBeLessThanOrEqual(naive);
  });

  it("reuses the smaller cross-strip strip when only one tile fits across", () => {
    // Roll = 50 wide, gap = 5; tiles are 45×10 (inflated 50×15).
    // Only one fits side-by-side (50 == roll), so they should stack
    // vertically with total length = N × (10 + 5) for N tiles.
    const tiles = [tile("a", 45, 10), tile("b", 45, 10), tile("c", 45, 10)];
    const result = packGroupTiles(tiles, 50, 5);
    expect(result.placements).toHaveLength(3);
    expect(result.totalAlongCm).toBeCloseTo(3 * (10 + 5), 6);
  });

  it("7×30×40 on 102cm mixes orientations instead of leaving a 3+3+1 tail", () => {
    // Production PHOTO PAPER case: skyline natural-first packs 3+3+1 = 123 cm.
    // Homogeneous DP finds 1×3 standing + 2×2 lying = 41+31+31 = 103 cm.
    const tiles = Array.from({ length: 7 }, (_, i) => tile(`t${i}`, 30, 40));
    const result = packGroupTiles(tiles, 102, GAP);
    expect(result.unplacedTileIds).toHaveLength(0);
    expect(result.placements).toHaveLength(7);
    expect(result.totalAlongCm).toBeCloseTo(103, 6);
    expect(result.placements.some((p) => p.rotated)).toBe(true);
    expect(result.placements.some((p) => !p.rotated)).toBe(true);

    for (let i = 0; i < result.placements.length; i++) {
      for (let j = i + 1; j < result.placements.length; j++) {
        expect(
          overlapsWithGap(result.placements[i]!, result.placements[j]!, GAP),
        ).toBe(false);
      }
    }
  });
});

describe("packGroupTiles — piece as wide as the printable width", () => {
  it("fits a 157 cm piece on a 157 cm printable width (slot clipped, centred)", () => {
    const r = packGroupTiles([{ id: "a", label: "a", widthCm: 157, heightCm: 157, allowRotate: true }], 157, 1);
    expect(r.unplacedTileIds).toEqual([]);
    expect(r.placements[0]!.xCm).toBe(0);
    expect(r.totalAlongCm).toBe(158);
  });

  it("still rejects a piece wider than the printable width", () => {
    const r = packGroupTiles([{ id: "a", label: "a", widthCm: 158, heightCm: 200, allowRotate: true }], 157, 1);
    expect(r.unplacedTileIds).toEqual(["a"]);
  });

  it("keeps the gap between neighbours (2 × 78 cm do not fit on 157 cm)", () => {
    const tiles = [1, 2].map((i) => ({ id: `t${i}`, label: "", widthCm: 78, heightCm: 50, allowRotate: false }));
    const r = packGroupTiles(tiles, 157, 1);
    expect(r.totalAlongCm).toBe(102);
  });
});


describe("packGroupTiles — cut frames keep their number order", () => {
  const frame = (i: number, lengthCm: number, seq = true): GroupTilePackTile => ({
    id: `cutframe::${i}`,
    label: `${i}`,
    widthCm: 37,
    heightCm: lengthCm,
    allowRotate: true,
    ...(seq ? { sequence: { key: "cutframe::", index: i } } : {}),
  });
  const readOrder = (r: ReturnType<typeof packGroupTiles>): string[] =>
    r.placements
      .filter((p) => p.tileId.startsWith("cutframe::"))
      .sort((a, b) => (Math.abs(a.yCm - b.yCm) < 1e-6 ? a.xCm - b.xCm : a.yCm - b.yCm))
      .map((p) => p.tileId.slice("cutframe::".length));
  // Order 10898: 13 × 370×1000 + 1 × 370×390 on GLOSS 1.05 (printable 101 cm).
  const order10898 = (seq: boolean) =>
    Array.from({ length: 14 }, (_, i) => frame(i + 1, i === 13 ? 39 : 100, seq));
  const all14 = Array.from({ length: 14 }, (_, i) => `${i + 1}`);

  it("10898: frames 1…14 top to bottom, same roll length as before", () => {
    const before = packGroupTiles(order10898(false), 101, 1);
    const after = packGroupTiles(order10898(true), 101, 1);
    expect(readOrder(after)).toEqual(all14);
    expect(after.totalAlongCm).toBeCloseTo(before.totalAlongCm, 6);
  });

  it("10898 with posters on the same roll: frames still in order", () => {
    const posters: GroupTilePackTile[] = [
      { id: "p::1", label: "p1", widthCm: 50, heightCm: 70, allowRotate: true },
      { id: "p::2", label: "p2", widthCm: 30, heightCm: 40, allowRotate: true },
      { id: "p::3", label: "p3", widthCm: 60, heightCm: 20, allowRotate: true },
    ];
    const before = packGroupTiles([...posters, ...order10898(false)], 101, 1);
    const after = packGroupTiles([...posters, ...order10898(true)], 101, 1);
    expect(readOrder(after)).toEqual(all14);
    expect(after.totalAlongCm).toBeLessThanOrEqual(before.totalAlongCm * 1.02 + 1e-6);
    expect(after.unplacedTileIds).toEqual([]);
  });

  it("a short last frame that the packer would tuck in early goes last", () => {
    // 40 cm wide frames stand two per row on a 100 cm roll (too long to
    // turn); the short frame 4 fits turned in the 18 cm hole of the first row.
    const f = (i: number, len: number, seq: boolean): GroupTilePackTile => ({ ...frame(i, len, seq), widthCm: 40 });
    const plain = packGroupTiles([f(1, 101, false), f(2, 101, false), f(3, 101, false), f(4, 15, false)], 100, 1);
    expect(readOrder(plain)).not.toEqual(["1", "2", "3", "4"]);

    const r = packGroupTiles([f(1, 101, true), f(2, 101, true), f(3, 101, true), f(4, 15, true)], 100, 1);
    expect(readOrder(r)).toEqual(["1", "2", "3", "4"]);
    expect(r.unplacedTileIds).toEqual([]);
    expect(r.totalAlongCm).toBeLessThanOrEqual(plain.totalAlongCm * 1.02 + 1e-6);
  });

  it("orderSequenceTiles swaps same-size slots, turning each tile as its slot lies", () => {
    const tiles = [frame(1, 100), frame(2, 100), frame(3, 100)];
    const packed = {
      placements: [
        { tileId: "cutframe::2", label: "2", xCm: 0.5, yCm: 0.5, widthCm: 100, heightCm: 37, rotated: true },
        { tileId: "cutframe::3", label: "3", xCm: 0.5, yCm: 38.5, widthCm: 37, heightCm: 100, rotated: false },
        { tileId: "cutframe::1", label: "1", xCm: 38.5, yCm: 38.5, widthCm: 37, heightCm: 100, rotated: false },
      ],
      totalAlongCm: 139,
      printableWidthCm: 101,
      gapCm: 1,
      unplacedTileIds: [],
    };
    const { result, inOrder } = orderSequenceTiles(packed, tiles);
    expect(result.placements.map((p) => p.tileId)).toEqual(["cutframe::1", "cutframe::2", "cutframe::3"]);
    expect(result.placements.map((p) => p.label)).toEqual(["1", "2", "3"]);
    expect(result.placements.map((p) => p.rotated)).toEqual([true, false, false]);
    expect(result.totalAlongCm).toBe(139);
    expect(inOrder).toBe(true);
  });

  it("orderSequenceTiles never turns a pinned frame; reports the order it cannot fix", () => {
    const tiles = [{ ...frame(1, 100), allowRotate: false }, frame(2, 100)];
    const packed = {
      placements: [
        { tileId: "cutframe::2", label: "2", xCm: 0.5, yCm: 0.5, widthCm: 100, heightCm: 37, rotated: true },
        { tileId: "cutframe::1", label: "1", xCm: 0.5, yCm: 38.5, widthCm: 37, heightCm: 100, rotated: false },
      ],
      totalAlongCm: 139,
      printableWidthCm: 101,
      gapCm: 1,
      unplacedTileIds: [],
    };
    const { result, inOrder } = orderSequenceTiles(packed, tiles);
    expect(result.placements.map((p) => p.tileId)).toEqual(["cutframe::2", "cutframe::1"]);
    expect(inOrder).toBe(false);
  });
});
