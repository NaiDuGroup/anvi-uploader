import { describe, expect, it } from "vitest";
import { NEW_ARRIVAL_DAYS, earliestArrival, isRecentArrival } from "@/lib/stock/newArrival";
import { STOCK_PICKER_NEW_DAYS } from "@/app/admin/_components/uv/stockPickerSort";
import { SHOP_PRODUCTS, mapShopCatalog, type CatalogItemRow, type SimpleProductConfig } from "./catalogConfig";
import { shopT, SHOP_LANGS } from "./i18n";
import { productChips, productFirstArrival, sortNewArrivalsFirst, withArrival } from "./newArrivals";
import type { ShopProduct } from "./types";

const NOW = new Date("2026-12-24T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (d: number, extraMs = 0): string => new Date(NOW.getTime() - d * DAY - extraMs).toISOString();

describe("new arrival window", () => {
  it("is 30 days, the same as the staff picker", () => {
    expect(NEW_ARRIVAL_DAYS).toBe(30);
    expect(STOCK_PICKER_NEW_DAYS).toBe(NEW_ARRIVAL_DAYS);
    expect(isRecentArrival(daysAgo(0), NOW)).toBe(true);
    expect(isRecentArrival(daysAgo(30), NOW)).toBe(true);
    expect(isRecentArrival(daysAgo(30, 1), NOW)).toBe(false);
    expect(isRecentArrival(null, NOW)).toBe(false);
    expect(isRecentArrival("not a date", NOW)).toBe(false);
  });

  it("earliest date skips unknown ones", () => {
    expect(earliestArrival([null, daysAgo(3), "x", daysAgo(40), undefined])).toBe(daysAgo(40));
    expect(earliestArrival([null, undefined])).toBeNull();
  });
});

function product(slug: string, extra: Partial<ShopProduct> = {}): ShopProduct {
  return {
    slug,
    category: "cani",
    name: slug,
    subtitle: "",
    description: "",
    badge: null,
    fromPrice: 100,
    unitFrom: null,
    image: null,
    available: true,
    mode: "simple",
    simpleKind: "mug",
    variants: [],
    dtf: null,
    editorHref: null,
    printAreaCm: null,
    madeToOrder: false,
    ...extra,
  };
}

describe("productFirstArrival", () => {
  const items = new Map<string, Pick<CatalogItemRow, "isActive" | "firstReceivedAt">>([
    ["OLD", { isActive: true, firstReceivedAt: daysAgo(60) }],
    ["NEW", { isActive: true, firstReceivedAt: daysAgo(2) }],
    ["OFF", { isActive: false, firstReceivedAt: daysAgo(400) }],
  ]);
  const cfg = (...skus: string[]) => ({ options: skus.map((sku) => ({ sku, label: { ro: sku, ru: sku, en: sku }, hex: "#fff" })) });

  it("a new colour of an old product does not make it new", () => {
    expect(productFirstArrival(cfg("OLD", "NEW"), items)).toBe(daysAgo(60));
    expect(productFirstArrival(cfg("NEW"), items)).toBe(daysAgo(2));
  });

  it("hidden and unknown items are left out", () => {
    expect(productFirstArrival(cfg("OFF", "NEW"), items)).toBe(daysAgo(2));
    expect(productFirstArrival(cfg("MISSING"), items)).toBeNull();
  });
});

describe("withArrival («Nou»)", () => {
  it("new while in stock and first arrived within 30 days", () => {
    expect(withArrival(product("a"), daysAgo(5), NOW)).toMatchObject({ firstArrivedAt: daysAgo(5), isNew: true });
    expect(withArrival(product("a"), daysAgo(31), NOW).isNew).toBeUndefined();
  });

  it("never on a made-to-order or sold-out product", () => {
    expect(withArrival(product("a", { madeToOrder: true }), daysAgo(1), NOW).isNew).toBeUndefined();
    expect(withArrival(product("a", { available: false }), daysAgo(1), NOW).isNew).toBeUndefined();
  });

  it("no date: the product is returned untouched", () => {
    const p = product("a");
    expect(withArrival(p, null, NOW)).toBe(p);
  });
});

describe("sortNewArrivalsFirst", () => {
  it("new first (newest on top), then the usual order, made to order keeps its place", () => {
    const list = [
      product("curated-1", { firstArrivedAt: daysAgo(100) }),
      product("print-no-date"),
      product("new-older", { firstArrivedAt: daysAgo(20), isNew: true }),
      product("to-order", { madeToOrder: true, firstArrivedAt: daysAgo(1) }),
      product("curated-2", { firstArrivedAt: daysAgo(200) }),
      product("new-newest", { firstArrivedAt: daysAgo(1), isNew: true }),
    ];
    expect(sortNewArrivalsFirst(list).map((p) => p.slug)).toEqual([
      "new-newest",
      "new-older",
      "curated-1",
      "print-no-date",
      "to-order",
      "curated-2",
    ]);
    // A new array; the input is not reordered.
    expect(list[0]!.slug).toBe("curated-1");
  });

  it("nothing new: the order stays as it was", () => {
    const list = [product("b"), product("a"), product("c")];
    expect(sortNewArrivalsFirst(list).map((p) => p.slug)).toEqual(["b", "a", "c"]);
  });
});

describe("mapShopCatalog: first arrival from the stock items", () => {
  // Two plain one-option products of the code catalog.
  const configs: SimpleProductConfig[] = SHOP_PRODUCTS.filter(
    (c): c is SimpleProductConfig => c.mode === "simple" && c.kind === "mug" && !c.studioKind && c.options.length === 1,
  ).slice(0, 2);

  function row(sku: string, stock: number, firstReceivedAt?: string | null): CatalogItemRow {
    return {
      id: `item-${sku}`,
      sku,
      isActive: true,
      imageUrl: `catalog/stock/${sku}.jpg`,
      galleryImages: [],
      variants: [{ id: `var-${sku}`, isActive: true, options: {}, sellPrice: 100, priceTiers: null, sortOrder: 0, stockQuantity: stock }],
      ...(firstReceivedAt === undefined ? {} : { firstReceivedAt }),
    };
  }

  it("marks the fresh in-stock product and leaves the others without the flag", () => {
    expect(configs).toHaveLength(2);
    const [a, b] = configs as [SimpleProductConfig, SimpleProductConfig];
    const rows = [row(a.options[0]!.sku, 4, daysAgo(60)), row(b.options[0]!.sku, 3, daysAgo(3))];
    const { products } = mapShopCatalog(rows, [], "ro", undefined, { products: configs, now: NOW });
    const pa = products.find((p) => p.slug === a.slug)!;
    const pb = products.find((p) => p.slug === b.slug)!;
    expect(pa).toMatchObject({ firstArrivedAt: daysAgo(60) });
    expect(pa.isNew).toBeUndefined();
    expect(pb).toMatchObject({ firstArrivedAt: daysAgo(3), isNew: true });
    expect(sortNewArrivalsFirst(products).map((p) => p.slug)).toEqual([b.slug, a.slug]);
  });

  it("balance 0 (made to order) is not «Nou»; rows without dates add no keys", () => {
    const [a, b] = configs as [SimpleProductConfig, SimpleProductConfig];
    const { products } = mapShopCatalog([row(a.options[0]!.sku, 0, daysAgo(1)), row(b.options[0]!.sku, 2)], [], "ro", undefined, {
      products: configs,
      now: NOW,
    });
    expect(products.find((p) => p.slug === a.slug)!.isNew).toBeUndefined();
    const pb = products.find((p) => p.slug === b.slug)!;
    expect("firstArrivedAt" in pb).toBe(false);
    expect("isNew" in pb).toBe(false);
  });
});

describe("«Nou» label", () => {
  it("in every shop language", () => {
    expect(SHOP_LANGS.map((l) => shopT(l)("newBadge"))).toEqual(["Nou", "Новинка", "New"]);
  });
});

describe("productChips", () => {
  it("a hand-written «Nou» badge stays, but never twice next to the automatic one", () => {
    expect(productChips({ badge: "Nou" }, "Nou")).toEqual({ isNew: false, badge: "Nou" });
    expect(productChips({ isNew: true, badge: "Nou" }, "Nou")).toEqual({ isNew: true, badge: null });
    expect(productChips({ isNew: true, badge: "Новинка" }, "Новинка")).toEqual({ isNew: true, badge: null });
  });

  it("other badges stay next to «Nou»; without «Nou» the badge is as it was", () => {
    expect(productChips({ isNew: true, badge: "Cadou" }, "Nou")).toEqual({ isNew: true, badge: "Cadou" });
    expect(productChips({ badge: "Gift" }, "New")).toEqual({ isNew: false, badge: "Gift" });
    expect(productChips({ badge: null }, "Nou")).toEqual({ isNew: false, badge: null });
  });
});
