import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {}, HEAVY_TX_OPTIONS: {} }));

import { parsePublicQuoteLine } from "@/lib/publicQuote/publicQuoteSchema";
import { buildRepeatLines } from "@/lib/shop/account/accountRules";
import { shopLineFiles, shopLineToAdminInput } from "@/lib/shop/checkout";
import { shopDesignApprovalProblem } from "@/lib/shop/designLine";
import { pillowFilesProblem } from "@/lib/pillow/pillowArtwork";
import { checkExactArtwork } from "@/lib/puzzle/puzzleArtwork";
import { PUZZLES } from "../../../scripts/seed-puzzles";
import { studioQuoteLine, studioUvItem } from "@/lib/studio/productLine";
import { studioSurfaces, printOfItem, puzzleBleedSpecs, puzzleFormatSpecs, puzzleSpecs } from "@/lib/studio/surfaces";
import { isWalkInPuzzleItem, walkInPuzzleItemSkus } from "@/lib/puzzle/walkInPuzzle";
import { checkoutLine, parseCart, serializeCart, type CartLine } from "./cart";
import { SHOP_PRODUCTS, allShopSkus, mapShopCatalog, productsInCategory, type CatalogItemRow } from "./catalogConfig";
import { PROD_STOCK_ITEMS } from "./catalogStockProd.fixture";
import { designCartLine, isStudioQuoteKind, productStudioKind, studioEditorPath } from "./design";
import { lineMissingFile } from "./fileRules";
import { shopT, SHOP_LANGS } from "./i18n";
import { buildLineLabels, describeQuoteLine } from "./lineLabels";
import { simpleQuoteLine } from "./quoteLine";
import { EMPTY_SHOP_LISTING, configListingKind, shopJoinTargets } from "./shopListing";
import { mergeShopProducts, type ShopListingRow } from "./shopPublished";
import type { ShopProduct } from "./types";

const SLUG = "puzzle-cu-fotografie";
const SKU = "PUZZLE-PROMO-A3-300";
const HEART = "PUZZLE-HEART-24X20";
const MAGNET = "PUZZLE-MAGNET-185X275";

const rows = (change: (r: CatalogItemRow) => CatalogItemRow = (r) => r): CatalogItemRow[] =>
  PROD_STOCK_ITEMS.map((i) =>
    change({
      id: i.itemId,
      sku: i.sku,
      isActive: true,
      imageUrl: i.image,
      galleryImages: i.sku === SKU ? ["catalog/stock/1797310000001-b.jpg", "catalog/stock/1797310000002-c.jpg", "catalog/stock/1797310000003-d.jpg"] : [],
      attributes: i.attributes,
      variants: i.variants.map((v) => ({ id: v.id, sku: v.sku, isActive: v.isActive ?? true, options: v.options, sellPrice: v.sellPrice, secondSidePrice: v.secondSidePrice ?? null, priceTiers: null, sortOrder: v.sortOrder, label: v.label, stockQuantity: v.stock })),
    }),
  );
const product = (list = rows(), opts = {}, lang: "ro" | "ru" | "en" = "ru"): ShopProduct | undefined =>
  mapShopCatalog(list, [], lang, undefined, opts).products.find((p) => p.slug === SLUG);
const row = (sku: string, shopListing: unknown): ShopListingRow => ({
  id: sku, sku, nameRo: sku, nameRu: sku, nameEn: sku, isActive: true, imageUrl: "catalog/x.webp", galleryImages: [], attributes: { printWidthCm: 29.6, printHeightCm: 41.1, blankWidthCm: 29, blankHeightCm: 40.5, bleedMm: 3 }, printMethods: [], shopListing,
  category: { code: "puzzles", kind: "product", isActive: true, nameRo: "P", nameRu: "П", nameEn: "P", printMethods: ["sublimation"] },
  variants: [{ isActive: true, options: {}, sellPrice: 220, priceTiers: null }],
});
const listing = (visible: boolean, more = {}) => ({ ...EMPTY_SHOP_LISTING, visible, category: "jocuri", name: { ro: "P", ru: "П", en: "P" }, slug: "puzzle-a3", ...more });

const PUZZLE_SKUS = [SKU, HEART, MAGNET] as const;
const skuOf = (id: string): string | undefined => PROD_STOCK_ITEMS.find((i) => i.variants.some((v) => v.id === id))?.sku;

describe("puzzle on the shop: three formats — classic, heart, magnetic", () => {
  it("is one product of «Сувениры», each format sold from its card at its price, print file, blank, pieces and shape", () => {
    const p = product(undefined, { stockCheck: true })!;
    expect(p).toMatchObject({ category: "cadouri", fromPrice: 130, simpleKind: "sublItem", available: true, studioKind: "puzzle", imagesOnly: true });
    expect(p.variants.map((v) => skuOf(v.id))).toEqual([SKU, HEART, MAGNET]);
    const [promo, heart, magnet] = p.variants;
    expect(promo).toMatchObject({ price: 220, stock: 7, printCm: { widthCm: 29.6, heightCm: 41.1 }, blankCm: { widthCm: 29, heightCm: 40.5 }, bleedMm: 3, pieces: 300 });
    expect(promo!.shape).toBeUndefined();
    expect(heart).toMatchObject({ price: 130, stock: 20, printCm: { widthCm: 24.6, heightCm: 20.6 }, blankCm: { widthCm: 24, heightCm: 20 }, bleedMm: 3, pieces: 52, shape: "heart" });
    expect(magnet).toMatchObject({ price: 170, stock: 23, printCm: { widthCm: 19.5, heightCm: 28.5 }, blankCm: { widthCm: 18.5, heightCm: 27.5 }, bleedMm: 5, pieces: 126 });
    expect(magnet!.shape).toBeUndefined();
    expect(productStudioKind(p)).toBe("puzzle");
    // The PROMO card's four photos, the main one first; the new cards have none yet.
    expect(promo!.images).toHaveLength(4);
    expect(heart!.images).toEqual([]);
    expect(p.image).toContain("PUZZLE-PROMO-A3-300.jpg");
  });

  it("only the three formats are ever offered (shop and walk-in): the other puzzles are staff and dealer cards", () => {
    const shop = new Set(allShopSkus(SHOP_PRODUCTS));
    const forShop = PUZZLES.filter((p) => p.forShop).map((p) => p.sku);
    expect([...forShop].sort()).toEqual([...PUZZLE_SKUS].sort());
    for (const p of PUZZLES) expect(shop.has(p.sku), p.sku).toBe(p.forShop);
    const config = SHOP_PRODUCTS.find((x) => x.slug === SLUG)!;
    expect(config.options.map((o) => [o.sku, o.puzzle])).toEqual([
      [SKU, { pieces: 300 }],
      [HEART, { pieces: 52, shape: "heart" }],
      [MAGNET, { pieces: 126 }],
    ]);
    expect(walkInPuzzleItemSkus()).toEqual([SKU, HEART, MAGNET]);
    for (const sku of PUZZLE_SKUS) expect(isWalkInPuzzleItem(sku), sku).toBe(true);
    for (const p of PUZZLES.filter((x) => !x.forShop)) expect(isWalkInPuzzleItem(p.sku), p.sku).toBe(false);
  });

  it("a card without its print file, switched off or hidden on its card is not sold; the other formats are", () => {
    const ids = (p: ShopProduct | undefined) => p?.variants.map((v) => skuOf(v.id));
    expect(ids(product(rows((r) => (r.sku === SKU ? { ...r, attributes: { blankWidthCm: 29, blankHeightCm: 40.5 } } : r))))).toEqual([HEART, MAGNET]);
    expect(ids(product(rows((r) => (r.sku === HEART ? { ...r, isActive: false } : r))))).toEqual([SKU, MAGNET]);
    expect(product(rows((r) => (PUZZLE_SKUS.includes(r.sku as never) ? { ...r, isActive: false } : r)))).toBeUndefined();
    const merged = mergeShopProducts([row(MAGNET, listing(false))]).products.find((p) => p.slug === SLUG)!;
    expect(merged.options.map((o) => o.sku)).toEqual([SKU, HEART]);
    const none = mergeShopProducts(PUZZLE_SKUS.map((sku) => row(sku, listing(false))));
    expect(none.products.some((p) => p.slug === SLUG)).toBe(false);
  });

  it("an empty balance is made to order, still on sale", () => {
    const p = product(rows((r) => (r.sku === SKU ? { ...r, variants: r.variants.map((v) => ({ ...v, stockQuantity: 0 })) } : r)))!;
    expect(p.variants[0]!.madeToOrder).toBe(true);
    expect(p.variants[1]!.madeToOrder).toBeUndefined();
    expect(p.madeToOrder).toBe(false);
    expect(p.available).toBe(true);
    const all = product(rows((r) => (PUZZLE_SKUS.includes(r.sku as never) ? { ...r, variants: r.variants.map((v) => ({ ...v, stockQuantity: 0 })) } : r)))!;
    expect(all.madeToOrder).toBe(true);
    expect(all.available).toBe(true);
  });

  it("the card published before («Показывать на сайте») adds no second product; another puzzle never joins it", () => {
    const merged = mergeShopProducts([row(SKU, listing(true))]).products.filter((p) => p.options.some((o) => o.sku === SKU));
    expect(merged.map((p) => p.slug)).toEqual([SLUG]);
    expect(configListingKind(SHOP_PRODUCTS.find((x) => x.slug === SLUG)!)).toBeNull();
    expect(shopJoinTargets(SHOP_PRODUCTS).some((t) => t.slug === SLUG)).toBe(false);
    const joined = mergeShopProducts([row("PUZZLE-A3-42X30", listing(true, { joinSlug: SLUG, slug: "" }))]);
    expect(joined.problems.get("PUZZLE-A3-42X30")).toContain("join_not_found");
  });

  it("is listed in «Сувениры», on the New Year page (New Year templates first) and in «Игры»", () => {
    const { products, categories } = mapShopCatalog(rows(), [], "ro");
    expect(products.filter((p) => p.slug === SLUG)).toHaveLength(1);
    for (const cat of ["cadouri", "craciun", "jocuri"] as const) {
      expect(productsInCategory(products, cat).map((p) => p.slug), cat).toContain(SLUG);
      expect(categories.find((c) => c.slug === cat)!.productCount).toBe(productsInCategory(products, cat).length);
    }
    expect(products.find((p) => p.slug === SLUG)!.alsoIn).toEqual([{ category: "craciun", occasion: "xmas" }, { category: "jocuri" }]);
  });

  it("names and texts in ro, ru and en: the three formats, their sizes and pieces (Russian plural forms)", () => {
    const names = SHOP_LANGS.map((l) => product(undefined, {}, l)!.name);
    expect(names).toEqual(["Puzzle cu fotografia ta", "Пазл с вашим фото", "Puzzle with your photo"]);
    for (const l of SHOP_LANGS) {
      const p = product(undefined, {}, l)!;
      expect(p.description.length, l).toBeGreaterThan(80);
      expect(p.subtitle, l).toMatch(/^3 /);
      for (const re of [/29 × 40[,.]5/, /24 × 20/, /18[,.]5 × 27[,.]5/, /300/, /52/, /126/]) expect(p.description, `${l} ${re}`).toMatch(re);
    }
    expect(product(undefined, {}, "ro")!.variants.map((v) => v.label)).toEqual(["Clasic 29 × 40,5 cm, 300 piese", "Inimă 24 × 20 cm, 52 piese", "Magnetic 18,5 × 27,5 cm, 126 piese"]);
    expect(product(undefined, {}, "ru")!.variants.map((v) => v.label)).toEqual(["Классический 29 × 40,5 см, 300 деталей", "Сердце 24 × 20 см, 52 детали", "Магнитный 18,5 × 27,5 см, 126 деталей"]);
    expect(product(undefined, {}, "en")!.variants.map((v) => v.label)).toEqual(["Classic 29 × 40.5 cm, 300 pieces", "Heart 24 × 20 cm, 52 pieces", "Magnetic 18.5 × 27.5 cm, 126 pieces"]);
    expect(product(undefined, {}, "ru")!.description).toMatch(/на 52 детали/);
    expect(product(undefined, {}, "ru")!.description).toMatch(/на 126 деталей/);
    expect(product(undefined, {}, "ru")!.description).toMatch(/на 300 деталей/);
  });
});

describe("puzzle line: one picture, the sublimation flow", () => {
  const p = product()!;
  const v = p.variants[0]!;
  const one = simpleQuoteLine("sublItem", v, 2);
  const file = (name = "puzzle-layout-1797349822269.png") => ({ fileKey: `uploads/1797349822291-Jy_X36e4-${name}`, fileName: name });

  it("is the sublimation stock line of the card, no sides", () => {
    expect(one).toEqual({ kind: "sublimation", variantId: v.id, quantity: 2 });
    expect(parsePublicQuoteLine(one).ok).toBe(true);
    expect(studioQuoteLine("puzzle", p, v, 2)).toEqual(one);
    expect(studioQuoteLine("puzzle", p, v, 2, 2)).toEqual(one);
    expect(isStudioQuoteKind("puzzle", one)).toBe(true);
    expect(isStudioQuoteKind("puzzle", { kind: "mug", productId: v.id, quantity: 1 })).toBe(false);
  });

  it("needs its one picture; a PDF or two files are refused at checkout", () => {
    for (const w of p.variants) {
      const q = simpleQuoteLine("sublItem", w, 1);
      expect(q, w.label).toEqual({ kind: "sublimation", variantId: w.id, quantity: 1 });
      expect(lineMissingFile({ quote: q, files: [file()] }), w.label).toBe(false);
    }
    expect(lineMissingFile({ quote: one, files: [file()] })).toBe(false);
    expect(lineMissingFile({ quote: one, files: [] })).toBe(true);
    expect(pillowFilesProblem(1, [{ fileName: "a.png", fileKey: "uploads/1797349822291-abcdefgh-a.png" }])).toBeNull();
    expect(pillowFilesProblem(1, [{ fileName: "a.pdf", fileKey: "uploads/1797349822291-abcdefgh-a.pdf" }])).not.toBeNull();
    expect(pillowFilesProblem(1, [])).not.toBeNull();
  });

  it("the order line is the «Пазлы» flow's: sublimation, stock, the plain file tag", () => {
    const priced = { ok: true, quantity: 2 } as Parameters<typeof shopLineToAdminInput>[1];
    const r = shopLineToAdminInput(one as Parameters<typeof shopLineToAdminInput>[0], priced, shopLineFiles("sublimation", [file()], 2));
    if ("error" in r) throw new Error(r.error);
    expect(r).toMatchObject({ productType: "sublimation_print", customerType: "retail", sublimation: { source: "stock", variantId: v.id, quantity: 2 } });
    expect(r.sublimation).not.toHaveProperty("sides");
    expect(r.files.map((f) => f.paperType)).toEqual(["sublimation"]);
  });

  it("a Studio design: the line keeps it, good for this card only; the cart names the puzzle", () => {
    const studio = { v: 1 as const, docId: "d1", approvedAt: "2026-12-15T10:00:00.000Z", checks: ["text"], variantId: v.id };
    const layout = { templateId: "studio:sq-photo", text: "", fontFamily: "Lobster", textColor: "#14213d", backgroundColor: "transparent", photoUrls: [], photoSettings: [] };
    const line = designCartLine({ kind: "puzzle", slug: SLUG, variantId: v.id, quantity: 1, file: file(), layout, preview: null, title: "P", optionsText: "", image: null, lastTotal: null, id: "x", addedAt: 1, studio, quote: simpleQuoteLine("sublItem", v, 1) });
    expect(line.files).toEqual([{ fileKey: file().fileKey, fileName: file().fileName }]);
    const stored: CartLine = parseCart(serializeCart([line]))[0]!;
    expect(stored.design!.editor).toBe("puzzle");
    expect(checkoutLine(stored).files).toHaveLength(1);
    const design = { editor: "puzzle" as const, layout, studio } as Parameters<typeof shopDesignApprovalProblem>[0];
    expect(shopDesignApprovalProblem(design, line.quote)).toBeNull();
    expect(shopDesignApprovalProblem(design, { kind: "sublimation", variantId: "other", quantity: 1 })).toBe("studio_other_variant");
    expect(shopDesignApprovalProblem({ ...design!, studio: undefined }, line.quote)).toBe("studio_not_approved");
    expect(studioEditorPath("puzzle", { slug: SLUG, variant: v.id })).toBe(`/shop/studio/puzzle?slug=${SLUG}&variant=${v.id}`);
    // Three formats: the cart names the product and the format.
    for (const [lang, title, format] of [["ro", "Puzzle cu fotografia ta", "Clasic 29 × 40,5 cm, 300 piese"], ["ru", "Пазл с вашим фото", "Классический 29 × 40,5 см, 300 деталей"], ["en", "Puzzle with your photo", "Classic 29 × 40.5 cm, 300 pieces"]] as const) {
      const q = mapShopCatalog(rows(), [], lang).products.find((x) => x.slug === SLUG)!;
      const d = describeQuoteLine(line.quote, buildLineLabels([q]), shopT(lang));
      expect(d?.title).toBe(title);
      expect(d?.optionsText).toContain(format);
    }
  });

  it("«Repetă comanda» brings the picture back, made in the puzzle Studio", () => {
    const f = { fileUrl: "shop-orders/1797349822291-Jy_X36e4-puzzle-layout-1797349822269.png", fileName: "1-1_puzzle.png", sizeBytes: 5, paperType: "sublimation", metaStatus: "ready" };
    const r = buildRepeatLines([{ shopLineData: { kind: "sublimation", title: "P", quantity: 1, quote: one, studio: { docId: "d", variantId: v.id }, editor: "puzzle" }, files: [f] }] as unknown as Parameters<typeof buildRepeatLines>[0], () => ({ slug: SLUG, image: null }));
    expect(r.lines[0]!.files).toHaveLength(1);
    expect(r.lines[0]!.studioFile).toEqual({ editor: "puzzle", variantId: v.id });
  });
});

describe("puzzle Studio surface = the card's print file, either way round", () => {
  const p = product()!;
  const v = p.variants[0]!;

  it("draws the card's 29,6 × 41,1 cm file lying, 300 dpi, with the card's 3 mm bleed", () => {
    const item = studioUvItem("puzzle", p, v, null)!;
    expect(item).toMatchObject({ printWidthCm: 29.6, printHeightCm: 41.1, printDpi: 300, bleedMm: 3, has3dPreview: false });
    const [s] = puzzleBleedSpecs(studioSurfaces("puzzle", printOfItem("puzzle", item)), item.bleedMm as number);
    expect(s).toMatchObject({ widthMm: 411, heightMm: 296, pxW: 4854, pxH: 3496, bleedMm: 3, safeMm: 8, bleedShade: true });
    expect(s!.trimmed).toBeUndefined();
    const [t] = puzzleSpecs([s!], "tall");
    expect(t).toMatchObject({ widthMm: 296, heightMm: 411, pxW: 3496, pxH: 4854, bleedMm: 3 });
  });

  it("the heart: 24,6 × 20,6 cm lying, 52 pieces, cut out as a heart, never turned upright", () => {
    const heart = p.variants.find((x) => x.shape === "heart")!;
    const item = studioUvItem("puzzle", p, heart, null)!;
    expect(item).toMatchObject({ printWidthCm: 24.6, printHeightCm: 20.6, bleedMm: 3, puzzlePieces: 52, puzzleShape: "heart" });
    const [s] = puzzleFormatSpecs(studioSurfaces("puzzle", printOfItem("puzzle", item)), { bleedMm: 3, pieces: 52, shape: "heart" });
    expect(s).toMatchObject({ widthMm: 246, heightMm: 206, pxW: 2906, pxH: 2433, bleedMm: 3, safeMm: 8, pieces: 52, shape: "heart" });
    expect(puzzleSpecs([s!], "tall")[0]).toBe(s);
  });

  it("the magnetic one: 28,5 × 19,5 cm lying (upright on request), 126 pieces, the card's 5 mm bleed", () => {
    const magnet = p.variants.find((x) => x.pieces === 126)!;
    const item = studioUvItem("puzzle", p, magnet, null)!;
    expect(item).toMatchObject({ printWidthCm: 19.5, printHeightCm: 28.5, bleedMm: 5, puzzlePieces: 126 });
    expect(item.puzzleShape).toBeUndefined();
    const [s] = puzzleFormatSpecs(studioSurfaces("puzzle", printOfItem("puzzle", item)), { bleedMm: 5, pieces: 126 });
    expect(s).toMatchObject({ widthMm: 285, heightMm: 195, bleedMm: 5, safeMm: 10, pieces: 126 });
    expect(s!.shape).toBeUndefined();
    expect(puzzleSpecs([s!], "tall")[0]).toMatchObject({ widthMm: 195, heightMm: 285, pieces: 126 });
  });

  it("its export fills the «Пазлы» print file exactly, lying or upright (turned on the sheet, never cropped)", () => {
    const print = { widthCm: 29.6, heightCm: 41.1 };
    expect(checkExactArtwork({ width: 4854, height: 3496 }, print)).toMatchObject({ fit: "exact", turned: true, crop: 0, ratioOff: false, lowRes: false, dpi: 300 });
    expect(checkExactArtwork({ width: 3496, height: 4854 }, print)).toMatchObject({ fit: "exact", turned: false, crop: 0, ratioOff: false, lowRes: false, dpi: 300 });
  });
});
