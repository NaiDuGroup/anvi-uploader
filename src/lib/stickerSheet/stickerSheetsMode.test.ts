import { describe, expect, it } from "vitest";
import { rectsOverlap, sheetMarkKeepOutRectsMm } from "@/lib/cutContour/marks";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { keepStoredSheetLinePricing } from "@/lib/businessCard/keepStoredSheetLinePricing";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import {
  STICKER_GUILLOTINE_CLEAR_MM,
  STICKER_SHEET_DEFAULTS,
  buildStickerSheetLineData,
  computeStickerMixedLayout,
  computeStickerSheetLayout,
  computeStickerSheetPricing,
  stickerFileSizeColumns,
  stickerLineBySheets,
  stickerLineMixedLayout,
  stickerPackSizesKey,
  stickerPerSheetOf,
  stickerPreviewFromLineData,
  stickerSheetPrintLayout,
  stickerSheetSummaryRu,
  stickerSheetsFromCopies,
  type StickerMixedLayout,
  type StickerMixedPlacement,
  type StickerPackDesign,
  type StickerShape,
  type StickerSheetFormat,
} from "./stickerSheet";

const S = STICKER_SHEET_DEFAULTS;
const PAPER = { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never;
const W = 297;
const PH = 420;

function sheetsLayout(
  designs: StickerPackDesign[],
  opts: { format?: StickerSheetFormat; cut?: boolean; shape?: StickerShape; kaymaMm?: number; minSheets?: number } = {},
): StickerMixedLayout {
  return computeStickerMixedLayout({
    format: opts.format ?? "A4+",
    marginMm: S.marginMm,
    gapMm: S.gapMm,
    cut: opts.cut ?? true,
    shape: opts.shape ?? "circle",
    kaymaMm: opts.kaymaMm ?? 0,
    designs,
    minSheets: opts.minSheets,
    quantityMode: "sheets",
  });
}

function grid(format: StickerSheetFormat, w: number, h: number, shape: StickerShape = "circle", kaymaMm = 0) {
  return computeStickerSheetLayout({ format, widthMm: w, heightMm: h, marginMm: S.marginMm, gapMm: S.gapMm, cut: true, shape, kaymaMm });
}

/** Prod #12112 in print order: 3 cm and 4 cm circles, five A4 sheets each (pieces = 5 × the grid). */
const order12112: StickerPackDesign[] = [
  { id: "a3", widthMm: 30, heightMm: 30, copies: 230 },
  { id: "b4", widthMm: 40, heightMm: 40, copies: 120 },
  { id: "c4", widthMm: 40, heightMm: 40, copies: 120 },
  { id: "d3", widthMm: 30, heightMm: 30, copies: 230 },
];

/** The halves of every A4+ page: [top fileIds, bottom fileIds]. */
function halves(page: StickerMixedPlacement[]): [string[], string[]] {
  return [page.filter((p) => p.yMm < PH / 2).map((p) => p.fileId), page.filter((p) => p.yMm >= PH / 2).map((p) => p.fileId)];
}

describe("«листов» pack layout: one design per sheet", () => {
  it("grid counts per sheet: A4+ 3 cm circle 46, 4 cm 24; A3+ 96 / 54", () => {
    const per = (format: StickerSheetFormat, d: number) =>
      stickerPerSheetOf({ format, shape: "circle", cut: true, marginMm: S.marginMm, gapMm: S.gapMm, widthMm: d, heightMm: d });
    expect([per("A4+", 30), per("A4+", 40), per("A3+", 30), per("A3+", 40)]).toEqual([46, 24, 96, 54]);
  });

  it("prod #12112: 20 A4 halves on 10 A3 pages, every half ONE design in its own grid, designs in file order", () => {
    const l = sheetsLayout(order12112);
    expect(l.strategy).toBe("sheets");
    expect(l.sheets).toBe(20);
    expect(l.pages).toHaveLength(10);
    expect(l.pieces).toBe(700);
    expect(l.unfit).toEqual([]);
    expect(l.mixed).toBe(true);
    expect(l.designSheets).toEqual([
      { id: "a3", sheets: 5, perSheet: 46 },
      { id: "b4", sheets: 5, perSheet: 24 },
      { id: "c4", sheets: 5, perSheet: 24 },
      { id: "d3", sheets: 5, perSheet: 46 },
    ]);
    // Halves in order: a ×5, b ×5, c ×5, d ×5 — page 3 is a 3 cm top and a 4 cm bottom.
    const seq = l.pages.flatMap((p) => halves(p).map((h) => [...new Set(h)]));
    for (const h of seq) expect(h).toHaveLength(1);
    expect(seq.map((h) => h[0])).toEqual([
      ...Array(5).fill("a3"),
      ...Array(5).fill("b4"),
      ...Array(5).fill("c4"),
      ...Array(5).fill("d3"),
    ]);
    const counts = l.pages.map((p) => halves(p).map((h) => h.length));
    expect(counts[2]).toEqual([46, 24]);
    expect(counts[7]).toEqual([24, 46]);
  });

  it("each half is exactly that design's single-size grid (marks, sheet number and guillotine kept clear)", () => {
    const l = sheetsLayout(order12112);
    const g3 = grid("A4+", 30, 30);
    const g4 = grid("A4+", 40, 40);
    const strip = (pl: ReadonlyArray<{ xMm: number; yMm: number; widthMm: number; heightMm: number; rotated: boolean }>) =>
      pl.map((p) => ({ xMm: p.xMm, yMm: p.yMm, widthMm: p.widthMm, heightMm: p.heightMm, rotated: p.rotated }));
    // Page 3 (index 2): top = the 3 cm grid's top half, bottom = the 4 cm grid's bottom half.
    const page = l.pages[2]!;
    expect(strip(page.slice(0, 46))).toEqual(strip(g3.pagePlacements.slice(0, 46)));
    expect(strip(page.slice(46))).toEqual(strip(g4.pagePlacements.slice(24, 48)));
    const keepOut = sheetMarkKeepOutRectsMm(W, PH);
    for (const pg of l.pages) {
      for (const p of pg) {
        const r = { x0: p.xMm, y0: p.yMm, x1: p.xMm + p.widthMm, y1: p.yMm + p.heightMm };
        // Circles are kept off the marks by their outline: the inscribed square never touches a keep-out zone.
        const inset = p.widthMm * (1 - Math.SQRT1_2) / 2;
        const sq = { x0: r.x0 + inset, y0: r.y0 + inset, x1: r.x1 - inset, y1: r.y1 - inset };
        for (const kz of keepOut) expect(rectsOverlap(sq, kz)).toBe(false);
        // Inside the page margin, off the guillotine line by the clearance.
        expect(r.x0).toBeGreaterThanOrEqual(S.marginMm - 1e-6);
        expect(r.x1).toBeLessThanOrEqual(W - S.marginMm + 1e-6);
        const clear = r.y1 <= PH / 2 - STICKER_GUILLOTINE_CLEAR_MM + 1e-6 || r.y0 >= PH / 2 + STICKER_GUILLOTINE_CLEAR_MM - 1e-6;
        expect(clear).toBe(true);
      }
    }
  });

  it("an odd count of A4 halves: the last bottom half stays empty, sheets rounded to pairs", () => {
    const l = sheetsLayout([
      { id: "x", widthMm: 30, heightMm: 30, copies: 2 * 46 },
      { id: "y", widthMm: 40, heightMm: 40, copies: 24 },
    ]);
    expect(l.designSheets!.map((d) => d.sheets)).toEqual([2, 1]);
    expect(l.sheets).toBe(4);
    expect(l.pages).toHaveLength(2);
    expect(halves(l.pages[1]!)).toEqual([Array(24).fill("y"), []]);
  });

  it("pieces that do not fill whole sheets: ⌈pieces ÷ per sheet⌉ sheets, every sheet full", () => {
    const l = sheetsLayout([{ id: "x", widthMm: 30, heightMm: 30, copies: 47 }], { format: "A3+" });
    expect(l.designSheets).toEqual([{ id: "x", sheets: 1, perSheet: 96 }]);
    expect(l.pages[0]).toHaveLength(96);
    const two = sheetsLayout([{ id: "x", widthMm: 30, heightMm: 30, copies: 97 }], { format: "A3+" });
    expect(two.sheets).toBe(2);
    expect(two.pages.map((p) => p.length)).toEqual([96, 96]);
    expect(stickerSheetsFromCopies(230, 46)).toBe(5);
    expect(stickerSheetsFromCopies(231, 46)).toBe(6);
    expect(stickerSheetsFromCopies(1, 46)).toBe(1);
    expect(stickerSheetsFromCopies(5, 0)).toBe(0);
  });

  it("A3+: a page per sheet, each page one design (one size: the ordinary grid, `grid` set)", () => {
    const l = sheetsLayout(
      [
        { id: "a", widthMm: 50, heightMm: 50, copies: 2 * 30 },
        { id: "b", widthMm: 50, heightMm: 50, copies: 1 },
      ],
      { format: "A3+", shape: "rect" },
    );
    const g = grid("A3+", 50, 50, "rect");
    expect(l.mixed).toBe(false);
    expect(l.grid?.cardsPerSheet).toBe(g.cardsPerSheet);
    expect(l.sheets).toBe(3);
    expect(l.pages.map((p) => [...new Set(p.map((x) => x.fileId))])).toEqual([["a"], ["a"], ["b"]]);
    expect(l.pages.every((p) => p.length === g.cardsPerSheet)).toBe(true);
  });

  it("a design that fits no sheet is unfit; a stored line never lays out fewer sheets than stored", () => {
    const l = sheetsLayout([{ id: "big", widthMm: 290, heightMm: 300, copies: 1 }], { shape: "rect" });
    expect(l.unfit).toEqual(["big"]);
    const padded = sheetsLayout([{ id: "x", widthMm: 30, heightMm: 30, copies: 46 }], { minSheets: 4 });
    expect(padded.sheets).toBe(4);
    expect(padded.pages).toHaveLength(2);
    expect(padded.pages[1]).toEqual([]);
  });

  it("deterministic: the same pack gives the same pages", () => {
    expect(JSON.stringify(sheetsLayout(order12112))).toBe(JSON.stringify(sheetsLayout(order12112)));
  });

  it("«штук» unchanged: no mode / «pieces» lays out exactly as before (pooled grid / mixed packing)", () => {
    const base = { format: "A4+" as const, marginMm: S.marginMm, gapMm: S.gapMm, cut: true, shape: "circle" as const, kaymaMm: 0 };
    const before = computeStickerMixedLayout({ ...base, designs: order12112 });
    const pieces = computeStickerMixedLayout({ ...base, designs: order12112, quantityMode: "pieces" });
    expect(pieces).toEqual(before);
    expect(before.strategy).not.toBe("sheets");
    expect(before.designSheets).toBeUndefined();
    // Mixed «штук» mixes logos on a half; «листов» never does.
    expect(before.pages.some((p) => halves(p).some((h) => new Set(h).size > 1))).toBe(true);
  });
});

function build12112(overrides: Partial<Parameters<typeof buildStickerSheetLineData>[0]> = {}) {
  return buildStickerSheetLineData({
    paperSnapshot: PAPER,
    avgPaperCostPerSheet: null,
    shape: "circle",
    widthMm: 30,
    heightMm: 30,
    cut: true,
    format: "A4+",
    quantityMode: "sheets",
    quantity: 700,
    customerType: "retail",
    pooled: true,
    designs: order12112.map((d) => ({ widthMm: d.widthMm, heightMm: d.heightMm, copies: d.copies })),
    ...overrides,
  });
}

/** The stored files of a built line (sizes as `stickerFileSizeColumns` stores them). */
function storedFiles(data: BusinessCardLineData, copies: readonly number[]) {
  return order12112.map((d, i) => ({
    id: `f${i}`,
    fileName: `${i + 1}-${d.id}.png`,
    copies: copies[i]!,
    ...stickerFileSizeColumns(data, { widthMm: d.widthMm, heightMm: d.heightMm }),
  }));
}

describe("«листов» pack line: price, pieces, stored line", () => {
  it("prod #12112 as ONE pack: 20 A4+ = 10 A3+ → tier 40 → 400 lei; 700 pieces (230 / 120 / 120 / 230)", () => {
    const r = build12112();
    if (!r.ok) throw new Error(r.code);
    expect(r.data.sheetsUsed).toBe(20);
    expect(r.data.totalSellPriceMdl).toBe(400);
    expect(r.data.pricePerSheetMdl).toBe(20);
    expect(r.data.quantity).toBe(700);
    expect(r.designCopies).toEqual([230, 120, 120, 230]);
    expect(r.data.stickerSheet).toMatchObject({ quantityMode: "sheets", pooled: true, mixedSizes: true, paperSheetsUsed: 10, tierMinSheets: 10 });
    // Same rule as any line of 20 A4+ sheets.
    expect(computeStickerSheetPricing({ sheets: 20, format: "A4+", cut: true, customerType: "retail" }).totalSellPriceMdl).toBe(400);
  });

  it("the sent pieces are not trusted: each design's pieces = its sheets (⌈sent ÷ per sheet⌉) × per sheet", () => {
    const r = build12112({ quantity: 231 + 120 + 1 + 230, designs: [
      { widthMm: 30, heightMm: 30, copies: 231 },
      { widthMm: 40, heightMm: 40, copies: 120 },
      { widthMm: 40, heightMm: 40, copies: 1 },
      { widthMm: 30, heightMm: 30, copies: 230 },
    ] });
    if (!r.ok) throw new Error(r.code);
    expect(r.designCopies).toEqual([276, 120, 24, 230]);
    expect(r.data.quantity).toBe(650);
    expect(r.data.sheetsUsed).toBe(6 + 5 + 1 + 5 + 1);
  });

  it("one size «листов»: the grid's count per sheet; «штук» packs are not touched (no designCopies)", () => {
    const r = build12112({ quantity: 460, designs: [{ copies: 230 }, { copies: 230 }] });
    if (!r.ok) throw new Error(r.code);
    expect(r.data.cardsPerSheet).toBe(46);
    expect(r.data.sheetsUsed).toBe(10);
    expect(r.data.stickerSheet?.mixedSizes).toBeUndefined();
    const pieces = build12112({ quantityMode: "pieces" });
    if (!pieces.ok) throw new Error(pieces.code);
    expect(pieces.designCopies).toBeUndefined();
    expect(pieces.data.stickerSheet?.quantityMode).toBe("pieces");
  });

  it("a pack sent «листов» without designs is stored in pieces (it cannot be laid out by sheets)", () => {
    const r = build12112({ designs: undefined });
    if (!r.ok) throw new Error(r.code);
    expect(r.data.stickerSheet?.quantityMode).toBe("pieces");
    expect(stickerLineBySheets(r.data.stickerSheet)).toBe(false);
  });

  it("stored line: board / PDF layout from the files = the same pages; preview flags «листов» and the sheets per file", () => {
    const r = build12112();
    if (!r.ok) throw new Error(r.code);
    const data = parseBusinessCardLineData(JSON.parse(JSON.stringify(r.data)))!;
    const files = storedFiles(data, r.designCopies!);
    const fromLine = stickerLineMixedLayout(data, files)!;
    expect(fromLine.strategy).toBe("sheets");
    expect(fromLine.sheets).toBe(20);
    const printed = stickerSheetPrintLayout(data, files)!;
    expect(printed.sheets).toBe(20);
    expect(printed.perSheetChanged).toBe(false);
    expect(printed.mixed?.pages).toHaveLength(10);
    const preview = stickerPreviewFromLineData(data, files)!;
    expect(preview.bySheets).toBe(true);
    expect(preview.pages).toBe(10);
    expect(preview.mixedPages).toHaveLength(10);
    expect(preview.designSheets?.map((d) => [d.id, d.sheets, d.perSheet])).toEqual([
      ["f0", 5, 46],
      ["f1", 5, 24],
      ["f2", 5, 24],
      ["f3", 5, 46],
    ]);
    expect(stickerSheetSummaryRu(data.stickerSheet!)).toContain("по листам: 1 макет на лист");
    // Files in the board's name order: «1-…», «2-…» — every half holds one file.
    for (const page of preview.mixedPages!) for (const h of halves(page)) expect(new Set(h).size).toBeLessThanOrEqual(1);
  });

  it("sizes key: «штук» lines keep their key, «листов» has its own — switching the mode re-prices a stored line", () => {
    const sheets = build12112();
    const pieces = build12112({ quantityMode: "pieces" });
    if (!sheets.ok || !pieces.ok) throw new Error("build");
    expect(stickerPackSizesKey(pieces.data.stickerSheet)).toBe("30x30*460,40x40*240");
    expect(stickerPackSizesKey(sheets.data.stickerSheet)).toBe("sheets:30x30*460,40x40*240");
    expect(stickerPackSizesKey({ pooled: true, quantityMode: "sheets" })).toBe("sheets:");
    expect(stickerPackSizesKey({ pooled: true, quantityMode: "pieces" })).toBe("");
    expect(stickerPackSizesKey({ quantityMode: "sheets" })).toBe("");
    // A stored price stands while the pack is what was sold; switched «штук» → «листов» it is priced anew.
    expect(keepStoredSheetLinePricing(sheets.data, { ...sheets.data, totalSellPriceMdl: 1 }).totalSellPriceMdl).toBe(1);
    const switched = keepStoredSheetLinePricing(sheets.data, { ...pieces.data, quantity: 700, totalSellPriceMdl: 1 });
    expect(switched.stickerSheet?.quantityMode).toBe("sheets");
    expect(switched.totalSellPriceMdl).toBe(400);
  });
});
