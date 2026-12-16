/**
 * Christmas photo balls: the seed (category «Ёлочные шары», four INPRINT
 * balls, price = cost × 3 for retail and dealers, stock 0), a staff order of
 * three balls (54 × 54 mm file frozen on the line, stock taken), a dealer's
 * order at the dealer price, a «Печать на бумаге» line (as #11708 came in)
 * turned into a ball through the type change with its file kept, the board
 * facts (A4 sheet) and the shop refusing a ball (platform only).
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
import { fetchWorkshopBoardData } from "@/lib/fetchWorkshopBoardData";
import { loadSublimationCatalog } from "@/lib/sublimation/sublimationCatalog";
import type { SublimationLineData } from "@/lib/sublimation/types";
import type { SublimationLineFacts } from "@/lib/workshopBoard/types";
import { XMAS_BALLS, seedXmasBalls } from "../../scripts/seed-xmas-balls";
import { runShopCheckout } from "@/lib/shop/checkout";
import { SHOP_ITEM_HIDDEN_CODE } from "@/lib/shop/listingGate";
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
const phone = `+3737${stamp}5`;

describe.skipIf(!isLocalDb)("integration: Christmas balls", () => {
  let staffId: string;
  let staffToken: string;
  let dealerCustomerId: string;
  let dealerUserId: string;
  let dealerToken: string;
  const orderIds: string[] = [];
  const variant = new Map<string, string>();
  /** Stock of the balls before the tests changed it: put back at the end. */
  const stockBefore = new Map<string, string>();
  const red = () => variant.get("XMAS-BALL-FLOWER-RED")!;

  const stock = async (id: string): Promise<number> =>
    Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id } })).stockQuantity);
  const file = (name: string) => ({
    fileName: name,
    fileUrl: `uploads/1700000000000-itXmb${stamp}-${name}`,
    copies: 1,
    color: "color" as const,
    paperType: "sublimation",
  });
  const ballLine = (variantId: string, quantity: number, name = "ball.png") => ({
    productType: "sublimation_print",
    sublimation: { variantId, quantity },
    files: [file(name)],
  });
  const linesOf = (orderId: string) =>
    prisma.orderLine.findMany({ where: { orderId }, orderBy: { sortOrder: "asc" }, include: { files: true } });

  beforeAll(async () => {
    const staff = await prisma.user.create({
      data: { name: `it-xmas-${stamp}@anvi.test`, role: "superadmin", password: hashPassword("x") },
    });
    staffId = staff.id;
    staffToken = await createSession(staff.id);
    const customer = await prisma.studioCustomer.create({
      data: { kind: "INDIVIDUAL", phone: `+3739${stamp}5`, personName: `IT xmas ${stamp}`, isDealer: true },
    });
    dealerCustomerId = customer.id;
    const dealer = await prisma.user.create({
      data: { name: `it-xmas-dealer-${stamp}@anvi.test`, role: "customer", password: hashPassword("x"), studioCustomerId: customer.id },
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
    for (const [id, qty] of stockBefore) await prisma.stockVariant.update({ where: { id }, data: { stockQuantity: qty } });
    await prisma.user.deleteMany({ where: { id: { in: [dealerUserId, staffId] } } });
    await prisma.studioCustomer.deleteMany({ where: { id: dealerCustomerId } });
    await prisma.$disconnect();
  });

  it("seed: category + four balls, 54 × 54 file on A4, price = cost × 3 for both, stock 0, not on the shop", async () => {
    await seedXmasBalls(prisma, true);
    const again = await seedXmasBalls(prisma, true);
    expect(again.filter((l) => l.startsWith("+ "))).toEqual([]);
    const rows = await prisma.stockVariant.findMany({
      where: { sku: { in: XMAS_BALLS.map((b) => b.sku) } },
      include: { item: { include: { category: true } } },
    });
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      variant.set(r.sku, r.id);
      stockBefore.set(r.id, r.stockQuantity.toString());
      expect(r.item.category).toMatchObject({ code: "xmas_balls", nameRu: "Ёлочные шары", unit: "pcs", printMethods: ["sublimation"] });
      expect(r.item.attributes).toMatchObject({
        printWidthCm: 5.4,
        printHeightCm: 5.4,
        blankWidthCm: 5,
        blankHeightCm: 5,
        bleedMm: 2,
        sheetFormat: "a4",
      });
      expect(r.item.shopListing).toBeNull();
      expect(Number(r.sellPrice)).toBe(Number(r.purchaseCost) * 3);
      expect(Number(r.dealerPrice)).toBe(Number(r.sellPrice));
    }
    const gold = rows.find((r) => r.sku === "XMAS-BALL-GOLD")!;
    expect([Number(gold.sellPrice), gold.supplierCode]).toEqual([84, "SBL005215"]);
    const { items } = await loadSublimationCatalog();
    expect(items.find((i) => i.id === red())).toMatchObject({
      categoryCode: "xmas_balls",
      printArea: { widthCm: 5.4, heightCm: 5.4 },
      puzzle: { blank: { widthCm: 5, heightCm: 5 }, bleedMm: 2, sheet: "a4" },
      dealerPriceMdl: 93,
    });
  });

  it("staff order of three balls from three pictures: file size on the line, 93 lei each, stock taken", async () => {
    const ids = ["XMAS-BALL-ANGEL-ROSE", "XMAS-BALL-FLOWER-RED", "XMAS-BALL-FLOWER-GREEN"].map((s) => variant.get(s)!);
    for (const id of ids) await prisma.stockVariant.update({ where: { id }, data: { stockQuantity: 5 } });
    const res = await createAdminOrder(
      req("/api/admin/orders", "POST", {
        phone,
        lines: ids.map((id, i) => ballLine(id, 1, `ball-${i + 1}.jpg`)),
      }),
    );
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(201);
    orderIds.push(body.id);
    const lines = await linesOf(body.id);
    expect(lines).toHaveLength(3);
    for (const [i, line] of lines.entries()) {
      const data = line.sublimationLineData as unknown as SublimationLineData;
      expect(data.item?.categoryCode).toBe("xmas_balls");
      expect(data.printSize).toEqual({ widthCm: 5.4, heightCm: 5.4 });
      expect(data.blankSize).toEqual({ widthCm: 5, heightCm: 5 });
      expect(data.pricing.totalSellPriceMdl).toBe(93);
      expect(line.files[0]!.fileName).toBe(`ball-${i + 1}.jpg`);
      expect(await stock(ids[i]!)).toBe(4);
    }
  });

  it("dealer order: the dealer price (= retail for now)", async () => {
    await prisma.stockVariant.update({ where: { id: red() }, data: { stockQuantity: 5 } });
    cookieJar.customer = dealerToken;
    cookieJar.admin = null;
    const res = await createCabinetOrder(req("/api/cabinet/orders", "POST", { lines: [ballLine(red(), 2)] }));
    const body = (await res.json()) as { id: string; price: number | null };
    expect(res.status, JSON.stringify(body)).toBe(201);
    orderIds.push(body.id);
    expect(body.price).toBe(186);
  });

  it("a «Печать на бумаге» line (as #11708 came in) becomes a ball through the type change; the file stays", async () => {
    await prisma.stockVariant.update({ where: { id: red() }, data: { stockQuantity: 5 } });
    const created = await createAdminOrder(
      req("/api/admin/orders", "POST", {
        phone,
        lines: [
          {
            productType: "paper_print",
            files: [{ ...file("shar 5x5.jpg"), paperType: "A4" }],
          },
        ],
      }),
    );
    const body = (await created.json()) as { id: string; orderNumber: number };
    expect(created.status, JSON.stringify(body)).toBe(201);
    orderIds.push(body.id);
    const [paper] = await linesOf(body.id);
    expect(paper!.productType).toBe("paper_print");
    const fileId = paper!.files[0]!.id;
    const before = await stock(red());

    const edit = await patchAdminOrder(
      req(`/api/admin/orders/${body.id}`, "PATCH", {
        phone,
        lines: [
          {
            orderLineId: paper!.id,
            productType: "sublimation_print",
            sublimation: { variantId: red(), quantity: 1 },
            files: [{ fileId, copies: 1, paperType: "sublimation" }],
          },
        ],
      }),
      ctx(body.id),
    );
    expect(edit.status, await edit.clone().text()).toBe(200);
    const [after] = await linesOf(body.id);
    expect(after!.id).toBe(paper!.id);
    expect(after!.productType).toBe("sublimation_print");
    expect(after!.files.map((f) => [f.id, f.fileName])).toEqual([[fileId, "shar 5x5.jpg"]]);
    const data = after!.sublimationLineData as unknown as SublimationLineData;
    expect(data.printSize).toEqual({ widthCm: 5.4, heightCm: 5.4 });
    expect(data.pricing.totalSellPriceMdl).toBe(93);
    expect(await stock(red())).toBe(before - 1);

    // Board: the ball's file, insert and the A4 sheet from the card.
    await prisma.order.update({ where: { id: body.id }, data: { isWorkshop: true, status: "SENT_TO_WORKSHOP" } });
    const board = await fetchWorkshopBoardData({ id: staffId, role: "superadmin" } as never, { search: String(body.orderNumber) });
    const line = board.sections.flatMap((s) => s.groups.flatMap((g) => g.lines)).find((l) => l.orderId === body.id)!;
    expect(line.facts.kind).toBe("sublimation");
    expect(line.facts.data as SublimationLineFacts).toMatchObject({
      categoryCode: "xmas_balls",
      printSize: { widthCm: 5.4, heightCm: 5.4 },
      blankSize: { widthCm: 5, heightCm: 5 },
      sheet: "a4",
    });
  });

  it("anvi.md: balls are not on the shop and a cart with one is refused", async () => {
    const catalog = await loadShopCatalog("ru");
    const skus = new Set(XMAS_BALLS.map((b) => b.sku));
    expect(JSON.stringify(catalog.products)).not.toMatch(/XMAS-BALL-/);
    expect(catalog.products.some((p) => skus.has((p as { sku?: string }).sku ?? ""))).toBe(false);
    const before = await prisma.order.count();
    const r = await runShopCheckout(
      {
        customer: { name: `IT xmas ${stamp}`, phone, email: `it-xmas-${stamp}@example.test` },
        delivery: { method: "pickup" },
        locale: "ru",
        acceptTerms: true,
        total: 93,
        lines: [
          {
            title: "Шар",
            quote: { kind: "sublimation", variantId: red(), quantity: 1 },
            files: [{ fileKey: `uploads/1700000000000-itXmb${stamp}-a.png`, fileName: "a.png" }],
          },
        ],
      },
      { NODE_ENV: "test" },
      { payOnDelivery: true },
    );
    expect(r.status, JSON.stringify(r.body)).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(r.body)).toContain(SHOP_ITEM_HIDDEN_CODE);
    expect(await prisma.order.count()).toBe(before);
  });
});
