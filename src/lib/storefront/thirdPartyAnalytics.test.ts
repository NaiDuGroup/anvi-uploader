import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CONSENT_KEY, PURCHASES_KEY, serializeConsent } from "@/lib/shop/analytics/thirdParty";

type Fake = {
  win: Record<string, unknown> & { dataLayer?: unknown[]; fbq?: { queue: unknown[][] } };
  store: Map<string, string>;
};

function fakeBrowser(
  opts: { consent?: "granted" | "denied"; dnt?: boolean; path?: string; search?: string; referrer?: string } = {},
): Fake {
  const store = new Map<string, string>();
  if (opts.consent) store.set(CONSENT_KEY, serializeConsent(opts.consent, Date.now()));
  const pathname = opts.path ?? "/shop/p/cana";
  const search = opts.search ?? "?utm_source=fb&phone=069";
  const win: Fake["win"] = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    },
    location: {
      pathname,
      search,
      origin: "https://anvi.md",
      href: `https://anvi.md${pathname}${search}`,
      hostname: "anvi.md",
      reload: vi.fn(),
    },
    setTimeout: (f: () => void, ms: number) => setTimeout(f, ms),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
  };
  vi.stubGlobal("window", win);
  vi.stubGlobal("navigator", { doNotTrack: opts.dnt ? "1" : null, userAgent: "Mozilla/5.0" });
  vi.stubGlobal("document", { referrer: opts.referrer ?? "https://anvi.md/comanda/SECRET", cookie: "" });
  return { win, store };
}

async function load(env: { ga?: string; meta?: string; rate?: string } = { ga: "G-TEST123", meta: "1234567890" }) {
  vi.resetModules();
  vi.stubEnv("NEXT_PUBLIC_GA4_ID", env.ga ?? "");
  vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", env.meta ?? "");
  vi.stubEnv("NEXT_PUBLIC_META_MDL_PER_EUR", env.rate ?? "");
  return import("./thirdPartyAnalytics");
}

function gaEvents(win: Fake["win"]): [string, string, Record<string, unknown>][] {
  return (win.dataLayer ?? [])
    .map((a) => Array.from(a as ArrayLike<unknown>))
    .filter((a) => a[0] === "event") as [string, string, Record<string, unknown>][];
}

function pixelTracks(win: Fake["win"]): unknown[][] {
  return (win.fbq?.queue ?? []).filter((a) => a[0] === "track");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("adapter", () => {
  it("sends nothing and defines nothing before consent", async () => {
    const { win } = fakeBrowser();
    const m = await load();
    m.forwardShopEvent("page_view", { path: "/shop/p/cana" });
    m.forwardShopEvent("add_to_cart", { product: "cana", value: 10 });
    expect(win.dataLayer).toBeUndefined();
    expect(win.fbq).toBeUndefined();
  });

  it("sends nothing after decline or with DNT, even with a stored accept", async () => {
    let f = fakeBrowser({ consent: "denied" });
    let m = await load();
    m.forwardShopEvent("checkout_start");
    expect(f.win.dataLayer).toBeUndefined();
    f = fakeBrowser({ consent: "granted", dnt: true });
    m = await load();
    m.forwardShopEvent("checkout_start");
    expect(f.win.dataLayer).toBeUndefined();
    expect(m.readConsent()).toBe("optout");
  });

  it("no ids: nothing at all", async () => {
    const { win } = fakeBrowser({ consent: "granted" });
    const m = await load({});
    expect(m.THIRD_PARTY_ON).toBe(false);
    m.forwardShopEvent("page_view");
    expect(win.dataLayer).toBeUndefined();
  });

  it("after consent: consent mode v2 + mapped events, redacted location, no PII", async () => {
    const { win } = fakeBrowser({ consent: "granted", search: "?utm_source=fb", referrer: "https://anvi.md/" });
    const m = await load();
    m.forwardShopEvent("page_view", { path: "/shop/p/cana", category: "cani" });
    m.forwardShopEvent("add_to_cart", { product: "cana", value: 120 });
    const layer = (win.dataLayer ?? []).map((a) => Array.from(a as ArrayLike<unknown>));
    expect(layer[0]).toEqual(["consent", "default", expect.objectContaining({ ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" })]);
    expect(layer[1]).toEqual(["consent", "update", expect.objectContaining({ ad_storage: "granted", analytics_storage: "granted" })]);
    expect(layer.find((a) => a[0] === "config")).toEqual(["config", "G-TEST123", expect.objectContaining({ send_page_view: false })]);
    const ev = gaEvents(win);
    expect(ev.map((e) => e[1])).toEqual(["page_view", "view_item", "add_to_cart"]);
    expect(ev[0]![2].page_location).toBe("https://anvi.md/shop/p/cana?utm_source=fb");
    expect(pixelTracks(win).map((a) => a[1])).toEqual(["PageView", "ViewContent", "AddToCart"]);
    const fbq = win.fbq!.queue;
    expect(fbq.findIndex((a) => a[0] === "set" && a[1] === "autoConfig")).toBeLessThan(fbq.findIndex((a) => a[0] === "init"));
    // Meta's automatic PageView on history changes is off (it would send the raw address).
    expect((win.fbq as unknown as { disablePushState?: boolean }).disablePushState).toBe(true);
    expect((win.fbq as unknown as { allowDuplicatePageViews?: boolean }).allowDuplicatePageViews).toBe(true);
  });

  it("GA never sees unknown query parameters or our sensitive referrer", async () => {
    const { win } = fakeBrowser({ consent: "granted" });
    const m = await load();
    m.forwardShopEvent("page_view", { path: "/shop/p/cana" });
    const layer = (win.dataLayer ?? []).map((a) => Array.from(a as ArrayLike<unknown>));
    expect(JSON.stringify(layer.filter((a) => a[0] === "set"))).not.toContain("SECRET");
    expect(JSON.stringify(win.dataLayer)).not.toContain("phone");
    expect(gaEvents(win)[0]![2].page_location).toBe("https://anvi.md/shop/p/cana?utm_source=fb");
  });

  it("no Pixel when the query has anything but attribution parameters (login link, tester link, ?next=)", async () => {
    for (const [path, search] of [
      ["/shop/p/cana", "?utm_source=fb&phone=069"],
      ["/shop", "?token=QAFAKELOGINTOKEN999"],
      ["/shop/cont/verifica", "?token=QAFAKELOGINTOKEN999"],
      ["/shop/tester", "?token=T"],
      ["/shop/cont", "?next=/cont/comenzi/12426"],
    ] as const) {
      const { win } = fakeBrowser({ consent: "granted", path, search, referrer: "" });
      const m = await load();
      m.forwardShopEvent("page_view");
      expect(pixelTracks(win), path + search).toEqual([]);
      expect(gaEvents(win).length).toBeGreaterThan(0);
      expect(JSON.stringify(win.dataLayer)).not.toMatch(/QAFAKE|token=|next=/);
    }
  });

  it("no Pixel when the referrer is one of our sensitive pages; back on after client navigation to a normal page", async () => {
    let f = fakeBrowser({ consent: "granted", path: "/shop", search: "", referrer: "https://anvi.md/shop/comanda/SECRET" });
    let m = await load();
    m.forwardShopEvent("page_view");
    expect(pixelTracks(f.win)).toEqual([]);

    f = fakeBrowser({ consent: "granted", path: "/shop/cont", search: "", referrer: "" });
    m = await load();
    m.forwardShopEvent("page_view");
    expect(pixelTracks(f.win)).toEqual([]);
    // Client navigation from the account to the home page: fbevents takes `dl` from the
    // address at call time and `rl` from document.referrer, so nothing of /cont is sent.
    (f.win.location as { pathname: string; href: string }).pathname = "/shop";
    (f.win.location as { pathname: string; href: string }).href = "https://anvi.md/shop";
    m.forwardShopEvent("page_view");
    expect(pixelTracks(f.win).map((a) => a[1])).toEqual(["PageView"]);
    expect(gaEvents(f.win).filter((e) => e[1] === "page_view")).toHaveLength(2);
  });

  it("Pixel values: EUR with NEXT_PUBLIC_META_MDL_PER_EUR, no value / currency without it; GA stays MDL", async () => {
    let f = fakeBrowser({ consent: "granted", path: "/shop/checkout", search: "", referrer: "" });
    let m = await load({ ga: "G-TEST123", meta: "1234567890", rate: "19.6" });
    await m.trackPurchase("12425", 1267, 20);
    expect(pixelTracks(f.win)).toEqual([["track", "Purchase", { value: 64.64, currency: "EUR" }, { eventID: "12425" }]]);
    expect(gaEvents(f.win).find((e) => e[1] === "purchase")![2]).toMatchObject({ value: 1267, currency: "MDL" });

    f = fakeBrowser({ consent: "granted", path: "/shop/checkout", search: "", referrer: "" });
    m = await load();
    await m.trackPurchase("12426", 280, 20);
    m.forwardShopEvent("checkout_start", { value: 280, items: [{ product: "tricou", quantity: 1, total: 280 }] });
    expect(pixelTracks(f.win)[0]).toEqual(["track", "Purchase", {}, { eventID: "12426" }]);
    expect(JSON.stringify(f.win.fbq!.queue)).not.toContain("MDL");
  });

  it("empty checkout: no begin_checkout / InitiateCheckout", async () => {
    const { win } = fakeBrowser({ consent: "granted", path: "/shop/checkout", search: "", referrer: "" });
    const m = await load();
    m.forwardShopEvent("checkout_start", { items: [] });
    expect(gaEvents(win)).toEqual([]);
    expect(pixelTracks(win)).toEqual([]);
  });

  it("no Pixel events on the order page (its address is the order link)", async () => {
    const { win } = fakeBrowser({ consent: "granted", path: "/comanda/SECRET" });
    const m = await load();
    m.forwardShopEvent("page_view");
    expect(pixelTracks(win)).toEqual([]);
    expect(gaEvents(win)[0]![2].page_location).toBe("https://anvi.md/comanda/:token?utm_source=fb");
  });

  it("purchase fires once per order number", async () => {
    const { win, store } = fakeBrowser({ consent: "granted", path: "/shop/checkout", search: "", referrer: "https://anvi.md/" });
    const m = await load();
    await m.trackPurchase("11472", 350, 20);
    await m.trackPurchase("11472", 350, 20);
    const purchases = gaEvents(win).filter((e) => e[1] === "purchase");
    expect(purchases).toHaveLength(1);
    expect(purchases[0]![2]).toMatchObject({ transaction_id: "11472", value: 350, currency: "MDL" });
    expect(pixelTracks(win)).toEqual([["track", "Purchase", {}, { eventID: "11472" }]]);
    expect(JSON.parse(store.get(PURCHASES_KEY)!)).toEqual(["11472"]);
  });

  it("purchase without consent: nothing sent, nothing recorded", async () => {
    const { win, store } = fakeBrowser({ path: "/shop/checkout" });
    const m = await load();
    await m.trackPurchase("5", 10, 20);
    expect(win.dataLayer).toBeUndefined();
    expect(store.has(PURCHASES_KEY)).toBe(false);
  });

  it("setConsent stores the choice for the banner", async () => {
    const { store } = fakeBrowser();
    const m = await load();
    expect(m.readConsent()).toBe("unknown");
    m.setConsent("denied");
    expect(m.readConsent()).toBe("denied");
    expect(store.has(CONSENT_KEY)).toBe(true);
    m.setConsent("granted");
    expect(m.consentGranted()).toBe(true);
  });
});

describe("rendering", () => {
  it("no ids → the component renders nothing", async () => {
    const m = await load({});
    const { ShopThirdPartyAnalytics, CookieSettingsButton } = await import("@/components/shop/ShopThirdPartyAnalytics");
    expect(m.THIRD_PARTY_ON).toBe(false);
    expect(renderToStaticMarkup(createElement(ShopThirdPartyAnalytics))).toBe("");
    expect(renderToStaticMarkup(createElement(CookieSettingsButton))).toBe("");
  });

  it("with ids, the server render is still empty (no banner flash, no scripts before consent)", async () => {
    await load();
    const { ShopThirdPartyAnalytics, CookieSettingsButton } = await import("@/components/shop/ShopThirdPartyAnalytics");
    expect(renderToStaticMarkup(createElement(ShopThirdPartyAnalytics))).toBe("");
    expect(renderToStaticMarkup(createElement(CookieSettingsButton))).toContain("Setări cookie");
  });
});

describe("storefront only", () => {
  const root = path.resolve(__dirname, "../../app");
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      return statSync(p).isDirectory() ? files(p) : /\.(tsx?|jsx?)$/.test(n) ? [p] : [];
    });
  }
  it("only the shop layout renders the GA / Pixel component", () => {
    const users = files(root).filter((f) => /ShopThirdPartyAnalytics/.test(readFileSync(f, "utf8")));
    expect(users.map((f) => path.relative(root, f))).toEqual([path.join("shop", "layout.tsx")]);
  });
  it("no other app code loads gtag / fbevents", () => {
    const hits = files(path.resolve(__dirname, "../.."))
      .filter((f) => !f.endsWith(".test.ts"))
      .filter((f) => /googletagmanager\.com|connect\.facebook\.net/.test(readFileSync(f, "utf8")));
    expect(hits.map((f) => path.basename(f))).toEqual(["ShopThirdPartyAnalytics.tsx"]);
  });
});
