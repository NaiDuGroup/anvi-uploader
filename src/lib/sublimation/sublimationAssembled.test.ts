import { describe, expect, it } from "vitest";
import { dealerEditSublimationLineData } from "@/lib/dealerOrderEditView";
import { lineSpecKey } from "@/lib/orderLines/lineSpecKey";
import { buildSublimationLineData } from "./buildSublimationLineData";
import type { SublimationStockItemJson } from "./dto";
import { parseSublimationLineData } from "./parseSublimationLineData";
import { sublimationStockItemsFromStockItem, type SublimationStockItemRow } from "./stockItems";
import {
  emptySublimationDraft,
  quoteSublimationDraft,
  sublimationDraftFromLineData,
  sublimationDraftSides,
  sublimationDraftToInput,
  withSublimationSource,
  withSublimationVariant,
} from "./sublimationDraft";
import { sublimationInputFromLineData } from "./sublimationInputFromLineData";
import type { SublimationCustomerType, SublimationLineData } from "./types";
import { CATALOG, COSTS, KEYCHAIN, PILLOW, SATIN_PILLOW, SETTINGS } from "./sublimationTestFixtures";

function line(
  item: SublimationStockItemJson,
  over: { quantity?: number; sides?: 1 | 2; customer?: SublimationCustomerType } = {},
): SublimationLineData {
  return buildSublimationLineData(
    { variantId: item.id, quantity: over.quantity ?? 2, ...(over.sides ? { sides: over.sides } : {}) },
    over.customer ?? "retail",
    { item, settings: SETTINGS, consumableCosts: COSTS },
  );
}

describe("assembled sublimation item (cover + insert)", () => {
  it("freezes the insert and the print size in the line; the cost is the sum of both goods", () => {
    const d = line(SATIN_PILLOW);
    expect(d.item?.component).toEqual({
      variantId: SATIN_PILLOW.component!.variantId,
      sku: "PILLOW-INSERT-40",
      names: SATIN_PILLOW.component!.names,
      variantLabel: null,
      quantity: 1,
    });
    expect(d.printSize).toEqual({ widthCm: 27, heightCm: 27 });
    expect(d.pricing.totalSellPriceMdl).toBe(560);
    expect(d.costs).toMatchObject({ unitItemCostMdl: 85, unitComponentCostMdl: 35, itemCostMdl: 170 });
    expect(JSON.stringify(d.item)).not.toContain("unitCost");
  });

  it("items without a component keep the snapshot they always had", () => {
    const d = line(PILLOW);
    expect(d.item).not.toHaveProperty("component");
    for (const key of ["sides", "printSize"]) expect(d).not.toHaveProperty(key);
    expect(d.costs).not.toHaveProperty("unitComponentCostMdl");
    expect(d.pricing).not.toHaveProperty("secondSideUnitPriceMdl");
  });

  it("second side: retail surcharge per piece, and paper, tape and ink for both prints", () => {
    const one = line(SATIN_PILLOW, { quantity: 10 });
    const two = line(SATIN_PILLOW, { quantity: 10, sides: 2 });
    expect(two.sides).toBe(2);
    expect(two.pricing).toMatchObject({ unitPriceMdl: 330, secondSideUnitPriceMdl: 50, totalSellPriceMdl: 3300 });
    // Norm 1 sheet, waste 10 %: 10 prints → 11 sheets, 20 prints → 22.
    expect([one.consumption.paperSheets, two.consumption.paperSheets]).toEqual([11, 22]);
    expect(two.consumption.inkMl).toBeCloseTo(one.consumption.inkMl * 2);
    // Still one cover and one insert per pillow.
    expect(two.costs.itemCostMdl).toBe(850);
  });

  it("refuses two sides when the card does not offer them", () => {
    expect(() => line(KEYCHAIN, { sides: 2 })).toThrow("subl_second_side_not_offered");
    expect(line(KEYCHAIN, { sides: 1 }).sides).toBeUndefined();
  });

  describe("dealer prices that are not set yet", () => {
    const withDealer = (dealerPriceMdl: number | null, secondSideDealerPriceMdl: number | null) => ({
      ...SATIN_PILLOW,
      dealerPriceMdl,
      secondSideDealerPriceMdl,
    });

    it("no dealer price on an assembled item → the line waits for the studio's price", () => {
      const d = line(withDealer(null, null), { customer: "dealer" });
      expect(d.pricing).toMatchObject({ priceNotSet: true, totalSellPriceMdl: 0 });
    });

    it("dealer price set but no second-side surcharge → two sides wait, one side is priced", () => {
      const item = withDealer(200, null);
      expect(line(item, { customer: "dealer" }).pricing).toMatchObject({ unitPriceMdl: 200, totalSellPriceMdl: 400 });
      const two = line(item, { customer: "dealer", sides: 2 });
      expect(two.pricing).toMatchObject({ priceNotSet: true, totalSellPriceMdl: 0 });
    });

    it("both set → priced; a dealer surcharge above retail is capped", () => {
      expect(line(withDealer(200, 30), { customer: "dealer", sides: 2 }).pricing).toMatchObject({
        unitPriceMdl: 230,
        secondSideUnitPriceMdl: 30,
        totalSellPriceMdl: 460,
      });
      expect(line(withDealer(200, 90), { customer: "dealer", sides: 2 }).pricing.secondSideUnitPriceMdl).toBe(50);
    });

    it("items without a component keep the old rule: no dealer price → retail", () => {
      expect(line(PILLOW, { customer: "dealer" }).pricing).toMatchObject({ unitPriceMdl: 280, priceSource: "tier" });
    });
  });
});

describe("two-sided drafts and stored lines", () => {
  const catalog = { ...CATALOG, items: [PILLOW, KEYCHAIN, SATIN_PILLOW] };
  const draft = { ...withSublimationVariant(emptySublimationDraft(catalog), catalog, SATIN_PILLOW.id), twoSided: true };

  it("round-trips through the stored line, the edit input and the dealer's cost-free view", () => {
    const quote = quoteSublimationDraft(draft, "retail", catalog);
    if (!quote.ok) throw new Error(quote.code);
    const stored = parseSublimationLineData(JSON.parse(JSON.stringify(quote.data)))!;
    expect(sublimationDraftFromLineData(stored)).toEqual(draft);
    expect(sublimationInputFromLineData(stored)).toMatchObject({ variantId: SATIN_PILLOW.id, sides: 2 });
    const forDealer = dealerEditSublimationLineData(stored)!;
    expect(forDealer.sides).toBe(2);
    expect(JSON.stringify(forDealer)).not.toContain("Cost");
  });

  it("the second side follows the item: kept when offered, dropped otherwise and for a client's item", () => {
    expect(withSublimationVariant(draft, catalog, KEYCHAIN.id).twoSided).toBe(false);
    expect(withSublimationVariant(draft, catalog, SATIN_PILLOW.id).twoSided).toBe(true);
    const client = withSublimationSource(draft, catalog, "client");
    expect(sublimationDraftSides(client)).toEqual([]);
    expect(sublimationDraftToInput({ ...client, description: "x", widthStr: "1", heightStr: "1" })).not.toHaveProperty("sides");
  });

  it("a studio price does not survive a change of sides (dealer edit)", () => {
    const key = (sides: 1 | 2) =>
      lineSpecKey({ productType: "sublimation_print", files: [], sublimationLineData: line(SATIN_PILLOW, { sides }) });
    expect(key(1).spec).not.toBe(key(2).spec);
    expect(key(1).spec).not.toContain("sides");
  });
});

describe("sublimationStockItemsFromStockItem", () => {
  const row = (cover: number, insert: number, quantity = 1): SublimationStockItemRow => ({
    id: "i",
    sku: "PILLOW-SATIN-40",
    nameRo: "Pernă",
    nameRu: "Подушка",
    nameEn: "Pillow",
    sortOrder: 0,
    isActive: true,
    attributes: { printWidthCm: 27, printHeightCm: 27 },
    category: {
      code: "pillows",
      nameRo: "Perne",
      nameRu: "Подушки",
      nameEn: "Pillows",
      sortOrder: 0,
      isActive: true,
      printMethods: ["sublimation"],
    },
    variants: [
      {
        id: "v",
        sku: "PILLOW-SATIN-40",
        label: null,
        options: {},
        sortOrder: 0,
        isActive: true,
        stockQuantity: cover,
        avgCost: null,
        purchaseCost: 50,
        sellPrice: 280,
        priceTiers: null,
        secondSidePrice: 50,
        componentQuantity: quantity,
        component: {
          id: "c",
          sku: "PILLOW-INSERT-40",
          label: null,
          options: {},
          stockQuantity: insert,
          avgCost: 36.5,
          purchaseCost: 35,
          item: { nameRo: "Umplutură", nameRu: "Наполнитель", nameEn: "Insert" },
        },
      },
    ],
  });

  it("stock = finished pieces both balances make, cost = both goods", () => {
    const [v] = sublimationStockItemsFromStockItem(row(10, 4));
    expect(v).toMatchObject({ stockQuantity: 4, unitCostMdl: 86.5, secondSidePriceMdl: 50, secondSideDealerPriceMdl: null });
    expect(v!.component).toMatchObject({ ownStockQuantity: 10, stockQuantity: 4, unitCostMdl: 36.5 });
    expect(sublimationStockItemsFromStockItem(row(10, 7, 2))[0]!.stockQuantity).toBe(3);
    expect(sublimationStockItemsFromStockItem(row(3, 0))[0]!.stockQuantity).toBe(0);
  });
});
