import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { buildBusinessCardSheetPngs } from "@/lib/businessCard/businessCardSheetPng";
import { cmToPx } from "@/lib/printDimensions";
import {
  POSTCARD_DEFAULTS,
  POSTCARD_PRESETS,
  buildPostcardLineData,
  computePostcardLayout,
  parsePostcardSettings,
  postcardCutPrintLayout,
  postcardPreviewFromLineData,
  postcardSheetPreview,
  postcardStepsRu,
  postcardSummaryRu,
  postcardWorkshopCut,
  samePostcardPricing,
  type PostcardOptions,
  type PostcardPresetId,
} from "./postcard";
import { sheetLinePaperSheets, sheetLineTonerClicks } from "@/lib/stickerSheet/stickerSheet";
import { keepStoredSheetLinePricing } from "@/lib/businessCard/keepStoredSheetLinePricing";
import type { SheetPaperSnapshot } from "@/lib/businessCard/types";
import { isA3NativePaper, isRegularSheetPaper } from "@/lib/businessCard/a3NativePaper";
import { pickShopPaperByGsm } from "@/lib/shop/printShopLine";
import { pickShopBusinessCardPaper } from "@/lib/shop/businessCardShop";

const paper = (gsm: number): SheetPaperSnapshot => {
  const retail = gsm <= 150 ? 10 : 12;
  const dealer = gsm <= 150 ? 7 : 8;
  return { id: `p${gsm}`, name: `A4+ ${gsm}gr`, gsm, sheetWidthCm: 22.5, sheetHeightCm: 32, costPerSheet: 0, retailPricePerSheet: retail, dealerPricePerSheet: dealer };
};

const opts = (o: Partial<PostcardOptions> = {}): PostcardOptions => ({
  purpose: "postcard",
  format: "A4+",
  wholeSheet: false,
  lamination: "none",
  creaseLines: 0,
  roundedCorners: false,
  figuredCut: false,
  ...o,
});

function size(id: PostcardPresetId): { trimWidthCm: number; trimHeightCm: number } {
  const p = POSTCARD_PRESETS.find((x) => x.id === id)!;
  return { trimWidthCm: p.trimWidthCm, trimHeightCm: p.trimHeightCm };
}

function line(input: {
  preset: PostcardPresetId;
  gsm?: number;
  qty: number;
  sides?: "one" | "two";
  o?: Partial<PostcardOptions>;
  dealer?: boolean;
}) {
  const built = buildPostcardLineData({
    paperSnapshot: paper(input.gsm ?? 300),
    avgPaperCostPerSheet: 0.61,
    presetId: input.preset,
    ...size(input.preset),
    sides: input.sides ?? "one",
    quantity: input.qty,
    options: opts(input.o),
    customerType: input.dealer ? "dealer" : "retail",
  });
  if (!built.ok) throw new Error(built.code);
  return built.data;
}

const perSheet = (id: PostcardPresetId, format: "A4+" | "A3+" = "A4+", figuredCut = false) =>
  computePostcardLayout({ format, ...size(id), wholeSheet: false, figuredCut }).cardsPerSheet;

describe("postcard imposition (2 mm bleed, gap 0)", () => {
  it("matches the spec table", () => {
    expect(perSheet("pc_a6")).toBe(4);
    expect(perSheet("pc_a6", "A3+")).toBe(8);
    expect(perSheet("pc_10x15")).toBe(4);
    expect(perSheet("pc_a5")).toBe(2);
    expect(perSheet("pc_dl")).toBe(3);
    expect(perSheet("pc_a4")).toBe(1);
    expect(perSheet("pc_a3")).toBe(0);
    expect(perSheet("pc_a3", "A3+")).toBe(1);
    expect(perSheet("pc_14x14")).toBe(2);
    expect(perSheet("pc_12x12", "A3+")).toBe(6);
    expect(perSheet("pc_75x10")).toBe(8);
    expect(perSheet("pc_bookmark")).toBe(8);
    expect(perSheet("pc_folded_a5")).toBe(1);
  });
  it("figured cut keeps 12 mm marks and a 3 mm gap", () => {
    expect(perSheet("pc_a6", "A4+", true)).toBe(2);
    expect(perSheet("pc_a6", "A3+", true)).toBe(4);
  });
  it("an A3 item moves to A3+ on its own", () => {
    const r = line({ preset: "pc_a3", qty: 1 });
    expect(r.postcard!.format).toBe("A3+");
    expect(r.cardsPerSheet).toBe(1);
  });
});

/** The rule itself is tested in `sheetProduct/sheetPrice.test.ts`; here: what the line stores of it. */
describe("postcard prices (by sheets and cuts, 2026-12-21)", () => {
  it("100 A6 300 g: 310 one side, 385 two sides (was 312 / 500); dealer 210 / 255", () => {
    const r = line({ preset: "pc_a6", qty: 100, sides: "two" });
    expect(r).toMatchObject({ sheetsUsed: 25, cardsPerSheet: 4, totalSellPriceMdl: 385, pricePerCardMdl: 3.85, pricePerSheetMdl: 15.4 });
    expect(r.postcard!.format).toBe("A4+");
    expect(r.sheetPricing).toMatchObject({ format: "A4+", sheets: 25, a4Sheets: 25, cuts: 6, stacks: 1, printMdl: 375, cutMdl: 6 });
    expect(line({ preset: "pc_a6", qty: 100 }).totalSellPriceMdl).toBe(310);
    expect(line({ preset: "pc_a6", qty: 100, dealer: true }).totalSellPriceMdl).toBe(205);
    expect(line({ preset: "pc_a6", qty: 100, sides: "two", dealer: true }).totalSellPriceMdl).toBe(255);
  });
  it("A4 diplomas: one per sheet, two cuts a stack", () => {
    const r = line({ preset: "pc_a4", gsm: 250, qty: 20, o: { purpose: "diploma" } });
    expect(r).toMatchObject({ sheetsUsed: 20, totalSellPriceMdl: 245 });
    // 350 × 9 + 2 cuts × 7 stacks.
    expect(line({ preset: "pc_a4", qty: 350 }).totalSellPriceMdl).toBe(3165);
    expect(line({ preset: "pc_a4", qty: 350, dealer: true }).totalSellPriceMdl).toBe(2810);
  });
  it("the sheet the client side asks for is ignored for cut items", () => {
    const a = line({ preset: "pc_a6", qty: 100, o: { format: "A4+" } });
    const b = line({ preset: "pc_a6", qty: 100, o: { format: "A3+" } });
    expect(b).toEqual(a);
  });
  it("the cheaper sheet is the sheet of the line: 8 × 13 × 200 → 20 sheets A3+", () => {
    const built = buildPostcardLineData({
      paperSnapshot: paper(105),
      avgPaperCostPerSheet: 0.5,
      presetId: "custom",
      trimWidthCm: 8,
      trimHeightCm: 13,
      sides: "two",
      quantity: 200,
      options: opts(),
      customerType: "dealer",
    });
    if (!built.ok) throw new Error(built.code);
    expect(built.data).toMatchObject({ cardsPerSheet: 10, sheetsUsed: 20, totalSellPriceMdl: 360, paperCostMdl: 20 });
    expect(built.data.postcard).toMatchObject({ format: "A3+", sheetWidthCm: 32, sheetHeightCm: 45, paperSheetsUsed: 40 });
  });
  it("30 folded A5 cards + crease 1 lei each; the crease minimum is 20", () => {
    const r = line({ preset: "pc_folded_a5", qty: 30, o: { purpose: "postcard", creaseLines: 1 } });
    expect(r.sheetsUsed).toBe(30);
    expect(r.sheetPricing!.creaseMdl).toBe(30);
    // 360 + 2 cuts + 30.
    expect(r.totalSellPriceMdl).toBe(395);
    expect(line({ preset: "pc_folded_a5", qty: 5, o: { creaseLines: 1 } }).sheetPricing!.creaseMdl).toBe(20);
  });
  it("30 folded A5 invitations: the exception (30 × 10) + crease 30, the same sheets", () => {
    const r = line({ preset: "pc_folded_a5", qty: 30, o: { purpose: "invitation", creaseLines: 1 } });
    expect(r.sheetsUsed).toBe(30);
    expect(r.totalSellPriceMdl).toBe(330);
    expect(r.sheetPricing).toMatchObject({ exception: { item: "invitation", perPieceMdl: 10 }, printMdl: 300, cutMdl: 0, creaseMdl: 30 });
  });
  it("7 whole A3 sheets = 168, no cutting, no minimum; 1 whole A4 = 12", () => {
    const r = line({ preset: "pc_a4", qty: 7, o: { wholeSheet: true, format: "A3+" } });
    expect(r.sheetsUsed).toBe(7);
    expect(r.cardsPerSheet).toBe(1);
    expect(r.postcard!.paperSheetsUsed).toBe(14);
    expect(r.totalSellPriceMdl).toBe(168);
    expect(line({ preset: "pc_a4", qty: 7, dealer: true, o: { wholeSheet: true, format: "A3+" } }).totalSellPriceMdl).toBe(112);
    expect(line({ preset: "pc_a4", qty: 1, o: { wholeSheet: true } }).totalSellPriceMdl).toBe(12);
  });
  it("lamination per A4+ sheet (both sides), corners per piece", () => {
    expect(line({ preset: "pc_a6", qty: 100, o: { lamination: "gloss" } }).totalSellPriceMdl).toBe(685);
    expect(line({ preset: "pc_a6", qty: 100, dealer: true, o: { lamination: "gloss" } }).totalSellPriceMdl).toBe(455);
    expect(line({ preset: "pc_a4", qty: 20, o: { lamination: "matte" } }).totalSellPriceMdl).toBe(745);
    expect(line({ preset: "pc_a6", qty: 100, o: { roundedCorners: true } }).totalSellPriceMdl).toBe(360);
  });
  it("one card: the line minimum", () => {
    expect(line({ preset: "pc_a6", qty: 1 }).totalSellPriceMdl).toBe(30);
    expect(line({ preset: "pc_a6", qty: 1, dealer: true }).totalSellPriceMdl).toBe(20);
  });
  it("a stray figuredCut is ignored (guillotine grid, no Purcell fee)", () => {
    const fc = line({ preset: "pc_a6", qty: 8, o: { figuredCut: true } });
    expect(fc).toEqual(line({ preset: "pc_a6", qty: 8 }));
    expect(fc.postcard).toMatchObject({ figuredCut: false, marginMm: 0, gapMm: 0 });
  });
  it("a paper without a price: 0 everywhere, also with finishing", () => {
    const built = buildPostcardLineData({
      paperSnapshot: { ...paper(300), dealerPricePerSheet: 0 },
      avgPaperCostPerSheet: null,
      presetId: "pc_a6",
      ...size("pc_a6"),
      sides: "one",
      quantity: 100,
      options: opts({ lamination: "gloss" }),
      customerType: "dealer",
    });
    expect(built.ok && built.data).toMatchObject({ totalSellPriceMdl: 0, pricePerSheetMdl: 0, sheetsUsed: 25 });
    expect(built.ok && built.data.sheetPricing).toBeUndefined();
  });
});

describe("postcard stock, toner, labels", () => {
  it("A3+ writes off 2 A4+ and 2 clicks per side", () => {
    const r = line({ preset: "pc_a3", qty: 7, sides: "two", o: { format: "A3+" } });
    expect(sheetLinePaperSheets(r)).toBe(14);
    expect(sheetLineTonerClicks(r)).toBe(28);
    const a6 = line({ preset: "pc_a6", qty: 100, sides: "two" });
    expect(sheetLinePaperSheets(a6)).toBe(25);
    expect(sheetLineTonerClicks(a6)).toBe(50);
  });
  it("summary and steps", () => {
    const r = line({ preset: "pc_folded_a5", qty: 30, o: { purpose: "invitation", creaseLines: 1, lamination: "matte" } });
    expect(postcardSummaryRu(r)).toBe("Приглашение · A5 сложенная (разворот A4) 21×29,7 см · A4+");
    expect(postcardStepsRu(r).map((s) => s.split(":")[0])).toEqual(["Печать Ricoh", "Ламинация мат (2 стор.)", "Гильотина", "Биговка"]);
  });
  it("settings parse with defaults", () => {
    expect(parsePostcardSettings(null)).toEqual(POSTCARD_DEFAULTS);
    expect(parsePostcardSettings({ laminationRetail: { gloss: 18 } }).laminationRetail).toEqual({ gloss: 18, matte: 25 });
  });
  it("edit keeps the sold price only while the finishing is the same", () => {
    const prev = { ...line({ preset: "pc_a6", qty: 100 }), totalSellPriceMdl: 999 };
    // The purpose is a label between items on the formula; an item with a price exception is another price.
    expect(keepStoredSheetLinePricing(line({ preset: "pc_a6", qty: 100, o: { purpose: "voucher" } }), prev).totalSellPriceMdl).toBe(999);
    expect(keepStoredSheetLinePricing(line({ preset: "pc_a6", qty: 100, o: { purpose: "invitation" } }), prev).totalSellPriceMdl).toBe(1000);
    expect(keepStoredSheetLinePricing(line({ preset: "pc_a6", qty: 100, o: { lamination: "gloss" } }), prev).totalSellPriceMdl).toBe(685);
    expect(samePostcardPricing(opts(), opts({ purpose: "voucher" }))).toBe(true);
  });
  it("an old line on the other sheet keeps its price, sheet and old fields when nothing it was priced by changed", () => {
    // 200 pcs 8 × 13 stored on A4+ (4 per sheet) before the price picked the sheet.
    const now = buildPostcardLineData({
      paperSnapshot: paper(105), avgPaperCostPerSheet: 0.5, presetId: "custom", trimWidthCm: 8, trimHeightCm: 13,
      sides: "two", quantity: 200, options: opts({ purpose: "card" }), customerType: "dealer",
    });
    if (!now.ok) throw new Error(now.code);
    const grid = computePostcardLayout({ format: "A4+", trimWidthCm: 8, trimHeightCm: 13, wholeSheet: false, figuredCut: false });
    const { sheetPricing: _new, ...base } = now.data;
    void _new;
    const old = {
      ...base,
      totalSellPriceMdl: 700, pricePerSheetMdl: 14, cardsPerSheet: 4, sheetsUsed: 50,
      layout: { ...base.layout, columns: grid.columns, rows: grid.rows, cardsPerSheet: 4 },
      postcard: { ...base.postcard!, purpose: "postcard" as const, format: "A4+" as const, sheetWidthCm: 22.5, sheetHeightCm: 32, paperSheetsUsed: 50, passes: 100, printRatePerPassMdl: 7 },
    };
    const kept = keepStoredSheetLinePricing(now.data, old);
    expect(kept).toEqual({ ...old, postcard: { ...old.postcard, purpose: "card" } });
    expect(sheetLinePaperSheets(kept)).toBe(50);
    expect(postcardSummaryRu(kept)).toContain("A4+");
    // One more card: priced and laid out anew.
    const more = keepStoredSheetLinePricing({ ...now.data, quantity: 201 }, old);
    expect(more.postcard!.format).toBe("A3+");
  });
});

describe("A3+-only paper (textured, 32×45)", () => {
  const gesso: SheetPaperSnapshot = {
    id: "gesso",
    name: "Tintoretto Gesso 300g белая текстурная",
    gsm: 300,
    sheetWidthCm: 32,
    sheetHeightCm: 45,
    costPerSheet: 20,
    retailPricePerSheet: 36,
    dealerPricePerSheet: 30,
    retailPriceTwoSidesPerSheet: 42,
    dealerPriceTwoSidesPerSheet: null,
  };
  const build = (o: { qty: number; sides?: "one" | "two"; options?: Partial<PostcardOptions>; dealer?: boolean; paper?: SheetPaperSnapshot }) => {
    const built = buildPostcardLineData({
      paperSnapshot: o.paper ?? gesso,
      avgPaperCostPerSheet: null,
      presetId: "pc_a5",
      ...size("pc_a5"),
      sides: o.sides ?? "one",
      quantity: o.qty,
      options: opts(o.options),
      customerType: o.dealer ? "dealer" : "retail",
    });
    if (!built.ok) throw new Error(built.code);
    return built.data;
  };

  it("detects A3+-only papers by sheet size, never sticker paper", () => {
    expect(isA3NativePaper(gesso)).toBe(true);
    expect(isA3NativePaper({ ...gesso, sheetWidthCm: 45, sheetHeightCm: 32 })).toBe(true);
    expect(isA3NativePaper(paper(300))).toBe(false);
    expect(isA3NativePaper({ name: "A3+ самоклейка Fedrigoni", sheetWidthCm: 32, sheetHeightCm: 45 })).toBe(false);
    expect(isRegularSheetPaper(gesso)).toBe(false);
    expect(isRegularSheetPaper(paper(300))).toBe(true);
  });

  it("forces A3+ even when A4+ is requested", () => {
    const d = build({ qty: 8, options: { format: "A4+" } });
    expect(d.postcard!.format).toBe("A3+");
    expect(d.postcard!.sheetWidthCm).toBe(32);
    expect(d.cardsPerSheet).toBe(4); // A5 + bleed: 2 × 2 on 32 × 45
    expect(d.sheetsUsed).toBe(2);
  });

  it("one side: 36 lei per A3+ sheet, flat (no tier step)", () => {
    const d = build({ qty: 8 });
    // 2 sheets + 6 cuts.
    expect(d.sheetPricing).toMatchObject({ printMdl: 72, cutMdl: 6 });
    expect(d.totalSellPriceMdl).toBe(80);
    const big = build({ qty: 400 }); // 100 sheets — no retail tier step
    expect(big.sheetPricing!.printMdl).toBe(3600);
    expect(big.totalSellPriceMdl).toBe(3615);
  });

  it("two sides: 42 lei per A3+ sheet, not doubled", () => {
    const d = build({ qty: 8, sides: "two" });
    expect(d.sheetPricing!.printMdl).toBe(84);
    expect(d.totalSellPriceMdl).toBe(90);
    expect(d.postcard!.twoSidesRateFallback).toBeUndefined();
  });

  it("two sides without a two-side price: one side × 2, flagged", () => {
    const d = build({ qty: 8, sides: "two", dealer: true });
    expect(d.sheetPricing!.printMdl).toBe(120);
    expect(d.postcard!.twoSidesRateFallback).toBe(true);
  });

  it("writes off 1 paper sheet per A3+ sheet; finishing still counts 2 A4+; toner 2 clicks per side", () => {
    const d = build({ qty: 8, sides: "two", options: { lamination: "gloss" } });
    expect(d.sheetsUsed).toBe(2);
    expect(d.postcard!.paperSheetsUsed).toBe(2);
    expect(sheetLinePaperSheets(d)).toBe(2);
    expect(d.paperCostMdl).toBe(40); // 2 sheets × 20
    expect(d.sheetPricing!.laminationMdl).toBe(60); // 4 A4+ × 15
    expect(sheetLineTonerClicks(d)).toBe(8);
    expect(d.postcard!.a3NativePaper).toBe(true);
  });

  it("whole sheets on A3+-only paper", () => {
    const d = build({ qty: 5, options: { wholeSheet: true, format: "A4+" } });
    expect(d.postcard!.format).toBe("A3+");
    expect(d.sheetsUsed).toBe(5);
    expect(d.postcard!.paperSheetsUsed).toBe(5);
    expect(d.totalSellPriceMdl).toBe(180);
  });

  it("a whole A3+ sheet of ordinary A4+ paper writes off 2 A4+", () => {
    const d = build({ qty: 2, paper: paper(300), options: { wholeSheet: true, format: "A3+" } });
    expect(d.postcard!.paperSheetsUsed).toBe(4);
    expect(d.postcard!.a3NativePaper).toBeUndefined();
  });

  it("is excluded from the shop paper pickers (business cards, flyers)", () => {
    const rows = [
      { id: "gesso", name: gesso.name, gsm: 300, sheetWidthCm: 32, sheetHeightCm: 45 },
      { id: "a4", name: "A4+ 300gr", gsm: 300, sheetWidthCm: 22.5, sheetHeightCm: 32 },
      { id: "gesso350", name: "Textured 350", gsm: 350, sheetWidthCm: 45, sheetHeightCm: 32 },
    ];
    expect(pickShopPaperByGsm(rows, 300)?.id).toBe("a4");
    expect(pickShopBusinessCardPaper(rows)).toBeNull();
  });
});

describe("workshop cut (board «Рез», owner 2026-12-16)", () => {
  /** A line stored before 2026-12-16 with «Резка на Purcell». */
  const oldPurcell = () => {
    const d = line({ preset: "pc_a6", qty: 100 });
    return { ...d, postcard: { ...d.postcard!, figuredCut: true, marginMm: 3, gapMm: 3 } };
  };

  it("default: guillotine; an old figuredCut line: Purcell; the stored choice wins; whole sheet: none", () => {
    const d = line({ preset: "pc_a6", qty: 100 });
    expect(postcardWorkshopCut(d, null)).toBe("guillotine");
    expect(postcardWorkshopCut(d, "purcell")).toBe("purcell");
    expect(postcardWorkshopCut(d, "nonsense")).toBe("guillotine");
    expect(postcardWorkshopCut(oldPurcell(), null)).toBe("purcell");
    expect(postcardWorkshopCut(oldPurcell(), "guillotine")).toBe("guillotine");
    expect(postcardWorkshopCut(line({ preset: "pc_a6", qty: 5, o: { wholeSheet: true } }), "purcell")).toBeNull();
    expect(postcardWorkshopCut({ postcard: undefined }, "purcell")).toBeNull();
  });

  it("Purcell print layout follows the choice, never fewer sheets than ordered, price untouched", () => {
    const d = line({ preset: "pc_a6", qty: 100 });
    expect(postcardCutPrintLayout(d, "guillotine")).toBeNull();
    expect(postcardCutPrintLayout(d)).toBeNull();
    const p = postcardCutPrintLayout(d, "purcell")!;
    expect(p.cut.layout.cardsPerSheet).toBeLessThan(d.cardsPerSheet);
    expect(p.sheets).toBeGreaterThan(d.sheetsUsed);
    expect(p.perSheetChanged).toBe(true);
    expect(postcardCutPrintLayout(oldPurcell())).not.toBeNull();
    expect(postcardCutPrintLayout(oldPurcell(), "guillotine")).toBeNull();
  });

  it("preview and steps follow the choice", () => {
    const d = line({ preset: "pc_a6", qty: 100 });
    expect(postcardPreviewFromLineData(d, "guillotine")!.cut).toBe(false);
    expect(postcardPreviewFromLineData(d, "purcell")!.cut).toBe(true);
    const p = postcardCutPrintLayout(d, "purcell")!;
    const steps = postcardStepsRu(d, "purcell", { sheets: p.sheets, perSheet: p.cut.layout.cardsPerSheet });
    expect(steps.some((x) => x.startsWith(`Резка Purcell: ${p.sheets} л. A4+`))).toBe(true);
    expect(steps[0]).toContain(`${p.sheets} л.`);
    expect(postcardStepsRu(d, "guillotine").some((x) => x.startsWith("Гильотина"))).toBe(true);
  });

  it("an old Purcell line re-saved without changes keeps its stored price; a real change re-prices as guillotine", () => {
    const stored = { ...oldPurcell(), totalSellPriceMdl: 999 };
    const resaved = line({ preset: "pc_a6", qty: 100 });
    expect(samePostcardPricing(resaved.postcard, stored.postcard)).toBe(true);
    expect(keepStoredSheetLinePricing(resaved, stored).totalSellPriceMdl).toBe(999);
    const changed = line({ preset: "pc_a6", qty: 120 });
    expect(keepStoredSheetLinePricing(changed, stored).totalSellPriceMdl).toBe(changed.totalSellPriceMdl);
    expect(changed.postcard!.figuredCut).toBe(false);
  });
});

describe("order-form sheet preview: the picture placed as the sheet prints it", { timeout: 60_000 }, () => {
  /** Top half red, bottom half blue, `w × h` px. */
  async function halves(w: number, h: number): Promise<Buffer> {
    const bottom = await sharp({ create: { width: w, height: h - Math.round(h / 2), channels: 3, background: { r: 0, g: 0, b: 255 } } }).png().toBuffer();
    return sharp({ create: { width: w, height: h, channels: 3, background: { r: 255, g: 0, b: 0 } } })
      .composite([{ input: bottom, left: 0, top: Math.round(h / 2) }])
      .png()
      .toBuffer();
  }

  /** Where the red half lies in the first card of the PRINT raster. */
  async function printedRedSide(layout: ReturnType<typeof computePostcardLayout>, art: Buffer): Promise<"top" | "left" | "right" | "bottom"> {
    const [front] = await buildBusinessCardSheetPngs({ layout, sides: [{ label: "front", fileName: "a.png", buffer: art }], outline: false });
    const { data, info } = await sharp(front!.png).raw().toBuffer({ resolveWithObject: true });
    const p = layout.placements[0]!;
    const isRed = (fx: number, fy: number) => {
      const i = (cmToPx(p.yCm + p.heightCm * fy, 300) * info.width + cmToPx(p.xCm + p.widthCm * fx, 300)) * info.channels;
      return data[i]! > 200 && data[i + 2]! < 60;
    };
    if (isRed(0.5, 0.15)) return "top";
    if (isRed(0.15, 0.5)) return "left";
    if (isRed(0.85, 0.5)) return "right";
    return "bottom";
  }

  // 15 × 10 lies turned on A4+ (2 × 2), 10 × 15 upright (2 × 2): both grids, both ways the file lies.
  for (const [tw, th] of [[15, 10], [10, 15]] as const) {
    const layout = computePostcardLayout({ format: "A4+", trimWidthCm: tw, trimHeightCm: th, wholeSheet: false, figuredCut: false });
    for (const [label, w, h] of [["lying", 616, 416], ["standing", 416, 616]] as const) {
      it(`${tw} × ${th} (grid ${layout.rotated ? "turned" : "upright"}), ${label} file: turned like the print, never squashed`, async () => {
        const data = postcardSheetPreview({
          format: "A4+",
          trimWidthCm: tw,
          trimHeightCm: th,
          wholeSheet: false,
          figuredCut: false,
          roundedCorners: false,
          layout,
          artwork: { widthPx: w, heightPx: h },
        });
        // The picture's box in the preview has the file's proportions (± the 3 % bleed difference).
        const [artW, artH] = data.rotated ? [data.slotHeightCm, data.slotWidthCm] : [data.slotWidthCm, data.slotHeightCm];
        expect(Math.abs(Math.log(artW / artH / (w / h)))).toBeLessThan(0.03);
        // Its top (red) lands where the PRINT puts it: counter-clockwise turn → the left edge.
        expect(data.turnCounterClockwise === true).toBe(data.rotated === true);
        expect(await printedRedSide(layout, await halves(w, h))).toBe(data.rotated ? "left" : "top");
      });
    }
  }

  it("no artwork (the board, a PDF): the grid as before, nothing turned", () => {
    const layout = computePostcardLayout({ format: "A4+", trimWidthCm: 15, trimHeightCm: 10, wholeSheet: false, figuredCut: false });
    const data = postcardSheetPreview({ format: "A4+", trimWidthCm: 15, trimHeightCm: 10, wholeSheet: false, figuredCut: false, roundedCorners: false, layout });
    expect(data.rotated).toBeUndefined();
    // Set (false): the preview follows the sheet raster's turn, not the sticker rule.
    expect(data.turnCounterClockwise).toBe(false);
  });

  it("a whole sheet: a lying file on the standing sheet is turned, as printed", () => {
    const layout = computePostcardLayout({ format: "A4+", trimWidthCm: 22.5, trimHeightCm: 32, wholeSheet: true, figuredCut: false });
    const preview = (w: number, h: number) =>
      postcardSheetPreview({ format: "A4+", trimWidthCm: 22.5, trimHeightCm: 32, wholeSheet: true, figuredCut: false, roundedCorners: false, layout, artwork: { widthPx: w, heightPx: h } });
    expect(preview(3508, 2480).rotated).toBe(true);
    expect(preview(2480, 3508).rotated).toBeUndefined();
  });
});
