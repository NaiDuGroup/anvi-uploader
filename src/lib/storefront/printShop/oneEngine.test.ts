import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Owner 2026-12-15: ONE pricing engine — the same paper, size, sides and run
 * cost the same on anvi.md and in the staff wizard, on whole sheets. Here the
 * shop price (`psLinePrice` / `psSheetRunPrice`, and the server's quote and
 * stored line) is checked against the wizard's own resolvers
 * (`resolveSheetProductLine` for flyers, `resolvePostcardLine` for postcards)
 * over a matrix of formats, papers, sides, laminations and runs.
 */

vi.mock("server-only", () => ({}));

const db = vi.hoisted(() => ({
  sheetPaper: { findMany: vi.fn() },
  stockVariant: { findMany: vi.fn(async () => [] as unknown[]) },
  stockItem: { findMany: vi.fn(async () => [] as unknown[]) },
  printPricePreset: { findMany: vi.fn(async () => [] as unknown[]) },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db, HEAVY_TX_OPTIONS: {} }));

const paper = vi.hoisted(() => ({ findSheetPaperPricing: vi.fn() }));
vi.mock("@/lib/businessCard/sheetPaperStock", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/businessCard/sheetPaperStock")>()),
  ...paper,
}));
vi.mock("@/lib/accounting/accountingSettings", () => ({
  // A business-card minimum must not leak into flyers (the wizard's flyer does not apply it).
  getOrCreateAccountingSettings: vi.fn(async () => ({ productionCosts: { bcMinimumLineTotalMdl: 40 } })),
}));

import { resolvePostcardLine, resolveSheetProductLine } from "@/lib/adminOrderCreateHelpers";
import { quotePublicLines } from "@/lib/publicQuote/publicQuote";
import { resolveShopPrintSheetLine } from "@/lib/shop/printShopLine";
import { psFormat, psProduct, type PsFormat } from "./config";
import { psAllowedQuantities, psLinePrice, psSheetRunPrice, psWholeSheetOffer, type PsQuoteLine } from "./pricing";

/** The sheet papers as on prod (2026-12-15): A4+ 22.5×32, retail 10/10/12/12/12/14 a side, dealer 7/7/8/8/8/9. */
const GSMS = [105, 150, 200, 250, 300, 350] as const;
const RETAIL: Record<number, number> = { 105: 10, 150: 10, 200: 12, 250: 12, 300: 12, 350: 14 };
const DEALER: Record<number, number> = { 105: 7, 150: 7, 200: 8, 250: 8, 300: 8, 350: 9 };
const idOf = (g: number) => `00000000-0000-4000-8000-000000000${g}`;
const PAPERS = GSMS.map((g) => ({ id: idOf(g), name: `A4+ ${g}gr`, gsm: g, retailPricePerSheet: RETAIL[g]! }));

function pricing(id: string) {
  const g = GSMS.find((x) => idOf(x) === id)!;
  return {
    id,
    stockVariantId: null,
    name: `A4+ ${g}gr`,
    gsm: g,
    sheetWidthCm: 22.5,
    sheetHeightCm: 32,
    retailPricePerSheet: RETAIL[g],
    dealerPricePerSheet: DEALER[g],
    retailPriceTwoSidesPerSheet: null,
    dealerPriceTwoSidesPerSheet: null,
    isActive: true,
    sortOrder: 0,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    sheetsInStock: 1000,
    avgCostPerSheet: 0.5,
    catalogCostPerSheet: 0,
    costPerSheet: 0.5,
    stockSku: null,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  db.sheetPaper.findMany.mockResolvedValue(PAPERS);
  paper.findSheetPaperPricing.mockImplementation(async (_: unknown, id: string) => pricing(id));
});

const RUNS = [1, 5, 50, 52, 100, 500] as const;
const SIDES = ["one", "two"] as const;
const flyers = psProduct("flyers")!;
const postcards = psProduct("postcards")!;

describe("flyers: shop price = the wizard's flyer price", () => {
  const cases = flyers.formats.flatMap((f) =>
    [150, 300, 350].flatMap((g) => SIDES.flatMap((sides) => RUNS.map((q) => [f.id, g, sides, q] as const))),
  );
  it.each(cases)("%s %i g %s × %i", async (formatId, g, sides, q) => {
    const f = psFormat(flyers, formatId)!;
    const shop = psSheetRunPrice(flyers, f, { paper: g, sides, quantity: q })!;
    // The wizard: the run is rounded up to whole sheets as staff see it.
    const wizard = await resolveSheetProductLine({
      productType: "flyer",
      sheetPaperId: idOf(g),
      quantity: q,
      snapQuantity: true,
      sides,
      cardPresetId: f.presetId!,
      customerType: "retail",
    });
    expect(shop.print).toBe(wizard.totalSellPriceMdl);
    expect(shop.sheets).toBe(wizard.sheetsUsed);
    expect(shop.per).toBe(wizard.businessCardLineData.cardsPerSheet);
  });

  // Owner 2026-12-15: flyer lamination per printed sheet, as postcards (gloss 15 / matt 25 a sheet).
  const lamCases = flyers.formats.flatMap((f) =>
    (["gloss", "matte"] as const).flatMap((lam) =>
      SIDES.flatMap((sides) => ([1, 50, 52, 100, 500] as const).map((q) => [f.id, lam, sides, q] as const)),
    ),
  );
  it.each(lamCases)("laminated %s %s %s × %i: shop = wizard", async (formatId, lam, sides, q) => {
    const f = psFormat(flyers, formatId)!;
    const shop = psSheetRunPrice(flyers, f, { paper: 300, sides, quantity: q, lamination: lam })!;
    const wizard = await resolveSheetProductLine({
      productType: "flyer",
      sheetPaperId: idOf(300),
      quantity: q,
      snapQuantity: true,
      sides,
      cardPresetId: f.presetId!,
      customerType: "retail",
      lamination: lam,
    });
    expect(shop.print + shop.lamination).toBe(wizard.totalSellPriceMdl);
    expect(shop.lamination).toBe(shop.sheets * (lam === "gloss" ? 15 : 25));
    expect(wizard.businessCardLineData.flyerLamination).toEqual({
      finish: lam,
      perSheetMdl: lam === "gloss" ? 15 : 25,
      laminationMdl: shop.lamination,
    });
    // The page's runs (50, 52…) priced, quoted and stored at the same total.
    const line: PsQuoteLine = { kind: "sheetShop", product: "flyers", format: f.id, paper: 300, sides, quantity: q, lamination: lam };
    if (psAllowedQuantities(flyers, f).includes(q)) {
      const want = psLinePrice(line)!.total;
      expect(want).toBe(wizard.totalSellPriceMdl);
      expect((await quotePublicLines([line])).lines[0]).toMatchObject({ ok: true, total: want });
      const stored = await resolveShopPrintSheetLine(line);
      expect(stored.totalSellPriceMdl).toBe(want);
      expect(stored.businessCardLineData.flyerLamination?.finish).toBe(lam);
    }
  });

  it("dealer flyer lamination: the postcard dealer rates (gloss 10 / matt 16 a sheet)", async () => {
    const r = await resolveSheetProductLine({
      productType: "flyer",
      sheetPaperId: idOf(300),
      quantity: 52,
      sides: "two",
      cardPresetId: "flyer_a6",
      customerType: "dealer",
      lamination: "matte",
    });
    expect(r.totalSellPriceMdl).toBe(13 * 2 * 8 + 13 * 16);
  });

  it("lamination only for flyers", async () => {
    await expect(
      resolveSheetProductLine({
        productType: "business_card",
        sheetPaperId: idOf(300),
        quantity: 100,
        sides: "one",
        customerType: "retail",
        lamination: "gloss",
      }),
    ).rejects.toThrow("bc_lamination_invalid");
  });

  it("every run the page offers: quote = stored line = wizard", async () => {
    for (const f of flyers.formats) {
      for (const q of psAllowedQuantities(flyers, f)) {
        const line: PsQuoteLine = { kind: "sheetShop", product: "flyers", format: f.id, paper: 300, sides: "two", quantity: q };
        const want = psLinePrice(line)!.total;
        const quoted = (await quotePublicLines([line])).lines[0]!;
        expect(quoted).toMatchObject({ ok: true, total: want });
        const stored = await resolveShopPrintSheetLine(line);
        expect(stored.totalSellPriceMdl).toBe(want);
        expect(stored.businessCardLineData.quantity).toBe(q);
        const wizard = await resolveSheetProductLine({
          productType: "flyer",
          sheetPaperId: idOf(300),
          quantity: q,
          snapQuantity: true,
          sides: "two",
          cardPresetId: f.presetId!,
          customerType: "retail",
        });
        expect(want).toBe(wizard.totalSellPriceMdl);
      }
    }
  });
});

/** Postcard sizes: the shop's A6 and 15×15, plus 10×15 (a wizard preset) through the same engine. */
const POSTCARD_SIZES: { f: PsFormat; wizard: { cardPresetId: string } | { cardPresetId: "custom"; cardTrimWidthCm: number; cardTrimHeightCm: number } }[] = [
  { f: psFormat(postcards, "a6")!, wizard: { cardPresetId: "pc_a6" } },
  { f: psFormat(postcards, "sq150")!, wizard: { cardPresetId: "custom", cardTrimWidthCm: 15, cardTrimHeightCm: 15 } },
  { f: { id: "x10x15", trimMm: { width: 100, height: 150 }, laminationSize: "A6" }, wizard: { cardPresetId: "pc_10x15" } },
];

describe("postcards: shop price = the wizard's «Открытки и карточки» price", () => {
  const cases = POSTCARD_SIZES.flatMap((s, i) =>
    [300, 350].flatMap((g) =>
      SIDES.flatMap((sides) =>
        (["none", "gloss", "matte"] as const).flatMap((lam) => RUNS.map((q) => [s.f.id, i, g, sides, lam, q] as const)),
      ),
    ),
  );
  it.each(cases)("%s (#%i) %i g %s lamination %s × %i", async (_id, i, g, sides, lam, q) => {
    const s = POSTCARD_SIZES[i]!;
    const shop = psSheetRunPrice(postcards, s.f, { paper: g, sides, quantity: q, ...(lam === "none" ? {} : { lamination: lam }) })!;
    const wizard = await resolvePostcardLine({
      sheetPaperId: idOf(g),
      quantity: q,
      sides,
      ...s.wizard,
      postcard: { purpose: "postcard", format: "A4+", wholeSheet: false, lamination: lam, creaseLines: 0, roundedCorners: false, figuredCut: false },
      customerType: "retail",
    });
    expect(shop.print + shop.lamination).toBe(wizard.totalSellPriceMdl);
    expect(shop.sheets).toBe(wizard.sheetsUsed);
  });

  it("every run the page offers: quote = stored line = wizard (A6, 300 g, matte)", async () => {
    const f = psFormat(postcards, "a6")!;
    for (const q of psAllowedQuantities(postcards, f)) {
      const line: PsQuoteLine = { kind: "sheetShop", product: "postcards", format: "a6", paper: 300, sides: "one", quantity: q, lamination: "matte" };
      const want = psLinePrice(line)!.total;
      expect((await quotePublicLines([line])).lines[0]).toMatchObject({ ok: true, total: want });
      expect((await resolveShopPrintSheetLine(line)).totalSellPriceMdl).toBe(want);
      const wizard = await resolvePostcardLine({
        sheetPaperId: idOf(300),
        quantity: q,
        sides: "one",
        cardPresetId: "pc_a6",
        postcard: { purpose: "postcard", format: "A4+", wholeSheet: false, lamination: "matte", creaseLines: 0, roundedCorners: false, figuredCut: false },
        customerType: "retail",
      });
      expect(want).toBe(wizard.totalSellPriceMdl);
    }
  });
});

describe("order #11608: A6 flyers, A4+ 300 g, one side, 50 pcs", () => {
  const line: PsQuoteLine = { kind: "sheetShop", product: "flyers", format: "a6", paper: 300, sides: "one", quantity: 50 };

  it("costs 156 a line (13 whole sheets × 12), as the wizard's #11662", async () => {
    expect(psLinePrice(line)!.total).toBe(156);
    expect((await quotePublicLines([line, line])).lines.map((l) => (l.ok ? l.total : null))).toEqual([156, 156]);
    const stored = await resolveShopPrintSheetLine(line);
    expect(stored.totalSellPriceMdl).toBe(156);
    expect(stored.businessCardLineData.quantity).toBe(50);
    expect(stored.sheetsUsed).toBe(13);
  });

  it("offers 52 for the same 156, and 52 is a valid run", () => {
    expect(psWholeSheetOffer(line)).toEqual({ quantity: 52, total: 156 });
    expect(psLinePrice({ ...line, quantity: 52 })!.total).toBe(156);
    expect(psWholeSheetOffer({ ...line, quantity: 52 })).toBeNull();
  });

  it("laminated: 13 sheets × (12 + 15) = 351, and 52 for the same price", () => {
    const lam: PsQuoteLine = { ...line, lamination: "gloss" };
    expect(psLinePrice(lam)!.total).toBe(13 * (12 + 15));
    expect(psWholeSheetOffer(lam)).toEqual({ quantity: 52, total: 351 });
    expect(psLinePrice({ ...line, lamination: "matte" })!.total).toBe(13 * (12 + 25));
  });

  it("no offer when the sheet is full", () => {
    expect(psWholeSheetOffer({ ...line, quantity: 100 })).toBeNull();
    expect(psWholeSheetOffer({ ...line, format: "a4" })).toBeNull();
  });

  it("refuses runs the page never offers (a pack filled for another format)", () => {
    expect(psLinePrice({ ...line, quantity: 51 })).toBeNull();
    expect(psLinePrice({ ...line, format: "dl", quantity: 51 })!.total).toBe(17 * 12);
    expect(psLinePrice({ ...line, format: "dl", quantity: 52 })).toBeNull();
  });
});

describe("unchanged", () => {
  it("dealer flyers: the paper's dealer rate per sheet side", async () => {
    const r = await resolveSheetProductLine({
      productType: "flyer",
      sheetPaperId: idOf(300),
      quantity: 52,
      sides: "two",
      cardPresetId: "flyer_a6",
      customerType: "dealer",
    });
    expect(r.totalSellPriceMdl).toBe(13 * 2 * 8);
  });

  it("retail business cards: the shop's per-card price (1.5 + 0.5 back), no sheet rounding", async () => {
    const r = await resolveSheetProductLine({
      productType: "business_card",
      sheetPaperId: idOf(350),
      quantity: 100,
      sides: "two",
      customerType: "retail",
    });
    expect(r.totalSellPriceMdl).toBe(200);
  });
});
