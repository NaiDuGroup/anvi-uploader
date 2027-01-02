/**
 * «Товар со склада» (`stock_item`): goods sold from stock without printing —
 * stock, procurement, profit, board, dealer's view.
 *
 * Route handlers run in-process against a LOCAL database (refuses any other
 * DATABASE_URL). Run with
 * `npx vitest run --config vitest.integration.config.ts tests/integration/stock-item-line.test.ts`.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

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
import { GET as profitReport } from "@/app/api/admin/accounting/report/route";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { GET as adminOrder, PATCH as editAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { POST as previewMerge } from "@/app/api/admin/orders/merge/preview/route";
import { POST as mergeOrders } from "@/app/api/admin/orders/merge/route";
import { POST as receiveVariant } from "@/app/api/admin/stock/variants/[id]/receive/route";
import { GET as cabinetOrders, POST as createDealerOrder } from "@/app/api/cabinet/orders/route";
import { GET as cabinetOrder, PUT as putDealerOrder } from "@/app/api/cabinet/orders/[id]/route";
import { GET as cabinetEditSource } from "@/app/api/cabinet/orders/[id]/edit/route";
import { DELETE as deleteOrder } from "@/app/api/orders/[id]/route";
import { POST as restoreOrder } from "@/app/api/orders/[id]/restore/route";
import { PATCH as setLineStatus } from "@/app/api/orders/[id]/lines/status/route";
import { fetchOrdersData } from "@/lib/fetchOrders";
import { fetchWorkshopBoardData } from "@/lib/fetchWorkshopBoardData";
import { createPenCatalogItem } from "@/lib/pen/penCatalogWrite";
import { PEN_ATTRIBUTE_DEFAULTS } from "@/lib/pen/penVariantAttributes";
import { loadStockGoods } from "@/lib/stockItem/stockItemCatalog";
import { getOrCreateAccountingSettings, invalidateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { createTestMug } from "./mugSeed";
import { createTestNotebook } from "./notebookSeed";
import { testUploadKey } from "./helpers";

const stamp = `${Date.now()}`.slice(-7);
let seq = 0;
const newPhone = () => `+3736${stamp}${(seq += 1)}`;

const req = (method: string, body?: unknown, url = "http://localhost/x") =>
  new NextRequest(url, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

const full = (id: string) =>
  prisma.order.findUniqueOrThrow({
    where: { id },
    include: { orderLines: { orderBy: { sortOrder: "asc" }, include: { files: true } } },
  });
type Row = Awaited<ReturnType<typeof full>>;

const stock = async (variantId: string) =>
  Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id: variantId } })).stockQuantity);

/** What the order holds of a variant now. */
async function held(orderId: string, variantId: string): Promise<number> {
  const sum = await prisma.stockMovement.aggregate({
    where: { orderId, variantId, kind: { in: ["ORDER_SALE", "ORDER_RETURN"] } },
    _sum: { delta: true },
  });
  return 0 - Number(sum._sum.delta ?? 0);
}

const entriesOf = (o: Row): Record<string, unknown>[] =>
  o.procurementMeta == null ? [] : ([o.procurementMeta].flat() as Record<string, unknown>[]);

const SECRET = /purchaseCost|avgCost|stockQuantity|stockAtOrder/;

describe.skipIf(!isLocalDb)("integration: «Товар со склада»", () => {
  const made: string[] = [];
  const madeCategories: string[] = [];
  let dealer: { customerId: string; token: string };
  let dealerPhone: string;
  let me: { id: string; name: string; role: string };

  async function box(stockQuantity: number, opts: { purchaseCost?: number | null } = {}): Promise<string> {
    const category = await prisma.stockCategory.upsert({
      where: { code: "it_boxes" },
      create: { code: "it_boxes", nameRu: "IT Упаковка", nameRo: "IT Ambalaje", nameEn: "IT Packaging", kind: "product", unit: "pcs" },
      update: {},
    });
    const sku = `IT-BOX-${nanoid(8)}`.toUpperCase();
    const item = await prisma.stockItem.create({
      data: {
        categoryId: category.id,
        sku,
        nameRu: "Коробка простая",
        nameRo: "Cutie simplă",
        nameEn: "Plain box",
        variants: { create: { sku, stockQuantity, sellPrice: 12, purchaseCost: opts.purchaseCost === undefined ? 5 : opts.purchaseCost } },
      },
      include: { variants: true },
    });
    made.push(item.variants[0]!.id);
    return item.variants[0]!.id;
  }
  /** One variant in a category with the production's kind and unit; the category is made when the local seed has none. */
  async function variantIn(code: string, kind: string, n: number, extra: { purchaseCost?: number } = {}): Promise<string> {
    const found = await prisma.stockCategory.findUnique({ where: { code } });
    if (!found) madeCategories.push(code);
    const category =
      found ?? (await prisma.stockCategory.create({ data: { code, nameRu: code, nameRo: code, nameEn: code, kind, unit: "pcs" } }));
    expect(category).toMatchObject({ kind, unit: "pcs", isActive: true });
    const sku = `IT-${code}-${nanoid(8)}`.toUpperCase();
    const item = await prisma.stockItem.create({
      data: { categoryId: category.id, sku, nameRu: sku, nameRo: sku, nameEn: sku, variants: { create: { sku, stockQuantity: n, ...extra } } },
      include: { variants: true },
    });
    made.push(item.variants[0]!.id);
    return item.variants[0]!.id;
  }
  /** A box as on production: «Упаковка» is a consumable, no sale price on the card. */
  const windowBox = (n: number) => variantIn("packaging", "consumable", n, { purchaseCost: 7 });
  const pen = async (n: number) => {
    const p = await prisma.$transaction((tx) =>
      createPenCatalogItem(
        tx,
        {
          sku: `IT-GP-${nanoid(8)}`.toUpperCase(),
          nameRo: "IT Pen",
          nameRu: "IT Pen",
          nameEn: "IT Pen",
          stockQuantity: n,
          sellPrice: 100,
          dealerPrice: null,
          purchaseCost: 4,
          imageUrl: null,
          ...PEN_ATTRIBUTE_DEFAULTS,
          isActive: true,
          sortOrder: 0,
          internalNotes: null,
        },
        null,
      ),
    );
    made.push(p.id);
    return p.id;
  };
  const mug = async (n: number) => {
    const m = await createTestMug(n, { sellPrice: 50, purchaseCost: 20 });
    made.push(m.id);
    return m.id;
  };
  const notebook = async (n: number) => {
    const m = await createTestNotebook(n);
    made.push(m.id);
    return m.id;
  };

  const goods = (variantId: string, quantity: number, extra: object = {}) => ({
    productType: "stock_item",
    quantity,
    stockItem: { variantId },
    files: [],
    manualUnitPriceMdl: 12,
    ...extra,
  });
  const mugLine = (mugProductId: string, copies: number, extra: object = {}) => ({
    productType: "mug",
    mugProductId,
    files: [{ fileName: "m.png", fileUrl: testUploadKey(`${nanoid(6)}.png`), copies, color: "color" }],
    ...extra,
  });
  const notebookLine = (notebookProductId: string, copies: number) => ({
    productType: "notebook",
    notebookProductId,
    files: [{ fileName: "n.png", fileUrl: testUploadKey(`${nanoid(6)}.png`), copies, color: "color" }],
  });

  const penLine = (penProductId: string, copies: number) => ({
    productType: "pen",
    penProductId,
    penLayoutData: {
      templateId: "text_only",
      text: "Ana",
      fontFamily: "Roboto",
      textColor: "#000000",
      backgroundColor: "transparent",
      photoUrls: [],
      photoSettings: [],
    },
    files: [{ fileName: "p.png", fileUrl: testUploadKey(`${nanoid(6)}.png`), copies, color: "color" }],
  });

  async function create(lines: object[], extra: object = {}): Promise<Row> {
    const res = await createAdminOrder(req("POST", { phone: newPhone(), lines, ...extra }));
    const body = (await res.json()) as { id: string };
    expect(res.status, JSON.stringify(body)).toBe(201);
    return full(body.id);
  }
  async function edit(order: Row, lines: object[], status = 200): Promise<Row> {
    const res = await editAdminOrder(req("PATCH", { phone: order.phone, lines }), ctx(order.id));
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(status);
    return full(order.id);
  }
  /** A stored mug line as the wizard sends it back. */
  const keepMug = (order: Row, i: number, copies: number) => {
    const l = order.orderLines[i]!;
    return {
      orderLineId: l.id,
      productType: "mug",
      mugProductId: l.stockVariantId,
      files: [{ fileId: l.files[0]!.id, copies, color: "color" }],
    };
  };
  const receipt = async (variantId: string, quantity: number) => {
    const res = await receiveVariant(req("POST", { quantity, totalCostMdl: quantity * 5, purchasedAt: new Date().toISOString() }), ctx(variantId));
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(201);
  };
  const remove = async (id: string) => expect((await deleteOrder(req("DELETE"), ctx(id))).status).toBe(200);
  const restore = async (id: string) => expect((await restoreOrder(req("POST"), ctx(id))).status).toBe(200);

  beforeAll(async () => {
    const admin = await prisma.user.create({
      data: { name: `it-goods-admin-${stamp}@anvi.test`, role: "superadmin", password: hashPassword("x-not-used") },
    });
    me = { id: admin.id, name: "x", role: "superadmin" };
    cookieJar.admin = await createSession(admin.id);
    dealerPhone = newPhone();
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: dealerPhone, personName: `IT goods dealer ${stamp}`, isDealer: true },
    });
    const user = await prisma.user.create({
      data: { name: `it-goods-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x-not-used"), studioCustomerId: customer.id },
    });
    dealer = { customerId: customer.id, token: await createSession(user.id) };
  });
  beforeEach(() => {
    cookieJar.customer = null;
  });
  afterAll(async () => {
    const orders = await prisma.order.findMany({
      where: { OR: [{ orderLines: { some: { stockVariantId: { in: made } } } }, { clientId: dealer?.customerId }] },
      select: { id: true },
    });
    await prisma.stockMovement.deleteMany({ where: { variantId: { in: made } } });
    await prisma.order.deleteMany({ where: { id: { in: orders.map((o) => o.id) } } });
    const variants = await prisma.stockVariant.findMany({ where: { id: { in: made } }, select: { itemId: true } });
    await prisma.stockItem.deleteMany({ where: { id: { in: variants.map((v) => v.itemId) } } });
    await prisma.stockCategory.deleteMany({ where: { code: { in: ["it_boxes", ...madeCategories] } } });
    await prisma.user.deleteMany({ where: { name: { contains: `${stamp}@anvi.test` } } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealer?.customerId } });
    await prisma.$disconnect();
  });

  it("create takes the pieces on the line; the line keeps name, SKU, quantity, cost and price", async () => {
    const b = await box(50);
    const o = await create([goods(b, 34, { stockItem: { variantId: b, comment: "крафт" } })], { price: 408 });
    expect(await stock(b)).toBe(16);
    expect(o).toMatchObject({ productType: "stock_item", needsProcurement: false });
    expect(Number(o.price)).toBe(408);
    const line = o.orderLines[0]!;
    expect(line.stockVariantId).toBe(b);
    expect(line.files).toHaveLength(0);
    expect(line.stockItemData).toMatchObject({ names: { ru: "Коробка простая" }, quantity: 34, comment: "крафт", purchaseCost: 5 });
    const moves = await prisma.stockMovement.findMany({ where: { orderId: o.id } });
    expect(moves.map((m) => [Number(m.delta), m.orderLineId])).toEqual([[-34, line.id]]);
  });

  it("edit: quantity down and up, another variant, line removed", async () => {
    const [a, b] = [await box(50), await box(20)];
    let o = await create([goods(a, 34), goods(b, 1)]);
    o = await edit(o, [goods(a, 30, { orderLineId: o.orderLines[0]!.id }), goods(b, 1, { orderLineId: o.orderLines[1]!.id })]);
    expect([await stock(a), await stock(b)]).toEqual([20, 19]);
    o = await edit(o, [goods(a, 40, { orderLineId: o.orderLines[0]!.id }), goods(b, 1, { orderLineId: o.orderLines[1]!.id })]);
    expect([await stock(a), await stock(b)]).toEqual([10, 19]);
    o = await edit(o, [goods(b, 5, { orderLineId: o.orderLines[0]!.id }), goods(b, 1, { orderLineId: o.orderLines[1]!.id })]);
    expect([await stock(a), await stock(b)]).toEqual([50, 14]);
    o = await edit(o, [goods(b, 1, { orderLineId: o.orderLines[1]!.id })]);
    expect([await stock(a), await stock(b)]).toEqual([50, 19]);
    expect(o.orderLines).toHaveLength(1);
  });

  it("the purchase cost stays as sold on an edit of the same goods", async () => {
    const b = await box(10);
    let o = await create([goods(b, 2)]);
    await prisma.stockVariant.update({ where: { id: b }, data: { purchaseCost: 9, avgCost: 9 } });
    o = await edit(o, [goods(b, 3, { orderLineId: o.orderLines[0]!.id })]);
    expect(o.orderLines[0]!.stockItemData).toMatchObject({ quantity: 3, purchaseCost: 5 });
  });

  it("delete gives back, restore takes again", async () => {
    const b = await box(50);
    const o = await create([goods(b, 34)]);
    await remove(o.id);
    expect(await stock(b)).toBe(50);
    await restore(o.id);
    expect(await stock(b)).toBe(16);
    await remove(o.id);
    expect(await stock(b)).toBe(50);
  });

  it("restore after the goods were sold out: waits, stock stays at what is there", async () => {
    const b = await box(10);
    const o = await create([goods(b, 8)]);
    await remove(o.id);
    await create([goods(b, 5)]);
    await restore(o.id);
    expect(await stock(b)).toBe(5);
    const row = await full(o.id);
    expect(row.needsProcurement).toBe(true);
    expect(entriesOf(row)).toMatchObject([{ variantId: b, requestedQty: 8, stockAtOrder: 5, orderLineId: row.orderLines[0]!.id }]);
  });

  it("short stock: nothing taken, procurement entry, filled by the receipt once", async () => {
    const b = await box(10);
    const o = await create([goods(b, 34)]);
    expect(await stock(b)).toBe(10);
    expect(o.needsProcurement).toBe(true);
    expect(entriesOf(o)).toMatchObject([{ kind: "stock_variant", variantId: b, requestedQty: 34, stockAtOrder: 10, orderLineId: o.orderLines[0]!.id }]);
    await receipt(b, 10); // 20, still short
    expect(await stock(b)).toBe(20);
    expect((await full(o.id)).needsProcurement).toBe(true);
    await receipt(b, 20); // 40
    expect(await stock(b)).toBe(6);
    expect(await full(o.id)).toMatchObject({ needsProcurement: false, procurementMeta: null });
    await receipt(b, 1);
    expect(await stock(b)).toBe(7);
    await remove(o.id);
    expect(await stock(b)).toBe(41);
  });

  it("an edit down to what is in stock clears the wait", async () => {
    const b = await box(10);
    let o = await create([goods(b, 34)]);
    o = await edit(o, [goods(b, 10, { orderLineId: o.orderLines[0]!.id })]);
    expect(await stock(b)).toBe(0);
    expect(o.needsProcurement).toBe(false);
  });

  describe("two lines of one variant", () => {
    it("two goods lines: each takes its own, one short line does not hide the other", async () => {
      const b = await box(10);
      let o = await create([goods(b, 6), goods(b, 6)]);
      expect(await stock(b)).toBe(4);
      expect(entriesOf(o).map((e) => [e.requestedQty, e.orderLineId])).toEqual([[6, o.orderLines[1]!.id]]);
      await receipt(b, 2);
      expect(await stock(b)).toBe(0);
      expect(await held(o.id, b)).toBe(12);
      o = await edit(await full(o.id), [goods(b, 6, { orderLineId: o.orderLines[1]!.id })]);
      expect(await stock(b)).toBe(6);
      await remove(o.id);
      expect(await stock(b)).toBe(12);
      await restore(o.id);
      expect(await stock(b)).toBe(6);
    });

    it("two short goods lines are both filled", async () => {
      const b = await box(0);
      const o = await create([goods(b, 3), goods(b, 4)]);
      expect(entriesOf(o)).toHaveLength(2);
      await receipt(b, 3);
      expect(entriesOf(await full(o.id))).toMatchObject([{ requestedQty: 4 }]);
      await receipt(b, 10);
      expect(await stock(b)).toBe(6);
      expect((await full(o.id)).needsProcurement).toBe(false);
    });

    it("a printed mug line and a goods line: edit, removal of either, delete, restore", async () => {
      const m = await mug(100);
      let o = await create([mugLine(m, 7), goods(m, 5)]);
      expect(await stock(m)).toBe(88);
      o = await edit(o, [keepMug(o, 0, 7), goods(m, 3, { orderLineId: o.orderLines[1]!.id })]);
      expect(await stock(m)).toBe(90);
      o = await edit(o, [keepMug(o, 0, 10), goods(m, 3, { orderLineId: o.orderLines[1]!.id })]);
      expect(await stock(m)).toBe(87);
      await remove(o.id);
      expect(await stock(m)).toBe(100);
      await restore(o.id);
      expect(await stock(m)).toBe(87);
      const onlyMug = await edit(await full(o.id), [keepMug(o, 0, 10)]);
      expect(await stock(m)).toBe(90);
      await remove(onlyMug.id);
      expect(await stock(m)).toBe(100);

      let p = await create([mugLine(m, 7), goods(m, 5)]);
      p = await edit(p, [goods(m, 5, { orderLineId: p.orderLines[1]!.id })]);
      expect(await stock(m)).toBe(95);
      await remove(p.id);
      expect(await stock(m)).toBe(100);
    });

    it("the goods line is short, the mug line is not: the receipt fills the goods line only", async () => {
      const m = await mug(10);
      const o = await create([mugLine(m, 7), goods(m, 5)]);
      expect(await stock(m)).toBe(3);
      expect(entriesOf(o)).toMatchObject([{ requestedQty: 5, orderLineId: o.orderLines[1]!.id }]);
      await receipt(m, 4);
      expect(await stock(m)).toBe(2);
      expect(await held(o.id, m)).toBe(12);
      expect((await full(o.id)).needsProcurement).toBe(false);
      await remove(o.id);
      expect(await stock(m)).toBe(14);
    });

    it("the mug line is short, the goods line is not: what the goods hold does not hide the mugs' shortage", async () => {
      const m = await mug(10);
      const o = await create([goods(m, 8), mugLine(m, 7)]);
      expect(await stock(m)).toBe(2);
      expect(entriesOf(o)).toMatchObject([{ requestedQty: 7 }]);
      await receipt(m, 6);
      expect(await stock(m)).toBe(1);
      expect(await held(o.id, m)).toBe(15);
      expect((await full(o.id)).needsProcurement).toBe(false);
    });

    it("both are short: one receipt fills both", async () => {
      const m = await mug(1);
      const o = await create([mugLine(m, 4), goods(m, 5)]);
      expect(entriesOf(o)).toHaveLength(2);
      await receipt(m, 20);
      expect(await held(o.id, m)).toBe(9);
      expect(await stock(m)).toBe(12);
      expect((await full(o.id)).needsProcurement).toBe(false);
    });

    it("the same with a notebook", async () => {
      const n = await notebook(20);
      const o = await create([notebookLine(n, 4), goods(n, 5)]);
      expect(await stock(n)).toBe(11);
      await remove(o.id);
      expect(await stock(n)).toBe(20);
      await restore(o.id);
      expect(await stock(n)).toBe(11);
    });
  });

  describe("a printed pen line and a goods line of one variant", () => {
    it("the goods line is short: the receipt fills it, delete gives everything back", async () => {
      const p = await pen(10);
      const o = await create([penLine(p, 7), goods(p, 5)]);
      expect(await stock(p)).toBe(3);
      expect(entriesOf(o)).toMatchObject([{ requestedQty: 5, orderLineId: o.orderLines[1]!.id }]);
      await receipt(p, 4);
      expect([await stock(p), await held(o.id, p)]).toEqual([2, 12]);
      expect(await full(o.id)).toMatchObject({ needsProcurement: false, procurementMeta: null });
      await remove(o.id);
      expect([await stock(p), await held(o.id, p)]).toEqual([14, 0]);
    });

    it("the pen line is short: what the goods hold does not hide it", async () => {
      const p = await pen(10);
      const o = await create([goods(p, 8), penLine(p, 7)]);
      expect(await stock(p)).toBe(2);
      expect(entriesOf(o)).toMatchObject([{ requestedQty: 7 }]);
      await receipt(p, 6);
      expect([await stock(p), await held(o.id, p)]).toEqual([1, 15]);
      expect((await full(o.id)).needsProcurement).toBe(false);
      await remove(o.id);
      expect([await stock(p), await held(o.id, p)]).toEqual([16, 0]);
    });
  });

  describe("«Упаковка»: a consumable category that is sold", () => {
    it("the picker offers its boxes without a price, not toner, printer parts or pillow inserts", async () => {
      const b = await windowBox(3);
      const others = [
        await variantIn("toner", "consumable", 3),
        await variantIn("printer_misc", "consumable", 3),
        await variantIn("pillow_inserts", "material", 3),
      ];
      const offered = new Map((await loadStockGoods(prisma)).map((g) => [g.id, g]));
      expect(offered.get(b)).toMatchObject({ categoryCode: "packaging", priceTiers: [], dealerPriceMdl: null, stockQuantity: 3 });
      for (const id of others) {
        expect(offered.has(id)).toBe(false);
        const res = await createAdminOrder(req("POST", { phone: newPhone(), lines: [goods(id, 1)] }));
        expect(res.status).toBe(400);
        expect(await stock(id)).toBe(3);
      }
    });

    it("short, filled by the receipt, edited, deleted, restored like any goods", async () => {
      const b = await windowBox(2);
      let o = await create([goods(b, 5)]);
      expect(await stock(b)).toBe(2);
      expect(entriesOf(o)).toMatchObject([{ kind: "stock_variant", variantId: b, requestedQty: 5, orderLineId: o.orderLines[0]!.id }]);
      await receipt(b, 10);
      expect(await stock(b)).toBe(7);
      expect(await full(o.id)).toMatchObject({ needsProcurement: false, procurementMeta: null });
      o = await edit(await full(o.id), [goods(b, 4, { orderLineId: o.orderLines[0]!.id })]);
      expect(await stock(b)).toBe(8);
      await remove(o.id);
      expect(await stock(b)).toBe(12);
      await restore(o.id);
      expect(await stock(b)).toBe(8);
    });

    it("no price: the order stays without one, and the workshop cannot start it until it is set", async () => {
      const b = await windowBox(9);
      const o = await create([goods(b, 2, { manualUnitPriceMdl: undefined })]);
      expect(o.price).toBeNull();
      expect(o.orderLines[0]!.manualUnitPriceMdl).toBeNull();
      const unpriced = await fetchOrdersData(me, { search: String(o.orderNumber), noPriceOnly: true });
      expect(unpriced.orders.map((x) => x.id)).toContain(o.id);
      await prisma.order.update({ where: { id: o.id }, data: { status: "SENT_TO_WORKSHOP" } });
      await prisma.orderLine.updateMany({ where: { orderId: o.id }, data: { productionStatus: "WAITING" } });
      const done = () => setLineStatus(req("PATCH", { lineIds: [o.orderLines[0]!.id], status: "DONE" }), ctx(o.id));
      const refused = await done();
      expect([refused.status, ((await refused.json()) as { code?: string }).code]).toEqual([409, "price_required"]);
      await prisma.order.update({ where: { id: o.id }, data: { price: 30 } });
      expect((await done()).status).toBe(200);
    });
  });

  it("merge: the merged order holds the pieces of both and gives them all back", async () => {
    const b = await box(20);
    const phone = newPhone();
    const a = await create([goods(b, 3)], { phone });
    const c = await create([goods(b, 4)], { phone });
    const ids = [a.id, c.id];
    const preview = (await (await previewMerge(req("POST", { orderIds: ids }))).json()) as { orders: { id: string; fingerprint: string }[] };
    const res = await mergeOrders(
      req("POST", { keepId: a.id, orders: preview.orders.map((x) => ({ id: x.id, fingerprint: x.fingerprint })) }),
    );
    expect(res.status, JSON.stringify(await res.clone().json())).toBe(200);
    expect((await full(a.id)).orderLines).toHaveLength(2);
    expect(await stock(b)).toBe(13);
    await remove(a.id);
    expect(await stock(b)).toBe(20);
  });

  it("refused: no goods, consumables, archived goods, a file, no quantity", async () => {
    const b = await box(5);
    const film = await prisma.stockItem.create({
      data: {
        category: { connect: { code: "dtf_film" } },
        sku: `IT-FILM-${nanoid(6)}`,
        nameRu: "Плёнка",
        nameRo: "Film",
        nameEn: "Film",
        variants: { create: { sku: `IT-FILM-${nanoid(6)}`, stockQuantity: 50 } },
      },
      include: { variants: true },
    });
    made.push(film.variants[0]!.id);
    const refuse = async (line: object) => {
      const res = await createAdminOrder(req("POST", { phone: newPhone(), lines: [line] }));
      expect(res.status, JSON.stringify(await res.clone().json())).toBe(400);
    };
    await refuse({ productType: "stock_item", quantity: 1, files: [] });
    await refuse(goods(film.variants[0]!.id, 1));
    await refuse({ ...goods(b, 1), quantity: undefined });
    await refuse({ ...goods(b, 1), files: [{ fileName: "a.png", fileUrl: testUploadKey("a.png"), copies: 1, color: "color" }] });
    const o = await create([goods(b, 2)]);
    await prisma.stockVariant.update({ where: { id: b }, data: { isActive: false } });
    await refuse(goods(b, 1));
    // The order that has them already can still be edited.
    await edit(o, [goods(b, 3, { orderLineId: o.orderLines[0]!.id })]);
    expect(await stock(b)).toBe(2);
  });

  it("board: goods follow the printed line, alone they are a card of their own", async () => {
    const [b, m] = [await box(20), await mug(20)];
    const mixed = await create([mugLine(m, 2), goods(b, 3)], { price: 136 });
    const alone = await create([goods(b, 4)]);
    for (const o of [mixed, alone]) await prisma.order.update({ where: { id: o.id }, data: { status: "SENT_TO_WORKSHOP" } });
    await prisma.orderLine.updateMany({ where: { orderId: { in: [mixed.id, alone.id] } }, data: { productionStatus: "WAITING" } });
    const text = JSON.stringify(await fetchWorkshopBoardData(me, { search: alone.phone }));
    expect(text).toContain(alone.orderLines[0]!.id);
    expect(text).not.toMatch(SECRET);

    const done = await setLineStatus(req("PATCH", { lineIds: [mixed.orderLines[0]!.id], status: "DONE" }), ctx(mixed.id));
    expect(done.status, JSON.stringify(await done.clone().json())).toBe(200);
    const after = await full(mixed.id);
    expect(after.orderLines.map((l) => l.productionStatus)).toEqual(["DONE", "DONE"]);
    expect(after.status).toBe("WORKSHOP_READY");
  });

  describe("profit", () => {
    let settings: Awaited<ReturnType<typeof getOrCreateAccountingSettings>>;
    beforeAll(async () => {
      settings = await getOrCreateAccountingSettings();
      // Purchase costs with VAT, as before the cutover: the report takes them as they are.
      await prisma.accountingSettings.update({ where: { id: settings.id }, data: { purchaseCostsIncludeVat: true, vatCutoverAt: null } });
      invalidateAccountingSettings();
    });
    afterAll(async () => {
      const { purchaseCostsIncludeVat, vatCutoverAt } = settings;
      await prisma.accountingSettings.update({ where: { id: settings.id }, data: { purchaseCostsIncludeVat, vatCutoverAt } });
      invalidateAccountingSettings();
    });

    it.each([
      ["goods", () => box(50), 170],
      ["a box of «Упаковка»", () => windowBox(50), 238],
    ])("%s cost what they were bought for, nothing for printing", async (_name, make, expected) => {
      const o = await create([goods(await make(), 34)], { price: 408 });
      await prisma.order.update({ where: { id: o.id }, data: { status: "DELIVERED", isPaid: true, paidAt: new Date() } });
      const today = new Date().toISOString().slice(0, 10);
      const res = await profitReport(req("GET", undefined, `http://localhost/x?from=${today}&to=${today}`));
      expect(res.status).toBe(200);
      const report = (await res.json()) as Record<string, unknown>;
      const row = Object.values(report)
        .filter(Array.isArray)
        .flat()
        .find((r) => r && typeof r === "object" && (r.orderId === o.id || r.id === o.id || r.orderNumber === o.orderNumber)) as
        | Record<string, unknown>
        | undefined;
      expect(row, JSON.stringify(Object.keys(report))).toBeTruthy();
      expect(Number(row!.productPurchaseCosts ?? row!.productPurchaseCost)).toBe(expected);
      expect(row!.missingUnitCost ?? false).toBe(false);
    });
  });

  describe("dealer", () => {
    it("cannot order goods from stock", async () => {
      const b = await box(5);
      cookieJar.customer = dealer.token;
      const res = await createDealerOrder(req("POST", { lines: [goods(b, 1)] }));
      expect(res.status).toBe(400);
      expect(await stock(b)).toBe(5);
    });

    it("sees the goods named, with quantity and price, without cost or stock; an own edit keeps them", async () => {
      const [b, m] = [await box(50), await mug(50)];
      const o = await create([mugLine(m, 2), goods(b, 34, { stockItem: { variantId: b, comment: "staff note" } })], { phone: dealerPhone });
      await prisma.order.update({ where: { id: o.id }, data: { clientId: dealer.customerId } });
      cookieJar.customer = dealer.token;
      for (const res of [
        await cabinetOrders(req("GET", undefined, "http://localhost/api/cabinet/orders")),
        await cabinetOrder(req("GET"), ctx(o.id)),
        await cabinetEditSource(req("GET"), ctx(o.id)),
      ]) {
        const text = JSON.stringify(await res.json());
        expect(res.status, text).toBe(200);
        expect(text).toContain("Cutie simplă");
        expect(text).not.toMatch(SECRET);
        expect(text).not.toMatch(/staff note|IT-BOX/);
      }
      const view = (await (await cabinetOrder(req("GET"), ctx(o.id))).json()) as Record<string, unknown>;
      expect(JSON.stringify(view)).toContain('"linePriceMdl":408');

      // The dealer changes the mugs and even tries to change the goods: these stay as the studio set them.
      const edited = await putDealerOrder(
        req("PUT", {
          lines: [keepMug(o, 0, 3), { ...goods(b, 1), manualUnitPriceMdl: undefined, orderLineId: o.orderLines[1]!.id }],
        }),
        ctx(o.id),
      );
      expect(edited.status, JSON.stringify(await edited.clone().json())).toBe(200);
      const after = await full(o.id);
      expect(after.orderLines[1]!.stockItemData).toMatchObject({ quantity: 34, purchaseCost: 5, comment: "staff note" });
      expect(Number(after.orderLines[1]!.manualUnitPriceMdl)).toBe(12);
      expect([await stock(b), await stock(m)]).toEqual([16, 47]);

      const added = await putDealerOrder(req("PUT", { lines: [keepMug(after, 0, 3), goods(b, 1)] }), ctx(o.id));
      expect(added.status).toBe(400);
      expect(await stock(b)).toBe(16);
    });
  });

  it("the orders list and the edit form: no purchase cost in the list", async () => {
    const b = await box(9);
    const o = await create([goods(b, 2)]);
    const list = await fetchOrdersData(me, { search: String(o.orderNumber) });
    const row = JSON.stringify(list.orders.find((x) => x.id === o.id));
    expect(row).toContain("Коробка простая");
    expect(row).not.toMatch(/"purchaseCost":\d/);
    const form = await adminOrder(req("GET"), ctx(o.id));
    expect(form.status).toBe(200);
    expect(JSON.stringify(await form.json())).toContain("Коробка простая");
  });
});
