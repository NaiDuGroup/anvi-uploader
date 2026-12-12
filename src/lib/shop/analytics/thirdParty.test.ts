import { describe, expect, it } from "vitest";
import {
  CONSENT_DAYS,
  CONSENT_KEY,
  PURCHASES_KEY,
  claimPurchase,
  cleanGa4Id,
  cleanMetaPixelId,
  cleanOrderNumber,
  consentState,
  mapShopEvent,
  parseConsent,
  pixelBlockedPath,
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
    expect(c).toEqual({ ga4Id: "G-TEST123", metaPixelId: "1234567890" });
    expect(thirdPartyEnabled({ ga4Id: null, metaPixelId: "1234567890" })).toBe(true);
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
  it("add to cart carries the MDL value when known", () => {
    const c = mapShopEvent("add_to_cart", { product: "tricou", value: 199.999 });
    expect(c.ga).toEqual([
      { name: "add_to_cart", params: { value: 200, currency: "MDL", items: [{ item_id: "tricou", price: 200, quantity: 1 }] } },
    ]);
    expect(c.pixel).toEqual([{ name: "AddToCart", params: { value: 200, currency: "MDL", content_ids: ["tricou"], content_type: "product" } }]);
    expect(mapShopEvent("add_to_cart", { product: "x", value: Number.NaN }).pixel[0]!.params).not.toHaveProperty("value");
  });
  it("funnel steps", () => {
    expect(mapShopEvent("cart_view").ga[0]!.name).toBe("view_cart");
    expect(mapShopEvent("cart_view").pixel).toEqual([]);
    expect(mapShopEvent("checkout_start").ga[0]!.name).toBe("begin_checkout");
    expect(mapShopEvent("checkout_start").pixel[0]!.name).toBe("InitiateCheckout");
    expect(mapShopEvent("payment_start").ga[0]!.name).toBe("add_payment_info");
    expect(mapShopEvent("payment_start").pixel[0]!.name).toBe("AddPaymentInfo");
    expect(mapShopEvent("paid")).toEqual({ ga: [], pixel: [] });
  });
  it("purchase: transaction id / eventID = order number, value in MDL", () => {
    expect(purchaseCalls("11472", 350.5)).toEqual({
      ga: [{ name: "purchase", params: { transaction_id: "11472", value: 350.5, currency: "MDL" } }],
      pixel: [{ name: "Purchase", params: { value: 350.5, currency: "MDL" }, eventID: "11472" }],
    });
    expect(cleanOrderNumber(11472)).toBe("11472");
    expect(cleanOrderNumber("Ion Popescu")).toBeNull();
    expect(cleanOrderNumber("a@b.md")).toBeNull();
  });
  it("never carries personal data keys", () => {
    const all = [
      mapShopEvent("page_view", { path: "/p/cana" }),
      mapShopEvent("add_to_cart", { product: "cana", value: 10 }),
      mapShopEvent("checkout_start"),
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
    const allowed = ["currency", "value", "items", "item_id", "item_category", "price", "quantity", "content_ids", "content_type", "content_category", "transaction_id"];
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
