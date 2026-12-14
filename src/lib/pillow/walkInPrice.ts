import { tierPriceForQuantity } from "@/lib/dtf/garmentPriceTiers";
import type { ShopVariant } from "@/lib/storefront/types";

/**
 * Retail price of a run as the order will have it: the cover's price at this
 * quantity plus the second side (`sublimationStockLinePrice`). Null without a
 * price on the card. Shown only; the server prices the order itself.
 */
export function walkInPillowPrice(variant: Pick<ShopVariant, "price" | "tiers" | "secondSidePrice">, quantity: number, sides: 1 | 2 = 1): { unitPrice: number; total: number } | null {
  if (variant.price == null || (sides === 2 && variant.secondSidePrice == null)) return null;
  const tiers = (variant.tiers ?? []).map((t) => ({ minQty: t.minQty, priceMdl: t.price }));
  const base: number = tierPriceForQuantity(tiers, quantity)?.priceMdl ?? variant.price;
  const unitPrice: number = Math.round((base + (sides === 2 ? (variant.secondSidePrice ?? 0) : 0)) * 100) / 100;
  return { unitPrice, total: Math.round(unitPrice * quantity * 100) / 100 };
}
