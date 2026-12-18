import { describe, expect, it, vi } from "vitest";
import {
  isStaffGoodsOrder,
  isUnpricedOrder,
  listRowAwaitsPrice,
  priceGuardFactsOf,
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
  it("a dealer order without a price is «Без цены»", () => {
    expect(isUnpricedOrder({ price: null, isDealerClient: true })).toBe(true);
    expect(isUnpricedOrder({ price: 0, isDealerClient: true })).toBe(false);
    expect(isUnpricedOrder({ price: "120.00", isDealerClient: true })).toBe(false);
    expect(isUnpricedOrder({ price: null, isDealerClient: false })).toBe(false);
  });

  it("a staff goods order of any client without a price is «Без цены» too", () => {
    expect(isUnpricedOrder({ price: null, isDealerClient: false, staffGoodsOrder: true })).toBe(true);
    expect(isUnpricedOrder({ price: "550.00", isDealerClient: false, staffGoodsOrder: true })).toBe(false);
  });

  it("staff goods order: staff-made, not the storefront, a line other than paper print", () => {
    const base = { source: "studio", creatorRole: "admin", lineProductTypes: ["paper_print", "custom_item"] };
    expect(isStaffGoodsOrder(base)).toBe(true);
    expect(isStaffGoodsOrder({ ...base, creatorRole: "workshop" })).toBe(true);
    expect(isStaffGoodsOrder({ ...base, creatorRole: "superadmin", lineProductTypes: ["dtf_apparel"] })).toBe(true);
    // Paper print only: still priced at the counter.
    expect(isStaffGoodsOrder({ ...base, lineProductTypes: ["paper_print", "paper_print"] })).toBe(false);
    expect(isStaffGoodsOrder({ ...base, lineProductTypes: [] })).toBe(false);
    // A guest / cabinet upload (no creator or a customer account) and the storefront are left out.
    expect(isStaffGoodsOrder({ ...base, creatorRole: null })).toBe(false);
    expect(isStaffGoodsOrder({ ...base, creatorRole: "customer" })).toBe(false);
    expect(isStaffGoodsOrder({ ...base, source: "shop" })).toBe(false);
  });

  it("facts of a stored row", () => {
    expect(
      priceGuardFactsOf({
        source: "studio",
        creator: { role: "admin" },
        studioClient: { isDealer: false },
        orderLines: [{ productType: "custom_item" }],
      }),
    ).toEqual({ isDealerClient: false, staffGoodsOrder: true });
    expect(priceGuardFactsOf({ studioClient: { isDealer: true } })).toEqual({ isDealerClient: true, staffGoodsOrder: false });
    expect(priceGuardFactsOf({})).toEqual({ isDealerClient: false, staffGoodsOrder: false });
  });

  it("list rows: the server flag, the dealer flag on older payloads", () => {
    expect(listRowAwaitsPrice({ price: null, priceGuarded: true, isDealerOrder: false })).toBe(true);
    expect(listRowAwaitsPrice({ price: 10, priceGuarded: true })).toBe(false);
    expect(listRowAwaitsPrice({ price: null, priceGuarded: false, isDealerOrder: false })).toBe(false);
    expect(listRowAwaitsPrice({ price: null, isDealerOrder: true })).toBe(true);
    expect(listRowAwaitsPrice({ price: null })).toBe(false);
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
    // A retail staff goods order without a price: the same guard.
    const staff = { ...base, isDealerClient: false, staffGoodsOrder: true };
    expect(priceGuardViolation({ ...staff, nextStatus: "DELIVERED" })).toBe(PRICE_REQUIRED_CODE);
    expect(priceGuardViolation({ ...staff, wasPaid: false, nextPaid: true })).toBe(PRICE_REQUIRED_CODE);
    expect(priceGuardViolation({ ...staff, price: 550, nextStatus: "DELIVERED" })).toBeNull();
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
  source?: string;
  creator?: { role: string } | null;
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

  it("a staff goods order of a retail client without a price cannot print either", async () => {
    const { tx, db } = fakeDb([order({ studioClient: null, source: "studio", creator: { role: "admin" } })]);
    const run = setOrderLineStatuses(db as never, { requests: [{ orderId: "o1", lineIds: ["l1"] }], status: "DONE", userId: "u" });
    await expect(run).rejects.toMatchObject({ code: "price_required", httpStatus: 409 });
    expect(tx.orderLine.updateMany).not.toHaveBeenCalled();
  });

  it("a staff order of paper print only without a price prints as before", async () => {
    const paper = [{ id: "l1", sortOrder: 0, productionStatus: "WAITING", productType: "paper_print", setGroupId: null }];
    const { tx, db } = fakeDb([order({ studioClient: null, source: "studio", creator: { role: "admin" }, orderLines: paper })]);
    await setOrderLineStatuses(db as never, { requests: [{ orderId: "o1", lineIds: ["l1"] }], status: "PRINTING", userId: "u" });
    expect(tx.orderLine.updateMany).toHaveBeenCalled();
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

  it("refuses «Выдан» for an unpriced staff goods order of a retail client (no auto «оплачен»)", async () => {
    const { tx } = fakeDb([order({ status: "RETURNED_TO_STUDIO", studioClient: { isDealer: false }, source: "studio", creator: { role: "workshop" } })]);
    await expect(prepareOrderStatusWriteInTx(tx as never, "o1", "DELIVERED")).rejects.toBeInstanceOf(PriceRequiredError);
    // A customer's own upload (no staff creator) is not guarded.
    const { tx: tx2 } = fakeDb([order({ status: "RETURNED_TO_STUDIO", studioClient: { isDealer: false }, source: "studio", creator: null })]);
    await expect(prepareOrderStatusWriteInTx(tx2 as never, "o1", "DELIVERED")).resolves.toMatchObject({ status: "DELIVERED" });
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
