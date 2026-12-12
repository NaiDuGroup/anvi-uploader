import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  shopEvent: { deleteMany: vi.fn(async () => ({ count: 3 })) },
  corporateRequest: { updateMany: vi.fn(async () => ({ count: 2 })) },
  shopCookieConsent: { deleteMany: vi.fn(async () => ({ count: 4 })) },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/storefront/catalog", () => ({ tryLoadShopCatalog: async () => null }));

import { GET } from "./route";

const req = (auth?: string) =>
  new NextRequest("https://print.anvi.md/api/cron/shop-events-retention", { headers: auth ? { authorization: auth } : {} });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  db.shopEvent.deleteMany.mockClear();
  db.corporateRequest.updateMany.mockClear();
  db.shopCookieConsent.deleteMany.mockClear();
});

describe("shop events retention cron", () => {
  it("refuses a wrong secret", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect((await GET(req("Bearer nope"))).status).toBe(401);
    expect((await GET(req())).status).toBe(401);
    expect(db.shopEvent.deleteMany).not.toHaveBeenCalled();
    expect(db.corporateRequest.updateMany).not.toHaveBeenCalled();
  });

  it("deletes events older than 180 days and erases corporate request IPs older than 12 months", async () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-05T03:45:00.000Z"));
    const res = await GET(req("Bearer s3cret"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, deleted: 3, retentionDays: 180, corporateIpsErased: 2, corporateIpRetentionMonths: 12, consentLogDeleted: 4, consentLogRetentionMonths: 36 });
    expect(db.shopCookieConsent.deleteMany).toHaveBeenCalledWith({ where: { createdAt: { lt: new Date("2023-11-05T03:45:00.000Z") } } });
    expect(db.shopEvent.deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: new Date("2026-05-09T03:45:00.000Z") } },
    });
    expect(db.corporateRequest.updateMany).toHaveBeenCalledWith({
      where: {
        createdAt: { lt: new Date("2025-11-05T03:45:00.000Z") },
        OR: [{ ip: { not: null } }, { userAgent: { not: null } }],
      },
      data: { ip: null, userAgent: null },
    });
  });

  it("one failing job does not stop the others, and the cron answers 500", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    db.shopEvent.deleteMany.mockRejectedValueOnce(new Error("db"));
    const res = await GET(req());
    expect(res.status).toBe(500);
    expect(await res.json()).toMatchObject({ ok: false, deleted: null, corporateIpsErased: 2, consentLogDeleted: 4 });
    db.shopCookieConsent.deleteMany.mockRejectedValueOnce(new Error("db"));
    expect(await (await GET(req())).json()).toMatchObject({ ok: false, deleted: 3, corporateIpsErased: 2, consentLogDeleted: null });
    err.mockRestore();
  });
});
