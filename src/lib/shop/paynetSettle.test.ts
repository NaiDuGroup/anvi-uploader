import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const db = vi.hoisted(() => {
  const tx = { order: { updateMany: vi.fn() }, orderLog: { create: vi.fn() } };
  return {
    tx,
    order: { findUnique: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
    orderLog: { findFirst: vi.fn(), create: vi.fn() },
    $transaction: vi.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
  };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
const notify = vi.hoisted(() => ({ notifyShopOrderByToken: vi.fn(async () => {}) }));
vi.mock("@/lib/email/shopNotify", () => notify);
const alerts = vi.hoisted(() => ({ alertShopOrderPaid: vi.fn(async () => {}) }));
vi.mock("@/lib/notify/staffAlerts", () => alerts);
vi.mock("./promo/promoServer", () => ({ countPromoUseOnPaid: vi.fn(async () => {}) }));
vi.mock("@/lib/auth", () => ({ getSessionUser: vi.fn(async () => ({ id: "staff" })) }));
const view = vi.hoisted(() => ({ loadShopOrderView: vi.fn() }));
vi.mock("./orders", async (importOriginal) => ({ ...(await importOriginal<typeof import("./orders")>()), loadShopOrderView: view.loadShopOrderView }));
vi.mock("@/lib/shop/payOnDelivery", () => ({ isShopPayOnDelivery: vi.fn(async () => false) }));
const api = vi.hoisted(() => ({ getPaynetOrder: vi.fn() }));
vi.mock("./paynet", async (importOriginal) => ({ ...(await importOriginal<typeof import("./paynet")>()), getPaynetOrder: api.getPaynetOrder }));

import { paynetNotificationHash, normalizePaynetNotification, type PaynetPayment } from "./paynet";
import { syncPaynetOrderById, syncPaynetOrderByPaynetOrder, syncPaynetOrderByToken } from "./paynetSettle";
import { POST as notificationPOST } from "@/app/api/shop/pay/paynet/notification/route";
import { GET as orderGET } from "@/app/api/shop/order/[token]/route";
import { clearPaynetNotificationMemory } from "./paynetNotification";

const ENV = {
  SHOP_PAYMENT_MODE: "paynet",
  PAYNET_API_URL: "https://paynet.example",
  PAYNET_USERNAME: "u",
  PAYNET_PASSWORD: "p",
  PAYNET_SALE_AREA_CODE: "area",
  PAYNET_MERCHANT_CODE: "265505",
  PAYNET_NOTIFICATION_SECRET: "test-secret",
};

const order = {
  id: "o1",
  orderNumber: 1234,
  publicToken: "tok",
  source: "shop",
  deletedAt: null,
  paymentStatus: "pending",
  isPaid: false,
  paymentProvider: "paynet",
  paymentRef: "paynet:123400:777",
  price: { toString: () => "325.00" },
  promoCodeId: null,
};

const paid = (over: Partial<PaynetPayment> = {}): PaynetPayment => ({
  paymentId: 777,
  paymentLink: "https://pay/777",
  status: 4,
  order: 123400,
  merchantCode: "265505",
  amount: { requestAmount: 32500, paidAmount: 32500 },
  expiryDate: "2026-11-06 20:00:00",
  paidDate: "2026-11-06 18:01:40",
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  db.order.findUnique.mockResolvedValue(order);
  db.tx.order.updateMany.mockResolvedValue({ count: 1 });
  db.order.updateMany.mockResolvedValue({ count: 1 });
  db.orderLog.findFirst.mockResolvedValue(null);
  api.getPaynetOrder.mockResolvedValue(paid());
  clearPaynetNotificationMemory();
});

describe("syncPaynetOrderByToken", () => {
  it("paid with the order total → settled once, e-mail + staff alert queued", async () => {
    expect(await syncPaynetOrderByToken("tok")).toBe("paid");
    expect(api.getPaynetOrder).toHaveBeenCalledWith(expect.objectContaining({ merchantCode: "265505" }), 123400);
    expect(db.tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: "o1", paymentStatus: { not: "paid" } },
      data: expect.objectContaining({ paymentStatus: "paid", isPaid: true, paymentProvider: "paynet", paymentRef: "paynet:123400:777" }),
    });
    expect(db.tx.orderLog.create).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(notify.notifyShopOrderByToken).toHaveBeenCalledWith("tok", "paid"));
    expect(alerts.alertShopOrderPaid).toHaveBeenCalledWith("tok");
  });

  it("idempotent: a concurrent settle (count 0) sends nothing; an already paid order is not even checked", async () => {
    db.tx.order.updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await syncPaynetOrderByToken("tok")).toBe("already_paid");
    expect(notify.notifyShopOrderByToken).not.toHaveBeenCalled();
    db.order.findUnique.mockResolvedValue({ ...order, paymentStatus: "paid", isPaid: true });
    expect(await syncPaynetOrderByToken("tok")).toBe("already_paid");
    expect(api.getPaynetOrder).toHaveBeenCalledTimes(1);
  });

  it("another paid amount → NOT settled, one staff history note per payment", async () => {
    api.getPaynetOrder.mockResolvedValue(paid({ amount: { requestAmount: 30000, paidAmount: 30000 } }));
    expect(await syncPaynetOrderByToken("tok")).toBe("mismatch");
    expect(db.tx.order.updateMany).not.toHaveBeenCalled();
    expect(db.orderLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId: "o1",
        action: "payment_mismatch",
        newValue: "paynet:123400:777",
        metadata: expect.objectContaining({ paidMdl: 300, totalMdl: 325 }),
      }),
    });
    db.orderLog.findFirst.mockResolvedValue({ id: "log1" });
    expect(await syncPaynetOrderByToken("tok")).toBe("mismatch");
    expect(db.orderLog.create).toHaveBeenCalledTimes(1);
    expect(notify.notifyShopOrderByToken).not.toHaveBeenCalled();
  });

  it("unpaid → pending; test / studio orders and foreign Paynet answers are left alone", async () => {
    api.getPaynetOrder.mockResolvedValue(paid({ status: 1, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }));
    expect(await syncPaynetOrderByToken("tok")).toBe("pending");
    db.order.findUnique.mockResolvedValue({ ...order, paymentProvider: "test" });
    expect(await syncPaynetOrderByToken("tok")).toBe("not_found");
    db.order.findUnique.mockResolvedValue({ ...order, paymentRef: "paynet:999900:1" });
    expect(await syncPaynetOrderByToken("tok")).toBe("not_found");
    db.order.findUnique.mockResolvedValue(order);
    api.getPaynetOrder.mockResolvedValue(paid({ merchantCode: "other" }));
    expect(await syncPaynetOrderByToken("tok")).toBe("not_found");
    expect(db.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("status 6 (partly refunded) with the full order total → settled; with less → mismatch, not settled", async () => {
    api.getPaynetOrder.mockResolvedValue(paid({ status: 6 }));
    expect(await syncPaynetOrderByToken("tok")).toBe("paid");
    vi.clearAllMocks();
    db.orderLog.findFirst.mockResolvedValue(null);
    api.getPaynetOrder.mockResolvedValue(paid({ status: 6, amount: { requestAmount: 32500, paidAmount: 20000 } }));
    expect(await syncPaynetOrderByToken("tok")).toBe("mismatch");
    expect(db.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("refunded / declined (5) with paidDate still set → not paid", async () => {
    api.getPaynetOrder.mockResolvedValue(paid({ status: 5 }));
    expect(await syncPaynetOrderByToken("tok")).toBe("pending");
    expect(db.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("an OLDER attempt paid in a tab left open (newer attempt open) → settled, paymentRef = the paid attempt", async () => {
    db.order.findUnique.mockResolvedValue({
      ...order,
      paymentRef: "paynet:123401:778",
      paymentMeta: { provider: "paynet", order: 123402, startedAt: "x", error: "timeout" },
    });
    api.getPaynetOrder.mockImplementation(async (_c: unknown, n: number) =>
      n === 123400 ? paid() : n === 123401 ? paid({ paymentId: 778, order: 123401, status: 1, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }) : null,
    );
    expect(await syncPaynetOrderByToken("tok")).toBe("paid");
    expect(api.getPaynetOrder.mock.calls.map((c) => c[1]).sort()).toEqual([123400, 123401, 123402]);
    expect(db.tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: "o1", paymentStatus: { not: "paid" } },
      data: expect.objectContaining({ paymentStatus: "paid", paymentRef: "paynet:123400:777" }),
    });
  });

  it("a failed GET of one attempt does not hide another paid one; with nothing paid it throws", async () => {
    db.order.findUnique.mockResolvedValue({ ...order, paymentRef: "paynet:123401:778" });
    api.getPaynetOrder.mockImplementation(async (_c: unknown, n: number) => {
      if (n === 123400) throw new Error("timeout");
      return paid({ paymentId: 778, order: 123401 });
    });
    expect(await syncPaynetOrderByToken("tok")).toBe("paid");
    vi.clearAllMocks();
    api.getPaynetOrder.mockImplementation(async (_c: unknown, n: number) => {
      if (n === 123400) throw new Error("timeout");
      return paid({ paymentId: 778, order: 123401, status: 5 });
    });
    await expect(syncPaynetOrderByToken("tok")).rejects.toThrow("timeout");
  });

  it("an attempt at the bank (3) → bank_pending, one staff note per attempt; the cron adds «needs manual check» after 24 h", async () => {
    api.getPaynetOrder.mockResolvedValue(paid({ status: 3, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }));
    expect(await syncPaynetOrderByToken("tok")).toBe("bank_pending");
    expect(db.orderLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ orderId: "o1", action: "payment_bank_pending", newValue: "paynet:123400:777" }),
    });
    expect(db.tx.order.updateMany).not.toHaveBeenCalled();
    // Seen 2 h ago: no new note, the order page is not the cron.
    db.orderLog.findFirst.mockImplementation(async (q: { where: { action: string } }) =>
      q.where.action === "payment_bank_pending" ? { id: "l1", createdAt: new Date(Date.now() - 2 * 3_600_000) } : null,
    );
    expect(await syncPaynetOrderById("o1")).toBe("bank_pending");
    expect(db.orderLog.create).toHaveBeenCalledTimes(1);
    // 25 h: the cron writes «needs a manual check with Paynet», once.
    db.orderLog.findFirst.mockImplementation(async (q: { where: { action: string } }) =>
      q.where.action === "payment_bank_pending" ? { id: "l1", createdAt: new Date(Date.now() - 25 * 3_600_000) } : null,
    );
    expect(await syncPaynetOrderByToken("tok")).toBe("bank_pending");
    expect(db.orderLog.create).toHaveBeenCalledTimes(1);
    expect(await syncPaynetOrderById("o1")).toBe("bank_pending");
    expect(db.orderLog.create).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ orderId: "o1", action: "payment_needs_check", newValue: "paynet:123400:777" }),
    });
    db.orderLog.findFirst.mockResolvedValue({ id: "l2", createdAt: new Date(0) });
    await syncPaynetOrderById("o1");
    expect(db.orderLog.create).toHaveBeenCalledTimes(2);
  });

  it("by Paynet order number: an earlier attempt paid late is still settled", async () => {
    db.order.findUnique.mockResolvedValue({ ...order, paymentRef: "paynet:123401:778" });
    api.getPaynetOrder.mockResolvedValue(paid());
    const r = await syncPaynetOrderByPaynetOrder(123400);
    expect(r).toEqual({ result: "paid", publicToken: "tok", orderId: "o1", latest: false, paymentRef: "paynet:123401:778" });
    expect(db.order.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { orderNumber: 1234 } }));
    expect(api.getPaynetOrder).toHaveBeenCalledWith(expect.anything(), 123400);
  });
});

function signed(body: Record<string, unknown>, secret = "test-secret"): NextRequest {
  const hash = paynetNotificationHash(normalizePaynetNotification(body)!, secret);
  return new NextRequest("http://localhost/api/shop/pay/paynet/notification", {
    method: "POST",
    headers: { "content-type": "application/json", Hash: hash },
    body: JSON.stringify(body),
  });
}

const NOTE = {
  Eventid: 1001,
  EventType: "PAID",
  EventDate: "2026-11-06T18:01:41",
  Payment: { Id: 777, ExternalId: 123400, Merchant: "265505", Customer: "1234", StatusDate: "2026-11-06T18:01:40", Amount: 32500 },
};

describe("POST /api/shop/pay/paynet/notification", () => {
  it("valid PAID → 200 at once, then re-checked with Paynet and settled; a repeat is a no-op 200", async () => {
    const res = await notificationPOST(signed(NOTE));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    await vi.waitFor(() => expect(db.tx.order.updateMany).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(notify.notifyShopOrderByToken).toHaveBeenCalledTimes(1));
    const again = await notificationPOST(signed(NOTE));
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ ok: true, duplicate: true });
    expect(api.getPaynetOrder).toHaveBeenCalledTimes(1);
  });

  it("a repeat after another instance settled it → still 200, no second e-mail", async () => {
    db.order.findUnique.mockResolvedValue({ ...order, paymentStatus: "paid", isPaid: true });
    const res = await notificationPOST(signed(NOTE));
    expect(res.status).toBe(200);
    await new Promise((r) => setTimeout(r, 10));
    expect(notify.notifyShopOrderByToken).not.toHaveBeenCalled();
  });

  it("bad Hash → 401, nothing read from Paynet", async () => {
    const res = await notificationPOST(signed(NOTE, "wrong"));
    expect(res.status).toBe(401);
    expect(api.getPaynetOrder).not.toHaveBeenCalled();
  });

  it("validly signed but another merchant / unreadable order / unknown order → 200 (logged), nothing settled", async () => {
    const res = await notificationPOST(signed({ ...NOTE, Payment: { ...NOTE.Payment, Merchant: "1" } }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, ignored: "unknown_merchant" });
    const bad = await notificationPOST(signed({ ...NOTE, Payment: { ...NOTE.Payment, ExternalId: "abc" } }));
    expect(bad.status).toBe(200);
    db.order.findUnique.mockResolvedValue(null);
    const unknown = await notificationPOST(signed({ ...NOTE, Payment: { ...NOTE.Payment, Id: 9, ExternalId: 999900 } }));
    expect(unknown.status).toBe(200);
    await new Promise((r) => setTimeout(r, 10));
    expect(db.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("not configured → 503", async () => {
    vi.stubEnv("PAYNET_NOTIFICATION_SECRET", "");
    expect((await notificationPOST(signed(NOTE))).status).toBe(503);
  });

  it("a PAID body that Paynet does not confirm settles nothing", async () => {
    api.getPaynetOrder.mockResolvedValue(paid({ status: 1, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }));
    const res = await notificationPOST(signed(NOTE));
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(api.getPaynetOrder).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(db.tx.order.updateMany).not.toHaveBeenCalled();
  });

  it("FAIL of the current attempt → failed (unless paid); pay again stays possible", async () => {
    api.getPaynetOrder.mockResolvedValue(paid({ status: 1, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }));
    const res = await notificationPOST(signed({ ...NOTE, EventType: "Fail" }));
    expect(res.status).toBe(200);
    await vi.waitFor(() =>
      expect(db.order.updateMany).toHaveBeenCalledWith({
        where: expect.objectContaining({ id: "o1", isPaid: false, paymentStatus: { in: ["pending", "unpaid"] }, paymentRef: "paynet:123400:777" }),
        data: { paymentStatus: "failed" },
      }),
    );
  });

  it("FAIL of an older attempt leaves the order alone", async () => {
    db.order.findUnique.mockResolvedValue({ ...order, paymentRef: "paynet:123401:778" });
    api.getPaynetOrder.mockResolvedValue(paid({ status: 5, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }));
    expect((await notificationPOST(signed({ ...NOTE, EventType: "FAIL" }))).status).toBe(200);
    await vi.waitFor(() => expect(api.getPaynetOrder).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 10));
    expect(db.order.updateMany).not.toHaveBeenCalled();
  });

  it("a late FAIL of the previous attempt (a newer one already started) is ignored", async () => {
    // paymentMeta: attempt 123401 registered after the FAIL'd 123400; paymentRef not updated yet.
    db.order.findUnique.mockResolvedValue({ ...order, paymentMeta: { provider: "paynet", order: 123401, startedAt: "x" } });
    api.getPaynetOrder.mockImplementation(async (_c: unknown, n: number) =>
      n === 123400 ? paid({ status: 5, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }) : null,
    );
    expect((await notificationPOST(signed({ ...NOTE, EventType: "FAIL" }))).status).toBe(200);
    await vi.waitFor(() => expect(api.getPaynetOrder).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 10));
    expect(db.order.updateMany).not.toHaveBeenCalled();
  });

  it("a FAIL while a payment is at the bank (3) does not mark the order failed", async () => {
    api.getPaynetOrder.mockResolvedValue(paid({ status: 3, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }));
    expect((await notificationPOST(signed({ ...NOTE, EventType: "FAIL" }))).status).toBe(200);
    await vi.waitFor(() => expect(db.orderLog.create).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 10));
    expect(db.order.updateMany).not.toHaveBeenCalled();
  });

  it("a repeat is skipped only once the order ended up paid: an unsettled first try is processed again", async () => {
    api.getPaynetOrder.mockRejectedValueOnce(new Error("timeout"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await (await notificationPOST(signed(NOTE))).json()).toEqual({ ok: true });
    await vi.waitFor(() => expect(log).toHaveBeenCalled());
    log.mockRestore();
    api.getPaynetOrder.mockResolvedValueOnce(paid({ status: 1, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }));
    expect(await (await notificationPOST(signed(NOTE))).json()).toEqual({ ok: true });
    await vi.waitFor(() => expect(api.getPaynetOrder).toHaveBeenCalledTimes(2));
    await new Promise((r) => setTimeout(r, 10));
    // Third time Paynet says paid → settled, and only now is the key remembered.
    expect(await (await notificationPOST(signed(NOTE))).json()).toEqual({ ok: true });
    await vi.waitFor(() => expect(db.tx.order.updateMany).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 10));
    expect(await (await notificationPOST(signed(NOTE))).json()).toEqual({ ok: true, duplicate: true });
    expect(api.getPaynetOrder).toHaveBeenCalledTimes(3);
  });

  it("Paynet unreachable → still 200 (the order page check / cron settle later), error logged", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    api.getPaynetOrder.mockRejectedValue(new Error("timeout"));
    const res = await notificationPOST(signed(NOTE));
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith(expect.stringContaining("processing failed"), expect.anything()));
    log.mockRestore();
  });
});

describe("GET /api/shop/order/[token]?check=1", () => {
  const req = (token: string) => new NextRequest(`http://localhost/api/shop/order/${token}?check=1`);
  const baseView = { orderNumber: 1234, status: "pending_payment", canPay: true };

  it("a payment at the bank (status 3, any attempt) → paymentPending on load (the page hides «Plătește», offers «check again»)", async () => {
    view.loadShopOrderView.mockResolvedValue(baseView);
    db.order.findUnique.mockResolvedValue({ ...order, publicToken: "tok-a", paymentRef: "paynet:123401:778" });
    api.getPaynetOrder.mockImplementation(async (_c: unknown, n: number) =>
      n === 123400 ? paid({ status: 3, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }) : paid({ paymentId: 778, order: 123401, status: 5 }),
    );
    const res = await orderGET(req("tok-a"), { params: Promise.resolve({ token: "tok-a" }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...baseView, paymentPending: true });
    // Within the check gap the stored answer is reused (no new Paynet calls).
    const calls = api.getPaynetOrder.mock.calls.length;
    expect(await (await orderGET(req("tok-a"), { params: Promise.resolve({ token: "tok-a" }) })).json()).toEqual({ ...baseView, paymentPending: true });
    expect(api.getPaynetOrder).toHaveBeenCalledTimes(calls);
  });

  it("nothing at the bank → no paymentPending", async () => {
    view.loadShopOrderView.mockResolvedValue(baseView);
    db.order.findUnique.mockResolvedValue({ ...order, publicToken: "tok-b" });
    api.getPaynetOrder.mockResolvedValue(paid({ status: 1, paidDate: null, amount: { requestAmount: 32500, paidAmount: null } }));
    const res = await orderGET(req("tok-b"), { params: Promise.resolve({ token: "tok-b" }) });
    expect(await res.json()).toEqual(baseView);
  });
});
