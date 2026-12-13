/**
 * Pillows = cover + insert on the unified stock: the «Состав» link and its
 * checks, an order takes / returns both parts (create, second side, edit,
 * delete, restore), a short insert waits and is filled by its receipt, a card
 * changed later never touches old orders, and a dealer's pillow without a
 * dealer price waits for the studio.
 *
 * Route handlers run in-process with real sessions against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const cookieJar = vi.hoisted(() => ({ customer: null as string | null, admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value =
        name === "customer_session" ? cookieJar.customer : name === "admin_session" ? cookieJar.admin : null;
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
import { DELETE as deleteCategoryItem, PATCH as patchItem } from "@/app/api/admin/stock/items/[id]/route";
import { GET as getComponents } from "@/app/api/admin/stock/components/route";
import { POST as createItem } from "@/app/api/admin/stock/items/route";
import { PATCH as patchVariant } from "@/app/api/admin/stock/variants/[id]/route";
import { POST as receiveVariant } from "@/app/api/admin/stock/variants/[id]/receive/route";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { DELETE as deleteOrder } from "@/app/api/orders/[id]/route";
import { POST as restoreOrder } from "@/app/api/orders/[id]/restore/route";
import { PATCH as patchLineStatus } from "@/app/api/orders/[id]/lines/status/route";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { resolveAdminOrderLineProducts } from "@/lib/adminOrderCreateHelpers";
import type { AdminOrderLineInput } from "@/lib/validations";
import { PUT as putShopListing } from "@/app/api/admin/stock/items/[id]/shop-listing/route";
import { loadShopCatalog } from "@/lib/storefront/catalog";
import { EMPTY_SHOP_LISTING } from "@/lib/storefront/shopListing";
import { checkShopStock } from "@/lib/shop/checkout";
import { loadSublimationCatalog } from "@/lib/sublimation/sublimationCatalog";
import type { SublimationLineData } from "@/lib/sublimation/types";

function req(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const stamp = `${Date.now()}`.slice(-7);
const phone = `+3738${stamp}2`;

describe.skipIf(!isLocalDb)("integration: pillows (cover + insert)", () => {
  let insertsCategoryId: string;
  let coverId: string;
  let coverItemId: string;
  let secondCoverId: string;
  let insertId: string;
  let insertItemId: string;
  let staffId: string;
  let staffToken: string;
  let dealerCustomerId: string;
  let dealerUserId: string;
  let dealerToken: string;
  const orderIds: string[] = [];

  const stock = async (id: string): Promise<number> =>
    Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id } })).stockQuantity);
  const setStock = (id: string, quantity: number) =>
    prisma.stockVariant.update({ where: { id }, data: { stockQuantity: quantity } });
  const both = async (): Promise<[number, number]> => [await stock(coverId), await stock(insertId)];

  async function newItem(categoryId: string, sku: string, variant: Record<string, unknown>, attributes = {}) {
    const res = await createItem(
      req("/api/admin/stock/items", "POST", {
        categoryId,
        sku,
        nameRo: sku,
        nameRu: sku,
        nameEn: sku,
        attributes,
        variants: [{ sku, ...variant }],
      }),
    );
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(201);
    return body.item as { id: string; variants: { id: string; componentVariantId: string | null }[] };
  }

  const file = (paperType: string, copies: number) => ({
    fileName: `${paperType.replace(":", "-")}.png`,
    fileUrl: `uploads/1700000000000-itTestK0-${paperType.replace(":", "-")}.png`,
    copies,
    color: "color" as const,
    paperType,
  });
  /** Runs `fn` with the cover's dealer prices set, then clears them. */
  async function withDealerPrices<T>(dealerPrice: number | null, secondSideDealerPrice: number | null, fn: () => Promise<T>): Promise<T> {
    await prisma.stockVariant.update({ where: { id: coverId }, data: { dealerPrice, secondSideDealerPrice } });
    try {
      return await fn();
    } finally {
      await prisma.stockVariant.update({ where: { id: coverId }, data: { dealerPrice: null, secondSideDealerPrice: null } });
    }
  }
  const held = async (orderId: string): Promise<[number, number]> => {
    const sum = async (variantId: string) =>
      -Number((await prisma.stockMovement.aggregate({ where: { orderId, variantId }, _sum: { delta: true } }))._sum.delta ?? 0);
    return [await sum(coverId), await sum(insertId)];
  };
  const pillowLine = (quantity: number, sides: 1 | 2 = 1, variantId = coverId) => ({
    productType: "sublimation_print",
    sublimation: { variantId, quantity, ...(sides === 2 ? { sides } : {}) },
    files:
      sides === 2
        ? [file("sublimation:front", quantity), file("sublimation:back", quantity)]
        : [file("sublimation", quantity)],
  });

  async function order(lines: unknown[]): Promise<{ id: string; lineIds: string[] }> {
    const res = await createAdminOrder(req("/api/admin/orders", "POST", { phone, lines }));
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(201);
    orderIds.push(body.id);
    return { id: body.id, lineIds: await lineIds(body.id) };
  }
  const lineIds = async (orderId: string): Promise<string[]> =>
    (await prisma.orderLine.findMany({ where: { orderId }, orderBy: { sortOrder: "asc" } })).map((l) => l.id);
  const lineData = async (orderId: string): Promise<SublimationLineData> =>
    (await prisma.orderLine.findFirstOrThrow({ where: { orderId }, orderBy: { sortOrder: "asc" } }))
      .sublimationLineData as unknown as SublimationLineData;
  const waiting = async (orderId: string) => {
    const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    const meta = o.procurementMeta as unknown;
    return { needs: o.needsProcurement, entries: (meta == null ? [] : Array.isArray(meta) ? meta : [meta]) as Record<string, unknown>[] };
  };
  async function edit(orderId: string, lines: unknown[]): Promise<void> {
    const res = await patchAdminOrder(req(`/api/admin/orders/${orderId}`, "PATCH", { phone, lines }), ctx(orderId));
    expect(res.status, await res.clone().text()).toBe(200);
  }
  async function receive(variantId: string, quantity: number): Promise<void> {
    const res = await receiveVariant(
      req(`/api/admin/stock/variants/${variantId}/receive`, "POST", {
        quantity,
        totalCostMdl: quantity * 40,
        purchasedAt: "2026-12-13",
      }),
      ctx(variantId),
    );
    expect(res.status, await res.clone().text()).toBe(201);
  }
  async function refuse(variantId: string, body: Record<string, unknown>): Promise<string> {
    const res = await patchVariant(req(`/api/admin/stock/variants/${variantId}`, "PATCH", body), ctx(variantId));
    expect(res.status).toBe(400);
    return ((await res.json()) as { error: string }).error;
  }

  beforeAll(async () => {
    const staff = await prisma.user.create({
      data: { name: `it-pillow-${stamp}@anvi.test`, role: "superadmin", password: hashPassword("x") },
    });
    staffId = staff.id;
    staffToken = await createSession(staff.id);
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3739${stamp}3`, personName: `IT pillow ${stamp}`, isDealer: true },
    });
    dealerCustomerId = customer.id;
    const dealer = await prisma.user.create({
      data: {
        name: `it-pillow-dealer-${stamp}@anvi.test`,
        role: "customer",
        password: hashPassword("x"),
        studioCustomerId: customer.id,
      },
    });
    dealerUserId = dealer.id;
    dealerToken = await createSession(dealer.id);

    cookieJar.admin = staffToken;
    const pillows = await prisma.stockCategory.findUniqueOrThrow({ where: { code: "pillows" } });
    const inserts = await prisma.stockCategory.create({
      data: {
        code: `it_inserts_${stamp}`,
        kind: "material",
        unit: "pcs",
        nameRo: "IT inserts",
        nameRu: "IT inserts",
        nameEn: "IT inserts",
      },
    });
    insertsCategoryId = inserts.id;
    const insert = await newItem(inserts.id, `IT-INSERT-${stamp}`, { purchaseCost: 35 });
    insertItemId = insert.id;
    insertId = insert.variants[0]!.id;
    const cover = await newItem(
      pillows.id,
      `IT-COVER-${stamp}`,
      { sellPrice: 280, purchaseCost: 50, secondSidePrice: 50, componentVariantId: insertId, componentQuantity: 1 },
      { printWidthCm: 27, printHeightCm: 27 },
    );
    coverItemId = cover.id;
    coverId = cover.variants[0]!.id;
    expect(cover.variants[0]!.componentVariantId).toBe(insertId);
    const second = await newItem(pillows.id, `IT-COVER2-${stamp}`, { sellPrice: 380, componentVariantId: insertId });
    secondCoverId = second.variants[0]!.id;
  });

  beforeEach(async () => {
    cookieJar.admin = staffToken;
    cookieJar.customer = null;
    await setStock(coverId, 10);
    await setStock(insertId, 10);
    await setStock(secondCoverId, 10);
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { OR: [{ id: { in: orderIds } }, { clientId: dealerCustomerId }] } });
    await prisma.stockItem.deleteMany({ where: { sku: { in: [`IT-COVER-${stamp}`, `IT-COVER2-${stamp}`] } } });
    await prisma.stockItem.deleteMany({ where: { id: insertItemId } });
    await prisma.stockCategory.deleteMany({ where: { id: insertsCategoryId } });
    await prisma.user.deleteMany({ where: { id: { in: [dealerUserId, staffId] } } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealerCustomerId } });
    await prisma.$disconnect();
  });

  it("link checks: itself, nested, printable component, insert in use", async () => {
    expect(await refuse(coverId, { componentVariantId: coverId })).toBe("component_self");
    expect(await refuse(insertId, { componentVariantId: coverId })).toBe("component_nested");
    const keychain = await prisma.stockVariant.findFirstOrThrow({
      where: { item: { category: { code: "keychains" } }, componentVariantId: null },
    });
    expect(await refuse(coverId, { componentVariantId: keychain.id })).toBe("component_not_allowed");
    const mug = await prisma.stockCategory.findUniqueOrThrow({ where: { code: "mugs" } });
    const asMug = await createItem(
      req("/api/admin/stock/items", "POST", {
        categoryId: mug.id,
        sku: `IT-MUG-${stamp}`,
        nameRo: "x",
        nameRu: "x",
        nameEn: "x",
        variants: [{ sku: `IT-MUG-${stamp}`, componentVariantId: insertId }],
      }),
    );
    expect([asMug.status, (await asMug.json()).error]).toEqual([400, "component_owner_not_supported"]);

    const del = await deleteCategoryItem(req(`/api/admin/stock/items/${insertItemId}`, "DELETE"), ctx(insertItemId));
    expect([del.status, (await del.json()).error]).toEqual([409, "used_as_component"]);
    for (const [id, printMethods] of [[coverItemId, ["uv"]], [insertItemId, ["uv"]]] as const) {
      const res = await patchItem(req(`/api/admin/stock/items/${id}`, "PATCH", { printMethods }), ctx(id));
      expect([res.status, (await res.json()).error]).toEqual([409, "component_link_conflict"]);
    }

    const { options } = (await (await getComponents()).json()) as { options: { id: string }[] };
    const ids = options.map((o) => o.id);
    expect(ids).toContain(insertId);
    expect(ids).not.toContain(coverId);
  });

  it("the wizard offers the pillow with the stock of both parts, never the insert", async () => {
    await setStock(insertId, 4);
    const { items } = await loadSublimationCatalog();
    expect(items.find((i) => i.id === coverId)).toMatchObject({ stockQuantity: 4, unitCostMdl: 85, secondSidePriceMdl: 50 });
    expect(items.some((i) => i.id === insertId)).toBe(false);
    // Site stock check (SHOP_STOCK_CHECK): the insert runs out first.
    const site = (quantity: number) => checkShopStock([{ kind: "sublimation", variantId: coverId, quantity }]);
    expect(await site(4)).toBeNull();
    expect(await site(5)).toEqual({ index: 0, available: 4 });
  });

  it("create → edit to two sides and another quantity → delete → restore moves both parts", async () => {
    const o = await order([pillowLine(3)]);
    expect(await both()).toEqual([7, 7]);
    let d = await lineData(o.id);
    expect(d.pricing.totalSellPriceMdl).toBe(840);
    expect(d.costs.unitItemCostMdl).toBe(85);
    expect(await waiting(o.id)).toEqual({ needs: false, entries: [] });

    await edit(o.id, [{ orderLineId: o.lineIds[0], ...pillowLine(2, 2) }]);
    expect(await both()).toEqual([8, 8]);
    d = await lineData(o.id);
    expect(d).toMatchObject({ sides: 2, pricing: { unitPriceMdl: 330, totalSellPriceMdl: 660 } });
    const files = await prisma.file.findMany({ where: { orderId: o.id } });
    expect(files.map((f) => f.paperType).sort()).toEqual(["sublimation:back", "sublimation:front"]);

    expect((await deleteOrder(req(`/api/orders/${o.id}`, "DELETE"), ctx(o.id))).status).toBe(200);
    expect(await both()).toEqual([10, 10]);
    expect((await restoreOrder(req(`/api/orders/${o.id}/restore`, "POST"), ctx(o.id))).status).toBe(200);
    expect(await both()).toEqual([8, 8]);
  });

  it("a card changed later does not touch the order: the same insert comes back", async () => {
    const o = await order([pillowLine(2)]);
    const res = await patchVariant(
      req(`/api/admin/stock/variants/${coverId}`, "PATCH", { componentVariantId: null }),
      ctx(coverId),
    );
    expect(res.status).toBe(200);
    try {
      await deleteOrder(req(`/api/orders/${o.id}`, "DELETE"), ctx(o.id));
      expect(await both()).toEqual([10, 10]);
      await restoreOrder(req(`/api/orders/${o.id}/restore`, "POST"), ctx(o.id));
      expect(await both()).toEqual([8, 8]);
      await deleteOrder(req(`/api/orders/${o.id}`, "DELETE"), ctx(o.id));
      expect(await both()).toEqual([10, 10]);
    } finally {
      await prisma.stockVariant.update({ where: { id: coverId }, data: { componentVariantId: insertId } });
    }
  });

  it("two covers share an insert: the order returns exactly what it took", async () => {
    const o = await order([pillowLine(2), pillowLine(3, 1, secondCoverId)]);
    expect([await stock(coverId), await stock(secondCoverId), await stock(insertId)]).toEqual([8, 7, 5]);
    await edit(o.id, [{ orderLineId: o.lineIds[1], ...pillowLine(1, 1, secondCoverId) }]);
    expect([await stock(coverId), await stock(secondCoverId), await stock(insertId)]).toEqual([10, 9, 9]);
  });

  it("short insert: the cover is taken, the insert waits and is filled by its receipt, oldest order first", async () => {
    await setStock(insertId, 1);
    const first = await order([pillowLine(3)]);
    const second = await order([pillowLine(2)]);
    expect(await both()).toEqual([5, 1]);
    const w = await waiting(first.id);
    expect(w.needs).toBe(true);
    expect(w.entries).toEqual([
      expect.objectContaining({
        kind: "stock_variant",
        variantId: insertId,
        requestedQty: 3,
        stockAtOrder: 1,
        orderLineId: first.lineIds[0],
        label: `IT-INSERT-${stamp} (к «IT-COVER-${stamp}»)`,
      }),
    ]);

    // 1 + 1 = 2: not enough for the older order, the newer one does not jump the queue.
    await receive(insertId, 1);
    expect(await stock(insertId)).toBe(2);
    expect((await waiting(second.id)).needs).toBe(true);
    // 2 + 2 = 4: the older order takes 3, the newer one keeps waiting.
    await receive(insertId, 2);
    expect(await stock(insertId)).toBe(1);
    expect(await waiting(first.id)).toEqual({ needs: false, entries: [] });
    expect((await waiting(second.id)).needs).toBe(true);

    // Deleting them gives back 3 inserts and 5 covers, nothing for the order that still waited.
    await deleteOrder(req(`/api/orders/${first.id}`, "DELETE"), ctx(first.id));
    await deleteOrder(req(`/api/orders/${second.id}`, "DELETE"), ctx(second.id));
    expect(await both()).toEqual([10, 4]);
  });

  it("short cover: the receipt of the cover fills it too, the part that is still short stays listed", async () => {
    await setStock(coverId, 0);
    await setStock(insertId, 0);
    const o = await order([pillowLine(2)]);
    expect((await waiting(o.id)).entries.map((e) => e.variantId)).toEqual([coverId, insertId]);
    await receive(coverId, 5);
    expect(await both()).toEqual([3, 0]);
    expect((await waiting(o.id)).entries.map((e) => e.variantId)).toEqual([insertId]);
    await receive(insertId, 2);
    expect(await both()).toEqual([3, 0]);
    expect((await waiting(o.id)).needs).toBe(false);
  });

  it("cover and insert received at the same moment: both are taken once, nothing is taken on the next receipts", async () => {
    for (let round = 0; round < 8; round += 1) {
      await setStock(coverId, 0);
      await setStock(insertId, 0);
      const a = await order([pillowLine(2)]);
      const b = await order([pillowLine(1)]);
      await Promise.all([receive(coverId, 10), receive(insertId, 10)]);
      expect(await waiting(a.id)).toEqual({ needs: false, entries: [] });
      expect(await waiting(b.id)).toEqual({ needs: false, entries: [] });
      await Promise.all([receive(insertId, 1), receive(coverId, 1)]);
      expect([await held(a.id), await held(b.id)]).toEqual([[2, 2], [1, 1]]);
      expect(await both()).toEqual([8, 8]);
    }
  });

  it("a procurement entry left behind by mistake never takes the stock twice", async () => {
    await setStock(insertId, 0);
    const o = await order([pillowLine(2)]);
    const { procurementMeta } = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
    await receive(insertId, 5);
    await prisma.order.update({ where: { id: o.id }, data: { needsProcurement: true, procurementMeta: procurementMeta! } });
    await receive(insertId, 5);
    expect(await held(o.id)).toEqual([2, 2]);
    expect((await waiting(o.id)).needs).toBe(false);
  });

  it("two staff saves of one order side by side, with a receipt in between: the order holds what its lines say", async () => {
    for (let round = 0; round < 5; round += 1) {
      await setStock(coverId, 20);
      await setStock(insertId, 1);
      const o = await order([pillowLine(2)]);
      const save = (quantity: number) =>
        patchAdminOrder(
          req(`/api/admin/orders/${o.id}`, "PATCH", { phone, lines: [{ orderLineId: o.lineIds[0], ...pillowLine(quantity) }] }),
          ctx(o.id),
        );
      const [x, y] = await Promise.all([save(3), save(4), receive(insertId, 20)]);
      expect([x.status, y.status]).toEqual([200, 200]);
      const { quantity } = await lineData(o.id);
      const { needs, entries } = await waiting(o.id);
      const [cover, insert] = await held(o.id);
      expect(cover).toBe(quantity);
      expect(insert).toBe(needs ? 0 : quantity);
      expect(entries).toHaveLength(needs ? 1 : 0);
    }
  });

  it("anvi.md counts finished pillows: no insert → out of stock, not «in stock» by the cover", async () => {
    vi.stubEnv("SHOP_STOCK_CHECK", "1");
    await prisma.stockItem.update({ where: { id: coverItemId }, data: { imageUrl: "catalog/stock/it-pillow.png" } });
    const listed = await putShopListing(
      req(`/api/admin/stock/items/${coverItemId}/shop-listing`, "PUT", {
        ...EMPTY_SHOP_LISTING,
        visible: true,
        category: "cadouri",
        slug: `perna-it-${stamp}`,
        name: { ro: "Pernă IT", ru: "Подушка IT", en: "" },
        optionLabel: { ro: "Albă", ru: "Белая", en: "" },
      }),
      ctx(coverItemId),
    );
    expect(listed.status, await listed.clone().text()).toBe(200);
    try {
      const onSite = async () => {
        const { products } = await loadShopCatalog("ru");
        const product = products.find((p) => p.slug === `perna-it-${stamp}`) as unknown as { variants: { stock: number; madeToOrder?: boolean }[] };
        return product.variants[0]!;
      };
      await setStock(insertId, 3);
      expect(await onSite()).toMatchObject({ stock: 3 });
      await setStock(insertId, 0);
      expect(await onSite()).toMatchObject({ stock: 0, madeToOrder: true });
    } finally {
      vi.unstubAllEnvs();
      await prisma.$executeRaw`UPDATE stock_items SET shop_listing = NULL WHERE id = ${coverItemId}`;
    }
  });

  it("a back file on a one-sided line is refused (create, edit by file id, cabinet); a missing back file is allowed", async () => {
    const bad = { ...pillowLine(1), files: [file("sublimation:front", 1), file("sublimation:back", 1)] };
    const create = await createAdminOrder(req("/api/admin/orders", "POST", { phone, lines: [bad] }));
    expect([create.status, (await create.json()).error]).toEqual([400, "subl_back_file_one_side"]);
    cookieJar.customer = dealerToken;
    const cabinet = await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [bad] }));
    cookieJar.customer = null;
    expect([cabinet.status, (await cabinet.json()).error]).toEqual([400, "subl_back_file_one_side"]);

    const o = await order([pillowLine(1, 2)]);
    const files = await prisma.file.findMany({ where: { orderId: o.id } });
    const res = await patchAdminOrder(
      req(`/api/admin/orders/${o.id}`, "PATCH", {
        phone,
        lines: [{ orderLineId: o.lineIds[0], ...pillowLine(1), files: files.map((f) => ({ fileId: f.id })) }],
      }),
      ctx(o.id),
    );
    expect([res.status, (await res.json()).error]).toEqual([400, "subl_back_file_one_side"]);
    expect((await lineData(o.id)).sides).toBe(2);
    await order([{ ...pillowLine(1, 2), files: [file("sublimation:front", 1)] }]);
  });

  describe("staff edit of a dealer order that leaves a pillow without a dealer price", () => {
    /** 2 satin pillows (200 each) + 1 keychain-like item at 100 = 500, ordered by the dealer. */
    async function dealerOrder(withOther: boolean): Promise<{ id: string; lines: string[] }> {
      cookieJar.customer = dealerToken;
      const res = await createCabinetOrder(
        req("/api/cabinet/orders", "POST", { lines: [pillowLine(2), ...(withOther ? [pillowLine(1, 1, otherId)] : [])] }),
      );
      cookieJar.customer = null;
      const body = (await res.json()) as { id: string; price: number | null };
      expect(body.price).toBe(withOther ? 500 : 400);
      return { id: body.id, lines: await lineIds(body.id) };
    }
    async function save(o: { id: string; lines: string[] }, body: Record<string, unknown>, sides: 1 | 2 = 2, manual?: number) {
      const res = await patchAdminOrder(
        req(`/api/admin/orders/${o.id}`, "PATCH", {
          phone,
          clientId: dealerCustomerId,
          lines: [
            {
              orderLineId: o.lines[0],
              customerType: "dealer",
              ...pillowLine(2, sides),
              ...(manual != null ? { manualLineTotalMdl: manual } : {}),
            },
            ...(o.lines[1] ? [{ orderLineId: o.lines[1], customerType: "dealer", ...pillowLine(1, 1, otherId) }] : []),
          ],
          ...body,
        }),
        ctx(o.id),
      );
      expect(res.status, await res.clone().text()).toBe(200);
      const { price } = await prisma.order.findUniqueOrThrow({ where: { id: o.id } });
      return price == null ? null : Number(price);
    }
    const printStatus = async (o: { id: string; lines: string[] }) =>
      (
        await patchLineStatus(
          req(`/api/orders/${o.id}/lines/status`, "PATCH", { lineIds: o.lines, status: "PRINTING" }),
          ctx(o.id),
        )
      ).status;

    let otherId: string;
    let otherItemId: string;
    beforeAll(async () => {
      cookieJar.admin = staffToken;
      const pillows = await prisma.stockCategory.findUniqueOrThrow({ where: { code: "pillows" } });
      const other = await newItem(pillows.id, `IT-OTHER-${stamp}`, { sellPrice: 100 });
      otherItemId = other.id;
      otherId = other.variants[0]!.id;
    });
    afterAll(async () => {
      await prisma.order.deleteMany({ where: { clientId: dealerCustomerId } });
      await prisma.stockItem.deleteMany({ where: { id: otherItemId } });
    });

    it("the price goes empty and printing is refused: old price, partial sum or no price in the request", () =>
      withDealerPrices(200, null, async () => {
        for (const [withOther, body] of [
          [true, { price: 500 }],
          [true, { price: 100 }],
          [true, {}],
          [false, { price: 400 }],
          [true, { price: 500, priceTyped: false }],
        ] as const) {
          const o = await dealerOrder(withOther);
          expect(await save(o, body), JSON.stringify(body)).toBeNull();
          expect(await printStatus(o)).toBe(409);
        }
      }));

    it("a price the staff typed survives: in this edit, earlier, or as a manual line price", () =>
      withDealerPrices(200, null, async () => {
        let o = await dealerOrder(true);
        expect(await save(o, { price: 500, priceTyped: true })).toBe(500);
        o = await dealerOrder(true);
        expect(await save(o, { price: 650 })).toBe(650);
        expect(await printStatus(o)).toBe(200);
        o = await dealerOrder(true);
        await prisma.order.update({ where: { id: o.id }, data: { price: 470 } });
        expect(await save(o, { price: 470 })).toBe(470);
        o = await dealerOrder(true);
        expect(await save(o, { price: 560 }, 2, 460)).toBe(560);
        // The manual line price with an untouched order price: every line is priced, nothing is cleared.
        o = await dealerOrder(true);
        expect(await save(o, { price: 500 }, 2, 460)).toBe(500);
      }));

    it("an edit that keeps every line priced leaves the price as it was sent", () =>
      withDealerPrices(200, 30, async () => {
        const o = await dealerOrder(true);
        expect(await save(o, { price: 560 })).toBe(560);
        expect(await save(o, { price: 560 }, 1)).toBe(560);
      }));
  });

  it("other sublimation items: no component, the same procurement entry, no automatic backlog (as before)", async () => {
    const pillows = await prisma.stockCategory.findUniqueOrThrow({ where: { code: "pillows" } });
    const plain = await newItem(pillows.id, `IT-PLAIN-${stamp}`, { sellPrice: 100 });
    const plainId = plain.variants[0]!.id;
    try {
      const o = await order([pillowLine(2, 1, plainId)]);
      expect((await waiting(o.id)).entries[0]).not.toHaveProperty("orderLineId");
      await receive(plainId, 5);
      expect(await stock(plainId)).toBe(5);
      expect((await waiting(o.id)).needs).toBe(true);
      // Two sides are not offered on this card.
      const two = await createAdminOrder(req("/api/admin/orders", "POST", { phone, lines: [pillowLine(1, 2, plainId)] }));
      expect([two.status, (await two.json()).error]).toEqual([400, "subl_second_side_not_offered"]);
    } finally {
      await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
      await prisma.stockItem.delete({ where: { id: plain.id } });
    }
  });

  it("inside a «Набор» a pillow is one-sided (the set price has no surcharge) and still carries its insert", async () => {
    const line = { ...pillowLine(2, 2), files: [file("sublimation", 2)], customerType: "dealer", set: {} } as unknown as AdminOrderLineInput;
    const { sublimationExtras } = await resolveAdminOrderLineProducts(line);
    expect(sublimationExtras!.sublimationLineData).not.toHaveProperty("sides");
    expect(sublimationExtras!.sublimationLineData.item?.component?.variantId).toBe(insertId);
  });

  it("dealer without a dealer price: the order waits for the studio and cannot print; with prices it is priced", async () => {
    const asDealer = async (sides: 1 | 2) => {
      cookieJar.customer = dealerToken;
      const res = await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [pillowLine(2, sides)] }));
      const body = (await res.json()) as { id: string; price: number | null };
      cookieJar.customer = null;
      expect(res.status, JSON.stringify(body)).toBe(201);
      return body;
    };
    const unpriced = await asDealer(1);
    expect(unpriced.price).toBeNull();
    expect((await lineData(unpriced.id)).pricing.priceNotSet).toBe(true);
    expect(await both()).toEqual([8, 8]);
    const print = await patchLineStatus(
      req(`/api/orders/${unpriced.id}/lines/status`, "PATCH", {
        lineIds: await lineIds(unpriced.id),
        status: "PRINTING",
      }),
      ctx(unpriced.id),
    );
    expect(print.status).toBe(409);

    await prisma.stockVariant.update({ where: { id: coverId }, data: { dealerPrice: 200 } });
    expect((await asDealer(1)).price).toBe(400);
    // Second side without a dealer surcharge: not sold for the one-sided price.
    expect((await asDealer(2)).price).toBeNull();
    await prisma.stockVariant.update({ where: { id: coverId }, data: { secondSideDealerPrice: 30 } });
    expect((await asDealer(2)).price).toBe(460);
    await prisma.stockVariant.update({ where: { id: coverId }, data: { dealerPrice: null, secondSideDealerPrice: null } });
  });
});
