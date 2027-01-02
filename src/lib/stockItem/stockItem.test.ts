import { describe, expect, it } from "vitest";
import {
  computeLineProductPurchaseTotal,
  computeOrderProductionCost,
  EMPTY_LIVE_UNIT_COSTS,
  type ProfitOrderLineInput,
} from "@/lib/accounting/orderProfit";
import { toCabinetOrderLineView } from "@/lib/cabinetOrderLineView";
import { orderProductLabels } from "@/lib/invoice/orderProductLabel";
import { samePositions, type PositionLine } from "@/lib/orderCreate/samePositions";
import { createAdminOrderSchema, createOrderSchema, dealerWizardOrderSchema } from "@/lib/validations";
import { groupLines, type RawOrder } from "@/lib/workshopBoard/groupLines";
import { parseStockItemLineData, publicStockItemLineData, stockItemDisplayName, withoutStockItemCost } from "./stockItem";
import { goodsFollowOthers, stockItemLineStatuses } from "./stockItemStatus";

const VARIANT = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";
const data = {
  names: { ru: "Коробка", ro: "Cutie", en: "Box" },
  variantLabel: "крафт",
  sku: "BOX-1",
  quantity: 34,
  purchaseCost: 5,
};
const line = (over: object = {}) => ({ productType: "stock_item", stockVariantId: VARIANT, stockItemData: data, files: [], ...over });

describe("«Товар со склада» snapshot", () => {
  it("is read back whole, a broken one is null", () => {
    expect(parseStockItemLineData({ ...data, comment: " x " })).toEqual({ ...data, comment: "x" });
    expect(parseStockItemLineData({ ...data, purchaseCost: undefined })?.purchaseCost).toBeNull();
    for (const bad of [null, [], "x", { ...data, quantity: 0 }, { ...data, names: {} }]) expect(parseStockItemLineData(bad)).toBeNull();
  });
  it("names the goods with the variant", () => {
    expect(stockItemDisplayName(data, "ro")).toBe("Cutie · крафт");
    expect(orderProductLabels("stock_item", [line()]).ro).toContain("Cutie");
  });
  it("the public copy has no purchase cost", () => {
    expect(publicStockItemLineData(data)).not.toHaveProperty("purchaseCost");
    expect(withoutStockItemCost({ stockItemData: data }).stockItemData).not.toHaveProperty("purchaseCost");
    const other = { stockItemData: null, a: 1 };
    expect(withoutStockItemCost(other)).toBe(other);
  });
  it("the cabinet line: name, quantity and sum, no cost, SKU or stock", () => {
    const view = toCabinetOrderLineView(
      {
        id: "l1",
        mugProductSnapshot: null,
        notebookProductSnapshot: null,
        penProductSnapshot: null,
        largeFormatLineData: null,
        businessCardLineData: null,
        dtfLineData: null,
        uvLineData: null,
        sublimationLineData: null,
        productType: "stock_item",
        stockItemData: { ...data, comment: "staff note" },
        manualUnitPriceMdl: 12,
      },
      { orderPriced: true },
    );
    expect(view).toMatchObject({ linePriceMdl: 408, stockItem: { quantity: 34 } });
    expect(JSON.stringify(view)).not.toMatch(/cost|BOX-1|staff note/i);
  });
});

describe("«Товар со склада» validation", () => {
  const input = (over: object = {}) => ({
    productType: "stock_item",
    quantity: 34,
    stockItem: { variantId: VARIANT },
    files: [],
    ...over,
  });
  const staff = (over?: object) => createAdminOrderSchema.safeParse({ phone: "+37379123456", lines: [input(over)] });
  it("staff: goods + whole pieces, no files", () => {
    expect(staff().success).toBe(true);
    expect(staff({ stockItem: undefined }).success).toBe(false);
    expect(staff({ stockItem: { variantId: "x" } }).success).toBe(false);
    for (const quantity of [undefined, 0, 1.5, 100_001]) expect(staff({ quantity }).success).toBe(false);
    expect(staff({ files: [{ fileName: "a.png", fileUrl: "uploads/a.png", copies: 1, color: "color" }] }).success).toBe(false);
  });
  it("refused from a dealer, a guest and the retail cabinet", () => {
    expect(JSON.stringify(dealerWizardOrderSchema.safeParse({ lines: [input()] }).error?.issues)).toContain("stock_item_staff_only");
    expect(
      createOrderSchema.safeParse({
        productType: "stock_item",
        files: [{ fileName: "a.pdf", fileUrl: "uploads/a.pdf", copies: 1, color: "color" }],
      }).success,
    ).toBe(false);
  });
});

describe("«Товар со склада» profit", () => {
  const profitLine = (over: Partial<ProfitOrderLineInput> = {}): ProfitOrderLineInput => ({
    mugProductSnapshot: null,
    notebookProductSnapshot: null,
    largeFormatLineData: null,
    ...line(),
    ...over,
  });
  it("frozen cost × pieces; the live cost when it was not known; nothing for printing", () => {
    expect(computeLineProductPurchaseTotal(profitLine(), EMPTY_LIVE_UNIT_COSTS)).toMatchObject({ lineTotal: 170, missingUnitCost: false });
    const unknown = profitLine({ stockItemData: { ...data, purchaseCost: null } });
    expect(
      computeLineProductPurchaseTotal(unknown, { ...EMPTY_LIVE_UNIT_COSTS, stockItem: new Map([[VARIANT, 4]]) }),
    ).toMatchObject({ lineTotal: 136, missingUnitCost: false });
    expect(computeLineProductPurchaseTotal(unknown, EMPTY_LIVE_UNIT_COSTS)).toMatchObject({ lineTotal: 0, missingUnitCost: true });
    const production = { mugPrintPerUnit: 10, packagingPerOrder: 0, otherConsumablesPerOrder: 0 } as Parameters<typeof computeOrderProductionCost>[1];
    expect(computeOrderProductionCost([profitLine()], production)).toBe(0);
  });
});

describe("same positions", () => {
  const pos = (over: object = {}): PositionLine => line({ stockItemData: { ...data, ...over } }) as unknown as PositionLine;
  it("quantity and goods make the position, the frozen cost does not", () => {
    expect(samePositions([pos({ purchaseCost: 9 })], [pos()])).toBe(true);
    expect(samePositions([pos({ quantity: 30 })], [pos()])).toBe(false);
    expect(samePositions([{ ...pos(), stockVariantId: "other" } as PositionLine], [pos()])).toBe(false);
  });
});

describe("goods on the workshop board", () => {
  const l = (id: string, productType: string, productionStatus = "WAITING", over: object = {}) => ({ id, productType, productionStatus, ...over });
  it("follow the lines that are made; alone they are set by hand", () => {
    const goods = (status = "WAITING") => l("g", "stock_item", status);
    expect(stockItemLineStatuses([goods()]).size).toBe(0);
    expect(goodsFollowOthers([goods(), l("x", "set_box")])).toBe(false);
    expect([...stockItemLineStatuses([goods(), l("m", "mug", "DONE")])]).toEqual([["g", "DONE"]]);
    expect([...stockItemLineStatuses([goods(), l("m", "mug", "DONE"), l("n", "pen")])]).toEqual([["g", "PRINTING"]]);
    expect([...stockItemLineStatuses([goods("DONE"), l("m", "mug")])]).toEqual([["g", "WAITING"]]);
    expect(stockItemLineStatuses([goods(), l("m", "mug", "NEEDS_LAYOUT")]).size).toBe(0);
  });
  const order = (lines: object[]): RawOrder =>
    ({
      id: "o1",
      orderNumber: 1,
      phone: "1",
      clientName: null,
      status: "SENT_TO_WORKSHOP",
      productType: "mixed",
      createdAt: new Date(),
      files: [],
      orderLines: lines,
    }) as unknown as RawOrder;
  const raw = (id: string, productType: string, over: object = {}) => ({ id, sortOrder: 0, productType, productionStatus: "WAITING", files: [], ...over });
  const goods = raw("g", "stock_item", { stockVariantId: VARIANT, stockItemData: data });

  it("a note on the other cards, no card of their own", () => {
    const sections = groupLines([order([raw("c", "custom_item", { customItemData: { name: "Пазл", quantity: 1 } }), goods])]);
    expect(sections.map((s) => s.productType)).toEqual(["custom_item"]);
    expect(sections[0]!.groups[0]!.lines[0]!.stockGoods).toEqual([{ names: expect.objectContaining({ ru: "Коробка · крафт" }), quantity: 34 }]);
  });
  it("an order of goods only: one card, without the purchase cost", () => {
    const sections = groupLines([order([goods])]);
    expect(sections.map((s) => s.productType)).toEqual(["stock_item"]);
    expect(sections[0]!.groups[0]!.aggregate.totalQty).toBe(34);
    expect(JSON.stringify(sections)).not.toContain("purchaseCost");
  });
});
