import { describe, expect, it } from "vitest";
import { lineArtworkRule } from "@/lib/files/lineArtwork";
import { mugVariantToSnapshot } from "@/lib/mug/mugProductSnapshot";
import { notebookVariantToSnapshot } from "@/lib/notebook/notebookProductSnapshot";
import { penVariantToSnapshot } from "@/lib/pen/penProductSnapshot";
import { catalogLayoutCm, mapShopProduct, SHOP_PRODUCTS, type CatalogItemRow } from "./catalogConfig";

/**
 * The size anvi.md tells the buyer (refusal text, upload check) must be the
 * size the server checks the file against: the order snapshot built from the
 * same stock card. Before this, mugs showed the display 20 × 9 while the
 * server wanted 21 × 9,6.
 */
const KINDS = ["mug", "notebook", "pen"] as const;
type Kind = (typeof KINDS)[number];

/** Card attributes: empty (defaults), a card of its own size, string numbers as JSON may carry. */
const CARDS: Record<string, unknown>[] = [
  {},
  { printWidthCm: 19.5, printHeightCm: 8.2, printDpi: 300 },
  { printWidthCm: "5", printHeightCm: "0.6" },
  { printWidthCm: 12 },
];

function serverSize(kind: Kind, sku: string, attributes: unknown) {
  const item = { sku, nameRo: sku, nameRu: sku, nameEn: sku, imageUrl: null, attributes };
  const costs = { sellPrice: null, avgCost: null, purchaseCost: null };
  const rule =
    kind === "mug"
      ? lineArtworkRule({ productType: "mug", mugProductSnapshot: mugVariantToSnapshot({ id: "v", ...costs, item }) })
      : kind === "notebook"
        ? lineArtworkRule({ productType: "notebook", notebookProductSnapshot: notebookVariantToSnapshot({ id: "v", ...costs, item }) })
        : lineArtworkRule({ productType: "pen", penProductSnapshot: penVariantToSnapshot({ ...costs, dealerPrice: null, item }) });
  return rule?.size ?? null;
}

function row(sku: string, attributes: unknown): CatalogItemRow {
  return {
    id: `i-${sku}`,
    sku,
    isActive: true,
    imageUrl: null,
    galleryImages: [],
    attributes,
    variants: [{ id: `v-${sku}`, isActive: true, options: {}, sellPrice: 100, priceTiers: null, sortOrder: 0 }],
  };
}

describe("catalog layout size = server rule size", () => {
  const products = SHOP_PRODUCTS.filter(
    (p): p is Extract<(typeof SHOP_PRODUCTS)[number], { mode: "simple" }> & { kind: Kind } =>
      p.mode === "simple" && (KINDS as readonly string[]).includes(p.kind ?? ""),
  );

  it("covers every catalog mug, notebook and pen", () => {
    expect(new Set(products.map((p) => p.kind))).toEqual(new Set(KINDS));
  });

  for (const card of CARDS) {
    it(`agrees for every SKU, card ${JSON.stringify(card)}`, () => {
      for (const p of products) {
        const rows = new Map(p.options.map((o) => [o.sku, row(o.sku, card)]));
        const shop = mapShopProduct(p, rows, [], "ro");
        expect(shop?.mode, p.slug).toBe("simple");
        if (shop?.mode !== "simple") continue;
        for (const o of p.options) {
          const v = shop.variants.find((x) => x.id === `v-${o.sku}`);
          const want = serverSize(p.kind, o.sku, card);
          expect(want, `${p.slug} ${o.sku}`).not.toBeNull();
          expect(v?.layoutCm, `${p.slug} ${o.sku}`).toEqual(want);
          expect(catalogLayoutCm(p.kind, card)).toEqual(want);
        }
      }
    });
  }

  it("a white mug without its own card size asks for 21 × 9,6, not the display 20 × 9", () => {
    const mug = products.find((p) => p.kind === "mug")!;
    const shop = mapShopProduct(mug, new Map(mug.options.map((o) => [o.sku, row(o.sku, {})])), [], "ro");
    if (shop?.mode !== "simple") throw new Error("not simple");
    expect(shop.variants[0]!.layoutCm).toEqual({ widthCm: 21, heightCm: 9.6 });
    expect(shop.printAreaCm).toEqual({ widthCm: 20, heightCm: 9 });
  });

  it("other kinds carry no layout size", () => {
    expect(catalogLayoutCm("uvItem", { printWidthCm: 17, printHeightCm: 2.5 })).toBeNull();
    expect(catalogLayoutCm(undefined, {})).toBeNull();
  });
});
