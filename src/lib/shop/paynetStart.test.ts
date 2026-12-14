import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  PaymentAlreadyPaidError,
  PaymentAttemptsExhaustedError,
  PaymentCheckFailedError,
  PaymentNotOpenError,
  PaymentPendingError,
  paynetReturnUrl,
  startPaynetPayment,
  type StartPaymentInput,
} from "./payment";
import { PaynetError, paynetConfig, type PaynetConfig, type PaynetPayment, type PaynetPaymentMeta } from "./paynet";

const CFG = paynetConfig({
  PAYNET_API_URL: "https://paynet.example",
  PAYNET_USERNAME: "u",
  PAYNET_PASSWORD: "p",
  PAYNET_SALE_AREA_CODE: "area",
  PAYNET_MERCHANT_CODE: "265505",
  PAYNET_NOTIFICATION_SECRET: "s",
}) as PaynetConfig;
const ENV = { SHOP_PUBLIC_BASE_URL: "https://anvi.md/" };
const NOW = new Date("2026-11-06T16:00:00Z"); // 18:00 in Chisinau

const input = (over: Partial<StartPaymentInput> = {}): StartPaymentInput => ({
  orderId: "o1",
  orderNumber: 1234,
  publicToken: "tok",
  amountMdl: 325,
  customer: { name: "Ana Maria Pop", phone: "+37360000000", email: "a@x.md" },
  locale: "ru",
  description: "ANVI #1234",
  ...over,
});

const pay = (order: number, over: Partial<PaynetPayment> = {}): PaynetPayment => ({
  paymentId: 500 + (order % 100),
  paymentLink: `https://pay/${order}?s=sig`,
  status: 1,
  order,
  merchantCode: "265505",
  amount: { requestAmount: 32500, paidAmount: null },
  expiryDate: "2026-11-06 20:00:00",
  paidDate: null,
  ...over,
});

function deps(existing: Record<number, PaynetPayment>) {
  const get = vi.fn(async (_c: PaynetConfig, n: number): Promise<PaynetPayment | null> => existing[n] ?? null);
  const create = vi.fn(async (_c: PaynetConfig, i: { paynetOrder: number; amountBani: number }) =>
    pay(i.paynetOrder, { amount: { requestAmount: i.amountBani, paidAmount: null } }),
  );
  return { get, create, now: () => NOW };
}

/** What `persist` saved, in order. */
function saver() {
  const saved: { paymentMeta: PaynetPaymentMeta; paymentRef?: string }[] = [];
  return { saved, persist: vi.fn(async (d: { paymentMeta: PaynetPaymentMeta; paymentRef?: string }) => void saved.push(d)) };
}

/** A stored attempt as `paymentMeta` (link from the POST, expiry we sent: 20:00 Chisinau = 18:00Z). */
const stored = (order: number, over: Partial<PaynetPaymentMeta> = {}): PaynetPaymentMeta => ({
  provider: "paynet",
  order,
  startedAt: "2026-11-06T15:00:00.000Z",
  paymentId: 500 + (order % 100),
  link: `https://pay/${order}?s=stored`,
  expiresAt: "2026-11-06T18:00:00.000Z",
  amountBani: 32500,
  ...over,
});

describe("startPaynetPayment", () => {
  it("first attempt: Order = orderNumber × 100, bani, localized title, return links, prefilled customer; saved before and after the POST", async () => {
    const d = deps({});
    const s = saver();
    const r = await startPaynetPayment(CFG, input({ persist: s.persist }), ENV, d);
    expect(r).toEqual({ provider: "paynet", redirectUrl: "https://pay/123400?s=sig", paymentRef: "paynet:123400:500" });
    expect(d.create).toHaveBeenCalledTimes(1);
    expect(d.create.mock.calls[0][1]).toEqual({
      paynetOrder: 123400,
      amountBani: 32500,
      title: "Заказ ANVI #1234",
      lang: "RU",
      successUrl: "https://anvi.md/comanda/tok?pay=ok",
      cancelUrl: "https://anvi.md/comanda/tok?pay=cancel",
      customer: { code: "1234", firstName: "Ana", lastName: "Maria Pop", email: "a@x.md", phone: "+37360000000" },
      now: NOW,
      expiresAt: new Date("2026-11-06T18:00:00Z"),
    });
    expect(s.saved).toEqual([
      { paymentMeta: { provider: "paynet", order: 123400, startedAt: NOW.toISOString() } },
      {
        paymentMeta: {
          provider: "paynet",
          order: 123400,
          startedAt: NOW.toISOString(),
          paymentId: 500,
          link: "https://pay/123400?s=sig",
          expiresAt: "2026-11-06T18:00:00.000Z",
          amountBani: 32500,
        },
        paymentRef: "paynet:123400:500",
      },
    ]);
  });

  it("status 1 with our stored link still valid → that link, no POST", async () => {
    const d = deps({ 123401: pay(123401, { paymentLink: "https://short/123401" }) });
    const s = saver();
    const r = await startPaynetPayment(CFG, input({ previousRef: "paynet:123401:501", previousMeta: stored(123401), persist: s.persist }), ENV, d);
    expect(r).toEqual({ provider: "paynet", redirectUrl: "https://pay/123401?s=stored", paymentRef: "paynet:123401:501" });
    expect(d.create).not.toHaveBeenCalled();
    expect(s.persist).not.toHaveBeenCalled();
  });

  it("openOnly (a repeated checkout): the open payment or none, never a POST or a write", async () => {
    const ref = { previousRef: "paynet:123400:500", previousMeta: stored(123400), openOnly: true };
    const run = (existing: Record<number, PaynetPayment>, over: Partial<StartPaymentInput> = ref) => {
      const d = deps(existing);
      const s = saver();
      return {
        answer: startPaynetPayment(CFG, input({ ...over, persist: s.persist }), ENV, d).finally(() => {
          expect(d.create).not.toHaveBeenCalled();
          expect(s.persist).not.toHaveBeenCalled();
        }),
      };
    };
    expect((await run({ 123400: pay(123400) }).answer).redirectUrl).toBe("https://pay/123400?s=stored");
    await expect(run({ 123400: pay(123400, { status: 5 }) }).answer).rejects.toBeInstanceOf(PaymentNotOpenError);
    await expect(run({ 123400: pay(123400) }, { ...ref, previousMeta: stored(123400, { expiresAt: NOW.toISOString() }) }).answer).rejects.toBeInstanceOf(PaymentNotOpenError);
    await expect(run({ 123400: pay(123400, { status: 4 }) }).answer).rejects.toBeInstanceOf(PaymentAlreadyPaidError);
    await expect(run({ 123400: pay(123400, { status: 3 }) }).answer).rejects.toBeInstanceOf(PaymentPendingError);
    await expect(run({}, { openOnly: true }).answer).rejects.toBeInstanceOf(PaymentNotOpenError);
  });

  it("status 1 but our expiry passed (or within 5 min), or another amount → a new Order number", async () => {
    const late = new Date("2026-11-06T17:56:00Z").getTime(); // 4 min left
    const d1 = { ...deps({ 123400: pay(123400) }), now: () => new Date(late) };
    expect((await startPaynetPayment(CFG, input({ previousRef: "paynet:123400:500", previousMeta: stored(123400) }), ENV, d1)).paymentRef).toBe(
      "paynet:123401:501",
    );
    expect(d1.create.mock.calls[0][1].paynetOrder).toBe(123401);
    const d2 = deps({ 123400: pay(123400) });
    const r = await startPaynetPayment(CFG, input({ amountMdl: 330, previousRef: "paynet:123400:500", previousMeta: stored(123400) }), ENV, d2);
    expect(r.paymentRef).toBe("paynet:123401:501");
    expect(d2.create).toHaveBeenCalledTimes(1);
  });

  it("an older ref without a stored link (legacy) → a new Order number, never the same one again", async () => {
    const d = deps({ 123400: pay(123400) });
    expect((await startPaynetPayment(CFG, input({ previousRef: "paynet:123400:500" }), ENV, d)).paymentRef).toBe("paynet:123401:501");
    expect(d.create.mock.calls.map((c) => c[1].paynetOrder)).toEqual([123401]);
  });

  it("declined / refunded (5) → a new Order number", async () => {
    const d = deps({ 123400: pay(123400, { status: 5, paidDate: "2026-11-06 17:00:00", amount: { requestAmount: 32500, paidAmount: 32500 } }) });
    const r = await startPaynetPayment(CFG, input({ previousRef: "paynet:123400:500", previousMeta: stored(123400) }), ENV, d);
    expect(r.paymentRef).toBe("paynet:123401:501");
  });

  it("status 3 (at the bank) → PaymentPendingError, no POST", async () => {
    const d = deps({ 123400: pay(123400, { status: 3 }) });
    const err = await startPaynetPayment(CFG, input({ previousRef: "paynet:123400:500", previousMeta: stored(123400) }), ENV, d).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PaymentPendingError);
    expect((err as PaymentPendingError).paymentRef).toBe("paynet:123400:500");
    expect(d.create).not.toHaveBeenCalled();
    // An older ref at the bank blocks too, even when a newer attempt failed.
    const d2 = deps({ 123400: pay(123400, { status: 3 }) });
    const meta = { provider: "paynet" as const, order: 123401, startedAt: "x", error: "timeout" };
    await expect(startPaynetPayment(CFG, input({ previousRef: "paynet:123400:500", previousMeta: meta }), ENV, d2)).rejects.toBeInstanceOf(PaymentPendingError);
    expect(d2.create).not.toHaveBeenCalled();
  });

  it("status 6 (paid, partly refunded) and 4 → PaymentAlreadyPaidError, no new payment", async () => {
    for (const status of [4, 6]) {
      const d = deps({ 123400: pay(123400, { status, paidDate: "2026-11-06 17:59:00", amount: { requestAmount: 32500, paidAmount: 32500 } }) });
      const err = await startPaynetPayment(CFG, input({ previousRef: "paynet:123400:500" }), ENV, d).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(PaymentAlreadyPaidError);
      expect((err as PaymentAlreadyPaidError).paymentRef).toBe("paynet:123400:500");
      expect(d.create).not.toHaveBeenCalled();
    }
  });

  it("the status check fails → PaymentCheckFailedError, no POST", async () => {
    const d = deps({});
    d.get.mockRejectedValueOnce(new PaynetError("paynet_timeout", 0, "TIMEOUT"));
    await expect(startPaynetPayment(CFG, input({ previousRef: "paynet:123400:500", previousMeta: stored(123400) }), ENV, d)).rejects.toBeInstanceOf(
      PaymentCheckFailedError,
    );
    expect(d.create).not.toHaveBeenCalled();
  });

  it("a POST that fails (e.g. timeout at checkout) but reached Paynet: the retry uses the next Order", async () => {
    const d = deps({});
    const s = saver();
    d.create.mockRejectedValueOnce(new PaynetError("paynet_timeout /api/order", 0, "TIMEOUT"));
    await expect(startPaynetPayment(CFG, input({ persist: s.persist }), ENV, d)).rejects.toBeInstanceOf(PaynetError);
    expect(s.saved.map((x) => x.paymentMeta)).toEqual([
      { provider: "paynet", order: 123400, startedAt: NOW.toISOString() },
      { provider: "paynet", order: 123400, startedAt: NOW.toISOString(), error: "paynet_timeout /api/order" },
    ]);
    // Paynet may have registered it after all (status 1, link unknown to us): never POST 123400 again.
    d.get.mockImplementation(async (_c, n) => (n === 123400 ? pay(123400) : null));
    const r = await startPaynetPayment(CFG, input({ previousMeta: s.saved[1].paymentMeta, persist: s.persist }), ENV, d);
    expect(r.paymentRef).toBe("paynet:123401:501");
    expect(d.create.mock.calls.map((c) => c[1].paynetOrder)).toEqual([123400, 123401]);
  });

  it("Paynet never registered the latest number (404, no stored link) → that SAME number is POSTed, no attempt wasted", async () => {
    const d = deps({ 123400: pay(123400, { status: 5 }) });
    const s = saver();
    const meta = { provider: "paynet" as const, order: 123401, startedAt: "x", error: "paynet_network /api/order" };
    const r = await startPaynetPayment(CFG, input({ previousRef: "paynet:123400:500", previousMeta: meta, persist: s.persist }), ENV, d);
    expect(r.paymentRef).toBe("paynet:123401:501");
    expect(d.create.mock.calls.map((c) => c[1].paynetOrder)).toEqual([123401]);
    // A 404 latest WITH a stored link (we did get an answer) is never re-POSTed.
    const d2 = deps({});
    const r2 = await startPaynetPayment(CFG, input({ previousMeta: stored(123400) }), ENV, d2);
    expect(r2.paymentRef).toBe("paynet:123401:501");
  });

  it("an OLDER attempt paid in a tab left open (newer one open) → PaymentAlreadyPaidError with the older ref", async () => {
    const d = deps({
      123400: pay(123400, { status: 4, paidDate: "2026-11-06 17:59:00", amount: { requestAmount: 32500, paidAmount: 32500 } }),
      123401: pay(123401),
    });
    const err = await startPaynetPayment(CFG, input({ previousRef: "paynet:123401:501", previousMeta: stored(123401) }), ENV, d).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PaymentAlreadyPaidError);
    expect((err as PaymentAlreadyPaidError).paymentRef).toBe("paynet:123400:500");
    expect(d.get.mock.calls.map((c) => c[1]).sort()).toEqual([123400, 123401]);
    expect(d.create).not.toHaveBeenCalled();
  });

  it("an OLDER attempt at the bank (3) → PaymentPendingError, even when the latest is declined", async () => {
    const d = deps({ 123400: pay(123400, { status: 3 }), 123401: pay(123401, { status: 5 }), 123402: pay(123402, { status: 5 }) });
    const err = await startPaynetPayment(CFG, input({ previousRef: "paynet:123402:502", previousMeta: stored(123402) }), ENV, d).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PaymentPendingError);
    expect((err as PaymentPendingError).paymentRef).toBe("paynet:123400:500");
    expect(d.create).not.toHaveBeenCalled();
  });

  it("persist answers false (paid meanwhile) → PaymentAlreadyPaidError, nothing POSTed", async () => {
    const d = deps({});
    const persist = vi.fn(async () => false);
    const err = await startPaynetPayment(CFG, input({ persist }), ENV, d).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PaymentAlreadyPaidError);
    expect((err as PaymentAlreadyPaidError).paymentRef).toBeNull();
    expect(d.create).not.toHaveBeenCalled();
    // Paid between the POST and saving its link: the link is never handed out.
    const after = vi.fn(async (x: { paymentRef?: string }) => !x.paymentRef);
    await expect(startPaynetPayment(CFG, input({ persist: after }), ENV, deps({}))).rejects.toBeInstanceOf(PaymentAlreadyPaidError);
  });

  it("all 100 Order numbers used → PaymentAttemptsExhaustedError, nothing POSTed", async () => {
    const d = deps({ 123499: pay(123499, { status: 5 }) });
    const err = await startPaynetPayment(CFG, input({ previousRef: "paynet:123499:599", previousMeta: stored(123499) }), ENV, d).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(PaymentAttemptsExhaustedError);
    expect(d.get).toHaveBeenCalledTimes(100);
    expect(d.create).not.toHaveBeenCalled();
  });

  it("a number Paynet already holds is skipped, not POSTed again", async () => {
    const d = deps({ 123401: pay(123401, { status: 5 }) });
    const r = await startPaynetPayment(CFG, input({ previousRef: "paynet:123400:500" }), ENV, { ...d, get: vi.fn(async (_c: PaynetConfig, n: number) => (n === 123400 ? pay(123400, { status: 5 }) : n === 123401 ? pay(123401, { status: 1 }) : null)) });
    expect(r.paymentRef).toBe("paynet:123402:502");
    expect(d.create.mock.calls.map((c) => c[1].paynetOrder)).toEqual([123402]);
  });

  it("a ref of another order is ignored (attempt 0)", async () => {
    const d = deps({});
    expect((await startPaynetPayment(CFG, input({ previousRef: "paynet:999907:1" }), ENV, d)).paymentRef).toBe("paynet:123400:500");
  });

  it("a sandbox base keeps our numbers apart", async () => {
    const d = deps({});
    const r = await startPaynetPayment({ ...CFG, orderBase: 9_000_000_000 }, input(), ENV, d);
    expect(r.paymentRef).toBe("paynet:9000123400:500");
  });

  it("return URLs default to https://anvi.md", () => {
    expect(paynetReturnUrl("a b", "ok", {})).toBe("https://anvi.md/comanda/a%20b?pay=ok");
  });
});
