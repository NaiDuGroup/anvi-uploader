import { describe, expect, it } from "vitest";
import {
  allocatePooledPricingsByStandalone,
  pooledLineTotalsByStandalone,
  splitWholeLeiByWeights,
} from "./lfPooledAllocation";
import type { LfMaterialPricingResult } from "./lfInkSellPricing";

function pricing(total: number, materialSell = total, ink = total - materialSell, cost = 10): LfMaterialPricingResult {
  return {
    calculatedLinearMeters: 0.5,
    materialCost: cost,
    materialSellPrice: materialSell,
    printSellPrice: ink,
    totalSellPrice: total,
    estimatedProfit: total - cost,
  };
}

describe("splitWholeLeiByWeights", () => {
  it("splits in proportion, whole lei, sum exact (largest remainder)", () => {
    // 176 × 123/177 = 122.31, 176 × 54/177 = 53.69 → 122 + 53 = 175, last lei to 0.69.
    expect(splitWholeLeiByWeights(176, [123, 54])).toEqual([122, 54]);
    const parts = splitWholeLeiByWeights(1000, [1, 1, 1]);
    expect(parts.reduce((s, x) => s + x, 0)).toBe(1000);
    expect(parts).toEqual([334, 333, 333]);
  });

  it("zero / invalid weights → equal parts; empty → []", () => {
    expect(splitWholeLeiByWeights(10, [0, 0])).toEqual([5, 5]);
    expect(splitWholeLeiByWeights(7, [Number.NaN, -1, 0])).toEqual([3, 2, 2]);
    expect(splitWholeLeiByWeights(5, [])).toEqual([]);
  });
});

describe("pooledLineTotalsByStandalone", () => {
  it("photo paper 60×90 + 30×42 (dealer): 123 + 54 alone, pool 176 → 122 + 54", () => {
    const out = pooledLineTotalsByStandalone([144, 32], [123, 54])!;
    expect(out).toEqual([122, 54]);
    expect(out.reduce((s, x) => s + x, 0)).toBe(176);
  });

  it("no line above its standalone price, sum = pooled total (many random groups)", () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return Math.floor((seed / 2147483648) * n);
    };
    for (let k = 0; k < 500; k++) {
      const n = 2 + rnd(5);
      const standalone = Array.from({ length: n }, () => 1 + rnd(400));
      const pooled = standalone.map((s) => Math.max(0, s - rnd(60) + rnd(40)));
      const out = pooledLineTotalsByStandalone(pooled, standalone)!;
      const pooledSum = pooled.reduce((s, x) => s + x, 0);
      const standaloneSum = standalone.reduce((s, x) => s + x, 0);
      expect(out.reduce((s, x) => s + x, 0)).toBe(Math.min(pooledSum, standaloneSum));
      out.forEach((v, i) => {
        expect(Number.isInteger(v)).toBe(true);
        expect(v).toBeLessThanOrEqual(standalone[i]!);
      });
    }
  });

  it("pool not cheaper than the lines alone → every line keeps its standalone price", () => {
    expect(pooledLineTotalsByStandalone([150, 40], [123, 54])).toEqual([123, 54]);
    expect(pooledLineTotalsByStandalone([100, 77], [123, 54])).toEqual([123, 54]);
  });

  it("single line / missing or invalid standalone → null (keep pooled)", () => {
    expect(pooledLineTotalsByStandalone([123], [123])).toBeNull();
    expect(pooledLineTotalsByStandalone([100, 50], [120, null])).toBeNull();
    expect(pooledLineTotalsByStandalone([100, 50], [120])).toBeNull();
    expect(pooledLineTotalsByStandalone([100, 50], [0, 0])).toBeNull();
  });
});

describe("allocatePooledPricingsByStandalone", () => {
  it("moves the difference to material sell, keeps ink, profit follows", () => {
    const [a, b] = allocatePooledPricingsByStandalone([pricing(144, 120, 24, 40), pricing(32, 26, 6, 9)], [123, 54]);
    expect(a!.totalSellPrice).toBe(122);
    expect(a!.materialSellPrice).toBe(98);
    expect(a!.printSellPrice).toBe(24);
    expect(a!.estimatedProfit).toBe(82);
    expect(b!.totalSellPrice).toBe(54);
    expect(b!.materialSellPrice).toBe(48);
    expect(b!.printSellPrice).toBe(6);
    expect(a!.materialCost).toBe(40);
    expect(a!.calculatedLinearMeters).toBe(0.5);
  });

  it("never a negative material sell: ink takes the rest", () => {
    const [a] = allocatePooledPricingsByStandalone([pricing(50, 5, 45), pricing(10, 10, 0)], [20, 40]);
    expect(a!.totalSellPrice).toBe(20);
    expect(a!.materialSellPrice).toBe(0);
    expect(a!.printSellPrice).toBe(20);
  });

  it("a single line comes back unchanged", () => {
    const p = pricing(123);
    expect(allocatePooledPricingsByStandalone([p], [100])[0]).toBe(p);
  });
});
