import { describe, expect, it } from "vitest";
import { lineFileCopies, toCabinetOrderLineView } from "./cabinetOrderLineView";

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

  it("a studio-priced paper line shows its sum: price per piece × the copies of its own files", () => {
    const files = [
      { orderLineId: "l1", copies: 2 },
      { orderLineId: "l1", copies: 1 },
      { orderLineId: "l2", copies: 50 },
    ];
    const view = toCabinetOrderLineView(
      { ...base, productType: "paper_print", manualUnitPriceMdl: 12.5 },
      { orderPriced: true, fileCopies: lineFileCopies(files, "l1") },
    );
    expect(view.linePriceMdl).toBe(37.5);
    expect(view).not.toHaveProperty("manualUnitPriceMdl");
    expect(toCabinetOrderLineView({ ...base, productType: "paper_print" }, { orderPriced: true, fileCopies: 3 }).linePriceMdl).toBeUndefined();
  });
});
