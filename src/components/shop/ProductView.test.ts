import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));

import { mapShopCatalog, type CatalogItemRow } from "@/lib/storefront/catalogConfig";
import { PROD_STOCK_ITEMS } from "@/lib/storefront/catalogStockProd.fixture";
import type { ShopProduct } from "@/lib/storefront/types";
import { ProductView } from "./ProductView";
import { ShopLangProvider } from "./ShopLangProvider";

/** A product page with every balance at `stock`, the stock check on or off. */
function page(slug: string, stock: number, stockCheck: boolean): string {
  const rows: CatalogItemRow[] = PROD_STOCK_ITEMS.map((i) => ({
    id: i.itemId,
    sku: i.sku,
    isActive: true,
    imageUrl: i.image,
    galleryImages: [],
    attributes: i.attributes,
    variants: i.variants.map((v) => ({ id: v.id, sku: v.sku, isActive: v.isActive ?? true, options: v.options, sellPrice: v.sellPrice, secondSidePrice: v.secondSidePrice ?? null, priceTiers: null, sortOrder: v.sortOrder, label: v.label, stockQuantity: stock })),
  }));
  const product: ShopProduct = mapShopCatalog(rows, [], "ru", undefined, { stockCheck }).products.find((p) => p.slug === slug)!;
  return renderToStaticMarkup(createElement(ShopLangProvider, { lang: "ru" } as Parameters<typeof ShopLangProvider>[0], createElement(ProductView, { product, extras: { studioOn: true } })));
}

describe("product page: sold out or made to order, never both", () => {
  // The pillow and products that share the page.
  it.each(["perna-cu-fotografie", "termos-afisaj-temperatura", "medalie-dresel"])("%s", (slug) => {
    const soldOut = page(slug, 0, true);
    expect(soldOut).toContain("закончились");
    expect(soldOut).not.toMatch(/привезём под ваш заказ|Под заказ|Готово за/);
    const toOrder = page(slug, 0, false);
    expect(toOrder).toContain("привезём под ваш заказ");
    expect(toOrder).not.toContain("закончились");
    const inStock = page(slug, 10, true);
    expect(inStock).toContain("Готово за");
    expect(inStock).not.toMatch(/закончились|привезём под ваш заказ/);
  });
});
