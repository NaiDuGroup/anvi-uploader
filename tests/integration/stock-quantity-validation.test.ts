/**
 * The stock API refuses a quantity that does not fit the variant's unit, so a
 * bad number can't be posted even if a form lets it through: 1.5 pcs, −5,
 * 1.2345 m are rejected by receipt, bulk receipt, write-off, single count,
 * stocktake and the reorder level; whole pieces and 3-decimal metres pass.
 *
 * Route handlers run in-process with a real session against a LOCAL database.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const cookieJar = vi.hoisted(() => ({ admin: null as string | null }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (name === "admin_session" && cookieJar.admin ? { name, value: cookieJar.admin } : undefined),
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
import { POST as createItem } from "@/app/api/admin/stock/items/route";
import { PATCH as patchVariant } from "@/app/api/admin/stock/variants/[id]/route";
import { POST as receiveVariant } from "@/app/api/admin/stock/variants/[id]/receive/route";
import { POST as writeOffVariant } from "@/app/api/admin/stock/variants/[id]/write-off/route";
import { POST as countVariant } from "@/app/api/admin/stock/variants/[id]/inventory/route";
import { POST as bulkReceipt } from "@/app/api/admin/stock/receipts/route";
import { POST as postStocktake } from "@/app/api/admin/stock/stocktake/route";

function req(url: string, method: string, body?: unknown): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const stamp = `${Date.now()}`.slice(-7);
const purchasedAt = "2026-12-18T12:00:00Z";

describe.skipIf(!isLocalDb)("integration: stock quantity must fit the unit", () => {
  let staffId: string;
  const categoryIds: string[] = [];
  let pcsId: string;
  let metresId: string;

  const stock = async (id: string): Promise<number> =>
    Number((await prisma.stockVariant.findUniqueOrThrow({ where: { id } })).stockQuantity);

  async function variantIn(unit: string, sku: string): Promise<string> {
    const category = await prisma.stockCategory.create({
      data: { code: `it_qty_${unit}_${stamp}`, kind: "material", unit, nameRo: sku, nameRu: sku, nameEn: sku },
    });
    categoryIds.push(category.id);
    const res = await createItem(
      req("/api/admin/stock/items", "POST", {
        categoryId: category.id,
        sku,
        nameRo: sku,
        nameRu: sku,
        nameEn: sku,
        attributes: {},
        variants: [{ sku }],
      }),
    );
    const body = await res.json();
    expect(res.status, JSON.stringify(body)).toBe(201);
    return body.item.variants[0].id as string;
  }

  async function status(res: Response): Promise<[number, string | undefined, string | undefined]> {
    const body = (await res.json()) as { error?: string; problem?: string };
    return [res.status, body.error, body.problem];
  }

  beforeAll(async () => {
    const staff = await prisma.user.create({
      data: { name: `it-qty-${stamp}@anvi.test`, role: "superadmin", password: hashPassword("x") },
    });
    staffId = staff.id;
    cookieJar.admin = await createSession(staff.id);
    pcsId = await variantIn("pcs", `IT-QTY-PCS-${stamp}`);
    metresId = await variantIn("m", `IT-QTY-M-${stamp}`);
    await prisma.stockVariant.update({ where: { id: pcsId }, data: { stockQuantity: 20 } });
    await prisma.stockVariant.update({ where: { id: metresId }, data: { stockQuantity: 20 } });
  });

  afterAll(async () => {
    await prisma.stockItem.deleteMany({ where: { category: { id: { in: categoryIds } } } });
    await prisma.stockCategory.deleteMany({ where: { id: { in: categoryIds } } });
    await prisma.user.deleteMany({ where: { id: staffId } });
    await prisma.$disconnect();
  });

  it("receipt: 1.5 pcs and −5 refused, 1.25 m accepted", async () => {
    const receive = (id: string, quantity: number) =>
      receiveVariant(req(`/api/admin/stock/variants/${id}/receive`, "POST", { quantity, totalCostMdl: 10, purchasedAt }), ctx(id));
    expect(await status(await receive(pcsId, 1.5))).toEqual([400, "invalid_quantity", "must_be_whole"]);
    expect((await receive(pcsId, -5)).status).toBe(400);
    expect((await status(await receive(metresId, 1.2345)))[2]).toBe("too_many_decimals");
    expect(await stock(pcsId)).toBe(20);
    expect((await receive(metresId, 1.25)).status).toBe(201);
    expect(await stock(metresId)).toBe(21.25);
  });

  it("bulk receipt: one bad line refuses the whole delivery", async () => {
    const res = await bulkReceipt(
      req("/api/admin/stock/receipts", "POST", {
        purchasedAt,
        lines: [
          { variantId: metresId, quantity: 2, totalCostMdl: 10 },
          { variantId: pcsId, quantity: 1.5, totalCostMdl: 10 },
        ],
      }),
    );
    expect(await status(res)).toEqual([400, "invalid_quantity", "must_be_whole"]);
    expect(await stock(pcsId)).toBe(20);
    expect(await stock(metresId)).toBe(21.25);
  });

  it("write-off: 1.5 pcs and −5 refused, nothing taken", async () => {
    const writeOff = (quantity: number) =>
      writeOffVariant(req(`/api/admin/stock/variants/${pcsId}/write-off`, "POST", { quantity }), ctx(pcsId));
    expect(await status(await writeOff(1.5))).toEqual([400, "invalid_quantity", "must_be_whole"]);
    expect((await writeOff(-5)).status).toBe(400);
    expect(await stock(pcsId)).toBe(20);
    expect((await writeOff(2)).status).toBe(200);
    expect(await stock(pcsId)).toBe(18);
  });

  it("single count and stocktake: 1.5 pcs refused, 0 allowed", async () => {
    const count = (actualQuantity: number) =>
      countVariant(req(`/api/admin/stock/variants/${pcsId}/inventory`, "POST", { actualQuantity }), ctx(pcsId));
    expect(await status(await count(1.5))).toEqual([400, "invalid_quantity", "must_be_whole"]);
    expect((await count(-5)).status).toBe(400);
    expect(await stock(pcsId)).toBe(18);

    const take = (countedQuantity: number) =>
      postStocktake(
        req("/api/admin/stock/stocktake", "POST", {
          counts: [{ variantId: pcsId, countedQuantity, expectedQuantity: 18 }],
        }),
      );
    expect((await status(await take(1.5)))[1]).toBe("invalid_quantity");
    expect((await take(-5)).status).toBe(400);
    expect(await stock(pcsId)).toBe(18);
    expect((await take(0)).status).toBe(200);
    expect(await stock(pcsId)).toBe(0);
  });

  it("reorder level: 1.5 pcs refused", async () => {
    const res = await patchVariant(req(`/api/admin/stock/variants/${pcsId}`, "PATCH", { reorderLevel: 1.5 }), ctx(pcsId));
    expect(await status(res)).toEqual([400, "invalid_quantity", "must_be_whole"]);
  });
});
