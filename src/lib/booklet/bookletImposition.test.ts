import { describe, expect, it } from "vitest";
import { landscapeTurnMatrix } from "@/lib/pdf/sheetPageTurn";
import {
  BACK_TURN,
  FRONT_TURN,
  UP,
  LEFT,
  RIGHT,
  backSlotsBehind,
  bookletFileName,
  bookletGeometry,
  bookletPageRoles,
  bookletSlugPlacement,
  bookletSlugText,
  bookletTurns,
  contentTurn,
  planBooklet,
  spineDirection,
  turnVector,
  type BookletSlotContent,
  type QuarterTurn,
  type RectMm,
  type Vec,
} from "./bookletImposition";
import type { BookletOrientation } from "./bookletSource";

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

// ─── Both orientations: the leaf turned over its spiral ────────────────────

/**
 * The reader turns a leaf over its spiral: a rotation of half a turn about
 * the spine, an axis parallel to the page's head. A direction in the leaf
 * (front view) keeps its component along the axis, the rest flips.
 */
function turnLeafOver(axis: Vec, v: Vec): Vec {
  const along = axis.x * v.x + axis.y * v.y;
  return { x: 2 * along * axis.x - v.x || 0, y: 2 * along * axis.y - v.y || 0 };
}

/** Page direction (upright page coordinates) as drawn on its own PDF page. */
const drawn = (turn: QuarterTurn, v: Vec): Vec => pageVector(turnVector(turn, v));

/** Midpoint of the slot edge (PDF page, mm) in direction `dir` from the slot centre. */
function edgeMidpoint(slot: number, dir: Vec): Vec {
  const r = pageRect(geometry.slots[slot]!);
  return { x: r.xMm + r.widthMm / 2 + (dir.x * r.widthMm) / 2, y: r.yMm + r.heightMm / 2 + (dir.y * r.heightMm) / 2 };
}

const ORIENTATIONS: BookletOrientation[] = ["portrait", "landscape"];

describe("landscape booklet: same sheet, slots and PDF page; page unturned in its slot", () => {
  const landscape = bookletGeometry("landscape");

  it("only the upright page trim changes: 210 × 148, sheet and slots as the portrait booklet's", () => {
    expect(landscape.orientation).toBe("landscape");
    expect([landscape.trimWidthMm, landscape.trimHeightMm]).toEqual([210, 148]);
    expect([geometry.trimWidthMm, geometry.trimHeightMm]).toEqual([148, 210]);
    expect(landscape.slots).toEqual(geometry.slots);
    expect(landscape.block).toEqual(geometry.block);
    expect(backSlotsBehind(landscape)).toEqual([1, 0]);
  });

  it("derives the turns: front as it is (head right on the PDF page), back half a turn (head left)", () => {
    expect(bookletTurns("portrait")).toEqual({ front: FRONT_TURN, back: BACK_TURN });
    expect(bookletTurns("landscape")).toEqual({ front: 0, back: 2 });
    expect(drawn(contentTurn("front", "landscape"), UP)).toEqual(PAGE_RIGHT);
    expect(drawn(contentTurn("back", "landscape"), UP)).toEqual(PAGE_LEFT);
    // Spine (left short edge) at the top of the PDF page on both sides.
    expect(pageVector(spineDirection({ kind: "inner", side: "front" }, "landscape"))).toEqual(PAGE_UP);
    expect(pageVector(spineDirection({ kind: "inner", side: "back" }, "landscape"))).toEqual(PAGE_UP);
    // The page fills its slot unturned: 210 wide and 148 high on the portrait sheet.
    const slot = landscape.slots[0];
    expect(slot.widthMm - 2 * landscape.bleedMm).toBe(landscape.trimWidthMm);
    expect(slot.heightMm - 2 * landscape.bleedMm).toBe(landscape.trimHeightMm);
  });

  it("the spiral edge is the 148 mm edge in a landscape booklet, the 210 mm edge in a portrait one", () => {
    const spineEdgeLength = (o: BookletOrientation) => {
      const g = bookletGeometry(o);
      const spine = spineDirection({ kind: "inner", side: "front" }, o);
      // The spine edge runs across the spine direction: its length is the slot's extent that way.
      return Math.abs(spine.x) === 1 ? g.slots[0].heightMm - 2 * g.bleedMm : g.slots[0].widthMm - 2 * g.bleedMm;
    };
    expect(spineEdgeLength("landscape")).toBe(148);
    expect(spineEdgeLength("portrait")).toBe(210);
  });

  it("slugs sit in the sheet margin, clear of every trim and bleed (same slots)", () => {
    for (const slot of [0, 1]) {
      const at = bookletSlugPlacement(landscape, slot)!;
      expect(at).toEqual(bookletSlugPlacement(geometry, slot));
      const ascent = (0.718 * at.sizePt * 25.4) / 72;
      const descent = (0.207 * at.sizePt * 25.4) / 72;
      for (const r of landscape.slots) {
        const clear = at.yMm + descent <= r.yMm || at.yMm - ascent >= r.yMm + r.heightMm;
        expect(clear).toBe(true);
      }
    }
  });

  it("landscape slug text and file names say so; portrait ones are unchanged", () => {
    const content: BookletSlotContent = { kind: "inner", page: 3, leaf: 2, side: "back", pile: "A" };
    expect(bookletSlugText(content, { sheet: 1, sheets: 6, pageCount: 12, orientation: "landscape" })).toBe(
      "p.4 | leaf 2 back | sheet 2/6 | pile A | landscape booklet 12p, spiral on short edge",
    );
    expect(bookletSlugText(content, { sheet: 1, sheets: 6, pageCount: 12, orientation: "portrait" })).toBe(
      "p.4 | leaf 2 back | sheet 2/6 | pile A | booklet 12p",
    );
    expect(bookletFileName({ pageCount: 12, copies: 1, part: "block", sheets: 3, orientation: "landscape" })).toBe(
      "booklet-a5-landscape-12p-1pcs-block-3sheets.pdf",
    );
    expect(bookletFileName({ pageCount: 12, copies: 1, part: "block", sheets: 3, orientation: "portrait" })).toBe(
      "booklet-a5-12p-1pcs-block-3sheets.pdf",
    );
  });
});

describe("duplex physics, both orientations: turn the leaf over its spiral and read the back", () => {
  for (const orientation of ORIENTATIONS) {
    for (const N of [3, 7, 12, 51] as const) {
      for (const copies of [1, 2] as const) {
        it(`${orientation} N=${N} copies=${copies}`, () => {
          const plan = planBooklet({ pageCount: N, backCover: false, copies });
          const turns = bookletTurns(orientation);
          for (const sheet of plan.block!.sheets) {
            geometry.slots.forEach((frontRect, frontSlot) => {
              const front = sheet.front[frontSlot];
              if (!front) return;
              // (a) The back of this leaf is in the back-page slot behind this front slot.
              const r = pageRect(frontRect);
              const backSlot = slotAt(behindPoint({ x: r.xMm + r.widthMm / 2, y: r.yMm + r.heightMm / 2 }));
              const back = sheet.back![backSlot]!;
              expect(back).toMatchObject({ leaf: front.leaf, side: "back" });

              // Front as the reader holds it: head = reader's up, right = reader's right.
              const headFront = drawn(turns.front, UP);
              const rightFront = drawn(turns.front, RIGHT);
              const spineFront = pageVector(spineDirection(front, orientation));
              // The spiral is on the reader's left of the front.
              expect(spineFront).toEqual(drawn(turns.front, LEFT));

              // (b) Turn the leaf over its spiral (axis parallel to the head): the back reads upright.
              const seen = (v: Vec) => turnLeafOver(headFront, behindVector(drawn(turns.back, v)));
              expect(seen(UP)).toEqual(headFront);
              expect(seen(RIGHT)).toEqual(rightFront);

              // (c) The binding edges coincide: same physical edge of the leaf, same place on the sheet.
              const spineBack = pageVector(spineDirection(back, orientation));
              expect(behindVector(spineBack)).toEqual(spineFront);
              const frontEdge = edgeMidpoint(frontSlot, spineFront);
              const backEdge = behindPoint(edgeMidpoint(backSlot, spineBack));
              expect(backEdge.x).toBeCloseTo(frontEdge.x, 6);
              expect(backEdge.y).toBeCloseTo(frontEdge.y, 6);
            });
          }
        });
      }
    }
  }

  it("covers (one-sided): front cover spine on the reader's left, back cover (seen from outside) on the right", () => {
    for (const orientation of ORIENTATIONS) {
      const t = contentTurn("front", orientation);
      expect(pageVector(spineDirection({ kind: "cover", side: "front" }, orientation))).toEqual(drawn(t, LEFT));
      expect(pageVector(spineDirection({ kind: "backCover", side: "front" }, orientation))).toEqual(drawn(t, RIGHT));
    }
  });

  it("cut and stack does not depend on the orientation: the plan has none", () => {
    // Same slots, same piles: the leaves of slot 0 (pile A) go on top of slot 1 (pile B) either way.
    expect(assembledLeaves(12, true, 1)).toEqual([[1, 2, 3, 4, 5]]);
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
