import { describe, expect, it } from "vitest";
import {
  CONSENT_DAYS,
  CONSENT_KEY,
  PURCHASES_KEY,
  claimPurchase,
  cleanGa4Id,
  cleanMdlPerEur,
  cleanMetaPixelId,
  cleanOrderNumber,
  consentState,
  mapShopEvent,
  parseConsent,
  pixelAllowedQuery,
  pixelAllowedUrl,
  pixelBlockedPath,
  pixelSafeReferrer,
  pixelValue,
  purchaseCalls,
  safePageLocation,
  serializeConsent,
  thirdPartyConfig,
  thirdPartyEnabled,
} from "./thirdParty";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 12);

describe("config", () => {
  it("is off without ids and with malformed ids", () => {
    expect(thirdPartyEnabled(thirdPartyConfig({}))).toBe(false);
    expect(thirdPartyEnabled(thirdPartyConfig({ NEXT_PUBLIC_GA4_ID: "", NEXT_PUBLIC_META_PIXEL_ID: " " }))).toBe(false);
    expect(cleanGa4Id("UA-1234-1")).toBeNull();
    expect(cleanGa4Id("G-ABC';alert(1)//")).toBeNull();
    expect(cleanMetaPixelId("12ab")).toBeNull();
  });
  it("accepts real-looking ids", () => {
    const c = thirdPartyConfig({ NEXT_PUBLIC_GA4_ID: " g-test123 ", NEXT_PUBLIC_META_PIXEL_ID: "1234567890" });
    expect(c).toEqual({ ga4Id: "G-TEST123", metaPixelId: "1234567890", metaMdlPerEur: null });
    expect(thirdPartyEnabled({ ga4Id: null, metaPixelId: "1234567890", metaMdlPerEur: null })).toBe(true);
  });
  it("MDL per EUR: a plausible number or nothing (no default rate)", () => {
    expect(thirdPartyConfig({ NEXT_PUBLIC_META_MDL_PER_EUR: "19.6" }).metaMdlPerEur).toBe(19.6);
    expect(cleanMdlPerEur(" 19,6 ")).toBe(19.6);
    expect(cleanMdlPerEur("")).toBeNull();
    expect(cleanMdlPerEur(undefined)).toBeNull();
    expect(cleanMdlPerEur("0")).toBeNull();
    expect(cleanMdlPerEur("-19")).toBeNull();
    expect(cleanMdlPerEur("1e3")).toBeNull();
    expect(cleanMdlPerEur("abc")).toBeNull();
  });
});

describe("consent", () => {
  it("round-trips a choice", () => {
    expect(parseConsent(serializeConsent("granted", NOW), NOW + DAY)).toBe("granted");
    expect(parseConsent(serializeConsent("denied", NOW), NOW)).toBe("denied");
  });
  it("expires after the consent period and ignores junk", () => {
    expect(parseConsent(serializeConsent("granted", NOW), NOW + (CONSENT_DAYS + 1) * DAY)).toBeNull();
    expect(parseConsent("{", NOW)).toBeNull();
    expect(parseConsent(JSON.stringify({ v: 1, choice: "yes", at: NOW }), NOW)).toBeNull();
    expect(parseConsent(JSON.stringify({ v: 1, choice: "granted", at: NOW + 10 * DAY }), NOW)).toBeNull();
    expect(parseConsent(null, NOW)).toBeNull();
  });
  it("defaults to unknown (no scripts) and DNT / GPC wins over a stored accept", () => {
    expect(consentState(null, false, NOW)).toBe("unknown");
    expect(consentState(serializeConsent("granted", NOW), true, NOW)).toBe("optout");
    expect(consentState(serializeConsent("granted", NOW), false, NOW)).toBe("granted");
  });
  it("uses its own storage key", () => {
    expect(CONSENT_KEY).toBe("anvi_cookie_consent");
  });
});

describe("page location", () => {
  it("redacts the order token and account order numbers, keeps attribution params only", () => {
    expect(safePageLocation("https://anvi.md/comanda/abcDEF123?pay=ok")).toBe("https://anvi.md/comanda/:token");
    expect(safePageLocation("https://print.anvi.md/shop/cont/comenzi/11472")).toBe("https://print.anvi.md/shop/cont/comenzi/:n");
    expect(safePageLocation("https://anvi.md/p/cana?utm_source=fb&gclid=x1&email=a%40b.md&phone=069")).toBe(
      "https://anvi.md/p/cana?utm_source=fb&gclid=x1",
    );
    expect(safePageLocation("not a url")).toBe("");
  });
  it("blocks the Pixel on pages with secrets in the address", () => {
    expect(pixelBlockedPath("/comanda/abc")).toBe(true);
    expect(pixelBlockedPath("/shop/comanda/abc")).toBe(true);
    expect(pixelBlockedPath("/cont/comenzi/12")).toBe(true);
    expect(pixelBlockedPath("/shop/pay/test")).toBe(true);
    expect(pixelBlockedPath("/p/cana")).toBe(false);
    expect(pixelBlockedPath("/shop")).toBe(false);
    expect(pixelBlockedPath("/checkout")).toBe(false);
  });
  it("blocks the Pixel on every account / auth / token section", () => {
    for (const p of [
      "/cont",
      "/shop/cont",
      "/cont/verifica",
      "/shop/cont/verifica",
      "/cont/date",
      "/cont/fisiere",
      "/cont/comenzi",
      "/shop/tester",
      "/tester",
      "/pay/test",
      "/comenzi",
      "/companii/multumim",
      "/shop/Comanda/ABC",
      "/shop//comanda/abc",
    ]) {
      expect(pixelBlockedPath(p), p).toBe(true);
    }
    for (const p of ["/companii", "/p/cana", "/cani", "/cos", "/printare", "/contacte-x"]) expect(pixelBlockedPath(p), p).toBe(false);
  });
  it("Pixel query allowlist: utm_* and click ids only", () => {
    expect(pixelAllowedQuery("")).toBe(true);
    expect(pixelAllowedQuery("?utm_source=fb&utm_campaign=x&fbclid=1&gclid=2&gbraid=3&wbraid=4")).toBe(true);
    expect(pixelAllowedQuery("?token=SECRET")).toBe(false);
    expect(pixelAllowedQuery("?utm_source=fb&next=/cont/comenzi/12")).toBe(false);
    expect(pixelAllowedQuery("?edit=line1")).toBe(false);
    expect(pixelAllowedQuery("?nr=55")).toBe(false);
    expect(pixelAllowedQuery("?lang=ru")).toBe(false);
  });
  it("Pixel address check: path, query and hash", () => {
    expect(pixelAllowedUrl("https://anvi.md/p/cana?utm_source=fb")).toBe(true);
    expect(pixelAllowedUrl("https://anvi.md/cani#top")).toBe(true);
    expect(pixelAllowedUrl("https://anvi.md/cont/verifica?token=QAFAKELOGINTOKEN999")).toBe(false);
    expect(pixelAllowedUrl("https://print.anvi.md/shop/tester?token=X")).toBe(false);
    expect(pixelAllowedUrl("https://anvi.md/cont?next=/cont/comenzi/12426")).toBe(false);
    expect(pixelAllowedUrl("https://anvi.md/shop?token=X")).toBe(false);
    expect(pixelAllowedUrl("https://anvi.md/p/cana#token=abc.def/ghi")).toBe(false);
    expect(pixelAllowedUrl("nope")).toBe(false);
  });
  it("Pixel referrer check: our sensitive pages are not a safe referrer", () => {
    const o = "https://anvi.md";
    expect(pixelSafeReferrer("", o)).toBe(true);
    expect(pixelSafeReferrer("https://anvi.md/", o)).toBe(true);
    expect(pixelSafeReferrer("https://www.google.com/search?q=x", o)).toBe(true);
    expect(pixelSafeReferrer("https://anvi.md/comanda/SECRET", o)).toBe(false);
    expect(pixelSafeReferrer("https://anvi.md/cont/verifica?token=T", o)).toBe(false);
    expect(pixelSafeReferrer("https://anvi.md/cani?edit=1", o)).toBe(false);
  });
});

describe("event mapping", () => {
  it("product page → page_view + view_item / PageView + ViewContent", () => {
    const c = mapShopEvent("page_view", { path: "/shop/p/cana-alba", category: "cani" });
    expect(c.ga.map((x) => x.name)).toEqual(["page_view", "view_item"]);
    expect(c.ga[1]!.params).toEqual({ currency: "MDL", items: [{ item_id: "cana-alba", item_category: "cani", quantity: 1 }] });
    expect(c.pixel).toEqual([
      { name: "PageView", params: {} },
      { name: "ViewContent", params: { content_ids: ["cana-alba"], content_type: "product", content_category: "cani" } },
    ]);
  });
  it("plain page → page views only", () => {
    const c = mapShopEvent("page_view", { path: "/despre" });
    expect(c.ga.map((x) => x.name)).toEqual(["page_view"]);
    expect(c.pixel.map((x) => x.name)).toEqual(["PageView"]);
  });
  it("add to cart: GA value in MDL; Pixel without value / currency when no rate is set", () => {
    const c = mapShopEvent("add_to_cart", { product: "tricou", value: 199.999 });
    expect(c.ga).toEqual([
      { name: "add_to_cart", params: { value: 200, currency: "MDL", items: [{ item_id: "tricou", price: 200, quantity: 1 }] } },
    ]);
    expect(c.pixel).toEqual([
      { name: "AddToCart", params: { content_ids: ["tricou"], content_type: "product", contents: [{ id: "tricou", quantity: 1 }] } },
    ]);
    expect(mapShopEvent("add_to_cart", { product: "x", value: Number.NaN }).pixel[0]!.params).not.toHaveProperty("value");
  });
  it("add to cart: unit price × quantity, value = line total; Pixel in EUR with a rate", () => {
    const c = mapShopEvent("add_to_cart", { product: "carti-de-vizita", value: 900, quantity: 200 }, { metaMdlPerEur: 19.6 });
    expect(c.ga[0]!.params).toEqual({
      value: 900,
      currency: "MDL",
      items: [{ item_id: "carti-de-vizita", price: 4.5, quantity: 200 }],
    });
    expect(c.pixel[0]!.params).toEqual({
      value: 45.92,
      currency: "EUR",
      content_ids: ["carti-de-vizita"],
      content_type: "product",
      contents: [{ id: "carti-de-vizita", quantity: 200 }],
    });
  });
  it("Pixel value: EUR at the configured rate, never MDL", () => {
    expect(pixelValue(1267, { metaMdlPerEur: 19.6 })).toEqual({ value: 64.64, currency: "EUR" });
    expect(pixelValue(1267, {})).toEqual({});
    expect(pixelValue(1267, { metaMdlPerEur: null })).toEqual({});
    expect(pixelValue(undefined, { metaMdlPerEur: 19.6 })).toEqual({});
  });
  it("cart / checkout carry the cart total and lines", () => {
    const items = [
      { product: "tricou", quantity: 2, total: 560 },
      { product: "cana-alba", quantity: 1, total: 120 },
    ];
    const cart = mapShopEvent("cart_view", { value: 680, items });
    expect(cart.ga[0]!.params).toEqual({
      value: 680,
      currency: "MDL",
      items: [
        { item_id: "tricou", price: 280, quantity: 2 },
        { item_id: "cana-alba", price: 120, quantity: 1 },
      ],
    });
    const co = mapShopEvent("checkout_start", { value: 680, items }, { metaMdlPerEur: 20 });
    expect(co.ga[0]).toMatchObject({ name: "begin_checkout", params: { value: 680, currency: "MDL" } });
    expect(co.pixel[0]).toEqual({
      name: "InitiateCheckout",
      params: { value: 34, currency: "EUR", content_ids: ["tricou", "cana-alba"], content_type: "product", num_items: 3 },
    });
    // A line without a known total: no price on it.
    expect(mapShopEvent("cart_view", { items: [{ product: "x", quantity: 3, total: null }] }).ga[0]!.params).toEqual({
      currency: "MDL",
      items: [{ item_id: "x", quantity: 3 }],
    });
  });
  it("empty checkout (back button after an order): no begin_checkout / InitiateCheckout", () => {
    expect(mapShopEvent("checkout_start", { items: [] })).toEqual({ ga: [], pixel: [] });
  });
  it("funnel steps", () => {
    expect(mapShopEvent("cart_view").ga[0]!.name).toBe("view_cart");
    expect(mapShopEvent("cart_view").pixel).toEqual([]);
    expect(mapShopEvent("checkout_start").ga[0]!.name).toBe("begin_checkout");
    expect(mapShopEvent("checkout_start").pixel[0]!.name).toBe("InitiateCheckout");
    expect(mapShopEvent("payment_start").ga[0]!.name).toBe("add_payment_info");
    expect(mapShopEvent("payment_start").pixel[0]).toEqual({ name: "AddPaymentInfo", params: {} });
    expect(mapShopEvent("paid")).toEqual({ ga: [], pixel: [] });
  });
  it("purchase: transaction id / eventID = order number, GA value in MDL, Pixel in EUR or without value", () => {
    expect(purchaseCalls("11472", 350.5)).toEqual({
      ga: [{ name: "purchase", params: { transaction_id: "11472", value: 350.5, currency: "MDL" } }],
      pixel: [{ name: "Purchase", params: {}, eventID: "11472" }],
    });
    expect(purchaseCalls("12425", 1267, { metaMdlPerEur: 19.6 }).pixel).toEqual([
      { name: "Purchase", params: { value: 64.64, currency: "EUR" }, eventID: "12425" },
    ]);
    const all = JSON.stringify([purchaseCalls("1", 5, { metaMdlPerEur: 19.6 }).pixel, mapShopEvent("checkout_start", { value: 5 }, { metaMdlPerEur: 19.6 }).pixel]);
    expect(all).not.toContain("MDL");
    expect(cleanOrderNumber(11472)).toBe("11472");
    expect(cleanOrderNumber("Ion Popescu")).toBeNull();
    expect(cleanOrderNumber("a@b.md")).toBeNull();
  });
  it("never carries personal data keys", () => {
    const all = [
      mapShopEvent("page_view", { path: "/p/cana" }),
      mapShopEvent("add_to_cart", { product: "cana", value: 10, quantity: 2 }, { metaMdlPerEur: 19.6 }),
      mapShopEvent("checkout_start", { value: 10, items: [{ product: "cana", quantity: 2, total: 10 }] }, { metaMdlPerEur: 19.6 }),
      mapShopEvent("cart_view", { value: 10, items: [{ product: "cana", quantity: 2, total: 10 }] }),
      mapShopEvent("payment_start"),
      purchaseCalls("1", 1),
    ];
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) {
        keys.add(k);
        walk(x);
      }
    };
    walk(all.flatMap((c) => [...c.ga.map((g) => g.params), ...c.pixel.map((p) => p.params)]));
    const allowed = ["currency", "value", "items", "item_id", "item_category", "price", "quantity", "content_ids", "content_type", "content_category", "transaction_id", "contents", "id", "num_items"];
    expect([...keys].filter((k) => !allowed.includes(k))).toEqual([]);
  });
});

describe("purchase dedupe", () => {
  function store(): { getItem(k: string): string | null; setItem(k: string, v: string): void; data: Map<string, string> } {
    const data = new Map<string, string>();
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
  }
  it("claims an order number once", () => {
    const s = store();
    expect(claimPurchase(s, "100")).toBe(true);
    expect(claimPurchase(s, "100")).toBe(false);
    expect(claimPurchase(s, "101")).toBe(true);
    expect(JSON.parse(s.data.get(PURCHASES_KEY)!)).toEqual(["100", "101"]);
  });
  it("keeps the last 50 and survives junk", () => {
    const s = store();
    s.setItem(PURCHASES_KEY, "nope");
    for (let i = 0; i < 60; i++) claimPurchase(s, String(i));
    const kept = JSON.parse(s.data.get(PURCHASES_KEY)!) as string[];
    expect(kept).toHaveLength(50);
    expect(kept[0]).toBe("10");
  });
  it("no storage: sends (once per call site)", () => {
    expect(claimPurchase(null, "1")).toBe(true);
  });
});
