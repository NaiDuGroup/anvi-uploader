import { describe, expect, it } from "vitest";
import {
  BACK_TURN,
  FRONT_TURN,
  UP,
  bookletFileName,
  bookletGeometry,
  bookletPageRoles,
  bookletSlugPlacement,
  bookletSlugText,
  contentTurn,
  planBooklet,
  rectBehind,
  spineDirection,
  throughPaper,
  turnVector,
  type BookletSlotContent,
  type Vec,
} from "./bookletImposition";

const geometry = bookletGeometry();
const same = (a: Vec, b: Vec) => a.x === b.x && a.y === b.y;

/** Reader's right when `head` points up (sheet coordinates, y down). */
const rightOf = (head: Vec): Vec => ({ x: -head.y || 0, y: head.x });
/** Turning a leaf 180° about an in-plane axis `n` (unit, axis-aligned): along n stays, across flips. */
const turnAbout = (n: Vec, v: Vec): Vec => (n.x !== 0 ? { x: v.x, y: -v.y || 0 } : { x: -v.x || 0, y: v.y });

const N_LIST = [1, 2, 3, 4, 7, 50, 51, 100] as const;
const COPIES = [1, 2, 3] as const;

describe("A5 flyer geometry", () => {
  it("is the A5 flyer sheet: A4+ portrait, two turned A5 + 2 mm bleed, gap 0, centred", () => {
    expect(geometry.sheetWidthMm).toBe(225);
    expect(geometry.sheetHeightMm).toBe(320);
    expect(geometry.bleedMm).toBe(2);
    expect(geometry.slots).toEqual([
      { xMm: 5.5, yMm: 8, widthMm: 214, heightMm: 152 },
      { xMm: 5.5, yMm: 160, widthMm: 214, heightMm: 152 },
    ]);
    expect(geometry.block).toEqual({ xMm: 5.5, yMm: 8, widthMm: 214, heightMm: 304 });
  });

  it("puts a slug in the 8 mm margin above / below the block, ≥ 4.5 mm from the edge, clear of the bleed", () => {
    const top = bookletSlugPlacement(geometry, 0)!;
    const bottom = bookletSlugPlacement(geometry, 1)!;
    const ascent = (0.718 * top.sizePt * 25.4) / 72;
    const descent = (0.207 * top.sizePt * 25.4) / 72;
    expect(top.yMm - ascent).toBeGreaterThanOrEqual(4.5);
    expect(top.yMm + descent).toBeLessThan(8);
    expect(bottom.yMm - ascent).toBeGreaterThan(312);
    expect(320 - (bottom.yMm + descent)).toBeGreaterThanOrEqual(4.5);
  });

  it("drops the slug where the margin is too narrow", () => {
    const tight = { ...geometry, slots: [{ ...geometry.slots[0], yMm: 6 }, geometry.slots[1]] as typeof geometry.slots };
    expect(bookletSlugPlacement(tight, 0)).toBeNull();
  });
});

describe("page roles", () => {
  it("P1 cover, then leaves front/back, last page back cover when ticked", () => {
    expect(bookletPageRoles(5, false)).toEqual([
      { kind: "cover" },
      { kind: "inner", leaf: 1, side: "front" },
      { kind: "inner", leaf: 1, side: "back" },
      { kind: "inner", leaf: 2, side: "front" },
      { kind: "inner", leaf: 2, side: "back" },
    ]);
    expect(bookletPageRoles(5, true).at(-1)).toEqual({ kind: "backCover" });
    expect(bookletPageRoles(5, true)[3]).toEqual({ kind: "inner", leaf: 2, side: "front" });
    // One page cannot be both covers.
    expect(bookletPageRoles(1, true)).toEqual([{ kind: "cover" }]);
  });
});

describe("duplex physics: every back lies behind its own front, upright after a book-like turn", () => {
  it("fronts head left with the spine on the left; backs head right with the spine on the right", () => {
    expect(FRONT_TURN).toBe(-1);
    expect(BACK_TURN).toBe(1);
    const headFront = turnVector(FRONT_TURN, UP);
    const headBack = turnVector(BACK_TURN, UP);
    expect(headFront).toEqual({ x: -1, y: 0 });
    expect(headBack).toEqual({ x: 1, y: 0 });
  });

  for (const backCover of [false, true]) {
    for (const N of N_LIST) {
      for (const copies of COPIES) {
        it(`N=${N} copies=${copies} backCover=${backCover}`, () => {
          const plan = planBooklet({ pageCount: N, backCover, copies });
          for (const sheet of plan.block?.sheets ?? []) {
            expect(sheet.back).not.toBeNull();
            geometry.slots.forEach((frontRect, frontSlot) => {
              const front = sheet.front[frontSlot];
              // The rect of the back page physically behind this front slot.
              const behindRect = rectBehind(frontRect, geometry.sheetWidthMm);
              const backSlot = geometry.slots.findIndex((r) => r.xMm === behindRect.xMm && r.yMm === behindRect.yMm);
              expect(backSlot).toBeGreaterThanOrEqual(0);
              const back = sheet.back![backSlot];
              if (!front) {
                expect(back).toBeNull();
                return;
              }
              expect(back).not.toBeNull();
              expect(back!.leaf).toBe(front.leaf);
              expect(front.side).toBe("front");
              expect(back!.side).toBe("back");

              // Book-like turn: the leaf turns 180° about its spine, which runs along the head.
              const headFront = turnVector(contentTurn(front.side), UP);
              const spineFront = spineDirection(front);
              expect(same(spineFront, { x: -rightOf(headFront).x || 0, y: -rightOf(headFront).y || 0 })).toBe(true);

              const headBackSeen = turnAbout(headFront, throughPaper(turnVector(contentTurn(back!.side), UP)));
              const spineBackSeen = turnAbout(headFront, throughPaper(spineDirection(back!)));
              // Still upright: the head where it was …
              expect(headBackSeen).toEqual(headFront);
              // … and the spine on the reader's right, as on a left-bound book's back page.
              expect(spineBackSeen).toEqual(rightOf(headFront));
              // Same physical edge as the front's spine.
              expect(throughPaper(spineDirection(back!))).toEqual(spineFront);
            });
          }
        });
      }
    }
  }
});

/** Leaves in the order the operator ends up with. */
function assembledLeaves(N: number, backCover: boolean, copies: number): number[][] {
  const plan = planBooklet({ pageCount: N, backCover, copies });
  if (!plan.block) return [];
  const piles: number[][] = [[], []];
  for (const sheet of plan.block.sheets) {
    sheet.front.forEach((c, slot) => {
      if (c) piles[slot]!.push(c.leaf);
    });
  }
  // Cut and stack: pile 1 (slot 1) on top of pile 2; pairs: every pile a whole block.
  return plan.block.mode === "stack" ? [[...piles[0]!, ...piles[1]!]] : piles;
}

describe("imposition", () => {
  for (const backCover of [false, true]) {
    for (const N of N_LIST) {
      for (const copies of COPIES) {
        it(`N=${N} copies=${copies} backCover=${backCover}: every page once per book, in order`, () => {
          const plan = planBooklet({ pageCount: N, backCover, copies });
          const hasBack = backCover && N >= 2;
          const innerPages = N - 1 - (hasBack ? 1 : 0);
          const L = Math.ceil(innerPages / 2);
          expect(plan.leaves).toHaveLength(L);
          expect(plan.backCover).toBe(hasBack);

          // Leaves: front = next page, back = the one after, last back blank when odd.
          plan.leaves.forEach((leaf, i) => {
            expect(leaf.leaf).toBe(i + 1);
            expect(leaf.front).toBe(1 + 2 * i);
            expect(leaf.back).toBe(1 + 2 * i + 1 <= innerPages ? 2 + 2 * i : null);
          });

          if (L === 0) {
            expect(plan.block).toBeNull();
          } else if (copies === 1) {
            const S = Math.ceil(L / 2);
            expect(plan.block!.mode).toBe("stack");
            expect(plan.block!.sheets).toHaveLength(S);
            expect(plan.block!.runs).toBe(1);
            plan.block!.sheets.forEach((sheet, s) => {
              expect(sheet.front[0]?.leaf).toBe(s + 1);
              expect(sheet.front[0]?.pile).toBe("A");
              expect(sheet.front[1]?.leaf ?? null).toBe(s + S < L ? s + S + 1 : null);
              if (sheet.front[1]) expect(sheet.front[1].pile).toBe("B");
            });
            const books = assembledLeaves(N, backCover, copies);
            expect(books).toEqual([Array.from({ length: L }, (_, i) => i + 1)]);
          } else {
            expect(plan.block!.mode).toBe("pairs");
            expect(plan.block!.sheets).toHaveLength(L);
            expect(plan.block!.runs).toBe(Math.ceil(copies / 2));
            expect(plan.block!.booksMade).toBe(2 * Math.ceil(copies / 2));
            expect(plan.extraBooks).toBe(copies % 2);
            const books = assembledLeaves(N, backCover, copies);
            for (const book of books) expect(book).toEqual(Array.from({ length: L }, (_, i) => i + 1));
          }

          // Every inner page printed exactly once per block (blank backs aside).
          const printed: number[] = [];
          for (const sheet of plan.block?.sheets ?? []) {
            const seen = new Set<number>();
            for (const c of [...sheet.front, ...(sheet.back ?? [])]) {
              if (c?.page != null && (copies === 1 || !seen.has(c.page))) {
                printed.push(c.page);
                seen.add(c.page);
              }
            }
          }
          expect(printed.sort((a, b) => a - b)).toEqual(Array.from({ length: innerPages }, (_, i) => i + 1));

          // Covers: one-sided.
          for (const sheet of plan.cover.sheets) expect(sheet.back).toBeNull();
          const coverSheet = plan.cover.sheets[0]!;
          expect(coverSheet.front[0]).toMatchObject({ kind: "cover", page: 0 });
          if (hasBack) {
            expect(coverSheet.front[1]).toMatchObject({ kind: "backCover", page: N - 1 });
            expect(plan.cover.runs).toBe(copies);
          } else if (copies === 1) {
            expect(coverSheet.front[1]).toBeNull();
            expect(plan.cover.runs).toBe(1);
          } else {
            expect(coverSheet.front[1]).toMatchObject({ kind: "cover", page: 0 });
            expect(plan.cover.runs).toBe(Math.ceil(copies / 2));
          }
        });
      }
    }
  }

  it("12 pages, back cover, 1 copy: 10 inner pages → 5 leaves on 3 sheets", () => {
    const plan = planBooklet({ pageCount: 12, backCover: true, copies: 1 });
    const pages = (side: (BookletSlotContent | null)[] | null) => side!.map((c) => (c ? (c.page == null ? "blank" : c.page + 1) : "-"));
    expect(plan.block!.sheets.map((s) => [pages(s.front), pages(s.back)])).toEqual([
      [[2, 8], [3, 9]],
      [[4, 10], [5, 11]],
      [[6, "-"], [7, "-"]],
    ]);
  });

  it("9 pages, no back cover, 1 copy: the last leaf has a blank back", () => {
    const plan = planBooklet({ pageCount: 10, backCover: false, copies: 1 });
    // 9 inner pages → 5 leaves, leaf 5 = p.10 / blank.
    expect(plan.leaves.at(-1)).toEqual({ leaf: 5, front: 9, back: null });
    const last = plan.block!.sheets.find((s) => s.front.some((c) => c?.leaf === 5))!;
    expect(last.back!.find((c) => c?.leaf === 5)).toMatchObject({ page: null, side: "back" });
  });
});

describe("slug text and file names", () => {
  it("names the page, leaf, sheet and pile in ASCII", () => {
    const text = bookletSlugText({ kind: "inner", page: 3, leaf: 2, side: "back", pile: "A" }, { sheet: 1, sheets: 6, pageCount: 12 });
    expect(text).toBe("p.4 | leaf 2 back | sheet 2/6 | pile A | booklet 12p");
    expect(bookletSlugText({ kind: "inner", page: null, leaf: 5, side: "back" }, { sheet: 4, sheets: 5, pageCount: 10 })).toBe(
      "blank | leaf 5 back | sheet 5/5 | booklet 10p",
    );
    expect(bookletSlugText({ kind: "cover", page: 0, leaf: 0, side: "front" }, { sheet: 0, sheets: 1, pageCount: 10 })).toMatch(/^p\.1 front cover/);
  });

  it("builds the ASCII download names", () => {
    expect(bookletFileName({ pageCount: 12, copies: 1, part: "block", sheets: 3 })).toBe("booklet-a5-12p-1pcs-block-3sheets.pdf");
    expect(bookletFileName({ pageCount: 12, copies: 3, part: "cover", sheets: 1 })).toBe("booklet-a5-12p-3pcs-cover-1sheets.pdf");
  });
});
