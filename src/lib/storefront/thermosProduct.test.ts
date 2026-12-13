import { describe, expect, it } from "vitest";
import { parseUvSettingsJson } from "@/lib/printMethods/uvSettings";
import { parsePublicQuoteLine } from "@/lib/publicQuote/publicQuoteSchema";
import { shopUvItemZoneError, withCardPrintNorms } from "@/lib/shop/uvItemZones";
import { studioQuoteLine, studioUvItem } from "@/lib/studio/productLine";
import { buildUvLineData } from "@/lib/uv/buildUvLineData";
import { uvStockItemsFromStockItem } from "@/lib/uv/stockItems";
import { ZERO_UV_INK_COSTS } from "@/lib/uv/uvLineCalc";
import { uvLineInputSchema } from "@/lib/uv/uvLineInput";
import { allShopSkus, mapShopCatalog, optionVariant, SHOP_PRODUCTS, type CatalogItemRow } from "./catalogConfig";
import { PROD_STOCK_ITEMS } from "./catalogStockProd.fixture";
import { productStudioKind } from "./design";
import { shopT } from "./i18n";
import { buildLineLabels, describeQuoteLine } from "./lineLabels";
import { simpleQuoteLine } from "./quoteLine";
import type { ShopProduct, ShopQuoteLine } from "./types";

/** One product, four colours: one item of its own (white) + three variants of a second item, whose fourth variant is hidden. */

const SLUG = "termos-afisaj-temperatura";
const SIZE = { printWidthCm: 17, printHeightCm: 2.5 };

function rows(change: (r: CatalogItemRow) => CatalogItemRow = (r) => r): CatalogItemRow[] {
  return PROD_STOCK_ITEMS.map((i) =>
    change({
      id: i.itemId,
      sku: i.sku,
      isActive: true,
      imageUrl: i.image,
      galleryImages: i.sku === "VR-TERMOS-TEMP" ? ["catalog/stock/vr-front.webp"] : i.sku === "LP-TERMOS-500" ? ["catalog/stock/smart-family.webp"] : [],
      attributes: i.attributes,
      variants: i.variants.map((v) => ({ id: v.id, sku: v.sku, imageUrl: v.image ?? null, isActive: v.isActive ?? true, options: v.options, sellPrice: v.sellPrice, priceTiers: null, sortOrder: v.sortOrder, label: v.label, stockQuantity: v.stock })),
    }),
  );
}
const product = (list = rows(), opts = {}): ShopProduct | undefined => mapShopCatalog(list, [], "ro", undefined, opts).products.find((p) => p.slug === SLUG);
const editVariant = (sku: string, patch: Partial<CatalogItemRow["variants"][number]>) =>
  rows((r) => ({ ...r, variants: r.variants.map((v) => (v.sku === sku ? { ...v, ...patch } : v)) }));
const uvLine = (l: ShopQuoteLine) => {
  if (l.kind !== "uv" || l.source !== "stock") throw new Error("not a stock UV line");
  return l;
};

describe("options that are variants of one stock item", () => {
  it("sells each colour as its own variant: id, price, photo and balance", () => {
    const p = product(undefined, { stockCheck: true })!;
    expect(p.variants.map((v) => v.label)).toEqual(["Alb", "Roșu", "Auriu", "Negru"]);
    expect(new Set(p.variants.map((v) => v.id)).size).toBe(4);
    const sku = (id: string) => PROD_STOCK_ITEMS.flatMap((i) => i.variants).find((v) => v.id === id)!.sku;
    expect(p.variants.map((v) => sku(v.id))).toEqual(["VR-TERMOS-TEMP-WHITE", "LP-TERMOS-500-RED", "LP-TERMOS-500-GOLD", "LP-TERMOS-500-BLACK"]);
    expect(p.variants.map((v) => [v.price, v.stock])).toEqual([[220, 10], [220, 10], [220, 10], [220, 10]]);
    expect(p).toMatchObject({ fromPrice: 220, category: "termosuri", simpleKind: "uvItem", printAreaCm: { widthCm: 17, heightCm: 2.5 }, madeToOrder: false });
    expect(productStudioKind(p)).toBe("thermos");
  });

  it("reads price and balance of the picked variant only", () => {
    const p = product(
      rows((r) => ({ ...r, variants: r.variants.map((v) => (v.sku === "LP-TERMOS-500-GOLD" ? { ...v, sellPrice: 250, stockQuantity: 0 } : v)) })),
      { stockCheck: true },
    )!;
    expect(p.variants.map((v) => v.price)).toEqual([220, 220, 250, 220]);
    expect(p.variants.map((v) => v.stock)).toEqual([10, 10, 0, 10]);
    expect(p.variants.map((v) => v.madeToOrder === true)).toEqual([false, false, true, false]);
  });

  it("shows only the colour's own photo; an item on sale in one colour keeps its gallery", () => {
    const p = product()!;
    const names = (i: number) => p.variants[i]!.images.map((u) => decodeURIComponent(u).match(/([^/]+\.webp)/)![1]);
    expect(names(0)).toEqual(["vr-termos-temp.webp", "vr-front.webp"]);
    expect([names(1), names(2), names(3)]).toEqual([["smart-red.webp"], ["smart-gold.webp"], ["smart-black.webp"]]);
    // A colour without a photo of its own falls back to the item's.
    const bare = product(editVariant("LP-TERMOS-500-RED", { imageUrl: null }))!;
    expect(bare.variants[1]!.images.length).toBe(2);
  });

  it("never offers the hidden colourless variant, even for a colour that went missing", () => {
    const hidden = PROD_STOCK_ITEMS.flatMap((i) => i.variants).find((v) => v.sku === "LP-TERMOS-500")!;
    expect(hidden.isActive).toBe(false);
    expect(product()!.variants.map((v) => v.id)).not.toContain(hidden.id);
    // Red hidden: three colours left, nothing takes its place.
    expect(product(editVariant("LP-TERMOS-500-RED", { isActive: false }))!.variants.map((v) => v.label)).toEqual(["Alb", "Auriu", "Negru"]);
    // The colourless one shown again by mistake: still not an option of the shop.
    expect(product(editVariant("LP-TERMOS-500", { isActive: true }))!.variants.map((v) => v.id)).not.toContain(hidden.id);
    const none = product(rows((r) => (r.sku === "LP-TERMOS-500" || r.sku === "VR-TERMOS-TEMP" ? { ...r, isActive: false } : r)));
    expect(none).toBeUndefined();
  });

  it("other products still sell the first active variant of their item", () => {
    const v = (id: string, sortOrder: number, isActive = true) => ({ id, sku: id, isActive, options: {}, sellPrice: 1, priceTiers: null, sortOrder });
    const item = { variants: [v("b", 2), v("a", 1), v("hidden", 0, false)] };
    expect(optionVariant(item, {})?.id).toBe("a");
    expect(optionVariant(item, { variantSku: "b" })?.id).toBe("b");
    expect(optionVariant(item, { variantSku: "hidden" })).toBeNull();
    expect(optionVariant(item, { variantSku: "gone" })).toBeNull();
    const named = SHOP_PRODUCTS.filter((p) => p.options.some((o) => o.variantSku)).map((p) => p.slug);
    expect(named).toEqual([SLUG]);
  });

  it("loads the shared item once", () => {
    expect(allShopSkus().filter((s) => /TERMOS/.test(s))).toEqual(["VR-TERMOS-TEMP", "LP-TERMOS-500"]);
  });

  it("names the colour on the cart and order line in every language", () => {
    for (const [lang, name, red] of [["ro", "Termos cu afișaj de temperatură", "Roșu"], ["ru", "Термос с дисплеем температуры", "Красный"], ["en", "Thermos with temperature display", "Red"]] as const) {
      const p = mapShopCatalog(rows(), [], lang).products.find((x) => x.slug === SLUG)!;
      const text = describeQuoteLine(simpleQuoteLine("uvItem", p.variants[1]!, 2), buildLineLabels([p]), shopT(lang))!;
      expect(text.title).toBe(name);
      expect(text.optionsText).toContain(red);
    }
  });
});

describe("thermos texts", () => {
  it("state only what is known and name no supplier", () => {
    const c = SHOP_PRODUCTS.find((p) => p.slug === SLUG)!;
    for (const l of ["ro", "ru", "en"] as const) {
      const all = [c.name[l], c.subtitle[l], c.description[l]].join(" ");
      expect(all).not.toMatch(/smart|lunprim|valridi/i);
      // Not known: tea infuser, hours of heat, steel grade. Not true here: the bottles' one-side print.
      expect(all).not.toMatch(/infuz|sit[ăa] |ситечк|завар|infus|304|316|inox|нержав|steel|\b\d+ ?(ore|час|hours)|o parte|одной сторон|one side/i);
      expect(all).toMatch(/500/);
      expect(all).toMatch(/2[.,]5/);
    }
  });
});

describe("thermos print size: the card's, nothing else", () => {
  const p = product()!;
  const attrs = { ...SIZE, printSizeEditable: true };
  const item = { sku: "LP-TERMOS-500", attributes: attrs };
  const SETTINGS = parseUvSettingsJson({ retailPricePerSqmMdl: 600, minimumZonePriceRetailMdl: 15, minimumLineTotalMdl: 100 });

  it("sends 17 × 2.5 from the product page and the Studio, white × 1, 220 each in every colour", () => {
    for (const v of p.variants) {
      for (const line of [simpleQuoteLine("uvItem", v, 2), studioQuoteLine("thermos", p, v, 2)]) {
        expect(uvLine(line)).toEqual({
          kind: "uv",
          source: "stock",
          variantId: v.id,
          quantity: 2,
          zones: [{ id: "main", placement: "front", widthCm: 17, heightCm: 2.5, whiteLayers: 1, varnish: false, primer: false }],
        });
        expect(parsePublicQuoteLine(line).ok).toBe(true);
        expect(shopUvItemZoneError(uvLine(line), item)).toBeNull();
        const prod = PROD_STOCK_ITEMS.find((i) => i.variants.some((x) => x.id === v.id))!;
        const engine = uvStockItemsFromStockItem({
          id: prod.itemId, sku: prod.sku, nameRo: "T", nameRu: "T", nameEn: "T", sortOrder: 0, isActive: true, printMethods: [], attributes: prod.attributes,
          category: { code: "thermoses", nameRo: "T", nameRu: "T", nameEn: "T", sortOrder: 0, isActive: true, printMethods: ["uv"] },
          variants: prod.variants.map((x) => ({ id: x.id, sku: x.sku!, label: x.label, options: x.options, sortOrder: x.sortOrder, isActive: x.isActive ?? true, stockQuantity: x.stock, avgCost: null, purchaseCost: null, sellPrice: x.sellPrice, priceTiers: null })),
        });
        // The wizard still gets a size it may change.
        expect(engine.every((e) => e.printArea === null && e.printSizeEditable === true)).toBe(true);
        const data = buildUvLineData(uvLineInputSchema.parse({ source: "stock", variantId: v.id, quantity: 2, zones: uvLine(line).zones }), "retail", {
          item: engine.find((e) => e.id === v.id)!,
          settings: SETTINGS,
          inkCosts: ZERO_UV_INK_COSTS,
        });
        expect(data.pricing.totalSellPriceMdl).toBe(440);
        expect(data.zones[0]).toMatchObject({ widthCm: 17, heightCm: 2.5, whiteLayers: 1, includedInItem: true });
      }
    }
  });

  it("follows the card when the owner changes it there", () => {
    const wider = product(rows((r) => (r.sku === "LP-TERMOS-500" ? { ...r, attributes: { ...attrs, printWidthCm: 18, printHeightCm: 3 } } : r)))!;
    expect(uvLine(simpleQuoteLine("uvItem", wider.variants[1]!, 1)).zones[0]).toMatchObject({ widthCm: 18, heightCm: 3 });
    expect(shopUvItemZoneError(uvLine(simpleQuoteLine("uvItem", wider.variants[1]!, 1)), { sku: "LP-TERMOS-500", attributes: { ...attrs, printWidthCm: 18, printHeightCm: 3 } })).toBeNull();
  });

  it("refuses any other size, side or extra zone from the shop", () => {
    const zone = (widthCm?: number, heightCm?: number, placement: "front" | "back" = "front", id = "main") => ({ id, placement, widthCm, heightCm, whiteLayers: 1, varnish: false, primer: false });
    const check = (...zones: ReturnType<typeof zone>[]) => shopUvItemZoneError({ source: "stock", zones }, item);
    expect(check(zone(17, 2.5))).toBeNull();
    for (const [w, h] of [[20, 18], [17, 18], [17, 2.6], [2.5, 17], [16.9, 2.5], [1, 1], [undefined, undefined]] as const) expect(check(zone(w, h)), `${w}×${h}`).toBe("uv_zone_size_mismatch");
    expect(check(zone(17, 2.5, "back"))).toBe("uv_zone_side_unavailable");
    expect(check(zone(17, 2.5), zone(17, 10, "front", "second"))).toBe("uv_zone_side_unavailable");
    // Any other item with a changeable size, even one the shop does not list yet.
    expect(shopUvItemZoneError({ source: "stock", zones: [zone(50, 50)] }, { sku: "NEXT-THERMOS", attributes: attrs })).toBe("uv_zone_size_mismatch");
    expect(shopUvItemZoneError({ source: "stock", zones: [zone(17, 2.5)] }, { sku: "NEXT-THERMOS", attributes: attrs })).toBeNull();
  });

  it("prints the way the card says now, whatever the cart holds, for every UV item of the shop", () => {
    const ID = "7e000000-0000-4000-8000-000000000021";
    const line = (extra: object, technique?: "direct" | "transfer") => ({ kind: "uv", source: "stock" as const, variantId: ID, quantity: 2, ...(technique ? { technique } : {}), zones: [{ id: "main", placement: "front" as const, widthCm: 17, heightCm: 2.5, whiteLayers: 1, varnish: false, primer: false, ...extra }] });
    const sent = [line({}), line({}, "direct"), line({}, "transfer"), ...[{ whiteLayers: 5 }, { whiteLayers: 0 }, { varnish: true }, { primer: true }].map((x) => line(x))];
    const on = (raw: unknown, row: { sku: string; attributes: unknown }) => withCardPrintNorms(raw, new Map([[ID, row]]));
    for (const raw of sent) {
      expect(on(raw, item)).toEqual(line({}));
      // The card changed after the cart was filled: the new way.
      expect(on(raw, { sku: "LP-TERMOS-500", attributes: { ...SIZE, uvWhiteLayers: 3, uvVarnish: true, uvPrimer: true } })).toEqual(line({ whiteLayers: 3, varnish: true, primer: true }));
      expect(on(raw, { sku: "LP-TERMOS-500", attributes: { ...SIZE, uvDtf: true } })).toEqual(line({ whiteLayers: 2 }, "transfer"));
      // Not a shop product, an unknown variant: left as sent.
      expect(on(raw, { sku: "OTHER", attributes: {} })).toBe(raw);
      expect(withCardPrintNorms(raw, new Map())).toBe(raw);
    }
    // The size and the sides are checked as before.
    expect(shopUvItemZoneError(uvLine(on(line({ widthCm: 20 }), item) as ShopQuoteLine), item)).toBe("uv_zone_size_mismatch");
    // What the shop itself sends passes for every UV product, whatever its card says.
    for (const lang of ["ro"] as const) {
      const all = mapShopCatalog(rows(), [], lang).products.filter((x) => x.simpleKind === "uvItem");
      expect(all.length).toBeGreaterThan(20);
      for (const x of all) for (const v of x.variants) {
        const prod = PROD_STOCK_ITEMS.find((i) => i.variants.some((y) => y.id === v.id))!;
        const own = simpleQuoteLine("uvItem", v, 1);
        const row = { sku: prod.sku, attributes: prod.attributes };
        expect(shopUvItemZoneError(uvLine(own), row), prod.sku).toBeNull();
        expect(withCardPrintNorms(own, new Map([[v.id, row]])), prod.sku).toEqual(own);
      }
    }
  });

  it("gives the Studio the colour, the gold paint and the size", () => {
    expect(p.variants.map((v) => studioUvItem("thermos", p, v, null))).toMatchObject([
      { bodyColorHex: "#ffffff", metallic: false, printWidthCm: 17, printHeightCm: 2.5, printDpi: 300 },
      { bodyColorHex: "#b3161b", metallic: false },
      { bodyColorHex: "#b8985a", metallic: true },
      { bodyColorHex: "#1b1b1f", metallic: false },
    ]);
  });
});
