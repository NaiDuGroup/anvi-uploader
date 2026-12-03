import { describe, it, expect } from "vitest";
import { agingBucketOf, chisinauDaysSince, fifoDebtAge, type DebtItem } from "./debtAge";

const at = (s: string) => new Date(`${s}T00:00:00.000Z`);
const sum = (xs: Array<{ remainder: number }>) => xs.reduce((s, x) => s + x.remainder, 0);

describe("fifoDebtAge", () => {
  const items: DebtItem[] = [
    { date: at("2026-03-01"), amount: 30_000 },
    { date: at("2026-01-01"), amount: 10_000 },
    { date: at("2026-02-01"), amount: 20_000 },
  ];

  it("covers the oldest first, whatever the input order", () => {
    const age = fifoDebtAge(items, 35_000)!;
    expect(age.since).toEqual(at("2026-02-01"));
    expect(age.open.map((o) => o.remainder)).toEqual([5_000, 30_000]);
    expect(age.openCount).toBe(2);
  });

  it("open remainders always sum to the owed amount", () => {
    for (const owed of [1, 9_999, 10_000, 30_000, 59_999, 60_000]) {
      expect(sum(fifoDebtAge(items, owed)!.open)).toBe(owed);
    }
  });

  it("owed above the documents: everything open, undated rest is not invented", () => {
    const age = fifoDebtAge(items, 80_000)!;
    expect(age.since).toEqual(at("2026-01-01"));
    expect(sum(age.open)).toBe(60_000);
  });

  it("credit note adds to the coverage", () => {
    const age = fifoDebtAge([...items, { date: at("2026-03-05"), amount: -5_000 }], 30_000)!;
    expect(age.since).toEqual(at("2026-03-01"));
    expect(sum(age.open)).toBe(30_000);
  });

  it("nothing owed or no documents → null", () => {
    expect(fifoDebtAge(items, 0)).toBeNull();
    expect(fifoDebtAge(items, -100)).toBeNull();
    expect(fifoDebtAge([], 100)).toBeNull();
  });
});

describe("chisinauDaysSince / agingBucketOf", () => {
  it("counts Chișinău calendar days", () => {
    // 22:30 UTC on 1 Dec is already 2 Dec in Chișinău (UTC+2).
    expect(chisinauDaysSince(new Date("2026-12-01T22:30:00Z"), new Date("2026-12-03T09:00:00Z"))).toBe(1);
    expect(chisinauDaysSince(at("2026-12-03"), new Date("2026-12-03T21:00:00Z"))).toBe(0);
    expect(chisinauDaysSince(at("2026-12-10"), at("2026-12-03"))).toBe(0);
  });

  it("bucket edges", () => {
    expect([0, 30, 31, 60, 61, 90, 91, 180, 181].map(agingBucketOf)).toEqual([
      "0_30", "0_30", "31_60", "31_60", "61_90", "61_90", "91_180", "91_180", "180_plus",
    ]);
  });
});
