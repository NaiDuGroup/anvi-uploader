import { describe, expect, it, vi } from "vitest";
import {
  isUnpricedDealerOrder,
  lineStatusRequiresPrice,
  orderStatusRequiresPrice,
  PRICE_REQUIRED_CODE,
  PriceRequiredError,
  priceGuardViolation,
  priceRequiredBody,
} from "./orderPriceGuard";
import {
  LineStatusError,
  prepareOrderStatusWriteInTx,
  setOrderLineStatuses,
} from "./orderLineStatusUpdate";

describe("orderPriceGuard (pure)", () => {
  it("only a dealer order without a price is «Без цены»", () => {
    expect(isUnpricedDealerOrder({ price: null, isDealerClient: true })).toBe(true);
    expect(isUnpricedDealerOrder({ price: 0, isDealerClient: true })).toBe(false);
    expect(isUnpricedDealerOrder({ price: "120.00", isDealerClient: true })).toBe(false);
    expect(isUnpricedDealerOrder({ price: null, isDealerClient: false })).toBe(false);
  });

  it("printing and every later status need a price; the studio phase does not", () => {
    for (const s of ["WORKSHOP_PRINTING", "WORKSHOP_READY", "READY_IN_STUDIO", "RETURNED_TO_STUDIO", "DELIVERED"]) {
      expect(orderStatusRequiresPrice(s)).toBe(true);
    }
    for (const s of ["NEW", "IN_PROGRESS", "SENT_TO_WORKSHOP", "ISSUE"]) expect(orderStatusRequiresPrice(s)).toBe(false);
    expect(lineStatusRequiresPrice("PRINTING")).toBe(true);
    expect(lineStatusRequiresPrice("DONE")).toBe(true);
    expect(lineStatusRequiresPrice("WAITING")).toBe(false);
  });

  it("refuses a move to print / delivered and «paid» of an unpriced dealer order", () => {
    const base = { isDealerClient: true, price: null, currentStatus: "SENT_TO_WORKSHOP" };
    expect(priceGuardViolation({ ...base, nextStatus: "WORKSHOP_PRINTING" })).toBe(PRICE_REQUIRED_CODE);
    expect(priceGuardViolation({ ...base, nextStatus: "DELIVERED" })).toBe(PRICE_REQUIRED_CODE);
    expect(priceGuardViolation({ ...base, wasPaid: false, nextPaid: true })).toBe(PRICE_REQUIRED_CODE);
    // Allowed: studio-phase moves, a status it already has (an edit), un-paying, a priced order, a retail order.
    expect(priceGuardViolation({ ...base, nextStatus: "ISSUE" })).toBeNull();
    expect(priceGuardViolation({ ...base, currentStatus: "WORKSHOP_PRINTING", nextStatus: "WORKSHOP_PRINTING" })).toBeNull();
    expect(priceGuardViolation({ ...base, wasPaid: true, nextPaid: false })).toBeNull();
    expect(priceGuardViolation({ ...base, price: 450, nextStatus: "DELIVERED", nextPaid: true })).toBeNull();
    expect(priceGuardViolation({ ...base, isDealerClient: false, nextStatus: "DELIVERED", nextPaid: true })).toBeNull();
  });

  it("the 409 body carries the Russian text for the API toast", () => {
    expect(priceRequiredBody(["o1"])).toEqual({ error: "Сначала назначьте цену заказа", code: "price_required", orderIds: ["o1"] });
  });
});

type FakeOrder = {
  id: string;
  orderNumber: number;
  status: string;
  deletedAt: null;
  price: number | null;
  studioClient: { isDealer: boolean } | null;
  orderLines: { id: string; sortOrder: number; productionStatus: string; productType: string; setGroupId: null }[];
};

function fakeDb(orders: FakeOrder[]) {
  const tx = {
    $queryRaw: vi.fn(async () => []),
    order: {
      findMany: vi.fn(async () => orders),
      update: vi.fn(async () => ({})),
    },
    orderLine: { updateMany: vi.fn(async () => ({ count: 1 })) },
    orderLog: { createMany: vi.fn(async () => ({ count: 1 })) },
  };
  const db = { $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)) };
  return { tx, db };
}

const order = (over: Partial<FakeOrder> = {}): FakeOrder => ({
  id: "o1",
  orderNumber: 11273,
  status: "SENT_TO_WORKSHOP",
  deletedAt: null,
  price: null,
  studioClient: { isDealer: true },
  orderLines: [{ id: "l1", sortOrder: 0, productionStatus: "WAITING", productType: "custom_item", setGroupId: null }],
  ...over,
});

describe("status guard on the line status path (board, «Печатается» per line)", () => {
  it("an unpriced dealer order's line cannot go to print: nothing is written", async () => {
    const { tx, db } = fakeDb([order()]);
    const run = setOrderLineStatuses(db as never, { requests: [{ orderId: "o1", lineIds: ["l1"] }], status: "PRINTING", userId: "u" });
    await expect(run).rejects.toMatchObject({ code: "price_required", httpStatus: 409 });
    await expect(run).rejects.toBeInstanceOf(LineStatusError);
    expect(tx.orderLine.updateMany).not.toHaveBeenCalled();
  });

  it("a priced dealer order and a retail order without a price print as before", async () => {
    for (const o of [order({ price: 300 }), order({ studioClient: { isDealer: false } }), order({ studioClient: null })]) {
      const { tx, db } = fakeDb([o]);
      await setOrderLineStatuses(db as never, { requests: [{ orderId: "o1", lineIds: ["l1"] }], status: "PRINTING", userId: "u" });
      expect(tx.orderLine.updateMany).toHaveBeenCalled();
    }
  });
});

describe("status guard on the order status path (orders list, «Выдан», layouts)", () => {
  it("refuses print / delivered for an unpriced dealer order", async () => {
    for (const next of ["WORKSHOP_PRINTING", "DELIVERED"]) {
      const { tx } = fakeDb([order()]);
      await expect(prepareOrderStatusWriteInTx(tx as never, "o1", next)).rejects.toBeInstanceOf(PriceRequiredError);
    }
  });

  it("allows it when the same save sets the price, and allows studio-phase moves", async () => {
    const { tx } = fakeDb([order()]);
    await expect(prepareOrderStatusWriteInTx(tx as never, "o1", "WORKSHOP_PRINTING", { nextPrice: 450 })).resolves.toMatchObject({
      status: "WORKSHOP_PRINTING",
    });
    await expect(prepareOrderStatusWriteInTx(tx as never, "o1", "ISSUE")).resolves.toMatchObject({ status: "ISSUE" });
  });

  it("an order already printing (old unpriced orders) may keep its status", async () => {
    const { tx } = fakeDb([order({ status: "WORKSHOP_PRINTING", orderLines: [] })]);
    await expect(prepareOrderStatusWriteInTx(tx as never, "o1", "WORKSHOP_PRINTING")).resolves.toBeTruthy();
  });
});
