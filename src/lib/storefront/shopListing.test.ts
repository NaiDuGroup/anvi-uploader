import { describe, expect, it } from "vitest";
import { shopDtfItemLimitError } from "@/lib/shop/dtfItemLimits";
import { shopUvItemZoneError } from "@/lib/shop/uvItemZones";
import { penCatalogLook } from "@/lib/pen/penCatalogLook";
import {
  SHOP_CATEGORIES,
  SHOP_PRODUCTS,
  allShopSkus,
  mapShopCatalog,
  shopOptionOwner,
  type CatalogItemRow,
  type CatalogPresetRow,
} from "./catalogConfig";
import { PROD_STOCK_ITEMS } from "./catalogStockProd.fixture";
import {
  EMPTY_SHOP_LISTING,
  SHOP_LISTING_CATEGORIES,
  configListingKind,
  deriveShopListingKind,
  evaluateShopListing,
  freeShopSlug,
  mugAreaTooBig,
  parseShopListing,
  shopJoinTargets,
  shopListingSchema,
  shopSlugFromName,
  type ShopListing,
} from "./shopListing";
import { mergeShopProducts, shopListingFacts, type ShopListingRow } from "./shopPublished";
import { reservedShopSlugs } from "./shopSlugs";

const CATEGORY_METHODS: Record<string, string[]> = {
  mugs: ["sublimation"],
  notebooks: ["uv"],
  pens: ["uv"],
  bottles: ["uv"],
  tshirts: ["dtf"],
  apparel: ["dtf"],
  caps: ["dtf"],
  socks: ["dtf"],
  bodysuits: ["dtf"],
  bags: ["dtf"],
  plush_toys: ["dtf"],
  board_games: ["uv"],
  christmas: ["uv"],
  misc_goods: ["uv"],
  pillows: ["sublimation"],
  gift_sets: ["uv"],
  mouse_pads: ["sublimation"],
  thermoses: ["uv"],
};

const PRESETS: CatalogPresetRow[] = [
  { id: "logo", label: "Logo 10×10", widthCm: 10, heightCm: 10, retailPrice: 60 },
  { id: "a6", label: "A6 10×15", widthCm: 10, heightCm: 15, retailPrice: 100 },
  { id: "a4", label: "A4 21×30", widthCm: 21, heightCm: 30, retailPrice: 180 },
];

function listing(p: Partial<ShopListing> = {}): ShopListing {
  return {
    ...EMPTY_SHOP_LISTING,
    visible: true,
    category: "cani",
    slug: "cana-mica-180-ml",
    name: { ro: "Cană mică 180 ml", ru: "Маленькая кружка 180 мл", en: "" },
    optionLabel: { ro: "Albă", ru: "Белая", en: "" },
    publishedAt: "2026-12-13T10:00:00.000Z",
    ...p,
  };
}

type RowPatch = Partial<Omit<ShopListingRow, "category">> & { code?: string; kind?: string; categoryActive?: boolean };

function row(sku: string, p: RowPatch = {}): ShopListingRow {
  const { code = "mugs", kind = "product", categoryActive = true, ...rest } = p;
  return {
    id: `item-${sku}`,
    sku,
    nameRo: "Cană mică albă 180 ml",
    nameRu: "Маленькая белая кружка 180 мл",
    nameEn: "Small white mug 180 ml",
    isActive: true,
    imageUrl: "catalog/stock/mc001.jpg",
    galleryImages: [],
    attributes: { printWidthCm: 17, printHeightCm: 7, bodyHeightCm: 7.5, topDiameterCm: 7, bottomDiameterCm: 7 },
    printMethods: [],
    shopListing: null,
    category: {
      code,
      kind,
      isActive: categoryActive,
      nameRo: code,
      nameRu: code,
      nameEn: code,
      printMethods: CATEGORY_METHODS[code] ?? [],
    },
    variants: [
      {
        isActive: true,
        options: {},
        sellPrice: 120,
        priceTiers: [
          { minQty: 1, priceMdl: 120 },
          { minQty: 2, priceMdl: 90 },
          { minQty: 10, priceMdl: 70 },
        ],
      },
    ],
    ...rest,
  };
}

/** The catalog row of a listing row (what `loadShopCatalog` reads). */
function catalogRow(r: ShopListingRow): CatalogItemRow {
  return {
    id: r.id,
    sku: r.sku,
    isActive: r.isActive,
    imageUrl: r.imageUrl,
    galleryImages: r.galleryImages,
    attributes: r.attributes,
    variants: r.variants.map((v, i) => ({ id: `${r.sku}-v${i}`, sortOrder: i, ...v })),
  };
}

const issuesOf = (r: ShopListingRow, l: ShopListing, code = SHOP_PRODUCTS) =>
  evaluateShopListing(shopListingFacts(r), l, {
    targets: shopJoinTargets(code),
    takenSlugs: reservedShopSlugs(),
    dtfFormats: PRESETS,
  }).issues;

const PROD_ROWS: CatalogItemRow[] = PROD_STOCK_ITEMS.map((i) => ({
  id: i.itemId,
  sku: i.sku,
  isActive: true,
  imageUrl: i.image,
  galleryImages: [],
  attributes: i.attributes,
  variants: i.variants.map((v) => ({ ...v, isActive: true, priceTiers: null })),
}));

/** Without a listing the mouse pad waits for its card's switch (`needsSwitch`). */
const SHOWN = SHOP_PRODUCTS.filter((p) => !p.needsSwitch);

describe("no listings = today's shop", () => {
  it("the merged products are the code products themselves", () => {
    for (const rows of [[], [row("MC001"), row("S1-KB-320")]]) {
      const m = mergeShopProducts(rows);
      expect(m.products).toHaveLength(SHOWN.length);
      m.products.forEach((p, i) => expect(p).toBe(SHOWN[i]));
      expect(m.problems.size).toBe(0);
    }
  });

  it("the production catalog is identical in every language", () => {
    const { products } = mergeShopProducts([]);
    for (const lang of ["ro", "ru", "en"] as const) {
      expect(mapShopCatalog(PROD_ROWS, PRESETS, lang, undefined, { products })).toEqual(
        mapShopCatalog(PROD_ROWS, PRESETS, lang, undefined, { products: SHOWN }),
      );
    }
  });
});

describe("hiding a code item", () => {
  const hiddenRow = (sku: string) => row(sku, { shopListing: { v: 1, visible: false } });

  it("removes that colour only; the product stays", () => {
    const { products } = mergeShopProducts([hiddenRow("S1-KB-320")]);
    const p = products.find((x) => x.slug === "cana-alba")!;
    expect(p.options.map((o) => o.sku)).toEqual(["S3-KB-450"]);
    // The code config itself is not touched.
    expect(SHOP_PRODUCTS.find((x) => x.slug === "cana-alba")!.options).toHaveLength(2);
    expect(allShopSkus(products)).not.toContain("S1-KB-320");
  });

  it("a product with every colour hidden disappears, and comes back", () => {
    const rows = [hiddenRow("S1-KB-320"), hiddenRow("S3-KB-450")];
    expect(mergeShopProducts(rows).products.some((x) => x.slug === "cana-alba")).toBe(false);
    expect(mergeShopProducts(rows, { includeHidden: true }).products.some((x) => x.slug === "cana-alba")).toBe(true);
    rows[0]!.shopListing = { v: 1, visible: true };
    expect(mergeShopProducts(rows).products.find((x) => x.slug === "cana-alba")!.options).toHaveLength(1);
  });

  it("an unreadable listing hides, never publishes", () => {
    expect(parseShopListing({ v: 99, visible: true })).toMatchObject({ visible: false });
    expect(parseShopListing("x")).toMatchObject({ visible: false });
    expect(parseShopListing(null)).toBeNull();
  });
});

describe("thermoses: one product, its colours are variants of two items", () => {
  const SLUG = "termos-afisaj-temperatura";
  const hiddenRow = (sku: string) => row(sku, { code: "thermoses", shopListing: { v: 1, visible: false } });
  const shown = (rows: ShopListingRow[]) => mapShopCatalog(PROD_ROWS, PRESETS, "ru", undefined, { products: mergeShopProducts(rows).products });
  const colours = (rows: ShopListingRow[]) => shown(rows).products.find((p) => p.slug === SLUG)?.variants.map((v) => v.label);
  const band = { printWidthCm: 17, printHeightCm: 2.5, printSizeEditable: true };
  const thermos = (sku: string, l: ShopListing, p: RowPatch = {}) =>
    row(sku, { code: "thermoses", nameRu: "Термос 500 мл", nameRo: "Termos 500 ml", nameEn: "Thermos 500 ml", attributes: band, variants: [{ isActive: true, options: {}, sellPrice: 250, priceTiers: null }], shopListing: l, ...p });
  const join = listing({ slug: "", joinSlug: SLUG, hex: "#2f7a4a", optionLabel: { ro: "Verde", ru: "Зелёный", en: "" } });

  it("the card of either item hides its own colours and no others", () => {
    expect(colours([])).toEqual(["Белый", "Красный", "Золотой", "Чёрный"]);
    expect(colours([hiddenRow("LP-TERMOS-500")])).toEqual(["Белый"]);
    expect(colours([hiddenRow("VR-TERMOS-TEMP")])).toEqual(["Красный", "Золотой", "Чёрный"]);
    const none = shown([hiddenRow("LP-TERMOS-500"), hiddenRow("VR-TERMOS-TEMP")]);
    expect(none.products.some((p) => p.slug === SLUG)).toBe(false);
    expect(none.categories.some((c) => c.slug === "termosuri")).toBe(false);
  });

  it("each item is found by its SKU, and loaded once", () => {
    expect(shopOptionOwner("LP-TERMOS-500")?.slug).toBe(SLUG);
    expect(shopOptionOwner("VR-TERMOS-TEMP")?.slug).toBe(SLUG);
    const { products } = mergeShopProducts([]);
    for (const skus of [allShopSkus(), allShopSkus(products)]) expect(new Set(skus).size).toBe(skus.length);
    expect(allShopSkus(mergeShopProducts([hiddenRow("LP-TERMOS-500")]).products)).not.toContain("LP-TERMOS-500");
  });

  it("a new colour joins with exactly the Studio's print size", () => {
    const green = thermos("NEW-GREEN", join);
    expect(issuesOf(green, join)).toEqual([]);
    const m = mergeShopProducts([green]);
    const p = mapShopCatalog([...PROD_ROWS, catalogRow(green)], PRESETS, "ru", undefined, { products: m.products }).products.find((x) => x.slug === SLUG)!;
    expect(p.variants.at(-1)).toMatchObject({ label: "Зелёный", hex: "#2f7a4a", price: 250, uvZone: { widthCm: 17, heightCm: 2.5 } });
    const line = (w: number) => ({ source: "stock" as const, zones: [{ id: "main", placement: "front" as const, widthCm: w, heightCm: 2.5, whiteLayers: 1, varnish: false, primer: false }] });
    expect(shopUvItemZoneError(line(17), green, m.products)).toBeNull();
    expect(shopUvItemZoneError(line(20), green, m.products)).toBe("uv_zone_size_mismatch");
    for (const attributes of [{ printWidthCm: 16, printHeightCm: 2.5 }, { printWidthCm: 17, printHeightCm: 3 }]) expect(issuesOf(thermos("X", join, { attributes }), join)).toEqual(["join_other_area"]);
    expect(issuesOf(thermos("X", join, { attributes: {} }), join)).toEqual(["need_area"]);
    const two = [1, 2].map(() => ({ isActive: true, options: {}, sellPrice: 250, priceTiers: null }));
    expect(issuesOf(thermos("X", join, { variants: two }), join)).toEqual(["several_variants"]);
  });

  it("only a thermos can be its colour", () => {
    const bottle = row("BOTTLE", { code: "bottles", nameRu: "Бутылка", nameRo: "Sticlă", nameEn: "Bottle", attributes: band });
    expect(issuesOf(bottle, join)).toEqual(["join_incompatible"]);
  });

  it("as a product of its own: plain UV at its card's size, without the Studio of the other thermos", () => {
    const l = listing({ slug: "termos-nou", category: "termosuri" });
    const own = thermos("OWN", l, { attributes: { printWidthCm: 8, printHeightCm: 12 } });
    const m = mergeShopProducts([own]);
    const p = mapShopCatalog([catalogRow(own)], PRESETS, "ro", undefined, { products: m.products }).products[0]!;
    expect(p).toMatchObject({ slug: "termos-nou", category: "termosuri", simpleKind: "uvItem", printAreaCm: { widthCm: 8, heightCm: 12 }, fromPrice: 250 });
    expect(p.studioKind).toBeUndefined();
    expect(issuesOf(thermos("OWN", l, { attributes: {} }), l)).toEqual(["need_area"]);
    expect(issuesOf(thermos("OWN", l, { printMethods: ["dtf"] }), l)).toContain("print_method");
  });
});

describe("publishing MC001 (180 ml mug, 120 / 90 / 70)", () => {
  const mc001 = row("MC001", { shopListing: listing() });

  it("is a mug of its own with the editor, its 17×7 print and the run-size prices", () => {
    const { products, problems } = mergeShopProducts([mc001]);
    expect(problems.size).toBe(0);
    const config = products.at(-1)!;
    expect(config).toMatchObject({
      slug: "cana-mica-180-ml",
      mode: "simple",
      kind: "mug",
      editorHref: "/mug",
      printAreaCm: { widthCm: 17, heightCm: 7 },
    });
    const { products: shown, categories } = mapShopCatalog([catalogRow(mc001)], PRESETS, "en", undefined, { products });
    expect(shown).toHaveLength(1);
    expect(shown[0]).toMatchObject({
      name: "Cană mică 180 ml", // EN is blank: the Romanian one
      fromPrice: 120,
      unitFrom: 70,
      available: true,
      printAreaCm: { widthCm: 17, heightCm: 7 },
    });
    expect(shown[0]!.variants[0]!.tiers).toEqual([
      { minQty: 1, maxQty: 1, price: 120 },
      { minQty: 2, maxQty: 9, price: 90 },
      { minQty: 10, maxQty: null, price: 70 },
    ]);
    expect(categories).toEqual([expect.objectContaining({ slug: "cani", productCount: 1 })]);
  });

  it("leaves the shop when the card stops being sellable", () => {
    const cases: [RowPatch, string][] = [
      [{ isActive: false }, "item_inactive"],
      [{ variants: [{ isActive: true, options: {}, sellPrice: null, priceTiers: null }] }, "no_price"],
      [{ imageUrl: null }, "no_photo"],
      [{ attributes: {} }, "need_area"],
      [{ categoryActive: false }, "category_inactive"],
    ];
    for (const [patch, issue] of cases) {
      const m = mergeShopProducts([row("MC001", { ...patch, shopListing: listing() })]);
      expect(m.products).toHaveLength(SHOWN.length);
      expect(m.problems.get("MC001")).toEqual([issue]);
    }
  });

  it("a 20×9 or default 21×9.6 print on a 180 ml mug is refused", () => {
    for (const [printWidthCm, printHeightCm] of [
      [20, 9],
      [21, 9.6],
    ]) {
      // The card's shape fields are the form's defaults: only the volume in the name gives it away.
      const attributes = { printWidthCm, printHeightCm, bodyHeightCm: 9.6, topDiameterCm: 8.2, bottomDiameterCm: 8.2 };
      expect(issuesOf(row("MC001", { attributes }), listing())).toEqual(["mug_area_too_big"]);
    }
    const names = (nameRu: string) => ({ attributes: {}, nameRo: "", nameRu, nameEn: "" });
    expect(mugAreaTooBig({ widthCm: 21, heightCm: 9.6 }, names("Кружка белая 320ml"))).toBe(false);
    expect(mugAreaTooBig({ widthCm: 21, heightCm: 9.6 }, names("Кружка белая"))).toBe(false);
    expect(mugAreaTooBig({ widthCm: 17, heightCm: 7 }, names("Кружка 180 мл"))).toBe(false);
    expect(mugAreaTooBig({ widthCm: 21, heightCm: 9.6 }, { ...names(""), attributes: { bodyHeightCm: 8 } })).toBe(true);
  });
});

describe("the checklist", () => {
  it("lists everything an empty card lacks", () => {
    const empty = row("X", {
      isActive: false,
      imageUrl: null,
      attributes: {},
      variants: [{ isActive: true, options: {}, sellPrice: 0, priceTiers: null }],
    });
    expect(issuesOf(empty, { ...EMPTY_SHOP_LISTING, visible: true })).toEqual([
      "item_inactive",
      "no_price",
      "no_photo",
      "need_area",
      "name_ro",
      "name_ru",
      "category",
      "option_label",
    ]);
  });

  it("refuses what cannot be priced or produced", () => {
    const l = listing();
    const only = (code: string, p: RowPatch = {}) => issuesOf(row("X", { code, attributes: {}, ...p }), l);
    expect(only("gift_sets")).toContain("gift_set");
    expect(only("socks")).toContain("socks");
    // Another mouse pad than the one of the code catalog has no page: it cannot be published on its own.
    expect(only("mouse_pads", { attributes: { printWidthCm: 24, printHeightCm: 20 } })).toEqual(["mouse_pad"]);
    expect(only("other")).toContain("no_print_method");
    expect(only("ink", { kind: "consumable" })).toContain("not_a_product");
    expect(only("apparel", { nameRu: "Шорты THEMA", nameRo: "Pantaloni scurți", nameEn: "Shorts" })).toContain("apparel_kind");
    expect(only("mugs", { printMethods: ["dtf"] })).toContain("print_method");
    expect(only("tshirts", { attributes: { dtfIncludedPrintWidthCm: 10, dtfIncludedPrintHeightCm: 10 } })).toEqual(["included_print"]);
    const variant = (color: string, size = "") => ({ isActive: true, options: { color, size }, sellPrice: 100, priceTiers: null });
    expect(only("bottles", { attributes: { printWidthCm: 5, printHeightCm: 10 }, variants: [variant("a"), variant("b")] })).toEqual([
      "several_variants",
    ]);
    expect(only("tshirts", { variants: [variant("белый", "M"), variant("чёрный", "M")] })).toEqual(["several_colors"]);
    expect(only("tshirts", { variants: [variant("белый", "M"), variant("Белый", "L")] })).toEqual([]);
    // One size without a price could be picked on the page.
    expect(only("tshirts", { variants: [variant("белый", "M"), { ...variant("белый", "L"), sellPrice: null }] })).toEqual(["no_price"]);
    expect(only("pens", { attributes: { printWidthCm: 4, printHeightCm: 1.5 } })).toEqual(["pen_area_too_high"]);
    expect(only("bags", { attributes: { printWidthCm: 6, printHeightCm: 6 } })).toEqual(["area_too_small"]);
    expect(only("bags")).toEqual(["need_area"]);
  });

  it("slugs: taken by code, print-shop, wide-format and service pages", () => {
    for (const slug of ["cana-alba", "flyere", "printare", "carti-de-vizita", "cani", "stickere-uv-dtf", "calendare"]) {
      expect(issuesOf(row("MC001"), listing({ slug }))).toEqual(["slug_taken"]);
    }
    expect(shopSlugFromName("Cană albă mică, 180 ml «Țară»")).toBe("cana-alba-mica-180-ml-tara");
    expect(shopSlugFromName("Ёлочная кружка Щ")).toBe("elocnaia-krujka-s");
    expect(shopSlugFromName("«»")).toBe("");
    expect(freeShopSlug("", new Set())).toBe("produs");
    expect(freeShopSlug("cana-alba", new Set(["cana-alba", "cana-alba-2"]))).toBe("cana-alba-3");
    expect(shopSlugFromName("a".repeat(200)).length).toBeLessThanOrEqual(56);
  });

  it("two published items with one slug: the first published wins, the code always wins", () => {
    const a = row("A", { shopListing: listing({ slug: "x", publishedAt: "2026-12-02T00:00:00Z" }) });
    const b = row("B", { shopListing: listing({ slug: "x", publishedAt: "2026-12-01T00:00:00Z" }) });
    const c = row("C", { shopListing: listing({ slug: "cana-alba" }) });
    const m = mergeShopProducts([a, b, c]);
    expect(shopOptionOwner("B", m.products)?.slug).toBe("x");
    expect(m.problems.get("A")).toEqual(["slug_taken"]);
    expect(m.problems.get("C")).toEqual(["slug_taken"]);
  });
});

describe("«Это другой цвет товара …»", () => {
  const uvMug = (sku: string, l: ShopListing) =>
    row(sku, {
      nameRu: "Кружка KUMBO",
      nameRo: "Cană KUMBO",
      nameEn: "KUMBO mug",
      printMethods: ["uv"],
      attributes: { printWidthCm: 20, printHeightCm: 8, innerColorHex: "#dc002e", bodyColorHex: "#ffffff" },
      variants: [{ isActive: true, options: {}, sellPrice: 150, priceTiers: null }],
      shopListing: l,
    });
  const red = uvMug("KUMBO-RED", listing({ slug: "cana-kumbo", hex: "#DC002E", optionLabel: { ro: "Roșu", ru: "Красный", en: "" } }));
  const blue = uvMug(
    "KUMBO-BLUE",
    listing({ slug: "", joinSlug: "cana-kumbo", hex: "#0060a9", optionLabel: { ro: "Albastru", ru: "Синий", en: "Blue" } }),
  );

  it("two published UV mugs: one card, two colours, each with its own print zone", () => {
    const m = mergeShopProducts([blue, red]);
    expect(m.problems.size).toBe(0);
    expect(m.joined.get("cana-kumbo")).toEqual(["KUMBO-BLUE"]);
    const { products } = mapShopCatalog([catalogRow(red), catalogRow(blue)], PRESETS, "ru", undefined, { products: m.products });
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({ slug: "cana-kumbo", simpleKind: "uvItem", studioKind: "mug", studioColorInside: true });
    expect(products[0]!.variants.map((v) => [v.label, v.hex, v.uvPrintCm])).toEqual([
      ["Красный", "#dc002e", { widthCm: 20, heightCm: 8 }],
      ["Синий", "#0060a9", { widthCm: 20, heightCm: 8 }],
    ]);
  });

  it("the main item hidden → its colours leave too, with the reason", () => {
    const m = mergeShopProducts([blue, { ...red, shopListing: listing({ visible: false, slug: "cana-kumbo" }) }]);
    expect(m.products).toHaveLength(SHOWN.length);
    expect(m.problems.get("KUMBO-BLUE")).toEqual(["join_not_found"]);
  });

  it("joins a code product of the same kind and print size only", () => {
    const big = { printWidthCm: 21, printHeightCm: 9.6 };
    const plain = { nameRu: "Кружка", nameRo: "Cană", nameEn: "Mug" };
    const join = (joinSlug: string) => listing({ slug: "", joinSlug });
    const m = mergeShopProducts([row("NEW", { ...plain, attributes: big, shopListing: join("cana-alba") })]);
    expect(m.products.find((p) => p.slug === "cana-alba")!.options.map((o) => o.sku)).toEqual(["S1-KB-320", "S3-KB-450", "NEW"]);
    expect(issuesOf(row("MC001"), join("cana-alba"))).toEqual(["join_other_area"]);
    expect(issuesOf(row("NEW", { ...plain, attributes: big }), join("cana-radek"))).toEqual(["join_incompatible"]);
    expect(issuesOf(row("NEW", { ...plain, attributes: big }), join("nimic"))).toEqual(["join_not_found"]);
    expect(
      issuesOf(row("NEW", { ...plain, attributes: big }), { ...join("cana-alba"), optionLabel: { ro: "Albă", ru: "", en: "" } }),
    ).toEqual(["option_label"]);
    // A pen set printed on its case takes nobody; a pen joins the old-editor pen.
    expect(shopJoinTargets(SHOP_PRODUCTS).some((t) => t.slug === "set-kioto")).toBe(false);
    const pen = row("PEN", { code: "pens", attributes: { printWidthCm: 5, printHeightCm: 0.6 } });
    expect(issuesOf(pen, join("pix-ardenes"))).toEqual([]);
  });

  it("an item other colours hang on cannot become a colour itself", () => {
    const e = evaluateShopListing(shopListingFacts(red), listing({ joinSlug: "cana-radek" }), {
      targets: shopJoinTargets(SHOP_PRODUCTS),
      joinedCount: 1,
    });
    expect(e.issues).toContain("has_joined");
  });
});

describe("DTF and UV items: the checkout knows them too", () => {
  const bag = row("BAG", {
    code: "bags",
    nameRu: "Сумка с очень длинным названием, которое не помещается в заметку цеха целиком",
    attributes: { printWidthCm: 12, printHeightCm: 16 },
    variants: [{ isActive: true, options: { color: "белый" }, sellPrice: 80, priceTiers: null }],
    shopListing: listing({
      category: "genti",
      slug: "geanta-noua",
      twoSides: true,
      name: { ro: "Geantă", ru: "Сумка с очень длинным названием, которое не помещается в заметку цеха", en: "Bag" },
    }),
  });

  it("a bag: two sides, only the formats that fit, workshop notes ≤ 80 characters", () => {
    const { products } = mergeShopProducts([bag], { dtfFormats: PRESETS });
    const p = mapShopCatalog([catalogRow(bag)], PRESETS, "ro", undefined, { products }).products[0]!;
    expect(p.dtf!.prints.map((x) => x.presetId)).toEqual(["logo", "a6"]);
    expect(p.dtf!.itemZones.map((z) => z.side)).toEqual(["front", "back"]);
    for (const z of p.dtf!.itemZones) expect(z.note.length).toBeLessThanOrEqual(80);
    const size = (id: string) => PRESETS.find((x) => x.id === id) ?? null;
    const zone = (id: string, presetId: string) => ({ zones: [{ id, placement: "other" as const, presetId }] });
    const item = { sku: "BAG", attributes: bag.attributes };
    expect(shopDtfItemLimitError(zone("back", "a6"), item, size, products)).toBeNull();
    expect(shopDtfItemLimitError(zone("front", "a4"), item, size, products)).toBe("dtf_zone_too_large_for_item");
    expect(shopDtfItemLimitError(zone("side", "a6"), item, size, products)).toBe("dtf_zone_side_unavailable");
    // Without the merged catalog the item would pass unchecked.
    expect(shopDtfItemLimitError(zone("front", "a4"), item, size)).toBeNull();
  });

  it("a smaller bag joined to a product narrows the formats to those both take", () => {
    const small = row("BAG2", {
      code: "bags",
      attributes: { printWidthCm: 10, printHeightCm: 10 },
      variants: bag.variants,
      shopListing: listing({ slug: "", joinSlug: "geanta-noua" }),
    });
    const { products } = mergeShopProducts([bag, small], { dtfFormats: PRESETS });
    const p = mapShopCatalog([catalogRow(bag), catalogRow(small)], PRESETS, "ro", undefined, { products }).products[0]!;
    expect(p.dtf!.colors).toHaveLength(2);
    expect(p.dtf!.prints.map((x) => x.presetId)).toEqual(["logo"]);
  });

  it("a UV item sells its one front zone", () => {
    const bottle = row("BOT", {
      code: "bottles",
      attributes: { printWidthCm: 5, printHeightCm: 12 },
      shopListing: listing({ category: "sticle", slug: "sticla-noua" }),
    });
    const { products } = mergeShopProducts([bottle]);
    const zone = { id: "main", placement: "front", whiteLayers: 2, varnish: false, primer: false } as const;
    const item = { sku: "BOT", attributes: bottle.attributes };
    type Line = Parameters<typeof shopUvItemZoneError>[0];
    expect(shopUvItemZoneError({ source: "stock", zones: [zone] } as Line, item, products)).toBeNull();
    expect(shopUvItemZoneError({ source: "stock", zones: [zone, { ...zone, id: "b" }] } as Line, item, products)).toBe(
      "uv_zone_side_unavailable",
    );
  });

  it("a published pen shows its own colour in the editors", () => {
    const attributes = { printWidthCm: 5, printHeightCm: 0.7 };
    const pen = row("PEN", { code: "pens", attributes, shopListing: listing({ category: "pixuri", slug: "pix-nou", hex: "#AA0000" }) });
    const { products } = mergeShopProducts([pen]);
    const parsed = { bodyColorHex: "#1f1f1f", printWidthCm: 5, printHeightCm: 0.7 };
    expect(penCatalogLook("PEN", attributes, parsed, products)).toEqual({ ...parsed, bodyColorHex: "#aa0000" });
    expect(penCatalogLook("PEN", attributes, parsed)).toEqual(parsed);
  });
});

describe("kinds follow the code catalog", () => {
  it("every production item of the code catalog derives the kind its product has, or is refused", () => {
    let matched = 0;
    for (const i of PROD_STOCK_ITEMS) {
      const config = shopOptionOwner(i.sku);
      if (!config) continue;
      const facts = shopListingFacts(
        row(i.sku, { code: i.category, printMethods: i.printMethods, attributes: i.attributes, nameRu: config.name.ru, nameRo: config.name.ro, nameEn: config.name.en }),
      );
      const derived = deriveShopListingKind(facts);
      if (!("kind" in derived)) continue;
      const kind = configListingKind(config);
      // KIOTO (a set printed on its case) has no kind of its own; the diary is a UV item in the code, a notebook
      // here; the NUSS pencil sits in «Новогоднее», so it is a UV item without the Studio. All sold correctly.
      if (kind == null || config.slug === "agenda-2027" || config.slug === "creion-nuss") continue;
      expect([i.sku, derived.kind]).toEqual([i.sku, kind]);
      matched++;
    }
    expect(matched).toBeGreaterThan(60);
  });

  it("the sections are the shop's", () => {
    expect([...SHOP_LISTING_CATEGORIES].sort()).toEqual(SHOP_CATEGORIES.map((c) => c.slug).sort());
  });
});

describe("the stored value", () => {
  it("texts are cleaned and limited; unknown keys and bad values are refused", () => {
    const ok = shopListingSchema.parse({
      ...listing(),
      name: { ro: "  Cană \u0000 <b>x</b>\n ", ru: "К", en: "" },
      description: { ro: "a\r\n\r\n\r\n\r\nb", ru: "", en: "" },
    });
    // Markup stays what it is — text.
    expect(ok.name.ro).toBe("Cană <b>x</b>");
    expect(ok.description.ro).toBe("a\n\nb");
    const bad = (p: Record<string, unknown>) => shopListingSchema.safeParse({ ...listing(), ...p }).success;
    expect(bad({ cost: 5 })).toBe(false);
    expect(bad({ slug: "../x" })).toBe(false);
    expect(bad({ slug: "Cana" })).toBe(false);
    expect(bad({ hex: "red" })).toBe(false);
    expect(bad({ category: "calendare" })).toBe(false);
    expect(bad({ name: { ro: "x".repeat(91), ru: "", en: "" } })).toBe(false);
    expect(bad({ v: 2 })).toBe(false);
  });
});
