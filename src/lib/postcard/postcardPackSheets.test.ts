import { describe, expect, it } from "vitest";
import { landscapeTurnMatrix } from "@/lib/pdf/sheetPageTurn";
import { sheetProductConfig } from "@/lib/sheetProduct/sheetProductConfig";
import { computePostcardLayout, type PostcardSheetFormat } from "./postcard";
import { planPostcardPack } from "./postcardPack";
import {
  POSTCARD_DUPLEX_FLIP,
  asciiSetName,
  backSlotsBehindFronts,
  postcardPackSheetFiles,
  postcardPackSlugText,
  type DuplexFlip,
} from "./postcardPackSheets";

const grid = (w: number, h: number, format: PostcardSheetFormat = "A4+") =>
  computePostcardLayout({ format, trimWidthCm: w, trimHeightCm: h, wholeSheet: false, figuredCut: false });

const GRIDS = {
  "5.5×8, turned slots, 2 × 5": grid(5.5, 8),
  "8×5.5, upright slots, 2 × 5": grid(8, 5.5),
  "A6, upright slots, 2 × 2": grid(10.5, 14.8),
  "A5, turned slots, 1 × 2": grid(14.8, 21),
  "DL, turned slots, 1 × 3": grid(9.9, 21),
  "5×15, bookmarks": grid(5, 15),
  "6×9 on A3+": grid(6, 9, "A3+"),
  "A4, one per sheet": grid(21, 29.7),
} as const;

/**
 * The paper, simulated through the real PDF page transform and independent of
 * the code under test: a front slot's centre → the landscape PDF page → the
 * paper flipped over an edge → the point of the back PDF page lying behind →
 * back to the upright sheet → before the 180° turn of the raster → its slot.
 */
function slotBehind(layout: ReturnType<typeof grid>, frontSlot: number, flip: DuplexFlip): number {
  const W = layout.sheetWidthCm;
  const H = layout.sheetHeightCm;
  const [a, b, c, d, e, f] = landscapeTurnMatrix(W);
  const p = layout.placements[frontSlot]!;
  // PDF space: origin bottom-left, y up. The landscape page is H wide and W high.
  const x = p.xCm + p.widthCm / 2;
  const y = H - (p.yCm + p.heightCm / 2);
  const page = { x: a * x + c * y + e, y: b * x + d * y + f };
  expect(page.x).toBeGreaterThan(0);
  expect(page.x).toBeLessThan(H);
  expect(page.y).toBeGreaterThan(0);
  expect(page.y).toBeLessThan(W);
  // The long edges of the landscape page are its top and bottom: turning over on one keeps x and swaps top / bottom.
  const behind = flip === "long" ? { x: page.x, y: W - page.y } : { x: H - page.x, y: page.y };
  // Inverse of the (rigid) page transform.
  const det = a * d - b * c;
  const sx = (d * (behind.x - e) - c * (behind.y - f)) / det;
  const sy = (-b * (behind.x - e) + a * (behind.y - f)) / det;
  // The raster on the page is the drawn grid turned 180°.
  const drawn = { x: W - sx, y: H - (H - sy) };
  return layout.placements.findIndex(
    (q) => Math.abs(q.xCm + q.widthCm / 2 - drawn.x) < 1e-6 && Math.abs(q.yCm + q.heightCm / 2 - drawn.y) < 1e-6,
  );
}

describe("duplex: every back behind its own front", () => {
  it("assumes what the postcard sheets are made for: back turned 180°, long-edge flip", () => {
    expect(sheetProductConfig("postcard").layoutBackRotateDeg).toBe(180);
    expect(POSTCARD_DUPLEX_FLIP).toBe("long");
  });

  for (const [name, layout] of Object.entries(GRIDS)) {
    for (const flip of ["long", "short"] as const) {
      it(`${name}, ${flip} edge: the slot computed = the slot physically behind`, () => {
        const behind = backSlotsBehindFronts(layout, 180, flip);
        expect(behind).toEqual(layout.placements.map((_, i) => slotBehind(layout, i, flip)));
        // One back per front, none twice.
        expect(new Set(behind).size).toBe(layout.cardsPerSheet);
      });
    }
  }

  it("turned and upright 2 × 5: with the half turn the rows run backwards, the columns stay", () => {
    expect(GRIDS["5.5×8, turned slots, 2 × 5"].rotated).toBe(true);
    expect(GRIDS["8×5.5, upright slots, 2 × 5"].rotated).toBe(false);
    const expected = [8, 9, 6, 7, 4, 5, 2, 3, 0, 1];
    expect(backSlotsBehindFronts(GRIDS["5.5×8, turned slots, 2 × 5"], 180)).toEqual(expected);
    expect(backSlotsBehindFronts(GRIDS["8×5.5, upright slots, 2 × 5"], 180)).toEqual(expected);
    // Without the half turn the columns swap instead.
    expect(backSlotsBehindFronts(GRIDS["5.5×8, turned slots, 2 × 5"], 0)).toEqual([1, 0, 3, 2, 5, 4, 7, 6, 9, 8]);
  });

  it("a partly filled sheet and a card without a back: blank exactly behind them", () => {
    const layout = GRIDS["5.5×8, turned slots, 2 × 5"];
    const cards = Array.from({ length: 7 }, (_, i) => ({ front: `f${i}`, back: i === 3 ? null : `b${i}`, copies: 1, group: "" }));
    const [sheet] = planPostcardPack({ cards, perSheet: 10, separateSets: true });
    const files = postcardPackSheetFiles(sheet!, { cards }, backSlotsBehindFronts(layout, 180));
    expect(files.front).toEqual(["f0", "f1", "f2", "f3", "f4", "f5", "f6", null, null, null]);
    layout.placements.forEach((_, slot) => {
      const back = files.back![slotBehind(layout, slot, POSTCARD_DUPLEX_FLIP)];
      const card = sheet!.cells[slot];
      expect(back).toBe(card == null ? null : cards[card]!.back);
    });
    expect(postcardPackSheetFiles(sheet!, { cards }, null).back).toBeNull();
  });

  it("one shared back: on a partly filled sheet every card has it whichever edge the paper is turned over", () => {
    const layout = GRIDS["5.5×8, turned slots, 2 × 5"];
    const cards = Array.from({ length: 7 }, (_, i) => ({ front: `f${i}`, back: "back", copies: 4, group: "001" }));
    const [sheet] = planPostcardPack({ cards, perSheet: 10, separateSets: true });
    const files = postcardPackSheetFiles(sheet!, { cards }, backSlotsBehindFronts(layout, 180, "long"), backSlotsBehindFronts(layout, 180, "short"));
    for (const flip of ["long", "short"] as const) {
      sheet!.cells.forEach((c, slot) => {
        if (c != null) expect(files.back![slotBehind(layout, slot, flip)]).toBe("back");
      });
    }
    // Different backs keep to the workshop's flip only: a second copy could land behind another card.
    const own = cards.map((c, i) => ({ ...c, back: `b${i}` }));
    const plain = postcardPackSheetFiles(sheet!, { cards: own }, backSlotsBehindFronts(layout, 180));
    expect(postcardPackSheetFiles(sheet!, { cards: own }, backSlotsBehindFronts(layout, 180), backSlotsBehindFronts(layout, 180, "short"))).toEqual(plain);
  });
});

describe("slug", () => {
  it("names the set in Latin letters, short", () => {
    const base = { orderNumber: 11956, lineNumber: 1, sizeSlug: "5.5x8cm", quantity: 128, sheet: 3, sheets: 16 };
    expect(postcardPackSlugText({ ...base, group: "001" })).toBe("#11956.1  001  5.5x8cm x128  sheet 3/16");
    expect(postcardPackSlugText({ ...base, group: null })).toBe("#11956.1  mix  5.5x8cm x128  sheet 3/16");
    expect(postcardPackSlugText({ ...base, group: "" })).toBe("#11956.1  5.5x8cm x128  sheet 3/16");
    expect(asciiSetName("Набор «Жёлтый» 2")).toBe("Nabor Zheltyy 2");
    expect(asciiSetName("mapă roșie")).toBe("mapa rosie");
    expect(asciiSetName("a".repeat(60))).toHaveLength(24);
    expect(asciiSetName("Набор «Жёлтый» 2 — очень длинное имя папки")).toMatch(/^[\x20-\x7e]{1,24}$/);
  });
});
