/**
 * Mouse pads: the seed (one card, the owner's price and count from the
 * arguments, opening stock once), order #11978's case (a paper line turned
 * into a pad, its file kept, stock taken once and returned), the exact
 * 24 × 20 file rule, a dealer without a dealer price, the board facts (the
 * sheet from the card) and the shop refusing a pad.
 *
 * Route handlers run in-process with real sessions against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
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
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { DELETE as deleteOrder } from "@/app/api/orders/[id]/route";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { POST as cancelCabinetOrder } from "@/app/api/cabinet/orders/[id]/cancel/route";
import { POST as createPublicOrder } from "@/app/api/orders/route";
import { orderConsentPayload } from "@/lib/orderConsent";
import { fetchWorkshopBoardData } from "@/lib/fetchWorkshopBoardData";
import { loadSublimationCatalog } from "@/lib/sublimation/sublimationCatalog";
import type { SublimationLineData } from "@/lib/sublimation/types";
import type { SublimationLineFacts } from "@/lib/workshopBoard/types";
import { MOUSE_PAD, seedMousePads } from "../../scripts/seed-mouse-pads";
import { deleteLocalFile, saveLocalFile } from "@/lib/local-storage";
import { EMPTY_SHOP_LISTING } from "@/lib/storefront/shopListing";
import { runShopCheckout } from "@/lib/shop/checkout";
import { SHOP_ITEM_HIDDEN_CODE } from "@/lib/shop/listingGate";
import { loadShopCatalog } from "@/lib/storefront/catalog";
import { saveShopListing } from "@/lib/storefront/shopListingAdmin";

function req(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const stamp = `${Date.now()}`.slice(-7);
const phone = `+3737${stamp}6`;

/** Made-up numbers of this test, not the studio's prices. */
const PRICE = 111;
const DEALER_PRICE = 77;
const COUNT = 25;

describe.skipIf(!isLocalDb)("integration: mouse pads", () => {
  let staffId: string;
  let staffToken: string;
  let dealerCustomerId: string;
  let dealerUserId: string;
  let dealerToken: string;
  let pad: string;
  let padItem: string;
  let stockBefore: string;
  let pricesBefore: { sellPrice: unknown; dealerPrice: unknown };
  const orderIds: string[] = [];
  const keys: string[] = [];

  const stock = async (): Promise<number> =>
    Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id: pad } })).stockQuantity);
  /** A stored picture of these pixels, as the upload leaves it. */
  const picture = async (name: string, width: number, height: number) => {
    const key = `uploads/1700000000000-itPad${stamp}-${name}`;
    await saveLocalFile(key, await sharp({ create: { width, height, channels: 3, background: "#3366aa" } }).jpeg().toBuffer());
    keys.push(key);
    return { fileName: name, fileUrl: key, copies: 1, color: "color" as const, paperType: "sublimation" };
  };
  const padLine = async (quantity: number, name = "pad.jpg", width = 2835, height = 2362) => ({
    productType: "sublimation_print",
    sublimation: { variantId: pad, quantity },
    files: [await picture(name, width, height)],
  });
  const lineOf = (orderId: string) => prisma.orderLine.findFirstOrThrow({ where: { orderId }, include: { files: true } });
  const staffOrder = async (line: unknown) => {
    const res = await createAdminOrder(req("/api/admin/orders", "POST", { phone, lines: [line] }));
    const body = (await res.json()) as { id: string; orderNumber: number; code?: string };
    if (body.id) orderIds.push(body.id);
    return { status: res.status, body };
  };
  const soldOf = async (orderId: string): Promise<number> =>
    (await prisma.stockMovement.findMany({ where: { orderId, variantId: pad } })).reduce((n, m) => n + Number(m.delta), 0);

  beforeAll(async () => {
    const staff = await prisma.user.create({
      data: { name: `it-pad-${stamp}@anvi.test`, role: "superadmin", password: hashPassword("x") },
    });
    staffId = staff.id;
    staffToken = await createSession(staff.id);
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3739${stamp}6`, personName: `IT pad ${stamp}`, isDealer: true },
    });
    dealerCustomerId = customer.id;
    const dealer = await prisma.user.create({
      data: { name: `it-pad-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: customer.id },
    });
    dealerUserId = dealer.id;
    dealerToken = await createSession(dealer.id);
  });

  beforeEach(() => {
    cookieJar.admin = staffToken;
    cookieJar.customer = null;
  });

  afterAll(async () => {
    cookieJar.admin = staffToken;
    for (const id of orderIds) await deleteOrder(req(`/api/orders/${id}`, "DELETE"), ctx(id)).catch(() => {});
    await prisma.order.deleteMany({ where: { OR: [{ id: { in: orderIds } }, { clientId: dealerCustomerId }] } });
    if (pad) {
      await prisma.stockVariant.update({ where: { id: pad }, data: { stockQuantity: stockBefore, ...(pricesBefore as object) } });
    }
    await prisma.user.deleteMany({ where: { id: { in: [dealerUserId, staffId] } } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealerCustomerId } });
    for (const k of keys) await deleteLocalFile(k);
    await prisma.$disconnect();
  });

  it("seed: refuses to write without the price or the count; a dry run writes nothing; one card, the opening stock once", async () => {
    const none = { sellPrice: null, dealerPrice: null, onShelf: null };
    await expect(seedMousePads(prisma, true, none)).rejects.toThrow("--price");
    await expect(seedMousePads(prisma, true, { ...none, sellPrice: PRICE })).rejects.toThrow("--count");
    await expect(seedMousePads(prisma, true, { ...none, onShelf: COUNT })).rejects.toThrow("--price");
    const was = await prisma.stockItem.count({ where: { sku: MOUSE_PAD.sku } });
    const dry = await seedMousePads(prisma, false, none);
    expect(dry.join(" ")).toContain("mouse_pads");
    expect(await prisma.stockItem.count({ where: { sku: MOUSE_PAD.sku } })).toBe(was);

    // The dealer price is left out: it stays empty.
    await seedMousePads(prisma, true, { sellPrice: PRICE, dealerPrice: null, onShelf: COUNT });
    const row = await prisma.stockVariant.findUniqueOrThrow({
      where: { sku: MOUSE_PAD.sku },
      include: { item: { include: { category: true, variants: true } } },
    });
    pad = row.id;
    padItem = row.itemId;
    stockBefore = row.stockQuantity.toString();
    pricesBefore = { sellPrice: row.sellPrice, dealerPrice: row.dealerPrice };
    expect(row.item.category.code).toBe("mouse_pads");
    expect(row.item.variants).toHaveLength(1);
    expect(row.item).toMatchObject({ nameRu: "Коврик для мыши 23,5 × 19,5 см", isSellable: false, isActive: true, shopListing: null });
    expect(row.item.attributes).toMatchObject({
      printWidthCm: 24,
      printHeightCm: 20,
      blankWidthCm: 23.5,
      blankHeightCm: 19.5,
      bleedMm: 2.5,
      sheetFormat: "a4",
    });
    expect([Number(row.purchaseCost), row.supplierCode]).toEqual([17, "SB-MP23-195-05"]);
    if (was === 0) {
      expect([Number(row.sellPrice), row.dealerPrice, Number(row.stockQuantity)]).toEqual([PRICE, null, COUNT]);
      const moves = await prisma.stockMovement.findMany({ where: { variantId: pad } });
      expect(moves.map((m) => [m.kind, Number(m.delta)])).toEqual([["INVENTORY_ADJUSTMENT", COUNT]]);
    }

    // Again with other numbers: nothing is written.
    const moves = await prisma.stockMovement.count({ where: { variantId: pad } });
    const again = await seedMousePads(prisma, true, { sellPrice: 1, dealerPrice: 1, onShelf: 999 });
    expect(again.filter((l) => l.startsWith("+ "))).toEqual([]);
    const after = await prisma.stockVariant.findUniqueOrThrow({ where: { id: pad } });
    expect([after.stockQuantity.toString(), after.sellPrice, after.dealerPrice]).toEqual([stockBefore, row.sellPrice, row.dealerPrice]);
    expect(await prisma.stockMovement.count({ where: { variantId: pad } })).toBe(moves);

    await prisma.stockVariant.update({ where: { id: pad }, data: { stockQuantity: 20, sellPrice: PRICE, dealerPrice: null } });
    const { items } = await loadSublimationCatalog();
    expect(items.find((i) => i.id === pad)).toMatchObject({
      categoryCode: "mouse_pads",
      printArea: { widthCm: 24, heightCm: 20 },
      puzzle: { blank: { widthCm: 23.5, heightCm: 19.5 }, bleedMm: 2.5, sheet: "a4" },
      dealerPriceRequired: true,
    });
  });

  it("order #11978: a paper line with the 2835 × 2362 file becomes a pad; stock written off once, returned on delete", async () => {
    const before = await stock();
    const created = await staffOrder({
      productType: "paper_print",
      files: [{ ...(await picture("covoras 24x20.jpg", 2835, 2362)), paperType: "A4" }],
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.id;
    const paper = await lineOf(id);
    const fileId = paper.files[0]!.id;
    expect(await stock()).toBe(before);
    const edit = (quantity: number) =>
      patchAdminOrder(
        req(`/api/admin/orders/${id}`, "PATCH", {
          phone,
          lines: [
            {
              orderLineId: paper.id,
              productType: "sublimation_print",
              sublimation: { variantId: pad, quantity },
              files: [{ fileId, copies: quantity, paperType: "sublimation" }],
            },
          ],
        }),
        ctx(id),
      );
    const first = await edit(3);
    expect(first.status, await first.clone().text()).toBe(200);
    const line = await lineOf(id);
    expect([line.id, line.productType, line.files.map((f) => f.id)]).toEqual([paper.id, "sublimation_print", [fileId]]);
    const data = line.sublimationLineData as unknown as SublimationLineData;
    expect(data.item?.categoryCode).toBe("mouse_pads");
    expect(data.printSize).toEqual({ widthCm: 24, heightCm: 20 });
    expect(data.blankSize).toEqual({ widthCm: 23.5, heightCm: 19.5 });
    expect(data.pricing.totalSellPriceMdl).toBe(3 * PRICE);
    expect([await stock(), await soldOf(id)]).toEqual([before - 3, -3]);
    // Saved again: not written off twice.
    expect((await edit(3)).status).toBe(200);
    expect([await stock(), await soldOf(id)]).toEqual([before - 3, -3]);

    // Board: the file size, the pad and the sheet the card says now.
    await prisma.order.update({ where: { id }, data: { isWorkshop: true, status: "SENT_TO_WORKSHOP" } });
    const facts = async () => {
      const board = await fetchWorkshopBoardData({ id: staffId, role: "superadmin" } as never, { search: String(created.body.orderNumber) });
      return board.sections.flatMap((s) => s.groups.flatMap((g) => g.lines)).find((l) => l.orderId === id)!.facts.data as SublimationLineFacts;
    };
    expect(await facts()).toMatchObject({
      categoryCode: "mouse_pads",
      printSize: { widthCm: 24, heightCm: 20 },
      blankSize: { widthCm: 23.5, heightCm: 19.5 },
      sheet: "a4",
    });
    const card = await prisma.stockItem.findUniqueOrThrow({ where: { id: padItem } });
    await prisma.stockItem.update({ where: { id: padItem }, data: { attributes: { ...(card.attributes as object), sheetFormat: "a3" } } });
    try {
      expect((await facts()).sheet).toBe("a3");
    } finally {
      await prisma.stockItem.update({ where: { id: padItem }, data: { attributes: card.attributes as object } });
    }

    const gone = await deleteOrder(req(`/api/orders/${id}`, "DELETE"), ctx(id));
    expect(gone.status, await gone.clone().text()).toBeLessThan(300);
    expect(await stock()).toBe(before);
  });

  it("the file must be 24 × 20: standing passes, other proportions are refused on a new order and on the type change", async () => {
    const before = await stock();
    const standing = await staffOrder(await padLine(1, "standing.jpg", 2362, 2835));
    expect(standing.status, JSON.stringify(standing.body)).toBe(201);
    expect(await stock()).toBe(before - 1);

    const wrong = await staffOrder(await padLine(1, "wide.jpg", 3000, 1500));
    expect([wrong.status, wrong.body.code]).toEqual([422, "artwork_size"]);

    const paper = await staffOrder({ productType: "paper_print", files: [{ ...(await picture("wide2.jpg", 3000, 1500)), paperType: "A4" }] });
    const line = await lineOf(paper.body.id);
    const res = await patchAdminOrder(
      req(`/api/admin/orders/${paper.body.id}`, "PATCH", {
        phone,
        lines: [
          {
            orderLineId: line.id,
            productType: "sublimation_print",
            sublimation: { variantId: pad, quantity: 1 },
            files: [{ fileId: line.files[0]!.id, copies: 1, paperType: "sublimation" }],
          },
        ],
      }),
      ctx(paper.body.id),
    );
    expect([res.status, ((await res.json()) as { code?: string }).code]).toEqual([422, "artwork_size"]);
    expect((await lineOf(paper.body.id)).productType).toBe("paper_print");
    expect(await stock()).toBe(before - 1);
  });

  it("dealer: without a dealer price the line waits for the studio, never retail; with one it is priced", async () => {
    const order = async (quantity: number) => {
      cookieJar.customer = dealerToken;
      cookieJar.admin = null;
      const res = await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [await padLine(quantity)] }));
      const body = (await res.json()) as { id: string; price: number | null };
      expect(res.status, JSON.stringify(body)).toBe(201);
      orderIds.push(body.id);
      return body;
    };
    const waiting = await order(1);
    expect(waiting.price).toBeNull();
    const data = (await lineOf(waiting.id)).sublimationLineData as unknown as SublimationLineData;
    expect(data.pricing.priceNotSet).toBe(true);
    await prisma.stockVariant.update({ where: { id: pad }, data: { dealerPrice: DEALER_PRICE } });
    try {
      const before = await stock();
      const priced = await order(2);
      expect(priced.price).toBe(2 * DEALER_PRICE);
      expect(await stock()).toBe(before - 2);
      // The dealer cancels: the pads come back.
      const res = await cancelCabinetOrder(req(`/api/cabinet/orders/${priced.id}/cancel`, "POST", { reason: "test" }), ctx(priced.id));
      expect(res.status, await res.clone().text()).toBe(200);
      expect(await stock()).toBe(before);
    } finally {
      await prisma.stockVariant.update({ where: { id: pad }, data: { dealerPrice: null } });
    }
  });

  it("print.anvi.md: the walk-in pages do not take a pad under another product's name", async () => {
    const orders = await prisma.order.count();
    const before = await stock();
    const f = await picture("walkin.jpg", 2835, 2362);
    const file = { fileName: f.fileName, fileUrl: f.fileUrl };
    for (const body of [
      { productType: "puzzle", puzzleVariantId: pad, quantity: 1, file },
      { productType: "pillow", pillowVariantId: pad, quantity: 1, files: [{ side: "front", ...file }] },
      { productType: "sublimation_print", sublimation: { variantId: pad, quantity: 1 }, files: [f] },
    ]) {
      cookieJar.admin = null;
      const res = await createPublicOrder(req("/api/orders", "POST", { phone, consent: orderConsentPayload(), ...body }));
      expect(res.status, `${body.productType}: ${await res.clone().text()}`).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    }
    expect([await prisma.order.count(), await stock()]).toEqual([orders, before]);
  });

  it("anvi.md: a pad is not in the catalog, cannot be published and a cart with one is refused — with a listing stored too", async () => {
    const item = await prisma.stockItem.findUniqueOrThrow({ where: { id: padItem } });
    const listing = {
      ...EMPTY_SHOP_LISTING,
      visible: true,
      category: "cadouri" as const,
      slug: `covoras-it-${stamp}`,
      name: { ro: "Mousepad IT", ru: "Коврик IT", en: "" },
      optionLabel: { ro: "Alb", ru: "Белый", en: "" },
    };
    const refused = async () => {
      const catalog = await loadShopCatalog("ru");
      expect(JSON.stringify(catalog.products)).not.toContain(pad);
      expect(JSON.stringify(catalog.products)).not.toContain(listing.slug);
      const orders = await prisma.order.count();
      const f = await picture("shop.jpg", 2835, 2362);
      const r = await runShopCheckout(
        {
          customer: { name: `IT pad ${stamp}`, phone, email: `it-pad-${stamp}@example.test` },
          delivery: { method: "pickup" },
          locale: "ru",
          acceptTerms: true,
          total: PRICE,
          lines: [
            {
              title: "Коврик",
              quote: { kind: "sublimation", variantId: pad, quantity: 1 },
              files: [{ fileKey: f.fileUrl, fileName: f.fileName }],
            },
          ],
        },
        { NODE_ENV: "test" },
        { payOnDelivery: true },
      );
      expect(r.status, JSON.stringify(r.body)).toBeGreaterThanOrEqual(400);
      expect(JSON.stringify(r.body)).toContain(SHOP_ITEM_HIDDEN_CODE);
      expect(await prisma.order.count()).toBe(orders);
    };
    await refused();
    await prisma.stockItem.update({ where: { id: padItem }, data: { imageUrl: "catalog/stock/it-pad.png" } });
    try {
      await expect(saveShopListing(padItem, listing)).rejects.toThrow();
      await prisma.stockItem.update({ where: { id: padItem }, data: { shopListing: listing } });
      await refused();
    } finally {
      await prisma.stockItem.update({ where: { id: padItem }, data: { imageUrl: item.imageUrl } });
      await prisma.$executeRaw`UPDATE stock_items SET shop_listing = NULL WHERE id = ${padItem}`;
    }
  });
});
