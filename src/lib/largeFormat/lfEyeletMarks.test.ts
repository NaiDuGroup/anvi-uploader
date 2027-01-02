import { describe, expect, it } from "vitest";
import { shouldTurnArtworkInSlot } from "./artworkTurn";
import {
  eyeletCaption,
  eyeletMarksTurn,
  lfEyeletMarkPoints,
  lfLineEyelets,
  type LfEyeletMarks,
} from "./lfEyeletMarks";
import { computeLfFinishing, lfEyeletPositions, type LfEyeletsInput } from "./lfFinishing";

function marks(eyelets: LfEyeletsInput, widthCm = 200, heightCm = 100): LfEyeletMarks {
  const countPerPiece = computeLfFinishing({ eyelets }, widthCm, heightCm, 1)!.eyelets!.countPerPiece;
  return { orderNumber: 12578, widthCm, heightCm, eyelets, countPerPiece };
}

const PERIMETER: LfEyeletsInput = { mode: "spacing", spacingCm: 50 };
const TOP: LfEyeletsInput = { mode: "spacing", spacingCm: 50, edges: ["top"] };

describe("lfEyeletMarkPoints", () => {
  it("200×100 with 12: corners 2 cm from the edges, 49 cm along the top, 48 cm down the sides", () => {
    const pts = lfEyeletMarkPoints(marks(PERIMETER))!;
    expect(pts).toHaveLength(12);
    const xs = (y: number) => pts.filter((p) => Math.abs(p.yCm - y) < 1e-9).map((p) => +p.xCm.toFixed(6)).sort((a, b) => a - b);
    expect(xs(2)).toEqual([2, 51, 100, 149, 198]);
    expect(xs(98)).toEqual([2, 51, 100, 149, 198]);
    expect(xs(50)).toEqual([2, 198]);
  });

  it("keeps the ordered count where counting again at 2 cm would add eyelets", () => {
    // 205 wide: 199 cm between preview eyelets → 4 gaps of ≤ 50, but 201 cm at 2 cm would be 5.
    const m = marks(PERIMETER, 205, 100);
    expect(m.countPerPiece).toBe(12);
    expect(lfEyeletMarkPoints(m)).toHaveLength(12);
  });

  it("any option and size: the ordered count, same order as the preview, every centre on the 2 cm line", () => {
    const options: LfEyeletsInput[] = [
      { mode: "corners" },
      PERIMETER,
      TOP,
      { mode: "spacing", spacingCm: 30, edges: ["top", "left"] },
      ...[1, 3, 5, 7, 12, 33].map((count) => ({ mode: "count" as const, count })),
    ];
    for (const o of options) {
      for (const [w, h] of [[200, 100], [60, 300], [100, 100], [500, 120]] as const) {
        const m = marks(o, w, h);
        const pts = lfEyeletMarkPoints(m)!;
        expect(pts).toHaveLength(m.countPerPiece);
        const preview = lfEyeletPositions(o, w, h);
        pts.forEach((p, i) => {
          expect(Math.min(p.xCm, p.yCm, w - p.xCm, h - p.yCm)).toBeCloseTo(2, 6);
          expect(Math.abs(p.xCm - preview[i]!.xCm)).toBeLessThanOrEqual(1 + 1e-9);
          expect(Math.abs(p.yCm - preview[i]!.yCm)).toBeLessThanOrEqual(1 + 1e-9);
        });
      }
    }
  });

  it("no marks when the stored count does not match the layout", () => {
    expect(lfEyeletMarkPoints({ ...marks(PERIMETER), countPerPiece: 11 })).toBeNull();
  });
});

describe("eyeletMarksTurn", () => {
  const turn = (m: LfEyeletMarks, file: { width: number; height: number }, widthCm: number, heightCm: number, rotated: boolean) =>
    eyeletMarksTurn(m, shouldTurnArtworkInSlot(file.width, file.height, { widthCm, heightCm, rotated }), rotated);

  it("turns with the artwork", () => {
    expect(turn(marks(TOP), { width: 2000, height: 1000 }, 200, 100, false)).toBe(false);
    expect(turn(marks(TOP), { width: 2000, height: 1000 }, 100, 200, true)).toBe(true);
  });

  it("a square piece the packer turned: the picture stays upright, so do the dots", () => {
    expect(turn(marks(TOP, 100, 100), { width: 500, height: 500 }, 100, 100, true)).toBe(false);
  });

  it("file lying the other way than the order: by the ordered size, unknown for some edges only", () => {
    const file = { width: 1000, height: 2000 };
    expect(turn(marks(PERIMETER), file, 100, 200, true)).toBe(true);
    expect(turn(marks(PERIMETER), file, 200, 100, false)).toBe(false);
    expect(turn(marks(TOP), file, 100, 200, true)).toBeNull();
    expect(turn(marks(TOP), file, 200, 100, false)).toBeNull();
  });
});

describe("eyeletCaption", () => {
  const text = (m: LfEyeletMarks) => eyeletCaption(m, lfEyeletMarkPoints(m));

  it("order, count and step", () => {
    expect(text(marks(PERIMETER))).toBe("#12578   eyelets: 12   step: 49 cm horiz., 48 cm vert.");
    expect(text(marks({ mode: "corners" }, 100, 100))).toBe("#12578   eyelets: 4   step: 96 cm");
    expect(text(marks(TOP))).toBe("#12578   eyelets: 5   step: 49 cm horiz.");
    // 5 pieces: the fifth goes to the top edge only.
    expect(text(marks({ mode: "count", count: 5 }))).toBe("#12578   eyelets: 5   step: 98/196 cm horiz., 96 cm vert.");
    expect(text(marks({ mode: "count", count: 1 }))).toBe("#12578   eyelets: 1");
  });

  it("says so when there are no marks", () => {
    expect(eyeletCaption(marks(TOP), null)).toContain("NO MARKS");
  });
});

describe("lfLineEyelets", () => {
  const finishing = computeLfFinishing({ eyelets: PERIMETER }, 200, 100, 2)!;

  it("banner lines with eyelets only", () => {
    expect(lfLineEyelets({ materialSnapshot: { name: "BANNER MATT 1.37*30m" }, finishing })).toEqual({ eyelets: PERIMETER, countPerPiece: 12 });
    expect(lfLineEyelets({ materialSnapshot: { name: "BANNER MATT 1.37*30m" } })).toBeNull();
    expect(lfLineEyelets({ materialSnapshot: { name: "BANNER MATT 1.37*30m" }, finishing: computeLfFinishing({ hem: true }, 200, 100, 1)! })).toBeNull();
    expect(lfLineEyelets({ materialSnapshot: { name: "ORACAL MATT 1.37*50m" }, finishing })).toBeNull();
  });
});
