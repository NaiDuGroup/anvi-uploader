import { describe, expect, it } from "vitest";
import { buildShopOrderView, type ShopLineDescriber, type ShopOrderViewInput } from "./orderView";

const order = (shopLineData: unknown): ShopOrderViewInput => ({
  orderNumber: 1, createdAt: new Date(0), status: "NEW", paymentStatus: "pending", isPaid: false, shippedAt: null,
  price: 50, deliveryPriceMdl: 0, deliveryMethod: "pickup", deliveryCity: null, trackingNumber: null, customerName: null, clientName: null,
  orderLines: [{ shopLineData }],
});

describe("a line the studio added", () => {
  const describer: ShopLineDescriber = Object.assign(() => null, { studioTitle: "Позиция добавлена студией" });
  it("is named in the viewer's language; other lines keep the stored name", () => {
    expect(buildShopOrderView(order({ kind: "studio", title: "Poziție adăugată de studio", quantity: 52 }), describer).lines[0]!.title).toBe("Позиция добавлена студией");
    expect(buildShopOrderView(order({ kind: "mug", title: "Cană", quantity: 1 }), describer).lines[0]!.title).toBe("Cană");
    expect(buildShopOrderView(order({ kind: "studio", title: "Poziție adăugată de studio", quantity: 52 })).lines[0]!.title).toBe("Poziție adăugată de studio");
  });
});
