/**
 * Pouch lamination per finished piece — price list page 8 «Laminare
 * (luci/mat)», gloss / matte, lei. Used by the shop's fixed-price products
 * (calendars) and by every line priced by «Исключения из формулы»
 * (invitations, menus: the price they were always sold at, owner 2026-12-21),
 * on anvi.md and in the staff / dealer wizard alike. Formula lines laminate
 * per printed A4+ sheet instead (`sheetPrice.ts`). There is no dealer pouch
 * rate: dealers pay the same per piece.
 *
 * Pure and client-safe.
 */

export const POUCH_SIZES = ["A6", "A5", "A4", "A3"] as const;
export type PouchSize = (typeof POUCH_SIZES)[number];

export const POUCH_LAMINATION_MDL: Readonly<Record<PouchSize, { gloss: number; matte: number }>> = {
  A6: { gloss: 5, matte: 10 },
  A5: { gloss: 10, matte: 20 },
  A4: { gloss: 15, matte: 25 },
  A3: { gloss: 25, matte: 35 },
};

/** The pouch formats (cm, short × long). */
const POUCH_CM: Readonly<Record<PouchSize, readonly [number, number]>> = {
  A6: [10.5, 14.8],
  A5: [14.8, 21],
  A4: [21, 29.7],
  A3: [29.7, 42],
};

/** The smallest pouch a finished piece fits in, either way round; null when larger than A3. */
export function pouchSizeFor(trimWidthCm: number, trimHeightCm: number): PouchSize | null {
  const short = Math.min(trimWidthCm, trimHeightCm);
  const long = Math.max(trimWidthCm, trimHeightCm);
  return POUCH_SIZES.find((s) => short <= POUCH_CM[s][0] + 0.001 && long <= POUCH_CM[s][1] + 0.001) ?? null;
}
