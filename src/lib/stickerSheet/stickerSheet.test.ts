import { describe, expect, it } from "vitest";
import {
  STICKER_SHEET_DEFAULTS,
  buildStickerSheetLineData,
  computeStickerSheetLayout,
  computeStickerSheetPricing,
  isStickerSheetPaper,
  parseStickerSheetSettings,
  sheetLineClicksPerSide,
  sheetLinePaperSheets,
  sheetLineTonerClicks,
  normalizeStickerSheetFormat,
  stickerRoundSheets,
  stickerSheetSummaryRu,
  stickerSheetsForQuantity,
  stickerPreviewFromLineData,
  stickerSheetPrintLayout,
  STICKER_LAYOUT_PAGE_MM,
  stickerPagesForSheets,
  stickerCutModeOf,
  stickerAutoCutMode,
  stickerDoesNotFitMessageRu,
  stickerArtAspectMismatch,
} from "./stickerSheet";
import { rectsOverlap, sheetMarkKeepOutRectsMm } from "@/lib/cutContour/marks";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { stickerLineInputSchema } from "@/lib/validations";
import { keepStoredSheetLinePricing } from "@/lib/businessCard/keepStoredSheetLinePricing";

const perSheet = (
  w: number,
  h: number,
  format: "A3+" | "A4+" = "A3+",
  opts: { cut?: boolean; shape?: "circle" | "rect" } = {},
) =>
  computeStickerSheetLayout({
    format,
    widthMm: w,
    heightMm: h,
    marginMm: STICKER_SHEET_DEFAULTS.marginMm,
    gapMm: 3,
    cut: opts.cut ?? true,
    shape: opts.shape,
  }).cardsPerSheet;

describe("sticker sheet layout page: A3 297×420 (A4+ = its halves), 5 mm margin, 3 mm gap", () => {
  it("lays out on the A3 page, not the SRA3+ paper; A4+ on the same page, two halves; default margin 5 mm", () => {
    expect(STICKER_SHEET_DEFAULTS.marginMm).toBe(5);
    expect(STICKER_LAYOUT_PAGE_MM["A3+"]).toMatchObject({ widthMm: 297, heightMm: 420 });
    expect(STICKER_LAYOUT_PAGE_MM["A4+"]).toMatchObject({ widthMm: 297, heightMm: 420 });
    const l = computeStickerSheetLayout({ format: "A3+", widthMm: 30, heightMm: 30, marginMm: 5, gapMm: 3, cut: true });
    expect([l.sheetWidthCm, l.sheetHeightCm]).toEqual([29.7, 42]);
    expect(l.pagePlacements).toHaveLength(l.cardsPerSheet);
    const a4 = computeStickerSheetLayout({ format: "A4+", widthMm: 30, heightMm: 30, marginMm: 5, gapMm: 3, cut: true });
    expect([a4.sheetWidthCm, a4.sheetHeightCm]).toEqual([29.7, 42]);
    expect(a4.pagePlacements).toHaveLength(2 * a4.cardsPerSheet);
    expect(stickerPagesForSheets(6, "A4+")).toBe(3);
    expect(stickerPagesForSheets(6, "A3+")).toBe(6);
  });
  it("A4+: no sticker within 3 mm of the middle line; the halves mirror each other", () => {
    for (const [w, h] of [[30, 30], [90, 20], [50, 33], [65, 65], [100, 90]] as const) {
      const l = computeStickerSheetLayout({ format: "A4+", widthMm: w, heightMm: h, marginMm: 5, gapMm: 3, cut: true });
      const top = l.pagePlacements.filter((p) => p.yMm < 210);
      const bottom = l.pagePlacements.filter((p) => p.yMm >= 210);
      expect(top).toHaveLength(l.cardsPerSheet);
      expect(bottom).toHaveLength(l.cardsPerSheet);
      for (const p of top) expect(p.yMm + p.heightMm).toBeLessThanOrEqual(207 + 1e-6);
      for (const p of bottom) expect(p.yMm).toBeGreaterThanOrEqual(213 - 1e-6);
    }
  });
  it("counts the sample sizes (after → before on SRA3+)", () => {
    expect(perSheet(90, 20)).toBe(51); // #11669: 54 → 51, 50 pcs still one sheet
    expect(perSheet(50, 33)).toBe(56); // #11637: 64 → 56
    expect(perSheet(30, 30)).toBe(96); // 112
    expect(perSheet(50, 50)).toBe(35); // 40
    expect(perSheet(70, 70)).toBe(15); // 20
    expect(perSheet(65, 65, "A3+", { shape: "circle" })).toBe(23); // 24
    expect(perSheet(100, 35)).toBe(27); // 28
    expect(perSheet(145, 210)).toBe(2); // 2
    expect(perSheet(30, 30, "A4+")).toBe(46); // 48 (own A4+ page) → 46 per half of the A3 page
  });
  it("a circle is tested by its outline: its cell corner may cover a mark", () => {
    expect(perSheet(65, 65, "A3+", { shape: "circle" })).toBeGreaterThan(perSheet(65, 65));
  });
  it("tries both orientations", () => {
    // 140×60: upright 2 cols × 6 rows = 12.
    expect(perSheet(140, 60)).toBe(12);
    expect(perSheet(90, 50)).toBe(perSheet(50, 90));
  });
  it("keeps the grid inside the page margin", () => {
    const l = computeStickerSheetLayout({ format: "A3+", widthMm: 65, heightMm: 65, marginMm: 5, gapMm: 3, cut: true });
    for (const p of l.placements) {
      expect(p.xCm).toBeGreaterThanOrEqual(0.5 - 1e-9);
      expect(p.yCm).toBeGreaterThanOrEqual(0.5 - 1e-9);
      expect(p.xCm + p.widthCm).toBeLessThanOrEqual(29.7 - 0.5 + 1e-9);
      expect(p.yCm + p.heightCm).toBeLessThanOrEqual(42 - 0.5 + 1e-9);
    }
  });
  it("0 when it does not fit; A4+ 200×295 does not fit a half A3 with or without marks", () => {
    expect(perSheet(300, 300)).toBe(0);
    expect(perSheet(200, 295, "A4+")).toBe(0);
    expect(perSheet(200, 295, "A4+", { cut: false })).toBe(0);
    expect(
      stickerDoesNotFitMessageRu({ format: "A4+", widthMm: 200, heightMm: 295, cut: true, marginMm: 5 }),
    ).toBe(
      "Наклейка 200×295 мм не помещается на половину страницы A3 (297×210 мм, лист A4+) вместе с метками резки (по углам 15.5 мм от края) и номером листа. Уменьшите размер или выберите A3+.",
    );
    expect(stickerDoesNotFitMessageRu({ format: "A3+", widthMm: 300, heightMm: 300, cut: false, marginMm: 5 })).toContain(
      "с полями 5 мм",
    );
  });
  it("print only (cut: false): no keep-out — nothing is skipped for marks that are not printed", () => {
    expect(perSheet(100, 35, "A3+", { cut: false })).toBe(28);
    expect(perSheet(65, 65, "A3+", { cut: false, shape: "circle" })).toBe(24);
    const l = computeStickerSheetLayout({ format: "A3+", widthMm: 100, heightMm: 35, marginMm: 5, gapMm: 3, cut: false });
    expect(l.skippedCells).toEqual([]);
  });
});

describe("sticker sheet layout keeps the CameraCut marks and the sheet number clear", () => {
  it("prod lines: #11669 90×20 → 51 (3 × 17, none skipped), #11637 50×33 → 56 turned", () => {
    const a = computeStickerSheetLayout({ format: "A3+", widthMm: 90, heightMm: 20, marginMm: 5, gapMm: 3, cut: true });
    expect(a.cardsPerSheet).toBe(51);
    expect(a.skippedCells).toEqual([]);
    expect(stickerSheetsForQuantity(50, a.cardsPerSheet)).toBe(1);
    const b = computeStickerSheetLayout({ format: "A3+", widthMm: 50, heightMm: 33, marginMm: 5, gapMm: 3, cut: true });
    expect(b.cardsPerSheet).toBe(56);
    expect(b.rotated).toBe(true);
  });

  it("no sticker touches a mark square (+1 mm) or the number zone of the page, for many sizes (A4+: both halves)", () => {
    const zones = sheetMarkKeepOutRectsMm(297, 420);
    // Corner squares 4.5–15.5 mm from the page edges.
    expect(zones[0]).toEqual({ x0: 4.5, y0: 4.5, x1: 15.5, y1: 15.5 });
    for (const format of ["A3+", "A4+"] as const) {
      for (let w = 10; w <= 160; w += 7) {
        for (let h = 10; h <= 160; h += 11) {
          for (const kaymaMm of [0, 2]) {
            const l = computeStickerSheetLayout({ format, widthMm: w, heightMm: h, marginMm: 5, gapMm: 3, cut: true, kaymaMm });
            expect(l.placements).toHaveLength(l.cardsPerSheet);
            expect(l.pagePlacements).toHaveLength(format === "A4+" ? 2 * l.cardsPerSheet : l.cardsPerSheet);
            expect(l.cardsPerSheet).toBe(l.columns * l.rows - l.skippedCells.length);
            for (const p of l.pagePlacements) {
              // The cut footprint: the artwork + the kayma.
              const r = { x0: p.xMm - kaymaMm, y0: p.yMm - kaymaMm, x1: p.xMm + p.widthMm + kaymaMm, y1: p.yMm + p.heightMm + kaymaMm };
              for (const z of zones) expect(rectsOverlap(r, z), `${format} ${w}×${h} k${kaymaMm} at ${r.x0},${r.y0}`).toBe(false);
              expect(r.x0).toBeGreaterThanOrEqual(5 - 1e-6);
              expect(r.x1).toBeLessThanOrEqual(297 - 5 + 1e-6);
              expect(r.y1).toBeLessThanOrEqual(420 - 5 + 1e-6);
            }
          }
        }
      }
    }
  });

  it("kayma: artworks ≥ 2 × kayma + 1 mm apart, the count drops accordingly", () => {
    const l = computeStickerSheetLayout({ format: "A3+", widthMm: 90, heightMm: 20, marginMm: 5, gapMm: 3, cut: true, kaymaMm: 2 });
    expect(l.kaymaMm).toBe(2);
    expect(l.cardsPerSheet).toBe(46);
    const ps = l.pagePlacements;
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i]!;
        const b = ps[j]!;
        const dx = Math.max(b.xMm - (a.xMm + a.widthMm), a.xMm - (b.xMm + b.widthMm));
        const dy = Math.max(b.yMm - (a.yMm + a.heightMm), a.yMm - (b.yMm + b.heightMm));
        expect(Math.max(dx, dy)).toBeGreaterThanOrEqual(5 - 1e-6);
      }
    }
    // The artwork keeps the ordered size.
    expect(ps[0]).toMatchObject({ widthMm: 90, heightMm: 20 });
  });

  it("circles: the outline never touches a keep-out zone", () => {
    const zones = sheetMarkKeepOutRectsMm(297, 420);
    for (let d = 10; d <= 140; d += 3) {
      const l = computeStickerSheetLayout({ format: "A3+", widthMm: d, heightMm: d, marginMm: 5, gapMm: 3, cut: true, shape: "circle" });
      for (const p of l.placements) {
        const cx = (p.xCm + p.widthCm / 2) * 10;
        const cy = (p.yCm + p.heightCm / 2) * 10;
        for (const z of zones) {
          const dx = Math.max(z.x0 - cx, 0, cx - z.x1);
          const dy = Math.max(z.y0 - cy, 0, cy - z.y1);
          expect(Math.hypot(dx, dy), `Ø${d}`).toBeGreaterThanOrEqual(d / 2 - 1e-6);
        }
      }
    }
  });

  it("the stored line, the board preview and the print agree; old lines are re-laid", () => {
    const built = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "contour",
      widthMm: 30,
      heightMm: 30,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 500,
      customerType: "retail",
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.data.cardsPerSheet).toBe(96);
    expect(built.data.stickerSheet!.layoutPage).toBe("A3");
    expect(built.data.stickerSheet!.marginMm).toBe(5);
    expect(built.data.sheetsUsed).toBe(6);
    const printed = stickerSheetPrintLayout(built.data)!;
    expect(printed.layout.cardsPerSheet).toBe(96);
    expect(printed.sheets).toBe(6);
    expect(printed.perSheetChanged).toBe(false);
    const preview = stickerPreviewFromLineData(built.data)!;
    expect([preview.sheetWidthCm, preview.sheetHeightCm]).toEqual([29.7, 42]);
    // A line saved on the whole SRA3+ (12 mm margin, 112 per sheet, 5 sheets for 500): re-laid on A3 →
    // 96 per sheet, 6 sheets printed (never fewer than needed), the board notes the change.
    const st = { ...built.data.stickerSheet! };
    delete st.layoutPage;
    const old = { ...built.data, cardsPerSheet: 112, sheetsUsed: 5, stickerSheet: { ...st, marginMm: 12, skippedCells: [0, 8, 112, 113, 116] } };
    const p2 = stickerSheetPrintLayout(old)!;
    expect(p2.layout.cardsPerSheet).toBe(96);
    expect(p2.perSheetChanged).toBe(true);
    expect(p2.sheets).toBe(6);
    // …and never fewer than stored.
    expect(stickerSheetPrintLayout({ ...old, sheetsUsed: 9 })!.sheets).toBe(9);
  });

  it("print-only lines are laid out without the keep-out in the wizard, the line and the print", () => {
    const built = buildStickerSheetLineData({
      paperSnapshot: { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never,
      avgPaperCostPerSheet: null,
      shape: "rect",
      widthMm: 100,
      heightMm: 35,
      cut: false,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 28,
      customerType: "retail",
    });
    if (!built.ok) throw new Error(built.code);
    expect(built.data.cardsPerSheet).toBe(28);
    expect(built.data.sheetsUsed).toBe(1);
    expect(stickerSheetPrintLayout(built.data)!.layout.cardsPerSheet).toBe(28);
  });

  it("art proportions vs the ordered size: > 3 % (either orientation) is stretched", () => {
    expect(stickerArtAspectMismatch(900, 200, 90, 20)).toBe(false);
    expect(stickerArtAspectMismatch(200, 900, 90, 20)).toBe(false);
    expect(stickerArtAspectMismatch(920, 200, 90, 20)).toBe(false); // 2.2 %
    expect(stickerArtAspectMismatch(1000, 200, 90, 20)).toBe(true); // 11 %
  });
});

describe("sticker sheet price tiers", () => {
  const price = (sheets: number, opts: { cut?: boolean; format?: "A3+" | "A4+"; dealer?: boolean } = {}) =>
    computeStickerSheetPricing({
      sheets,
      cut: opts.cut ?? true,
      format: opts.format ?? "A3+",
      customerType: opts.dealer ? "dealer" : "retail",
    });

  it("retail A3+ with cut: 50 / 40 / 31 / 25 / 18", () => {
    expect([1, 9, 10, 29, 30, 99, 100, 299, 300, 500].map((n) => price(n).pricePerSheetMdl)).toEqual([
      50, 50, 40, 40, 31, 31, 25, 25, 18, 18,
    ]);
    expect(price(10).totalSellPriceMdl).toBe(400);
    expect(price(300).totalSellPriceMdl).toBe(5400);
  });
  it("no cut = × 0.6, whole lei", () => {
    expect(price(1, { cut: false }).pricePerSheetMdl).toBe(30);
    expect(price(10, { cut: false }).totalSellPriceMdl).toBe(240);
    // A4+ goes in pairs: 3 → 4 sheets × 15.
    expect(price(3, { cut: false, format: "A4+" }).totalSellPriceMdl).toBe(60);
    expect(price(1, { cut: false, format: "A4+" }).totalSellPriceMdl).toBe(30);
  });
  it("A4+ = half the A3+ price, tier by A3+ sheets (A4+ ÷ 2)", () => {
    expect(price(1, { format: "A4+" }).pricePerSheetMdl).toBe(25);
    expect(price(18, { format: "A4+" }).pricePerSheetMdl).toBe(25);
    expect(price(19, { format: "A4+" }).pricePerSheetMdl).toBe(20); // → 20 A4+ = 10 A3+
    expect(price(20, { format: "A4+" }).pricePerSheetMdl).toBe(20);
    expect(price(58, { format: "A4+" }).pricePerSheetMdl).toBe(20);
    expect(price(60, { format: "A4+" }).pricePerSheetMdl).toBe(15.5);
    expect(price(198, { format: "A4+" }).pricePerSheetMdl).toBe(15.5);
    expect(price(200, { format: "A4+" }).pricePerSheetMdl).toBe(12.5);
    expect(price(600, { format: "A4+" }).pricePerSheetMdl).toBe(9);
  });
  it("A4+ pair = one A3+ at the same tier", () => {
    for (const n of [1, 5, 10, 30, 100, 300]) {
      expect(price(2 * n, { format: "A4+" }).totalSellPriceMdl).toBe(price(n).totalSellPriceMdl);
      expect(price(2 * n, { format: "A4+", dealer: true }).totalSellPriceMdl).toBe(price(n, { dealer: true }).totalSellPriceMdl);
    }
  });
  it("A4+ pair rounding: 1 → 2, 5 → 6, 6 → 6; A3+ unchanged", () => {
    expect(price(1, { format: "A4+" }).totalSellPriceMdl).toBe(50);
    expect(price(5, { format: "A4+" }).totalSellPriceMdl).toBe(150);
    expect(price(6, { format: "A4+" }).totalSellPriceMdl).toBe(150);
    expect([0, 1, 2, 5, 6, 7].map((n) => stickerRoundSheets(n, "A4+"))).toEqual([0, 2, 2, 6, 6, 8]);
    expect([1, 5].map((n) => stickerRoundSheets(n, "A3+"))).toEqual([1, 5]);
    // pieces: ceil(pcs / per A4+) then even
    expect(stickerSheetsForQuantity(1, 12, "A4+")).toBe(2);
    expect(stickerSheetsForQuantity(50, 12, "A4+")).toBe(6);
    expect(stickerSheetsForQuantity(50, 12, "A3+")).toBe(5);
  });
  it("dealer: flat 24 per A3+ (A4+ 12), no cut × 0.6", () => {
    expect(price(1, { dealer: true }).pricePerSheetMdl).toBe(24);
    expect(price(500, { dealer: true }).pricePerSheetMdl).toBe(24);
    expect(price(10, { dealer: true, format: "A4+" }).totalSellPriceMdl).toBe(120);
    expect(price(5, { dealer: true, format: "A4+" }).totalSellPriceMdl).toBe(72);
    expect(price(5, { dealer: true, format: "A4+", cut: false }).totalSellPriceMdl).toBe(43);
    expect(price(10, { dealer: true, cut: false }).totalSellPriceMdl).toBe(144);
    expect(price(5, { dealer: true }).tierMinSheets).toBeNull();
  });
  it("settings override with defaults for bad fields", () => {
    const s = parseStickerSheetSettings({ marginMm: 10, retailTiers: [{ minSheets: 1, pricePerSheetMdl: 60 }], gapMm: "x" });
    expect(s.marginMm).toBe(10);
    expect(s.gapMm).toBe(STICKER_SHEET_DEFAULTS.gapMm);
    expect(computeStickerSheetPricing({ sheets: 500, cut: true, format: "A3+", customerType: "retail", settings: s }).pricePerSheetMdl).toBe(60);
    expect(parseStickerSheetSettings(null)).toBe(STICKER_SHEET_DEFAULTS);
  });
});

describe("sticker sheet line data", () => {
  const paper = {
    id: "p1",
    name: "A3+ самоклейка Fedrigoni",
    sheetWidthCm: 32,
    sheetHeightCm: 45,
    costPerSheet: 0,
    retailPricePerSheet: 50,
    dealerPricePerSheet: 24,
  };
  const build = (over: Partial<Parameters<typeof buildStickerSheetLineData>[0]> = {}) =>
    buildStickerSheetLineData({
      paperSnapshot: paper,
      avgPaperCostPerSheet: 1.77,
      shape: "circle",
      widthMm: 65,
      heightMm: 65,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 230,
      customerType: "retail",
      ...over,
    });

  it("230 × Ø65 → 23/sheet (A3 page), 10 sheets, 400 lei, paper 10 × 1.77", () => {
    const r = build();
    if (!r.ok) throw new Error(r.code);
    expect(r.data.cardsPerSheet).toBe(23);
    expect(r.data.sheetsUsed).toBe(10);
    expect(r.data.totalSellPriceMdl).toBe(400);
    expect(r.data.paperCostMdl).toBeCloseTo(17.7, 5);
    expect(sheetLinePaperSheets(r.data)).toBe(10);
    expect(stickerSheetSummaryRu(r.data.stickerSheet!)).toBe("A3+ · круг Ø65 · с резкой");
  });
  it("a partial last sheet still counts: 25 pieces → 2 sheets", () => {
    const r = build({ quantity: 25 });
    expect(r.ok && r.data.sheetsUsed).toBe(2);
  });
  it("A4+ writes off one whole A3+ sticker sheet per pair", () => {
    const r = build({ format: "A4+", quantity: 24 });
    if (!r.ok) throw new Error(r.code);
    expect(r.data.cardsPerSheet).toBe(10); // one half of the A3 page
    expect(r.data.sheetsUsed).toBe(4); // 3 → 4 (pairs)
    expect(sheetLinePaperSheets(r.data)).toBe(2);
    expect(r.data.totalSellPriceMdl).toBe(100);
    expect(sheetLineTonerClicks(r.data)).toBe(4); // 2 A3+ × 2 clicks
    expect(stickerSheetSummaryRu(r.data.stickerSheet!)).toBe("A4+ (2 на A3+) · круг Ø65 · с резкой");
    const one = build({ format: "A4+", quantity: 1 });
    expect(one.ok && one.data.sheetsUsed).toBe(2);
    expect(one.ok && sheetLinePaperSheets(one.data)).toBe(1);
  });
  it("old lines stored as format A4 read as A4+", () => {
    const r = build({ format: "A4+", quantity: 24 });
    if (!r.ok) throw new Error(r.code);
    const old = { ...r.data, stickerSheet: { ...r.data.stickerSheet!, format: "A4" } };
    expect(parseBusinessCardLineData(JSON.parse(JSON.stringify(old)))?.stickerSheet?.format).toBe("A4+");
    expect(normalizeStickerSheetFormat("A4")).toBe("A4+");
    expect(normalizeStickerSheetFormat("A5")).toBeNull();
    expect(
      stickerLineInputSchema.parse({ shape: "circle", widthMm: 65, heightMm: 65, cut: true, format: "A4" }).format,
    ).toBe("A4+");
  });
  it("rejects a sticker that does not fit", () => {
    expect(build({ widthMm: 400, heightMm: 400 })).toEqual({ ok: false, code: "sticker_does_not_fit_sheet", sizeMm: { widthMm: 400, heightMm: 400 } });
  });
  it("edit keeps the sold price only while shape / cut / format are unchanged", () => {
    const a = build();
    const b = build({ cut: false });
    if (!a.ok || !b.ok) throw new Error();
    const stored = { ...a.data, totalSellPriceMdl: 999 };
    expect(keepStoredSheetLinePricing(a.data, stored).totalSellPriceMdl).toBe(999);
    expect(keepStoredSheetLinePricing(b.data, stored).totalSellPriceMdl).toBe(240);
  });
  it("recognises the sticker paper by name", () => {
    expect(isStickerSheetPaper({ name: "A3+ самоклейка Fedrigoni" })).toBe(true);
    expect(isStickerSheetPaper({ name: "A4+ 300gr" })).toBe(false);
  });
});

describe("Ricoh toner clicks of a sheet line", () => {
  const a4plus = { sheetWidthCm: 22.5, sheetHeightCm: 32 };
  const a3plus = { sheetWidthCm: 32, sheetHeightCm: 45 };

  it("A3+ sticker sheet = 2 clicks, A4+ = 1 (a pair = 2)", () => {
    expect(sheetLineTonerClicks({ sheetsUsed: 10, sides: "one", paperSnapshot: a3plus, stickerSheet: { format: "A3+" } })).toBe(20);
    // The sticker paper is stored as A3+; 10 A4+ = 5 A3+ sheets × 2 clicks.
    expect(sheetLineTonerClicks({ sheetsUsed: 10, sides: "one", paperSnapshot: a3plus, stickerSheet: { format: "A4+" } })).toBe(10);
    expect(sheetLineTonerClicks({ sheetsUsed: 10, sides: "one", paperSnapshot: a3plus, stickerSheet: { format: "A4" } })).toBe(10);
  });

  it("other sheet lines: by the paper's sheet size and sides", () => {
    expect(sheetLineTonerClicks({ sheetsUsed: 10, sides: "two", paperSnapshot: a4plus })).toBe(20);
    expect(sheetLineTonerClicks({ sheetsUsed: 10, sides: "one", paperSnapshot: a4plus })).toBe(10);
    expect(sheetLineTonerClicks({ sheetsUsed: 10, sides: "two", paperSnapshot: a3plus })).toBe(40);
    expect(sheetLineClicksPerSide({ paperSnapshot: { sheetWidthCm: 21, sheetHeightCm: 29.7 } })).toBe(1);
    expect(sheetLineClicksPerSide({ paperSnapshot: { sheetWidthCm: 29.7, sheetHeightCm: 42 } })).toBe(2);
  });

  it("unknown size counts 1, no sheets counts 0", () => {
    expect(sheetLineClicksPerSide({})).toBe(1);
    expect(sheetLineTonerClicks({ sheetsUsed: 0, sides: "two", paperSnapshot: a3plus })).toBe(0);
  });
});

describe("sticker «Резка»: by shape / one outline with a white border / auto", () => {
  const paper = { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never;
  const build = (over: Partial<Parameters<typeof buildStickerSheetLineData>[0]>) =>
    buildStickerSheetLineData({
      paperSnapshot: paper,
      avgPaperCostPerSheet: null,
      shape: "contour",
      widthMm: 90,
      heightMm: 20,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: 100,
      customerType: "retail",
      ...over,
    });
  it("auto: ≥ 3 parts → one outline, else by shape", () => {
    expect(stickerAutoCutMode(1)).toBe("shape");
    expect(stickerAutoCutMode(2)).toBe("shape");
    expect(stickerAutoCutMode(3)).toBe("outline");
    expect(stickerAutoCutMode(null)).toBe("shape");
  });
  it("outline lays out with the kayma (2 mm default, setting 1–5) and the summary says so", () => {
    const shape = build({ cutModeChoice: "shape" });
    const outline = build({ cutModeChoice: "outline" });
    if (!shape.ok || !outline.ok) throw new Error("build");
    expect(shape.data.cardsPerSheet).toBe(51);
    expect(outline.data.cardsPerSheet).toBe(46);
    expect(outline.data.stickerSheet).toMatchObject({ cutModeChoice: "outline", cutMode: "outline", kaymaMm: 2 });
    expect(stickerSheetSummaryRu(outline.data.stickerSheet!)).toBe("A3+ · по контуру 90×20 мм · резка: одним контуром, кайма 2 мм");
    expect(stickerSheetSummaryRu(shape.data.stickerSheet!)).toBe("A3+ · по контуру 90×20 мм · резка: по форме");
    const auto = build({ cutModeChoice: "auto", cutModeResolved: "outline" });
    expect(auto.ok && stickerSheetSummaryRu(auto.data.stickerSheet!)).toBe("A3+ · по контуру 90×20 мм · резка: одним контуром, кайма 2 мм (авто)");
    // The print agrees with the stored count.
    expect(stickerSheetPrintLayout(outline.data)!.layout.cardsPerSheet).toBe(46);
    expect(parseStickerSheetSettings({ kaymaMm: 9 }).kaymaMm).toBe(2);
    expect(parseStickerSheetSettings({ kaymaMm: 3 }).kaymaMm).toBe(3);
  });
  it("a ready sheet («каждую отдельно»): no kayma, so the grid and the price are those of the ordered size", () => {
    for (const [widthMm, heightMm] of [
      [148, 210],
      [145, 210],
    ] as const) {
      const size = { widthMm, heightMm, quantity: 30 };
      const each = build({ ...size, cutModeChoice: "each" });
      const shape = build({ ...size, cutModeChoice: "shape" });
      if (!each.ok || !shape.ok) throw new Error("build");
      // Two A5 sheets on the A3 page (turned, one above the other).
      expect(each.data.cardsPerSheet).toBe(2);
      expect(each.data.sheetsUsed).toBe(15);
      expect(each.data.totalSellPriceMdl).toBe(shape.data.totalSellPriceMdl);
      expect(each.data.stickerSheet).toMatchObject({ cutModeChoice: "each", cutMode: "each" });
      expect(each.data.stickerSheet).not.toHaveProperty("kaymaMm");
      expect(stickerSheetPrintLayout(each.data)!.layout.cardsPerSheet).toBe(2);
      expect(stickerPreviewFromLineData(each.data)!.cutMode).toBe("each");
      expect(stickerSheetSummaryRu(each.data.stickerSheet!)).toBe(`A3+ · по контуру ${widthMm}×210 мм · резка: каждую наклейку отдельно`);
      const auto = build({ ...size, cutModeChoice: "auto", cutModeResolved: "each" });
      expect(auto.ok && stickerSheetSummaryRu(auto.data.stickerSheet!)).toBe(
        `A3+ · по контуру ${widthMm}×210 мм · резка: каждую наклейку отдельно (авто)`,
      );
    }
  });
  it("not a contour / no cut: no mode, no kayma", () => {
    expect(stickerCutModeOf({ shape: "circle", cut: true, cutModeChoice: "outline", kaymaMm: 2 })).toEqual({ choice: null, mode: "shape", kaymaMm: 0 });
    expect(stickerCutModeOf({ shape: "contour", cut: false, cutModeChoice: "outline", kaymaMm: 2 })).toEqual({ choice: null, mode: "shape", kaymaMm: 0 });
  });
});
