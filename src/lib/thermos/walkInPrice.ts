import { cappedTierTotal, tierPriceForQuantity } from "@/lib/dtf/garmentPriceTiers";
import type { ShopVariant } from "@/lib/storefront/types";

/** Price of a run as the order will have it (the item's run-size prices, if any); null without a price on the card. */
export function walkInThermosPrice(variant: Pick<ShopVariant, "price" | "tiers">, quantity: number): { unitPrice: number; total: number } | null {
  if (variant.price == null) return null;
  const tiers = variant.tiers?.length ? variant.tiers.map((t) => ({ minQty: t.minQty, priceMdl: t.price })) : [{ minQty: 1, priceMdl: variant.price }];
  const unitPrice: number = tierPriceForQuantity(tiers, quantity)?.priceMdl ?? variant.price;
  return { unitPrice, total: cappedTierTotal(tiers, quantity, unitPrice) };
}
