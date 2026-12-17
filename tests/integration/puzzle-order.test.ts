/**
 * Puzzles: the seed (six formats, opening stock once), staff and dealer
 * orders of a format (sizes frozen on the line, stock taken from the item,
 * a dealer without a dealer price waits for the studio), a dealer's
 * «Другое изделие» turned into a puzzle by staff with its file kept, and the
 * board facts (print file, blank, the card's sheet now).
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
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
import { PATCH as patchAdminOrder } from "@/app/api/admin/orders/[id]/route";
import { DELETE as deleteOrder } from "@/app/api/orders/[id]/route";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { GET as getOverview } from "@/app/api/workshop-board/order/[id]/route";
import { fetchWorkshopBoardData } from "@/lib/fetchWorkshopBoardData";
import { loadSublimationCatalog } from "@/lib/sublimation/sublimationCatalog";
import type { SublimationLineData } from "@/lib/sublimation/types";
import type { SublimationLineFacts } from "@/lib/workshopBoard/types";
import type { WorkshopOrderOverview } from "@/lib/workshopBoard/orderOverviewTypes";
import { OPENING_NOTE_PREFIX, PUZZLES, seedPuzzles } from "../../scripts/seed-puzzles";
import { runShopCheckout } from "@/lib/shop/checkout";
import { EMPTY_SHOP_LISTING } from "@/lib/storefront/shopListing";
import { loadShopCatalog } from "@/lib/storefront/catalog";

function req(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const stamp = `${Date.now()}`.slice(-7);
const phone = `+3737${stamp}4`;

describe.skipIf(!isLocalDb)("integration: puzzles", () => {
  let staffId: string;
  let staffToken: string;
  let dealerCustomerId: string;
  let dealerUserId: string;
  let dealerToken: string;
  const orderIds: string[] = [];
  const variant = new Map<string, string>();
  /** Stock of the seeded puzzles before the tests changed it: put back at the end. */
  const stockBefore = new Map<string, string>();
  const promo = () => variant.get("PUZZLE-PROMO-A3-300")!;

  const stock = async (id: string): Promise<number> =>
    Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id } })).stockQuantity);
  const file = (name: string) => ({
    fileName: name,
    fileUrl: `uploads/1700000000000-itPzl${stamp}-${name}`,
    copies: 1,
    color: "color" as const,
    paperType: "sublimation",
  });
  const puzzleLine = (variantId: string, quantity: number, name = "puzzle.png") => ({
    productType: "sublimation_print",
    sublimation: { variantId, quantity },
    files: [file(name)],
  });
  const lineOf = (orderId: string) =>
    prisma.orderLine.findFirstOrThrow({ where: { orderId }, orderBy: { sortOrder: "asc" }, include: { files: true } });

  beforeAll(async () => {
    const staff = await prisma.user.create({
      data: { name: `it-puzzle-${stamp}@anvi.test`, role: "superadmin", password: hashPassword("x") },
    });
    staffId = staff.id;
    staffToken = await createSession(staff.id);
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3739${stamp}4`, personName: `IT puzzle ${stamp}`, isDealer: true },
    });
    dealerCustomerId = customer.id;
    const dealer = await prisma.user.create({
      data: { name: `it-puzzle-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: customer.id },
    });
    dealerUserId = dealer.id;
    dealerToken = await createSession(dealer.id);
  });

  beforeEach(() => {
    cookieJar.admin = staffToken;
    cookieJar.customer = null;
  });

  afterAll(async () => {
    // Deleting the orders returns their puzzles to the stock.
    cookieJar.admin = staffToken;
    for (const id of orderIds) await deleteOrder(req(`/api/orders/${id}`, "DELETE"), ctx(id)).catch(() => {});
    await prisma.order.deleteMany({ where: { OR: [{ id: { in: orderIds } }, { clientId: dealerCustomerId }] } });
    // The tests set the shelf counts by hand: back to what they were.
    for (const [id, qty] of stockBefore) await prisma.stockVariant.update({ where: { id }, data: { stockQuantity: qty } });
    await prisma.user.deleteMany({ where: { id: { in: [dealerUserId, staffId] } } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealerCustomerId } });
    await prisma.$disconnect();
  });

  it("seed: six formats with sizes and prices, the opening stock written once", async () => {
    const dry = await seedPuzzles(prisma, false);
    expect(dry.some((l) => l.startsWith("= exists  category puzzles"))).toBe(true);
    await seedPuzzles(prisma, true);
    const rows = await prisma.stockVariant.findMany({
      where: { sku: { in: PUZZLES.map((p) => p.sku) } },
      include: { item: { include: { category: true } } },
    });
    expect(rows).toHaveLength(PUZZLES.length);
    for (const r of rows) variant.set(r.sku, r.id);
    for (const r of rows) stockBefore.set(r.id, r.stockQuantity.toString());
    const before = new Map<string, number>();
    for (const r of rows) before.set(r.sku, Number(r.stockQuantity));

    const again = await seedPuzzles(prisma, true);
    expect(again.filter((l) => l.startsWith("+ "))).toEqual([]);
    for (const p of PUZZLES) {
      const id = variant.get(p.sku)!;
      expect(await stock(id)).toBe(before.get(p.sku));
      const opening = await prisma.stockMovement.findMany({
        where: { variantId: id, note: { startsWith: OPENING_NOTE_PREFIX } },
      });
      // Nothing on the shelf (the heart): no movement to write.
      if (p.onShelf === 0) {
        expect(opening).toHaveLength(0);
        continue;
      }
      expect(opening).toHaveLength(1);
      expect(opening[0]!.kind).toBe("INVENTORY_ADJUSTMENT");
      expect(Number(opening[0]!.delta)).toBe(p.onShelf);
    }
    const promoRow = rows.find((r) => r.sku === "PUZZLE-PROMO-A3-300")!;
    expect(promoRow.item.category.code).toBe("puzzles");
    expect(promoRow.item.attributes).toMatchObject({
      printWidthCm: 29.6,
      printHeightCm: 41.1,
      blankWidthCm: 29,
      blankHeightCm: 40.5,
      bleedMm: 3,
      sheetFormat: "a3",
    });
    expect(promoRow.item.nameRu).toBe("Пазл A3 29 × 40,5 см, 300 деталей");
    expect([Number(promoRow.sellPrice), Number(promoRow.purchaseCost), promoRow.dealerPrice, promoRow.supplierCode]).toEqual([
      220,
      40,
      null,
      "SB-PZ29-40",
    ]);
    // Old cards of the first migration (no print size): switched off, never offered.
    const old = await prisma.stockItem.findMany({ where: { sku: { in: ["PUZZLE", "PUZZLE-MAGNET"] } } });
    expect(old.every((o) => !o.isActive)).toBe(true);
    expect(rows.find((r) => r.sku === "PUZZLE-A3-42X30")!.item.attributes).toMatchObject({ sheetFormat: "a3plus" });
    // The wizard catalog: print file as the print area, the blank and sheet, dealer price required.
    const { items } = await loadSublimationCatalog();
    expect(items.filter((i) => i.categoryCode === "puzzles").every((i) => i.printArea != null)).toBe(true);
    expect(items.find((i) => i.id === promo())).toMatchObject({
      printArea: { widthCm: 29.6, heightCm: 41.1 },
      puzzle: { blank: { widthCm: 29, heightCm: 40.5 }, bleedMm: 3, sheet: "a3" },
      dealerPriceRequired: true,
      dealerPriceMdl: null,
    });
  });

  it("staff order of each format: sizes on the line, retail price, stock taken from the item", async () => {
    for (const p of PUZZLES) {
      const id = variant.get(p.sku)!;
      await prisma.stockVariant.update({ where: { id }, data: { stockQuantity: 10 } });
      const res = await createAdminOrder(req("/api/admin/orders", "POST", { phone, lines: [puzzleLine(id, 2)] }));
      const body = await res.json();
      expect(res.status, JSON.stringify(body)).toBe(201);
      orderIds.push(body.id);
      const line = await lineOf(body.id);
      const data = line.sublimationLineData as unknown as SublimationLineData;
      expect(data.item?.categoryCode).toBe("puzzles");
      expect(data.printSize).toEqual({
        widthCm: Math.round((p.blankWidthCm + p.bleedMm / 5) * 100) / 100,
        heightCm: Math.round((p.blankHeightCm + p.bleedMm / 5) * 100) / 100,
      });
      expect(data.blankSize).toEqual({ widthCm: p.blankWidthCm, heightCm: p.blankHeightCm });
      expect(data.pricing.totalSellPriceMdl).toBe(2 * p.sellPrice);
      expect(await stock(id)).toBe(8);
      const sale = await prisma.stockMovement.findMany({ where: { orderId: body.id, variantId: id } });
      expect(sale.reduce((n, m) => n + Number(m.delta), 0)).toBe(-2);
      expect(line.files[0]!.fileName).toBe("puzzle.png");
    }
  });

  it("dealer order: no dealer price → waits for the studio, never retail; with a dealer price it is priced", async () => {
    cookieJar.customer = dealerToken;
    cookieJar.admin = null;
    const res = await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [puzzleLine(promo(), 1)] }));
    const body = (await res.json()) as { id: string; price: number | null };
    expect(res.status, JSON.stringify(body)).toBe(201);
    orderIds.push(body.id);
    expect(body.price).toBeNull();
    const data = (await lineOf(body.id)).sublimationLineData as unknown as SublimationLineData;
    expect(data.pricing.priceNotSet).toBe(true);
    expect(data.printSize).toEqual({ widthCm: 29.6, heightCm: 41.1 });

    await prisma.stockVariant.update({ where: { id: promo() }, data: { dealerPrice: 150 } });
    try {
      const priced = await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [puzzleLine(promo(), 2)] }));
      const pb = (await priced.json()) as { id: string; price: number | null };
      expect(priced.status).toBe(201);
      orderIds.push(pb.id);
      expect(pb.price).toBe(300);
    } finally {
      await prisma.stockVariant.update({ where: { id: promo() }, data: { dealerPrice: null } });
    }
  });

  it("a dealer's «Другое изделие» «pazl 30x40» becomes the PROMO puzzle through the type change; the file stays", async () => {
    cookieJar.customer = dealerToken;
    cookieJar.admin = null;
    const created = await createCabinetOrder(
      req("/api/cabinet/orders", "POST", {
        lines: [
          {
            productType: "custom_item",
            quantity: 1,
            customItem: { name: "pazl 30x40" },
            files: [{ ...file("pazl 40x30.jpg"), paperType: "a4" }],
          },
        ],
      }),
    );
    const body = (await created.json()) as { id: string };
    expect(created.status, JSON.stringify(body)).toBe(201);
    orderIds.push(body.id);
    const custom = await lineOf(body.id);
    expect(custom.productType).toBe("custom_item");
    expect(custom.files).toHaveLength(1);
    const fileId = custom.files[0]!.id;
    const fileUrl = custom.files[0]!.fileUrl;
    const before = await stock(promo());

    // «Тип для выбранных» → the puzzle: the wizard saves the same line with the new type and the same file.
    cookieJar.customer = null;
    cookieJar.admin = staffToken;
    const edit = await patchAdminOrder(
      req(`/api/admin/orders/${body.id}`, "PATCH", {
        phone: `+3739${stamp}4`,
        clientId: dealerCustomerId,
        price: null,
        lines: [
          {
            orderLineId: custom.id,
            productType: "sublimation_print",
            customerType: "dealer",
            sublimation: { variantId: promo(), quantity: 1 },
            files: [{ fileId, copies: 1, paperType: "sublimation" }],
          },
        ],
      }),
      ctx(body.id),
    );
    expect(edit.status, await edit.clone().text()).toBe(200);
    const after = await lineOf(body.id);
    expect(after.id).toBe(custom.id);
    expect(after.productType).toBe("sublimation_print");
    expect(after.files.map((f) => [f.id, f.fileUrl, f.fileName])).toEqual([[fileId, fileUrl, "pazl 40x30.jpg"]]);
    const data = after.sublimationLineData as unknown as SublimationLineData;
    expect(data.item?.variantId).toBe(promo());
    expect(data.printSize).toEqual({ widthCm: 29.6, heightCm: 41.1 });
    expect(data.pricing.priceNotSet).toBe(true);
    expect(await stock(promo())).toBe(before - 1);
  });

  it("board and «Весь заказ»: print file, blank and the sheet the card says now", async () => {
    const id = variant.get("PUZZLE-A3-42X30")!;
    await prisma.stockVariant.update({ where: { id }, data: { stockQuantity: 5 } });
    const res = await createAdminOrder(req("/api/admin/orders", "POST", { phone, lines: [puzzleLine(id, 1, "big.png")] }));
    const body = await res.json();
    expect(res.status).toBe(201);
    orderIds.push(body.id);
    await prisma.order.update({ where: { id: body.id }, data: { isWorkshop: true, status: "SENT_TO_WORKSHOP" } });

    const factsNow = async (): Promise<SublimationLineFacts> => {
      const board = await fetchWorkshopBoardData({ id: staffId, role: "superadmin" } as never, { search: String(body.orderNumber) });
      const line = board.sections
        .flatMap((s) => s.groups.flatMap((g) => g.lines))
        .find((l) => l.orderId === body.id)!;
      expect(line.facts.kind).toBe("sublimation");
      return line.facts.data as SublimationLineFacts;
    };
    const item = await prisma.stockVariant.findUniqueOrThrow({ where: { id }, include: { item: true } });
    const attrs = item.item.attributes as Record<string, unknown>;
    await prisma.stockItem.update({ where: { id: item.itemId }, data: { attributes: { ...attrs, sheetFormat: "a3" } } });
    try {
      expect(await factsNow()).toMatchObject({
        categoryCode: "puzzles",
        printSize: { widthCm: 43, heightCm: 31 },
        blankSize: { widthCm: 42, heightCm: 30 },
        sheet: "a3",
      });
      await prisma.stockItem.update({ where: { id: item.itemId }, data: { attributes: { ...attrs, sheetFormat: "a3plus" } } });
      expect((await factsNow()).sheet).toBe("a3plus");
      const overview = (await (await getOverview(req(`/api/workshop-board/order/${body.id}`, "GET"), ctx(body.id))).json()) as WorkshopOrderOverview;
      expect(JSON.stringify(overview)).toContain('"sheet":"a3plus"');
    } finally {
      await prisma.stockItem.update({ where: { id: item.itemId }, data: { attributes: attrs as object } });
    }
  });

  it("anvi.md: a published puzzle takes pictures only — a PDF is refused at checkout", async () => {
    const v = await prisma.stockVariant.findUniqueOrThrow({ where: { id: promo() }, include: { item: true } });
    const slug = `pazl-it-${stamp}`;
    await prisma.stockItem.update({
      where: { id: v.itemId },
      data: {
        imageUrl: "catalog/stock/it-puzzle.png",
        shopListing: {
          ...EMPTY_SHOP_LISTING,
          visible: true,
          category: "jocuri",
          slug,
          name: { ro: "Puzzle IT", ru: "Пазл IT", en: "" },
          optionLabel: { ro: "A3", ru: "A3", en: "" },
        },
      },
    });
    try {
      const catalog = await loadShopCatalog("ru");
      // The PROMO card is the code catalog's «Пазл с вашим фото» since: its own published slug adds no second product.
      expect(catalog.products.some((p) => p.slug === slug)).toBe(false);
      const product = catalog.products.find((p) => p.slug === "puzzle-cu-fotografie");
      expect(product).toMatchObject({ simpleKind: "sublItem", imagesOnly: true, studioKind: "puzzle" });
      const body = (name: string) => ({
        customer: { name: `IT puzzle ${stamp}`, phone, email: `it-puzzle-${stamp}@example.test` },
        delivery: { method: "pickup" },
        locale: "ru",
        acceptTerms: true,
        total: 1,
        lines: [
          {
            title: "Пазл",
            quote: { kind: "sublimation", variantId: promo(), quantity: 1 },
            files: [{ fileKey: `uploads/1700000000000-itPzl${stamp}-${name}`, fileName: name }],
          },
        ],
      });
      const before = await prisma.order.count();
      const r = await runShopCheckout(body("a.pdf"), { NODE_ENV: "test" }, { payOnDelivery: true });
      expect([r.status, JSON.stringify(r.body)]).toEqual([400, expect.stringContaining("not_image")]);
      expect(await prisma.order.count()).toBe(before);
    } finally {
      await prisma.stockItem.update({ where: { id: v.itemId }, data: { imageUrl: v.item.imageUrl, shopListing: v.item.shopListing ?? undefined } });
      if (v.item.shopListing == null) await prisma.$executeRaw`UPDATE stock_items SET shop_listing = NULL WHERE id = ${v.itemId}`;
    }
  });
});
