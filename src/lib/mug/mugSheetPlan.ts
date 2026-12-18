"use strict";

/**
 * Fewest A4 sheets for a batch of mugs of several print sizes.
 *
 * Pure counting, no geometry: the caller passes how many mugs of each size
 * wait (`counts[i]`), how many of that size one sheet of its own holds
 * (`singleCapacity[i]`, today's grid) and what a mixed sheet can hold
 * (`mixedCapacities`: one vector per arrangement of columns that puts two or
 * more sizes side by side, e.g. [1, 1] = one 21 x 9.6 + one 17 x 7).
 *
 * The search is exact over the remaining counts: the fewest sheets first, and
 * among plans with as many sheets the one with the fewest mixed sheets — so
 * sizes are only put together when that saves a sheet. Sheets of one size
 * are always allowed, so the plan never has more sheets than one-size-per-
 * sheet would.
 */

export interface MugSheetPlanSheet {
  /** Mugs of each size on this sheet (same indexes as `counts`). */
  counts: number[];
  /** true when two or more sizes share the sheet. */
  mixed: boolean;
}

/** Above this many states, whole one-size sheets are taken off first (still never more sheets than today). */
const MAX_STATES = 20_000;

interface Best {
  sheets: number;
  mixed: number;
  take: number[] | null;
  isMixed: boolean;
}

export function planMugSheets(
  counts: readonly number[],
  singleCapacity: readonly number[],
  mixedCapacities: readonly (readonly number[])[],
): MugSheetPlanSheet[] {
  if (counts.length !== singleCapacity.length) {
    throw new Error("planMugSheets: counts and capacities differ in length");
  }
  counts.forEach((n, i) => {
    if (!Number.isInteger(n) || n < 0) throw new Error(`planMugSheets: bad count ${n}`);
    if (n > 0 && !(singleCapacity[i]! >= 1)) {
      throw new Error(`planMugSheets: size #${i + 1} does not fit a sheet`);
    }
  });

  const plan: MugSheetPlanSheet[] = [];
  const state = [...counts];

  // A very large batch: take whole one-size sheets off the biggest pile until
  // the search space is small. Full sheets of one size are the densest there
  // are, so this does not cost a sheet in practice.
  const states = () => state.reduce((p, n) => p * (n + 1), 1);
  while (states() > MAX_STATES) {
    let pick = -1;
    state.forEach((n, i) => {
      if (n >= singleCapacity[i]! && (pick < 0 || n > state[pick]!)) pick = i;
    });
    if (pick < 0) break;
    state[pick] -= singleCapacity[pick]!;
    const take = state.map(() => 0);
    take[pick] = singleCapacity[pick]!;
    plan.push({ counts: take, mixed: false });
  }

  const memo = new Map<string, Best>();
  const best = (s: readonly number[]): Best => {
    if (s.every((n) => n === 0)) return { sheets: 0, mixed: 0, take: null, isMixed: false };
    const key = s.join(",");
    const hit = memo.get(key);
    if (hit) return hit;
    let out: Best | null = null;
    const consider = (take: number[], isMixed: boolean) => {
      const sub = best(s.map((n, i) => n - take[i]!));
      const sheets = sub.sheets + 1;
      const mixed = sub.mixed + (isMixed ? 1 : 0);
      if (!out || sheets < out.sheets || (sheets === out.sheets && mixed < out.mixed)) {
        out = { sheets, mixed, take, isMixed };
      }
    };
    s.forEach((n, i) => {
      if (n === 0) return;
      const take = s.map(() => 0);
      take[i] = Math.min(n, singleCapacity[i]!);
      consider(take, false);
    });
    for (const cap of mixedCapacities) {
      const take = s.map((n, i) => Math.min(n, cap[i] ?? 0));
      // Only one size left to place: that is a one-size sheet, covered above.
      if (take.filter((n) => n > 0).length < 2) continue;
      consider(take, true);
    }
    memo.set(key, out!);
    return out!;
  };

  let s: number[] = state;
  for (let step = best(s); step.take; step = best(s)) {
    plan.push({ counts: step.take, mixed: step.isMixed });
    const take = step.take;
    s = s.map((n, i) => n - take[i]!);
  }
  return plan;
}

/** Sheets needed with one size per sheet (the rule before mixing). */
export function oneSizePerSheetCount(
  counts: readonly number[],
  singleCapacity: readonly number[],
): number {
  return counts.reduce((sum, n, i) => sum + (n > 0 ? Math.ceil(n / singleCapacity[i]!) : 0), 0);
}
