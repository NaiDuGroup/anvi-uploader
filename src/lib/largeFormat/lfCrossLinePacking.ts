/**
 * Cross-line packing for material-family orders.
 *
 * When multiple lines in one order share the same material family (e.g. ORACAL
 * MATT), pack them together on one billing roll instead of billing each line
 * independently — even if the lines have different print dimensions. This
 * eliminates overpayment from separate roll allocations and matches workshop
 * reality where all same-family positions are printed on one physical roll.
 *
 * Example: Two ORACAL MATT lines — 30×40 cm and 50×70 cm — → pack both tiles
 * on the narrowest sufficient roll, split the total lm between lines, and bill
 * each for their share.  The 100 MDL retail minimum is applied to the group
 * total, not per line.
 */

import { resolveGalleryWrapCm } from "./lfLayoutBorder";
import { packGroupTiles, GROUP_TILE_PACK_DEFAULT_GAP_CM } from "./groupTilePack";
import type { GroupTilePackTile, GroupTilePackPlacement } from "./groupTilePack";
import type { LargeFormatLineData, LargeFormatCustomerType } from "./types";
import type { AdminOrderLineInput } from "../validations";
import { prisma } from "../prisma";
import { resolveEffectivePrintableWidthMeters } from "./largeFormatRollConstants";
import { AdminOrderResolveError, resolveLargeFormatLine, withLfLineExtras } from "../adminOrderCreateHelpers";
import { lineLfContourCut } from "./lfContourCut";
import { lfSizePresetIdForPricing } from "./lfPresetPricing";
import { getOrCreateAccountingSettings } from "../accounting/accountingSettings";
import { parseProductionCostsJson } from "../accounting/types";
import { PrinterCode } from "../stock/unified/printerMath";
import { printerInkCostPerMl } from "../stock/unified/printers";
import {
  effectiveLfMaterialCostPerLinearMeterMdl,
  computeLfRollOrderEconomics,
} from "./lfRollOrderEconomics";
import { resolveLfSellRatesPerLinearMeterMdl } from "./lfResolveSellRates";
import { largeFormatMaterialToSnapshot } from "./toLargeFormatSnapshot";
import { computeLargeFormatLinePricing } from "./largeFormatLinePricing";
import {
  mergeLfPricingWithInkSell,
  computeLfInkSellPriceMdl,
} from "./lfInkSellPricing";
import { applyGroupMinimumSellTotal } from "./lfMinimumLineSell";
import { allocatePooledPricingsByStandalone } from "./lfPooledAllocation";
import { fetchFamilyRolls, type LfFamilyRollCandidate } from "./lfFamilyBilling";
import { findLfPricingMaterials, type LfPricingMaterial } from "./lfMaterialStock";
import type { ProductionCostsConfig } from "../accounting/types";
import type { GroupTilePackResult } from "./groupTilePack";

export interface CrossLinePackResult {
  largeFormatMaterialId: string;
  largeFormatLineData: LargeFormatLineData;
  totalSellPriceMdl: number;
  calculatedLinearMeters: number;
  /**
   * Shared layout of two or more lines: what this line costs priced alone (the
   * weight of its share, `lfPooledAllocation.ts`). Not stored on the line.
   */
  standaloneTotalSellPriceMdl?: number;
}

/**
 * Cheapest-total-cost family billing roll selection.
 *
 * For each fitting roll in the family, runs `packGroupTiles` and computes the
 * customer-facing material sell price (`totalLM × sellRate`).  Returns the
 * roll with the lowest sell price.
 *
 * Ink cost is roll-invariant (based on print area, not roll dimensions), so it
 * does NOT affect the ranking. Comparing material sell alone is sufficient.
 *
 * Replaces the older `pickBillingRoll` "narrowest-sufficient" strategy: for
 * multi-tile groups a wider roll can dramatically reduce total roll length,
 * more than offsetting its higher per-LM rate.
 */
export interface CheapestFamilyRollResult {
  mat: LfPricingMaterial;
  packResult: GroupTilePackResult;
  printableCm: number;
  totalMaterialSellMdl: number;
  effLm: number;
  resolvedSell: {
    finalRetailPricePerLinearMeter: number;
    finalDealerPricePerLinearMeter: number;
  };
}

/**
 * Pure variant of {@link pickCheapestFamilyRollForTiles}: caller supplies the
 * full `LfPricingMaterial` rows (pricing columns + variant stock / cost,
 * typically fetched once at the call site),
 * so this function is synchronous and trivially unit-testable.
 *
 * Materials are iterated in the order given by the caller — pass them sorted
 * by ascending roll width for deterministic tie-breaks (or in any order when
 * ties are not possible for the given tiles).
 */
export function pickCheapestFamilyMaterialForTiles(params: {
  materials: readonly LfPricingMaterial[];
  tiles: readonly GroupTilePackTile[];
  customerType: LargeFormatCustomerType;
  prod: ProductionCostsConfig;
}): CheapestFamilyRollResult | null {
  const { materials, tiles, customerType, prod } = params;
  if (materials.length === 0 || tiles.length === 0) return null;

  let best: CheapestFamilyRollResult | null = null;

  for (const m of materials) {
    if (!m.isActive) continue;

    const printableM = resolveEffectivePrintableWidthMeters({
      printableWidthMeters: m.printableWidthMeters?.toString() ?? null,
      rollWidthMeters: m.rollWidthMeters.toString(),
    });
    const printableCm = printableM * 100;

    const pack = packGroupTiles(
      tiles,
      printableCm,
      GROUP_TILE_PACK_DEFAULT_GAP_CM,
    );
    if (pack.unplacedTileIds.length > 0) continue; // doesn't fit

    const effLm = effectiveLfMaterialCostPerLinearMeterMdl(m);
    const resolvedSell = resolveLfSellRatesPerLinearMeterMdl({
      effectiveMaterialCostPerLinearMeterMdl: effLm,
      production: prod,
      material: m,
    });

    const totalLm = pack.totalAlongCm / 100;
    const pricingMat = computeLargeFormatLinePricing({
      calculatedLinearMeters: totalLm,
      customerType,
      material: {
        costPerLinearMeter: effLm,
        finalRetailPricePerLinearMeter:
          resolvedSell.finalRetailPricePerLinearMeter,
        finalDealerPricePerLinearMeter:
          resolvedSell.finalDealerPricePerLinearMeter,
        dealerPricePerLinearMeter: m.dealerPricePerLinearMeter,
        retailPricePerLinearMeter: m.retailPricePerLinearMeter,
        dealerPrintPricePerLinearMeter: m.dealerPrintPricePerLinearMeter,
        retailPrintPricePerLinearMeter: m.retailPrintPricePerLinearMeter,
      },
    });

    const totalMaterialSellMdl = pricingMat.materialSellPrice;

    if (!best || totalMaterialSellMdl < best.totalMaterialSellMdl) {
      best = {
        mat: m,
        packResult: pack,
        printableCm,
        totalMaterialSellMdl,
        effLm,
        resolvedSell,
      };
    }
  }

  return best;
}

/**
 * Async wrapper that batch-fetches family materials from Prisma and delegates
 * to {@link pickCheapestFamilyMaterialForTiles}. Kept for callers that only
 * have `LfFamilyRollCandidate` on hand.
 */
export async function pickCheapestFamilyRollForTiles(params: {
  familyRolls: readonly LfFamilyRollCandidate[];
  tiles: readonly GroupTilePackTile[];
  customerType: LargeFormatCustomerType;
  prod: ProductionCostsConfig;
}): Promise<CheapestFamilyRollResult | null> {
  const { familyRolls, tiles, customerType, prod } = params;
  if (familyRolls.length === 0 || tiles.length === 0) return null;

  // Batch-fetch all family materials in a single query (avoids N findUnique).
  const rollIds = familyRolls.map((r) => r.id);
  const materials = await findLfPricingMaterials(prisma, {
    where: { id: { in: rollIds }, isActive: true },
  });
  const matById = new Map<string, LfPricingMaterial>(
    materials.map((m) => [m.id, m]),
  );
  // Iterate in the roll order the caller supplied (usually ascending width).
  const ordered = familyRolls
    .map((r) => matById.get(r.id))
    .filter((m): m is LfPricingMaterial => m != null);

  return pickCheapestFamilyMaterialForTiles({
    materials: ordered,
    tiles,
    customerType,
    prod,
  });
}

/**
 * Composite group key for cross-line packing. Groups only pool lines that
 * share both the material family AND the customer tier — a dealer line and a
 * retail line for the same material family are billed on separate rolls at
 * separate sell rates and cannot share a group.
 */
function familyGroupKey(familyKey: string, customerType: string): string {
  return `${familyKey}::${customerType}`;
}

/** Group key for lines ordered on one concrete roll (no family selection). */
function materialGroupKey(materialId: string, customerType: string): string {
  return `material:${materialId}::${customerType}`;
}

/**
 * Group lines for cross-line packing. Returns map: compositeKey → line indices.
 *
 * - Family lines (`materialFamilyKey`, e.g. ORACAL MATT): grouped by
 *   (family, customerType), single-line groups included — the group path
 *   also picks the cheapest roll of the family.
 * - Concrete-roll lines (`largeFormatMaterialId`, e.g. photo paper): grouped
 *   by (material, customerType) when **two or more** share it, so they are
 *   packed on one layout and the retail minimum applies once per group. A lone
 *   line keeps the single-line path. Lines with a size preset are left out:
 *   their price is fixed by the preset (retail only — a dealer line with a
 *   preset id is pooled like a custom size, `lfSizePresetIdForPricing`).
 */
export function groupLinesForPacking(
  lines: AdminOrderLineInput[],
): Map<string, number[]> {
  const groups = new Map<string, number[]>();
  const materialKeys = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (line.productType !== "large_format_print") continue;
    if (!line.customerType) continue;

    let key: string;
    // Roll-up / X-banner sets have a fixed price: priced on their own, like preset lines.
    if (line.lfKit) continue;
    // «Резка по контуру»: priced by its own cut frames, never pooled with other lines.
    if (lineLfContourCut(line)) continue;
    if (line.materialFamilyKey) {
      key = familyGroupKey(line.materialFamilyKey, line.customerType);
    } else if (line.largeFormatMaterialId && !lfSizePresetIdForPricing(line)) {
      key = materialGroupKey(line.largeFormatMaterialId, line.customerType);
      materialKeys.add(key);
    } else {
      continue;
    }
    const indices = groups.get(key) ?? [];
    indices.push(i);
    groups.set(key, indices);
  }

  for (const key of materialKeys) {
    if ((groups.get(key)?.length ?? 0) < 2) groups.delete(key);
  }

  return groups;
}

/**
 * Simple per-line input shape used by the pure billing computer. Keeps the
 * computer independent of the wider `AdminOrderLineInput` validation schema.
 */
export interface LargeFormatLineGroupLineInput {
  lineIndex: number;
  printWidthCm: number;
  printHeightCm: number;
  quantity: number;
}

/**
 * Pure end-to-end family-group billing computation. No I/O — caller supplies
 * the fetched materials, production settings and ink inventory. This is the
 * single place where per-line pricing, ink markup, LM allocation and the
 * group-minimum uplift live, so any change here shows up in golden tests.
 */
export function computeLargeFormatLineGroupBilling(params: {
  /**
   * Family key when the lines were ordered by family (stored on the line as
   * family billing). `null` for lines ordered on one concrete roll.
   */
  familyKey: string | null;
  materials: readonly LfPricingMaterial[];
  customerType: LargeFormatCustomerType;
  prod: ProductionCostsConfig;
  avgInkCostPerMlMdl: number;
  lines: readonly LargeFormatLineGroupLineInput[];
  /**
   * Price of each line ordered alone (same order as `lines`). Two or more
   * lines split the pooled total in proportion to these, never above them
   * (`allocatePooledPricingsByStandalone`). Omitted: each line priced alone by
   * this same group billing (family lines — a lone family line is billed so).
   */
  standaloneTotalsMdl?: readonly (number | null)[];
}): CrossLinePackResult[] {
  const { familyKey, materials, customerType, prod, avgInkCostPerMlMdl, lines } =
    params;

  if (lines.length === 0) {
    throw new AdminOrderResolveError("Empty line group for cross-line packing");
  }
  if (materials.length === 0) {
    throw new AdminOrderResolveError("lf_family_not_found");
  }

  const galleryWrapCm = resolveGalleryWrapCm(materials[0]!.name);

  // Compute effective dimensions per line (gallery-wrap inflated).
  const lineDims = lines.map((l) => ({
    effW: l.printWidthCm + 2 * galleryWrapCm,
    effH: l.printHeightCm + 2 * galleryWrapCm,
    rawW: l.printWidthCm,
    rawH: l.printHeightCm,
  }));

  // Create tiles for packing — each tile uses its own line's dimensions.
  const tiles: GroupTilePackTile[] = [];
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const { effW, effH } = lineDims[idx]!;
    for (let copy = 1; copy <= line.quantity; copy++) {
      tiles.push({
        id: `L${line.lineIndex}::${copy}`,
        label: `Line ${line.lineIndex + 1} (${copy}/${line.quantity})`,
        widthCm: effW,
        heightCm: effH,
        allowRotate: true,
      });
    }
  }

  // Pick the cheapest-total-cost roll for this tile set (rather than the
  // narrowest sufficient). Wider rolls sometimes save enough LM to beat their
  // higher per-LM rate — this policy always minimises the customer's material
  // sell price.
  const cheapest = pickCheapestFamilyMaterialForTiles({
    materials,
    tiles,
    customerType,
    prod,
  });
  if (!cheapest) {
    throw new AdminOrderResolveError("lf_pack_does_not_fit");
  }

  const {
    mat: m,
    packResult,
    printableCm,
    effLm,
    resolvedSell,
  } = cheapest;
  const snap = largeFormatMaterialToSnapshot(m, resolvedSell);
  const rollW = Number(m.rollWidthMeters);

  // ── Phase 1: compute pricing for each line WITHOUT the group minimum ──

  // Proportional LM allocation: total roll consumption is shared across lines
  // by the ratio of each line's tile area to the group total.  This ensures
  // two separate lines packed side-by-side cost the same as one line with
  // qty=2 (both consume the same physical roll area).
  const totalLinearMeters = packResult.totalAlongCm / 100;
  const totalTileArea = packResult.placements.reduce(
    (sum, p) => sum + p.widthCm * p.heightCm,
    0,
  );

  interface LineIntermediate {
    line: LargeFormatLineGroupLineInput;
    dims: typeof lineDims[number];
    linePlacements: GroupTilePackPlacement[];
    lineLinearMeters: number;
    pricing: Parameters<typeof applyGroupMinimumSellTotal>[0][number];
    econCosts: ReturnType<typeof computeLfRollOrderEconomics>;
  }
  const intermediates: LineIntermediate[] = [];

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx]!;
    const dims = lineDims[idx]!;
    const lineQuantity = line.quantity;

    const linePlacements = packResult.placements.filter((p) =>
      p.tileId.startsWith(`L${line.lineIndex}::`),
    );

    // Allocate linear meters proportionally by tile area.
    const lineTileArea = linePlacements.reduce(
      (sum, p) => sum + p.widthCm * p.heightCm,
      0,
    );
    const lineLinearMeters =
      totalTileArea > 0 ? totalLinearMeters * (lineTileArea / totalTileArea) : 0;

    const pricingMat = computeLargeFormatLinePricing({
      calculatedLinearMeters: lineLinearMeters,
      customerType,
      material: {
        costPerLinearMeter: effLm,
        finalRetailPricePerLinearMeter: resolvedSell.finalRetailPricePerLinearMeter,
        finalDealerPricePerLinearMeter: resolvedSell.finalDealerPricePerLinearMeter,
        dealerPricePerLinearMeter: m.dealerPricePerLinearMeter,
        retailPricePerLinearMeter: m.retailPricePerLinearMeter,
        dealerPrintPricePerLinearMeter: m.dealerPrintPricePerLinearMeter,
        retailPrintPricePerLinearMeter: m.retailPrintPricePerLinearMeter,
      },
    });

    const econCosts = computeLfRollOrderEconomics({
      printWidthCm: dims.effW,
      printHeightCm: dims.effH,
      quantity: lineQuantity,
      calculatedLinearMeters: lineLinearMeters,
      rollWidthMeters: rollW,
      effectiveMaterialCostPerLinearMeterMdl: effLm,
      inkMlPerSqm: prod.inkMlPerSqmLargeFormatRoll,
      avgInkCostPerMlMdl,
      totalSellPriceMdl: pricingMat.materialSellPrice,
    });

    const inkSellMdl = computeLfInkSellPriceMdl(
      econCosts.inkCostMdl,
      customerType,
      prod,
    );
    const pricing = mergeLfPricingWithInkSell(pricingMat, inkSellMdl);

    intermediates.push({
      line, dims, linePlacements, lineLinearMeters, pricing, econCosts,
    });
  }

  // ── Phase 2: apply group minimum (100 MDL retail, 0 dealer) ──

  const effectiveMinTotalMdl =
    customerType === "dealer" ? 0 : prod.lfMinimumLineTotalMdl;
  const { pricings: minimumPricings } = applyGroupMinimumSellTotal(
    intermediates.map((r) => r.pricing),
    effectiveMinTotalMdl,
  );

  // ── Phase 2b: split the pooled total by the lines' standalone prices ──
  // A line never costs more in the shared layout than alone; the shares add
  // up to the pooled total (or each line keeps its standalone price when the
  // pool is not cheaper).
  const standaloneTotals: (number | null)[] | null =
    lines.length < 2
      ? null
      : params.standaloneTotalsMdl
        ? [...params.standaloneTotalsMdl]
        : lines.map((l) => {
            try {
              return computeLargeFormatLineGroupBilling({
                ...params,
                lines: [l],
                standaloneTotalsMdl: undefined,
              })[0]!.totalSellPriceMdl;
            } catch {
              return null;
            }
          });
  const adjustedPricings = standaloneTotals
    ? allocatePooledPricingsByStandalone(minimumPricings, standaloneTotals)
    : minimumPricings;

  // ── Phase 3: build final results ──

  const results: CrossLinePackResult[] = [];

  for (let i = 0; i < intermediates.length; i++) {
    const { line, dims, linePlacements, econCosts } = intermediates[i]!;
    const finalPricing = adjustedPricings[i]!;

    const layout = {
      algorithmVersion: 2,
      printableWidthCm: printableCm,
      nominalRollWidthMeters: rollW,
      placements: linePlacements.map((p) => ({
        xCm: p.xCm,
        yCm: p.yCm,
        crossCm: p.widthCm,
        alongCm: p.heightCm,
        rotated: p.rotated,
      })),
    };

    const lineData: LargeFormatLineData = {
      materialSnapshot: snap,
      ...(familyKey
        ? {
            pricingPolicy: "min_sufficient_width" as const,
            materialFamilyKey: familyKey,
            billingRoll: {
              materialId: m.id,
              materialSnapshot: snap,
            },
          }
        : {}),
      printWidthCm: dims.rawW,
      printHeightCm: dims.rawH,
      galleryWrapCm: galleryWrapCm > 0 ? galleryWrapCm : undefined,
      quantity: line.quantity,
      customerType,
      calculatedLinearMeters: finalPricing.calculatedLinearMeters,
      materialCost: finalPricing.materialCost,
      materialSellPrice: finalPricing.materialSellPrice,
      printSellPrice: finalPricing.printSellPrice,
      totalSellPrice: finalPricing.totalSellPrice,
      estimatedProfit: finalPricing.estimatedProfit,
      layout,
      usefulAreaSqm: econCosts.usefulAreaSqm,
      writtenOffAreaSqm: econCosts.writtenOffAreaSqm,
      materialEfficiencyPct: econCosts.materialEfficiencyPct,
      materialPurchaseCostMdl: econCosts.materialPurchaseCostMdl,
      inkMlUsed: econCosts.inkMlUsed,
      inkCostMdl: econCosts.inkCostMdl,
    };

    results.push({
      largeFormatMaterialId: m.id,
      largeFormatLineData: lineData,
      totalSellPriceMdl: finalPricing.totalSellPrice,
      calculatedLinearMeters: finalPricing.calculatedLinearMeters,
      ...(standaloneTotals && typeof standaloneTotals[i] === "number"
        ? { standaloneTotalSellPriceMdl: standaloneTotals[i]! }
        : {}),
    });
  }

  return results;
}

/**
 * Resolve multiple same-family, same-customer-type LF lines with cross-line
 * packing. Fetches materials + accounting + ink inventory, then delegates the
 * pricing math to {@link computeLargeFormatLineGroupBilling} (which is a pure
 * function and covered by golden tests).
 *
 * Lines may have **different** print dimensions — the packer handles mixed
 * tile sizes. The billing roll is chosen as the cheapest-total-cost roll.
 * The 100 MDL retail minimum is applied to the **group total**, not per line.
 * All lines must share the same `materialFamilyKey` (or, without a family,
 * the same `largeFormatMaterialId`) AND the same `customerType`; grouping is
 * done upstream via {@link groupLinesForPacking}.
 */
export async function resolveLargeFormatLineGroup(
  inputs: Array<{
    lineIndex: number;
    input: AdminOrderLineInput;
  }>,
): Promise<CrossLinePackResult[]> {
  if (inputs.length === 0) {
    throw new AdminOrderResolveError("Empty line group for cross-line packing");
  }

  // Validate all lines share the same material family (or roll) AND customer type.
  const first = inputs[0]!.input;
  const familyKey = first.materialFamilyKey ?? null;
  const materialId = familyKey ? null : (first.largeFormatMaterialId ?? null);
  const customerType = first.customerType!;
  if (!familyKey && !materialId) {
    throw new AdminOrderResolveError(
      "Must provide largeFormatMaterialId or materialFamilyKey",
    );
  }

  for (const { input } of inputs) {
    if (familyKey) {
      if (input.materialFamilyKey !== familyKey) {
        throw new AdminOrderResolveError(
          "Cross-line packing requires same material family",
        );
      }
    } else if (
      input.materialFamilyKey ||
      input.largeFormatMaterialId !== materialId
    ) {
      throw new AdminOrderResolveError(
        "Cross-line packing requires same material",
      );
    }
    if (input.customerType !== customerType) {
      throw new AdminOrderResolveError(
        "Cross-line packing requires same customer type",
      );
    }
  }

  let orderedMaterials: LfPricingMaterial[];
  if (familyKey) {
    // Fetch family rolls (id-only metadata for existence check).
    const familyRolls = await fetchFamilyRolls(prisma, familyKey);
    if (familyRolls.length === 0) {
      throw new AdminOrderResolveError("lf_family_not_found");
    }

    // Batch-fetch the full material rows in the same ascending-width order as
    // `familyRolls` for deterministic tie-breaks in the picker.
    const rollIds = familyRolls.map((r) => r.id);
    const materials = await findLfPricingMaterials(prisma, {
      where: { id: { in: rollIds }, isActive: true },
    });
    const matById = new Map<string, LfPricingMaterial>(
      materials.map((m) => [m.id, m]),
    );
    orderedMaterials = familyRolls
      .map((r) => matById.get(r.id))
      .filter((m): m is LfPricingMaterial => m != null);
  } else {
    orderedMaterials = await findLfPricingMaterials(prisma, {
      where: { id: materialId!, isActive: true },
    });
    if (orderedMaterials.length === 0) {
      throw new AdminOrderResolveError("Invalid large format material");
    }
  }

  // Sheet materials (VATMAN A1) are priced per line in whole sheets: no shared
  // roll layout, each line on its own sheets.
  if (orderedMaterials[0]?.materialForm === "sheet") {
    const out: CrossLinePackResult[] = [];
    for (const { input } of inputs) {
      const r = await resolveLargeFormatLine({
        largeFormatMaterialId: input.largeFormatMaterialId!,
        printWidthCm: input.printWidthCm!,
        printHeightCm: input.printHeightCm!,
        quantity: input.quantity!,
        customerType: input.customerType!,
        lfSizePresetId: input.lfSizePresetId ?? null,
        allowUnpriced: input.manualLineTotalMdl != null,
      });
      const data = withLfLineExtras(r.largeFormatLineData, input);
      out.push({ ...r, largeFormatLineData: data, totalSellPriceMdl: data.totalSellPrice });
    }
    return out;
  }

  const acct = await getOrCreateAccountingSettings();
  const prod = parseProductionCostsJson(acct.productionCosts);
  const avgInkCostPerMl: number = (await printerInkCostPerMl(prisma, PrinterCode.LargeFormat)) ?? 0;

  // One concrete roll: a line alone takes the one-line path (`resolveLargeFormatLine`,
  // own roll pack + per-line retail minimum) — that is the price it must never exceed.
  // Family lines alone are billed by this group billing itself (computed inside).
  const standaloneTotalsMdl: (number | null)[] | undefined =
    familyKey || inputs.length < 2
      ? undefined
      : await Promise.all(
          inputs.map(async ({ input }) => {
            try {
              const alone = await resolveLargeFormatLine({
                largeFormatMaterialId: input.largeFormatMaterialId!,
                printWidthCm: input.printWidthCm!,
                printHeightCm: input.printHeightCm!,
                quantity: input.quantity!,
                customerType: input.customerType!,
                lfSizePresetId: input.lfSizePresetId ?? null,
              });
              return alone.totalSellPriceMdl;
            } catch (error) {
              if (error instanceof AdminOrderResolveError) return null;
              throw error;
            }
          }),
        );

  const results = computeLargeFormatLineGroupBilling({
    familyKey,
    materials: orderedMaterials,
    customerType,
    prod,
    avgInkCostPerMlMdl: avgInkCostPerMl,
    standaloneTotalsMdl,
    lines: inputs.map(({ lineIndex, input }) => ({
      lineIndex,
      printWidthCm: input.printWidthCm!,
      printHeightCm: input.printHeightCm!,
      quantity: input.quantity!,
    })),
  });
  // Banner finishing on top of each line's share (after the group minimum).
  return results.map((r, j) => {
    const data = withLfLineExtras(r.largeFormatLineData, inputs[j]!.input);
    return data === r.largeFormatLineData ? r : { ...r, largeFormatLineData: data, totalSellPriceMdl: data.totalSellPrice };
  });
}
