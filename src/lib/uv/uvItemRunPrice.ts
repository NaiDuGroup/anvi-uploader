import { cappedTierTotal, parseGarmentPriceTiers, tierPriceForQuantity, type GarmentPriceTier } from "@/lib/dtf/garmentPriceTiers";
import { round2 } from "@/lib/money";
import { penLineTotalMdl } from "@/lib/pen/penLineTotal";

/**
 * Price of a UV stock item (print included) for a run: the run-size tier at
 * the quantity, for dealers the dealer price when it is lower. `capped`
 * (pens, at the tier price): a bigger package is never cheaper — the total is
 * capped by every higher tier at its minimum quantity (4 pens cost 300 like 5
 * at 60) and the unit is that total / quantity. Null without a price.
 * Pure: the UV engine (`buildUvLineData`: wizard, shop, dealer orders) and the
 * walk-in orders use this one rule.
 */
export interface UvItemRunPrice {
  unitMdl: number;
  /** The capped total, only when the cap changed it. */
  cappedTotalMdl?: number;
  tierMinQty: number;
  source: "tier" | "dealer";
}

export function uvItemRunPrice(tiers: readonly GarmentPriceTier[], dealerPriceMdl: number | null, quantity: number, customer: "retail" | "dealer", capped: boolean): UvItemRunPrice | null {
  const tier = tierPriceForQuantity(tiers, quantity);
  if (!tier) return null;
  if (customer === "dealer" && dealerPriceMdl != null && dealerPriceMdl < tier.priceMdl) return { unitMdl: dealerPriceMdl, tierMinQty: tier.minQty, source: "dealer" };
  const total: number = capped && quantity > 0 ? cappedTierTotal(tiers, quantity, tier.priceMdl) : Infinity;
  if (total < round2(quantity * tier.priceMdl)) return { unitMdl: round2(total / quantity), cappedTotalMdl: total, tierMinQty: tier.minQty, source: "tier" };
  return { unitMdl: tier.priceMdl, tierMinQty: tier.minQty, source: "tier" };
}

/**
 * Total of a notebook / pen of a walk-in order whose card has run-size prices,
 * as the order wizard counts the line (pens in whole lei). Null when the card
 * has no such prices: the one price per piece stays as it was.
 */
export function designerRunTotalMdl(kind: "notebook" | "pen", card: { priceTiers: unknown; dealerPrice: number | null }, quantity: number, customer: "retail" | "dealer"): { unitPrice: number; total: number } | null {
  const tiers: GarmentPriceTier[] = parseGarmentPriceTiers(card.priceTiers);
  if (tiers.length === 0) return null;
  const price = uvItemRunPrice(tiers, card.dealerPrice, quantity, customer, kind === "pen");
  if (!price) return null;
  const unitPrice: number = round2(price.unitMdl);
  return { unitPrice, total: kind === "pen" ? penLineTotalMdl(unitPrice, quantity) : round2(unitPrice * quantity) };
}
