/**
 * «Термосы»: a stock thermos printed on UV — 220 lei retail / 170 dealer with
 * the print, whatever its size; written off when the order is created, listed for
 * procurement when short; a client's own thermos never touches our stock.
 * On the public shop: one product in four colours, each its own stock variant,
 * at the card's print size only (a tampered size creates no order).
 *
 * Route handlers run in-process with real sessions against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";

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

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { deleteLocalFile, saveLocalFile } from "@/lib/local-storage";
import { createSession, hashPassword } from "@/lib/auth";
import { orderConsentPayload } from "@/lib/orderConsent";
import { loadWalkInThermos } from "@/lib/thermos/walkInProduct";
import { toDealerWizardBootstrap } from "@/lib/dealerWizardBootstrap";
import { loadWizardBootstrap } from "@/lib/wizardBootstrap";
import { repeatAccountOrder } from "@/lib/shop/account/data";
import { runShopCheckout } from "@/lib/shop/checkout";
import { checkoutLine } from "@/lib/storefront/cart";
import { quotePublicLines } from "@/lib/publicQuote/publicQuote";
import { loadShopCatalog } from "@/lib/storefront/catalog";
import { EMPTY_SHOP_LISTING } from "@/lib/storefront/shopListing";
import { loadCategoryShopStates, loadShopListingEditor, saveShopListing } from "@/lib/storefront/shopListingAdmin";
import { allShopSkus, mapShopCatalog } from "@/lib/storefront/catalogConfig";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { POST as createPublicOrder } from "@/app/api/orders/route";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { GET as getCabinetOrder } from "@/app/api/cabinet/orders/[id]/route";
import { POST as staffFileMeta } from "@/app/api/files/meta/route";
import { POST as cabinetFileMeta } from "@/app/api/cabinet/files/meta/route";
import { thermosLidText, type FileMetaJson } from "@/lib/files/fileMetaFormat";
import { ru } from "@/lib/i18n/ru";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as editAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { DELETE as trashOrder } from "@/app/api/orders/[id]/route";

function req(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const stamp = `${Date.now()}`.slice(-7);
const SKU = `IT-THERMOS-${stamp}`;

const SHOP_ENV = { NODE_ENV: "test" };
/** Checkout body of one thermos designed in the Studio, as the storefront sends it. */
const shopBody = (id: string, quantity: number, size: { widthCm?: number; heightCm?: number }) => ({
  customer: { name: `IT thermos ${stamp}`, phone: "+37369000222" },
  delivery: { method: "pickup" },
  locale: "ro",
  acceptTerms: true,
  lines: [
    {
      title: "Termos cu afișaj de temperatură",
      quote: {
        kind: "uv",
        source: "stock",
        variantId: id,
        quantity,
        zones: [{ id: "main", placement: "front", ...size, whiteLayers: 1, varnish: false, primer: false }],
      },
      files: [{ fileKey: "uploads/1762250000000-abcdefgh-thermos-layout.png", fileName: "thermos-layout.png" }],
      design: {
        editor: "thermos",
        layout: { templateId: "studio:band-name", text: "Ana", fontFamily: "Lobster", textColor: "#14213d", backgroundColor: "transparent", photoUrls: [], photoSettings: [] },
        studio: { v: 1, docId: "d-it", approvedAt: "2026-12-12T10:00:00.000Z", checks: ["text", "edges", "quality", "product"], templateId: "band-name" },
      },
    },
  ],
});

describe.skipIf(!isLocalDb)("integration: stock thermos order", () => {
  let clientId: string;
  const userIds: string[] = [];
  let dealerToken: string;
  let staffToken: string;
  let categoryCreated = false;
  let itemId: string;
  let variantId: string;
  /** UV settings before the test: a fresh database has no price per m² for a client's item. */
  let uvSettingsBefore: Prisma.InputJsonValue | null = null;

  const stock = async (): Promise<number> =>
    Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id: variantId } })).stockQuantity);

  const thermosLine = (quantity: number, widthCm: number, heightCm: number) => ({
    productType: "uv_print",
    uv: {
      source: "stock",
      variantId,
      quantity,
      zones: [{ id: "main", placement: "front", widthCm, heightCm, whiteLayers: 1, varnish: false, primer: false }],
    },
    files: [{ fileName: "termos alb cu sensor.png", fileUrl: `uploads/it-thermos-${stamp}.png`, copies: quantity, color: "color" }],
  });

  beforeAll(async () => {
    const uv = await prisma.printMethod.findUniqueOrThrow({ where: { code: "uv" } });
    uvSettingsBefore = (uv.settings ?? {}) as Prisma.InputJsonValue;
    await prisma.printMethod.update({
      where: { code: "uv" },
      data: { settings: { ...(uvSettingsBefore as object), retailPricePerSqmMdl: 600, minimumZonePriceRetailMdl: 15 } },
    });
    let category = await prisma.stockCategory.findUnique({ where: { code: "thermoses" } });
    if (!category) {
      categoryCreated = true;
      category = await prisma.stockCategory.create({
        data: { code: "thermoses", kind: "product", nameRu: "Термосы", nameRo: "Termosuri", nameEn: "Thermoses", unit: "pcs", sortOrder: 4, printMethods: ["uv"] },
      });
    }
    const item = await prisma.stockItem.create({
      data: {
        categoryId: category.id,
        sku: SKU,
        nameRu: "Термос",
        nameRo: "Termos",
        nameEn: "Thermos",
        attributes: { printWidthCm: 17, printHeightCm: 2.5, printSizeEditable: true },
        variants: { create: { sku: SKU, sellPrice: 220, dealerPrice: 170, avgCost: 101.37, stockQuantity: 10 } },
      },
      include: { variants: true },
    });
    itemId = item.id;
    variantId = item.variants[0]!.id;
    const client = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3739${stamp}4`, personName: `IT thermos ${stamp}`, isDealer: true },
    });
    clientId = client.id;
    const dealer = await prisma.user.create({
      data: { name: `it-thermos-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: client.id },
    });
    const staff = await prisma.user.create({
      data: { name: `it-thermos-staff-${stamp}@anvi.test`, role: "admin", password: hashPassword("x") },
    });
    userIds.push(dealer.id, staff.id);
    dealerToken = await createSession(dealer.id);
    staffToken = await createSession(staff.id);
  });

  afterAll(async () => {
    if (uvSettingsBefore) await prisma.printMethod.update({ where: { code: "uv" }, data: { settings: uvSettingsBefore } });
    await prisma.order.deleteMany({ where: { OR: [{ clientId }, { createdBy: { in: userIds } }] } });
    await prisma.stockMovement.deleteMany({ where: { variantId } });
    await prisma.stockItem.deleteMany({ where: { id: itemId } });
    if (categoryCreated) await prisma.stockCategory.deleteMany({ where: { code: "thermoses", items: { none: {} } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.studioCustomer.deleteMany({ where: { id: clientId } });
    await prisma.$disconnect();
  });

  beforeEach(() => {
    cookieJar.customer = null;
    cookieJar.admin = null;
  });

  it("dealer: 170 each at any print size, stock taken, no cost in any answer", async () => {
    cookieJar.customer = dealerToken;
    const before = await stock();
    const res = await createCabinetOrder(
      req("/api/cabinet/orders", "POST", { lines: [thermosLine(2, 10, 3.5), thermosLine(1, 12, 2.5), thermosLine(1, 17, 2.5)] }),
    );
    const created = (await res.json()) as { id: string; price: number | null };
    expect(res.status, JSON.stringify(created)).toBe(201);
    expect(Number(created.price)).toBe(4 * 170);
    expect(await stock()).toBe(before - 4);

    const lines = await prisma.orderLine.findMany({ where: { orderId: created.id }, orderBy: { sortOrder: "asc" } });
    expect(lines.map((l) => parseUvLineData(l.uvLineData)!.zones[0]!).map((z) => [z.widthCm, z.heightCm, z.includedInItem])).toEqual([
      [10, 3.5, true],
      [12, 2.5, true],
      [17, 2.5, true],
    ]);
    const detail = await (await getCabinetOrder(req(`/api/cabinet/orders/${created.id}`, "GET"), ctx(created.id))).text();
    for (const text of [JSON.stringify(created), detail]) expect(text).not.toMatch(/101\.37|[cC]ostMdl|estimatedProfit/);

    // In the trash the thermoses go back.
    cookieJar.customer = null;
    cookieJar.admin = staffToken;
    expect((await trashOrder(req(`/api/orders/${created.id}`, "DELETE"), ctx(created.id))).status).toBeLessThan(300);
    expect(await stock()).toBe(before);
  });

  it("staff, retail: 220 each; short stock waits for procurement untouched", async () => {
    cookieJar.admin = staffToken;
    const before = await stock();
    const create = async (quantity: number) => {
      const res = await createAdminOrder(
        req("/api/admin/orders", "POST", { phone: `+3736${stamp}5`, lines: [thermosLine(quantity, 10, 3.5)] }),
      );
      const body = (await res.json()) as { id: string };
      expect(res.status, JSON.stringify(body)).toBe(201);
      return prisma.order.findUniqueOrThrow({ where: { id: body.id }, include: { orderLines: true } });
    };
    const ok = await create(2);
    expect(parseUvLineData(ok.orderLines[0]!.uvLineData)!.pricing.totalSellPriceMdl).toBe(440);
    expect(ok.needsProcurement).toBe(false);
    expect(await stock()).toBe(before - 2);

    const short = await create(500);
    expect(short.needsProcurement).toBe(true);
    expect(JSON.stringify(short.procurementMeta)).toContain(variantId);
    expect(await stock()).toBe(before - 2);
  });

  it("staff see which end of any file of the line goes at the lid, whoever uploaded it; the customer does not", async () => {
    const texts: string[] = [];
    const ids: string[] = [];
    for (const who of ["staff", "dealer"] as const) {
      cookieJar.admin = who === "staff" ? staffToken : null;
      cookieJar.customer = who === "dealer" ? dealerToken : null;
      const line = thermosLine(1, 10, 3.5);
      const res =
        who === "staff"
          ? await createAdminOrder(req("/api/admin/orders", "POST", { phone: `+3736${stamp}4`, lines: [line] }))
          : await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [line] }));
      expect(res.status, await res.clone().text()).toBe(201);
      const { id } = (await res.json()) as { id: string };
      const file = await prisma.file.findFirstOrThrow({ where: { orderId: id } });
      ids.push(file.id);
      // Measured already: a lying file from staff, an upright one from the dealer.
      const [w, h] = who === "staff" ? [1181, 413] : [413, 1181];
      await prisma.file.update({ where: { id: file.id }, data: { pixelWidth: w, pixelHeight: h, metaStatus: "ok", metaReadAt: new Date() } });
      cookieJar.customer = null;
      cookieJar.admin = staffToken;
      const { meta } = (await (await staffFileMeta(req("/api/files/meta", "POST", { ids: [file.id] }))).json()) as { meta: Record<string, FileMetaJson> };
      expect(meta[file.id]!.thermos).toBe(true);
      texts.push(thermosLidText(meta[file.id]!, ru.fileMeta)!);
    }
    expect(texts).toEqual(["Крышка слева", "Верх файла — к крышке"]);
    cookieJar.admin = null;
    cookieJar.customer = dealerToken;
    const own = (await (await cabinetFileMeta(req("/api/cabinet/files/meta", "POST", { ids: [ids[1]] }))).json()) as { meta: Record<string, FileMetaJson> };
    expect(own.meta[ids[1]!]).toBeDefined();
    expect(own.meta[ids[1]!]!.thermos).toBeUndefined();
    cookieJar.customer = null;
  });

  it("a client's own thermos stays «UV на изделии клиента» and leaves stock alone", async () => {
    cookieJar.admin = staffToken;
    const before = await stock();
    const line = thermosLine(1, 17, 2.5);
    const res = await createAdminOrder(
      req("/api/admin/orders", "POST", {
        phone: `+3736${stamp}6`,
        lines: [{ ...line, uv: { ...line.uv, source: "client", variantId: undefined, clientItem: { description: "Термос" } } }],
      }),
    );
    expect(res.status, await res.clone().text()).toBe(201);
    expect(await stock()).toBe(before);
  });

  it("staff and dealers: no print side over 21 cm, real sizes pass", async () => {
    const before = await stock();
    const orders = await prisma.order.count();
    const staffPost = (w: number, h: number) => createAdminOrder(req("/api/admin/orders", "POST", { phone: `+3736${stamp}7`, lines: [thermosLine(1, w, h)] }));
    const dealerPost = (w: number, h: number) => createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [thermosLine(1, w, h)] }));
    for (const [who, post] of [["staff", staffPost], ["dealer", dealerPost]] as const) {
      cookieJar.admin = who === "staff" ? staffToken : null;
      cookieJar.customer = who === "dealer" ? dealerToken : null;
      for (const [w, h] of [[200, 200], [21.5, 2.5], [2.5, 30]] as const) {
        const res = await post(w, h);
        expect(res.status, `${who} ${w}×${h}`).toBeGreaterThanOrEqual(400);
        expect(res.status).toBeLessThan(500);
        expect(await res.text(), `${who} ${w}×${h}`).toContain("uv_print_too_large_for_item");
      }
    }
    expect(await prisma.order.count()).toBe(orders);
    expect(await stock()).toBe(before);
    cookieJar.customer = null;
    cookieJar.admin = staffToken;
    for (const [w, h] of [[18.5, 2.5], [3.5, 12], [20, 18]] as const) expect((await staffPost(w, h)).status, `${w}×${h}`).toBe(201);
  });

  it("a saved order over the limit still saves with its size untouched, not with another big one", async () => {
    cookieJar.admin = staffToken;
    const res = await createAdminOrder(req("/api/admin/orders", "POST", { phone: `+3736${stamp}8`, lines: [thermosLine(1, 20, 18)] }));
    const { id } = (await res.json()) as { id: string };
    const line = await prisma.orderLine.findFirstOrThrow({ where: { orderId: id }, include: { files: true } });
    // As an order from before the limit has it.
    const data = line.uvLineData as { zones: { widthCm: number; heightCm: number }[] };
    data.zones[0]!.widthCm = 30;
    data.zones[0]!.heightCm = 25;
    await prisma.orderLine.update({ where: { id: line.id }, data: { uvLineData: data as unknown as Prisma.InputJsonValue } });
    const edit = (w: number, h: number, quantity: number) =>
      editAdminOrder(
        req(`/api/admin/orders/${id}`, "PATCH", {
          phone: `+3736${stamp}8`,
          lines: [{ ...thermosLine(quantity, w, h), orderLineId: line.id, files: line.files.map((f) => ({ fileId: f.id, copies: quantity, color: "color" })) }],
        }),
        ctx(id),
      );
    const kept = await edit(30, 25, 2);
    expect(kept.status, await kept.clone().text()).toBe(200);
    const after = parseUvLineData((await prisma.orderLine.findFirstOrThrow({ where: { orderId: id } })).uvLineData)!;
    expect([after.quantity, after.zones[0]!.widthCm, after.zones[0]!.heightCm]).toEqual([2, 30, 25]);
    const lineNow = await prisma.orderLine.findFirstOrThrow({ where: { orderId: id }, include: { files: true } });
    line.id = lineNow.id;
    line.files = lineNow.files;
    const bigger = await edit(31, 25, 2);
    expect(bigger.status).toBeGreaterThanOrEqual(400);
    expect(await bigger.text()).toContain("uv_print_too_large_for_item");
  });

  it("dealers get the tile without costs, the print size still theirs to change", async () => {
    const data = await loadWizardBootstrap();
    const item = toDealerWizardBootstrap(data).uvCatalog.items.find((i) => i.id === variantId)!;
    expect(item).toMatchObject({ categoryCode: "thermoses", dealerPriceMdl: 170, unitCostMdl: null, printArea: null, printSizeEditable: true });
  });

  it("the shop refuses another print size for any thermos, listed there or not", async () => {
    const before = await stock();
    const res = await runShopCheckout(shopBody(variantId, 1, { widthCm: 20, heightCm: 18 }), SHOP_ENV, { payOnDelivery: true });
    expect(res).toMatchObject({ status: 422, body: { error: "line_unavailable", code: "uv_zone_size_mismatch" } });
    expect(await stock()).toBe(before);
  });
});

/** The production items of the shop product (`scripts/post-valridi-thermos.ts`, `lunprim-thermos-colours.ts`); created when the database has none. */
const ATTRS = { uvPrimer: false, uvVarnish: false, printWidthCm: 17, printHeightCm: 2.5, uvWhiteLayers: 1, printSizeEditable: true };
const COLOURS = { white: "VR-TERMOS-TEMP-WHITE", red: "LP-TERMOS-500-RED", gold: "LP-TERMOS-500-GOLD", black: "LP-TERMOS-500-BLACK", hidden: "LP-TERMOS-500" } as const;
const PROD_ITEMS = [
  { sku: "VR-TERMOS-TEMP", nameRu: "Термос Smart Plus", variants: [{ sku: COLOURS.white, options: { color: "белый", colorHex: "#ffffff" }, dealerPrice: 170, stockQuantity: 10 }] },
  {
    sku: "LP-TERMOS-500",
    nameRu: "Термос Smart",
    variants: [
      { sku: COLOURS.red, options: { color: "красный", colorHex: "#b3161b" }, dealerPrice: 130, stockQuantity: 10, sortOrder: 0 },
      { sku: COLOURS.gold, options: { color: "золотой", colorHex: "#b8985a" }, dealerPrice: 130, stockQuantity: 10, sortOrder: 1 },
      { sku: COLOURS.black, options: { color: "чёрный", colorHex: "#1b1b1f" }, dealerPrice: 130, stockQuantity: 10, sortOrder: 2 },
      { sku: COLOURS.hidden, options: {}, dealerPrice: 130, stockQuantity: 0, sortOrder: 99, isActive: false },
    ],
  },
] as const;

describe.skipIf(!isLocalDb)("integration: thermos from the storefront", () => {
  const createdItems: string[] = [];
  let categoryId: string | null = null;
  const orderIds: string[] = [];
  let atStart: Record<string, number> = {};

  const variantOf = (sku: string) => prisma.stockVariant.findUniqueOrThrow({ where: { sku } });
  let uvSettingsBefore: unknown;
  const balances = async () => Object.fromEntries(await Promise.all(Object.entries(COLOURS).map(async ([c, sku]) => [c, Number((await variantOf(sku)).stockQuantity)] as const)));

  beforeAll(async () => {
    let category = await prisma.stockCategory.findUnique({ where: { code: "thermoses" } });
    if (!category) {
      category = await prisma.stockCategory.create({
        data: { code: "thermoses", kind: "product", nameRu: "Термосы", nameRo: "Termosuri", nameEn: "Thermoses", unit: "pcs", sortOrder: 4, printMethods: ["uv"] },
      });
      categoryId = category.id;
    }
    for (const i of PROD_ITEMS) {
      if (await prisma.stockItem.findUnique({ where: { sku: i.sku } })) continue;
      const made = await prisma.stockItem.create({
        data: { categoryId: category.id, sku: i.sku, nameRu: i.nameRu, nameRo: i.nameRu, nameEn: i.nameRu, attributes: ATTRS, variants: { create: i.variants.map((v) => ({ ...v, sellPrice: 220 })) } },
      });
      createdItems.push(made.id);
    }
    atStart = await balances();
    // As on prod: with no price per m² a second zone is refused earlier, as «no price», and the side check never runs.
    const uv = await prisma.printMethod.findUniqueOrThrow({ where: { code: "uv" } });
    uvSettingsBefore = uv.settings;
    await prisma.printMethod.update({ where: { code: "uv" }, data: { settings: { ...(uv.settings as object), retailPricePerSqmMdl: 500 } } });
  });

  afterAll(async () => {
    if (uvSettingsBefore !== undefined) await prisma.printMethod.update({ where: { code: "uv" }, data: { settings: uvSettingsBefore as object } });
    const ids = (await prisma.stockVariant.findMany({ where: { sku: { in: Object.values(COLOURS) } }, select: { id: true } })).map((v) => v.id);
    // Items that were here before keep their balances: the test orders' write-offs go with the orders.
    await prisma.stockMovement.deleteMany({ where: { orderId: { in: orderIds } } });
    await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    for (const [c, n] of Object.entries(atStart)) await prisma.stockVariant.update({ where: { sku: COLOURS[c as keyof typeof COLOURS] }, data: { stockQuantity: n } });
    if (createdItems.length) {
      await prisma.stockMovement.deleteMany({ where: { variantId: { in: ids } } });
      await prisma.stockItem.deleteMany({ where: { id: { in: createdItems } } });
    }
    if (categoryId) await prisma.stockCategory.deleteMany({ where: { id: categoryId, items: { none: {} } } });
    await prisma.$disconnect();
  });

  it("lists one product in four colours and never the hidden variant", async () => {
    const rows = await prisma.stockItem.findMany({ where: { sku: { in: allShopSkus() } }, include: { variants: true } });
    const { products } = mapShopCatalog(
      rows.map((i) => ({ ...i, variants: i.variants.map((v) => ({ ...v, sellPrice: Number(v.sellPrice), stockQuantity: Number(v.stockQuantity) })) })),
      [],
      "ro",
      undefined,
      { stockCheck: true },
    );
    const p = products.find((x) => x.slug === "termos-afisaj-temperatura")!;
    expect(p.variants.map((v) => v.label)).toEqual(["Alb", "Roșu", "Auriu", "Negru"]);
    const ids = await Promise.all([COLOURS.white, COLOURS.red, COLOURS.gold, COLOURS.black].map(async (s) => (await variantOf(s)).id));
    expect(p.variants.map((v) => v.id)).toEqual(ids);
    expect(p.variants.map((v) => v.price)).toEqual([220, 220, 220, 220]);
  });

  it("an own file: the print area's shape only, and one whose size can be read; a design line is measured too", async () => {
    const gold = await variantOf(COLOURS.gold);
    const own = (name: string, bytes: Buffer) => ({ key: `uploads/1762252${stamp.slice(-6)}-abcdefgh-own-${name}`, name, bytes });
    const files = [
      own("wide.png", await sharp({ create: { width: 1600, height: 581, channels: 3, background: "#fff" } }).withMetadata({ density: 96 }).png().toBuffer()),
      own("logo.cdr", Buffer.from("RIFF\u0000\u0000\u0000\u0000CDR9vrsn")),
      own("band.png", await sharp({ create: { width: 1600, height: 235, channels: 3, background: "#fff" } }).withMetadata({ density: 72 }).png().toBuffer()),
    ];
    // The upload is «copied» by renaming its key (mock above): the bytes are where the order reads them.
    const stored = (k: string) => [k, k.replace(/^uploads\//, "shop-orders/")];
    for (const f of files) for (const k of stored(f.key)) await saveLocalFile(k, f.bytes);
    try {
      const body = (i: number, studio = false) => {
        const b = shopBody(gold.id, 1, { widthCm: 17, heightCm: 2.5 });
        const line = { ...b.lines[0]!, files: [{ fileKey: files[i]!.key, fileName: files[i]!.name }] };
        return { ...b, lines: [studio ? line : { ...line, design: undefined }] };
      };
      const before = await balances();
      expect(await runShopCheckout(body(0), SHOP_ENV, { payOnDelivery: true })).toMatchObject({
        status: 422,
        body: { error: "line_unavailable", index: 0, code: "artwork_size", artwork: { needed: { widthCm: 17, heightCm: 2.5 }, reason: "proportions" } },
      });
      expect(await runShopCheckout(body(1), SHOP_ENV, { payOnDelivery: true })).toMatchObject({
        status: 422,
        body: { code: "artwork_size", artwork: { reason: "unreadable" } },
      });
      expect(await balances()).toEqual(before);
      // 72 dpi of the right shape: a picture is judged by its pixels.
      const ok = await runShopCheckout(body(2), SHOP_ENV, { payOnDelivery: true });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      orderIds.push((ok.body as { orderId: string }).orderId);
      // A design does not let a file of another shape through (a hand-made request with a raw upload)…
      expect(await runShopCheckout(body(0, true), SHOP_ENV, { payOnDelivery: true })).toMatchObject({
        status: 422,
        body: { code: "artwork_size", artwork: { reason: "proportions" } },
      });
      // …while the Studio's own file, drawn on the print area, is ordered.
      const studio = await runShopCheckout(body(2, true), SHOP_ENV, { payOnDelivery: true });
      expect(studio.status, JSON.stringify(studio.body)).toBe(201);
      orderIds.push((studio.body as { orderId: string }).orderId);
    } finally {
      for (const f of files) for (const k of stored(f.key)) await deleteLocalFile(k);
    }
  });

  it("orders gold × 2: gold alone is written off, the line is UV 17 × 2.5, white × 1, with the band file", async () => {
    const gold = await variantOf(COLOURS.gold);
    const start = await balances();
    const res = await runShopCheckout(shopBody(gold.id, 2, { widthCm: 17, heightCm: 2.5 }), SHOP_ENV, { payOnDelivery: true });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const body = res.body as { orderId: string; subtotal: number; total: number };
    orderIds.push(body.orderId);
    expect([body.subtotal, body.total]).toEqual([440, 440]);
    expect(await balances()).toEqual({ ...start, gold: start.gold - 2 });

    const order = await prisma.order.findUniqueOrThrow({ where: { id: body.orderId }, include: { orderLines: { include: { files: true } } } });
    expect(order).toMatchObject({ source: "shop", needsProcurement: false });
    const line = order.orderLines[0]!;
    expect(line.productType).toBe("uv_print");
    const uv = parseUvLineData(line.uvLineData)!;
    expect(uv).toMatchObject({ source: "stock", quantity: 2, item: { variantId: gold.id, sku: COLOURS.gold, variantLabel: "золотой", colorHex: "#b8985a" } });
    expect(uv.zones).toHaveLength(1);
    expect(uv.zones[0]).toMatchObject({ widthCm: 17, heightCm: 2.5, whiteLayers: 1, varnish: false, primer: false, includedInItem: true });
    expect(uv.pricing.totalSellPriceMdl).toBe(440);
    expect(line.files.map((f) => f.fileName)).toEqual(["thermos-layout.png"]);
    expect(line.shopLineData).toMatchObject({ editor: "thermos", kind: "uv", quantity: 2, total: 440 });
  });

  it("refuses a design approved on another colour; older carts without that mark go through", async () => {
    const gold = await variantOf(COLOURS.gold);
    const black = await variantOf(COLOURS.black);
    const start = await balances();
    const cart = (approvedOn?: string) => {
      const b = shopBody(black.id, 1, { widthCm: 17, heightCm: 2.5 });
      if (approvedOn) Object.assign(b.lines[0]!.design.studio, { variantId: approvedOn });
      return b;
    };
    const run = (raw: unknown) => runShopCheckout(raw, SHOP_ENV, { payOnDelivery: true });
    expect(await run(cart(gold.id))).toMatchObject({ status: 422, body: { error: "line_unavailable", index: 0, code: "studio_other_variant" } });
    expect(await balances()).toEqual(start);
    for (const ok of [cart(black.id), cart()]) {
      const res = await run(ok);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      orderIds.push((res.body as { orderId: string }).orderId);
    }
  });

  it("prints the way the card says now: an older cart and crafted values change nothing", async () => {
    const red = await variantOf(COLOURS.red);
    const card = await prisma.stockItem.findUniqueOrThrow({ where: { id: red.itemId } });
    const attributes = card.attributes as object;
    const printed = async (extra: object) => {
      const b = shopBody(red.id, 1, { widthCm: 17, heightCm: 2.5 });
      Object.assign(b.lines[0]!.quote.zones[0]!, extra);
      const res = await runShopCheckout(b, SHOP_ENV, { payOnDelivery: true });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const { orderId, total } = res.body as { orderId: string; total: number };
      orderIds.push(orderId);
      expect(total).toBe(220);
      const line = await prisma.orderLine.findFirstOrThrow({ where: { orderId } });
      const uv = parseUvLineData(line.uvLineData)!;
      const { whiteLayers, varnish, primer } = uv.zones[0]!;
      const technique = uv.technique ?? "direct";
      const kept = (line.shopLineData as { quote: { technique?: string; zones: object[] } }).quote;
      expect(kept.technique ?? "direct").toBe(technique);
      // (UV-DTF: the engine itself always adds the varnish film.)
      expect(kept.zones[0]).toMatchObject(technique === "transfer" ? { whiteLayers, primer } : { whiteLayers, varnish, primer });
      return { technique, whiteLayers, varnish, primer };
    };
    for (const extra of [{ whiteLayers: 5 }, { varnish: true }, { primer: true }]) {
      expect(await printed(extra), JSON.stringify(extra)).toEqual({ technique: "direct", whiteLayers: 1, varnish: false, primer: false });
    }
    try {
      await prisma.stockItem.update({ where: { id: card.id }, data: { attributes: { ...attributes, uvWhiteLayers: 2, uvPrimer: true } } });
      expect(await printed({})).toEqual({ technique: "direct", whiteLayers: 2, varnish: false, primer: true });
      await prisma.stockItem.update({ where: { id: card.id }, data: { attributes: { ...attributes, uvDtf: true } } });
      expect(await printed({})).toMatchObject({ technique: "transfer", whiteLayers: 2 });
    } finally {
      await prisma.stockItem.update({ where: { id: card.id }, data: { attributes } });
    }
  });

  it("«Repetă comanda»: the Studio's file is good for the colour it was made for only", async () => {
    const red = await variantOf(COLOURS.red);
    const black = await variantOf(COLOURS.black);
    const customer = await prisma.shopCustomer.create({ data: { email: `it-thermos-${stamp}@example.test` } });
    const run = (raw: unknown) => runShopCheckout(raw, SHOP_ENV, { payOnDelivery: true, customerId: customer.id });
    const placed = async (raw: unknown): Promise<number> => {
      const res = await run(raw);
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      const b = res.body as { orderId: string; orderNumber: number };
      orderIds.push(b.orderId);
      return b.orderNumber;
    };
    try {
      const bodyWithKey = (n: string) => {
        const b = shopBody(red.id, 1, { widthCm: 17, heightCm: 2.5 });
        b.lines[0]!.files[0]!.fileKey = `uploads/${Date.now()}-${n}${stamp}-thermos-layout.png`;
        return b;
      };
      // An order from before the release: its approval has no variant.
      const first = await placed(bodyWithKey("a"));
      const line = (await repeatAccountOrder(customer.id, first, "ro"))!.lines[0]!;
      expect(line).toMatchObject({ quote: { variantId: red.id }, studioFile: { editor: "thermos", variantId: red.id } });
      expect(line.design).toBeUndefined();
      const cart = (l: typeof line, change: object = {}) => ({
        ...shopBody(red.id, 1, {}),
        lines: [checkoutLine({ ...l, id: "x", addedAt: 1, quote: { ...l.quote, ...change } as typeof l.quote })],
      });
      const start = await balances();
      // Another colour with the same file, with nothing in the request that says where the file comes from.
      expect(JSON.stringify(cart(line))).not.toContain("studioFile");
      expect(await run(cart(line, { variantId: black.id }))).toMatchObject({ status: 422, body: { error: "line_unavailable", index: 0, code: "studio_file_other_variant" } });
      expect(await balances()).toEqual(start);
      // Unchanged, and another quantity.
      const again = await placed(cart(line));
      await placed(cart(line, { quantity: 2 }));
      // A repeat of the repeat knows it too, also one made before lines kept it.
      for (const old of [false, true]) {
        if (old) {
          const ol = await prisma.orderLine.findFirstOrThrow({ where: { order: { orderNumber: again } } });
          const data = { ...(ol.shopLineData as Record<string, unknown>) };
          expect(data.studioFile).toEqual({ editor: "thermos", variantId: red.id });
          delete data.studioFile;
          await prisma.orderLine.update({ where: { id: ol.id }, data: { shopLineData: data as Prisma.InputJsonValue } });
        }
        const twice = (await repeatAccountOrder(customer.id, again, "ro"))!.lines[0]!;
        expect(twice.studioFile).toEqual({ editor: "thermos", variantId: red.id });
        expect(await run(cart(twice, { variantId: black.id }))).toMatchObject({ status: 422, body: { code: "studio_file_other_variant" } });
      }
      // The customer's own file goes on any colour.
      const own = bodyWithKey("b");
      delete (own.lines[0] as { design?: unknown }).design;
      const ownLine = (await repeatAccountOrder(customer.id, await placed(own), "ro"))!.lines[0]!;
      expect(ownLine.studioFile).toBeUndefined();
      await placed(cart(ownLine, { variantId: black.id }));
    } finally {
      await prisma.order.updateMany({ where: { shopCustomerId: customer.id }, data: { shopCustomerId: null } });
      await prisma.shopCustomer.delete({ where: { id: customer.id } });
    }
  });

  it("refuses a bigger print, a second zone and the hidden variant; nothing is created or written off", async () => {
    const red = await variantOf(COLOURS.red);
    const hidden = await variantOf(COLOURS.hidden);
    const start = await balances();
    const orders = await prisma.order.count({ where: { source: "shop" } });
    const run = (raw: unknown) => runShopCheckout(raw, SHOP_ENV, { payOnDelivery: true });
    for (const size of [{ widthCm: 20, heightCm: 18 }, { widthCm: 17, heightCm: 2.6 }, { widthCm: 2.5, heightCm: 17 }]) {
      expect(await run(shopBody(red.id, 1, size))).toMatchObject({ status: 422, body: { code: "uv_zone_size_mismatch" } });
    }
    // No size at all cannot be priced.
    expect((await run(shopBody(red.id, 1, {}))).status).toBe(422);
    const two = shopBody(red.id, 1, { widthCm: 17, heightCm: 2.5 });
    const zone = two.lines[0]!.quote.zones[0]!;
    two.lines[0]!.quote.zones.push({ ...zone, id: "back", placement: "back" });
    expect(await run(two)).toMatchObject({ status: 422, body: { code: "uv_zone_side_unavailable" } });
    expect((await run(shopBody(hidden.id, 1, { widthCm: 17, heightCm: 2.5 }))).status).toBe(422);
    expect(await balances()).toEqual(start);
    expect(await prisma.order.count({ where: { source: "shop" } })).toBe(orders);
  });

  it("more than the shelf holds: taken as an order to procure, the balance untouched (as every other product)", async () => {
    const black = await variantOf(COLOURS.black);
    const start = await balances();
    const res = await runShopCheckout(shopBody(black.id, 60, { widthCm: 17, heightCm: 2.5 }), SHOP_ENV, { payOnDelivery: true });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const id = (res.body as { orderId: string }).orderId;
    orderIds.push(id);
    const order = await prisma.order.findUniqueOrThrow({ where: { id } });
    expect(order.needsProcurement).toBe(true);
    expect(JSON.stringify(order.procurementMeta)).toContain(black.id);
    expect(await balances()).toEqual(start);
    // With the stock switch on the shop stops it instead.
    const checked = await runShopCheckout(shopBody(black.id, 60, { widthCm: 17, heightCm: 2.5 }), { ...SHOP_ENV, SHOP_STOCK_CHECK: "1" }, { payOnDelivery: true });
    expect(checked).toMatchObject({ status: 422, body: { reason: "out_of_stock", available: start.black } });
  });

  describe("«Показывать на сайте» on the two thermos cards", () => {
    const SLUG = "termos-afisaj-temperatura";
    const itemId = async (sku: string) => (await prisma.stockItem.findUniqueOrThrow({ where: { sku } })).id;
    const show = async (sku: string, visible: boolean) => saveShopListing(await itemId(sku), { ...EMPTY_SHOP_LISTING, visible });
    const listed = async () => {
      const c = await loadShopCatalog("ru");
      return { colours: c.products.find((p) => p.slug === SLUG)?.variants.map((v) => v.label), category: c.categories.some((x) => x.slug === "termosuri") };
    };
    const quoteOf = async (id: string) => (await quotePublicLines([shopBody(id, 1, { widthCm: 17, heightCm: 2.5 }).lines[0]!.quote], "ro")).lines[0]!;
    const order = (id: string) => runShopCheckout(shopBody(id, 1, { widthCm: 17, heightCm: 2.5 }), SHOP_ENV, { payOnDelivery: true });
    afterEach(() => prisma.stockItem.updateMany({ where: { sku: { in: ["VR-TERMOS-TEMP", "LP-TERMOS-500"] } }, data: { shopListing: Prisma.DbNull } }));

    it("hiding «Smart» takes red, gold and black out of the shop, the quote, the checkout and repeats; white stays", async () => {
      const v = Object.fromEntries(await Promise.all((["white", "red", "gold", "black"] as const).map(async (c) => [c, (await variantOf(COLOURS[c])).id] as const)));
      const customer = await prisma.shopCustomer.create({ data: { email: `it-hidden-${stamp}@example.test` } });
      try {
        const numbers: number[] = [];
        for (const c of ["white", "red"]) {
          const res = await runShopCheckout(shopBody(v[c]!, 1, { widthCm: 17, heightCm: 2.5 }), SHOP_ENV, { payOnDelivery: true, customerId: customer.id });
          expect(res.status, JSON.stringify(res.body)).toBe(201);
          const b = res.body as { orderId: string; orderNumber: number };
          orderIds.push(b.orderId);
          numbers.push(b.orderNumber);
        }
        expect(await listed()).toEqual({ colours: ["Белый", "Красный", "Золотой", "Чёрный"], category: true });
        await show("LP-TERMOS-500", false);
        expect(await listed()).toEqual({ colours: ["Белый"], category: true });
        const start = await balances();
        for (const c of ["red", "gold", "black"]) {
          expect(await quoteOf(v[c]!), c).toMatchObject({ ok: false, code: "shop_item_hidden" });
          expect(await order(v[c]!), c).toMatchObject({ status: 422, body: { error: "line_unavailable", code: "shop_item_hidden" } });
        }
        expect(await balances()).toEqual(start);
        expect(await quoteOf(v.white!)).toMatchObject({ ok: true, total: 220 });
        expect(await repeatAccountOrder(customer.id, numbers[1]!, "ro")).toEqual({ lines: [], skipped: 1 });
        expect((await repeatAccountOrder(customer.id, numbers[0]!, "ro"))!.lines).toHaveLength(1);
        await show("LP-TERMOS-500", true);
        expect(await listed()).toEqual({ colours: ["Белый", "Красный", "Золотой", "Чёрный"], category: true });
        expect(await quoteOf(v.red!)).toMatchObject({ ok: true, total: 220 });
      } finally {
        await prisma.order.updateMany({ where: { shopCustomerId: customer.id }, data: { shopCustomerId: null } });
        await prisma.shopCustomer.delete({ where: { id: customer.id } });
      }
    });

    it("hiding both removes the product and its category; the cards say so, and show the link again after", async () => {
      const ids = [await itemId("VR-TERMOS-TEMP"), await itemId("LP-TERMOS-500")];
      for (const [i, own] of [["Белый"], ["Красный", "Золотой", "Чёрный"]].entries()) {
        const e = await loadShopListingEditor(ids[i]!);
        expect(e).toMatchObject({ state: "on", slug: SLUG, codeProduct: { slug: SLUG, options: 4 } });
        expect(e.url).toMatch(new RegExp(`/p/${SLUG}$`));
        expect(e.codeProduct!.own.map((o) => o.ru)).toEqual(own);
      }
      await show("LP-TERMOS-500", false);
      expect((await loadShopListingEditor(ids[0]!)).state).toBe("on");
      expect(await loadShopListingEditor(ids[1]!)).toMatchObject({ state: "hidden", url: null });
      await show("VR-TERMOS-TEMP", false);
      expect(await listed()).toEqual({ colours: undefined, category: false });
      const states = (await loadCategoryShopStates("thermoses")).filter((x) => ids.includes(x.itemId));
      expect(states.map((x) => x.state)).toEqual(["hidden", "hidden"]);
      for (const sku of ["VR-TERMOS-TEMP", "LP-TERMOS-500"]) await show(sku, true);
      expect((await listed()).colours).toHaveLength(4);
    });

    it("the walk-in page goes by the stock card: hidden on anvi.md still sells there, a switched-off item does not", async () => {
      for (const sku of ["VR-TERMOS-TEMP", "LP-TERMOS-500"]) await show(sku, false);
      expect((await loadWalkInThermos()).ru[0]!.variants).toHaveLength(4);
      const red = await variantOf(COLOURS.red);
      const body = {
        productType: "thermos",
        phone: `+3736${stamp}9`,
        thermosVariantId: red.id,
        quantity: 1,
        file: { fileName: "termos.png", fileUrl: "uploads/1778657608040-zAnrGJal-termos.png" },
        consent: orderConsentPayload(),
      };
      const res = await createPublicOrder(req("/api/orders", "POST", body));
      const made = (await res.json()) as { id: string };
      expect(res.status, JSON.stringify(made)).toBe(201);
      orderIds.push(made.id);
      expect(Number((await prisma.order.findUniqueOrThrow({ where: { id: made.id } })).price)).toBe(220);
      await prisma.stockItem.update({ where: { sku: "LP-TERMOS-500" }, data: { isActive: false } });
      try {
        expect((await loadWalkInThermos()).ru[0]!.variants).toHaveLength(1);
        expect((await createPublicOrder(req("/api/orders", "POST", body))).status).toBe(400);
      } finally {
        await prisma.stockItem.update({ where: { sku: "LP-TERMOS-500" }, data: { isActive: true } });
      }
    });
  });

  describe("walk-in page (POST /api/orders, productType thermos)", () => {
    const userIds: string[] = [];
    const clientIds: string[] = [];
    const tokens = { dealer: "", retail: "", staff: "" };
    const KEY = "uploads/1778657608040-zAnrGJal-termos.png";
    const walkIn = (variantId: string, over: Record<string, unknown> = {}) => ({
      productType: "thermos",
      phone: `+3736${stamp}9`,
      thermosVariantId: variantId,
      quantity: 1,
      file: { fileName: "termos.png", fileUrl: KEY },
      consent: orderConsentPayload(),
      ...over,
    });
    // Each call from its own address: the limiter counts orders per IP.
    let ip = 0;
    const post = (body: unknown) => {
      const r = req("/api/orders", "POST", body);
      r.headers.set("x-forwarded-for", `198.51.100.${++ip}`);
      return createPublicOrder(r);
    };
    const created = async (res: Response) => {
      const body = (await res.json()) as { id: string };
      expect(res.status, JSON.stringify(body)).toBe(201);
      orderIds.push(body.id);
      const order = await prisma.order.findUniqueOrThrow({ where: { id: body.id }, include: { orderLines: { include: { files: true } } } });
      return { body, order, line: order.orderLines[0]!, uv: parseUvLineData(order.orderLines[0]!.uvLineData)! };
    };

    beforeAll(async () => {
      for (const isDealer of [true, false]) {
        const client = await prisma.studioCustomer.create({
          data: { kind: "INDIVIDUAL", phone: `+3739${stamp}${isDealer ? 1 : 2}`, personName: `IT walk-in ${stamp}`, isDealer },
        });
        const user = await prisma.user.create({
          data: { name: `it-walkin-${isDealer}-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: client.id },
        });
        clientIds.push(client.id);
        userIds.push(user.id);
        tokens[isDealer ? "dealer" : "retail"] = await createSession(user.id);
      }
      const staff = await prisma.user.create({ data: { name: `it-walkin-staff-${stamp}@anvi.test`, role: "admin", password: hashPassword("x") } });
      userIds.push(staff.id);
      tokens.staff = await createSession(staff.id);
    });
    afterAll(async () => {
      await prisma.stockMovement.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { OR: [{ id: { in: orderIds } }, { createdBy: { in: userIds } }] } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.studioCustomer.deleteMany({ where: { id: { in: clientIds } } });
    });
    beforeEach(() => {
      cookieJar.customer = null;
      cookieJar.admin = null;
    });

    it("guest: 220 with the print, the line staff would make, stock written off and given back in the trash", async () => {
      const gold = await variantOf(COLOURS.gold);
      const start = await balances();
      const { body, order, line, uv } = await created(await post(walkIn(gold.id, { quantity: 2, notes: "до пятницы" })));
      expect(Object.keys(body).sort()).toEqual(["id", "orderNumber", "publicToken"]);
      expect(await balances()).toEqual({ ...start, gold: start.gold - 2 });
      expect(order).toMatchObject({ status: "NEW", isWorkshop: false, createdBy: null, needsProcurement: false, productType: "uv_print", notes: "до пятницы" });
      expect(Number(order.price)).toBe(440);
      expect(order.consentAt).not.toBeNull();
      expect(order.consentVersion).toBe(orderConsentPayload().version);
      expect(uv.quantity).toBe(2);
      expect(uv.item).toMatchObject({ variantId: gold.id, categoryCode: "thermoses" });
      expect(uv.zones).toHaveLength(1);
      expect(uv.zones[0]).toMatchObject({ id: "main", widthCm: 17, heightCm: 2.5, whiteLayers: 1, varnish: false, includedInItem: true });
      expect(line.files).toMatchObject([{ fileUrl: KEY, copies: 2, color: "color", paperType: "uv:main" }]);

      // Exactly the line of a staff order.
      cookieJar.admin = tokens.staff;
      const staff = await createAdminOrder(
        req("/api/admin/orders", "POST", {
          phone: `+3736${stamp}9`,
          lines: [
            {
              productType: "uv_print",
              uv: { source: "stock", variantId: gold.id, quantity: 2, zones: [{ id: "main", placement: "front", widthCm: 17, heightCm: 2.5, whiteLayers: 1, varnish: false, primer: false }] },
              files: [{ fileName: "termos.png", fileUrl: KEY, copies: 2, color: "color", paperType: "uv:main" }],
            },
          ],
        }),
      );
      const made = await created(staff);
      expect(made.line.uvLineData).toEqual(line.uvLineData);
      expect(made.line.stockVariantId).toBe(line.stockVariantId);

      for (const id of [order.id, made.order.id]) expect((await trashOrder(req(`/api/orders/${id}`, "DELETE"), ctx(id))).status).toBeLessThan(300);
      expect(await balances()).toEqual(start);
    });

    it("the page's own layout is named by order, thermos, colour and SKU", async () => {
      const gold = await variantOf(COLOURS.gold);
      const fileUrl = "uploads/1778657608040-zAnrGJal-thermos-layout-1796997067130.png";
      const { order, line } = await created(
        await post(walkIn(gold.id, { file: { fileName: "thermos-layout-1796997067130.png", fileUrl } })),
      );
      expect(line.files[0]!.fileUrl).toBe(fileUrl);
      expect(line.files[0]!.fileName).toMatch(new RegExp(`^${order.orderNumber}-1_[a-z0-9-]*termos[a-z0-9-]*-auriu_${COLOURS.gold}\\.png$`));
    });

    it("more than the shelf holds waits for procurement, the balance untouched", async () => {
      const black = await variantOf(COLOURS.black);
      const start = await balances();
      const { order } = await created(await post(walkIn(black.id, { quantity: 60 })));
      expect(order.needsProcurement).toBe(true);
      expect(JSON.stringify(order.procurementMeta)).toContain(black.id);
      expect(await balances()).toEqual(start);
    });

    it("dealer 130 to the workshop, retail customer 220 — phone, client and price from the session", async () => {
      const red = await variantOf(COLOURS.red);
      const dealerPrice = Number(red.dealerPrice);
      expect(dealerPrice).toBeLessThan(220);
      cookieJar.customer = tokens.dealer;
      const dealer = await created(await post(walkIn(red.id, { phone: "+37399999999" })));
      expect(dealer.order).toMatchObject({ status: "SENT_TO_WORKSHOP", isWorkshop: true, clientId: clientIds[0], createdBy: userIds[0], phone: `+3739${stamp}1`, consentAt: null });
      expect(Number(dealer.order.price)).toBe(dealerPrice);
      cookieJar.customer = tokens.retail;
      const retail = await created(await post(walkIn(red.id)));
      expect(retail.order).toMatchObject({ status: "NEW", isWorkshop: false, clientId: clientIds[1] });
      expect(Number(retail.order.price)).toBe(220);
    });

    it("forged bodies create nothing: another price, size, line, variant, file or amount", async () => {
      const gold = await variantOf(COLOURS.gold);
      const hidden = await variantOf(COLOURS.hidden);
      const category = await prisma.stockCategory.findUniqueOrThrow({ where: { code: "thermoses" } });
      const others = await prisma.stockCategory.create({ data: { code: `it-walkin-${stamp}`, kind: "product", nameRu: "x", nameRo: "x", nameEn: "x", unit: "pcs", printMethods: ["uv"] } });
      const sku = (n: string) => `IT-WALKIN-${n}-${stamp}`;
      // A UV item of another category, and a thermos the public product does not sell.
      const made = await Promise.all(
        [[others.id, sku("UV")], [category.id, sku("THERMOS")]].map(([categoryId, s]) =>
          prisma.stockItem.create({
            data: { categoryId: categoryId!, sku: s!, nameRu: "x", nameRo: "x", nameEn: "x", attributes: ATTRS, variants: { create: { sku: s!, sellPrice: 1, stockQuantity: 5 } } },
            include: { variants: true },
          }),
        ),
      );
      const start = await balances();
      const orders = await prisma.order.count();
      try {
        const zone = { id: "main", placement: "front", widthCm: 5, heightCm: 2, whiteLayers: 1, varnish: false, primer: false };
        const uv = { source: "stock", variantId: gold.id, quantity: 1, zones: [zone] };
        const bad: [string, unknown][] = [
          ["price", walkIn(gold.id, { price: 1 })],
          ["zones", walkIn(gold.id, { zones: [zone] })],
          ["uv", walkIn(gold.id, { uv })],
          ["size", walkIn(gold.id, { widthCm: 20, heightCm: 20 })],
          ["customerType", walkIn(gold.id, { customerType: "dealer" })],
          ["lines", walkIn(gold.id, { lines: [{ productType: "uv_print", uv, files: [] }] })],
          ["hidden variant", walkIn(hidden.id)],
          ["another category", walkIn(made[0]!.variants[0]!.id)],
          ["another thermos", walkIn(made[1]!.variants[0]!.id)],
          ["unknown variant", walkIn("7c9e6679-7425-40de-944b-e07fc1f90ae7")],
          ["quantity 0", walkIn(gold.id, { quantity: 0 })],
          ["quantity 1.5", walkIn(gold.id, { quantity: 1.5 })],
          ["over the guest cap", walkIn(gold.id, { quantity: 1001 })],
          ["phone", walkIn(gold.id, { phone: "Naddy Instagram" })],
          ["no phone", walkIn(gold.id, { phone: undefined })],
          ["file link", walkIn(gold.id, { file: { fileName: "a.png", fileUrl: "https://example.com/a.png" } })],
          ["file of an order", walkIn(gold.id, { file: { fileName: "a.png", fileUrl: "shop-orders/1778657608040-zAnrGJal-a.png" } })],
          ["no file", walkIn(gold.id, { file: undefined })],
          ["plain uv_print", { phone: `+3736${stamp}9`, productType: "uv_print", uv, files: [{ fileName: "a.png", fileUrl: KEY, copies: 1, color: "color" }] }],
        ];
        for (const [what, body] of bad) {
          const res = await post(body);
          expect(res.status, what).toBe(400);
          expect(await res.text(), what).not.toMatch(/cost|130/i);
        }
        expect(await prisma.order.count()).toBe(orders);
        expect(await balances()).toEqual(start);
      } finally {
        await prisma.stockItem.deleteMany({ where: { id: { in: made.map((i) => i.id) } } });
        await prisma.stockCategory.delete({ where: { id: others.id } });
      }
    });

    it("the order limit per address covers it", async () => {
      const body = walkIn("7c9e6679-7425-40de-944b-e07fc1f90ae7");
      let last = 0;
      for (let i = 0; i < 200 && last !== 429; i++) {
        const r = req("/api/orders", "POST", body);
        r.headers.set("x-forwarded-for", `203.0.113.${Number(stamp) % 250}`);
        last = (await createPublicOrder(r)).status;
      }
      expect(last).toBe(429);
    });

    it("the page's product: four colours at 220 in each language, no cost, dealer price or internal name", async () => {
      const products = await loadWalkInThermos();
      expect(products.ru[0]!.variants.map((v) => v.price)).toEqual([220, 220, 220, 220]);
      expect(products.ro[0]!.variants.map((v) => v.label)).toEqual(["Alb", "Roșu", "Auriu", "Negru"]);
      expect(products.en[0]!.variants).toHaveLength(4);
      const text = JSON.stringify(products);
      expect(text).not.toMatch(/cost|dealer|purchase|VALRIDI|LUNPRIM/i);
      expect(text).not.toMatch(/\b(130|170)\b/);
    });
  });
});
