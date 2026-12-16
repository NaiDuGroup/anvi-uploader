import { describe, expect, it } from "vitest";
import { buildUvLineData } from "@/lib/uv/buildUvLineData";
import type { UvStockItemJson } from "@/lib/uv/dto";
import { INK_COSTS, SETTINGS, uuid } from "@/lib/uv/uvTestFixtures";
import {
  notebookLineTotalMdl,
  notebookOffersSecondSide,
  notebookSecondSideUnitMdl,
  notebookUnitPriceMdl,
  withNotebookSecondSide,
} from "./notebookSecondSide";

/** «Блокнот Черный A5»: 250 lei retail, dealer 180; back cover +70 retail / +40 dealer. */
const NOTEBOOK: UvStockItemJson = {
  id: uuid(20),
  itemId: uuid(21),
  categoryCode: "notebooks",
  categoryNames: { ro: "Caiete", ru: "Блокноты", en: "Notebooks" },
  itemNames: { ro: "Caiet negru A5", ru: "Блокнот Черный A5", en: "Notebook black A5" },
  name: "Caiet negru A5",
  sku: "S3-CBL-A5",
  variantLabel: null,
  colorHex: "#000000",
  imageUrl: null,
  stockQuantity: 50,
  unitCostMdl: 60,
  priceTiers: [{ minQty: 1, priceMdl: 250 }],
  dealerPriceMdl: 180,
  printArea: { widthCm: 14.8, heightCm: 21 },
  printNorms: { whiteLayers: 1, varnish: false, primer: false },
  secondSidePriceMdl: 70,
  secondSideDealerPriceMdl: 40,
};

const NO_DEALER_BACK: UvStockItemJson = { ...NOTEBOOK, secondSideDealerPriceMdl: null };
const NO_BACK: UvStockItemJson = { ...NOTEBOOK, secondSidePriceMdl: null, secondSideDealerPriceMdl: null };

function quote(item: UvStockItemJson, quantity: number, customerType: "retail" | "dealer") {
  return buildUvLineData(
    {
      source: "stock",
      variantId: item.id,
      quantity,
      zones: [{ id: "main", placement: "front", whiteLayers: 1, varnish: false, primer: false }],
    },
    customerType,
    { item, settings: SETTINGS, inkCosts: INK_COSTS },
  );
}

describe("notebook back cover price", () => {
  it("is offered only with a retail second-side price on the card", () => {
    expect(notebookOffersSecondSide(NOTEBOOK)).toBe(true);
    expect(notebookOffersSecondSide(NO_BACK)).toBe(false);
    expect(notebookOffersSecondSide(null)).toBe(false);
  });

  it("retail: +70 per notebook", () => {
    expect(notebookSecondSideUnitMdl(NOTEBOOK, "retail")).toBe(70);
    expect(notebookUnitPriceMdl(250, NOTEBOOK, "retail", true)).toBe(320);
    expect(notebookUnitPriceMdl(250, NOTEBOOK, "retail", false)).toBe(250);
  });

  it("dealer: +40 per notebook", () => {
    expect(notebookSecondSideUnitMdl(NOTEBOOK, "dealer")).toBe(40);
    expect(notebookUnitPriceMdl(180, NOTEBOOK, "dealer", true)).toBe(220);
  });

  it("dealer without a dealer back price: not priced (the studio prices it)", () => {
    expect(notebookSecondSideUnitMdl(NO_DEALER_BACK, "dealer")).toBeNull();
    expect(notebookUnitPriceMdl(180, NO_DEALER_BACK, "dealer", true)).toBeNull();
    // Retail is still priced, and a one-sided dealer line too.
    expect(notebookUnitPriceMdl(250, NO_DEALER_BACK, "retail", true)).toBe(320);
    expect(notebookUnitPriceMdl(180, NO_DEALER_BACK, "dealer", false)).toBe(180);
  });

  it("a dealer never pays more than retail for the back", () => {
    expect(notebookSecondSideUnitMdl({ secondSidePriceMdl: 30, secondSideDealerPriceMdl: 40 }, "dealer")).toBe(30);
  });

  it("not offered: a two-sided line has no price", () => {
    expect(notebookUnitPriceMdl(250, NO_BACK, "retail", true)).toBeNull();
  });

  it("line total: quantity × (item + back); manual price per piece wins", () => {
    const base = { baseUnitMdl: 250, item: NOTEBOOK, customerType: "retail" as const, twoSided: true };
    expect(notebookLineTotalMdl({ ...base, quantity: 3 })).toBe(960);
    expect(notebookLineTotalMdl({ ...base, quantity: 3, manualUnitMdl: 300 })).toBe(900);
    expect(notebookLineTotalMdl({ ...base, customerType: "dealer", baseUnitMdl: 180, quantity: 10 })).toBe(2200);
    expect(notebookLineTotalMdl({ ...base, item: NO_DEALER_BACK, customerType: "dealer", baseUnitMdl: 180, quantity: 10 })).toBeNull();
    // Manual price still prices a dealer line without a dealer back price.
    expect(
      notebookLineTotalMdl({ ...base, item: NO_DEALER_BACK, customerType: "dealer", baseUnitMdl: 180, quantity: 10, manualUnitMdl: 200 }),
    ).toBe(2000);
  });
});

describe("withNotebookSecondSide (UV quote of a two-sided notebook)", () => {
  it("retail qty 4: price +70 per piece, the back print doubles the ink", () => {
    const one = quote(NOTEBOOK, 4, "retail");
    const two = withNotebookSecondSide(one, NOTEBOOK, "retail");
    expect(two.pricing.unitItemPriceMdl).toBe(one.pricing.unitItemPriceMdl + 70);
    expect(two.pricing.totalSellPriceMdl).toBe(one.pricing.totalSellPriceMdl + 280);
    expect(two.pricing.priceNotSet).toBeUndefined();
    expect(two.consumption.cmykMl).toBeCloseTo(one.consumption.cmykMl * 2);
    expect(two.costs.cmykInkCostMdl).toBeCloseTo(one.costs.cmykInkCostMdl * 2, 1);
    const ink = one.costs.cmykInkCostMdl + one.costs.whiteInkCostMdl + one.costs.varnishCostMdl + (one.costs.primerCostMdl ?? 0);
    expect(two.costs.totalCostMdl).toBeCloseTo(one.costs.totalCostMdl + ink, 1);
    expect(two.estimatedProfitMdl).toBeCloseTo(two.pricing.totalSellPriceMdl - two.costs.totalCostMdl, 2);
    expect(two.zones.map((z) => z.placement)).toEqual(["front", "back"]);
  });

  it("dealer: +40; without a dealer back price the line is not priced", () => {
    const one = quote(NOTEBOOK, 10, "dealer");
    expect(withNotebookSecondSide(one, NOTEBOOK, "dealer").pricing.unitItemPriceMdl).toBe(one.pricing.unitItemPriceMdl + 40);
    const pending = withNotebookSecondSide(quote(NO_DEALER_BACK, 10, "dealer"), NO_DEALER_BACK, "dealer");
    expect(pending.pricing.priceNotSet).toBe(true);
  });
});
