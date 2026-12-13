/**
 * `submitId` of POST /api/orders and the order wizard's POST /api/cabinet/orders (dealers)
 * and POST /api/admin/orders (staff): the answer got lost and the customer sends
 * the order again → still one order, its stock written off once.
 * Needs a running app + DB (TEST_BASE_URL / PLAYWRIGHT_BASE_URL).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { getOrCreateCompanyProfile } from "@/lib/invoice/companyProfile";
import { fetchWorkshopBoardData } from "@/lib/fetchWorkshopBoardData";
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
  async function post(body: Json, cookie?: string, path = "/api/orders"): Promise<{ status: number; json: Answer & Json }> {
    const res = await fetch(`${baseUrl()}${path}`, {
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

  describe("dealer order wizard (POST /api/cabinet/orders)", () => {
    const wizard = (body: Json, who = 1) => post(body, people[who]!.cookie, "/api/cabinet/orders");
    /** Paper, DTF on the dealer's T-shirts, a printed thermos and a mug; new upload keys every time. */
    const lines = () => [
      { productType: "paper_print", files: [{ ...file(1), paperType: "A4" }] },
      {
        productType: "dtf_apparel",
        dtf: { garmentSource: "client", sizes: [{ size: "L", quantity: 3 }], zones: [{ id: "front", placement: "front", presetId: null, widthCm: 20, heightCm: 10 }] },
        files: [{ ...file(3), paperType: "dtf:front" }],
      },
      {
        productType: "uv_print",
        uv: { source: "stock", variantId: thermos, quantity: 2, zones: [{ id: "main", placement: "front", widthCm: 17, heightCm: 2.5, whiteLayers: 1, varnish: false, primer: false }] },
        files: [{ ...file(2), paperType: "uv:main" }],
      },
      { productType: "mug", mugProductId: mug, mugLayoutData: layout, files: [file(2)] },
    ];
    const order = (more: Json = {}) => ({ lines: lines(), notes: "к пятнице", urgent: true, ...more });
    const movements = async (orderId: string) =>
      (await prisma.stockMovement.findMany({ where: { orderId }, select: { variantId: true, delta: true, kind: true, variant: { select: { item: { select: { category: { select: { code: true } } } } } } } }))
        .map((m) => `${m.variant?.item.category.code} ${m.variantId} ${m.kind} ${m.delta}`)
        .sort();
    let materials: { id: string; stockQuantity: unknown }[] = [];

    beforeAll(async () => {
      // Ink, film and powder on the shelf, so their write-off shows in the ledger.
      materials = await prisma.stockVariant.findMany({ where: { item: { category: { code: { in: ["ink", "dtf_film", "dtf_powder"] } } } }, select: { id: true, stockQuantity: true } });
      await prisma.stockVariant.updateMany({ where: { id: { in: materials.map((m) => m.id) } }, data: { stockQuantity: 1_000_000 } });
      await prisma.studioCustomer.update({ where: { id: people[1]!.clientId }, data: { urgencyFeeMdl: 50 } });
    });
    afterAll(async () => {
      for (const m of materials) await prisma.stockVariant.update({ where: { id: m.id }, data: { stockQuantity: m.stockQuantity as number } });
    });

    it("sent again and at the same moment: one order, one fee, one write-off, once on the workshop board", async () => {
      // What one order takes, from a request without an id.
      const plain = await wizard(order());
      expect(plain.status, JSON.stringify(plain.json)).toBe(201);
      const taken = await movements(plain.json.id);
      for (const code of ["ink", "dtf_film", "thermoses", "mugs"]) expect(taken.some((m) => m.startsWith(`${code} `)), code).toBe(true);

      for (const parallel of [1, 6]) {
        const submitId = randomUUID();
        const before = [await stockOf(mug), await stockOf(thermos)];
        const all = await Promise.all(Array.from({ length: parallel }, () => wizard({ ...order(), submitId })));
        all.push(await wizard({ ...order(), submitId }));
        for (const r of all) expect(r).toEqual(all[0]);
        const first = all[0]!;
        expect(first.status, JSON.stringify(first.json)).toBe(201);
        // The first answer's shape: no link, no lines, no costs.
        expect(Object.keys(first.json).sort()).toEqual(["id", "orderNumber", "price", "urgencyFeeMdl"]);
        expect(first.json.urgencyFeeMdl).toBe(50);
        const { id } = first.json;
        expect(await movements(id)).toEqual(taken);
        expect([await stockOf(mug), await stockOf(thermos)]).toEqual([before[0]! - 2, before[1]! - 2]);
        const logs = (await prisma.orderLog.findMany({ where: { orderId: id }, select: { action: true } })).map((l) => l.action);
        expect(new Set(logs).size).toBe(logs.length);
        expect(logs).toHaveLength(2);
        expect(await prisma.order.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "SENT_TO_WORKSHOP", isWorkshop: true, createdBy: people[1]!.userId });
        // Each of the four positions is on the board once.
        const admin = await prisma.user.findFirstOrThrow({ where: { name: TEST_ADMIN.name } });
        const board = await fetchWorkshopBoardData({ id: admin.id, name: admin.name, role: "admin" }, { search: String(first.json.orderNumber) });
        const shown = board.sections.flatMap((x) => x.groups.flatMap((g) => g.lines)).filter((l) => l.orderId === id).map((l) => l.orderLineId);
        const lineIds = (await prisma.orderLine.findMany({ where: { orderId: id }, select: { id: true } })).map((l) => l.id);
        expect(lineIds).toHaveLength(4);
        expect([...shown].sort()).toEqual([...lineIds].sort());
      }
    });

    it("another content, another account and a price preview", async () => {
      const submitId = randomUUID();
      const first = await wizard({ ...order(), submitId });
      const changed = await wizard({ ...order({ notes: "к субботе" }), submitId: randomUUID() });
      expect(changed.json.orderNumber).not.toBe(first.json.orderNumber);
      // Another dealer: refused, nothing told, nothing made.
      await prisma.studioCustomer.update({ where: { id: people[2]!.clientId }, data: { isDealer: true } });
      const count = await prisma.order.count();
      expect(await wizard({ ...order(), submitId }, 2)).toEqual({ status: 409, json: { error: "Order was not created", code: "submit_conflict" } });
      expect(await prisma.order.count()).toBe(count);
      await prisma.studioCustomer.update({ where: { id: people[2]!.clientId }, data: { isDealer: false } });
      // A preview with an id stays a preview.
      const preview = await wizard({ ...order(), dryRun: true, submitId });
      expect(preview.status).toBe(200);
      expect(preview.json).toHaveProperty("lineTotalsMdl");
    });

    it("failed before the order was made, then sent again; without an id two orders, as before", async () => {
      const submitId = randomUUID();
      await prisma.stockVariant.update({ where: { id: mug }, data: { isActive: false } });
      expect((await wizard({ ...order(), submitId })).status).toBe(400);
      await prisma.stockVariant.update({ where: { id: mug }, data: { isActive: true } });
      expect((await wizard({ ...order(), submitId })).status).toBe(201);
      const [a, b] = [await wizard(order()), await wizard(order())];
      expect(a.json.id).not.toBe(b.json.id);
      expect((await wizard({ ...order(), submitId: "1" })).status).toBe(400);
    });
  });

  describe("staff order wizard (POST /api/admin/orders)", () => {
    const staff: { id: string; cookie: string }[] = [];
    const wizard = (body: Json, who = 0) => post(body, staff[who]!.cookie, "/api/admin/orders");
    const BOX = "EW-BOX-215X200X30";
    let box: string;
    let boxItem: string | null = null;
    let libraryKey: string;
    let invoiceId: string;

    beforeAll(async () => {
      for (const i of [0, 1]) {
        const u = await prisma.user.create({ data: { name: `it-nodup-staff-${i}-${STAMP}@anvi.test`, role: "admin", password: hashPassword("x") } });
        staff.push({ id: u.id, cookie: `admin_session=${await createSession(u.id)}` });
      }
      if (!(await prisma.stockVariant.findUnique({ where: { sku: BOX } }))) {
        const category = await prisma.stockCategory.findFirstOrThrow({ where: { code: "misc_goods" } });
        const item = await prisma.stockItem.create({ data: { categoryId: category.id, sku: BOX, nameRu: "Коробка", nameRo: "Cutie", nameEn: "Box", attributes: {}, variants: { create: { sku: BOX, options: {}, sellPrice: 1, stockQuantity: 50 } } } });
        boxItem = item.id;
      }
      box = (await prisma.stockVariant.findUniqueOrThrow({ where: { sku: BOX } })).id;
      libraryKey = `library/common/${randomUUID()}-logo.png`;
      await prisma.libraryFile.create({ data: { title: "IT no-dup", storageKey: libraryKey, fileName: "logo.png" } });
      const profile = await getOrCreateCompanyProfile();
      const invoice = await prisma.invoice.create({
        data: { companyProfileId: profile.id, clientId: people[0]!.clientId, issueDate: new Date(), validUntil: new Date(), vatRate: 20 },
      });
      invoiceId = invoice.id;
    });
    afterAll(async () => {
      await prisma.invoice.deleteMany({ where: { id: invoiceId } });
      await prisma.libraryFile.deleteMany({ where: { storageKey: libraryKey } });
      await prisma.orderLog.deleteMany({ where: { userId: { in: staff.map((s) => s.id) } } });
      await prisma.stockMovement.deleteMany({ where: { orderId: { in: [...made] } } });
      await prisma.order.deleteMany({ where: { createdBy: { in: staff.map((s) => s.id) } } });
      if (boxItem) await prisma.stockItem.deleteMany({ where: { id: boxItem } });
      await prisma.user.deleteMany({ where: { id: { in: staff.map((s) => s.id) } } });
    });

    /** A set in its box, a line at a manual price, a library layout and a stock thermos, from an invoice line. */
    const order = async (more: Json = {}) => {
      const set = (role: string) => ({ groupId: "set-1", templateId: "pen_notebook", quantity: 2, role });
      const line = await prisma.invoiceLineItem.create({ data: { invoiceId, description: "x", quantity: 1, unitPrice: 1, lineTotal: 1, vatAmount: 0 } });
      return {
        body: () => ({
          phone: `+3737${STAMP}0`,
          clientId: people[0]!.clientId,
          price: 777,
          notes: "к пятнице",
          fromInvoiceLineItemId: line.id,
          lines: [
            { productType: "notebook", notebookProductId: notebook, notebookLayoutData: layout, set: set("notebook"), files: [file(2)] },
            { productType: "pen", penProductId: pen, penLayoutData: layout, set: set("pen"), files: [file(2)] },
            { productType: "set_box", quantity: 2, set: set("box"), files: [] },
            { productType: "mug", mugProductId: mug, mugLayoutData: layout, manualUnitPriceMdl: 99, files: [{ ...file(2), fileUrl: libraryKey }] },
            {
              productType: "uv_print",
              customerType: "retail",
              uv: { source: "stock", variantId: thermos, quantity: 2, zones: [{ id: "main", placement: "front", widthCm: 17, heightCm: 2.5, whiteLayers: 1, varnish: false, primer: false }] },
              files: [{ ...file(2), paperType: "uv:main" }],
            },
          ],
          ...more,
        }),
        invoiceLine: line.id,
      };
    };
    const uses = async () => (await prisma.libraryFile.findUniqueOrThrow({ where: { storageKey: libraryKey } })).useCount;
    const stocks = () => Promise.all([notebook, pen, box, mug, thermos].map(stockOf));
    const moves = async (id: string) => (await prisma.stockMovement.findMany({ where: { orderId: id }, select: { variantId: true, delta: true } })).map((m) => `${m.variantId} ${m.delta}`).sort();

    it("sent again and at the same moment: one order, set, library use, invoice link and write-off", async () => {
      const plain = await order();
      const first = await wizard(plain.body());
      expect(first.status, JSON.stringify(first.json).slice(0, 400)).toBe(201);
      const taken = await moves(first.json.id);
      for (const parallel of [1, 6]) {
        const o = await order();
        const submitId = randomUUID();
        const [before, used, orders] = [await stocks(), await uses(), await prisma.order.count()];
        const all = await Promise.all(Array.from({ length: parallel }, () => wizard({ ...o.body(), submitId })));
        all.push(await wizard({ ...o.body(), submitId }));
        const { id, orderNumber } = all[0]!.json;
        expect(all[0]!.status, JSON.stringify(all[0]!.json).slice(0, 400)).toBe(201);
        for (const r of all) {
          expect([r.status, r.json.id, r.json.orderNumber]).toEqual([201, id, orderNumber]);
          // The invoice link is made after the row is read: no part of the answer.
          expect(Object.keys(r.json).sort()).toEqual(Object.keys(all[0]!.json).sort());
          expect(r.json.orderLines).toEqual(all[0]!.json.orderLines);
        }
        expect(await prisma.order.count()).toBe(orders + 1);
        expect(await stocks()).toEqual(before.map((n) => n - 2));
        expect(await moves(id)).toEqual(taken);
        expect(await uses()).toBe(used + 1);
        expect(await prisma.invoiceLineItem.findUnique({ where: { id: o.invoiceLine } })).toMatchObject({ orderId: id });
        expect(await prisma.orderLog.count({ where: { orderId: id } })).toBe(1);
        const lines = await prisma.orderLine.findMany({ where: { orderId: id }, orderBy: { sortOrder: "asc" } });
        expect(lines.map((l) => l.productType)).toEqual(["notebook", "pen", "set_box", "mug", "uv_print"]);
        expect(Number(lines[3]!.manualUnitPriceMdl)).toBe(99);
        expect(lines.filter((l) => l.setGroupId).length).toBe(3);
        expect(await prisma.studioCustomer.count({ where: { phone: `+3737${STAMP}0` } })).toBe(1);
      }
    });

    it("identical orders on purpose: each submission is an order; another colleague's id is refused", async () => {
      const o = await order();
      const ids = [randomUUID(), randomUUID()];
      const [a, b] = [await wizard({ ...o.body(), submitId: ids[0] }), await wizard({ ...o.body(), submitId: ids[1] })];
      expect(a.json.orderNumber).not.toBe(b.json.orderNumber);
      const count = await prisma.order.count();
      const refusal = { status: 409, json: { error: "Order was not created", code: "submit_conflict" } };
      expect(await wizard({ ...o.body(), submitId: ids[0] }, 1)).toEqual(refusal);
      // The client's own cabinet page with a staff id, and staff with a client's.
      const cabinetId = randomUUID();
      await post({ ...bodies()[3]![1](), submitId: cabinetId }, people[0]!.cookie);
      expect(await wizard({ ...o.body(), submitId: cabinetId })).toEqual(refusal);
      expect(await prisma.order.count()).toBe(count + 1);
    });

    it("failed before the order was made, then sent again; without an id two orders, as before", async () => {
      const o = await order();
      const submitId = randomUUID();
      const used = await uses();
      const bad = await wizard({ ...o.body(), lines: [{ productType: "uv_print", uv: {}, files: [file()] }], submitId });
      expect(bad.status).toBe(400);
      expect((await wizard({ ...o.body(), submitId })).status).toBe(201);
      expect(await uses()).toBe(used + 1);
      const [a, b] = [await wizard(o.body()), await wizard(o.body())];
      expect([a.status, b.status]).toEqual([201, 201]);
      expect(a.json.id).not.toBe(b.json.id);
    });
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
