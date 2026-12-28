import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import sharp from "sharp";

vi.mock("server-only", () => ({}));

interface Row {
  id: string;
  fileUrl: string;
  metaStatus: string | null;
  sizeBytes: number | null;
  order: { shopCustomerId: string; source: string };
  orderLine: { shopLineData: null };
}
const db = vi.hoisted(() => ({ rows: [] as unknown[], file: { findFirst: vi.fn(), findMany: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
const me = vi.hoisted(() => ({ id: null as string | null }));
vi.mock("@/lib/shop/account/session", () => ({ getShopCustomer: async () => (me.id ? { id: me.id } : null) }));
const store = vi.hoisted(() => ({ readShopFileIfSmall: vi.fn(), deleteShopOrderFiles: vi.fn() }));
vi.mock("@/lib/shop/shopFiles", () => store);
const rl = vi.hoisted(() => ({ allowed: true }));
vi.mock("@/lib/rateLimit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/rateLimit")>()),
  hitRateLimit: vi.fn(async (rule: { limit: number }) => ({ allowed: rl.allowed, count: 1, limit: rule.limit, retryAfterSec: 60 })),
}));

import { GET } from "./route";

const MINE = "11111111-1111-4111-8111-111111111111";
const THEIRS = "22222222-2222-4222-8222-222222222222";
const row = (o: Partial<Row> & { customer?: string }): Row => ({
  id: MINE,
  fileUrl: "shop-orders/a.png",
  metaStatus: null,
  sizeBytes: 100,
  orderLine: { shopLineData: null },
  ...o,
  order: { shopCustomerId: o.customer ?? "me", source: "shop" },
});
const get = (id: string) => GET(new NextRequest(`https://anvi.md/api/shop/account/files/${id}/thumb`), { params: Promise.resolve({ id }) });

beforeEach(async () => {
  vi.clearAllMocks();
  me.id = "me";
  rl.allowed = true;
  db.rows = [row({}), row({ id: THEIRS, fileUrl: "shop-orders/b.png", customer: "other" })];
  // The part of the filter that keeps accounts apart, as the database applies it.
  db.file.findFirst.mockImplementation(
    async ({ where }: { where: { id: string; order: { shopCustomerId: string } } }) =>
      (db.rows as Row[]).find((r) => r.id === where.id && r.order.shopCustomerId === where.order.shopCustomerId) ?? null,
  );
  db.file.findMany.mockImplementation(async ({ where }: { where: { fileUrl: { in: string[] } } }) => (db.rows as Row[]).filter((r) => where.fileUrl.in.includes(r.fileUrl)));
  const png = await sharp({ create: { width: 1200, height: 600, channels: 3, background: "#cdac21" } }).png().toBuffer();
  store.readShopFileIfSmall.mockResolvedValue({ bytes: png });
});

describe("GET /api/shop/account/files/[id]/thumb", () => {
  it("own file: a small picture, kept only in this browser", async () => {
    const res = await get(MINE);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/webp");
    expect(res.headers.get("cache-control")).toBe("private, max-age=3600");
    expect(res.headers.get("vary")).toBe("Cookie");
    const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
    expect([meta.width, meta.height]).toEqual([480, 240]);
  });

  it("signed out: 401; another account's file or a made-up id: 404; storage is not read", async () => {
    me.id = null;
    expect((await get(MINE)).status).toBe(401);
    me.id = "me";
    expect((await get(THEIRS)).status).toBe(404);
    expect((await get("../../etc/passwd")).status).toBe(404);
    expect((await get("33333333-3333-4333-8333-333333333333")).status).toBe(404);
    expect(store.readShopFileIfSmall).not.toHaveBeenCalled();
    expect(db.file.findFirst.mock.calls[0]![0].where).toMatchObject({ id: THEIRS, order: { shopCustomerId: "me", source: "shop" }, fileUrl: { startsWith: "shop-orders/" } });
  });

  it("an object another account's order uses too is refused", async () => {
    (db.rows as Row[]).push(row({ id: THEIRS, customer: "other" }));
    expect((await get(MINE)).status).toBe(404);
    expect(store.readShopFileIfSmall).not.toHaveBeenCalled();
  });

  it("a PDF, a file too big, a missing or broken one: 404, never cached", async () => {
    db.rows = [row({ fileUrl: "shop-orders/a.pdf" })];
    expect((await get(MINE)).status).toBe(404);
    db.rows = [row({})];
    store.readShopFileIfSmall.mockResolvedValueOnce({ tooBig: true });
    expect((await get(MINE)).status).toBe(404);
    store.readShopFileIfSmall.mockResolvedValueOnce(null);
    expect((await get(MINE)).status).toBe(404);
    vi.spyOn(console, "error").mockImplementation(() => {});
    store.readShopFileIfSmall.mockResolvedValueOnce({ bytes: Buffer.from("not a picture") });
    const res = await get(MINE);
    expect(res.status).toBe(404);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("rate limit", async () => {
    rl.allowed = false;
    expect((await get(MINE)).status).toBe(429);
  });
});
