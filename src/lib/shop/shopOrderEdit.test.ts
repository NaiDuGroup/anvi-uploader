import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { carryShopSheetFields, shopLineDataAfterEdit, shopPackRunToKeep } from "./shopOrderEdit";

describe("carryShopSheetFields", () => {
  it("keeps the checkout's artwork fit and shop product on a re-resolved sheet line", () => {
    const prev = { quantity: 50, artworkFit: "cover", shopPrint: { product: "flyers", finishingRu: "Листовки" } };
    expect(carryShopSheetFields(prev, { quantity: 100 })).toEqual({
      quantity: 100,
      artworkFit: "cover",
      shopPrint: { product: "flyers", finishingRu: "Листовки" },
    });
  });

  it("leaves a studio line and an explicit new value alone", () => {
    const next = { quantity: 100 };
    expect(carryShopSheetFields({ quantity: 50 }, next)).toBe(next);
    expect(carryShopSheetFields({ artworkFit: "cover" }, { artworkFit: "contain" })).toEqual({ artworkFit: "contain" });
    expect(carryShopSheetFields(null, next)).toBe(next);
  });
});

describe("shopLineDataAfterEdit", () => {
  const mug = { kind: "mug", title: "Cană", optionsText: "Negru", quantity: 1, unitPrice: 160, total: 160, quote: { kind: "mug" } };

  it("changes nothing while the line keeps the buyer's price", () => {
    expect(shopLineDataAfterEdit(mug, { quantity: 1, total: 160 }, "ro")).toBeNull();
    // A different staff count at the same price (e.g. m² vs pieces) is not shown to the buyer.
    expect(shopLineDataAfterEdit(mug, { quantity: 3, total: 160 }, "ro")).toBeNull();
    expect(shopLineDataAfterEdit(mug, { quantity: 1, total: null }, "ro")).toBeNull();
  });

  it("writes a new quantity and price into the buyer's line, keeping its title and quote", () => {
    expect(shopLineDataAfterEdit({ ...mug, quote: { kind: "mug", quantity: 1 } }, { quantity: 2, total: 300 }, "ro")).toEqual({
      ...mug,
      quote: { kind: "mug", quantity: 2 },
      quantity: 2,
      unitPrice: 150,
      total: 300,
      staffEdited: true,
    });
  });

  it("keeps the file count of a photo print line", () => {
    const print = { kind: "print", title: "Foto", quantity: 3, unitPrice: 10, total: 30, quote: {} };
    expect(shopLineDataAfterEdit(print, { quantity: 1, total: 40 }, "ro")).toMatchObject({ quantity: 3, total: 40 });
  });

  it("describes a line the studio added in the order's language", () => {
    expect(shopLineDataAfterEdit(null, { quantity: 2, total: 90 }, "ru")).toEqual({
      kind: "studio",
      title: "Позиция добавлена студией",
      quantity: 2,
      unitPrice: 45,
      total: 90,
      staffEdited: true,
    });
    expect(shopLineDataAfterEdit(null, { quantity: null, total: 90 }, null)).toMatchObject({ title: "Poziție adăugată de studio", quantity: 1 });
    expect(shopLineDataAfterEdit(null, { quantity: 1, total: null }, "ru")).toBeNull();
  });
});

describe("shopPackRunToKeep", () => {
  const stored = {
    productType: "flyer",
    sheetPaperId: "p300",
    businessCardLineData: {
      pricingSource: "shop_pack",
      quantity: 50,
      cardsPerSheet: 4,
      sides: "one",
      presetId: "flyer_a6",
      totalSellPriceMdl: 150,
      pricePerCardMdl: 3,
      paperSnapshot: { id: "p300" },
    },
  };
  const input = { productType: "flyer", sheetPaperId: "p300", cardSides: "one", cardPresetId: "flyer_a6" };

  it("keeps the buyer's run and pack price, also when the wizard rounded it up to whole sheets", () => {
    const keep = { quantity: 50, shopPack: { totalSellPriceMdl: 150, pricePerCardMdl: 3 } };
    expect(shopPackRunToKeep(stored, { ...input, quantity: 50 })).toEqual(keep);
    expect(shopPackRunToKeep(stored, { ...input, quantity: 52 })).toEqual(keep);
  });

  it("uses the calculated pack price under a staff manual price", () => {
    const manual = { ...stored, businessCardLineData: { ...stored.businessCardLineData, totalSellPriceMdl: 120, computedTotalSellPriceMdl: 150 } };
    expect(shopPackRunToKeep(manual, { ...input, quantity: 50 })?.shopPack.totalSellPriceMdl).toBe(150);
  });

  it("lets go once the staff change the run, paper, sides or size, and for studio lines", () => {
    expect(shopPackRunToKeep(stored, { ...input, quantity: 100 })).toBeNull();
    expect(shopPackRunToKeep(stored, { ...input, quantity: 50, sheetPaperId: "p250" })).toBeNull();
    expect(shopPackRunToKeep(stored, { ...input, quantity: 50, cardSides: "two" })).toBeNull();
    expect(shopPackRunToKeep(stored, { ...input, quantity: 50, cardPresetId: "flyer_a5" })).toBeNull();
    const studio = { ...stored, businessCardLineData: { ...stored.businessCardLineData, pricingSource: undefined } };
    expect(shopPackRunToKeep(studio, { ...input, quantity: 52 })).toBeNull();
  });
});
