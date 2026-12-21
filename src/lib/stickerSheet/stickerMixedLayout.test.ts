import { describe, expect, it } from "vitest";
import { rectsOverlap, sheetMarkKeepOutRectsMm } from "@/lib/cutContour/marks";
import { parseBusinessCardLineData } from "@/lib/businessCard/parseBusinessCardLineData";
import { keepStoredSheetLinePricing } from "@/lib/businessCard/keepStoredSheetLinePricing";
import {
  STICKER_GUILLOTINE_CLEAR_MM,
  STICKER_SHEET_DEFAULTS,
  buildStickerSheetLineData,
  computeStickerMixedLayout,
  computeStickerSheetLayout,
  computeStickerSheetPricing,
  stickerFileSizeColumns,
  stickerLineMixedLayout,
  stickerPackIsMixed,
  stickerPackSizes,
  stickerPackSizesKey,
  stickerPreviewFromLineData,
  stickerSheetPrintLayout,
  stickerSheetSummaryRu,
  stickerSheetsForQuantity,
  type StickerMixedLayout,
  type StickerPackDesign,
  type StickerShape,
  type StickerSheetFormat,
} from "./stickerSheet";
import { stickerPooledPages } from "./stickerSheetFiles";

const S = STICKER_SHEET_DEFAULTS;

function mixedLayout(
  designs: StickerPackDesign[],
  opts: { format?: StickerSheetFormat; cut?: boolean; shape?: StickerShape; kaymaMm?: number } = {},
): StickerMixedLayout {
  return computeStickerMixedLayout({
    format: opts.format ?? "A3+",
    marginMm: S.marginMm,
    gapMm: S.gapMm,
    cut: opts.cut ?? true,
    shape: opts.shape ?? "rect",
    kaymaMm: opts.kaymaMm ?? 0,
    designs,
  });
}

/** Prod #11730: 10×9 cm ×42 (10 designs), 7×11 ×16 (2), 9×13 ×16 (2), all «прямоугольник». */
const order11730: StickerPackDesign[] = [
  ...Array.from({ length: 10 }, (_, i) => ({ id: `a${i}`, widthMm: 100, heightMm: 90, copies: i < 2 ? 5 : 4 })),
  { id: "b0", widthMm: 70, heightMm: 110, copies: 8 },
  { id: "b1", widthMm: 70, heightMm: 110, copies: 8 },
  { id: "c0", widthMm: 90, heightMm: 130, copies: 8 },
  { id: "c1", widthMm: 90, heightMm: 130, copies: 8 },
];

/** Deterministic pseudo-random numbers (no Math.random in tests). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Everything a mixed layout must hold: every copy placed once, footprints
 * (art + kayma) inside the margins, never on the keep-outs, never closer than
 * the footprint gap to each other; A4+: clear of the middle line.
 */
function checkInvariants(
  l: StickerMixedLayout,
  designs: StickerPackDesign[],
  opts: { format: StickerSheetFormat; cut: boolean; kaymaMm: number; shape: StickerShape },
): void {
  const k = opts.kaymaMm;
  const gap = k > 0 ? Math.max(S.gapMm - 2 * k, 1) : S.gapMm;
  const W = 297;
  const H = 420;
  const keepOut = opts.cut ? sheetMarkKeepOutRectsMm(W, H) : [];
  const counts = new Map<string, number>();
  const eps = 1e-6;
  for (const page of l.pages) {
    const fps = page.map((p) => ({ x0: p.xMm - k, y0: p.yMm - k, x1: p.xMm + p.widthMm + k, y1: p.yMm + p.heightMm + k }));
    for (const [i, p] of page.entries()) {
      counts.set(p.fileId, (counts.get(p.fileId) ?? 0) + 1);
      const d = designs.find((x) => x.id === p.fileId)!;
      // The art rect is the design turned or not.
      const dw = opts.shape === "circle" ? d.widthMm : d.widthMm;
      const dh = opts.shape === "circle" ? d.widthMm : d.heightMm;
      if (p.rotated) {
        expect(Math.abs(p.widthMm - dh)).toBeLessThan(0.06);
        expect(Math.abs(p.heightMm - dw)).toBeLessThan(0.06);
      } else {
        expect(Math.abs(p.widthMm - dw)).toBeLessThan(0.06);
        expect(Math.abs(p.heightMm - dh)).toBeLessThan(0.06);
      }
      const f = fps[i]!;
      expect(f.x0).toBeGreaterThanOrEqual(S.marginMm - eps);
      expect(f.y0).toBeGreaterThanOrEqual(S.marginMm - eps);
      expect(f.x1).toBeLessThanOrEqual(W - S.marginMm + eps);
      expect(f.y1).toBeLessThanOrEqual(H - S.marginMm + eps);
      if (opts.format === "A4+") {
        const top = f.y0 < H / 2;
        if (top) expect(f.y1).toBeLessThanOrEqual(H / 2 - STICKER_GUILLOTINE_CLEAR_MM + eps);
        else expect(f.y0).toBeGreaterThanOrEqual(H / 2 + STICKER_GUILLOTINE_CLEAR_MM - eps);
      }
      for (const z of keepOut) expect(rectsOverlap(f, z)).toBe(false);
      for (let j = i + 1; j < fps.length; j++) {
        const g = fps[j]!;
        const apart = Math.max(g.x0 - f.x1, f.x0 - g.x1, g.y0 - f.y1, f.y0 - g.y1);
        expect(apart).toBeGreaterThanOrEqual(gap - eps);
      }
    }
  }
  for (const d of designs) expect(counts.get(d.id) ?? 0).toBe(d.copies);
  expect(l.unfit).toEqual([]);
}

describe("sticker pack of one size: today's grid, exactly", () => {
  const cases: Array<{ w: number; h: number; format: StickerSheetFormat; shape: StickerShape; cut: boolean; k: number }> = [
    { w: 100, h: 90, format: "A3+", shape: "rect", cut: true, k: 0 },
    { w: 90, h: 20, format: "A3+", shape: "rect", cut: true, k: 0 },
    { w: 50, h: 33, format: "A4+", shape: "rect", cut: true, k: 0 },
    { w: 30, h: 30, format: "A4+", shape: "rounded", cut: true, k: 0 },
    { w: 65, h: 65, format: "A3+", shape: "circle", cut: true, k: 0 },
    { w: 40, h: 40, format: "A4+", shape: "circle", cut: true, k: 0 },
    { w: 60, h: 45, format: "A3+", shape: "contour", cut: true, k: 2 },
    { w: 70, h: 50, format: "A3+", shape: "rect", cut: false, k: 0 },
    { w: 9, h: 9, format: "A3+", shape: "rect", cut: true, k: 0 },
  ];
  for (const c of cases) {
    it(`${c.w}×${c.h} ${c.shape} ${c.format}${c.cut ? "" : " no cut"}${c.k ? ` kayma ${c.k}` : ""}`, () => {
      const designs = [7, 30, 11, 1].map((copies, i) => ({ id: `d${i}`, widthMm: c.w, heightMm: c.h, copies }));
      const pieces = designs.reduce((s, d) => s + d.copies, 0);
      const l = mixedLayout(designs, { format: c.format, cut: c.cut, shape: c.shape, kaymaMm: c.k });
      const grid = computeStickerSheetLayout({
        format: c.format,
        widthMm: c.w,
        heightMm: c.h,
        marginMm: S.marginMm,
        gapMm: S.gapMm,
        cut: c.cut,
        shape: c.shape,
        kaymaMm: c.k,
      });
      expect(l.mixed).toBe(false);
      expect(l.sheets).toBe(stickerSheetsForQuantity(pieces, grid.cardsPerSheet, c.format));
      const expected = stickerPooledPages(designs, grid.pagePlacements.length).map((ids) =>
        ids.map((fileId, i) => ({ fileId, ...grid.pagePlacements[i]! })),
      );
      expect(l.pages).toEqual(expected);
    });
  }
});

describe("sticker pack of mixed sizes", () => {
  it("#11730 on A3+: 8 sheets instead of 5 + 2 + 2 = 9 as three packs", () => {
    const separate = [
      [100, 90, 42],
      [70, 110, 16],
      [90, 130, 16],
    ].reduce((sum, [w, h, q]) => {
      const g = computeStickerSheetLayout({ format: "A3+", widthMm: w!, heightMm: h!, marginMm: 5, gapMm: 3, cut: true, shape: "rect" });
      return sum + stickerSheetsForQuantity(q!, g.cardsPerSheet, "A3+");
    }, 0);
    expect(separate).toBe(9);
    const l = mixedLayout(order11730);
    expect(l.mixed).toBe(true);
    expect(l.pieces).toBe(74);
    expect(l.sheets).toBe(8);
    expect(l.pages).toHaveLength(8);
    checkInvariants(l, order11730, { format: "A3+", cut: true, kaymaMm: 0, shape: "rect" });
  });

  it("#11730 on A4+: halves of the A3 page, an even count, never more than three packs", () => {
    const l = mixedLayout(order11730, { format: "A4+" });
    expect(l.sheets % 2).toBe(0);
    expect(l.pages).toHaveLength(l.sheets / 2);
    expect(l.sheets).toBeLessThanOrEqual(20); // 12 + 4 + 4 A4+ as three packs
    checkInvariants(l, order11730, { format: "A4+", cut: true, kaymaMm: 0, shape: "rect" });
  });

  it("keeps a design's copies together: each size's designs in print order, page by page in reading order", () => {
    const l = mixedLayout(order11730);
    const seq = (prefix: string) => l.pages.flatMap((p) => p.filter((x) => x.fileId.startsWith(prefix)).map((x) => x.fileId));
    for (const prefix of ["a", "b", "c"]) {
      const s = seq(prefix);
      const order = order11730.filter((d) => d.id.startsWith(prefix)).map((d) => d.id);
      // Non-decreasing in print order, every design one run.
      const idx = s.map((id) => order.indexOf(id));
      for (let i = 1; i < idx.length; i++) expect(idx[i]!).toBeGreaterThanOrEqual(idx[i - 1]!);
    }
  });

  it("turns a design ordered the other way round (7×11 and 11×7 share the slots)", () => {
    const designs = [
      { id: "p", widthMm: 70, heightMm: 110, copies: 9 },
      { id: "q", widthMm: 110, heightMm: 70, copies: 9 },
      { id: "r", widthMm: 50, heightMm: 50, copies: 4 },
    ];
    const l = mixedLayout(designs);
    checkInvariants(l, designs, { format: "A3+", cut: true, kaymaMm: 0, shape: "rect" });
    const all = l.pages.flat();
    const sizesOf = (id: string) => new Set(all.filter((x) => x.fileId === id).map((x) => `${x.widthMm}x${x.heightMm}`));
    // Same slots on the page: p as ordered or turned, q the other way.
    const pSlots = all.filter((x) => x.fileId === "p");
    const qSlots = all.filter((x) => x.fileId === "q");
    expect(pSlots.every((x) => x.rotated === (x.widthMm === 110))).toBe(true);
    expect(qSlots.every((x) => x.rotated === (x.widthMm === 70))).toBe(true);
    expect(sizesOf("r")).toEqual(new Set(["50x50"]));
  });

  it("holds every rule on random packs (A3+ / A4+, cut or not, kayma, circles), deterministic and independent of the design order", () => {
    const r = rng(11730);
    for (let n = 0; n < 40; n++) {
      const format: StickerSheetFormat = r() < 0.5 ? "A3+" : "A4+";
      const cut = r() < 0.8;
      const shape: StickerShape = r() < 0.2 ? "circle" : r() < 0.3 ? "contour" : "rect";
      const kaymaMm = shape === "contour" && cut && r() < 0.5 ? 2 : 0;
      const maxSide = format === "A4+" ? 150 : 200;
      const sizes = Array.from({ length: 1 + Math.floor(r() * 4) }, () => {
        const w = 9 + Math.round(r() * (maxSide - 9));
        const h = shape === "circle" ? w : 9 + Math.round(r() * (maxSide - 9));
        return [w, h] as const;
      });
      const designs: StickerPackDesign[] = Array.from({ length: 2 + Math.floor(r() * 12) }, (_, i) => {
        const [w, h] = sizes[i % sizes.length]!;
        return { id: `d${i}`, widthMm: w, heightMm: h, copies: 1 + Math.floor(r() * 25) };
      });
      const l = mixedLayout(designs, { format, cut, shape, kaymaMm });
      checkInvariants(l, designs, { format, cut, kaymaMm, shape });
      expect(mixedLayout(designs, { format, cut, shape, kaymaMm })).toEqual(l);
      const reversed = mixedLayout([...designs].reverse(), { format, cut, shape, kaymaMm });
      expect(reversed.sheets).toBe(l.sheets);
    }
  });

  it("never more sheets than the sizes laid out as separate packs", () => {
    const r = rng(42);
    for (let n = 0; n < 30; n++) {
      const sizes = Array.from({ length: 2 + Math.floor(r() * 3) }, () => [20 + Math.round(r() * 120), 20 + Math.round(r() * 120)] as const);
      const designs = sizes.map(([w, h], i) => ({ id: `d${i}`, widthMm: w, heightMm: h, copies: 1 + Math.floor(r() * 40) }));
      const l = mixedLayout(designs);
      const separate = designs.reduce((sum, d) => {
        const g = computeStickerSheetLayout({ format: "A3+", widthMm: d.widthMm, heightMm: d.heightMm, marginMm: 5, gapMm: 3, cut: true, shape: "rect" });
        return sum + stickerSheetsForQuantity(d.copies, g.cardsPerSheet, "A3+");
      }, 0);
      expect(l.sheets).toBeLessThanOrEqual(separate);
    }
  });

  it("a size that fits no page is reported, the rest still laid out", () => {
    const designs = [
      { id: "ok", widthMm: 50, heightMm: 50, copies: 3 },
      { id: "big", widthMm: 300, heightMm: 300, copies: 1 },
    ];
    const l = mixedLayout(designs);
    expect(l.unfit).toEqual(["big"]);
    expect(l.pages.flat().filter((p) => p.fileId === "ok")).toHaveLength(3);
  });

  it("minSheets keeps the stored sheets (empty pages at the end)", () => {
    const l = computeStickerMixedLayout({
      format: "A3+",
      marginMm: 5,
      gapMm: 3,
      cut: true,
      shape: "rect",
      designs: order11730,
      minSheets: 10,
    });
    expect(l.sheets).toBe(10);
    expect(l.pages).toHaveLength(10);
    expect(l.pages[9]).toEqual([]);
  });

  it("is fast: 500 pieces of 5 sizes well under 200 ms; 2000 one-off sizes do not hang", () => {
    const sizes = [
      [30, 30],
      [50, 40],
      [70, 70],
      [100, 60],
      [25, 80],
    ] as const;
    const pack = Array.from({ length: 100 }, (_, i) => ({ id: `d${i}`, widthMm: sizes[i % 5]![0], heightMm: sizes[i % 5]![1], copies: 5 }));
    let t0 = performance.now();
    const l = mixedLayout(pack);
    const ms = performance.now() - t0;
    expect(l.pieces).toBe(500);
    expect(ms).toBeLessThan(400); // ~50 ms here; generous for a loaded CI machine
    const r = rng(7);
    const huge = Array.from({ length: 2000 }, (_, i) => ({ id: `d${i}`, widthMm: 20 + Math.round(r() * 120), heightMm: 20 + Math.round(r() * 120), copies: 3 }));
    t0 = performance.now();
    const big = mixedLayout(huge);
    expect(performance.now() - t0).toBeLessThan(8000); // ~0.4 s here
    expect(big.pages.flat()).toHaveLength(6000);
  }, 30_000);
});

describe("sticker pack line data (price, sheets, summary)", () => {
  const paper = { id: "p", name: "Самоклейка", sheetWidthCm: 32, sheetHeightCm: 45, costPerSheet: 5 } as never;
  const build = (designs: Array<{ widthMm?: number | null; heightMm?: number | null; copies: number }>, extra: Partial<Parameters<typeof buildStickerSheetLineData>[0]> = {}) =>
    buildStickerSheetLineData({
      paperSnapshot: paper,
      avgPaperCostPerSheet: null,
      shape: "rect",
      widthMm: 100,
      heightMm: 90,
      cut: true,
      format: "A3+",
      quantityMode: "pieces",
      quantity: designs.reduce((s, d) => s + d.copies, 0),
      customerType: "retail",
      pooled: true,
      designs,
      ...extra,
    });

  it("#11730 for a retail client: 8 A3+ sheets × 50 = 400 lei (9 sheets / 450 lei as three packs)", () => {
    const r = build(order11730.map((d) => ({ widthMm: d.widthMm, heightMm: d.heightMm, copies: d.copies })));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const d = r.data;
    expect(d.quantity).toBe(74);
    expect(d.sheetsUsed).toBe(8);
    expect(d.totalSellPriceMdl).toBe(400);
    expect(d.totalSellPriceMdl).toBe(computeStickerSheetPricing({ sheets: 8, format: "A3+", cut: true, customerType: "retail" }).totalSellPriceMdl);
    expect(d.cardsPerSheet).toBe(Math.ceil(74 / 8));
    expect(d.stickerSheet?.mixedSizes).toBe(true);
    expect(d.stickerSheet?.paperSheetsUsed).toBe(8);
    expect(d.stickerSheet?.sizes).toEqual([
      { widthMm: 100, heightMm: 90, pieces: 42, designs: 10 },
      { widthMm: 70, heightMm: 110, pieces: 16, designs: 2 },
      { widthMm: 90, heightMm: 130, pieces: 16, designs: 2 },
    ]);
    // The line size is the one with the most pieces.
    expect([d.stickerSheet?.widthMm, d.stickerSheet?.heightMm]).toEqual([100, 90]);
    expect(stickerSheetSummaryRu(d.stickerSheet!)).toBe("A3+ · прямоугольник · разные размеры: 10×9 см ×42 · 7×11 ×16 · 9×13 ×16 · с резкой");
    expect(parseBusinessCardLineData(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });

  it("dealer: flat rate per sheet; A4+: halves, paper = A3+ pairs", () => {
    const designs = order11730.map((d) => ({ widthMm: d.widthMm, heightMm: d.heightMm, copies: d.copies }));
    const dealer = build(designs, { customerType: "dealer" });
    expect(dealer.ok && dealer.data.totalSellPriceMdl).toBe(8 * 24);
    const a4 = build(designs, { format: "A4+" });
    expect(a4.ok).toBe(true);
    if (!a4.ok) return;
    expect(a4.data.sheetsUsed % 2).toBe(0);
    expect(a4.data.stickerSheet?.paperSheetsUsed).toBe(a4.data.sheetsUsed / 2);
  });

  it("files without their own size take the line's; all of one size = an ordinary line of that size", () => {
    const same = build([{ copies: 10 }, { widthMm: 100, heightMm: 90, copies: 5 }]);
    expect(same.ok && same.data.stickerSheet?.mixedSizes).toBeFalsy();
    expect(same.ok && same.data.sheetsUsed).toBe(2);
    const allOther = build([{ widthMm: 50, heightMm: 50, copies: 10 }, { widthMm: 50, heightMm: 50, copies: 5 }]);
    expect(allOther.ok).toBe(true);
    if (!allOther.ok) return;
    expect(allOther.data.stickerSheet?.mixedSizes).toBeUndefined();
    expect([allOther.data.stickerSheet?.widthMm, allOther.data.stickerSheet?.heightMm]).toEqual([50, 50]);
    // Not a pack: the designs are ignored.
    const plain = build([{ widthMm: 50, heightMm: 50, copies: 15 }], { pooled: false });
    expect(plain.ok && plain.data.stickerSheet?.widthMm).toBe(100);
  });

  it("a design out of 9–420 mm or not fitting the page is refused, naming its size", () => {
    const small = build([{ copies: 3 }, { widthMm: 5, heightMm: 30, copies: 1 }]);
    expect(small).toMatchObject({ ok: false, code: "sticker_size_invalid", sizeMm: { widthMm: 5, heightMm: 30 } });
    const tooBig = build([{ copies: 3 }, { widthMm: 250, heightMm: 300, copies: 1 }], { format: "A4+" });
    expect(tooBig).toMatchObject({ ok: false, code: "sticker_does_not_fit_sheet", sizeMm: { widthMm: 250, heightMm: 300 } });
  });

  it("circles: a diameter each; sizes summary «Ø6.5 см ×20 · Ø4 ×12»", () => {
    const r = build(
      [
        { widthMm: 65, heightMm: 65, copies: 20 },
        { widthMm: 40, heightMm: 40, copies: 12 },
      ],
      { shape: "circle", widthMm: 65, heightMm: 65 },
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(stickerSheetSummaryRu(r.data.stickerSheet!)).toContain("разные размеры: Ø6.5 см ×20 · Ø4 ×12");
  });

  it("stored line: the workshop layout from its files equals the wizard's (same sheets, pages)", () => {
    const r = build(order11730.map((d) => ({ widthMm: d.widthMm, heightMm: d.heightMm, copies: d.copies })));
    if (!r.ok) throw new Error(r.code);
    const files = order11730.map((d) => ({
      id: d.id,
      fileName: `${d.id}.png`,
      copies: d.copies,
      ...stickerFileSizeColumns(r.data, { widthMm: d.widthMm, heightMm: d.heightMm }),
    }));
    const printed = stickerSheetPrintLayout(r.data, files);
    expect(printed?.sheets).toBe(8);
    expect(printed?.mixed?.pages).toHaveLength(8);
    expect(printed?.perSheetChanged).toBe(false);
    expect(stickerLineMixedLayout(r.data, files)?.sheets).toBe(8);
    // Without the files (old callers): the stored sheets.
    expect(stickerSheetPrintLayout(r.data)?.sheets).toBe(8);
    expect(stickerSheetPrintLayout(r.data)?.mixed).toBeNull();
    const preview = stickerPreviewFromLineData(r.data, files);
    expect(preview?.mixedSizes).toBe(true);
    expect(preview?.mixedPages).toHaveLength(8);
    expect(preview?.pagePlacements).toEqual(preview?.mixedPages?.[0]);
    expect(preview?.pages).toBe(8);
  });

  it("file columns: only a mixed line stores sizes (a missing one = the line's; a circle its diameter)", () => {
    const r = build(order11730.map((d) => ({ widthMm: d.widthMm, heightMm: d.heightMm, copies: d.copies })));
    if (!r.ok) throw new Error(r.code);
    expect(stickerFileSizeColumns(r.data, { widthMm: 70, heightMm: 110 })).toEqual({ stickerWidthMm: 70, stickerHeightMm: 110 });
    expect(stickerFileSizeColumns(r.data, null)).toEqual({ stickerWidthMm: 100, stickerHeightMm: 90 });
    const plain = build([{ copies: 3 }]);
    if (!plain.ok) throw new Error(plain.code);
    expect(stickerFileSizeColumns(plain.data, { widthMm: 70, heightMm: 110 })).toEqual({ stickerWidthMm: null, stickerHeightMm: null });
    const circles = build([{ widthMm: 65, heightMm: 65, copies: 2 }, { widthMm: 40, heightMm: 40, copies: 2 }], { shape: "circle", widthMm: 65, heightMm: 65 });
    if (!circles.ok) throw new Error(circles.code);
    expect(stickerFileSizeColumns(circles.data, { widthMm: 40, heightMm: 55 })).toEqual({ stickerWidthMm: 40, stickerHeightMm: 40 });
    expect(stickerFileSizeColumns(null, { widthMm: 40, heightMm: 55 })).toEqual({ stickerWidthMm: null, stickerHeightMm: null });
  });

  it("an edit that changes a design's size re-prices the line; the same sizes keep the sold price", () => {
    const designs = order11730.map((d) => ({ widthMm: d.widthMm, heightMm: d.heightMm, copies: d.copies }));
    const prev = build(designs);
    if (!prev.ok) throw new Error(prev.code);
    const sold = { ...prev.data, totalSellPriceMdl: 333, pricePerSheetMdl: 41.63 };
    const again = build(designs);
    if (!again.ok) throw new Error(again.code);
    expect(keepStoredSheetLinePricing(again.data, sold).totalSellPriceMdl).toBe(333);
    const resized = build(designs.map((d, i) => (i === 10 ? { ...d, widthMm: 60, heightMm: 60 } : d)));
    if (!resized.ok) throw new Error(resized.code);
    expect(keepStoredSheetLinePricing(resized.data, sold).totalSellPriceMdl).toBe(resized.data.totalSellPriceMdl);
    expect(stickerPackSizesKey(resized.data.stickerSheet)).not.toBe(stickerPackSizesKey(prev.data.stickerSheet));
    expect(stickerPackSizesKey({ mixedSizes: false })).toBe("");
  });

  it("pack helpers: mixed or not, sizes with pieces", () => {
    expect(stickerPackIsMixed("rect", [{ widthMm: 50, heightMm: 50 }, { widthMm: 50.02, heightMm: 49.98 }])).toBe(false);
    expect(stickerPackIsMixed("rect", [{ widthMm: 50, heightMm: 50 }, { widthMm: 50, heightMm: 60 }])).toBe(true);
    // A circle compares diameters only.
    expect(stickerPackIsMixed("circle", [{ widthMm: 50, heightMm: 50 }, { widthMm: 50, heightMm: 60 }])).toBe(false);
    expect(stickerPackSizes("rect", [{ widthMm: 10, heightMm: 20, copies: 2 }, { widthMm: 30, heightMm: 30, copies: 5 }, { widthMm: 10, heightMm: 20 }])).toEqual([
      { widthMm: 30, heightMm: 30, pieces: 5, designs: 1 },
      { widthMm: 10, heightMm: 20, pieces: 3, designs: 2 },
    ]);
  });
});

describe("sticker pack sizes in the requests", () => {
  it("files carry an optional own size (9–420 mm or null); an edit patch too", async () => {
    const { fileSchema, existingAdminOrderFilePatchSchema, adminOrderLineSchema } = await import("@/lib/validations");
    const f = { fileName: "a.png", fileUrl: "uploads/a.png", copies: 2, color: "color" as const };
    expect(fileSchema.parse({ ...f, stickerSize: { widthMm: 70, heightMm: 110 } }).stickerSize).toEqual({ widthMm: 70, heightMm: 110 });
    expect(fileSchema.parse({ ...f, stickerSize: null }).stickerSize).toBeNull();
    expect(fileSchema.parse(f).stickerSize).toBeUndefined();
    expect(fileSchema.safeParse({ ...f, stickerSize: { widthMm: 5, heightMm: 110 } }).success).toBe(false);
    expect(fileSchema.safeParse({ ...f, stickerSize: { widthMm: 70 } }).success).toBe(false);
    const id = "00000000-0000-4000-8000-000000000001";
    expect(existingAdminOrderFilePatchSchema.parse({ fileId: id, stickerSize: { widthMm: 90, heightMm: 130 } }).stickerSize).toEqual({ widthMm: 90, heightMm: 130 });
    expect(existingAdminOrderFilePatchSchema.parse({ fileId: id }).stickerSize).toBeUndefined();
    // A pooled sticker line with files of different sizes is a valid line.
    const line = adminOrderLineSchema.safeParse({
      productType: "sticker_sheet",
      sheetPaperId: "00000000-0000-4000-8000-000000000002",
      quantity: 5,
      customerType: "retail",
      sticker: { shape: "rect", widthMm: 100, heightMm: 90, cut: true, format: "A3+", quantityMode: "pieces", pooled: true },
      files: [
        { ...f, copies: 3, stickerSize: null },
        { ...f, copies: 2, stickerSize: { widthMm: 70, heightMm: 110 } },
      ],
    });
    expect(line.success).toBe(true);
  });
});
