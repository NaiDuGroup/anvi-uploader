import { round2 } from "@/lib/money";
import type { UvLineData } from "@/lib/uv/types";

/**
 * Price of the back cover of a notebook («Печать с двух сторон»): a fixed
 * surcharge per piece from the stock card — `StockVariant.secondSidePrice`
 * (retail) and `secondSideDealerPrice` (dealers), the same fields a pillow
 * uses for its second side. Pure: the order wizard and the server run it.
 */
export interface NotebookSecondSidePrices {
  /** Retail surcharge per piece; null / absent = the variant does not offer the back cover. */
  secondSidePriceMdl?: number | null;
  /** Dealer surcharge per piece; null / absent = the studio prices a dealer's two-sided line. */
  secondSideDealerPriceMdl?: number | null;
}

export type NotebookCustomerType = "retail" | "dealer";

/** The variant offers print on the back cover (its card has a retail second-side price). */
export function notebookOffersSecondSide(item: NotebookSecondSidePrices | null | undefined): boolean {
  return item?.secondSidePriceMdl != null && Number.isFinite(item.secondSidePriceMdl) && item.secondSidePriceMdl >= 0;
}

/**
 * Surcharge per piece for the back cover; null = not priced: the variant does
 * not offer it, or a dealer line while the card has no dealer price (as a
 * pillow: the studio prices it). A dealer never pays more than retail.
 */
export function notebookSecondSideUnitMdl(
  item: NotebookSecondSidePrices | null | undefined,
  customerType: NotebookCustomerType,
): number | null {
  if (!item || !notebookOffersSecondSide(item)) return null;
  const retail: number = item.secondSidePriceMdl!;
  if (customerType !== "dealer") return round2(retail);
  const dealer = item.secondSideDealerPriceMdl;
  if (dealer == null || !Number.isFinite(dealer) || dealer < 0) return null;
  return round2(Math.min(dealer, retail));
}

/**
 * Price per notebook: the item price with its front print (`baseUnitMdl`),
 * plus the back cover on a two-sided line. Null = not priced (no base price,
 * or the back cover has no price for this customer).
 */
export function notebookUnitPriceMdl(
  baseUnitMdl: number | null,
  item: NotebookSecondSidePrices | null | undefined,
  customerType: NotebookCustomerType,
  twoSided: boolean,
): number | null {
  if (baseUnitMdl == null || !Number.isFinite(baseUnitMdl)) return null;
  if (!twoSided) return round2(baseUnitMdl);
  const back: number | null = notebookSecondSideUnitMdl(item, customerType);
  return back == null ? null : round2(baseUnitMdl + back);
}

/**
 * Line total of a notebook line: the staff «ручная цена» per piece wins (it
 * already covers both covers), else the unit price above × quantity. Null =
 * not priced.
 */
export function notebookLineTotalMdl(params: {
  baseUnitMdl: number | null;
  manualUnitMdl?: number | null;
  item: NotebookSecondSidePrices | null | undefined;
  customerType: NotebookCustomerType;
  twoSided: boolean;
  quantity: number;
}): number | null {
  const qty: number = Math.max(0, params.quantity);
  if (params.manualUnitMdl != null && Number.isFinite(params.manualUnitMdl)) return round2(params.manualUnitMdl * qty);
  const unit: number | null = notebookUnitPriceMdl(params.baseUnitMdl, params.item, params.customerType, params.twoSided);
  return unit == null ? null : round2(unit * qty);
}

/**
 * The UV quote of a notebook (item + front print, `buildUvLineData`) with the
 * back cover added: the surcharge in the item price, and a second print of
 * the same area and norms in the ink use and costs. A back cover without a
 * price marks the line `priceNotSet` (the studio prices it).
 */
export function withNotebookSecondSide(
  data: UvLineData,
  item: NotebookSecondSidePrices | null | undefined,
  customerType: NotebookCustomerType,
): UvLineData {
  const qty: number = data.quantity;
  const main = data.zones[0];
  const zones = main
    ? [...data.zones, { ...main, id: "back", placement: "back" as const, placementLabel: null }]
    : data.zones;
  const c = data.consumption;
  const consumption = {
    ...c,
    areaSqmPerPiece: c.areaSqmPerPiece * 2,
    cmykMl: c.cmykMl * 2,
    whiteMl: c.whiteMl * 2,
    varnishMl: c.varnishMl * 2,
    ...(c.primerMl != null ? { primerMl: c.primerMl * 2 } : {}),
  };
  const k = data.costs;
  const printCost: number = k.cmykInkCostMdl + k.whiteInkCostMdl + k.varnishCostMdl + (k.primerCostMdl ?? 0);
  const costs = {
    ...k,
    cmykInkCostMdl: round2(k.cmykInkCostMdl * 2),
    whiteInkCostMdl: round2(k.whiteInkCostMdl * 2),
    varnishCostMdl: round2(k.varnishCostMdl * 2),
    ...(k.primerCostMdl != null ? { primerCostMdl: round2(k.primerCostMdl * 2) } : {}),
    totalCostMdl: round2(k.totalCostMdl + printCost),
  };
  const back: number | null = notebookSecondSideUnitMdl(item, customerType);
  const pricing =
    back == null
      ? { ...data.pricing, priceNotSet: true }
      : {
          ...data.pricing,
          unitItemPriceMdl: round2(data.pricing.unitItemPriceMdl + back),
          itemSellTotalMdl: round2(data.pricing.itemSellTotalMdl + back * qty),
          totalSellPriceMdl: round2(data.pricing.totalSellPriceMdl + back * qty),
        };
  return {
    ...data,
    zones,
    consumption,
    costs,
    pricing,
    estimatedProfitMdl: round2(pricing.totalSellPriceMdl - costs.totalCostMdl),
  };
}
