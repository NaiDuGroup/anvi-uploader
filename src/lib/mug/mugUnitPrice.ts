import {
  parseGarmentPriceTiers,
  tierPriceForQuantity,
  type GarmentPriceTier,
} from "@/lib/dtf/garmentPriceTiers";
import { formatAmountMdl } from "@/lib/money";

/**
 * Price per mug for a line of `quantity` pieces. Client-safe.
 *
 * A mug with run-size prices (`StockVariant.priceTiers`, e.g. the 180 ml mug:
 * 1 → 120, 2 → 90, 10 → 70) is priced by the tier the line quantity reaches.
 * Dealers pay the variant's `dealerPrice` when it is lower than that tier
 * (as `sublimationLineCalc` does), else the tier price.
 *
 * A mug without tiers keeps the old rule exactly: retail `sellPrice`; dealers
 * `dealerPrice`, or — where the caller always did so (`dealerFallback:
 * "retail"`) — the retail price when no dealer price is set.
 */

export type MugPriceInput = {
  sellPrice: number | null;
  dealerPrice: number | null;
  /** Raw `StockVariant.priceTiers` (Json) or already parsed tiers. */
  priceTiers?: unknown;
};

export type MugCustomer = "retail" | "dealer";

/** Run-size prices of a mug variant (priced tiers only, sorted); [] = no tiers. */
export function mugPriceTiers(raw: unknown): GarmentPriceTier[] {
  return parseGarmentPriceTiers(raw).filter((t) => t.priceMdl > 0);
}

function finiteOrNull(n: number | null | undefined): number | null {
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

export function mugUnitPriceMdl(
  prices: MugPriceInput,
  quantity: number,
  customer: MugCustomer,
  opts: { dealerFallback?: "retail" | "none" } = {},
): number | null {
  const sell = finiteOrNull(prices.sellPrice);
  const dealer = finiteOrNull(prices.dealerPrice);
  const tier = tierPriceForQuantity(mugPriceTiers(prices.priceTiers), Math.max(1, Math.floor(quantity) || 1));
  if (!tier) {
    if (customer === "dealer") {
      return dealer ?? (opts.dealerFallback === "retail" ? sell : null);
    }
    return sell;
  }
  if (customer === "dealer" && dealer != null && dealer < tier.priceMdl) return dealer;
  return tier.priceMdl;
}

/**
 * Tiers as a given customer sees them: dealers get each step capped by their
 * dealer price, and steps that end up at the same price are merged. [] for a
 * mug without tiers.
 */
export function mugViewerPriceTiers(prices: MugPriceInput, customer: MugCustomer): GarmentPriceTier[] {
  const tiers = mugPriceTiers(prices.priceTiers);
  const dealer = finiteOrNull(prices.dealerPrice);
  const out: GarmentPriceTier[] = [];
  for (const t of tiers) {
    const priceMdl = customer === "dealer" && dealer != null && dealer < t.priceMdl ? dealer : t.priceMdl;
    if (out.length && out[out.length - 1]!.priceMdl === priceMdl) continue;
    out.push({ minQty: t.minQty, priceMdl });
  }
  return out;
}

const FROM_WORD: Record<string, string> = { ru: "от", ro: "de la", en: "from" };

/**
 * Picker / row price: «от 70 MDL» for a mug whose tiers go below the single
 * piece price, else the single price (`sellPrice` as the API sent it).
 */
export function mugPickerPriceLabel(
  p: { sellPrice?: number | null; priceTiers?: readonly GarmentPriceTier[] | null },
  currency: string,
  locale: string,
): string | null {
  const tiers = p.priceTiers ?? [];
  if (tiers.length > 1) {
    const min = Math.min(...tiers.map((t) => t.priceMdl));
    return `${FROM_WORD[locale] ?? FROM_WORD.ru} ${formatAmountMdl(min, currency)}`;
  }
  const single = tiers[0]?.priceMdl ?? p.sellPrice;
  return single != null ? formatAmountMdl(single, currency) : null;
}

/** «1 шт — 120 · от 2 — 90 · от 10 — 70» for the product window / tooltip. */
export function mugTierListLabel(
  tiers: readonly GarmentPriceTier[] | null | undefined,
  currency: string,
  locale: string,
): string | null {
  if (!tiers || tiers.length < 2) return null;
  const from = FROM_WORD[locale] ?? FROM_WORD.ru;
  return tiers.map((t) => `${from} ${t.minQty} — ${formatAmountMdl(t.priceMdl, currency)}`).join(" · ");
}
