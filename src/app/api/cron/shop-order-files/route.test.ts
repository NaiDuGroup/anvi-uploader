import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const DAY = 86_400_000;
const NOW = new Date("2027-07-01T03:15:00Z");

const db = vi.hoisted(() => ({
  order: { findMany: vi.fn() },
  file: { findMany: vi.fn(), updateMany: vi.fn(async () => ({ count: 0 })) },
  orderFileArchive: { findMany: vi.fn() },
  $queryRaw: vi.fn(),
}));
const deleted = vi.hoisted(() => ({ keys: [] as string[] }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/shop/account/customers", () => ({ pruneShopLoginTokens: async () => 0 }));
vi.mock("@/lib/shop/shopFiles", () => ({
  deleteShopOrderFiles: async (keys: string[]) => {
    deleted.keys.push(...keys);
  },
}));

import { GET } from "./route";

const req = () =>
  new NextRequest("https://print.anvi.md/api/cron/shop-order-files", { headers: { authorization: "Bearer s3cret" } });

function guestOrder(id: string, ageDays: number, over: Record<string, unknown> = {}) {
  return {
    id,
    source: "shop",
    status: "DELIVERED",
    paymentStatus: "paid",
    paymentProvider: "paynet",
    isPaid: true,
    createdAt: new Date(NOW.getTime() - ageDays * DAY),
    deletedAt: null,
    shopCustomerId: null,
    ...over,
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.clearAllMocks();
  deleted.keys = [];
});

describe("shop order files cron", () => {
  it("looks only at orders older than 6 months and keeps a younger delivered order", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    db.order.findMany.mockResolvedValueOnce([guestOrder("young", 100)]);
    const res = await GET(req());
    expect(await res.json()).toEqual({ ok: true, orders: 0, files: 0 });
    const where = db.order.findMany.mock.calls[0]![0].where;
    expect(where.createdAt.lt).toEqual(new Date(NOW.getTime() - 180 * DAY));
    expect(deleted.keys).toEqual([]);
  });

  it("deletes only keys no staff order, archive or account logo still uses", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    db.order.findMany.mockResolvedValueOnce([guestOrder("old", 200)]);
    db.file.findMany
      .mockResolvedValueOnce([
        { id: "f1", fileUrl: "shop-orders/1-a-free.pdf" },
        { id: "f2", fileUrl: "shop-orders/2-b-staff.pdf" },
        { id: "f3", fileUrl: "shop-orders/3-c-archived.pdf" },
        { id: "f4", fileUrl: "shop-orders/4-d-logo.png" },
      ])
      // A staff «Повторить заказ» order still points at this key.
      .mockResolvedValueOnce([{ fileUrl: "shop-orders/2-b-staff.pdf" }]);
    db.orderFileArchive.findMany.mockResolvedValueOnce([{ fileUrl: "shop-orders/3-c-archived.pdf" }]);
    db.$queryRaw.mockResolvedValueOnce([{ key: "shop-orders/4-d-logo.png" }]);

    const res = await GET(req());
    expect(await res.json()).toEqual({ ok: true, orders: 1, files: 4, objects: 1 });
    expect(deleted.keys).toEqual(["shop-orders/1-a-free.pdf"]);
    expect(db.file.findMany.mock.calls[1]![0].where.orderId).toEqual({ notIn: ["old"] });
    // The released order's rows are all marked missing (only its own rows).
    expect(db.file.updateMany).toHaveBeenCalledWith({ where: { id: { in: ["f1", "f2", "f3", "f4"] } }, data: { metaStatus: "missing" } });
  });
});
