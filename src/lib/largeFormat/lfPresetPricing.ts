/**
 * Size-preset pricing override for large-format roll lines.
 *
 * When the wizard picks a preset from the material's price list, the final
 * line price is the preset's unit price × quantity. This bypasses:
 *   - Material × linear meters sell-rate math
 *   - Ink markup merge (`mergeLfPricingWithInkSell`)
 *   - Minimum line uplift (`applyLfMinimumLineSellTotalMdl`)
 *
 * COGS (material + ink) still flows through normally so accounting / profit
 * is accurate; only the sell side is locked to the preset.
 */
import { roundMoneyMdl } from "./largeFormatLinePricing";
import type { LargeFormatCustomerType } from "./types";

export interface LfSizePresetPricingInput {
  /** Authoritative auto-computed pricing (material + ink merged), used as the base shape. */
  pricing: {
    calculatedLinearMeters: number;
    materialCost: number;
    materialSellPrice: number;
    printSellPrice: number;
    totalSellPrice: number;
    estimatedProfit: number;
  };
  /** Unit price (MDL integer) from the preset, for the relevant customer type. */
  presetPriceMdl: number;
  /** Copies / pieces of the preset on this line. */
  quantity: number;
  /** Optional ink COGS to subtract from profit (already included in `materialCost` aggregation upstream? — usually no). */
  inkCostMdl?: number;
}

/**
 * Replaces `materialSellPrice` / `printSellPrice` / `totalSellPrice` with
 * preset-driven values; recomputes `estimatedProfit = totalSellPrice − COGS`.
 *
 * Keeps `calculatedLinearMeters` and `materialCost` untouched.
 */
export function applyLfSizePresetOverride(
  input: LfSizePresetPricingInput,
): typeof input.pricing {
  const unitPrice = Math.max(0, Math.round(input.presetPriceMdl));
  const qty = Math.max(0, Math.round(input.quantity));
  const totalSellPrice = roundMoneyMdl(unitPrice * qty);

  /** All revenue collapses into materialSellPrice — printSellPrice stays 0 so ink markup is not double-counted. */
  const materialSellPrice = totalSellPrice;
  const printSellPrice = 0;
  const inkCogs = Math.max(0, Math.round(input.inkCostMdl ?? 0));
  const estimatedProfit = totalSellPrice - input.pricing.materialCost - inkCogs;

  return {
    calculatedLinearMeters: input.pricing.calculatedLinearMeters,
    materialCost: input.pricing.materialCost,
    materialSellPrice,
    printSellPrice,
    totalSellPrice,
    estimatedProfit,
  };
}

/** Helper: pick the correct preset price field by customer type. */
export function selectLfSizePresetPriceMdl(
  preset: { retailPriceMdl: number; dealerPriceMdl: number },
  customerType: LargeFormatCustomerType,
): number {
  return customerType === "dealer" ? preset.dealerPriceMdl : preset.retailPriceMdl;
}

/**
 * Typed sizes are compared to the price list within this tolerance (cm), so
 * «30,0 × 42» or a file measured at 29,98 cm still counts as the 30 × 42 preset.
 */
export const LF_SIZE_PRESET_MATCH_TOLERANCE_CM = 0.05;

/**
 * The active size preset of a material whose size equals the typed print size
 * (either orientation, within {@link LF_SIZE_PRESET_MATCH_TOLERANCE_CM}), or null.
 *
 * Rule «прайс главнее»: a custom size that is on the material's price list is
 * billed as that preset — the same size never costs two prices. With
 * `customerType`, a preset without a price for that tier (0) is not matched
 * (the line keeps its per-metre price). Same orientation wins over a turned
 * one; otherwise the list order (sort order) decides.
 */
export function findMatchingLfSizePreset<
  P extends { widthCm: number; heightCm: number; isActive?: boolean; retailPriceMdl?: number; dealerPriceMdl?: number },
>(
  presets: readonly P[],
  widthCm: number,
  heightCm: number,
  customerType?: LargeFormatCustomerType,
): P | null {
  if (!Number.isFinite(widthCm) || !Number.isFinite(heightCm) || widthCm <= 0 || heightCm <= 0) return null;
  const tol = LF_SIZE_PRESET_MATCH_TOLERANCE_CM + 1e-9;
  const near = (a: number, b: number): boolean => Math.abs(a - b) <= tol;
  let turned: P | null = null;
  for (const p of presets) {
    if (p.isActive === false) continue;
    if (customerType) {
      const price = customerType === "dealer" ? p.dealerPriceMdl : p.retailPriceMdl;
      if (!(typeof price === "number" && price > 0)) continue;
    }
    if (near(p.widthCm, widthCm) && near(p.heightCm, heightCm)) return p;
    if (!turned && near(p.widthCm, heightCm) && near(p.heightCm, widthCm)) turned = p;
  }
  return turned;
}

/**
 * Whether a wide-format line may be billed by a preset matched from its size:
 * one concrete roll / sheet material (family lines are billed on the group's
 * cheapest roll), no «Резка по контуру» (`lf_contour_cut_with_preset`) and no
 * roll-up / X-banner set (`lf_kit_with_preset`, the set has its own price).
 */
export function lfLineMayMatchSizePreset(line: {
  largeFormatMaterialId?: string | null;
  materialFamilyKey?: string | null;
  contourCut?: unknown;
  lfKit?: string | null;
}): boolean {
  return !!line.largeFormatMaterialId && !line.materialFamilyKey && !line.contourCut && !line.lfKit;
}
