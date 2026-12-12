/**
 * «Термосы»: a stock thermos printed on UV — 220 lei retail / 170 dealer with
 * the print, whatever its size; written off when the order is created, listed for
 * procurement when short; a client's own thermos never touches our stock; the
 * thermos is not on the public shop.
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

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createSession, hashPassword } from "@/lib/auth";
import { toDealerWizardBootstrap } from "@/lib/dealerWizardBootstrap";
import { loadWizardBootstrap } from "@/lib/wizardBootstrap";
import { allShopSkus } from "@/lib/storefront/catalogConfig";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { POST as createCabinetOrder } from "@/app/api/cabinet/orders/route";
import { GET as getCabinetOrder } from "@/app/api/cabinet/orders/[id]/route";
import { POST as createAdminOrder } from "@/app/api/admin/orders/route";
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

  it("dealers get the tile without costs; the public shop does not have the thermos", async () => {
    const data = await loadWizardBootstrap();
    const item = toDealerWizardBootstrap(data).uvCatalog.items.find((i) => i.id === variantId)!;
    expect(item).toMatchObject({ categoryCode: "thermoses", dealerPriceMdl: 170, unitCostMdl: null, printSizeEditable: true });
    expect(allShopSkus()).not.toContain(SKU);
    expect(allShopSkus().filter((s) => /TERMOS/i.test(s))).toEqual([]);
  });
});
