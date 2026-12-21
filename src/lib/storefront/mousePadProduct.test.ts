import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: {}, HEAVY_TX_OPTIONS: {} }));

import { MOUSE_PAD, mousePadAttributes } from "../../../scripts/seed-mouse-pads";
import { artworkProblem, lineArtworkRule } from "@/lib/files/lineArtwork";
import { generatedLayoutOfKey } from "@/lib/files/generatedLayoutName";
import { WALK_IN_MOUSE_PAD_PRODUCTS, isMousePadOnSale, walkInMousePadItemSkus } from "@/lib/mousePad/walkInMousePad";
import { shopLineFiles, shopLineToAdminInput } from "@/lib/shop/checkout";
import { addLayer, emptyStudioDoc, isFlatFileKind, type StudioDoc } from "@/lib/studio/document";
import { studioFlatT, studioPuzzleT } from "@/lib/studio/i18n.puzzle";
import { newImageLayer } from "@/lib/studio/layerFactory";
import { ownFileDoc, ownFileZoneMatches } from "@/lib/studio/ownFile";
import { studioQuoteLine, studioUvItem } from "@/lib/studio/productLine";
import { flatMockupSpec, puzzleGrid } from "@/lib/studio/puzzleMockup";
import { evaluateStudioQuality, photoDpiNorm } from "@/lib/studio/quality";
import { initialSurfaceBases, printOfItem, puzzleFormatSpecs, puzzleSpecs, specsForDoc, studioSurfaces } from "@/lib/studio/surfaces";
import { studioTemplatesFor } from "@/lib/studio/templates";
import { WALK_IN } from "@/lib/walkIn/walkInKinds";
import { SHOP_PRODUCTS, mapShopCatalog, productsInCategory, type CatalogItemRow } from "./catalogConfig";
import { PROD_STOCK_ITEMS } from "./catalogStockProd.fixture";
import { isStudioQuoteKind, productStudioKind, studioEditorPath } from "./design";
import { SHOP_LANGS, shopT } from "./i18n";
import { buildLineLabels, describeQuoteLine } from "./lineLabels";
import { simpleQuoteLine } from "./quoteLine";
import { PRINT_ONLY_SEGMENTS } from "./shopHost";
import { EMPTY_SHOP_LISTING, configListingKind, shopJoinTargets } from "./shopListing";
import { mergeShopProducts, type ShopListingRow } from "./shopPublished";
import type { ShopProduct } from "./types";

const SLUG = "mousepad-cu-fotografie";
const SKU = MOUSE_PAD.sku;
const PAD = { widthCm: 24, heightCm: 20 };

const rows = (change: Partial<CatalogItemRow> & { stock?: number } = {}): CatalogItemRow[] =>
  PROD_STOCK_ITEMS.filter((i) => i.sku === SKU).map((i) => {
    const { stock, ...own } = change;
    return {
      id: i.itemId, sku: i.sku, isActive: true, imageUrl: null, galleryImages: [], attributes: i.attributes,
      variants: i.variants.map((v) => ({ id: v.id, sku: v.sku, isActive: true, options: v.options, sellPrice: v.sellPrice, priceTiers: null, sortOrder: 0, label: null, stockQuantity: stock ?? v.stock })),
      ...own,
    } as CatalogItemRow;
  });
const product = (list = rows(), opts = {}, lang: "ro" | "ru" | "en" = "ru"): ShopProduct | undefined =>
  mapShopCatalog(list, [], lang, undefined, opts).products.find((p) => p.slug === SLUG);
const card = (sku: string, shopListing: unknown): ShopListingRow => ({
  id: sku, sku, nameRo: "M", nameRu: "К", nameEn: "M", isActive: true, imageUrl: null, galleryImages: [], attributes: mousePadAttributes(), printMethods: [], shopListing,
  category: { code: "mouse_pads", kind: "product", isActive: true, nameRo: "M", nameRu: "К", nameEn: "M", printMethods: ["sublimation"] },
  variants: [{ isActive: true, options: {}, sellPrice: 120, priceTiers: null }],
});
const listing = (visible: boolean, more = {}) => ({ ...EMPTY_SHOP_LISTING, visible, ...more });
const onShop = (list: ShopListingRow[]) => mergeShopProducts(list).products.some((p) => p.slug === SLUG);

describe("mouse pad on the shop", () => {
  it("one product of «Сувениры»: the card's price, print file 24 × 20, pad 23,5 × 19,5, 2,5 mm bleed; no dealer price or cost", () => {
    const p = product()!;
    expect(p).toMatchObject({ category: "cadouri", fromPrice: 120, simpleKind: "sublItem", studioKind: "mousepad", imagesOnly: true, available: true });
    expect(p.variants).toHaveLength(1);
    expect(p.variants[0]).toMatchObject({ price: 120, printCm: PAD, blankCm: { widthCm: 23.5, heightCm: 19.5 }, bleedMm: 2.5 });
    expect(productStudioKind(p)).toBe("mousepad");
    expect(JSON.stringify(p)).not.toMatch(/dealer|purchase|cost/i);
    expect(productsInCategory([p], "cadouri")).toHaveLength(1);
  });

  it("without a photo on the card it shows the drawing, with one the card's photos alone", () => {
    expect(product()!.image).toBe("/mousepads/pad.webp");
    const p = product(rows({ imageUrl: "catalog/stock/1-pad.webp", galleryImages: ["catalog/stock/2-pad.webp"] }))!;
    expect(p.variants[0]!.images).toHaveLength(2);
    expect(p.variants[0]!.images.join()).not.toContain("mousepads/pad.webp");
  });

  it("is on the site only while «Показывать на сайте» is on; order reports know its name anyway", () => {
    expect(onShop([])).toBe(false);
    expect(onShop([card(SKU, listing(false))])).toBe(false);
    expect(onShop([card(SKU, "broken")])).toBe(false);
    expect(onShop([card(SKU, listing(true))])).toBe(true);
    expect(mergeShopProducts([], { includeHidden: true }).products.some((p) => p.slug === SLUG)).toBe(true);
    // The walk-in page by the same switch; another pad never.
    expect(isMousePadOnSale({ sku: SKU, shopListing: null })).toBe(false);
    expect(isMousePadOnSale({ sku: SKU, shopListing: listing(false) })).toBe(false);
    expect(isMousePadOnSale({ sku: SKU, shopListing: listing(true) })).toBe(true);
    expect(isMousePadOnSale({ sku: "MOUSEPAD-OTHER", shopListing: listing(true) })).toBe(false);
    expect(walkInMousePadItemSkus()).toEqual([SKU]);
    expect(WALK_IN_MOUSE_PAD_PRODUCTS).toHaveLength(1);
  });

  it("no other product waits for a switch; another pad is refused as a product of its own and as a colour of this one", () => {
    expect(SHOP_PRODUCTS.filter((p) => p.needsSwitch).map((p) => p.slug)).toEqual([SLUG]);
    expect(configListingKind(SHOP_PRODUCTS.find((p) => p.slug === SLUG)!)).toBeNull();
    expect(shopJoinTargets(SHOP_PRODUCTS).some((t) => t.slug === SLUG)).toBe(false);
    const other = card("MOUSEPAD-OTHER", listing(true, { slug: "alt-mousepad", category: "cadouri", name: { ro: "M", ru: "К", en: "" }, optionLabel: { ro: "A", ru: "Б", en: "" } }));
    expect(mergeShopProducts([other]).problems.get("MOUSEPAD-OTHER")).toContain("mouse_pad");
  });

  it("without its print size or switched off it is not sold; at 0 it is made to order, as the puzzle", () => {
    expect(product(rows({ attributes: {} }))).toBeUndefined();
    expect(product(rows({ isActive: false }))).toBeUndefined();
    expect(product(rows({ stock: 0 }))!).toMatchObject({ available: true, madeToOrder: true });
    // With the stock check on (`SHOP_STOCK_CHECK=1`) it is sold out instead.
    expect(product(rows({ stock: 0 }), { stockCheck: true })!.available).toBe(false);
  });

  it("texts in ro, ru and en: the size, the sublimation print; nothing about thickness, material, washing or terms", () => {
    expect(SHOP_LANGS.map((l) => product(undefined, {}, l)!.name)).toEqual(["Mousepad cu fotografia ta", "Коврик для мыши с вашим фото", "Mouse pad with your photo"]);
    for (const l of SHOP_LANGS) {
      const p = product(undefined, {}, l)!;
      const text = `${p.name} ${p.subtitle} ${p.description}`;
      expect(text, l).toMatch(/23[,.]5 × 19[,.]5/);
      expect(text, l).toMatch(/sublima|сублимац/i);
      expect(text, l).not.toMatch(/\bmm\b|мм|gros|thick|толщин|cauciuc|rubber|резин|textil|fabric|ткан|spăl|wash|стир|zile|days|дн[яе]|\bpx\b|pixel|пиксел/i);
      expect(describeQuoteLine(simpleQuoteLine("sublItem", p.variants[0]!, 2), buildLineLabels([p]), shopT(l))?.title).toBe(p.name);
    }
  });

  it("the walk-in page belongs to print.anvi.md; its price is the card's, hidden from someone signed in", () => {
    expect(PRINT_ONLY_SEGMENTS.has("mousepad")).toBe(true);
    const v = product()!.variants[0]!;
    expect(WALK_IN.mousepad.price(v, 3, 1)).toEqual({ unitPrice: 120, total: 360 });
    expect(WALK_IN.mousepad.hidePriceWhenSignedIn).toBe(true);
    expect(WALK_IN.mousepad.order({ variantId: v.id, file: { fileKey: "k", fileName: "n" }, backFile: null, layout: null }, 2)).toEqual({ quantity: 2, mousepadVariantId: v.id, file: { fileName: "n", fileUrl: "k" } });
  });
});

describe("mouse pad line", () => {
  const p = product()!;
  const v = p.variants[0]!;
  const line = studioQuoteLine("mousepad", p, v, 2);

  it("is the sublimation stock line staff create", () => {
    expect(line).toEqual({ kind: "sublimation", variantId: v.id, quantity: 2 });
    expect(isStudioQuoteKind("mousepad", line)).toBe(true);
    expect(studioEditorPath("mousepad", { slug: SLUG, variant: v.id })).toBe(`/shop/studio/mousepad?slug=${SLUG}&variant=${v.id}`);
    const file = { fileKey: "uploads/1797349822291-Jy_X36e4-mousepad-layout-1797349822269.png", fileName: "mousepad-layout-1797349822269.png" };
    const r = shopLineToAdminInput(line as Parameters<typeof shopLineToAdminInput>[0], { ok: true, quantity: 2 } as Parameters<typeof shopLineToAdminInput>[1], shopLineFiles("sublimation", [file], 2));
    if ("error" in r) throw new Error(r.error);
    expect(r).toMatchObject({ productType: "sublimation_print", customerType: "retail", sublimation: { source: "stock", variantId: v.id, quantity: 2 } });
    expect(generatedLayoutOfKey(file.fileKey)).toMatchObject({ kind: "mousepad", side: null });
  });
});

describe("mouse pad Studio: one exact file, lying or upright", () => {
  const p = product()!;
  const item = studioUvItem("mousepad", p, p.variants[0], null)!;
  const specs = puzzleFormatSpecs(studioSurfaces("mousepad", printOfItem("mousepad", item)), { bleedMm: item.bleedMm as number });
  const src = (w: number, h: number) => ({ localId: "a", naturalW: w, naturalH: h, mime: "image/jpeg" });
  const levels = (d: StudioDoc) => evaluateStudioQuality(d, specsForDoc(specs, d)).map((i) => `${i.level}:${i.code}`);
  const own = (w: number, h: number) => ownFileDoc("mousepad", specs, src(w, h));

  it("draws 24 × 20 cm at 300 dpi with 2,5 mm of bleed shaded, turned on request", () => {
    expect(isFlatFileKind("mousepad") && isFlatFileKind("puzzle") && !isFlatFileKind("pillow")).toBe(true);
    expect(specs).toHaveLength(1);
    expect(specs[0]).toMatchObject({ widthMm: 240, heightMm: 200, pxW: 2835, pxH: 2362, dpi: 300, bleedMm: 2.5, safeMm: 7.5, bleedShade: true });
    expect(puzzleSpecs(specs, "tall")[0]).toMatchObject({ widthMm: 200, heightMm: 240, pxW: 2362, pxH: 2835 });
  });

  it("a photo of any proportions fills the pad; an upright one stands it up; the file passes the server's exact-size rule", () => {
    const rule = lineArtworkRule({ productType: "sublimation_print", sublimationLineData: { source: "stock", item: { categoryCode: "mouse_pads", itemId: "i" }, printSize: PAD } })!;
    for (const [w, h, wide] of [[4032, 3024, true], [3024, 4032, false], [6000, 1800, true], [2000, 2000, true]] as const) {
      const d = own(w, h);
      const s = d.surfaces[0]!;
      expect([s.widthMm, s.heightMm], `${w}×${h}`).toEqual(wide ? [240, 200] : [200, 240]);
      expect(s.layers[0]).toMatchObject({ x: 0, y: 0, w: s.widthMm, h: s.heightMm });
      expect(levels(d).filter((x) => x.startsWith("red"))).toEqual([]);
      const out = specsForDoc(specs, d)[0]!;
      expect(artworkProblem({ metaStatus: "ok", pixelWidth: out.pxW, pixelHeight: out.pxH } as never, rule.size, rule, { strict: true }), `${w}×${h}`).toBeNull();
      // The photo as it was would be refused.
      if (w !== 4032 && h !== 4032) expect(artworkProblem({ metaStatus: "ok", pixelWidth: w, pixelHeight: h } as never, rule.size, rule, { strict: true })?.reason).toBe("proportions");
    }
    expect(ownFileZoneMatches(PAD, specs[0]!)).toBe(true);
  });

  it("a small photo by the puzzle's limits: a warning, then a stop", () => {
    expect(photoDpiNorm("mousepad", 300)).toBe(photoDpiNorm("puzzle", 300));
    expect(levels(own(2000, 1700))).toEqual([]);
    expect(levels(own(1000, 850))).toEqual(["yellow:photoDpi"]);
    expect(levels(own(480, 400))).toEqual(["red:photoDpi"]);
  });

  it("has the cushion's templates, no heart ones, and is drawn in one piece", () => {
    expect(studioTemplatesFor("mousepad").map((t) => t.id)).toEqual(studioTemplatesFor("pillow").map((t) => t.id));
    expect(puzzleGrid(240, 200, flatMockupSpec("mousepad", specs[0]!).pieces)).toEqual({ cols: 1, rows: 1 });
    expect(flatMockupSpec("puzzle", specs[0]!)).toBe(specs[0]);
    const d = addLayer(emptyStudioDoc("mousepad", initialSurfaceBases(specs)), "front", newImageLayer(initialSurfaceBases(specs)[0] as never, src(3000, 2500)));
    expect(d.kind).toBe("mousepad");
  });

  it("speaks of the pad, not of a puzzle", () => {
    const keys = ["format", "wide", "tall", "formatNote", "ownFile", "edgeNote", "onPuzzle", "printFile", "flatCaption", "approx", "alt"] as const;
    for (const l of SHOP_LANGS) {
      for (const k of keys) expect(studioFlatT("mousepad", l)(k), `${l} ${k}`).not.toMatch(/puzzle|пазл/i);
      expect(studioFlatT("puzzle", l)("alt")).toBe(studioPuzzleT(l)("alt"));
    }
    expect(studioFlatT("mousepad", "ru")("edgeNote", { mm: "2,5" })).toContain("2,5 мм");
  });
});
