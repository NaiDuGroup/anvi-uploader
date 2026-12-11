import { describe, expect, it, vi } from "vitest";
import { dealerPriceSetMessage, isDealerPriceSet, notifyDealerPriceSetInTx } from "./dealerPriceSetNotice";

describe("dealer price-set notice (order chat)", () => {
  it("fires only when a dealer order gets its first price", () => {
    expect(isDealerPriceSet({ isDealerClient: true, oldPrice: null, newPrice: 450 })).toBe(true);
    expect(isDealerPriceSet({ isDealerClient: true, oldPrice: "400.00", newPrice: 450 })).toBe(false);
    expect(isDealerPriceSet({ isDealerClient: true, oldPrice: null, newPrice: null })).toBe(false);
    expect(isDealerPriceSet({ isDealerClient: false, oldPrice: null, newPrice: 450 })).toBe(false);
  });

  it("writes one chat message from the staff user, in Russian and Romanian", async () => {
    const tx = { clientMessage: { create: vi.fn(async () => ({})) } };
    const sent = await notifyDealerPriceSetInTx(tx as never, {
      orderId: "o1",
      userId: "staff-1",
      isDealerClient: true,
      oldPrice: null,
      newPrice: 450,
    });
    expect(sent).toBe(true);
    expect(tx.clientMessage.create).toHaveBeenCalledWith({
      data: { orderId: "o1", userId: "staff-1", text: dealerPriceSetMessage(450) },
    });
    expect(dealerPriceSetMessage(450)).toMatch(/Студия назначила цену заказа: .*450/);
    expect(dealerPriceSetMessage(450)).toMatch(/Studioul a stabilit prețul comenzii/);
  });
});
