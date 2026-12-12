import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { COOKIE_TEXT_VERSION } from "@/lib/shop/analytics/cookieConsent";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  shopCookieConsent: { createMany: vi.fn(async () => ({ count: 1 })) },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
const limiter = vi.hoisted(() => ({ hitRateLimit: vi.fn(async () => ({ allowed: true, count: 1, limit: 60, retryAfterSec: 30 })) }));
vi.mock("@/lib/rateLimit", async (orig) => ({ ...(await orig<typeof import("@/lib/rateLimit")>()), ...limiter }));
const tp = vi.hoisted(() => ({ THIRD_PARTY_ON: true }));
vi.mock("@/lib/storefront/thirdPartyAnalytics", () => tp);

import { POST } from "./route";

const entry = {
  id: "a".repeat(32),
  consentId: "b".repeat(32),
  analytics: true,
  marketing: false,
  textVersion: COOKIE_TEXT_VERSION,
  lang: "ro",
  action: "custom",
};
const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new NextRequest("https://anvi.md/api/shop/consent", {
      method: "POST",
      body: typeof body === "string" ? body : JSON.stringify(body),
      headers: { host: "anvi.md", origin: "https://anvi.md", "sec-fetch-site": "same-origin", "user-agent": "Mozilla/5.0 QA", "x-real-ip": "203.0.113.9", ...headers },
    }),
  );

beforeEach(() => {
  db.shopCookieConsent.createMany.mockClear();
  limiter.hitRateLimit.mockClear();
  tp.THIRD_PARTY_ON = true;
});

describe("POST /api/shop/consent", () => {
  it("stores exactly the entry: no IP, user agent or time from the browser; a repeat is ignored by id", async () => {
    const res = await post(entry);
    expect(res.status).toBe(204);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(db.shopCookieConsent.createMany).toHaveBeenCalledWith({ data: [entry], skipDuplicates: true });
  });
  it("404 when no tracker id is configured", async () => {
    tp.THIRD_PARTY_ON = false;
    expect((await post(entry)).status).toBe(404);
    expect(limiter.hitRateLimit).not.toHaveBeenCalled();
  });
  it("403 from another site", async () => {
    expect((await post(entry, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post(entry, { "sec-fetch-site": "same-site" })).status).toBe(403);
    expect((await post(entry, { origin: "https://evil.test" })).status).toBe(403);
    expect((await post(entry, { origin: "null" })).status).toBe(403);
  });
  it("429 when too frequent", async () => {
    limiter.hitRateLimit.mockResolvedValueOnce({ allowed: false, count: 61, limit: 60, retryAfterSec: 30 });
    const res = await post(entry);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("30");
    expect(limiter.hitRateLimit).toHaveBeenCalledWith(expect.objectContaining({ name: "shop-consent", limit: 60 }), "203.0.113.9");
  });
  it("400 / 413 for bad bodies", async () => {
    expect((await post("{")).status).toBe(400);
    expect((await post({ ...entry, createdAt: "2020-01-01" })).status).toBe(400);
    expect((await post({ ...entry, action: "decline" })).status).toBe(400);
    expect((await post(JSON.stringify({ ...entry, pad: "x".repeat(2000) }))).status).toBe(413);
    expect(db.shopCookieConsent.createMany).not.toHaveBeenCalled();
  });
  it("500 when the database fails, so the browser tries again", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    db.shopCookieConsent.createMany.mockRejectedValueOnce(new Error("db"));
    expect((await post(entry)).status).toBe(500);
    err.mockRestore();
  });
});
