/**
 * The shape of a puzzle card by its SKU. Shapes are kept in one place, the
 * storefront formats (`SHOP_STOCK_PRODUCTS`, «Сердце 24 × 20 см» = the heart);
 * the order line freezes only the SKU, so the board and the order form look
 * the shape up here. Pure.
 */

import { SHOP_STOCK_PRODUCTS } from "@/lib/storefront/catalogStock";
import type { PuzzleShape } from "./puzzleShape";

const SHAPE_BY_SKU: ReadonlyMap<string, PuzzleShape> = new Map(
  SHOP_STOCK_PRODUCTS.flatMap((product) =>
    product.options.flatMap((opt) => {
      const shape = opt.puzzle?.shape;
      if (!shape) return [];
      // An option names its item; the order line keeps the variant's SKU (the same for one-variant cards).
      return [...new Set([opt.sku, opt.variantSku].filter((s): s is string => !!s))].map((sku) => [sku.toUpperCase(), shape] as const);
    }),
  ),
);

/** «PUZZLE-HEART-24X20» → "heart"; a rectangular puzzle (or an unknown SKU) → null. */
export function puzzleShapeOfSku(sku: string | null | undefined): PuzzleShape | null {
  return sku ? (SHAPE_BY_SKU.get(sku.trim().toUpperCase()) ?? null) : null;
}
