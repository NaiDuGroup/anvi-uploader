/**
 * «Без цены» (`noPrice=true`) in the orders list query: applied to the live
 * orders, to both DELIVERED reads (all matches ≤ 1000 / the newest per 🔥 group
 * above that) and to the count, alone and with «Ещё фильтры».
 * Runs against a LOCAL database only; the fixtures sit in 2031, so a date
 * filter keeps every other order out.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { fetchOrderSearchHiddenCount } from "@/lib/fetchOrderSearchHiddenCount";
import { fetchOrdersData } from "@/lib/fetchOrders";
import { EMPTY_ORDER_EXTRA_FILTERS } from "@/lib/orderExtraFilterParams";
import { ORDER_COUNT_CAP } from "@/lib/orderListPagePlan";
import { prisma } from "@/lib/prisma";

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
const stamp = `${Date.now()}`.slice(-7);
const prefix = `it-noprice-${stamp}`;
const day = (d: string) => new Date(`2031-${d}T10:00:00Z`);

describe.skipIf(!isLocalDb)("integration: orders list «Без цены» with the paging query", () => {
  const user = { id: "it-noprice-user", name: "IT", role: "admin" };
  let dealerId = "";
  let retailId = "";
  let n = 0;
  const row = (over: Record<string, unknown>) => ({
    phone: `+3738${stamp}`,
    productType: "paper_print",
    status: "SENT_TO_WORKSHOP",
    clientId: dealerId,
    publicToken: `${prefix}-${n++}`,
    expiresAt: new Date("2032-01-01"),
    createdAt: day("03-10"),
    ...over,
  });
  const list = (over: Parameters<typeof fetchOrdersData>[1] = {}) =>
    fetchOrdersData(user, { noPriceOnly: true, dateFrom: "2031-03-01", dateTo: "2031-03-31", includeWorkshop: false, limit: 50, ...over });

  beforeAll(async () => {
    const make = (isDealer: boolean, k: number) =>
      prisma.studioCustomer.create({
        data: { kind: "INDIVIDUAL", phone: `+3738${stamp}${k}`, personName: `${prefix}-${k}`, isDealer },
      });
    dealerId = (await make(true, 1)).id;
    retailId = (await make(false, 2)).id;
    await prisma.order.createMany({
      data: [
        // Match: 2 live (one 🔥 and paid), 1 delivered.
        row({}),
        row({ isPrio: true, isPaid: true }),
        row({ status: "DELIVERED" }),
        // Never match: priced, retail, no client, cancelled — live and delivered.
        row({ price: 100 }),
        row({ price: 100, status: "DELIVERED" }),
        row({ clientId: retailId }),
        row({ clientId: retailId, status: "DELIVERED" }),
        row({ clientId: null }),
        row({ cancelledAt: day("03-11") }),
      ],
    });
  });

  afterAll(async () => {
    await prisma.order.deleteMany({ where: { publicToken: { startsWith: prefix } } });
    await prisma.studioCustomer.deleteMany({ where: { id: { in: [dealerId, retailId] } } });
    await prisma.$disconnect();
  });

  it("live and delivered rows and the count", async () => {
    const all = await list();
    expect(all).toMatchObject({ totalCount: 3, totalCountCapped: false });
    expect(all.orders).toHaveLength(3);
    expect(all.orders.every((o) => o.price == null && o.isDealerOrder === true)).toBe(true);
    expect((await list({ hideDelivered: true })).totalCount).toBe(2);
    expect((await list({ statuses: ["DELIVERED"] })).totalCount).toBe(1);
    // Off: every fixture.
    expect((await list({ noPriceOnly: false })).totalCount).toBe(9);
  });

  it("combines with «Ещё фильтры»", async () => {
    expect((await list({ extra: { ...EMPTY_ORDER_EXTRA_FILTERS, paid: "unpaid" } })).totalCount).toBe(2);
    expect((await list({ extra: { ...EMPTY_ORDER_EXTRA_FILTERS, urgent: true } })).totalCount).toBe(1);
  });

  it("the search hint counts the orders «Без цены» hides", async () => {
    const search = `+3738${stamp}`;
    expect((await list({ search, dateFrom: "", dateTo: "" })).totalCount).toBe(3);
    expect(await fetchOrderSearchHiddenCount(user, { search, noPriceOnly: true })).toBe(6);
  });

  it("more than 1000 delivered: the newest-first read is filtered too, the count is capped", async () => {
    // Newer priced orders would fill the first pages if that read skipped the filter.
    const newer = Array.from({ length: 60 }, () => row({ status: "DELIVERED", price: 50, createdAt: day("03-20") }));
    const unpriced = Array.from({ length: ORDER_COUNT_CAP + 5 }, (_, i) =>
      row({ status: "DELIVERED", createdAt: new Date(day("03-12").getTime() + i * 1000) }),
    );
    await prisma.order.createMany({ data: [...newer, ...unpriced] });

    const first = await list({ statuses: ["DELIVERED"] });
    expect(first).toMatchObject({ totalCount: ORDER_COUNT_CAP, totalCountCapped: true });
    const second = await list({ statuses: ["DELIVERED"], page: 2 });
    const got = [...first.orders, ...second.orders];
    expect(got).toHaveLength(100);
    expect(got.every((o) => o.price == null)).toBe(true);
    const expected = await prisma.order.findMany({
      where: { publicToken: { startsWith: prefix }, status: "DELIVERED", price: null, clientId: dealerId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 100,
      select: { id: true },
    });
    expect(got.map((o) => o.id)).toEqual(expected.map((o) => o.id));
  });
});
