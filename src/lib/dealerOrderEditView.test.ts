import { describe, expect, it } from "vitest";
import { toDealerEditLine, type DealerEditLineSource } from "@/lib/dealerOrderEditView";
import { parseDtfLineData } from "@/lib/dtf/parseDtfLineData";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import { parseBusinessCardLineData, businessCardTrimSize } from "@/lib/businessCard/parseBusinessCardLineData";
import { dtfDraftFromLineData } from "@/lib/dtf/dtfDraft";
import { uvDraftFromLineData } from "@/lib/uv/uvDraft";
import { sublimationDraftFromLineData } from "@/lib/sublimation/sublimationDraft";
import type { DtfCatalogJson } from "@/lib/dtf/dtfDto";
import { DTF_LINE_DATA_VERSION } from "@/lib/dtf/types";
import { UV_LINE_DATA_VERSION } from "@/lib/uv/types";
import { SUBLIMATION_LINE_DATA_VERSION } from "@/lib/sublimation/types";
import { parseOrderLineSetData } from "@/lib/giftSet/giftSet";
import { postcardDraftFromLineData } from "@/lib/postcard/postcardDraft";
import { stickerCopiesStrFromLineData, stickerDraftFromLineData } from "@/lib/stickerSheet/stickerSheetDraft";
import { stickerLineInputSchema, postcardLineInputSchema } from "@/lib/validations";
import { stickerPerSheetOf, stickerSheetsFromCopies } from "@/lib/stickerSheet/stickerSheet";

/** Money / production figures that must never reach the dealer. */
const SECRET_KEY = /cost|purchase|margin|profit|consumption|ink|sellPrice|dealerPrice|unitPrice|totalSell|price/i;

/** Every key path whose key looks secret and whose value is not an empty object. */
function leakedPaths(value: unknown, path = ""): string[] {
  if (value == null || typeof value !== "object") return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    const p = path ? `${path}.${k}` : k;
    const emptyObject = v != null && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 0;
    // `studioPrice` (top level): the studio's «ручная цена» — what the dealer pays, shown read-only.
    // `sheetSoldPrice` (top level): what the dealer pays for a sheet line.
    if (p === "studioPrice" || p === "sheetSoldPrice") continue;
    if (SECRET_KEY.test(k) && !emptyObject) out.push(p);
    out.push(...leakedPaths(v, p));
  }
  return out;
}

const COSTS = { garmentCostMdl: 55, filmCostMdl: 3.2, inkCostMdl: 1.1, totalCostMdl: 59.3 };
const PRICING = { unitPriceMdl: 150, totalSellPriceMdl: 1500, dealerPriceMdl: 120 };
const CONSUMPTION = { filmMeters: 0.4, inkMl: 3 };

const dtfFull = {
  version: DTF_LINE_DATA_VERSION,
  garmentSource: "stock",
  garment: { garmentProductId: "g-1", name: "Tee", purchaseCostMdl: 55, sku: "TEE-1" },
  customerType: "dealer",
  sizes: [{ size: "M", quantity: 4, unitCostMdl: 55 }, { size: "L", quantity: 6 }],
  quantity: 10,
  layoutKey: "L1",
  runQuantity: 20,
  zones: [
    { id: "z1", placement: "front", presetId: "A4", presetLabel: "A4", customSize: false, widthCm: 21, heightCm: 29.7, unitFormatPriceMdl: 100, runDiscountPct: 10 },
    { id: "z2", placement: "other", placementNote: "рукав", presetId: "A6", presetLabel: "A6", customSize: true, widthCm: 8, heightCm: 9, noPress: true },
  ],
  filmPrintableWidthCm: 58,
  filmGapCm: 0.3,
  consumption: CONSUMPTION,
  pricing: PRICING,
  costs: COSTS,
  estimatedProfitMdl: 400,
};

const uvFull = {
  version: UV_LINE_DATA_VERSION,
  source: "stock",
  technique: "transfer",
  customerType: "dealer",
  item: { variantId: "v-1", name: "Notebook", purchaseCostMdl: 30, avgPurchaseCost: 31 },
  clientItem: null,
  quantity: 3,
  zones: [{ id: "main", placement: "front", placementLabel: "", widthCm: 10, heightCm: 5, whiteLayers: 1, varnish: true, primer: false, areaCostMdl: 4 }],
  consumption: CONSUMPTION,
  pricing: { ...PRICING, priceNotSet: false },
  costs: COSTS,
  estimatedProfitMdl: 20,
};

const sublFull = {
  version: SUBLIMATION_LINE_DATA_VERSION,
  source: "client",
  customerType: "dealer",
  item: null,
  clientItem: { description: "подушка", notes: "белая", widthCm: 30, heightCm: 30, costMdl: 0 },
  quantity: 2,
  consumption: CONSUMPTION,
  pricing: PRICING,
  costs: COSTS,
};

const lfFull = {
  printWidthCm: 100,
  printHeightCm: 50,
  quantity: 2,
  customerType: "dealer",
  materialFamilyKey: "banner",
  pricingPolicy: "min_sufficient_width",
  materialSnapshot: { id: "m-1", name: "Banner 440", costPerLinearMeterMdl: 40, sellPricePerSqmMdl: 200 },
  sizePresetSnapshot: { presetId: "p-1", label: "1×0.5", priceMdl: 300 },
  finishing: { input: { eyelets: "corners" }, priceMdl: 20 },
  kit: { id: "rollup", priceMdl: 900, costMdl: 400 },
  totalSellPrice: 600,
  calculatedLinearMeters: 1.1,
  materialCostMdl: 44,
};

const bcFull = {
  quantity: 100,
  cardsPerSheet: 21,
  sheetsUsed: 5,
  cardWidthCm: 9.4,
  cardHeightCm: 5.4,
  cardTrimWidthCm: 9,
  cardTrimHeightCm: 5,
  bleedCm: 0.2,
  sides: "two",
  customerType: "dealer",
  presetId: "standard",
  paperSnapshot: { id: "paper-1", name: "Coated 300", pricePerSheetMdl: 6, costPerSheetMdl: 2 },
  layout: { cols: 3, rows: 7, marginsCm: 0.5 },
  pricePerSheetMdl: 6,
  totalSellPriceMdl: 300,
  paperCostMdl: 10,
};

function source(over: Partial<DealerEditLineSource>): DealerEditLineSource {
  return {
    id: "line-1",
    sortOrder: 0,
    productType: "paper_print",
    stockVariantId: null,
    largeFormatMaterialId: null,
    sheetPaperId: null,
    mugLayoutData: null,
    notebookLayoutData: null,
    penLayoutData: null,
    mugProductSnapshot: null,
    notebookProductSnapshot: null,
    penProductSnapshot: null,
    largeFormatLineData: null,
    businessCardLineData: null,
    dtfLineData: null,
    uvLineData: null,
    sublimationLineData: null,
    files: [{ id: "f-1", fileName: "a.png", copies: 1, color: "color", paperType: null, pageCount: null }],
    ...over,
  };
}

describe("toDealerEditLine: cost-free prefill", () => {
  const lines = [
    toDealerEditLine(source({ productType: "dtf_apparel", dtfLineData: dtfFull })),
    toDealerEditLine(source({ productType: "uv_print", uvLineData: uvFull })),
    toDealerEditLine(source({ productType: "sublimation_print", sublimationLineData: sublFull })),
    toDealerEditLine(source({ productType: "large_format_print", largeFormatLineData: lfFull, largeFormatMaterialId: "m-1" })),
    toDealerEditLine(source({ productType: "business_card", businessCardLineData: bcFull, sheetPaperId: "paper-1" })),
    toDealerEditLine(
      source({
        productType: "mug",
        stockVariantId: "v-mug",
        mugProductSnapshot: { nameRo: "Cana", nameRu: "Кружка", nameEn: "Mug", purchaseCost: 25, dealerPrice: 60, sellPrice: 90 },
      }),
    ),
  ];

  it("leaks no cost, price, margin or consumption figure", () => {
    for (const line of lines) {
      expect(leakedPaths(line)).toEqual([]);
      const text = JSON.stringify(line);
      for (const secret of ["55", "59.3", "1500", "400", "TEE-1", "costPerLinearMeter", "pricePerSheet", "purchaseCost", "paperCost"]) {
        expect(text.includes(secret), `${secret} in ${text}`).toBe(false);
      }
    }
  });

  it("is still accepted by the wizard's line parsers", () => {
    expect(parseDtfLineData(lines[0]!.dtfLineData)).not.toBeNull();
    expect(parseUvLineData(lines[1]!.uvLineData)).not.toBeNull();
    expect(parseSublimationLineData(lines[2]!.sublimationLineData)).not.toBeNull();
    expect(parseLargeFormatLineData(lines[3]!.largeFormatLineData)).not.toBeNull();
    expect(parseBusinessCardLineData(lines[4]!.businessCardLineData)).not.toBeNull();
  });

  it("rebuilds the same editor drafts as the full stored data", () => {
    const catalog = { garments: [], presets: [], settings: {}, unitCosts: {} } as unknown as DtfCatalogJson;
    expect(dtfDraftFromLineData(parseDtfLineData(lines[0]!.dtfLineData)!, catalog)).toEqual(
      dtfDraftFromLineData(parseDtfLineData(dtfFull)!, catalog),
    );
    expect(uvDraftFromLineData(parseUvLineData(lines[1]!.uvLineData)!)).toEqual(
      uvDraftFromLineData(parseUvLineData(uvFull)!),
    );
    // An old UV-DTF line with one white layer opens with the fixed two.
    expect((lines[1]!.uvLineData as { zones: { whiteLayers: number }[] }).zones[0]!.whiteLayers).toBe(2);
    expect(uvDraftFromLineData(parseUvLineData(uvFull)!).zones[0]!.whiteLayers).toBe(2);
    expect(sublimationDraftFromLineData(parseSublimationLineData(lines[2]!.sublimationLineData)!)).toEqual(
      sublimationDraftFromLineData(parseSublimationLineData(sublFull)!),
    );
    const bc = parseBusinessCardLineData(lines[4]!.businessCardLineData)!;
    expect(businessCardTrimSize(bc)).toEqual(businessCardTrimSize(parseBusinessCardLineData(bcFull)!));
    expect(bc.paperSnapshot.id).toBe("paper-1");
    expect(bc.sides).toBe("two");
    const lf = parseLargeFormatLineData(lines[3]!.largeFormatLineData)!;
    expect(lf.materialSnapshot.id).toBe("m-1");
    expect(lf.sizePresetSnapshot?.presetId).toBe("p-1");
    expect(lf.finishing?.input).toEqual({ eyelets: "corners" });
    expect(lf.kit?.id).toBe("rollup");
    expect(lf.materialFamilyKey).toBe("banner");
  });

  it("large format «Резка по контуру»: the cut as chosen, never its frames / metres / fee", () => {
    const withCut = {
      ...lfFull,
      contourCut: { enabled: true, shape: "rounded", radiusMm: 3, outline: false, frames: 2, contourMeters: 26.3, feeMdl: 79 },
    };
    const out = toDealerEditLine(source({ productType: "large_format_print", largeFormatLineData: withCut, largeFormatMaterialId: "m-1" }));
    const cut = (out.largeFormatLineData as { contourCut?: Record<string, unknown> }).contourCut;
    expect(cut).toEqual({ enabled: true, shape: "rounded", radiusMm: 3, outline: false });
    expect(leakedPaths(out)).toEqual([]);
    expect(JSON.stringify(out)).not.toMatch(/feeMdl|contourMeters|frames/);
  });

  it("says whether the line waits (the wizard puts newly cut lines together, never one that needs a layout)", () => {
    expect(toDealerEditLine(source({ productionStatus: "NEEDS_LAYOUT" })).productionStatus).toBe("NEEDS_LAYOUT");
    expect(toDealerEditLine(source({})).productionStatus).toBeNull();
  });

  it("keeps the stock variant, files and the public product name", () => {
    const mug = lines[5]!;
    expect(mug.stockVariantId).toBe("v-mug");
    expect(mug.mugProductSnapshot).toMatchObject({ nameRu: "Кружка" });
    expect(mug.files).toEqual([{ id: "f-1", fileName: "a.png", copies: 1, color: "color", paperType: null, pageCount: null }]);
  });
});

describe("toDealerEditLine: «Набор» set lines", () => {
  const setData = {
    version: 1,
    templateId: "pen_notebook_mug",
    name: "Ручка + блокнот + кружка",
    kind: "assembled",
    role: "mug",
    roleLabel: "Кружка",
    quantity: 5,
    customerType: "dealer",
    unitPriceMdl: 449,
    priceSource: "manual",
    lineUnitPriceMdl: 160,
    lineTotalMdl: 800,
    boxSku: "EW-BOX-300X230X85",
  };
  const line = toDealerEditLine(source({ productType: "mug", stockVariantId: "v-mug", setGroupId: "g-1", setData }));

  it("keeps the set so the wizard reopens the set (not loose lines)", () => {
    expect(line.setGroupId).toBe("g-1");
    const parsed = parseOrderLineSetData(line.setData)!;
    expect(parsed).toMatchObject({ templateId: "pen_notebook_mug", role: "mug", quantity: 5, kind: "assembled" });
    // No staff manual price is carried into the dealer's edit.
    expect(parsed.priceSource).toBe("retail");
  });

  it("sends no set prices", () => {
    expect(leakedPaths(line)).toEqual([]);
    expect(JSON.stringify(line).includes("449")).toBe(false);
  });

  it("lines outside a set stay without set data", () => {
    const plain = toDealerEditLine(source({ productType: "mug" }));
    expect(plain.setGroupId).toBeNull();
    expect(plain.setData).toBeNull();
  });
});

describe("toDealerEditLine: the studio's price of a line", () => {
  it("carries the studio's per-piece price of a «Другое изделие», nothing for a calculated line", () => {
    const priced = toDealerEditLine(
      source({ productType: "custom_item", customItemData: { name: "Пазл", quantity: 3 }, manualUnitPriceMdl: 80 }),
    );
    expect(priced.studioPrice).toEqual({ unitMdl: 80, lineTotalMdl: null });
    expect(toDealerEditLine(source({ productType: "custom_item", customItemData: { name: "Пазл", quantity: 3 } })).studioPrice).toBeNull();
  });
});

describe("toDealerEditLine: sheet lines (cards, postcards, stickers)", () => {
  const postcard = {
    purpose: "invitation", format: "A3+", wholeSheet: false, lamination: "matte", creaseLines: 2, roundedCorners: true, figuredCut: true,
    sheetWidthCm: 32, sheetHeightCm: 45, marginMm: 10, gapMm: 3, paperSheetsUsed: 8, passes: 8,
    printRatePerPassMdl: 17, tierMinPasses: 1, breakdown: { printMdl: 136, laminationCostMdl: 9 },
  };
  const stickerSheet = {
    shape: "rounded", cut: true, format: "A4+", widthMm: 60, heightMm: 40, quantityMode: "sheets",
    marginMm: 10, gapMm: 3, paperSheetsUsed: 3, tierMinSheets: 5,
  };
  const pcFull = { ...bcFull, postcard };
  const stFull = { ...bcFull, stickerSheet };
  const pc = toDealerEditLine(source({ productType: "postcard", businessCardLineData: pcFull }));
  const st = toDealerEditLine(source({ productType: "sticker_sheet", businessCardLineData: stFull }));

  it("postcards reopen with the same options (the save was refused without them)", () => {
    const draft = postcardDraftFromLineData(parseBusinessCardLineData(pc.businessCardLineData)!);
    expect(draft).toEqual(postcardDraftFromLineData(parseBusinessCardLineData(pcFull)!));
    expect(postcardLineInputSchema.safeParse(draft).success).toBe(true);
  });

  it("a flyer reopens with its lamination, also one a storefront buyer paid for, without the rate", () => {
    for (const lam of [{ flyerLamination: { finish: "gloss", perSheetMdl: 15, laminationMdl: 135 } }, { shopPrint: { product: "flyers", format: "a6", lamination: "gloss", finishingRu: "" } }]) {
      const line = toDealerEditLine(source({ productType: "flyer", businessCardLineData: { ...bcFull, ...lam } }));
      expect(parseBusinessCardLineData(line.businessCardLineData)!.flyerLamination).toEqual({ finish: "gloss" });
      expect(leakedPaths(line)).toEqual([]);
    }
    expect(toDealerEditLine(source({ productType: "flyer", businessCardLineData: bcFull })).businessCardLineData).not.toHaveProperty("flyerLamination");
  });

  it("stickers reopen with the same options and run", () => {
    const data = parseBusinessCardLineData(st.businessCardLineData)!;
    const full = parseBusinessCardLineData(stFull)!;
    expect(stickerDraftFromLineData(data)).toEqual(stickerDraftFromLineData(full));
    expect(stickerCopiesStrFromLineData(data)).toBe(stickerCopiesStrFromLineData(full));
    expect(stickerLineInputSchema.safeParse(data.stickerSheet).success).toBe(true);
  });

  it("a sticker's «Как резать» reopens as saved (the dealer's save would have reset it to «По форме»)", () => {
    const contour = { ...stickerSheet, shape: "contour", cutModeChoice: "auto", cutMode: "each" };
    const line = toDealerEditLine(source({ productType: "sticker_sheet", businessCardLineData: { ...bcFull, stickerSheet: contour } }));
    const draft = stickerDraftFromLineData(parseBusinessCardLineData(line.businessCardLineData)!)!;
    expect([draft.cutMode, draft.cutModeResolved]).toEqual(["auto", "each"]);
    expect(leakedPaths(line)).toEqual([]);
  });

  it("a staff «Пакет файлов» of mixed sizes reopens as one pack: pooled, its sizes and each design's own size", () => {
    const pack = {
      ...stickerSheet,
      shape: "rect",
      format: "A3+",
      widthMm: 100,
      heightMm: 90,
      quantityMode: "pieces",
      pooled: true,
      mixedSizes: true,
      sizes: [
        { widthMm: 100, heightMm: 90, pieces: 8, designs: 2 },
        { widthMm: 70, heightMm: 110, pieces: 3, designs: 1 },
      ],
    };
    const line = toDealerEditLine(
      source({
        productType: "sticker_sheet",
        businessCardLineData: { ...bcFull, stickerSheet: pack },
        files: [
          { id: "a", fileName: "a.png", copies: 5, color: "color", paperType: "business_card_front", pageCount: null, stickerWidthMm: 100, stickerHeightMm: 90 },
          { id: "b", fileName: "b.png", copies: 3, color: "color", paperType: "business_card_front", pageCount: null, stickerWidthMm: 70, stickerHeightMm: 110 },
          { id: "c", fileName: "c.png", copies: 3, color: "color", paperType: "business_card_front", pageCount: null },
        ],
      }),
    );
    const st = parseBusinessCardLineData(line.businessCardLineData)!.stickerSheet!;
    expect([st.pooled, st.mixedSizes, st.sizes]).toEqual([true, true, pack.sizes]);
    expect(stickerDraftFromLineData(parseBusinessCardLineData(line.businessCardLineData)!)?.pooled).toBe(true);
    expect(line.files.map((f) => [f.stickerWidthMm ?? null, f.stickerHeightMm ?? null])).toEqual([
      [100, 90],
      [70, 110],
      [null, null],
    ]);
    expect(leakedPaths(line)).toEqual([]);
  });

  it("a staff «Пакет файлов» counted «листов» reopens «листов» with the same sheets per file", () => {
    const pack = {
      ...stickerSheet,
      shape: "circle",
      format: "A4+",
      widthMm: 30,
      heightMm: 30,
      quantityMode: "sheets",
      pooled: true,
      mixedSizes: true,
      sizes: [
        { widthMm: 30, heightMm: 30, pieces: 460, designs: 2 },
        { widthMm: 40, heightMm: 40, pieces: 240, designs: 2 },
      ],
    };
    const file = (id: string, copies: number, d: number) => ({
      id, fileName: `${id}.png`, copies, color: "color", paperType: "business_card_front", pageCount: null, stickerWidthMm: d, stickerHeightMm: d,
    });
    const line = toDealerEditLine(
      source({
        productType: "sticker_sheet",
        businessCardLineData: { ...bcFull, stickerSheet: pack },
        files: [file("a", 230, 30), file("b", 120, 40), file("c", 120, 40), file("d", 230, 30)],
      }),
    );
    const data = parseBusinessCardLineData(line.businessCardLineData)!;
    expect([data.stickerSheet?.pooled, data.stickerSheet?.quantityMode]).toEqual([true, "sheets"]);
    const draft = stickerDraftFromLineData(data)!;
    expect([draft.pooled, draft.packBySheets]).toEqual([true, true]);
    // The dealer's wizard derives the sheets from the pieces with its own settings: 5 / 5 / 5 / 5.
    const per = (d: number) => stickerPerSheetOf({ format: "A4+", shape: "circle", cut: true, marginMm: 5, gapMm: 3, widthMm: d, heightMm: d });
    expect(line.files.map((f) => stickerSheetsFromCopies(f.copies, per(f.stickerWidthMm!)))).toEqual([5, 5, 5, 5]);
    expect(stickerLineInputSchema.safeParse({ ...data.stickerSheet, quantityMode: "sheets" }).data?.quantityMode).toBe("sheets");
    expect(leakedPaths(line)).toEqual([]);
  });

  it("sends no rates, passes, breakdown or cost", () => {
    for (const line of [pc, st]) {
      expect(leakedPaths(line)).toEqual([]);
      expect(JSON.stringify(line)).not.toMatch(/breakdown|printRate|passes|paperSheetsUsed|tierMin|paperCost/);
    }
  });

  it("carries the price the dealer was sold at", () => {
    expect(pc.sheetSoldPrice).toEqual({ totalMdl: 300, perSheetMdl: 6 });
    expect(toDealerEditLine(source({ productType: "mug" })).sheetSoldPrice).toBeNull();
    // No figures stored: the wizard's calculator prices the row.
    const { totalSellPriceMdl: _t, ...noTotal } = bcFull;
    void _t;
    expect(toDealerEditLine(source({ productType: "business_card", businessCardLineData: noTotal })).sheetSoldPrice).toBeNull();
  });

  it("a «ручная цена» comes as studioPrice only, never the calculated total", () => {
    const manual = { ...bcFull, totalSellPriceMdl: 250, manualTotalSellPriceMdl: 250, computedTotalSellPriceMdl: 300 };
    const line = toDealerEditLine(source({ productType: "business_card", businessCardLineData: manual }));
    expect(line.studioPrice).toEqual({ unitMdl: null, lineTotalMdl: 250 });
    expect(line.sheetSoldPrice).toBeNull();
  });
});

describe("dealer sold price of a line priced by «Исключения из формулы»", () => {
  it("says the item and the dealer's own price per piece, nothing else of the breakdown", async () => {
    const { dealerEditSheetSoldPrice } = await import("@/lib/dealerOrderEditView");
    const data = { totalSellPriceMdl: 350, pricePerSheetMdl: 14, sheetPricing: { printMdl: 350, cutMdl: 0, exception: { item: "invitation", perPieceMdl: 7 } } };
    expect(dealerEditSheetSoldPrice(data)).toEqual({ totalMdl: 350, perSheetMdl: 14, exception: { item: "invitation", perPieceMdl: 7 } });
    expect(dealerEditSheetSoldPrice({ totalSellPriceMdl: 85, pricePerSheetMdl: 8.5 })).toEqual({ totalMdl: 85, perSheetMdl: 8.5 });
  });
});
