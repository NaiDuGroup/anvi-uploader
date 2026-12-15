import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {}, HEAVY_TX_OPTIONS: {} }));

import { parsePublicQuoteLine } from "@/lib/publicQuote/publicQuoteSchema";
import { WALK_IN_PILLOW_PRODUCTS, WALK_IN_PILLOW_SLUG, isWalkInPillowItem, walkInPillowItemSkus } from "@/lib/pillow/walkInPillow";
import { walkInPillowPrice } from "@/lib/pillow/walkInPrice";
import { buildRepeatLines } from "@/lib/shop/account/accountRules";
import { shopLineFiles, shopLineToAdminInput } from "@/lib/shop/checkout";
import { shopDesignApprovalProblem } from "@/lib/shop/designLine";
import { studioTemplatesFor } from "@/lib/studio/templates";
import { studioQuoteLine } from "@/lib/studio/productLine";
import { checkoutLine, parseCart, serializeCart, withQuantity, type CartLine } from "./cart";
import { SHOP_PRODUCTS, mapShopCatalog, productsInCategory, type CatalogItemRow } from "./catalogConfig";
import { PROD_STOCK_ITEMS } from "./catalogStockProd.fixture";
import { designCartLine, productStudioKind, studioEditorPath } from "./design";
import { lineMissingFile } from "./fileRules";
import { shopT } from "./i18n";
import { buildLineLabels, describeQuoteLine } from "./lineLabels";
import { simpleQuoteLine } from "./quoteLine";
import { EMPTY_SHOP_LISTING, shopJoinTargets } from "./shopListing";
import { mergeShopProducts, type ShopListingRow } from "./shopPublished";
import type { ShopProduct } from "./types";

const SLUG = "perna-cu-fotografie";
const SKUS = ["PILLOW-SATIN-40", "PILLOW-LINEN-43", "PILLOW-SEQUIN-40"];

const rows = (change: (r: CatalogItemRow) => CatalogItemRow = (r) => r): CatalogItemRow[] =>
  PROD_STOCK_ITEMS.map((i) =>
    change({
      id: i.itemId,
      sku: i.sku,
      isActive: true,
      imageUrl: i.image,
      galleryImages: [],
      attributes: i.attributes,
      variants: i.variants.map((v) => ({ id: v.id, sku: v.sku, isActive: v.isActive ?? true, options: v.options, sellPrice: v.sellPrice, secondSidePrice: v.secondSidePrice ?? null, priceTiers: null, sortOrder: v.sortOrder, label: v.label, stockQuantity: v.stock })),
    }),
  );
const product = (list = rows(), opts = {}): ShopProduct | undefined => mapShopCatalog(list, [], "ru", undefined, opts).products.find((p) => p.slug === SLUG);
const row = (sku: string, shopListing: unknown, category = "pillows"): ShopListingRow => ({
  id: sku, sku, nameRo: sku, nameRu: sku, nameEn: sku, isActive: true, imageUrl: "catalog/x.webp", galleryImages: [], attributes: { printWidthCm: 27, printHeightCm: 27 }, printMethods: [], shopListing,
  category: { code: category, kind: "product", isActive: true, nameRo: "P", nameRu: "P", nameEn: "P", printMethods: ["sublimation"] },
  variants: [{ isActive: true, options: {}, sellPrice: 300, priceTiers: null }],
});
const listing = (visible: boolean, more = {}) => ({ ...EMPTY_SHOP_LISTING, visible, category: "cadouri", name: { ro: "P", ru: "П", en: "P" }, optionLabel: { ro: "G", ru: "Г", en: "G" }, slug: "perna-noua", ...more });

describe("pillow on the shop: one product, three covers", () => {
  it("takes price, print size and second side from each stock card", () => {
    const p = product(undefined, { stockCheck: true })!;
    expect(p.variants.map((v) => [v.fabric, v.price, v.printCm?.widthCm, v.secondSidePrice, v.stock])).toEqual([
      ["satin", 280, 29, 50, 10],
      ["linen", 320, 29, 50, 10],
      ["sequin", 380, 29, 50, 10],
    ]);
    expect(p).toMatchObject({ category: "cadouri", fromPrice: 280, simpleKind: "sublItem", available: true });
    expect(productStudioKind(p)).toBe("pillow");
    // No photos on the cards: the shop's own pictures; the card's photo leads once there is one.
    expect(p.variants[1]!.images).toEqual(["/pillows/linen-1.webp", "/pillows/linen-2.webp", "/pillows/linen-3.webp"]);
    const own = product(rows((r) => (r.sku === SKUS[0] ? { ...r, imageUrl: "catalog/stock/real.webp" } : r)))!;
    expect(own.variants[0]!.images[0]).toContain("real.webp");
    expect(own.variants[0]!.images).toHaveLength(4);
    // The bare cushion on the stock card is for the staff: the shop shows what it showed without it.
    const blank = product(rows((r) => (SKUS.includes(r.sku) ? { ...r, imageUrl: "catalog/stock/1797000000000-ab-pillow-blank-x.webp" } : r)))!;
    expect(blank.variants.map((v) => v.images)).toEqual(p.variants.map((v) => v.images));
  });

  it("drops a cover that is off or has no print size, and the product with the last one", () => {
    expect(product(rows((r) => (r.sku === SKUS[1] ? { ...r, isActive: false } : r)))!.variants.map((v) => v.fabric)).toEqual(["satin", "sequin"]);
    expect(product(rows((r) => (r.sku === SKUS[1] ? { ...r, attributes: {} } : r)))!.variants.map((v) => v.fabric)).toEqual(["satin", "sequin"]);
    expect(product(rows((r) => (SKUS.includes(r.sku) ? { ...r, isActive: false } : r)))).toBeUndefined();
  });

  it("an empty balance is made to order, still on sale", () => {
    const p = product(rows((r) => (r.sku === SKUS[1] ? { ...r, variants: r.variants.map((v) => ({ ...v, stockQuantity: 0 })) } : r)))!;
    expect(p.variants.map((v) => v.madeToOrder === true)).toEqual([false, true, false]);
    expect(p.madeToOrder).toBe(false);
  });

  it("gabardine is in no text and no option", () => {
    const c = SHOP_PRODUCTS.find((x) => x.slug === SLUG)!;
    expect(c.options.map((o) => o.sku)).toEqual(SKUS);
    expect(JSON.stringify(c)).not.toMatch(/gabard|габард/i);
    expect(walkInPillowItemSkus()).toEqual(SKUS);
    expect(isWalkInPillowItem("PILLOW")).toBe(false);
  });
});

describe("pillow on the New Year page", () => {
  it("is listed there too with its own picture, and stays one product of «Сувениры»", () => {
    const { products, categories } = mapShopCatalog(rows(), [], "ru");
    expect(products.filter((p) => p.slug === SLUG)).toHaveLength(1);
    const xmas = productsInCategory(products, "craciun");
    // The guests of the New Year page come after its own products (the pillow, then the puzzle).
    expect(xmas.slice(-2).map((p) => p.slug)).toEqual([SLUG, "puzzle-cu-fotografie"]);
    expect(new Set(xmas.map((p) => p.slug)).size).toBe(xmas.length);
    expect(xmas.find((p) => p.slug === SLUG)!.alsoIn).toEqual([{ category: "craciun", image: "/pillows/new-year.webp", occasion: "xmas" }]);
    expect(productsInCategory(products, "cadouri").map((p) => p.slug)).toContain(SLUG);
    expect(products.find((p) => p.slug === SLUG)!.category).toBe("cadouri");
    expect(categories.find((c) => c.slug === "craciun")!.productCount).toBe(xmas.length);
    expect(studioTemplatesFor("pillow", { occasion: "xmas" }).length).toBeGreaterThan(1);
  });
});

describe("pillow and «Показывать на сайте»", () => {
  const of = (r: ShopListingRow[]) => mergeShopProducts(r).products.filter((p) => p.options.some((o) => SKUS.includes(o.sku)));

  it("hiding one card hides that cover, hiding all hides the product", () => {
    expect(of([row(SKUS[2]!, listing(false))])[0]!.options.map((o) => o.sku)).toEqual(SKUS.slice(0, 2));
    expect(of(SKUS.map((s) => row(s, listing(false))))).toEqual([]);
  });

  it("publishing the same card adds no second product", () => {
    const merged = of(SKUS.map((s) => row(s, listing(true))));
    expect(merged.map((p) => p.slug)).toEqual([SLUG]);
    expect(merged[0]!.options.map((o) => o.sku)).toEqual(SKUS);
  });

  it("another pillow may be published as its own product, never as one more cover", () => {
    expect(shopJoinTargets(SHOP_PRODUCTS).some((t) => t.slug === SLUG)).toBe(false);
    const joined = mergeShopProducts([row("PILLOW", listing(true, { joinSlug: SLUG, slug: "" }))]);
    expect(joined.problems.get("PILLOW")).toContain("join_not_found");
    expect(joined.products.find((p) => p.slug === SLUG)!.options).toHaveLength(3);
    const alone = mergeShopProducts([row("PILLOW", listing(true))]).products.find((p) => p.slug === "perna-noua")!;
    expect(alone.mode === "simple" && alone.studioKind).toBeUndefined();
  });
});

describe("pillow line: sides, files, price", () => {
  const p = product()!;
  const [satin, linen] = [p.variants[0]!, p.variants[1]!];
  const one = simpleQuoteLine("sublItem", satin, 2);
  const two = simpleQuoteLine("sublItem", satin, 2, 2);
  const file = (zone?: string) => ({ fileKey: `uploads/1762250000000-abc-${zone ?? "x"}.png`, fileName: `${zone ?? "x"}.png`, ...(zone ? { zone } : {}) });

  it("names the sides only when both are printed; nothing else passes as sides", () => {
    expect(one).toEqual({ kind: "sublimation", variantId: satin.id, quantity: 2 });
    expect(two).toEqual({ kind: "sublimation", variantId: satin.id, quantity: 2, sides: 2 });
    expect(parsePublicQuoteLine(two).ok).toBe(true);
    for (const bad of [1, 3, "2"]) expect(parsePublicQuoteLine({ ...one, sides: bad }).ok).toBe(false);
    expect(parsePublicQuoteLine({ ...two, price: 1 }).ok).toBe(false);
    expect(withQuantity(two, 5)).toMatchObject({ sides: 2, quantity: 5 });
    expect(studioQuoteLine("pillow", p, satin, 2, 2)).toEqual(two);
  });

  it("walk-in price: the cover at this run + the second side", () => {
    expect(walkInPillowPrice(satin, 2)).toEqual({ unitPrice: 280, total: 560 });
    expect(walkInPillowPrice(linen, 3, 2)).toEqual({ unitPrice: 370, total: 1110 });
    expect(walkInPillowPrice({ ...satin, tiers: [{ minQty: 1, maxQty: 9, price: 280 }, { minQty: 10, maxQty: null, price: 250 }] }, 10, 2)).toEqual({ unitPrice: 300, total: 3000 });
    expect(walkInPillowPrice({ price: 280, secondSidePrice: null }, 1, 2)).toBeNull();
    expect(WALK_IN_PILLOW_PRODUCTS[0]!.slug).toBe(WALK_IN_PILLOW_SLUG);
  });

  it("needs a file for every printed side", () => {
    expect(lineMissingFile({ quote: one, files: [file()] })).toBe(false);
    expect(lineMissingFile({ quote: one, files: [] })).toBe(true);
    expect(lineMissingFile({ quote: two, files: [file("front")] })).toBe(true);
    expect(lineMissingFile({ quote: two, files: [file("front"), file("back")] })).toBe(false);
  });

  it("the order's files carry their side, as the print sheets read them", () => {
    const priced = { ok: true, quantity: 2 } as Parameters<typeof shopLineToAdminInput>[1];
    const build = (q: typeof one, files: ReturnType<typeof file>[]) => {
      const r = shopLineToAdminInput(q as Parameters<typeof shopLineToAdminInput>[0], priced, shopLineFiles("sublimation", files, 2));
      if ("error" in r) throw new Error(r.error);
      return r;
    };
    const both = build(two, [file("front"), file("back")]);
    expect(both).toMatchObject({ productType: "sublimation_print", customerType: "retail", sublimation: { source: "stock", variantId: satin.id, quantity: 2, sides: 2 } });
    expect(both.files.map((f) => f.paperType)).toEqual(["sublimation:front", "sublimation:back"]);
    const single = build(one, [file("back")]);
    expect(single.files.map((f) => f.paperType)).toEqual(["sublimation"]);
    expect(single.sublimation).not.toHaveProperty("sides");
  });

  it("cart → checkout keeps sides and zones; the name says both sides in every language", () => {
    const line: CartLine = { id: "1", slug: SLUG, title: "P", optionsText: "", image: null, quote: two, files: [file("front"), file("back")], addedAt: 1 };
    const stored = parseCart(serializeCart([line]))[0]!;
    expect(stored.quote).toEqual(two);
    expect(checkoutLine(stored).files!.map((f) => f.zone)).toEqual(["front", "back"]);
    for (const [lang, text] of [["ro", "Satin 40×40 cm · pe ambele fețe"], ["ru", "Сатин 40×40 см · печать с двух сторон"], ["en", "Satin 40×40 cm · printed on both sides"]] as const) {
      const q = mapShopCatalog(rows(), [], lang).products.find((x) => x.slug === SLUG)!;
      expect(describeQuoteLine(two, buildLineLabels([q]), shopT(lang))!.optionsText).toBe(text);
    }
  });

  it("a Studio design: two files on the line, good for its own cover only", () => {
    const studio = { v: 1 as const, docId: "d1", approvedAt: "2026-12-13T10:00:00.000Z", checks: ["text"], variantId: satin.id };
    const layout = { templateId: "studio:sq-photo", text: "", fontFamily: "Lobster", textColor: "#14213d", backgroundColor: "transparent", photoUrls: [], photoSettings: [] };
    const line = designCartLine({ kind: "pillow", slug: SLUG, variantId: satin.id, quantity: 2, file: { fileKey: "uploads/1762250000000-a-f.png", fileName: "f.png" }, backFile: { fileKey: "uploads/1762250000000-a-b.png", fileName: "b.png" }, layout, preview: null, title: "P", optionsText: "", image: null, lastTotal: null, id: "x", addedAt: 1, studio, quote: two });
    expect(line.files.map((f) => f.zone)).toEqual(["front", "back"]);
    expect(parseCart(serializeCart([line]))[0]!.design!.editor).toBe("pillow");
    const design = { editor: "pillow" as const, layout, studio } as Parameters<typeof shopDesignApprovalProblem>[0];
    expect(shopDesignApprovalProblem(design, two)).toBeNull();
    expect(shopDesignApprovalProblem(design, simpleQuoteLine("sublItem", linen, 2, 2))).toBe("studio_other_variant");
    expect(shopDesignApprovalProblem({ ...design!, studio: undefined }, two)).toBe("studio_not_approved");
    expect(studioEditorPath("pillow", { slug: SLUG, sides: 2 })).toBe(`/shop/studio/pillow?slug=${SLUG}&sides=2`);
  });

  it("«Repetă comanda» brings both files back with their sides, front first", () => {
    const f = (side: string) => ({ fileUrl: `shop-orders/1762250000000-${side}.png`, fileName: `${side}.png`, sizeBytes: 5, paperType: `sublimation:${side}`, metaStatus: "ready" });
    const r = buildRepeatLines([{ shopLineData: { kind: "sublimation", title: "P", quantity: 2, quote: two, studio: { docId: "d", variantId: satin.id }, editor: "pillow" }, files: [f("back"), f("front")] }] as unknown as Parameters<typeof buildRepeatLines>[0], () => ({ slug: SLUG, image: null }));
    expect(r.lines[0]!.files.map((x) => x.zone)).toEqual(["front", "back"]);
    expect(r.lines[0]!.studioFile).toEqual({ editor: "pillow", variantId: satin.id });
  });
});
