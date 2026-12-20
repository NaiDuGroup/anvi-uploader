"use strict";

/**
 * Pure helpers for the manual mug sheet tool (`MugSheetLayoutTool`): each
 * dropped file has its own print size, the size is guessed from the image's
 * aspect ratio, and the whole set must fit ONE A4 sheet — the same geometry
 * and planner the workshop-board batcher uses (`mugSheetCapacity`,
 * `mugMixedSheetCapacities`, `planMugSheets`), so a standard 21 x 9.6 and a
 * small 17 x 7 mug share a sheet exactly as they do from the board.
 *
 * No DOM — unit-tested in `mugManualSheet.test.ts`.
 */

import {
  MUG_ASPECT_TOLERANCE,
  MUG_DEFAULT_DESIGN_SIZE,
  mugMixedSheetCapacities,
  mugPrintSizeKey,
  mugSheetCapacity,
  normalizeMugPrintSize,
  type MugPrintSizeCm,
} from "./composeMugSheetPng";
import { planMugSheets } from "./mugSheetPlan";

/** Quick choices in the tool: the print sizes the mug catalog uses. */
export type MugManualPresetId = "standard" | "small";

export interface MugManualPreset {
  id: MugManualPresetId;
  size: MugPrintSizeCm;
}

export const MUG_MANUAL_PRESETS: readonly MugManualPreset[] = [
  { id: "standard", size: MUG_DEFAULT_DESIGN_SIZE },
  // MC001 180 ml (PROMO STOCK SB-MG6WH).
  { id: "small", size: { widthCm: 17, heightCm: 7 } },
];

/**
 * The candidate whose aspect ratio is closest to the image's, if it is within
 * the composer's tolerance (`MUG_ASPECT_TOLERANCE`); otherwise -1. 21 / 9.6 ≈
 * 2.19 and 17 / 7 ≈ 2.43 are ~11 % apart, so the two never compete. A file
 * that stands (the design turned 90°: 1134 x 2480 for 21 x 9.6) is measured
 * turned back, as the composer will lay it (`mugTileQuarterTurn`).
 */
export function guessMugSizeIndex(
  widthPx: number,
  heightPx: number,
  candidates: readonly MugPrintSizeCm[],
): number {
  if (!(widthPx > 0) || !(heightPx > 0)) return -1;
  const aspects = [widthPx / heightPx, heightPx / widthPx];
  let best = -1;
  let bestDrift = Infinity;
  candidates.forEach((size, i) => {
    const target = size.widthCm / size.heightCm;
    for (const aspect of aspects) {
      const drift = Math.abs(aspect - target) / target;
      if (drift <= MUG_ASPECT_TOLERANCE && drift < bestDrift) {
        best = i;
        bestDrift = drift;
      }
    }
  });
  return best;
}

/** Distinct sizes (in order of first appearance) and how many of each. */
export function groupMugSizes(
  sizes: readonly (Partial<MugPrintSizeCm> | null | undefined)[],
): { sizes: MugPrintSizeCm[]; counts: number[] } {
  const distinct: MugPrintSizeCm[] = [];
  const keys: string[] = [];
  const counts: number[] = [];
  for (const raw of sizes) {
    const size = normalizeMugPrintSize(raw);
    const key = mugPrintSizeKey(size);
    let at = keys.indexOf(key);
    if (at < 0) {
      at = keys.length;
      keys.push(key);
      distinct.push(size);
      counts.push(0);
    }
    counts[at] += 1;
  }
  return { sizes: distinct, counts };
}

/**
 * What one sheet can hold for these sizes: one vector per arrangement (one
 * size alone = today's grid, or a mixed row of columns), counts by index of
 * `sizes`. Arrangements another one fully covers are left out, so for
 * 21 x 9.6 + 17 x 7 this is [2, 0], [0, 4], [1, 1].
 */
export function mugOneSheetCapacities(sizes: readonly MugPrintSizeCm[]): number[][] {
  const all: number[][] = [];
  sizes.forEach((size, i) => {
    const cap = mugSheetCapacity(size);
    if (cap < 1) return;
    const v = sizes.map(() => 0);
    v[i] = cap;
    all.push(v);
  });
  if (sizes.length > 1) all.push(...mugMixedSheetCapacities(sizes));
  const covers = (a: number[], b: number[]) => a.every((n, i) => n >= b[i]!);
  return all.filter(
    (v, i) =>
      !all.some((w, j) => j !== i && covers(w, v) && (!covers(v, w) || j < i)),
  );
}

/** true when these files (one size each) all go on ONE A4 sheet. */
export function mugSizesFitOneSheet(
  sizes: readonly (Partial<MugPrintSizeCm> | null | undefined)[],
): boolean {
  if (sizes.length === 0) return true;
  const group = groupMugSizes(sizes);
  if (group.sizes.some((size) => mugSheetCapacity(size) < 1)) return false;
  const plan = planMugSheets(
    group.counts,
    group.sizes.map((size) => mugSheetCapacity(size)),
    group.sizes.length > 1 ? mugMixedSheetCapacities(group.sizes) : [],
  );
  return plan.length === 1;
}

/**
 * Most files one sheet can hold while keeping these (the counter's "max"):
 * the biggest arrangement that still holds every current file. 0 when they
 * do not fit at all; for no files, the capacity of `emptySize`.
 */
export function mugOneSheetMaxFiles(
  sizes: readonly (Partial<MugPrintSizeCm> | null | undefined)[],
  emptySize: MugPrintSizeCm = MUG_DEFAULT_DESIGN_SIZE,
): number {
  if (sizes.length === 0) return mugSheetCapacity(emptySize);
  const group = groupMugSizes(sizes);
  let max = 0;
  for (const cap of mugOneSheetCapacities(group.sizes)) {
    if (!group.counts.every((n, i) => cap[i]! >= n)) continue;
    max = Math.max(max, cap.reduce((a, b) => a + b, 0));
  }
  return max;
}
