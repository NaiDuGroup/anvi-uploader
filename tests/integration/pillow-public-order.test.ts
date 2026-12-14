/**
 * The pillow as customers order it: the walk-in page (`POST /api/orders` with
 * `productType: "pillow"`) and the shop's checkout, printed on one side and on
 * both. The line is the sublimation pillow staff create: priced by the server,
 * cover and insert taken, files tagged by side for the A3 sheets.
 *
 * Route handlers run in-process against a LOCAL database; the covers are made
 * for the test when the database has none (`scripts/seed-pillows.ts`).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
// No object storage in the test: the upload is «copied» by renaming its key.
vi.mock("@/lib/shop/shopFiles", () => ({
  copyUploadToShopOrders: async (k: string) => k.replace(/^uploads\//, "shop-orders/"),
  readShopFileIfSmall: async () => null,
}));
const cookieJar = vi.hoisted(() => ({ customer: null as string | null, admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = name === "customer_session" ? cookieJar.customer : name === "admin_session" ? cookieJar.admin : null;
      return value ? { name, value } : undefined;
    },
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
import { orderConsentPayload } from "@/lib/orderConsent";
import { loadWalkInPillow } from "@/lib/pillow/walkInProduct";
import { quotePublicLines } from "@/lib/publicQuote/publicQuote";
import { runShopCheckout } from "@/lib/shop/checkout";
import { repeatAccountOrder } from "@/lib/shop/account/data";
import { EMPTY_SHOP_LISTING } from "@/lib/storefront/shopListing";
import { mergeShopProducts } from "@/lib/storefront/shopPublished";
import { SHOP_LISTING_ROW_SELECT, toShopListingRow } from "@/lib/storefront/shopConfigServer";
import type { SublimationLineData } from "@/lib/sublimation/types";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { POST as createPublicOrder } from "@/app/api/orders/route";

const stamp = `${Date.now()}`.slice(-7);
const phone = `+3736${stamp}5`.slice(0, 12);
const SATIN = "PILLOW-SATIN-40";
const LINEN = "PILLOW-LINEN-43";
const key = (n: string) => `uploads/1762250000000-itPillow-${n}.png`;

function post(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/orders", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify(body) });
}

describe.skipIf(!isLocalDb)("integration: pillow ordered by a customer", () => {
  const made: string[] = [];
  const userIds: string[] = [];
  const shopCustomers: string[] = [];
  let clientId: string | null = null;
  const id: Record<string, string> = {};
  const before: { id: string; sellPrice: unknown; stockQuantity: unknown; dealerPrice: unknown }[] = [];
  const insertOf: Record<string, string> = {};

  const stock = async (v: string): Promise<number> => Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id: v } })).stockQuantity);
  const both = async (sku: string): Promise<[number, number]> => [await stock(id[sku]!), await stock(insertOf[sku]!)];
  const lineOf = async (orderId: string) => {
    const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { orderLines: { include: { files: { orderBy: { paperType: "desc" } } } } } });
    return { order: o, line: o.orderLines[0]!, data: o.orderLines[0]!.sublimationLineData as unknown as SublimationLineData };
  };
  const walkIn = (sku: string, quantity: number, sides: ("front" | "back")[], more: Record<string, unknown> = {}) => ({
    productType: "pillow",
    phone,
    pillowVariantId: id[sku],
    quantity,
    files: sides.map((side) => ({ side, fileName: `${side}.png`, fileUrl: key(side) })),
    consent: orderConsentPayload(),
    ...more,
  });

  beforeAll(async () => {
    const category = await prisma.stockCategory.findUniqueOrThrow({ where: { code: "pillows" } });
    let inserts = await prisma.stockCategory.findUnique({ where: { code: "pillow_inserts" } });
    if (!inserts) {
      inserts = await prisma.stockCategory.create({ data: { code: "pillow_inserts", kind: "material", unit: "pcs", nameRo: "U", nameRu: "Н", nameEn: "I" } });
    }
    for (const [sku, price, cm] of [[SATIN, 280, 27], [LINEN, 320, 29]] as const) {
      let v = await prisma.stockVariant.findUnique({ where: { sku } });
      if (!v) {
        const insert = await prisma.stockItem.create({ data: { categoryId: inserts.id, sku: `IT-INS-${sku}-${stamp}`, nameRo: "U", nameRu: "Н", nameEn: "I", variants: { create: { sku: `IT-INS-${sku}-${stamp}` } } }, include: { variants: true } });
        const item = await prisma.stockItem.create({
          data: { categoryId: category.id, sku, nameRo: sku, nameRu: sku, nameEn: sku, attributes: { printWidthCm: cm, printHeightCm: cm }, variants: { create: { sku, sellPrice: price, secondSidePrice: 50, componentVariantId: insert.variants[0]!.id, componentQuantity: 1 } } },
        });
        made.push(item.id, insert.id);
        v = await prisma.stockVariant.findUniqueOrThrow({ where: { sku } });
      }
      id[sku] = v.id;
      insertOf[sku] = v.componentVariantId!;
      const parts = await prisma.stockVariant.findMany({ where: { id: { in: [v.id, v.componentVariantId!] } } });
      for (const part of parts) if (!before.some((b) => b.id === part.id)) before.push({ id: part.id, sellPrice: part.sellPrice, stockQuantity: part.stockQuantity, dealerPrice: part.dealerPrice });
      await prisma.stockVariant.update({ where: { id: v.id }, data: { sellPrice: price, secondSidePrice: 50, dealerPrice: null } });
    }
  });

  beforeEach(async () => {
    cookieJar.customer = null;
    cookieJar.admin = null;
    await prisma.stockVariant.updateMany({ where: { id: { in: [...Object.values(id), ...Object.values(insertOf)] } }, data: { stockQuantity: 20 } });
  });

  afterAll(async () => {
    const orders = (await prisma.order.findMany({ where: { OR: [{ phone }, ...(clientId ? [{ clientId }] : [])] }, select: { id: true } })).map((o) => o.id);
    await prisma.stockMovement.deleteMany({ where: { orderId: { in: orders } } });
    await prisma.order.deleteMany({ where: { id: { in: orders } } });
    for (const b of before) await prisma.stockVariant.update({ where: { id: b.id }, data: { sellPrice: b.sellPrice as never, stockQuantity: b.stockQuantity as never, dealerPrice: b.dealerPrice as never } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    if (clientId) await prisma.studioCustomer.deleteMany({ where: { id: clientId } });
    await prisma.shopCustomer.deleteMany({ where: { id: { in: shopCustomers } } });
    for (const i of made) await prisma.stockItem.deleteMany({ where: { id: i } });
    await prisma.$disconnect();
  });

  it("walk-in, one side: a sublimation pillow at 280 lei, cover and insert taken", async () => {
    const res = await createPublicOrder(post(walkIn(SATIN, 2, ["front"])));
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(201);
    expect(Object.keys(body).sort()).toEqual(["id", "orderNumber", "publicToken"]);
    const { order, line, data } = await lineOf(body.id);
    expect(order).toMatchObject({ status: "NEW", productType: "sublimation_print", phone });
    expect(order.consentAt).not.toBeNull();
    expect(Number(order.price)).toBe(560);
    expect(line.productType).toBe("sublimation_print");
    expect(data).toMatchObject({ source: "stock", quantity: 2, customerType: "retail", printSize: { widthCm: 27, heightCm: 27 }, item: { sku: SATIN, categoryCode: "pillows", component: { quantity: 1 } } });
    expect(data.sides).toBeUndefined();
    expect(line.files.map((f) => [f.paperType, f.copies])).toEqual([["sublimation", 2]]);
    expect(await both(SATIN)).toEqual([18, 18]);
  });

  it("walk-in, both sides: +50 lei each, a file tagged for each side", async () => {
    const res = await createPublicOrder(post(walkIn(LINEN, 3, ["back", "front"])));
    expect(res.status).toBe(201);
    const { order, line, data } = await lineOf((await res.json()).id);
    expect(Number(order.price)).toBe(1110);
    expect(data).toMatchObject({ sides: 2, printSize: { widthCm: 29, heightCm: 29 }, pricing: { unitPriceMdl: 370, secondSideUnitPriceMdl: 50 } });
    expect(line.files.map((f) => [f.fileName, f.paperType])).toEqual([["front.png", "sublimation:front"], ["back.png", "sublimation:back"]]);
    expect(await both(LINEN)).toEqual([17, 17]);
  });

  it("refuses a price, a size, a missing front, two fronts, a foreign key, another product and too many", async () => {
    const other = await prisma.stockVariant.findFirst({ where: { item: { category: { code: "pillows" }, sku: { notIn: ["PILLOW-SATIN-40", "PILLOW-LINEN-43", "PILLOW-SEQUIN-40"] } } } });
    const bad: unknown[] = [
      walkIn(SATIN, 1, ["front"], { price: 1 }),
      walkIn(SATIN, 1, ["front"], { printSize: 40 }),
      walkIn(SATIN, 1, ["back"]),
      walkIn(SATIN, 1, ["front", "front"]),
      walkIn(SATIN, 0, ["front"]),
      walkIn(SATIN, 100000, ["front"]),
      { ...walkIn(SATIN, 1, ["front"]), files: [{ side: "front", fileName: "x.png", fileUrl: "catalog/x.png" }] },
      { ...walkIn(SATIN, 1, ["front"]), phone: "not a phone" },
      { ...walkIn(SATIN, 1, ["front"]), pillowVariantId: insertOf[SATIN] },
      ...(other ? [{ ...walkIn(SATIN, 1, ["front"]), pillowVariantId: other.id }] : []),
    ];
    const count = await prisma.order.count();
    for (const b of bad) expect((await createPublicOrder(post(b))).status, JSON.stringify(b).slice(0, 160)).toBe(400);
    expect(await prisma.order.count()).toBe(count);
    expect(await both(SATIN)).toEqual([20, 20]);
  });

  it("the back is not sold on a cover without a second-side price", async () => {
    await prisma.stockVariant.update({ where: { id: id[SATIN]! }, data: { secondSidePrice: null } });
    try {
      expect((await createPublicOrder(post(walkIn(SATIN, 1, ["front", "back"])))).status).toBe(400);
      expect((await createPublicOrder(post(walkIn(SATIN, 1, ["front"])))).status).toBe(201);
      const q = await quotePublicLines([{ kind: "sublimation", variantId: id[SATIN], quantity: 1, sides: 2 }], "ro");
      expect(q.lines[0]!.ok).toBe(false);
      expect((await loadWalkInPillow()).ru[0]!.variants.find((v) => v.id === id[SATIN])!.secondSidePrice).toBeNull();
    } finally {
      await prisma.stockVariant.update({ where: { id: id[SATIN]! }, data: { secondSidePrice: 50 } });
    }
  });

  it("a dealer's pillow without a dealer price has none, never the retail one", async () => {
    const client = await prisma.studioCustomer.create({ data: { kind: "INDIVIDUAL", phone: `+3739${stamp}6`, personName: `IT pillow ${stamp}`, isDealer: true } });
    clientId = client.id;
    const user = await prisma.user.create({ data: { name: `it-pillow-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: client.id } });
    userIds.push(user.id);
    cookieJar.customer = await createSession(user.id);
    const { consent: _consent, phone: _phone, ...body } = walkIn(SATIN, 2, ["front", "back"]);
    void _consent;
    void _phone;
    const res = await createPublicOrder(post(body));
    expect(res.status).toBe(201);
    const { order, data } = await lineOf((await res.json()).id);
    expect(order).toMatchObject({ clientId: client.id, price: null });
    expect(data).toMatchObject({ customerType: "dealer", sides: 2, pricing: { priceNotSet: true, totalSellPriceMdl: 0 } });
  });

  const checkoutBody = (quantity: number, sides: 1 | 2, zones: string[]) => ({
    customer: { name: `IT pillow ${stamp}`, phone, email: `it-pillow-${stamp}@example.test` },
    delivery: { method: "pickup" },
    locale: "ru",
    acceptTerms: true,
    total: 1,
    lines: [
      {
        title: "Подушка с вашим фото",
        quote: { kind: "sublimation", variantId: id[LINEN], quantity, ...(sides === 2 ? { sides } : {}) },
        files: zones.map((z) => ({ fileKey: key(`shop-${z}`), fileName: `${z}.png`, zone: z })),
        design: {
          editor: "pillow",
          layout: { templateId: "studio:sq-photo", text: "", fontFamily: "Lobster", textColor: "#14213d", backgroundColor: "transparent", photoUrls: [], photoSettings: [] },
          studio: { v: 1, docId: "d-it", approvedAt: "2026-12-13T10:00:00.000Z", checks: ["text", "edges", "quality", "product"], templateId: "sq-photo", variantId: id[LINEN] },
        },
      },
    ],
  });
  const checkout = (body: unknown) => runShopCheckout(body, { NODE_ENV: "test" }, { payOnDelivery: true });

  it("shop checkout, one and two sides: server prices, tagged files, cover and insert taken, reorder keeps both", async () => {
    for (const [sides, zones, total, types] of [
      [1, ["front"], 640, ["sublimation"]],
      [2, ["front", "back"], 740, ["sublimation:front", "sublimation:back"]],
    ] as const) {
      const [cover, insert] = await both(LINEN);
      const r = await checkout(checkoutBody(2, sides, [...zones]));
      expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
      const token = String(JSON.stringify(r.body).match(/"(?:token|publicToken|orderToken)":"([^"]+)"/)?.[1] ?? "");
      const o = await prisma.order.findFirstOrThrow({ where: { phone, source: "shop" }, orderBy: { createdAt: "desc" } });
      if (token) expect(o.publicToken).toBe(token);
      if (o.shopCustomerId && !shopCustomers.includes(o.shopCustomerId)) shopCustomers.push(o.shopCustomerId);
      const { line, data } = await lineOf(o.id);
      expect(Number(o.price)).toBe(total);
      expect(line.productType).toBe("sublimation_print");
      expect(data.sides ?? 1).toBe(sides);
      expect(line.files.map((f) => f.paperType)).toEqual(types);
      expect(line.files.every((f) => f.fileUrl.startsWith("shop-orders/"))).toBe(true);
      expect(await both(LINEN)).toEqual([cover - 2, insert - 2]);
      if (sides === 2) {
        expect(o.notes).toContain("печать с двух сторон");
        const again = await repeatAccountOrder(o.shopCustomerId!, o.orderNumber, "ru");
        expect(JSON.stringify(again)).toContain('"sides":2');
        expect(JSON.stringify(again)).toContain('"zone":"back"');
      }
    }
  });

  it("shop checkout wants exactly one picture per printed side", async () => {
    const files = (sides: 1 | 2, list: { zone?: string; name?: string }[]) => {
      const b = checkoutBody(1, sides, []);
      b.lines[0]!.files = list.map((f, i) => ({ fileKey: key(`n${i}`).replace(/\.png$/, `.${(f.name ?? "a.png").split(".").pop()}`), fileName: f.name ?? "a.png", ...(f.zone ? { zone: f.zone } : {}) })) as never;
      return b;
    };
    const before = await prisma.order.count();
    for (const [body, problem] of [
      [files(1, [{}, {}]), "too_many"],
      [files(1, [{ zone: "front" }, { zone: "back" }]), "too_many"],
      [files(1, [{ zone: "back" }]), "required"],
      [files(2, [{ zone: "front" }, { zone: "front" }]), "required"],
      [files(1, [{ name: "a.pdf" }]), "not_image"],
      [files(2, [{ zone: "front" }, { zone: "back", name: "b.zip" }]), "not_image"],
    ] as const) {
      const r = await checkout(body);
      expect([r.status, JSON.stringify(r.body)]).toEqual([400, expect.stringContaining(problem)]);
    }
    expect((await createPublicOrder(post({ ...walkIn(SATIN, 1, ["front"]), files: [{ side: "front", fileName: "a.pdf", fileUrl: key("a").replace(".png", ".pdf") }] }))).status).toBe(400);
    expect(await prisma.order.count()).toBe(before);
  });

  it("an old pillow card without an insert is sold neither by the quote nor by the checkout", async () => {
    const category = await prisma.stockCategory.findUniqueOrThrow({ where: { code: "pillows" } });
    const item = await prisma.stockItem.create({ data: { categoryId: category.id, sku: `IT-OLD-PILLOW-${stamp}`, nameRo: "P", nameRu: "П", nameEn: "P", variants: { create: { sku: `IT-OLD-PILLOW-${stamp}`, sellPrice: 280, stockQuantity: 5 } } }, include: { variants: true } });
    made.push(item.id);
    const old = item.variants[0]!.id;
    const q = await quotePublicLines([{ kind: "sublimation", variantId: old, quantity: 1 }, { kind: "sublimation", variantId: id[SATIN], quantity: 1 }], "ro");
    expect(q.lines.map((l) => l.ok)).toEqual([false, true]);
    const body = checkoutBody(1, 1, ["front"]);
    body.lines[0]!.quote.variantId = old;
    body.lines[0]!.design.studio.variantId = old;
    expect((await checkout(body)).status).toBe(422);
    expect(await stock(old)).toBe(5);
  });

  it("the Studio's print files are named by order, item, SKU and side", async () => {
    const made = Date.now();
    const studio = (name: string) => ({ fileName: `pillow-${name}-${made}.png`, fileUrl: `uploads/${made}-aB3_-xYz-pillow-${name}-${made}.png` });
    const names = async (files: unknown[]) => {
      const res = await createPublicOrder(post({ ...walkIn(SATIN, 1, ["front"]), files }));
      expect(res.status).toBe(201);
      const { id: orderId, orderNumber } = (await res.json()) as { id: string; orderNumber: number };
      const rows = await prisma.file.findMany({ where: { orderId }, orderBy: { paperType: "desc" } });
      return rows.map((f) => [f.paperType, f.fileName.replace(String(orderNumber), "N")]);
    };
    const both2 = await names([{ side: "front", ...studio("front") }, { side: "back", ...studio("back") }]);
    expect(both2.map((r) => r[0])).toEqual(["sublimation:front", "sublimation:back"]);
    expect(both2[0]![1]).toMatch(/^N-1_[a-z0-9-]+_PILLOW-SATIN[A-Z0-9-]*_front\.png$/);
    expect(both2[1]![1]).toBe(both2[0]![1]!.replace("_front", "_back"));
    expect(await names([{ side: "front", ...studio("layout") }])).toEqual([["sublimation", both2[0]![1]!.replace("_front", "")]]);
  });

  it("one submission is one pillow order, also when it is sent twice", async () => {
    const submitId = crypto.randomUUID();
    const first = await (await createPublicOrder(post(walkIn(SATIN, 1, ["front", "back"], { submitId })))).json();
    const again = await (await createPublicOrder(post(walkIn(SATIN, 1, ["front", "back"], { submitId })))).json();
    expect(again).toEqual(first);
    expect(await both(SATIN)).toEqual([19, 19]);
  });

  it("shop checkout sent again after a lost answer, six at once: one order, cover and insert taken once; «Repetă comanda» is a new one", async () => {
    const body = { ...checkoutBody(2, 2, ["front", "back"]), submitId: crypto.randomUUID() };
    const all = await Promise.all(Array.from({ length: 6 }, () => checkout(body)));
    for (const r of [...all, await checkout(body)]) expect(r).toEqual(all[0]);
    expect(all[0]!.status, JSON.stringify(all[0]!.body)).toBe(201);
    const first = await lineOf(String(all[0]!.body.orderId));
    expect(first.line.files.map((f) => f.paperType)).toEqual(["sublimation:front", "sublimation:back"]);
    expect(await both(LINEN)).toEqual([18, 18]);

    const customerId = first.order.shopCustomerId!;
    if (!shopCustomers.includes(customerId)) shopCustomers.push(customerId);
    const { lines } = (await repeatAccountOrder(customerId, first.order.orderNumber, "ru"))!;
    expect(lines[0]!.files.map((f) => f.zone)).toEqual(["front", "back"]);
    const again = { ...body, submitId: crypto.randomUUID(), lines: lines.map((l) => ({ title: l.title, quote: l.quote, files: l.files })) };
    const r = await runShopCheckout(again, { NODE_ENV: "test" }, { payOnDelivery: true, customerId });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.orderId).not.toBe(first.order.id);
    expect(await both(LINEN)).toEqual([16, 16]);
  });

  it("staff and dealer wizard: a pillow sent twice is one order, cover and insert taken once", async () => {
    const staff = await prisma.user.create({ data: { name: `it-pillow-staff-${stamp}@anvi.test`, role: "admin", password: hashPassword("x") } });
    userIds.push(staff.id);
    const line = { productType: "sublimation_print", sublimation: { source: "stock", variantId: id[SATIN], quantity: 2, sides: 2 }, files: ["front", "back"].map((s) => ({ fileName: `${s}.png`, fileUrl: key(s), copies: 1, color: "color", paperType: `sublimation:${s}` })) };
    for (const [who, send] of [
      ["staff", createAdminOrder],
      ["dealer", createCabinetOrder],
    ] as const) {
      cookieJar.admin = who === "staff" ? await createSession(staff.id) : null;
      cookieJar.customer = who === "dealer" ? await createSession(userIds[0]!) : null;
      const [cover, insert] = await both(SATIN);
      const body = { ...(who === "staff" ? { phone } : {}), lines: [line], submitId: crypto.randomUUID() };
      const answers = await Promise.all([1, 2, 3].map(async () => (await send(post(body))).json()));
      for (const a of answers) expect(a.id, `${who} ${JSON.stringify(a).slice(0, 200)}`).toBe(answers[0].id);
      expect(answers[0].id, who).toBeTruthy();
      expect(await both(SATIN), who).toEqual([cover - 2, insert - 2]);
    }
    await prisma.order.updateMany({ where: { createdBy: staff.id }, data: { createdBy: null } });
  });

  it("shop checkout refuses two sides with one file and a design made for another cover", async () => {
    expect((await checkout(checkoutBody(1, 2, ["front"]))).status).toBe(400);
    const body = checkoutBody(1, 1, ["front"]);
    body.lines[0]!.design.studio.variantId = id[SATIN]!;
    expect(await checkout(body)).toMatchObject({ status: 422, body: { code: "studio_other_variant" } });
  });

  it("«Показывать на сайте» off hides the cover on anvi.md only; the walk-in page still sells it", async () => {
    const item = await prisma.stockItem.findUniqueOrThrow({ where: { sku: LINEN }, select: { ...SHOP_LISTING_ROW_SELECT } });
    const merged = mergeShopProducts([{ ...toShopListingRow(item), shopListing: { ...EMPTY_SHOP_LISTING, visible: false } }]);
    expect(merged.products.find((p) => p.slug === "perna-cu-fotografie")!.options.map((o) => o.sku)).not.toContain(LINEN);
    expect((await loadWalkInPillow()).ro[0]!.variants.map((v) => v.fabric)).toContain("linen");
  });
});
