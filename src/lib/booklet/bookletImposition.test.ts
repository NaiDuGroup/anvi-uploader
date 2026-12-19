import { describe, expect, it } from "vitest";
import { landscapeTurnMatrix } from "@/lib/pdf/sheetPageTurn";
import {
  BACK_TURN,
  FRONT_TURN,
  UP,
  backSlotsBehind,
  bookletFileName,
  bookletGeometry,
  bookletPageRoles,
  bookletSlugPlacement,
  bookletSlugText,
  contentTurn,
  planBooklet,
  spineDirection,
  turnVector,
  type BookletSlotContent,
  type RectMm,
  type Vec,
} from "./bookletImposition";

const geometry = bookletGeometry();

// ─── The landscape PDF page, derived from the real page transform ──────────
//
// The PDF draws the portrait sheet (mm here, PDF y up) through
// `landscapeTurnMatrix`; below everything is in LANDSCAPE page coordinates,
// mm, top-left origin, y down: W = 320 wide, H = 225 high.

const [ma, mb, mc, md, me, mf] = landscapeTurnMatrix(geometry.sheetWidthMm);
const PAGE_W = geometry.sheetHeightMm;
const PAGE_H = geometry.sheetWidthMm;

/** Portrait sheet point (y down) → landscape page point (y down). */
function pagePoint(x: number, y: number): Vec {
  const X = x;
  const Y = geometry.sheetHeightMm - y; // PDF y up
  const lx = ma * X + mc * Y + me;
  const ly = mb * X + md * Y + mf; // PDF y up on the landscape page
  return { x: lx, y: PAGE_H - ly };
}

/** Portrait sheet direction (y down) → landscape page direction (y down). */
function pageVector(v: Vec): Vec {
  const o = pagePoint(0, 0);
  const p = pagePoint(v.x, v.y);
  return { x: p.x - o.x || 0, y: p.y - o.y || 0 };
}

/** Slot rect on the landscape page. */
function pageRect(r: RectMm): RectMm {
  const a = pagePoint(r.xMm, r.yMm);
  const b = pagePoint(r.xMm + r.widthMm, r.yMm + r.heightMm);
  return { xMm: Math.min(a.x, b.x), yMm: Math.min(a.y, b.y), widthMm: Math.abs(b.x - a.x), heightMm: Math.abs(b.y - a.y) };
}

/**
 * The sheet turned over like a book page, about the page's vertical axis: a
 * point (x, y) of the BACK page lies behind the front point (W − x, y).
 */
const behindPoint = (p: Vec): Vec => ({ x: PAGE_W - p.x, y: p.y });
/** A back-page direction, seen through the paper from the front. */
const behindVector = (v: Vec): Vec => ({ x: -v.x || 0, y: v.y });

const PAGE_UP: Vec = { x: 0, y: -1 };
const PAGE_LEFT: Vec = { x: -1, y: 0 };
const PAGE_RIGHT: Vec = { x: 1, y: 0 };

/** Which slot of a page contains the landscape point. */
function slotAt(p: Vec): number {
  return geometry.slots.findIndex((r) => {
    const q = pageRect(r);
    return p.x > q.xMm && p.x < q.xMm + q.widthMm && p.y > q.yMm && p.y < q.yMm + q.heightMm;
  });
}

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

describe("duplex physics: no upside-down page, every back behind its own front", () => {
  it("the PDF page is the sheet laid landscape: 320 × 225, slot 0 on the right, slot 1 on the left", () => {
    expect(pageRect({ xMm: 0, yMm: 0, widthMm: geometry.sheetWidthMm, heightMm: geometry.sheetHeightMm })).toEqual({
      xMm: 0,
      yMm: 0,
      widthMm: 320,
      heightMm: 225,
    });
    const [s0, s1] = geometry.slots.map(pageRect);
    expect(s0!.xMm).toBeGreaterThan(160 - 1e-9);
    expect(s1!.xMm + s1!.widthMm).toBeLessThan(160 + 1e-9);
    // Two A5 portrait + bleed side by side.
    expect(s0!.widthMm).toBe(152);
    expect(s0!.heightMm).toBe(214);
  });

  it("fronts and backs both stand upright on the PDF page (head up); backs behind the opposite half", () => {
    expect(FRONT_TURN).toBe(-1);
    expect(BACK_TURN).toBe(FRONT_TURN);
    expect(pageVector(turnVector(contentTurn("front"), UP))).toEqual(PAGE_UP);
    expect(pageVector(turnVector(contentTurn("back"), UP))).toEqual(PAGE_UP);
    expect(backSlotsBehind(geometry)).toEqual([1, 0]);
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
              // The back-page slot physically behind this front slot: its centre, turned over.
              const r = pageRect(frontRect);
              const centre = { x: r.xMm + r.widthMm / 2, y: r.yMm + r.heightMm / 2 };
              const backSlot = slotAt(behindPoint(centre));
              expect(backSlot).toBeGreaterThanOrEqual(0);
              expect(backSlot).not.toBe(frontSlot);
              const back = sheet.back![backSlot];
              if (!front) {
                expect(back).toBeNull();
                return;
              }
              expect(back).not.toBeNull();
              // The same leaf on both sides.
              expect(back!.leaf).toBe(front.leaf);
              expect(back!.pile).toBe(front.pile);
              expect(front.side).toBe("front");
              expect(back!.side).toBe("back");

              // Heads: both up on their own PDF page — no upside-down page …
              const headFront = pageVector(turnVector(contentTurn(front.side), UP));
              const headBack = pageVector(turnVector(contentTurn(back!.side), UP));
              expect(headFront).toEqual(PAGE_UP);
              expect(headBack).toEqual(PAGE_UP);
              // … and the same physical edge of the leaf (the head stays put in a book-like turn).
              expect(behindVector(headBack)).toEqual(headFront);

              // Spines: front on the reader's left; after the book-like turn the back page
              // is what the reader sees, spine on the right — the same physical edge.
              const spineFront = pageVector(spineDirection(front));
              const spineBack = pageVector(spineDirection(back!));
              expect(spineFront).toEqual(PAGE_LEFT);
              expect(spineBack).toEqual(PAGE_RIGHT);
              expect(behindVector(spineBack)).toEqual(spineFront);
            });
          }
        });
      }
    }
  }

  it("covers: head up, spine left (back cover: right, seen from outside)", () => {
    expect(pageVector(turnVector(contentTurn("front"), UP))).toEqual(PAGE_UP);
    expect(pageVector(spineDirection({ kind: "cover", side: "front" }))).toEqual(PAGE_LEFT);
    expect(pageVector(spineDirection({ kind: "backCover", side: "front" }))).toEqual(PAGE_RIGHT);
  });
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
      [[2, 8], [9, 3]],
      [[4, 10], [11, 5]],
      [[6, "-"], ["-", 7]],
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
