/**
 * Storefront checkout sent again after a lost answer: one order, one payment,
 * one promo use, one set of messages. Runs in-process against a LOCAL database;
 * Paynet, Telegram and the mail provider are fakes behind `fetch`, any other
 * address fails the test.
 */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const jar = vi.hoisted(() => ({ shop: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (name === "shop_session" && jar.shop ? { name, value: jar.shop } : undefined) }),
  headers: async () => new Headers(),
}));
// One account per request in the app; here the cookie changes between calls.
vi.mock("react", async (original) => ({ ...(await original<typeof import("react")>()), cache: <T,>(f: T) => f }));

import { prisma } from "@/lib/prisma";
import { readLocalFile, saveLocalFile } from "@/lib/local-storage";
import sharp from "sharp";
import { POST as checkoutRoute } from "@/app/api/shop/checkout/route";
import { POST as promoRoute } from "@/app/api/shop/promo/route";
import { clearPaynetTokenCache, paynetOrderNumber } from "@/lib/shop/paynet";
import { restartShopPayment } from "@/lib/shop/payAgain";
import { loadShopOrderView, markShopOrderPaid } from "@/lib/shop/orders";
import { syncPaynetOrderByPaynetOrder } from "@/lib/shop/paynetSettle";
import { claimOrderMessage } from "@/lib/shop/orderMessageOnce";
import { setShopPayOnDelivery } from "@/lib/shop/payOnDelivery";
import { runShopCheckout } from "@/lib/shop/checkout";
import { SHOP_SESSION_COOKIE, signShopSession } from "@/lib/shop/account/tokens";
import { cleanupTestMugs, createTestMug, mugStock } from "./mugSeed";

const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? "");
const STAMP = `${Date.now()}`.slice(-7);
const SECRET = "integration-shop-session-secret-0123456789";
const PHONE = `+3736${STAMP}`;
const MAIL = `it-shop-nodup-${STAMP}@example.test`;
const ENV = {
  R2_ACCOUNT_ID: "local-dev",
  SHOP_SESSION_SECRET: SECRET,
  SHOP_PUBLIC_BASE_URL: "http://shop.localhost",
  SHOP_PAYMENT_MODE: "paynet",
  PAYNET_API_URL: "https://paynet.fake",
  PAYNET_USERNAME: "u",
  PAYNET_PASSWORD: "p",
  PAYNET_SALE_AREA_CODE: "a",
  PAYNET_MERCHANT_CODE: "265505",
  PAYNET_NOTIFICATION_SECRET: "s",
  PAYNET_ORDER_BASE: "0",
  TELEGRAM_BOT_TOKEN: "t",
  TELEGRAM_STAFF_CHAT_ID: "1",
  RESEND_API_KEY: "r",
  EMAIL_FROM: "shop@example.test",
  TURNSTILE_SECRET_KEY: "",
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "",
};

/** Paynet as documented: an Order is POSTed once, the same one with other data is a 500. */
const paynet = {
  orders: new Map<number, Record<string, unknown>>(),
  posts: [] as number[],
  down: false,
  /** No answer to the status checks. */
  deaf: false,
  slowMs: 0,
};
const sent = { telegram: [] as string[], mail: [] as string[], mailDown: false };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
async function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input));
  const body = init?.body ? JSON.parse(String(init.body)) : null;
  if (url.host === "api.telegram.org") return sent.telegram.push(body.text), reply(200, { ok: true });
  if (url.host === "api.resend.com") {
    if (sent.mailDown) return reply(500, { message: "down" });
    return sent.mail.push(`${body.to[0]} ${body.subject}`), reply(200, { id: "m" });
  }
  if (url.host !== "paynet.fake") throw new Error(`unexpected address ${url.host}`);
  if (url.pathname === "/auth") return reply(200, { access_token: "t", expires_in: 3600 });
  if (url.pathname === "/api/order") {
    paynet.posts.push(body.Order);
    if (paynet.slowMs) await new Promise((r) => setTimeout(r, paynet.slowMs));
    if (paynet.down || paynet.orders.has(body.Order)) return reply(500, { code: "TECHNICAL_ERROR" });
    const p = { paymentId: 1000 + paynet.orders.size, paymentLink: `https://paynet.fake/pay/${body.Order}`, status: 1, order: body.Order, merchantCode: "265505", amount: { requestAmount: body.Services[0].Amount, paidAmount: null } };
    paynet.orders.set(body.Order, p);
    return reply(200, p);
  }
  if (paynet.deaf) throw new TypeError("fetch failed");
  const p = paynet.orders.get(Number(url.pathname.split("/").pop()));
  return p ? reply(200, p) : reply(404, {});
}

type Json = Record<string, unknown> & { orderNumber: number; orderId: string; publicToken: string; payment: { provider: string; redirectUrl: string } };
const uploadKey = () => `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-nodup.png`;

const ARTWORK: Buffer = await sharp({ create: { width: 2480, height: 1134, channels: 3, background: "#fff" } }).png().toBuffer();

describe.skipIf(!isLocalDb)("integration: one storefront order per checkout", () => {
  const saved: Record<string, string | undefined> = {};
  let mug: string;
  let key: string;
  let ip = 0;
  let switchWas = true;
  const promoIds: string[] = [];

  const form = (over: Record<string, unknown> = {}, quantity = 1) => ({
    locale: "ro",
    customer: { name: "IT NoDup", phone: PHONE, email: MAIL },
    delivery: { method: "courier_chisinau", address: "Mare 1" },
    lines: [{ quote: { kind: "mug", productId: mug, quantity }, files: [{ fileKey: key, fileName: "a.png" }], title: "Cană" }],
    acceptTerms: true,
    ...over,
  });
  const request = (url: string, body: unknown) =>
    new NextRequest(`http://shop.localhost${url}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": `10.9.${Math.floor(ip / 200)}.${++ip % 200}` },
      body: JSON.stringify(body),
    });
  const post = async (body: unknown) => {
    const res = await checkoutRoute(request("/api/shop/checkout", body));
    return { status: res.status, json: (await res.json()) as Json };
  };
  const ok = (r: { status: number; json: Json }): Json => {
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    return r.json;
  };
  /** Messages go out after the answer. */
  const settle = () => vi.waitFor(async () => {
    if (await prisma.emailLog.count({ where: { status: "sending" } })) throw new Error("still sending");
  }, 5000).then(() => new Promise((r) => setTimeout(r, 250)));
  const orders = () => prisma.order.count({ where: { phone: PHONE } });
  const page = (o: Json) => `/shop/comanda/${o.publicToken}`;
  const meta = async (id: string) => prisma.order.findUniqueOrThrow({ where: { id } });
  const promoCode = async (over: Record<string, unknown>) => {
    const p = await prisma.promoCode.create({ data: { code: `ND${randomUUID().slice(0, 6).toUpperCase()}`, type: "percent", value: 10, active: true, ...over } });
    promoIds.push(p.id);
    return p.code;
  };

  beforeAll(async () => {
    for (const [k, v] of Object.entries(ENV)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    vi.stubGlobal("fetch", fakeFetch);
    mug = (await createTestMug(500, { sellPrice: 100 })).id;
    switchWas = (await prisma.companyProfile.findFirst())?.shopPayOnDelivery ?? true;
  });
  beforeEach(async () => {
    key = uploadKey();
    // A layout of the mug's print area (21 × 9.6 cm): the checkout measures own files (`lineArtwork.ts`).
    await saveLocalFile(key, ARTWORK);
    jar.shop = null;
    clearPaynetTokenCache();
    Object.assign(paynet, { posts: [], down: false, deaf: false, slowMs: 0 });
    Object.assign(sent, { telegram: [], mail: [], mailDown: false });
    await setShopPayOnDelivery(true);
  });
  afterEach(settle);
  afterAll(async () => {
    await prisma.emailLog.deleteMany({ where: { to: MAIL } });
    await prisma.stockMovement.deleteMany({ where: { order: { phone: PHONE } } });
    await cleanupTestMugs([mug]);
    await prisma.promoCode.deleteMany({ where: { id: { in: promoIds } } });
    await prisma.shopLoginToken.deleteMany({ where: { email: MAIL } });
    await prisma.shopCustomer.deleteMany({ where: { email: { contains: `nodup-${STAMP}` } } });
    await setShopPayOnDelivery(switchWas);
    vi.unstubAllGlobals();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("pay on delivery: sent again → the same answer, stock once, one e-mail, one alert; its file is there", async () => {
    const submitId = randomUUID();
    const [stock, before] = [await mugStock(mug), await orders()];
    const first = ok(await post({ ...form(), submitId }));
    await settle();
    // Nothing is priced or read again: the product may be gone and the upload expired by now.
    await prisma.stockVariant.update({ where: { id: mug }, data: { isActive: false } });
    const again = ok(await post({ ...form({ locale: "ru" }), submitId }));
    await prisma.stockVariant.update({ where: { id: mug }, data: { isActive: true } });
    await settle();
    expect(again).toEqual(first);
    expect(first.payment).toEqual({ provider: "on_delivery", redirectUrl: page(first) });
    expect([await orders(), await mugStock(mug)]).toEqual([before + 1, stock - 1]);
    expect([sent.mail.length, sent.telegram.length]).toEqual([1, 1]);
    const file = await prisma.file.findFirstOrThrow({ where: { orderId: first.orderId } });
    expect((await readLocalFile(file.fileUrl))?.equals(ARTWORK)).toBe(true);
  });

  it("six at the same moment: one order, one set of messages, the stored file stays", async () => {
    const submitId = randomUUID();
    const [stock, before] = [await mugStock(mug), await orders()];
    const all = await Promise.all(Array.from({ length: 6 }, () => post({ ...form(), submitId })));
    for (const r of all) expect(ok(r)).toEqual(all[0]!.json);
    await settle();
    expect([await orders(), await mugStock(mug)]).toEqual([before + 1, stock - 1]);
    expect([sent.mail.length, sent.telegram.length]).toEqual([1, 1]);
    const file = await prisma.file.findFirstOrThrow({ where: { orderId: all[0]!.json.orderId } });
    expect(await readLocalFile(file.fileUrl)).not.toBeNull();
  });

  it("without an id, or with another one, every checkout is an order", async () => {
    const before = await orders();
    for (const extra of [{}, {}, { submitId: randomUUID() }, { submitId: randomUUID() }]) ok(await post({ ...form(), ...extra }));
    expect(await orders()).toBe(before + 4);
    expect((await post({ ...form(), submitId: "1" })).status).toBe(400);
  });

  it("messages: what the first request did not send goes out with the repeat, once", async () => {
    const submitId = randomUUID();
    // Died right after the order was saved: only the checkout itself ran.
    const first = await runShopCheckout({ ...form(), submitId }, process.env, { payOnDelivery: true });
    expect([first.status, sent.mail.length, sent.telegram.length]).toEqual([201, 0, 0]);
    sent.mailDown = true;
    ok(await post({ ...form(), submitId }));
    await settle();
    expect([sent.mail.length, sent.telegram.length]).toEqual([0, 1]);
    sent.mailDown = false;
    for (let i = 0; i < 2; i++) {
      ok(await post({ ...form(), submitId }));
      await settle();
    }
    expect([sent.mail.length, sent.telegram.length]).toEqual([1, 1]);
    // Cut off while sending: free again only after a while.
    const id = String(first.body.orderId);
    const m = { template: "staff_order_created", to: "staff", subject: "x", provider: "telegram" };
    await prisma.emailLog.updateMany({ where: { orderId: id, template: m.template }, data: { status: "sending" } });
    expect(await claimOrderMessage(id, m)).toBeNull();
    await prisma.emailLog.updateMany({ where: { orderId: id, template: m.template }, data: { createdAt: new Date(Date.now() - 180_000) } });
    const claims = await Promise.all(Array.from({ length: 5 }, () => claimOrderMessage(id, m)));
    expect(claims.filter(Boolean)).toHaveLength(1);
    await prisma.emailLog.updateMany({ where: { orderId: id, status: "sending" }, data: { status: "sent" } });
  });

  it("only the same buyer gets the order: phone and e-mail for a guest, the account when signed in", async () => {
    const submitId = randomUUID();
    const first = ok(await post({ ...form(), submitId }));
    const count = await orders();
    const no = { status: 409, json: { error: "submit_conflict" } };
    const customer = (over: object) => ({ customer: { name: "X", phone: PHONE, email: MAIL, ...over } });
    expect(await post({ ...form(customer({ phone: "+37360000009" })), submitId })).toEqual(no);
    expect(await post({ ...form(customer({ email: "other@example.test" })), submitId })).toEqual(no);
    expect(await post({ ...form(customer({ email: undefined })), submitId })).toEqual(no);
    expect(ok(await post({ ...form(customer({ email: MAIL.toUpperCase() })), submitId })).orderId).toBe(first.orderId);

    const cookie = (id: string) => signShopSession(id, SECRET);
    const [a, b] = await Promise.all(["a", "b"].map((x) => prisma.shopCustomer.create({ data: { email: `${x}-nodup-${STAMP}@example.test` } })));
    const own = randomUUID();
    jar.shop = cookie(a!.id);
    const mine = ok(await post({ ...form(), submitId: own }));
    expect(ok(await post({ ...form(), submitId: own })).orderId).toBe(mine.orderId);
    jar.shop = cookie(b!.id);
    expect(await post({ ...form(), submitId: own })).toEqual(no);
    expect(await post({ ...form(), submitId })).toEqual(no);
    expect(SHOP_SESSION_COOKIE).toBe("shop_session");
    jar.shop = null;

    // Placed as a guest, repeated after signing in by the link from the e-mail: the account of that e-mail.
    jar.shop = cookie((await prisma.shopCustomer.findUniqueOrThrow({ where: { email: MAIL } })).id);
    expect(ok(await post({ ...form(), submitId })).orderId).toBe(first.orderId);
    // The order was left without an account (its link failed): his by phone and e-mail, nobody else's.
    await prisma.order.update({ where: { id: first.orderId }, data: { shopCustomerId: null } });
    expect(ok(await post({ ...form(), submitId })).orderId).toBe(first.orderId);
    expect(await post({ ...form(customer({ email: "other@example.test" })), submitId })).toEqual(no);
    expect(await post({ ...form(customer({ phone: "+37360000009" })), submitId })).toEqual(no);
    jar.shop = null;

    // A guest without an e-mail: none is the same as none only.
    const bare = randomUUID();
    const noMail = { customer: { name: "X", phone: PHONE } };
    const quiet = ok(await post({ ...form(noMail), submitId: bare }));
    jar.shop = cookie(b!.id);
    expect(await post({ ...form(noMail), submitId: bare })).toEqual(no);
    jar.shop = null;
    expect(ok(await post({ ...form(noMail), submitId: bare })).orderId).toBe(quiet.orderId);
    expect(await post({ ...form(), submitId: bare })).toEqual(no);
    // And a removed order tells a stranger nothing either.
    await prisma.order.update({ where: { id: quiet.orderId }, data: { deletedAt: new Date() } });
    expect(await post({ ...form(), submitId: bare })).toEqual(no);
    expect(await orders()).toBe(count + 2);
  });

  it("promo: the order's own use does not refuse the repeat or its preview; counted once; free again after removal", async () => {
    for (const limit of [{ maxUsesPerCustomer: 1 }, { maxUsesTotal: 1 }]) {
      const code = await promoCode(limit);
      const body = { ...form({ promoCode: code }), submitId: randomUUID() };
      const all = await Promise.all([post(body), post(body), post(body)]);
      const first = ok(all[0]!);
      for (const r of all) expect(ok(r)).toEqual(first);
      expect(first).toMatchObject({ promoCode: code, discount: 10, subtotal: 100, deliveryPrice: 45, total: 135 });
      expect(ok(await post(body))).toEqual(first);

      const preview = async (submitId?: string) => {
        const res = await promoRoute(request("/api/shop/promo", { code, lines: [{ quote: body.lines[0]!.quote }], delivery: { method: "pickup" }, email: MAIL, submitId }));
        return ((await res.json()) as { ok: boolean }).ok;
      };
      expect([await preview(), await preview(randomUUID()), await preview(body.submitId)]).toEqual([false, false, true]);
      // Another checkout with it is refused as before, and makes no order.
      const count = await orders();
      expect(await post({ ...body, submitId: randomUUID() })).toMatchObject({ status: 422, json: { error: "promo_invalid" } });
      expect(await orders()).toBe(count);

      await prisma.order.update({ where: { id: first.orderId }, data: { deletedAt: new Date() } });
      const second = ok(await post(body));
      expect(second.orderId).not.toBe(first.orderId);
      for (let i = 0; i < 2; i++) await markShopOrderPaid(second.publicToken, "on_delivery", "x");
      expect(ok(await post(body)).orderId).toBe(second.orderId);
      expect((await prisma.promoCode.findUniqueOrThrow({ where: { code } })).usesCount).toBe(1);
    }
  });

  it("the last pieces: the parallel repeats get the order, not «out of stock»", async () => {
    const last = (await createTestMug(2, { sellPrice: 100 })).id;
    const body = { ...form({ lines: [{ quote: { kind: "mug", productId: last, quantity: 2 }, files: [{ fileKey: key, fileName: "a.png" }], title: "Cană" }] }), submitId: randomUUID() };
    const run = () => runShopCheckout(body, { ...process.env, SHOP_STOCK_CHECK: "1" }, { payOnDelivery: true });
    const all = await Promise.all(Array.from({ length: 5 }, run));
    for (const r of [...all, await run()]) expect(r).toEqual(all[0]);
    expect(all[0]!.status).toBe(201);
    expect(await mugStock(last)).toBe(0);
    await cleanupTestMugs([last]);
  });

  it("removed, cancelled or purged: the repeat is a new order, and one for six at once", async () => {
    const submitId = randomUUID();
    const ids = [ok(await post({ ...form(), submitId })).orderId];
    for (const data of [{ deletedAt: new Date() }, { deletedAt: new Date(), cancelledAt: new Date() }]) {
      // A trashed order sends nothing any more: let its messages go first.
      await settle();
      await prisma.order.update({ where: { id: ids.at(-1)! }, data });
      const all = await Promise.all(Array.from({ length: 6 }, () => post({ ...form(), submitId })));
      for (const r of all) expect(ok(r)).toEqual(all[0]!.json);
      expect(ids).not.toContain(all[0]!.json.orderId);
      ids.push(all[0]!.json.orderId);
    }
    await settle();
    expect([sent.mail.length, sent.telegram.length]).toEqual([3, 3]);
    await prisma.stockMovement.deleteMany({ where: { orderId: ids[0]! } });
    await prisma.order.delete({ where: { id: ids[0]! } });
    expect(ok(await post({ ...form(), submitId })).orderId).toBe(ids[2]);
  });

  describe("Paynet (fake)", () => {
    beforeEach(() => setShopPayOnDelivery(false));
    const first = async () => {
      const body = { ...form(), submitId: randomUUID() };
      const o = ok(await post(body));
      const n = paynetOrderNumber(o.orderNumber, 0);
      return { body, o, n, at: (over: object) => paynet.orders.set(n, { ...paynet.orders.get(n)!, ...over }) };
    };

    it("an open payment: the buyer is sent back to it", async () => {
      const { body, o, n } = await first();
      expect(o.payment).toEqual({ provider: "paynet", redirectUrl: `https://paynet.fake/pay/${n}` });
      expect(ok(await post(body))).toEqual(o);
      expect(paynet.posts).toEqual([n]);
    });

    it("six at once, with a slow Paynet: one payment, the same link for all", async () => {
      paynet.slowMs = 900;
      const body = { ...form(), submitId: randomUUID() };
      const all = await Promise.all(Array.from({ length: 6 }, () => post(body)));
      for (const r of all) expect(ok(r)).toEqual(all[0]!.json);
      expect(all[0]!.json.payment.redirectUrl).toMatch(/^https:\/\/paynet\.fake\/pay\//);
      expect(paynet.posts).toHaveLength(1);
    });

    it("paid (known here, or only to Paynet), at the bank, declined, failed, expired → the order page, never a new payment", async () => {
      const known = await first();
      await markShopOrderPaid(known.o.publicToken, "paynet", "paynet:1:1");
      expect(ok(await post(known.body)).payment.redirectUrl).toBe(page(known.o));

      const late = await first();
      late.at({ status: 4, amount: { requestAmount: 14500, paidAmount: 14500 } });
      expect(ok(await post(late.body)).payment.redirectUrl).toBe(page(late.o));
      expect((await meta(late.o.orderId)).paymentStatus).toBe("paid");

      for (const status of [3, 5]) {
        const x = await first();
        x.at({ status });
        expect(ok(await post(x.body)).payment.redirectUrl, String(status)).toBe(page(x.o));
      }
      const failed = await first();
      await prisma.order.update({ where: { id: failed.o.orderId }, data: { paymentStatus: "failed" } });
      expect(ok(await post(failed.body)).payment.redirectUrl).toBe(page(failed.o));

      const expired = await first();
      const m = (await meta(expired.o.orderId)).paymentMeta as object;
      await prisma.order.update({ where: { id: expired.o.orderId }, data: { paymentMeta: { ...m, expiresAt: new Date().toISOString() } } });
      expect(ok(await post(expired.body)).payment.redirectUrl).toBe(page(expired.o));
      expect(paynet.posts).toHaveLength(6);
      // «Plătește acum» there opens the next attempt; the repeat then leads to that one.
      const again = await restartShopPayment(expired.o.publicToken, "ro", process.env, { acceptTerms: true });
      const link = `https://paynet.fake/pay/${expired.n + 1}`;
      expect(again.body).toEqual({ payment: { provider: "paynet", redirectUrl: link } });
      expect(ok(await post(expired.body)).payment.redirectUrl).toBe(link);
      expect(paynet.posts).toHaveLength(7);
    });

    it("Paynet was down, or the first request died before it: the order page says so", async () => {
      paynet.down = true;
      const down = await first();
      expect(down.o.payment.redirectUrl).toBe(`${page(down.o)}?pay=error`);
      expect(ok(await post(down.body)).payment.redirectUrl).toBe(`${page(down.o)}?pay=error`);
      expect(paynet.posts).toHaveLength(1);
      await prisma.order.update({ where: { id: down.o.orderId }, data: { paymentMeta: {}, paymentRef: null, createdAt: new Date(Date.now() - 60_000) } });
      expect(ok(await post(down.body)).payment.redirectUrl).toBe(`${page(down.o)}?pay=error`);
      expect(paynet.posts).toHaveLength(1);
    });

    describe("«Оплата только при получении» turned on before the repeat", () => {
      const notes = (o: Json) => prisma.orderLog.findMany({ where: { orderId: o.orderId, action: "payment_to_agree" } });
      const kept = async (o: Json) => {
        const { paymentProvider, paymentStatus, paymentRef, paymentMeta } = await meta(o.orderId);
        return { paymentProvider, paymentStatus, paymentRef, paymentMeta };
      };
      const view = async (o: Json) => (await loadShopOrderView(o.publicToken, undefined, { payOnDelivery: true }))!;

      it("unpaid: the order stays as it is, one alert and one history entry for any number of repeats", async () => {
        const { body, o } = await first();
        const before = await kept(o);
        await settle();
        expect(sent.telegram).toEqual([]);
        await setShopPayOnDelivery(true);
        for (const r of await Promise.all(Array.from({ length: 6 }, () => post(body)))) {
          expect(ok(r)).toMatchObject({ orderId: o.orderId, payment: { provider: "paynet", redirectUrl: page(o) } });
        }
        await settle();
        ok(await post(body));
        await settle();
        expect(await kept(o)).toEqual(before);
        expect(sent.telegram).toHaveLength(1);
        for (const part of [`№ ${o.orderNumber}`, "договоритесь об оплате", "не завершена", "проверьте платёж в Paynet", "145 лей", "IT NoDup", PHONE]) expect(sent.telegram[0]).toContain(part);
        expect((await notes(o)).map((n) => n.metadata)).toEqual([{ checked: true }]);
        expect(paynet.posts).toHaveLength(1);
        expect(await view(o)).toMatchObject({ payOnDelivery: true, paymentToAgree: true, canPay: false });
        // A payment on the page still open is settled as ever.
        paynet.orders.set(paynet.posts[0]!, { ...paynet.orders.get(paynet.posts[0]!)!, status: 4, amount: { requestAmount: 14500, paidAmount: 14500 } });
        expect((await syncPaynetOrderByPaynetOrder(paynet.posts[0]!)).result).toBe("paid");
        expect(await view(o)).toMatchObject({ paymentStatus: "paid", payOnDelivery: false });
        expect(await view(o)).not.toHaveProperty("paymentToAgree");
      });

      it("Paynet does not answer: the alert says it could not be checked", async () => {
        const { body, o } = await first();
        await setShopPayOnDelivery(true);
        paynet.deaf = true;
        ok(await post(body));
        await settle();
        expect(sent.telegram).toHaveLength(1);
        expect(sent.telegram[0]).toContain("проверить не удалось");
        expect((await notes(o)).map((n) => n.metadata)).toEqual([{ checked: false }]);
      });

      it("paid (known here or only to Paynet) or at the bank: no such alert", async () => {
        const known = await first();
        await markShopOrderPaid(known.o.publicToken, "paynet", "paynet:1:1");
        const late = await first();
        late.at({ status: 4, amount: { requestAmount: 14500, paidAmount: 14500 } });
        const bank = await first();
        bank.at({ status: 3 });
        await setShopPayOnDelivery(true);
        for (const x of [known, late, bank]) {
          ok(await post(x.body));
          await settle();
          expect(await notes(x.o)).toEqual([]);
        }
        expect((await meta(late.o.orderId)).paymentStatus).toBe("paid");
        // Only the usual «paid» alert of the one settled now.
        expect(sent.telegram).toHaveLength(1);
        expect(sent.telegram[0]).toContain("Оплачен заказ");
      });

      it("an ordinary pay-on-delivery order: its own alert only, its own text", async () => {
        await setShopPayOnDelivery(true);
        const { body, o } = await first();
        for (let i = 0; i < 2; i++) ok(await post(body));
        await settle();
        expect(sent.telegram).toHaveLength(1);
        expect(sent.telegram[0]).toContain("— оплата при получении");
        expect(await notes(o)).toEqual([]);
        expect(await view(o)).not.toHaveProperty("paymentToAgree");
      });
    });
  });
});
