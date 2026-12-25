import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { config, middleware } from "./middleware";
import { ACCOUNTANT_READ_ONLY_ERROR } from "@/lib/accountantAccess";

function call(url: string, cookies: Record<string, string> = {}) {
  const u = new URL(url);
  const headers = new Headers({ host: u.host });
  const c = Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ");
  if (c) headers.set("cookie", c);
  return middleware(new NextRequest(u, { headers }));
}

afterEach(() => vi.unstubAllEnvs());

describe("middleware — shop host (anvi.md)", () => {
  it("rewrites / and /x to the storefront, with noindex and the clean path header", () => {
    const home = call("https://anvi.md/");
    expect(new URL(home.headers.get("x-middleware-rewrite")!).pathname).toBe("/shop");
    expect(home.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(home.headers.get("x-middleware-request-x-shop-path")).toBe("/");

    const cat = call("https://anvi.md/cani?sort=1");
    const target = new URL(cat.headers.get("x-middleware-rewrite")!);
    expect(target.pathname).toBe("/shop/cani");
    expect(target.search).toBe("?sort=1");
    expect(cat.headers.get("x-middleware-request-x-shop-path")).toBe("/cani");
  });

  it("storefront pages send Referrer-Policy: strict-origin (order / login links never leave as a referrer)", () => {
    for (const url of ["https://anvi.md/", "https://anvi.md/comanda/SECRET", "https://anvi.md/cont/verifica?token=T", "https://anvi.md/shop/pay/test"]) {
      expect(call(url).headers.get("referrer-policy"), url).toBe("strict-origin");
    }
    expect(call("https://print.anvi.md/shop/comanda/SECRET").headers.get("referrer-policy")).toBe("strict-origin");
    expect(call("https://print.anvi.md/shop").headers.get("referrer-policy")).toBe("strict-origin");
    // The uploader / admin keep the site-wide default from next.config.ts.
    expect(call("https://print.anvi.md/").headers.get("referrer-policy")).toBeNull();
  });

  it("passes the ?lang= of the address on, and never a header the visitor sent", () => {
    expect(call("https://anvi.md/cani?lang=ru").headers.get("x-middleware-request-x-shop-url-lang")).toBe("ru");
    const res = middleware(new NextRequest("https://anvi.md/cani", { headers: { host: "anvi.md", "x-shop-url-lang": "ru" } }));
    expect(res.headers.get("x-middleware-request-x-shop-url-lang")).toBeNull();
  });

  it("keeps /shop/... without a rewrite", () => {
    const res = call("https://anvi.md/shop/cos");
    expect(res.headers.get("x-middleware-rewrite")).toBeNull();
    expect(res.headers.get("x-middleware-next")).toBe("1");
    expect(res.headers.get("x-middleware-request-x-shop-path")).toBe("/cos");
  });

  it("redirects www → anvi.md", () => {
    const res = call("https://www.anvi.md/p/cana-alba?a=1");
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://anvi.md/p/cana-alba?a=1");
  });

  it("sends /admin and the cabinet to print.anvi.md, even with a session cookie", () => {
    const admin = call("https://anvi.md/admin/orders?x=1", { admin_session: "t" });
    expect(admin.status).toBe(307);
    expect(admin.headers.get("location")).toBe("https://print.anvi.md/admin/orders?x=1");
    expect(call("https://anvi.md/cabinet/login").headers.get("location")).toBe("https://print.anvi.md/cabinet/login");
    expect(call("https://anvi.md/track/abc").headers.get("location")).toBe("https://print.anvi.md/track/abc");
  });

  it("serves robots.txt Disallow: / during the closed test", async () => {
    const res = call("https://anvi.md/robots.txt");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("User-agent: *\nDisallow: /\n");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
  });

  it("launched (SHOP_LAUNCHED=1): no noindex header, robots.txt allows + lists the sitemap", async () => {
    vi.stubEnv("SHOP_LAUNCHED", "1");
    expect(call("https://anvi.md/").headers.get("x-robots-tag")).toBeNull();
    const robots = call("https://anvi.md/robots.txt");
    expect(robots.headers.get("x-middleware-next")).toBeNull();
    const text = await robots.text();
    expect(text).toContain("Allow: /\n");
    expect(text).toContain("Sitemap: https://anvi.md/sitemap.xml");
    expect(new URL(call("https://anvi.md/sitemap.xml").headers.get("x-middleware-rewrite")!).pathname).toBe("/shop/sitemap.xml");
  });

  it("honours SHOP_HOSTS", () => {
    vi.stubEnv("SHOP_HOSTS", "shop.localhost");
    expect(new URL(call("http://shop.localhost:3000/cani").headers.get("x-middleware-rewrite")!).pathname).toBe("/shop/cani");
    // anvi.md is then an ordinary host.
    expect(call("https://anvi.md/cani").headers.get("x-middleware-rewrite")).toBeNull();
  });
});

describe("middleware — print.anvi.md (unchanged)", () => {
  const P = "https://print.anvi.md";

  it("leaves the uploader, /shop and robots.txt alone (no rewrite, no noindex)", () => {
    for (const path of ["/", "/mug", "/track/abc", "/shop", "/shop/cani", "/robots.txt", "/administrare"]) {
      const res = call(P + path);
      expect(res.headers.get("x-middleware-next"), path).toBe("1");
      expect(res.headers.get("x-middleware-rewrite"), path).toBeNull();
      expect(res.headers.get("location"), path).toBeNull();
      // The storefront copy under /shop is never indexed here (anvi.md is canonical); the rest is untouched.
      expect(res.headers.get("x-robots-tag"), path).toBe(path.startsWith("/shop") ? "noindex, nofollow" : null);
    }
  });

  it("print.anvi.md/shop stays noindex after the launch too", () => {
    vi.stubEnv("SHOP_LAUNCHED", "1");
    expect(call(`${P}/shop/cani`).headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(call(`${P}/`).headers.get("x-robots-tag")).toBeNull();
  });

  it("admin: login when signed out, through with a session, cabinet for a customer", () => {
    expect(call(`${P}/admin/orders`).headers.get("location")).toBe(`${P}/admin/login`);
    expect(call(`${P}/admin`).headers.get("location")).toBe(`${P}/admin/login`);
    expect(call(`${P}/admin/orders`, { admin_session: "t" }).headers.get("x-middleware-next")).toBe("1");
    expect(call(`${P}/admin/orders`, { customer_session: "c" }).headers.get("location")).toBe(`${P}/cabinet`);
    expect(call(`${P}/admin/login`).headers.get("x-middleware-next")).toBe("1");
    expect(call(`${P}/admin/login`, { customer_session: "c" }).headers.get("location")).toBe(`${P}/cabinet`);
  });

  it("cabinet: login redirect keeps the target; staff go to admin", () => {
    expect(call(`${P}/cabinet/orders?p=2`).headers.get("location")).toBe(
      `${P}/cabinet/login?redirect=${encodeURIComponent("/cabinet/orders?p=2")}`,
    );
    expect(call(`${P}/cabinet`).headers.get("location")).toBe(`${P}/cabinet/login`);
    expect(call(`${P}/cabinet/login`, { admin_session: "t" }).headers.get("location")).toBe(`${P}/admin/orders`);
    expect(call(`${P}/cabinet/orders`, { customer_session: "c" }).headers.get("x-middleware-next")).toBe("1");
  });

  it("localhost behaves like print.anvi.md", () => {
    expect(call("http://localhost:3000/shop").headers.get("x-middleware-rewrite")).toBeNull();
    expect(call("http://localhost:3000/admin").headers.get("location")).toBe("http://localhost:3000/admin/login");
  });

  it("matcher skips the API and Next build assets", () => {
    const re = new RegExp(`^${(config.matcher[0] as string).replace("/((?!", "/(?!").replace(").*)", ").*")}$`);
    expect(re.test("/api/shop/checkout")).toBe(false);
    expect(re.test("/_next/static/chunk.js")).toBe(false);
    expect(re.test("/admin/orders")).toBe(true);
    expect(re.test("/robots.txt")).toBe(true);
    expect(re.test("/")).toBe(true);
  });
});

describe("middleware — accountant sessions", () => {
  const acct = { admin_session: "acct_0123abcd" };

  function callApi(method: string, url: string, cookies: Record<string, string>) {
    const u = new URL(url);
    const headers = new Headers({ host: u.host, cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") });
    return middleware(new NextRequest(u, { method, headers }));
  }

  it("the API matcher only fires for an accountant cookie", () => {
    const api = config.matcher[1] as { source: string; has: Array<{ type: string; key: string; value: string }> };
    expect(api.source).toBe("/api/:path*");
    expect(api.has).toEqual([{ type: "cookie", key: "admin_session", value: "acct_.*" }]);
    const value = new RegExp(`^${api.has[0]!.value}$`);
    expect(value.test("acct_0123")).toBe(true);
    expect(value.test("0123abcd")).toBe(false);
  });

  it("refuses bookkeeping writes and every other admin API with 403", async () => {
    for (const [method, path] of [
      ["PUT", "/api/admin/settlements/category"],
      ["POST", "/api/admin/fiscal-invoices/sync"],
      ["POST", "/api/admin/bank-transactions/x/match"],
      ["POST", "/api/admin/accountant-questions"],
      ["GET", "/api/admin/users"],
      ["GET", "/api/orders"],
      ["POST", "/api/upload-url"],
    ] as const) {
      const res = callApi(method, `https://print.anvi.md${path}`, acct);
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(await res.json()).toEqual({ error: ACCOUNTANT_READ_ONLY_ERROR });
      expect(ACCOUNTANT_READ_ONLY_ERROR).toBe("Только просмотр: у бухгалтера нет прав на изменение");
    }
  });

  it("lets bookkeeping reads and the question answers through", () => {
    for (const [method, path] of [
      ["GET", "/api/admin/settlements"],
      ["GET", "/api/admin/reconciliation/queue"],
      ["PATCH", "/api/admin/accountant-questions/abc"],
      ["POST", "/api/admin/accountant-questions/abc/messages"],
      ["POST", "/api/auth/logout"],
    ] as const) {
      const res = callApi(method, `https://print.anvi.md${path}`, acct);
      expect(res.headers.get("x-middleware-next"), `${method} ${path}`).toBe("1");
    }
  });

  it("does nothing to other sessions' API calls", () => {
    const res = callApi("PUT", "https://print.anvi.md/api/admin/settlements/category", { admin_session: "0123abcd" });
    expect(res.headers.get("x-middleware-next")).toBe("1");
  });

  it("keeps the accountant inside «Бухгалтерия»", () => {
    const orders = call("https://print.anvi.md/admin/orders", acct);
    expect(orders.status).toBe(307);
    expect(orders.headers.get("location")).toBe("https://print.anvi.md/admin/bookkeeping/questions");
    expect(call("https://print.anvi.md/admin", acct).headers.get("location")).toBe(
      "https://print.anvi.md/admin/bookkeeping/questions",
    );
    expect(call("https://print.anvi.md/admin/bookkeeping/settlements/1", acct).headers.get("x-middleware-next")).toBe("1");
    expect(call("https://print.anvi.md/admin/login", acct).headers.get("x-middleware-next")).toBe("1");
    // Staff unchanged.
    expect(call("https://print.anvi.md/admin/orders", { admin_session: "t" }).headers.get("x-middleware-next")).toBe("1");
  });

  it("sends old «Бухгалтерия» URLs to the new tabs (staff and accountant)", () => {
    for (const cookies of [{ admin_session: "t" }, acct]) {
      const loc = (path: string) => {
        const res = call(`https://print.anvi.md${path}`, cookies);
        expect(res.status, path).toBe(307);
        return res.headers.get("location");
      };
      expect(loc("/admin/bookkeeping")).toBe("https://print.anvi.md/admin/bookkeeping/today");
      expect(loc("/admin/bookkeeping/reconciliation?tab=statements")).toBe("https://print.anvi.md/admin/bookkeeping/documents/statements");
      expect(loc("/admin/bookkeeping/reconciliation?tab=act&idno=1003600000001")).toBe(
        "https://print.anvi.md/admin/bookkeeping/settlements/1003600000001",
      );
      expect(loc("/admin/bookkeeping/settlements?view=checks")).toBe("https://print.anvi.md/admin/bookkeeping/clients/checks");
      expect(loc("/admin/bookkeeping/sales")).toBe("https://print.anvi.md/admin/bookkeeping/documents/sales");
      // New pages and the firm card pass.
      expect(call("https://print.anvi.md/admin/bookkeeping/today", cookies).headers.get("x-middleware-next")).toBe("1");
      expect(call("https://print.anvi.md/admin/bookkeeping/settlements/1", cookies).headers.get("x-middleware-next")).toBe("1");
      expect(call("https://print.anvi.md/admin/bookkeeping/purchases/payments", cookies).headers.get("x-middleware-next")).toBe("1");
    }
  });
});

