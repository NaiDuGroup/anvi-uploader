import { describe, expect, it } from "vitest";
import { toCabinetOrderLineView } from "./cabinetOrderLineView";

const base = {
  id: "l1",
  mugProductSnapshot: null,
  notebookProductSnapshot: null,
  penProductSnapshot: null,
  largeFormatLineData: null,
  businessCardLineData: null,
  dtfLineData: null,
  uvLineData: null,
  sublimationLineData: null,
};
const custom = { ...base, productType: "custom_item", customItemData: { name: "Пазл", quantity: 3 } };

describe("cabinet line price state («Ждёт цены»)", () => {
  it("any unpriced line of an unpriced order says the studio prices it", () => {
    expect(toCabinetOrderLineView({ ...base, productType: "paper_print" }, { orderPriced: false, lineTotalMdl: null }).pricePending).toBe(true);
    expect(toCabinetOrderLineView({ ...base, productType: "paper_print" }, { orderPriced: false, lineTotalMdl: 21 }).pricePending).toBeUndefined();
    expect(toCabinetOrderLineView({ ...base, productType: "paper_print" }, { orderPriced: true }).pricePending).toBeUndefined();
  });

  it("«Другое изделие»: its own price, else «в сумме заказа» on a priced order", () => {
    expect(toCabinetOrderLineView({ ...custom, manualUnitPriceMdl: 80 }, { orderPriced: true })).toMatchObject({ linePriceMdl: 240, inOrderTotal: false });
    expect(toCabinetOrderLineView(custom, { orderPriced: true })).toMatchObject({ linePriceMdl: null, inOrderTotal: true });
    expect(toCabinetOrderLineView(custom, { orderPriced: false, lineTotalMdl: null })).toMatchObject({ pricePending: true, inOrderTotal: false });
  });
});
