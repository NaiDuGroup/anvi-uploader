/**
 * Staff edit of a storefront (anvi.md) order in the admin order wizard: a
 * pay-on-delivery order placed through the real checkout is re-saved through
 * the admin PATCH — the delivery stays in the price, stock moves only by the
 * difference, the buyer's line data follows, history gets an entry; an order
 * paid online stays blocked.
 *
 * Route handlers in-process against a LOCAL database (refuses any other).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";

vi.mock("server-only", () => ({}));
const jar = vi.hoisted(() => ({ admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "admin_session" && jar.admin ? { name, value: jar.admin } : undefined),
  }),
  headers: async () => new Headers(),
}));

function databaseUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const env = readFileSync(path.resolve(__dirname, "../../.env"), "utf8");
    return /^DATABASE_URL="?([^"\n]+)"?/m.exec(env)?.[1] ?? "";
  } catch {
    return "";
  }
}
const isLocalDb = /@(localhost|127\.0\.0\.1)[:/]/.test(databaseUrl());

import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { saveLocalFile } from "@/lib/local-storage";
import { runShopCheckout } from "@/lib/shop/checkout";
import { buildShopOrderView } from "@/lib/shop/orderView";
import { GET as getAdminOrder, PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { buildRepeatLines } from "@/lib/shop/account/accountRules";
import { shopLineDescriber } from "@/lib/shop/orders";
import { resolveShopLfLine } from "@/lib/shop/largeFormatShop";
import type { ShopLfQuote } from "@/lib/storefront/largeFormat";
import { cleanupTestLfMaterial, createTestLfMaterial, type TestLfMaterial } from "./lfMaterialSeed";
import { cleanupTestMugs, createTestMug, mugStock } from "./mugSeed";

const STAMP = `${Date.now()}`.slice(-7);
const PHONE = `+3736${STAMP}`;
const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
/** A PNG of the given pixels at 300 dpi (mug print: 2480 × 1134 = 21 × 9.6 cm). */
const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#3060c0" } }).withMetadata({ density: 300 }).png().toBuffer();

describe.skipIf(!isLocalDb)("integration: storefront order edited in the admin wizard", () => {
  const saved: Record<string, string | undefined> = {};
  let mug = "";
  let mug2 = "";
  let staffId = "";
  let orderId = "";
  let flyerPaperId = "";
  let bannerRoll: TestLfMaterial | null = null;

  beforeAll(async () => {
    for (const [k, v] of Object.entries({ R2_ACCOUNT_ID: "local-dev", TURNSTILE_SECRET_KEY: "", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "" })) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    // Nothing leaves the machine.
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      throw new Error(`unexpected fetch ${String(input)}`);
    });
    mug = (await createTestMug(20, { sellPrice: 100 })).id;
    mug2 = (await createTestMug(20, { sellPrice: 120 })).id;
    const staff = await prisma.user.create({
      data: { name: `it-shop-edit-${STAMP}@anvi.test`, role: "admin", password: hashPassword("x-not-used") },
    });
    staffId = staff.id;
    jar.admin = await createSession(staff.id);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { phone: PHONE } });
    if (flyerPaperId) await prisma.sheetPaper.deleteMany({ where: { id: flyerPaperId } });
    if (bannerRoll) await cleanupTestLfMaterial(bannerRoll);
    await cleanupTestMugs([mug, mug2]);
    await prisma.user.deleteMany({ where: { id: staffId } });
    await prisma.shopCustomer.deleteMany({ where: { email: `it-shop-edit-${STAMP}@example.test` } });
    vi.unstubAllGlobals();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await prisma.$disconnect();
  });

  const loadOrder = () =>
    prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } },
    });

  it("checkout: a pay-on-delivery mug order with a courier fee", async () => {
    const key = `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-shopedit.png`;
    await saveLocalFile(key, await png(2480, 1134));
    const res = await runShopCheckout(
      {
        locale: "ro",
        customer: { name: "IT ShopEdit", phone: PHONE, email: `it-shop-edit-${STAMP}@example.test` },
        delivery: { method: "courier_chisinau", address: "Mare 1" },
        lines: [{ quote: { kind: "mug", productId: mug, quantity: 1 }, files: [{ fileKey: key, fileName: "raw.png" }], title: "Cană" }],
        acceptTerms: true,
        submitId: randomUUID(),
      },
      process.env,
      { payOnDelivery: true },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    orderId = res.body.orderId as string;
    const o = await loadOrder();
    expect(o.paymentProvider).toBe("on_delivery");
    expect(Number(o.deliveryPriceMdl)).toBeGreaterThan(0);
    expect(Number(o.price)).toBe(100 + Number(o.deliveryPriceMdl));
    expect(await mugStock(mug)).toBe(19);
  });

  it("GET tells the wizard the order is editable and what the price holds", async () => {
    const res = await getAdminOrder(req(`/api/admin/orders/${orderId}`, "GET"), ctx(orderId));
    const body = (await res.json()) as { shopEdit: { block: unknown; extrasMdl: number; deliveryMdl: number } };
    expect(body.shopEdit.block).toBeNull();
    expect(body.shopEdit.extrasMdl).toBe(body.shopEdit.deliveryMdl);
  });

  it("an unchanged re-save keeps price, stock and the buyer's line (an old raw file is kept as is)", async () => {
    // Like #11605: the buyer's raw file from before the size rule — an untouched line keeps it.
    const rawKey = `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-raw.png`;
    await saveLocalFile(rawKey, await png(1600, 581));
    const first = await loadOrder();
    await prisma.file.update({ where: { id: first.orderLines[0]!.files[0]!.id }, data: { fileUrl: rawKey } });
    const before = await loadOrder();
    const line = before.orderLines[0]!;
    const delivery = Number(before.deliveryPriceMdl);
    const res = await patchAdminOrder(
      req(`/api/admin/orders/${orderId}`, "PATCH", {
        phone: PHONE,
        price: 100,
        lines: [
          {
            orderLineId: line.id,
            productType: "mug",
            mugProductId: mug,
            shopTotalMdl: 100,
            files: [{ fileId: line.files[0]!.id, copies: 1, color: "color" }],
          },
        ],
      }),
      ctx(orderId),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const after = await loadOrder();
    expect(Number(after.price)).toBe(100 + delivery);
    expect(await mugStock(mug)).toBe(19);
    expect(after.orderLines[0]!.shopLineData).toEqual(line.shopLineData);
    expect(after.orderLines[0]!.manualUnitPriceMdl).toBeNull();
    // The wizard always gives a mug line its layout data.
    expect(after.orderLines[0]!.mugLayoutData).not.toBeNull();
  });

  it("new file, 3 pieces and an added line: delivery kept, stock by delta, buyer view and history follow", async () => {
    const before = await loadOrder();
    const line = before.orderLines[0]!;
    const delivery = Number(before.deliveryPriceMdl);
    // A new file on an exact-size line must pass the size rule.
    const wrongKey = `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-wrong.png`;
    await saveLocalFile(wrongKey, await png(1600, 581));
    const wrong = await patchAdminOrder(
      req(`/api/admin/orders/${orderId}`, "PATCH", {
        phone: PHONE,
        price: 100,
        lines: [
          {
            orderLineId: line.id,
            productType: "mug",
            mugProductId: mug,
            shopTotalMdl: 100,
            files: [{ fileName: "still-raw.png", fileUrl: wrongKey, copies: 1, color: "color" }],
          },
        ],
      }),
      ctx(orderId),
    );
    expect(wrong.status).toBe(422);
    expect((await wrong.json()).code).toBe("artwork_size");
    expect(await mugStock(mug)).toBe(19);

    const newKey = `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-fixed.png`;
    await saveLocalFile(newKey, await png(2480, 1134));
    const res = await patchAdminOrder(
      req(`/api/admin/orders/${orderId}`, "PATCH", {
        phone: PHONE,
        price: 420,
        lines: [
          {
            orderLineId: line.id,
            productType: "mug",
            mugProductId: mug,
            shopTotalMdl: 300,
            files: [{ fileName: "mug-21x9.6.png", fileUrl: newKey, copies: 3, color: "color" }],
          },
          {
            productType: "mug",
            mugProductId: mug2,
            shopTotalMdl: 120,
            files: [{ fileName: "extra.png", fileUrl: newKey, copies: 1, color: "color" }],
          },
        ],
      }),
      ctx(orderId),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const after = await loadOrder();
    expect(Number(after.price)).toBe(420 + delivery);
    expect(await mugStock(mug)).toBe(17);
    expect(await mugStock(mug2)).toBe(19);
    // Shop columns untouched.
    expect([after.source, after.paymentProvider, after.deliveryMethod, after.deliveryAddress, after.shopCustomerId, after.customerName]).toEqual([
      before.source,
      before.paymentProvider,
      before.deliveryMethod,
      before.deliveryAddress,
      before.shopCustomerId,
      before.customerName,
    ]);
    expect(after.orderLines[0]!.shopLineData).toMatchObject({ kind: "mug", title: "Cană", quantity: 3, total: 300, staffEdited: true });
    expect(after.orderLines[1]!.shopLineData).toMatchObject({ kind: "studio", title: "Poziție adăugată de studio", total: 120 });
    const view = buildShopOrderView(after);
    expect(view.total).toBe(420 + delivery);
    expect(view.subtotal).toBe(420);
    expect(view.lines.map((l) => [l.quantity, l.total])).toEqual([
      [3, 300],
      [1, 120],
    ]);
    const log = await prisma.orderLog.findFirst({ where: { orderId, field: "order_structure" }, orderBy: { createdAt: "desc" } });
    expect(log?.userId).toBe(staffId);
  });

  it("a fixed promo larger than the new lines: price 0, the discount applied only up to it", async () => {
    const before = await loadOrder();
    const delivery = Number(before.deliveryPriceMdl);
    await prisma.order.update({ where: { id: orderId }, data: { promoCode: "IT500", promoDiscountMdl: 500 } });
    const res = await patchAdminOrder(
      req(`/api/admin/orders/${orderId}`, "PATCH", {
        phone: PHONE,
        price: 300,
        lines: [
          {
            orderLineId: before.orderLines[0]!.id,
            productType: "mug",
            mugProductId: mug,
            shopTotalMdl: 300,
            files: [{ fileId: before.orderLines[0]!.files[0]!.id, copies: 3, color: "color" }],
          },
        ],
      }),
      ctx(orderId),
    );
    expect(res.status, await res.clone().text()).toBe(200);
    const after = await loadOrder();
    expect(Number(after.price)).toBe(0);
    expect(Number(after.promoDiscountMdl)).toBe(300 + delivery);
    const view = buildShopOrderView(after);
    expect([view.total, view.subtotal, view.discount]).toEqual([0, 300, 300 + delivery]);
  });

  it("is blocked once paid online, and once in the workshop", async () => {
    const body = { phone: PHONE, price: 420, lines: [{ productType: "mug", mugProductId: mug, files: [{ fileName: "x.png", fileUrl: "uploads/x.png", copies: 1, color: "color" }] }] };
    await prisma.order.update({ where: { id: orderId }, data: { isPaid: true } });
    let paid = await patchAdminOrder(req(`/api/admin/orders/${orderId}`, "PATCH", body), ctx(orderId));
    expect(paid.status).toBe(409);
    expect((await paid.json()).reason).toBe("paid_on_delivery");
    await prisma.order.update({ where: { id: orderId }, data: { isPaid: false, paymentProvider: "paynet", paymentStatus: "failed" } });
    paid = await patchAdminOrder(req(`/api/admin/orders/${orderId}`, "PATCH", body), ctx(orderId));
    expect((await paid.json()).reason).toBe("online_payment");
    await prisma.order.update({ where: { id: orderId }, data: { paymentProvider: "paynet", paymentStatus: "paid" } });
    let res = await patchAdminOrder(req(`/api/admin/orders/${orderId}`, "PATCH", body), ctx(orderId));
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: "shop_order_not_editable", reason: "paid_online" });
    await prisma.order.update({ where: { id: orderId }, data: { paymentProvider: "on_delivery", paymentStatus: "pending", status: "SENT_TO_WORKSHOP", isWorkshop: true } });
    res = await patchAdminOrder(req(`/api/admin/orders/${orderId}`, "PATCH", body), ctx(orderId));
    expect(res.status).toBe(409);
    expect((await res.json()).reason).toBe("in_workshop");
    expect(await mugStock(mug)).toBe(17);
  });

  it("flyers sold as a pack of 50: a re-save keeps 50 and the pack price, even if the wizard sends 52", async () => {
    // Its own A4+ 300 g paper, sorted first so the checkout picks it (an empty CI database has none).
    flyerPaperId = (
      await prisma.sheetPaper.create({
        data: {
          name: `IT-SHOP-EDIT A4+ 300gr ${STAMP}`,
          gsm: 300,
          sheetWidthCm: 22.5,
          sheetHeightCm: 32,
          costPerSheet: 1,
          retailPricePerSheet: 12,
          dealerPricePerSheet: 7,
          sortOrder: -1_000_000,
        },
      })
    ).id;
    const key = `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-flyer.png`;
    await saveLocalFile(key, Buffer.from("flyer"));
    const res = await runShopCheckout(
      {
        locale: "ro",
        customer: { name: "IT ShopEdit", phone: PHONE, email: `it-shop-edit-${STAMP}@example.test` },
        delivery: { method: "pickup" },
        lines: [
          {
            quote: { kind: "sheetShop", product: "flyers", format: "a6", paper: 300, sides: "one", quantity: 50 },
            files: [{ fileKey: key, fileName: "flyer.png" }],
            title: "Flyere",
          },
        ],
        acceptTerms: true,
        submitId: randomUUID(),
      },
      process.env,
      { payOnDelivery: true },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const id = res.body.orderId as string;
    const line = await prisma.orderLine.findFirstOrThrow({ where: { orderId: id }, include: { files: true } });
    const data = line.businessCardLineData as { quantity: number; totalSellPriceMdl: number; presetId: string; sides: string };
    expect(line.sheetPaperId).toBe(flyerPaperId);
    expect(data.quantity).toBe(50);
    const shopTotal = (line.shopLineData as { total: number }).total;
    const patch = await patchAdminOrder(
      req(`/api/admin/orders/${id}`, "PATCH", {
        phone: PHONE,
        price: shopTotal,
        lines: [
          {
            orderLineId: line.id,
            productType: "flyer",
            sheetPaperId: line.sheetPaperId,
            cardSides: data.sides,
            cardPresetId: data.presetId,
            quantity: 52,
            manualLineTotalMdl: shopTotal,
            shopTotalMdl: shopTotal,
            files: [{ fileId: line.files[0]!.id, copies: 52, color: "color" }],
          },
        ],
      }),
      ctx(id),
    );
    expect(patch.status, await patch.clone().text()).toBe(200);
    const after = await prisma.orderLine.findFirstOrThrow({ where: { orderId: id } });
    const afterData = after.businessCardLineData as { quantity: number; totalSellPriceMdl: number; pricingSource?: string; artworkFit?: string };
    expect(afterData).toMatchObject({ quantity: 50, totalSellPriceMdl: shopTotal, pricingSource: "shop_pack", artworkFit: "cover" });
    expect(after.shopLineData).toEqual(line.shopLineData);
    expect(Number((await prisma.order.findUniqueOrThrow({ where: { id } })).price)).toBe(shopTotal);
  });

  it("banner finishing: the buyer's page, the automatic note and the reorder follow the saved line", async () => {
    bannerRoll = await createTestLfMaterial(`BANNER MATT 1.37*${STAMP}m`, { stockLm: 50, costPerLm: 40, rollWidthMeters: "1.370", printableWidthMeters: "1.320" });
    const key = `uploads/${Date.now()}-${randomUUID().slice(0, 8)}-banner.png`;
    await saveLocalFile(key, await png(2000, 1000));
    const quote: ShopLfQuote = {
      kind: "largeFormat",
      product: "banner",
      material: "banner",
      widthCm: 200,
      heightCm: 100,
      quantity: 2,
      finishing: { hem: true, pockets: ["top"], eyelets: { mode: "count", count: 18 } },
    };
    const res = await runShopCheckout(
      {
        locale: "ro",
        customer: { name: "IT ShopEdit", phone: PHONE, email: `it-shop-edit-${STAMP}@example.test` },
        delivery: { method: "pickup" },
        lines: [{ quote, files: [{ fileKey: key, fileName: "banner.png" }], title: "Banner", optionsText: "200×100 cm", note: "la colț" }],
        acceptTerms: true,
        submitId: randomUUID(),
      },
      process.env,
      { payOnDelivery: true },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const id = res.body.orderId as string;
    const load = () =>
      prisma.order.findUniqueOrThrow({ where: { id }, include: { orderLines: { include: { files: true } } } });
    const first = await load();
    expect(first.notes).toContain("люверсы 18 шт.");
    const describeRo = shopLineDescriber({ variants: {}, garments: {}, prints: {} }, "ro");
    const save = async (lfFinishing: unknown, total: number, notes: string) => {
      const line = (await load()).orderLines[0]!;
      const patch = await patchAdminOrder(
        req(`/api/admin/orders/${id}`, "PATCH", {
          phone: PHONE,
          price: total,
          notes,
          lines: [
            {
              orderLineId: line.id,
              productType: "large_format_print",
              customerType: "retail",
              largeFormatMaterialId: bannerRoll!.id,
              printWidthCm: 200,
              printHeightCm: 100,
              quantity: 2,
              lfFinishing,
              lfKit: null,
              manualLineTotalMdl: total,
              shopTotalMdl: total,
              files: [{ fileId: line.files[0]!.id, copies: 2, color: "color" }],
            },
          ],
        }),
        ctx(id),
      );
      expect(patch.status, await patch.clone().text()).toBe(200);
      return load();
    };

    // «Без люверсов», with a line the staff typed under the automatic note.
    const none = await save(null, 1140, `${first.notes}\nпозвонить: было 18 люверсов`);
    expect(none.notes).toBe(
      "Сайт · Оплата при получении · Самовывоз\n1) Баннер 200×100 см, баннер Frontlit 440 г — 2 шт. — прим.: la colț\nпозвонить: было 18 люверсов",
    );
    expect(buildShopOrderView(none, describeRo).lines).toEqual([{ title: "Banner", optionsText: "200×100 cm", quantity: 2, total: 1140 }]);

    // Another finishing at the same price still reaches the buyer, the note and the reorder.
    const seven = await save({ eyelets: { mode: "count", count: 7 } }, 1140, none.notes!);
    expect(seven.notes).toContain("люверсы 7 шт.");
    expect(seven.notes).toContain("прим.: la colț\nпозвонить: было 18 люверсов");
    expect(buildShopOrderView(seven, describeRo).lines[0]!.optionsText).toMatch(/\b7\b/);
    const again = buildRepeatLines(seven.orderLines, () => ({ slug: "banner", image: null }));
    expect(again.skipped).toBe(0);
    expect(again.lines[0]!.quote).toMatchObject({ quantity: 2, finishing: { eyelets: { mode: "count", count: 7 } } });
    // And the shop can price it.
    expect((await resolveShopLfLine(again.lines[0]!.quote as ShopLfQuote)).data.finishing?.eyelets?.countPerPiece).toBe(7);
  });
});
