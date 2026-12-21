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
  getOrCreateAccountingSettings: vi.fn(async () => ({ productionCosts: {} })),
}));

import { resolvePostcardLine, resolveSheetProductLine } from "@/lib/adminOrderCreateHelpers";
import { quotePublicLines } from "@/lib/publicQuote/publicQuote";
import { resolveShopPrintSheetLine } from "@/lib/shop/printShopLine";
import { shopBcTotalMdl } from "../businessCards";
import { PS_LAMINATION_MDL, psFormat, psProduct, type PsFormat } from "./config";
import { pouchSizeFor } from "@/lib/sheetProduct/pouchLamination";
import { psAllowedQuantities, psLinePrice, psSheetRunPrice, psWholeSheetOffer, type PsQuoteLine } from "./pricing";

/** The sheet papers (2026-12-21): A4+ 22.5×32, retail 10/10/12/12/12/12 a sheet, dealer 7/7/8/8/8/8. */
const GSMS = [105, 150, 200, 250, 300, 350] as const;
const RETAIL: Record<number, number> = { 105: 10, 150: 10, 200: 12, 250: 12, 300: 12, 350: 12 };
const DEALER: Record<number, number> = { 105: 7, 150: 7, 200: 8, 250: 8, 300: 8, 350: 8 };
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
    // The wizard: the run is rounded up to whole sheets as staff see it (the shop's price of that very run).
    const run = Math.ceil(q / shop.per) * shop.per;
    const wizard = await resolveSheetProductLine({
      productType: "flyer",
      sheetPaperId: idOf(g),
      quantity: run,
      sides,
      cardPresetId: f.presetId!,
      customerType: "retail",
    });
    expect(psSheetRunPrice(flyers, f, { paper: g, sides, quantity: run })!.print).toBe(wizard.totalSellPriceMdl);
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
    const a4 = wizard.businessCardLineData.sheetPricing!.a4Sheets;
    expect(shop.lamination).toBe(a4 * (lam === "gloss" ? 15 : 25));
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
    // Priced on 7 A3+ (52 of 56): 14 A4+ × 8 × 1.25 = 140, or 13 A4+: 130 + 6 cuts × 0.7 + 13 × 16.
    expect(r.totalSellPriceMdl).toBe(345);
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
    // The wizard's postcard goes on the sheet of the price; the shop's line is laid out on A4+ either way.
    if (wizard.businessCardLineData.postcard!.format === "A4+") expect(shop.sheets).toBe(wizard.sheetsUsed);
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

/** Owner 2026-12-21: invitations and menus 10 / 25 a piece («Исключения из формулы») on both sites. */
describe("invitations and menus: the exception price, the same in the shop and the staff wizard", () => {
  const cases = (["invitations", "menus"] as const).flatMap((id) =>
    psProduct(id)!.formats.flatMap((f) =>
      SIDES.flatMap((sides) =>
        ([null, "gloss", "matte"] as const).flatMap((lam) => psProduct(id)!.packs.slice(0, 3).map((q) => [id, f.id, sides, lam, q] as const)),
      ),
    ),
  );
  it.each(cases)("%s %s %s lamination %s × %i", async (id, formatId, sides, lam, q) => {
    const p = psProduct(id)!;
    const f = psFormat(p, formatId)!;
    const line: PsQuoteLine = { kind: "sheetShop", product: id, format: f.id, paper: 300, sides, quantity: q, ...(lam ? { lamination: lam } : {}) };
    const shop = psLinePrice(line)!;
    const stored = await resolveShopPrintSheetLine(line);
    const quoted = (await quotePublicLines([line])).lines[0]!;
    const wizard = await resolvePostcardLine({
      sheetPaperId: idOf(300),
      quantity: q,
      sides,
      cardPresetId: "custom",
      cardTrimWidthCm: f.trimMm.width / 10,
      cardTrimHeightCm: f.trimMm.height / 10,
      postcard: {
        purpose: id === "invitations" ? "invitation" : "menu",
        format: "A4+",
        wholeSheet: false,
        lamination: lam ?? "none",
        creaseLines: 0,
        roundedCorners: false,
        figuredCut: false,
      },
      customerType: "retail",
    });
    const print = q * (sides === "one" ? 10 : 25);
    expect(shop.total - shop.laminationPerPiece * q).toBeCloseTo(Math.max(print, 30), 6);
    expect(shop.total).toBe(wizard.totalSellPriceMdl);
    expect(quoted).toMatchObject({ ok: true, total: shop.total });
    expect(stored.totalSellPriceMdl).toBe(shop.total);
    expect(stored.businessCardLineData.sheetPricing).toMatchObject({ exception: { perPieceMdl: sides === "one" ? 10 : 25 } });
    expect(stored.businessCardLineData.sheetPricing?.listPrice).toBeUndefined();
    expect(wizard.businessCardLineData.sheetPricing?.exception).toEqual(stored.businessCardLineData.sheetPricing?.exception);
    // Lamination: the pouch per piece of the format, as the shop sold them before, on both sites.
    const pouch = lam ? PS_LAMINATION_MDL[f.laminationSize!][lam] * q : 0;
    expect(stored.businessCardLineData.sheetPricing!.laminationMdl).toBe(pouch);
    expect(wizard.businessCardLineData.sheetPricing!.laminationMdl).toBe(pouch);
    expect(shop.total).toBe(Math.max(print + pouch, 30));
  });

  it("50 A5 invitations: 500 one side, 1250 both sides, «from 10 lei a piece» in the listing", async () => {
    const line: PsQuoteLine = { kind: "sheetShop", product: "invitations", format: "148x210", paper: 300, sides: "one", quantity: 50 };
    expect(psLinePrice(line)!.total).toBe(500);
    expect(psLinePrice({ ...line, sides: "two" })!.total).toBe(1250);
    expect(psLinePrice({ ...line, lamination: "matte" })!.total).toBe(1500);
    // The amounts the shop charged before the exceptions: 50 × A6 gloss 250, matte 500; 50 × A5 matte 1000.
    const a6: PsQuoteLine = { ...line, format: "105x148" };
    expect(psLinePrice({ ...a6, lamination: "gloss" })!.laminationPerPiece * 50).toBe(250);
    expect(psLinePrice({ ...a6, lamination: "matte" })!.laminationPerPiece * 50).toBe(500);
    expect(psLinePrice({ ...line, lamination: "matte" })!.laminationPerPiece * 50).toBe(1000);
    // Every shop format's pouch is the one the engine picks by size.
    for (const id of ["invitations", "menus"] as const) {
      for (const f of psProduct(id)!.formats) expect(pouchSizeFor(f.trimMm.width / 10, f.trimMm.height / 10)).toBe(f.laminationSize);
    }
    expect(psWholeSheetOffer(line)).toBeNull();
  });

  it("a 12 × 17 staff invitation laminated gloss: the A5 pouch (10 a piece)", async () => {
    const wizard = await resolvePostcardLine({
      sheetPaperId: idOf(300),
      quantity: 30,
      sides: "one",
      cardPresetId: "custom",
      cardTrimWidthCm: 12,
      cardTrimHeightCm: 17,
      postcard: { purpose: "invitation", format: "A4+", wholeSheet: false, lamination: "gloss", creaseLines: 0, roundedCorners: false, figuredCut: false },
      customerType: "retail",
    });
    expect(wizard.businessCardLineData.sheetPricing).toMatchObject({ laminationMdl: 300, exception: { perPieceMdl: 10 } });
    expect(wizard.totalSellPriceMdl).toBe(600);
  });

  it("the shop follows the setting: 12 a piece in the settings → 600 in the shop and the wizard", async () => {
    const accounting = await import("@/lib/accounting/accountingSettings");
    const rows = [{ item: "invitation", retailOneMdl: 12, retailTwoMdl: 25, dealerOneMdl: null, dealerTwoMdl: null }];
    vi.mocked(accounting.getOrCreateAccountingSettings).mockResolvedValue({ productionCosts: { postcard: { priceExceptions: rows } } } as never);
    const line: PsQuoteLine = { kind: "sheetShop", product: "invitations", format: "148x210", paper: 300, sides: "one", quantity: 50 };
    expect((await resolveShopPrintSheetLine(line)).totalSellPriceMdl).toBe(600);
    expect((await quotePublicLines([line])).lines[0]).toMatchObject({ ok: true, total: 600 });
    const wizard = await resolvePostcardLine({
      sheetPaperId: idOf(300),
      quantity: 50,
      sides: "one",
      cardPresetId: "pc_a5",
      postcard: { purpose: "invitation", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
      customerType: "retail",
    });
    expect(wizard.totalSellPriceMdl).toBe(600);
    // Menus left the list: the formula (25 A4+ × 12 + 2 cuts = 305), on both sites.
    const menu: PsQuoteLine = { kind: "sheetShop", product: "menus", format: "148x210", paper: 300, sides: "one", quantity: 50 };
    expect((await resolveShopPrintSheetLine(menu)).totalSellPriceMdl).toBe(305);
    vi.mocked(accounting.getOrCreateAccountingSettings).mockResolvedValue({ productionCosts: {} } as never);
  });
});

describe("order #11608: A6 flyers, A4+ 300 g, one side, 50 pcs", () => {
  const line: PsQuoteLine = { kind: "sheetShop", product: "flyers", format: "a6", paper: 300, sides: "one", quantity: 50 };

  it("costs 165 a line (13 sheets × 12 + 6 cuts), as in the wizard", async () => {
    expect(psLinePrice(line)!.total).toBe(165);
    expect((await quotePublicLines([line, line])).lines.map((l) => (l.ok ? l.total : null))).toEqual([165, 165]);
    const stored = await resolveShopPrintSheetLine(line);
    expect(stored.totalSellPriceMdl).toBe(165);
    expect(stored.businessCardLineData.quantity).toBe(50);
    expect(stored.sheetsUsed).toBe(13);
  });

  it("offers 52 for the same 165, and 52 is a valid run", () => {
    expect(psWholeSheetOffer(line)).toEqual({ quantity: 52, total: 165 });
    expect(psLinePrice({ ...line, quantity: 52 })!.total).toBe(165);
    expect(psWholeSheetOffer({ ...line, quantity: 52 })).toBeNull();
  });

  it("laminated: 13 sheets × (12 + 15) + 6 cuts, and 52 for the same price", () => {
    const lam: PsQuoteLine = { ...line, lamination: "gloss" };
    expect(psLinePrice(lam)!.total).toBe(360);
    expect(psWholeSheetOffer(lam)).toEqual({ quantity: 52, total: 360 });
    expect(psLinePrice({ ...line, lamination: "matte" })!.total).toBe(490);
  });

  it("priced on A3+: offers the run that fills the A3+ sheets", () => {
    // 105 g A6 × 1000: 125 A3+ (8 a sheet) are full; DL × 100: 34 A4+ → 102, or fewer A3+.
    for (const p of [flyers, postcards]) {
      for (const f of p.formats) {
        for (const q of p.packs) {
          for (const paper of p.papers) {
            const l: PsQuoteLine = { kind: "sheetShop", product: p.id, format: f.id, paper, sides: "one", quantity: q };
            const offer = psWholeSheetOffer(l);
            if (!offer) continue;
            expect(offer.quantity).toBeGreaterThan(q);
            // A run the page takes, at the very same price; one more piece costs another sheet.
            expect(psLinePrice({ ...l, quantity: offer.quantity })!.total).toBe(psLinePrice(l)!.total);
            expect(psSheetRunPrice(p, f, { ...l, quantity: offer.quantity })!.fullSheetQuantity).toBe(offer.quantity);
          }
        }
      }
    }
  });

  it("no offer when the sheet is full", () => {
    expect(psWholeSheetOffer({ ...line, quantity: 100 })).toBeNull();
    expect(psWholeSheetOffer({ ...line, format: "a4" })).toBeNull();
  });

  it("refuses runs the page never offers (a pack filled for another format)", () => {
    expect(psLinePrice({ ...line, quantity: 51 })).toBeNull();
    expect(psLinePrice({ ...line, format: "dl", quantity: 51 })!.total).toBe(210);
    expect(psLinePrice({ ...line, format: "dl", quantity: 52 })).toBeNull();
  });
});

/** Owner 2026-12-21: 120 cards 9 × 5 cost 140 as «Карточки» and 180 as «Визитки». */
describe("a 9 × 5 card costs the same under every name and on every entry point", () => {
  const asPostcard = async (quantity: number, sides: "one" | "two", customerType: "retail" | "dealer") =>
    (
      await resolvePostcardLine({
        sheetPaperId: idOf(350),
        quantity,
        sides,
        cardPresetId: "custom",
        cardTrimWidthCm: 9,
        cardTrimHeightCm: 5,
        postcard: { purpose: "card", format: "A4+", wholeSheet: false, lamination: "none", creaseLines: 0, roundedCorners: false, figuredCut: false },
        customerType,
      })
    ).totalSellPriceMdl;

  it.each([
    [100, "one", 120],
    [100, "two", 150],
    [200, "one", 220],
    [500, "two", 640],
    [1000, "two", 850],
  ] as const)("%i pcs, %s: %i lei as a business card, a flyer, a postcard, in the shop and in the quotes", async (quantity, sides, want) => {
    const card = await resolveSheetProductLine({ productType: "business_card", sheetPaperId: idOf(350), quantity, sides, cardPresetId: "trim_90x50", customerType: "retail" });
    expect(card.totalSellPriceMdl).toBe(want);
    expect(await asPostcard(quantity, sides, "retail")).toBe(want);
    // Typed standing instead of lying.
    const turned = await resolveSheetProductLine({ productType: "business_card", sheetPaperId: idOf(350), quantity, sides, cardPresetId: "custom", cardTrimWidthCm: 5, cardTrimHeightCm: 9, customerType: "retail" });
    expect(turned.totalSellPriceMdl).toBe(want);
    expect(shopBcTotalMdl(quantity, sides)).toBe(want);
    const quotes = await quotePublicLines([
      { kind: "businessCard", pricing: "shopPack", sides, quantity },
      { kind: "businessCard", sheetPaperId: idOf(350), sides, quantity, cardPresetId: "trim_90x50" },
    ]);
    expect(quotes.lines.map((l) => (l.ok ? l.total : l.code))).toEqual([want, want]);
  });

  it("120 pcs, the order the owner asked about: 135 either way; a flyer of that size too", async () => {
    const card = await resolveSheetProductLine({ productType: "business_card", sheetPaperId: idOf(350), quantity: 120, sides: "one", customerType: "retail" });
    expect(card.totalSellPriceMdl).toBe(135);
    expect(await asPostcard(120, "one", "retail")).toBe(135);
    const flyer = await resolveSheetProductLine({ productType: "flyer", sheetPaperId: idOf(350), quantity: 120, sides: "one", cardPresetId: "custom", cardTrimWidthCm: 9, cardTrimHeightCm: 5, customerType: "retail" });
    expect(flyer.totalSellPriceMdl).toBe(135);
    // Laid out on A4+; the sheet the price recommends is on the line.
    expect(card).toMatchObject({ sheetsUsed: 10 });
    expect(card.businessCardLineData.sheetPricing).toMatchObject({ format: "A4+", perSheet: 12, sheets: 10, cuts: 12 });
  });

  it("dealers: the same at the dealer rate, no 850 per 1000", async () => {
    for (const [quantity, sides] of [[108, "one"], [108, "two"], [1008, "one"]] as const) {
      const card = await resolveSheetProductLine({ productType: "business_card", sheetPaperId: idOf(350), quantity, sides, customerType: "dealer" });
      expect(await asPostcard(quantity, sides, "dealer")).toBe(card.totalSellPriceMdl);
    }
    expect(await asPostcard(100, "one", "dealer")).toBe(85);
    expect(await asPostcard(100, "two", "dealer")).toBe(100);
  });
});
