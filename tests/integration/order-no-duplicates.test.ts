/**
 * `submitId` of POST /api/orders: the answer got lost and the customer sends
 * the order again → still one order, its stock written off once.
 * Needs a running app + DB (TEST_BASE_URL / PLAYWRIGHT_BASE_URL).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { PEN_ATTRIBUTE_DEFAULTS } from "@/lib/pen/penVariant";
import { createPenCatalogItem } from "@/lib/pen/penCatalogWrite";
import { baseUrl, login, TEST_ADMIN } from "./helpers";
import { cleanupTestMugs, createTestMug } from "./mugSeed";
import { createTestNotebook } from "./notebookSeed";

const shouldRun = Boolean(process.env.TEST_BASE_URL ?? process.env.PLAYWRIGHT_BASE_URL);
const STAMP = Date.now().toString().slice(-7);
const PHONE = `+3736${STAMP}1`;
const THERMOS_SKU = "VR-TERMOS-TEMP";

const layout = { templateId: "text_only", text: "Test", fontFamily: "Roboto", textColor: "#000000", backgroundColor: "transparent", photoUrls: [], photoSettings: [] };
/** A new key every time, as a repeated upload gives. */
let upload = 0;
const key = () => `uploads/${1_700_000_000_000 + ++upload}-itTestK0-a.png`;
const file = (copies = 2) => ({ fileName: "a.png", fileUrl: key(), copies, color: "color" });

type Json = Record<string, unknown>;
type Answer = { id: string; orderNumber: number; publicToken: string };

describe.skipIf(!shouldRun)("integration: one order per submission", () => {
  const variants: string[] = [];
  const stockOf = async (id: string) => Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id } })).stockQuantity);
  let mug: string, notebook: string, pen: string, thermos: string;
  let thermosItem: string | null = null;
  let thermosCategory: string | null = null;
  let thermosStock = 0;
  const people: { clientId: string; userId: string; cookie: string }[] = [];
  const made = new Set<string>();

  beforeAll(async () => {
    mug = (await createTestMug(50, { sellPrice: 100 })).id;
    notebook = (await createTestNotebook(50)).id;
    pen = (
      await prisma.$transaction((tx) =>
        createPenCatalogItem(tx, { sku: `IT-ND-PEN-${STAMP}`, nameRo: "IT", nameRu: "IT", nameEn: "IT", stockQuantity: 50, sellPrice: 15, dealerPrice: 12, purchaseCost: null, imageUrl: null, ...PEN_ATTRIBUTE_DEFAULTS, isActive: true, sortOrder: 0, internalNotes: null }, null),
      )
    ).id;
    variants.push(mug, notebook, pen);
    if (!(await prisma.stockItem.findUnique({ where: { sku: THERMOS_SKU } }))) {
      let category = await prisma.stockCategory.findUnique({ where: { code: "thermoses" } });
      if (!category) {
        category = await prisma.stockCategory.create({ data: { code: "thermoses", kind: "product", nameRu: "Термосы", nameRo: "Termosuri", nameEn: "Thermoses", unit: "pcs", sortOrder: 4, printMethods: ["uv"] } });
        thermosCategory = category.id;
      }
      const item = await prisma.stockItem.create({
        data: {
          categoryId: category.id,
          sku: THERMOS_SKU,
          nameRu: "Термос",
          nameRo: "Termos",
          nameEn: "Thermos",
          attributes: { printWidthCm: 17, printHeightCm: 2.5, uvWhiteLayers: 1, printSizeEditable: true },
          variants: { create: { sku: `${THERMOS_SKU}-WHITE`, options: { color: "белый", colorHex: "#ffffff" }, sellPrice: 220, dealerPrice: 170, stockQuantity: 10 } },
        },
      });
      thermosItem = item.id;
    }
    thermos = (await prisma.stockVariant.findUniqueOrThrow({ where: { sku: `${THERMOS_SKU}-WHITE` } })).id;
    thermosStock = await stockOf(thermos);
    await prisma.stockVariant.update({ where: { id: thermos }, data: { stockQuantity: 50 } });
    for (const [i, isDealer] of [false, true, false].entries()) {
      const client = await prisma.studioCustomer.create({ data: { kind: "INDIVIDUAL", phone: `+3737${STAMP}${i}`, personName: `IT no-dup ${i}`, isDealer } });
      const user = await prisma.user.create({ data: { name: `it-nodup-${i}-${STAMP}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: client.id } });
      people.push({ clientId: client.id, userId: user.id, cookie: `customer_session=${await createSession(user.id)}` });
    }
  });

  afterAll(async () => {
    const ids = [...made];
    await prisma.stockMovement.deleteMany({ where: { orderId: { in: ids } } });
    await prisma.order.deleteMany({ where: { id: { in: ids } } });
    await cleanupTestMugs(variants);
    if (thermosItem) await prisma.stockItem.deleteMany({ where: { id: thermosItem } });
    else await prisma.stockVariant.update({ where: { id: thermos }, data: { stockQuantity: thermosStock } });
    if (thermosCategory) await prisma.stockCategory.deleteMany({ where: { id: thermosCategory, items: { none: {} } } });
    await prisma.user.deleteMany({ where: { id: { in: people.map((p) => p.userId) } } });
    await prisma.studioCustomer.deleteMany({ where: { id: { in: people.map((p) => p.clientId) } } });
    await prisma.$disconnect();
  });

  let ip = 0;
  /** Each call from its own address: the limiter counts orders per IP. */
  async function post(body: Json, cookie?: string): Promise<{ status: number; json: Answer & Json }> {
    const res = await fetch(`${baseUrl()}/api/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": `198.51.${100 + (++ip >> 8)}.${ip & 255}`, ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as Answer & Json;
    if (json.id) made.add(json.id);
    return { status: res.status, json };
  }
  const traces = async (id: string) => ({
    logs: await prisma.orderLog.count({ where: { orderId: id, action: "order_created" } }),
    files: await prisma.file.count({ where: { orderId: id } }),
    lines: await prisma.orderLine.count({ where: { orderId: id } }),
  });

  const bodies = (): [string, () => Json, (() => string) | null, number][] => [
    ["paper", () => ({ phone: PHONE, files: [{ ...file(3), color: "bw", paperType: "A4" }, { ...file(1), color: "bw", paperType: "A4" }] }), null, 0],
    ["mug", () => ({ phone: PHONE, productType: "mug", mugProductId: mug, mugLayoutData: layout, files: [file()] }), () => mug, 2],
    ["notebook", () => ({ phone: PHONE, productType: "notebook", notebookProductId: notebook, notebookLayoutData: layout, files: [file()] }), () => notebook, 2],
    ["pen", () => ({ phone: PHONE, productType: "pen", penProductId: pen, penLayoutData: layout, files: [file()] }), () => pen, 2],
    ["thermos", () => ({ phone: PHONE, productType: "thermos", thermosVariantId: thermos, quantity: 2, file: { fileName: "a.png", fileUrl: key() } }), () => thermos, 2],
  ];

  it("guest, every product: sent again with new upload keys → the first order, stock written off once", async () => {
    for (const [what, body, variant, taken] of bodies()) {
      const submitId = randomUUID();
      const before = variant ? await stockOf(variant()) : 0;
      const first = await post({ ...body(), submitId });
      expect(first.status, `${what} ${JSON.stringify(first.json)}`).toBe(201);
      const after = await traces(first.json.id);
      const again = await post({ ...body(), submitId: submitId.toUpperCase() });
      expect(again, what).toEqual(first);
      expect(Object.keys(again.json).sort(), what).toEqual(["id", "orderNumber", "publicToken"]);
      expect(await traces(first.json.id), what).toEqual(after);
      expect(after.logs, what).toBe(1);
      if (variant) expect(await stockOf(variant()), what).toBe(before - taken);
      // The link of the answer works.
      expect(((await (await fetch(`${baseUrl()}/api/track/${first.json.publicToken}`)).json()) as Json).orderNumber, what).toBe(first.json.orderNumber);
      // A change is a new order with its own id.
      const changed = await post({ ...body(), submitId: randomUUID() });
      expect(changed.status, what).toBe(201);
      expect(changed.json.orderNumber, what).not.toBe(first.json.orderNumber);
    }
  });

  it("at the same moment: one order, one write-off, the same answer to all", async () => {
    for (const [what, body, variant, taken] of bodies()) {
      const submitId = randomUUID();
      const before = variant ? await stockOf(variant()) : 0;
      const all = await Promise.all(Array.from({ length: 6 }, () => post({ ...body(), submitId })));
      for (const r of all) expect(r, what).toEqual(all[0]);
      expect(all[0]!.status, `${what} ${JSON.stringify(all[0]!.json)}`).toBe(201);
      expect((await traces(all[0]!.json.id)).logs, what).toBe(1);
      if (variant) {
        expect(await stockOf(variant()), what).toBe(before - taken);
        expect(await prisma.stockMovement.count({ where: { orderId: all[0]!.json.id, variantId: variant() } }), what).toBe(1);
      }
    }
    // Nothing is left of the refused ones.
    expect(await prisma.stockMovement.count({ where: { variantId: mug, orderId: null, orderNumber: { not: null } } })).toBe(0);
  });

  it("cabinet, client and dealer: several positions and the product pages", async () => {
    for (const [i, who] of people.slice(0, 2).entries()) {
      const multi = () => ({
        lines: [
          { productType: "paper_print", files: [{ ...file(1), paperType: "A4" }] },
          { productType: "mug", mugProductId: mug, mugLayoutData: layout, files: [file()] },
          { productType: "pen", penProductId: pen, penLayoutData: layout, files: [file()] },
        ],
      });
      for (const [what, body, takes] of [["lines", multi, true], ["pen page", bodies()[3]![1], false], ["thermos page", bodies()[4]![1], false]] as const) {
        const submitId = randomUUID();
        const before = [await stockOf(mug), await stockOf(pen)];
        const all = [...(await Promise.all([0, 1, 2].map(() => post({ ...body(), submitId }, who.cookie)))), await post({ ...body(), submitId }, who.cookie)];
        for (const r of all) expect(r, `${what} ${i}`).toEqual(all[0]);
        expect(all[0]!.status, `${what} ${JSON.stringify(all[0]!.json).slice(0, 300)}`).toBe(201);
        const id = all[0]!.json.id;
        expect((await traces(id)).logs).toBe(1);
        const order = await prisma.order.findUniqueOrThrow({ where: { id } });
        expect(order).toMatchObject({ createdBy: who.userId, clientId: who.clientId, isWorkshop: i === 1 });
        if (takes) expect([await stockOf(mug), await stockOf(pen)]).toEqual([before[0]! - 2, before[1]! - 2]);
      }
    }
  });

  it("another phone or another account gets a neutral refusal and no order", async () => {
    const body = bodies()[3]![1];
    const count = () => prisma.order.count();
    const submitId = randomUUID();
    const mine = await post({ ...body(), submitId });
    const cabinetId = randomUUID();
    const cabinet = await post({ ...body(), submitId: cabinetId }, people[0]!.cookie);
    expect([mine.status, cabinet.status]).toEqual([201, 201]);
    const [orders, stock] = [await count(), await stockOf(pen)];
    const cabinetPhone = (await prisma.order.findUniqueOrThrow({ where: { id: cabinet.json.id } })).phone;
    const refused = [
      await post({ ...body(), submitId, phone: "+37369999999" }),
      await post({ ...body(), submitId }, people[0]!.cookie),
      await post({ ...body(), submitId: cabinetId }, people[2]!.cookie),
      // A guest with the cabinet client's phone.
      await post({ ...body(), submitId: cabinetId, phone: cabinetPhone }),
    ];
    for (const r of refused) expect(r).toEqual({ status: 409, json: { error: "Order was not created", code: "submit_conflict" } });
    expect([await count(), await stockOf(pen)]).toEqual([orders, stock]);
    // The same phone written another way is the same guest.
    expect(await post({ ...body(), submitId, phone: PHONE.replace("+373", "+373 ") })).toEqual(mine);
  });

  it("a try that failed before the order was made leaves the id free", async () => {
    const submitId = randomUUID();
    const body = bodies()[1]![1];
    await prisma.stockVariant.update({ where: { id: mug }, data: { isActive: false } });
    expect((await post({ ...body(), submitId })).status).toBe(400);
    await prisma.stockVariant.update({ where: { id: mug }, data: { isActive: true } });
    const made = await post({ ...body(), submitId });
    expect(made.status).toBe(201);
    // And the product gone after the order: the repeat still finds it.
    await prisma.stockVariant.update({ where: { id: mug }, data: { isActive: false } });
    expect(await post({ ...body(), submitId })).toEqual(made);
    await prisma.stockVariant.update({ where: { id: mug }, data: { isActive: true } });
  });

  it("without an id (a page opened before the update) every request is an order, as before", async () => {
    for (const [what, body] of bodies()) {
      const [a, b] = [await post(body()), await post(body())];
      expect([a.status, b.status], what).toEqual([201, 201]);
      expect(a.json.id, what).not.toBe(b.json.id);
    }
    for (const submitId of ["1", "00000000-0000-0000-0000-000000000000"]) {
      expect(await post({ ...bodies()[0]![1](), submitId })).toEqual({ status: 400, json: { error: "Validation failed", fields: ["submitId"] } });
    }
  });

  it("an order staff put in the trash meanwhile is not made again", async () => {
    const submitId = randomUUID();
    const body = bodies()[3]![1];
    const first = await post({ ...body(), submitId });
    const { cookie } = await login(TEST_ADMIN.name, TEST_ADMIN.password);
    expect((await fetch(`${baseUrl()}/api/orders/${first.json.id}`, { method: "DELETE", headers: { Cookie: cookie } })).status).toBeLessThan(300);
    const stock = await stockOf(pen);
    expect(await post({ ...body(), submitId })).toEqual(first);
    expect(await stockOf(pen)).toBe(stock);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: first.json.id } })).deletedAt).not.toBeNull();
  });
});
