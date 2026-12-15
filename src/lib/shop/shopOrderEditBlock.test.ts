import { describe, expect, it } from "vitest";
import { shopOrderEditBlock, shopOrderPriceExtrasMdl, shopOrderPriceFromLines, SHOP_TEST_ORDER_NOTE_PREFIX } from "./orderFlags";

const shop = (over: Record<string, unknown> = {}) => ({
  source: "shop",
  paymentProvider: "on_delivery",
  paymentStatus: "pending",
  notes: "Сайт · Самовывоз",
  status: "NEW",
  isWorkshop: false,
  orderLines: [{ productionStatus: "WAITING" }],
  ...over,
});

describe("shopOrderEditBlock", () => {
  it("never blocks a studio order", () => {
    expect(shopOrderEditBlock({ source: "studio", status: "DELIVERED", isWorkshop: true })).toBeNull();
  });

  it("lets a pay-on-delivery order in work at the studio be edited", () => {
    expect(shopOrderEditBlock(shop())).toBeNull();
    expect(shopOrderEditBlock(shop({ status: "IN_PROGRESS" }))).toBeNull();
    expect(shopOrderEditBlock(shop({ status: "ISSUE", orderLines: [{ productionStatus: "NEEDS_LAYOUT" }] }))).toBeNull();
  });

  it("blocks a pay-on-delivery order already marked paid (cash taken)", () => {
    expect(shopOrderEditBlock(shop({ isPaid: true }))?.code).toBe("paid_on_delivery");
    expect(shopOrderEditBlock(shop({ paymentStatus: "paid" }))?.code).toBe("paid_on_delivery");
    expect(shopOrderEditBlock(shop({ isPaid: true }))?.message).toMatch(/снимите отметку «Оплачен»/);
  });

  it("blocks every online-payment order, paid or not (the buyer may pay the old amount at any moment)", () => {
    expect(shopOrderEditBlock(shop({ paymentProvider: "paynet", paymentStatus: "paid" }))?.code).toBe("paid_online");
    expect(shopOrderEditBlock(shop({ paymentProvider: "paynet", paymentStatus: "refunded" }))?.code).toBe("paid_online");
    for (const paymentStatus of ["pending", "failed", "unpaid"]) {
      expect(shopOrderEditBlock(shop({ paymentProvider: "paynet", paymentStatus }))?.code).toBe("online_payment");
    }
    expect(shopOrderEditBlock(shop({ paymentProvider: null, paymentStatus: "unpaid" }))?.code).toBe("online_payment");
  });

  it("blocks a test order (no stock was taken)", () => {
    expect(shopOrderEditBlock(shop({ paymentProvider: "test" }))?.code).toBe("test_order");
    expect(shopOrderEditBlock(shop({ notes: `${SHOP_TEST_ORDER_NOTE_PREFIX} Сайт · x` }))?.code).toBe("test_order");
  });

  it("blocks once the workshop has it or a line started", () => {
    expect(shopOrderEditBlock(shop({ status: "SENT_TO_WORKSHOP" }))?.code).toBe("in_workshop");
    expect(shopOrderEditBlock(shop({ status: "WORKSHOP_PRINTING" }))?.code).toBe("in_workshop");
    expect(shopOrderEditBlock(shop({ isWorkshop: true }))?.code).toBe("in_workshop");
    expect(
      shopOrderEditBlock(shop({ orderLines: [{ productionStatus: "WAITING" }, { productionStatus: "PRINTING" }] }))?.code,
    ).toBe("in_workshop");
    expect(shopOrderEditBlock(shop({ status: "READY_IN_STUDIO" }))?.code).toBe("finished");
    expect(shopOrderEditBlock(shop({ status: "DELIVERED" }))?.code).toBe("finished");
  });

  it("says the real reason in the message", () => {
    expect(shopOrderEditBlock(shop({ paymentProvider: "paynet", paymentStatus: "paid" }))?.message).toMatch(/оплачен клиентом онлайн/);
    expect(shopOrderEditBlock(shop({ status: "SENT_TO_WORKSHOP" }))?.message).toMatch(/в работе в цеху/);
    expect(shopOrderEditBlock(shop({ status: "SENT_TO_WORKSHOP" }))?.message).not.toMatch(/онлайн/);
  });
});

describe("shopOrderPriceExtrasMdl", () => {
  it("is delivery minus the promo discount", () => {
    expect(shopOrderPriceExtrasMdl({ source: "shop", deliveryPriceMdl: "50.00", promoDiscountMdl: "20.5" })).toBe(29.5);
    expect(shopOrderPriceExtrasMdl({ source: "shop", deliveryPriceMdl: 0, promoDiscountMdl: null })).toBe(0);
    expect(shopOrderPriceExtrasMdl({ source: "studio", deliveryPriceMdl: 50 })).toBe(0);
  });
});

describe("shopOrderPriceFromLines", () => {
  it("is lines + delivery − discount", () => {
    expect(shopOrderPriceFromLines(300, { deliveryPriceMdl: "45", promoDiscountMdl: "20" })).toEqual({ priceMdl: 325, discountMdl: 20 });
    expect(shopOrderPriceFromLines(160, { deliveryPriceMdl: 0, promoDiscountMdl: null })).toEqual({ priceMdl: 160, discountMdl: 0 });
  });

  it("never goes below 0: a fixed promo larger than what is left is applied only up to it", () => {
    expect(shopOrderPriceFromLines(30, { deliveryPriceMdl: 0, promoDiscountMdl: 50 })).toEqual({ priceMdl: 0, discountMdl: 30 });
    expect(shopOrderPriceFromLines(30, { deliveryPriceMdl: 45, promoDiscountMdl: 100 })).toEqual({ priceMdl: 0, discountMdl: 75 });
  });
});
