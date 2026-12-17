/**
 * The photo puzzle as customers order it, in its three formats (classic PROMO,
 * heart, magnetic): the walk-in page (`POST /api/orders` with
 * `productType: "puzzle"`) and the shop's checkout with a Studio design.
 * The line is the sublimation puzzle staff create: priced by the server, the
 * print file frozen from the card, stock taken, the Studio file renamed. The
 * other puzzle formats are never sold this way.
 *
 * Route handlers run in-process against a LOCAL database; the puzzles are
 * seeded when missing (`scripts/seed-puzzles.ts`), their stock and the PROMO
 * card's listing are put back at the end.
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
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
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
import { orderConsentPayload } from "@/lib/orderConsent";
import { loadWalkInPuzzle } from "@/lib/puzzle/walkInProduct";
import { runShopCheckout } from "@/lib/shop/checkout";
import { loadShopCatalog } from "@/lib/storefront/catalog";
import { EMPTY_SHOP_LISTING } from "@/lib/storefront/shopListing";
import { movedShopSlug } from "@/lib/storefront/shopMovedSlug";
import type { SublimationLineData } from "@/lib/sublimation/types";
import { POST as createPublicOrder } from "@/app/api/orders/route";
import { PUZZLES, seedPuzzles } from "../../scripts/seed-puzzles";

const stamp = `${Date.now()}`.slice(-7);
const phone = `+3736${stamp}7`.slice(0, 12);
const PROMO = "PUZZLE-PROMO-A3-300";
const HEART = "PUZZLE-HEART-24X20";
const MAGNET = "PUZZLE-MAGNET-185X275";
const made = Date.now();
/** A print file as the Studio names it (`puzzle-layout-<ms>.png`). */
const studioKey = (n: string) => `uploads/${made}-itPz${n.slice(0, 4).padEnd(4, "x")}-puzzle-layout-${made}.png`;

function post(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/orders", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": `10.8.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}` }, body: JSON.stringify(body) });
}

describe.skipIf(!isLocalDb)("integration: the photo puzzle ordered by a customer", () => {
  const id = new Map<string, string>();
  const stockBefore = new Map<string, unknown>();
  let listingBefore: unknown = null;
  let promoItemId = "";
  const pricesBefore = new Map<string, unknown>();
  const shopCustomers: string[] = [];

  const stock = async (sku: string): Promise<number> => Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id: id.get(sku)! } })).stockQuantity);
  const lineOf = async (orderId: string) => {
    const o = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { orderLines: { include: { files: true } } } });
    return { order: o, line: o.orderLines[0]!, data: o.orderLines[0]!.sublimationLineData as unknown as SublimationLineData };
  };
  const walkIn = (more: Record<string, unknown> = {}) => ({
    productType: "puzzle",
    phone,
    puzzleVariantId: id.get(PROMO),
    quantity: 2,
    file: { fileName: `puzzle-layout-${made}.png`, fileUrl: studioKey("walk") },
    consent: orderConsentPayload(),
    ...more,
  });

  beforeAll(async () => {
    await seedPuzzles(prisma, true);
    const rows = await prisma.stockVariant.findMany({ where: { sku: { in: PUZZLES.map((p) => p.sku) } }, include: { item: true } });
    for (const r of rows) {
      id.set(r.sku, r.id);
      stockBefore.set(r.id, r.stockQuantity);
      if (r.sku === PROMO) {
        promoItemId = r.itemId;
        listingBefore = r.item.shopListing;
      }
    }
    // As on production: the cards and prices of the three formats (a local card may have been changed by hand).
    for (const [sku, sellPrice] of [[PROMO, 220], [HEART, 130], [MAGNET, 170]] as const) {
      const v = rows.find((r) => r.sku === sku)!;
      pricesBefore.set(v.id, v.sellPrice);
      await prisma.stockVariant.update({ where: { id: v.id }, data: { sellPrice, isActive: true } });
      await prisma.stockItem.update({ where: { id: v.itemId }, data: { isActive: true } });
    }
    // As on production: the card's «Показывать на сайте» was switched on before the product page existed.
    await prisma.stockItem.update({
      where: { id: promoItemId },
      data: { isActive: true, shopListing: { ...EMPTY_SHOP_LISTING, visible: true, category: "jocuri", slug: `puzzle-a3-it-${stamp}`, name: { ro: "Puzzle A3", ru: "Пазл A3", en: "Puzzle A3" }, publishedAt: "2026-12-15T10:00:00.000Z" } },
    });
  });

  beforeEach(async () => {
    await prisma.stockVariant.updateMany({ where: { id: { in: [...id.values()] } }, data: { stockQuantity: 10 } });
  });

  afterAll(async () => {
    const orders = (await prisma.order.findMany({ where: { phone }, select: { id: true } })).map((o) => o.id);
    await prisma.stockMovement.deleteMany({ where: { orderId: { in: orders } } });
    await prisma.order.deleteMany({ where: { id: { in: orders } } });
    for (const [v, q] of stockBefore) await prisma.stockVariant.update({ where: { id: v }, data: { stockQuantity: q as never } });
    for (const [v, p] of pricesBefore) await prisma.stockVariant.update({ where: { id: v }, data: { sellPrice: p as never } });
    if (listingBefore == null) await prisma.$executeRaw`UPDATE stock_items SET shop_listing = NULL WHERE id = ${promoItemId}`;
    else await prisma.stockItem.update({ where: { id: promoItemId }, data: { shopListing: listingBefore as never } });
    await prisma.shopCustomer.deleteMany({ where: { id: { in: shopCustomers } } });
    await prisma.$disconnect();
  });

  it("anvi.md shows one puzzle product with its three formats; the old published link leads to it", async () => {
    const catalog = await loadShopCatalog("ro");
    const puzzles = catalog.products.filter((p) => p.studioKind === "puzzle" || p.slug.startsWith("puzzle-a3-it"));
    expect(puzzles.map((p) => p.slug)).toEqual(["puzzle-cu-fotografie"]);
    const p = puzzles[0]!;
    expect(p).toMatchObject({ name: "Puzzle cu fotografia ta", fromPrice: 130, category: "cadouri", imagesOnly: true });
    expect(p.variants.map((v) => v.id)).toEqual([id.get(PROMO), id.get(HEART), id.get(MAGNET)]);
    expect(p.variants[0]).toMatchObject({ printCm: { widthCm: 29.6, heightCm: 41.1 }, blankCm: { widthCm: 29, heightCm: 40.5 }, bleedMm: 3, pieces: 300 });
    expect(p.variants[1]).toMatchObject({ price: 130, printCm: { widthCm: 24.6, heightCm: 20.6 }, blankCm: { widthCm: 24, heightCm: 20 }, bleedMm: 3, pieces: 52, shape: "heart" });
    expect(p.variants[2]).toMatchObject({ price: 170, printCm: { widthCm: 19.5, heightCm: 28.5 }, blankCm: { widthCm: 18.5, heightCm: 27.5 }, bleedMm: 5, pieces: 126 });
    for (const others of PUZZLES.filter((x) => !x.forShop)) expect(catalog.products.some((x) => x.variants.some((v) => v.id === id.get(others.sku))), others.sku).toBe(false);
    expect(await movedShopSlug(`puzzle-a3-it-${stamp}`)).toBe("puzzle-cu-fotografie");
    expect(await movedShopSlug("nu-exista")).toBeNull();
    const walk = await loadWalkInPuzzle();
    expect([walk.ro[0]?.name, walk.ru[0]?.name, walk.en[0]?.name]).toEqual(["Puzzle cu fotografia ta", "Пазл с вашим фото", "Puzzle with your photo"]);
    expect(walk.ru[0]!.variants.map((v) => v.label)).toEqual(["Классический 29 × 40,5 см, 300 деталей", "Сердце 24 × 20 см, 52 детали", "Магнитный 18,5 × 27,5 см, 126 деталей"]);
  });

  it("walk-in: a sublimation puzzle at 220 lei, the print file frozen from the card, stock taken, the Studio file renamed", async () => {
    const res = await createPublicOrder(post(walkIn()));
    expect(res.status, await res.clone().text()).toBe(201);
    const { id: orderId, orderNumber } = (await res.json()) as { id: string; orderNumber: number };
    const { order, line, data } = await lineOf(orderId);
    expect(line.productType).toBe("sublimation_print");
    expect(Number(order.price)).toBe(440);
    expect(order.status).toBe("NEW");
    expect(data).toMatchObject({ quantity: 2, printSize: { widthCm: 29.6, heightCm: 41.1 }, blankSize: { widthCm: 29, heightCm: 40.5 }, item: { sku: PROMO, categoryCode: "puzzles" } });
    expect(line.files.map((f) => f.paperType)).toEqual(["sublimation"]);
    expect(line.files[0]!.fileName).toBe(`${orderNumber}-1_puzzle-a3-29-40-5-cm-300-piese_${PROMO}.png`);
    expect(await stock(PROMO)).toBe(8);
  });

  it("walk-in: the heart and the magnetic puzzle, each on its card at its price and print file", async () => {
    for (const [sku, total, printSize, blankSize] of [
      [HEART, 260, { widthCm: 24.6, heightCm: 20.6 }, { widthCm: 24, heightCm: 20 }],
      [MAGNET, 340, { widthCm: 19.5, heightCm: 28.5 }, { widthCm: 18.5, heightCm: 27.5 }],
    ] as const) {
      const res = await createPublicOrder(post(walkIn({ puzzleVariantId: id.get(sku), file: { fileName: `puzzle-layout-${made}.png`, fileUrl: studioKey(sku.slice(7, 11)) } })));
      expect(res.status, await res.clone().text()).toBe(201);
      const { id: orderId } = (await res.json()) as { id: string };
      const { order, line, data } = await lineOf(orderId);
      expect(line.productType, sku).toBe("sublimation_print");
      expect(Number(order.price), sku).toBe(total);
      expect(data, sku).toMatchObject({ quantity: 2, printSize, blankSize, item: { sku, categoryCode: "puzzles" } });
      expect(await stock(sku), sku).toBe(8);
    }
  });

  it("walk-in refuses another puzzle format, a PDF, two files, a price and too many for a guest", async () => {
    for (const [what, body] of [
      ["other format", walkIn({ puzzleVariantId: id.get("PUZZLE-A3-42X30") })],
      ["magnet A3", walkIn({ puzzleVariantId: id.get("PUZZLE-MAGNET-A3-277X307") })],
      ["heart pdf", walkIn({ puzzleVariantId: id.get(HEART), file: { fileName: "a.pdf", fileUrl: "uploads/1762250000000-itPzlPdf-a.pdf" } })],
      ["pdf", walkIn({ file: { fileName: "a.pdf", fileUrl: "uploads/1762250000000-itPzlPdf-a.pdf" } })],
      ["two files", walkIn({ files: [{ fileName: "a.png", fileUrl: studioKey("a") }] })],
      ["price", walkIn({ price: 1 })],
      ["size", walkIn({ printWidthCm: 10 })],
      ["foreign key", walkIn({ file: { fileName: "a.png", fileUrl: "catalog/stock/a.png" } })],
      ["guest quantity", walkIn({ quantity: 5000 })],
    ] as const) {
      const res = await createPublicOrder(post(body));
      expect(res.status, what).toBe(400);
    }
    expect(await stock(PROMO)).toBe(10);
    expect(await stock("PUZZLE-A3-42X30")).toBe(10);
  });

  const studioLine = (variantId: string, quantity: number, fileKey = studioKey("shop")) => ({
    title: "Puzzle cu fotografia ta",
    quote: { kind: "sublimation", variantId, quantity },
    files: [{ fileKey, fileName: `puzzle-layout-${made}.png` }],
    design: {
      editor: "puzzle",
      layout: { templateId: "studio:sq-photo", text: "", fontFamily: "Lobster", textColor: "#14213d", backgroundColor: "transparent", photoUrls: [], photoSettings: [] },
      studio: { v: 1, docId: "d-it-puzzle", approvedAt: "2026-12-15T10:00:00.000Z", checks: ["text", "edges", "quality", "product"], templateId: "sq-photo", variantId },
    },
  });
  const checkoutBody = (lines: unknown[]) => ({
    customer: { name: `IT puzzle ${stamp}`, phone, email: `it-puzzle-shop-${stamp}@example.test` },
    delivery: { method: "pickup" },
    locale: "ro",
    acceptTerms: true,
    total: 1,
    lines,
  });
  const checkout = (body: unknown) => runShopCheckout(body, { NODE_ENV: "test" }, { payOnDelivery: true });

  it("shop checkout with the Studio design: server price, the file in shop-orders and renamed, stock taken, the design kept", async () => {
    const r = await checkout(checkoutBody([studioLine(id.get(PROMO)!, 3)]));
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    const o = await prisma.order.findFirstOrThrow({ where: { phone, source: "shop" }, orderBy: { createdAt: "desc" } });
    if (o.shopCustomerId) shopCustomers.push(o.shopCustomerId);
    const { line, data } = await lineOf(o.id);
    expect(Number(o.price)).toBe(660);
    expect(line.productType).toBe("sublimation_print");
    expect(data).toMatchObject({ quantity: 3, printSize: { widthCm: 29.6, heightCm: 41.1 } });
    expect(line.files).toHaveLength(1);
    expect(line.files[0]!.fileUrl.startsWith("shop-orders/")).toBe(true);
    expect(line.files[0]!.fileName).toBe(`${o.orderNumber}-1_puzzle-a3-29-40-5-cm-300-piese_${PROMO}.png`);
    expect(line.shopLineData).toMatchObject({ editor: "puzzle", studio: { variantId: id.get(PROMO) } });
    expect(await stock(PROMO)).toBe(7);
  });

  it("shop checkout: a heart and a magnetic puzzle in one order, each at its price and print file", async () => {
    const r = await checkout(checkoutBody([studioLine(id.get(HEART)!, 1, studioKey("hrt1")), studioLine(id.get(MAGNET)!, 2, studioKey("mag1"))]));
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300);
    const o = await prisma.order.findFirstOrThrow({ where: { phone, source: "shop" }, orderBy: { createdAt: "desc" }, include: { orderLines: { include: { files: true }, orderBy: { sortOrder: "asc" } } } });
    if (o.shopCustomerId) shopCustomers.push(o.shopCustomerId);
    expect(Number(o.price)).toBe(130 + 340);
    const [heart, magnet] = o.orderLines.map((l) => ({ line: l, data: l.sublimationLineData as unknown as SublimationLineData }));
    expect(heart!.data).toMatchObject({ quantity: 1, printSize: { widthCm: 24.6, heightCm: 20.6 }, item: { sku: HEART } });
    expect(magnet!.data).toMatchObject({ quantity: 2, printSize: { widthCm: 19.5, heightCm: 28.5 }, item: { sku: MAGNET } });
    for (const x of [heart!, magnet!]) {
      expect(x.line.productType).toBe("sublimation_print");
      expect(x.line.files).toHaveLength(1);
      expect(x.line.files[0]!.fileUrl.startsWith("shop-orders/")).toBe(true);
    }
    expect(await stock(HEART)).toBe(9);
    expect(await stock(MAGNET)).toBe(8);
  });

  it("shop checkout refuses another format, a PDF (any format), two files and a design not approved", async () => {
    const before = await prisma.order.count();
    for (const [what, line] of [
      ["other format", { ...studioLine(id.get("PUZZLE-INPRINT-A4")!, 1), design: undefined }],
      ["pdf", { ...studioLine(id.get(PROMO)!, 1), design: undefined, files: [{ fileKey: "uploads/1762250000000-itPzlPdf-a.pdf", fileName: "a.pdf" }] }],
      ["heart pdf", { ...studioLine(id.get(HEART)!, 1), design: undefined, files: [{ fileKey: "uploads/1762250000000-itPzlPdf-h.pdf", fileName: "h.pdf" }] }],
      ["magnet pdf", { ...studioLine(id.get(MAGNET)!, 1), design: undefined, files: [{ fileKey: "uploads/1762250000000-itPzlPdf-m.pdf", fileName: "m.pdf" }] }],
      ["heart design on the magnet", { ...studioLine(id.get(MAGNET)!, 1), design: studioLine(id.get(HEART)!, 1).design }],
      ["two files", { ...studioLine(id.get(PROMO)!, 1), files: [{ fileKey: studioKey("one"), fileName: "a.png" }, { fileKey: studioKey("two"), fileName: "b.png" }] }],
      ["not approved", { ...studioLine(id.get(PROMO)!, 1), design: { ...studioLine(id.get(PROMO)!, 1).design, studio: undefined } }],
    ] as const) {
      const r = await checkout(checkoutBody([line]));
      expect(r.status, `${what}: ${JSON.stringify(r.body)}`).toBeGreaterThanOrEqual(400);
    }
    expect(await prisma.order.count()).toBe(before);
    expect(await stock(PROMO)).toBe(10);
  });
});
