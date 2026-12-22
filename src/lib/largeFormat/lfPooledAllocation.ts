import type { LfMaterialPricingResult } from "@/lib/largeFormat/lfInkSellPricing";

/**
 * Wide-format lines printed on ONE shared roll layout (same material family or
 * the same roll, same price tier — `groupLinesForPacking`): how the pooled
 * total is split between the lines.
 *
 * Owner rule 2026-12-22: a line must never cost more in a shared layout than
 * it costs alone. The pooled total (cheapest roll, shared metres, group
 * minimum) is split in proportion to each line's STANDALONE price, in whole
 * lei by largest remainder, so the shares add up to the pooled total exactly.
 * When pooling would not be cheaper than the lines alone, every line keeps
 * its standalone price.
 *
 * Only the sell side moves: metres, material cost and ink economics of each
 * line stay as the layout allocates them (by tile area).
 *
 * Pure and client-safe: the server (`computeLargeFormatLineGroupBilling`) and
 * the wizard preview (`lfFamilyGroupData`) use this same function.
 */

/**
 * Split a whole-lei `total` in proportion to `weights` (largest remainder; ties
 * go to the earlier line). The parts are whole numbers and add up to `total`.
 * All-zero / invalid weights → equal parts.
 */
export function splitWholeLeiByWeights(total: number, weights: readonly number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const whole = Math.max(0, Math.round(Number.isFinite(total) ? total : 0));
  const w = weights.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const sum = w.reduce((s, x) => s + x, 0);
  const shares = sum > 0 ? w.map((x) => (whole * x) / sum) : w.map(() => whole / n);
  const parts = shares.map((s) => Math.floor(s + 1e-9));
  let left = whole - parts.reduce((s, x) => s + x, 0);
  const order = shares
    .map((s, i) => ({ i, frac: s - Math.floor(s + 1e-9) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0 && k < order.length; k++, left--) parts[order[k]!.i]! += 1;
  // `left` can only stay > 0 through float noise on huge totals: give it to the first line.
  if (left > 0) parts[0]! += left;
  return parts;
}

/**
 * Final sell totals of a pooled group: proportional to the standalone prices
 * (sum = pooled total), or the standalone prices themselves when the pool is
 * not cheaper. Null (= keep the pooled totals as they are) for a single line
 * or when a standalone price is missing / invalid.
 */
export function pooledLineTotalsByStandalone(
  pooledTotalsMdl: readonly number[],
  standaloneTotalsMdl: readonly (number | null | undefined)[],
): number[] | null {
  const n = pooledTotalsMdl.length;
  if (n < 2 || standaloneTotalsMdl.length !== n) return null;
  const standalone: number[] = [];
  for (const s of standaloneTotalsMdl) {
    if (typeof s !== "number" || !Number.isFinite(s) || s < 0) return null;
    standalone.push(s);
  }
  const standaloneSum = standalone.reduce((s, x) => s + x, 0);
  if (!(standaloneSum > 0)) return null;
  const pooledSum = pooledTotalsMdl.reduce((s, x) => s + (Number.isFinite(x) ? x : 0), 0);
  if (pooledSum >= standaloneSum) return standalone;
  return splitWholeLeiByWeights(pooledSum, standalone);
}

/**
 * {@link pooledLineTotalsByStandalone} applied to the group's pricing rows:
 * each line's difference goes to its material sell (ink sell kept while the
 * material sell can absorb it), profit follows the new total. Rows come back
 * unchanged when there is nothing to re-split.
 */
export function allocatePooledPricingsByStandalone<P extends LfMaterialPricingResult>(
  pooled: readonly P[],
  standaloneTotalsMdl: readonly (number | null | undefined)[],
): P[] {
  const targets = pooledLineTotalsByStandalone(
    pooled.map((p) => p.totalSellPrice),
    standaloneTotalsMdl,
  );
  if (!targets) return [...pooled];
  return pooled.map((p, i) => {
    const target = targets[i]!;
    if (target === p.totalSellPrice) return p;
    const delta = target - p.totalSellPrice;
    const materialSellPrice = Math.max(0, p.materialSellPrice + delta);
    const printSellPrice = target - materialSellPrice;
    return {
      ...p,
      materialSellPrice,
      printSellPrice,
      totalSellPrice: target,
      estimatedProfit: target - p.materialCost,
    };
  });
}
