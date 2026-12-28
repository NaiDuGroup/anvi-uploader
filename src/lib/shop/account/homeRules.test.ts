import { describe, expect, it } from "vitest";
import { shopT } from "@/lib/storefront/i18n";
import { orderSteps } from "@/lib/storefront/orderStatus";
import { SHOP_CUSTOMER_STATUSES, orderReadyForPickup, type ShopCustomerStatus } from "../customerStatus";
import { accountFileHasThumb, accountOrderTitle, accountStages, accountStatusKey, homeSummary, splitHomeOrders, withoutRepeatedPrints, type AccountOrderState } from "./homeRules";

const order = (o: Partial<AccountOrderState> = {}): AccountOrderState => ({
  status: "in_production",
  deliveryMethod: "courier_chisinau",
  ready: false,
  createdAt: "2026-12-26T12:20:00.000Z",
  shippedAt: null,
  ...o,
});
const states = (o: Partial<AccountOrderState>) => accountStages(order(o))?.map((s) => s.state);

describe("stages of the live order", () => {
  it("the stage the order is at is the current one", () => {
    expect(states({ status: "accepted" })).toEqual(["current", "todo", "todo", "todo"]);
    expect(states({ status: "paid" })).toEqual(["current", "todo", "todo", "todo"]);
    expect(states({ status: "in_production" })).toEqual(["done", "current", "todo", "todo"]);
    expect(states({ status: "shipped" })).toEqual(["done", "done", "current", "todo"]);
    expect(states({ status: "delivered" })).toEqual(["done", "done", "done", "done"]);
  });

  it("not paid: nothing has started; a question: no progress at all", () => {
    expect(states({ status: "pending_payment" })).toEqual(["todo", "todo", "todo", "todo"]);
    expect(accountStages(order({ status: "pending_payment" }))![0]!.at).toBeNull();
    expect(accountStages(order({ status: "issue" }))).toBeNull();
  });

  it("courier and pickup have their own last stages", () => {
    const labels = (o: Partial<AccountOrderState>) => accountStages(order(o))!.map((s) => s.label);
    expect(labels({})).toEqual(["accStaccepted", "accStin_production", "stShipped", "stDelivered"]);
    expect(labels({ deliveryMethod: "pickup" })).toEqual(["accStaccepted", "accStin_production", "stPickupReady", "stPickedUp"]);
    expect(labels({ deliveryMethod: null })[2]).toBe("stPickupReady");
    expect(states({ deliveryMethod: "pickup", ready: true })).toEqual(["done", "done", "current", "todo"]);
  });

  it("dates only where the order has them", () => {
    const at = accountStages(order({ status: "shipped", shippedAt: "2026-12-27T08:00:00.000Z" }))!.map((s) => s.at);
    expect(at).toEqual(["2026-12-26T12:20:00.000Z", null, "2026-12-27T08:00:00.000Z", null]);
    expect(accountStages(order())!.map((s) => s.at)).toEqual(["2026-12-26T12:20:00.000Z", null, null, null]);
  });

  it("the pill of a pickup order never says «shipped»", () => {
    expect(accountStatusKey(order({ status: "shipped" }))).toBe("accStshipped");
    expect(accountStatusKey(order({ status: "shipped", deliveryMethod: "pickup" }))).toBe("stPickupReady");
    expect(accountStatusKey(order({ ready: true, deliveryMethod: "pickup" }))).toBe("stPickupReady");
    for (const status of SHOP_CUSTOMER_STATUSES) expect(shopT("ro")(accountStatusKey(order({ status })))).not.toMatch(/^accSt/);
  });
});

describe("ready for pickup", () => {
  const base = { status: "READY_IN_STUDIO", paymentStatus: "paid", isPaid: true, shippedAt: null, deliveryMethod: "pickup" };
  it("a pickup order back in the studio; never a courier, unpaid or unfinished one", () => {
    expect(orderReadyForPickup(base)).toBe(true);
    expect(orderReadyForPickup({ ...base, deliveryMethod: "courier_moldova" })).toBe(false);
    expect(orderReadyForPickup({ ...base, status: "WORKSHOP_READY" })).toBe(false);
    expect(orderReadyForPickup({ ...base, isPaid: false, paymentStatus: "pending" })).toBe(false);
    expect(orderReadyForPickup({ ...base, isPaid: false, paymentStatus: "unpaid", paymentProvider: "on_delivery" })).toBe(true);
  });
  it("the order page shows the same stage", () => {
    expect(orderSteps("in_production", "pickup", { readyForPickup: true }).map((s) => s.state)).toEqual(["done", "done", "current", "todo"]);
    expect(orderSteps("in_production", "pickup").map((s) => s.state)).toEqual(["done", "current", "todo", "todo"]);
  });
});

describe("home orders", () => {
  const list = (...s: ShopCustomerStatus[]) => s.map((status, id) => ({ id, status }));
  it("the newest order not delivered is live, the rest are rows, delivered ones can be repeated", () => {
    const r = splitHomeOrders(list("delivered", "pending_payment", "in_production", "delivered", "issue", "delivered", "delivered"));
    expect(r.live?.id).toBe(1);
    expect(r.others.map((o) => o.id)).toEqual([2, 4]);
    expect(r.repeat.map((o) => o.id)).toEqual([0, 3, 5]);
  });
  it("nothing active; nothing at all", () => {
    expect(splitHomeOrders(list("delivered")).live).toBeNull();
    expect(splitHomeOrders([])).toEqual({ live: null, others: [], repeat: [] });
  });
});

describe("texts", () => {
  const many = (n: number, s: ShopCustomerStatus) => Array.from({ length: n }, () => s);
  it("summary: plural forms, what matters first, no promises", () => {
    const ro = shopT("ro");
    const ru = shopT("ru");
    const en = shopT("en");
    expect(homeSummary(["in_production", "pending_payment"], ru)).toBe("1 заказ в работе");
    expect(homeSummary(many(2, "shipped"), ru)).toBe("2 заказа в работе");
    expect(homeSummary(many(5, "paid"), ru)).toBe("5 заказов в работе");
    expect(homeSummary(many(21, "paid"), ru)).toBe("21 заказ в работе");
    expect(homeSummary(["accepted"], ro)).toBe("1 comandă în lucru");
    expect(homeSummary(many(3, "accepted"), ro)).toBe("3 comenzi în lucru");
    expect(homeSummary(many(20, "accepted"), ro)).toBe("20 de comenzi în lucru");
    expect(homeSummary(["accepted"], en)).toBe("1 order in progress");
    expect(homeSummary(["pending_payment", "issue"], en)).toBe("1 order is awaiting payment");
    expect(homeSummary(["issue"], ru)).toBe("У нас вопрос по 1 заказу");
    expect(homeSummary([], ro)).toBe("Acum nu ai comenzi în lucru.");
  });

  it("order title", () => {
    const line = (title: string, quantity = 1, noQty = false) => ({ title, quantity, noQty });
    expect(accountOrderTitle([line("Кружка")], shopT("ru"))).toBe("Кружка");
    expect(accountOrderTitle([line("Футболка", 10)], shopT("ru"))).toBe("Футболка, 10\u00a0шт.");
    expect(accountOrderTitle([line("Poze", 10, true)], shopT("ro"))).toBe("Poze");
    expect(accountOrderTitle([line("Кружка"), line("a"), line("b")], shopT("ru"))).toBe("Кружка и ещё 2 товара");
    expect(accountOrderTitle([line("Cană"), line("a")], shopT("ro"))).toBe("Cană și încă 1 produs");
    expect(accountOrderTitle([line("Mug"), line("a"), line("b")], shopT("en"))).toBe("Mug and 2 more items");
    expect(accountOrderTitle([], shopT("en"))).toBe("");
  });

  it("parts of one photo order are one product; equal goods stay apart", () => {
    const line = (title: string, noQty: boolean) => ({ text: { title, quantity: 1, noQty } });
    expect(withoutRepeatedPrints([line("Photo", true), line("Photo", true), line("Docs", true), line("Mug", false), line("Mug", false)])).toHaveLength(4);
    expect(withoutRepeatedPrints([{ text: null }, { text: null }])).toHaveLength(2);
  });

  it("which files have a picture", () => {
    expect(accountFileHasThumb({ key: "shop-orders/a.PNG", sizeBytes: null })).toBe(true);
    expect(accountFileHasThumb({ key: "shop-orders/a.jpg", sizeBytes: 50 * 1024 * 1024 })).toBe(false);
    for (const k of ["a.pdf", "a.svg", "a", "a.zip"]) expect(accountFileHasThumb({ key: `shop-orders/${k}`, sizeBytes: 5 }), k).toBe(false);
  });
});
