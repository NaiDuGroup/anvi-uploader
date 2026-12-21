import { describe, expect, it } from "vitest";
import { planPostcardPack, postcardPackPieces, postcardPackSheetCount, type PostcardPackPlanCard } from "./postcardPack";

const set = (group: string, n: number, copies: number): PostcardPackPlanCard[] => Array.from({ length: n }, () => ({ group, copies }));
const printed = (cards: PostcardPackPlanCard[], sheets: ReturnType<typeof planPostcardPack>): number[] =>
  cards.map((_, i) => sheets.reduce((s, sh) => s + sh.count * sh.cells.filter((c) => c === i).length, 0));

describe("planPostcardPack", () => {
  const order11956 = ["001", "002", "003", "004"].flatMap((g) => set(g, 8, 4));

  it("#11956: one whole set per sheet, 4 sheets a folder", () => {
    const sheets = planPostcardPack({ cards: order11956, perSheet: 10, separateSets: true });
    expect(sheets.map((s) => [s.group, s.count])).toEqual([["001", 4], ["002", 4], ["003", 4], ["004", 4]]);
    expect(sheets[1]!.cells).toEqual([8, 9, 10, 11, 12, 13, 14, 15, null, null]);
    expect(postcardPackSheetCount(sheets)).toBe(16);
    expect(postcardPackPieces(order11956)).toBe(128);
  });

  it("#11956 pooled: 13 sheets", () => {
    const sheets = planPostcardPack({ cards: order11956, perSheet: 10, separateSets: false });
    expect(postcardPackSheetCount(sheets)).toBe(13);
    expect(printed(order11956, sheets)).toEqual(order11956.map(() => 4));
  });

  it("two sets on a sheet, the odd set on its own", () => {
    const cards = set("", 4, 5);
    const sheets = planPostcardPack({ cards, perSheet: 9, separateSets: true });
    expect(sheets).toEqual([
      { cells: [0, 1, 2, 3, 0, 1, 2, 3, null], count: 2, group: "" },
      { cells: [0, 1, 2, 3, null, null, null, null, null], count: 1, group: "" },
    ]);
  });

  it("a big set over several sheets repeats them", () => {
    const sheets = planPostcardPack({ cards: set("a", 20, 3), perSheet: 10, separateSets: true });
    expect(sheets.map((s) => s.count)).toEqual([3, 3]);
  });

  it("A4 stack: one piece per sheet", () => {
    const sheets = planPostcardPack({ cards: set("", 3, 2), perSheet: 1, separateSets: true });
    expect(sheets.map((s) => [s.cells, s.count])).toEqual([[[0], 2], [[1], 2], [[2], 2]]);
  });

  it("never more sheets than needed, never a lost or extra card", () => {
    for (let n = 1; n <= 14; n++)
      for (let c = 1; c <= 13; c++)
        for (const per of [1, 2, 4, 9, 10, 25]) {
          const same = set("g", n, c);
          const mixed = same.map((x, i) => ({ ...x, copies: ((c + i * 3) % 7) + 1 }));
          for (const cards of [same, mixed]) {
            const sheets = planPostcardPack({ cards, perSheet: per, separateSets: true });
            expect(printed(cards, sheets)).toEqual(cards.map((x) => x.copies));
            expect(postcardPackSheetCount(sheets)).toBe(Math.ceil(postcardPackPieces(cards) / per));
            expect(sheets.every((s) => s.count > 0 && s.cells.length === per)).toBe(true);
          }
        }
  });

  it("nothing to plan", () => {
    expect(planPostcardPack({ cards: [], perSheet: 10, separateSets: true })).toEqual([]);
    expect(planPostcardPack({ cards: set("", 1, 1), perSheet: 0, separateSets: true })).toEqual([]);
  });
});
