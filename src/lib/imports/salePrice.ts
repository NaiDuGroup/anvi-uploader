/**
 * Sale prices suggested from the landed cost of imported goods (owner's rule
 * since the Gor Factory imports): retail = cost × 4, dealer = cost × 2.5,
 * rounded up to whole lei like the prices on «Склад → Цены».
 *
 * Pure — the import page and the server share it.
 */

export const IMPORT_RETAIL_MULTIPLIER = 4;
export const IMPORT_DEALER_MULTIPLIER = 2.5;

export interface SuggestedSalePrices {
  retail: number;
  dealer: number;
}

/** Whole lei, rounded up (8.33 × 4 = 33.32 → 34); at least 1 lei. */
export function roundSalePrice(n: number): number {
  // 1e-6 keeps 25.0000001 (float noise) at 25.
  return Math.max(1, Math.ceil(n - 1e-6));
}

/** Suggested prices for one piece; null when the cost is unknown or not positive. */
export function suggestSalePrices(unitCostMdl: number | null | undefined): SuggestedSalePrices | null {
  if (unitCostMdl == null || !Number.isFinite(unitCostMdl) || unitCostMdl <= 0) return null;
  return {
    retail: roundSalePrice(unitCostMdl * IMPORT_RETAIL_MULTIPLIER),
    dealer: roundSalePrice(unitCostMdl * IMPORT_DEALER_MULTIPLIER),
  };
}

/**
 * Average cost of a variant once this import's pieces are on the shelf
 * (quantity-weighted); the current average when the import is already posted.
 */
export function averageCostAfterImport(p: {
  posted: boolean;
  stockQuantity: number;
  currentUnitCostMdl: number | null;
  importQuantity: number;
  importUnitCostMdl: number | null;
}): number | null {
  if (p.posted) return p.currentUnitCostMdl ?? p.importUnitCostMdl;
  if (p.importUnitCostMdl == null) return p.currentUnitCostMdl;
  const onShelf: number = Math.max(0, p.stockQuantity);
  if (p.currentUnitCostMdl == null || onShelf === 0) return p.importUnitCostMdl;
  const total: number = onShelf + p.importQuantity;
  if (!(total > 0)) return p.importUnitCostMdl;
  return (onShelf * p.currentUnitCostMdl + p.importQuantity * p.importUnitCostMdl) / total;
}

/** A current price below the suggested one (the row is highlighted). */
export function priceBelowSuggested(
  current: { sellPrice: number | null; dealerPrice: number | null; hasPriceTiers: boolean },
  suggested: SuggestedSalePrices,
): boolean {
  const retailLow: boolean = !current.hasPriceTiers && current.sellPrice != null && current.sellPrice < suggested.retail;
  const dealerLow: boolean = current.dealerPrice != null && current.dealerPrice < suggested.dealer;
  return retailLow || dealerLow;
}
