/**
 * «Новинка» window shared by the staff stock picker and the anvi.md shop
 * (owner 2026-12-24): an item is new while its FIRST arrival
 * (`firstReceivedAt.ts`) is at most {@link NEW_ARRIVAL_DAYS} days old. Each
 * side adds its own «and in stock» rule. Pure, client-safe.
 */

/** Days a first arrival counts as new. */
export const NEW_ARRIVAL_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Milliseconds of an ISO date; null when absent or unreadable. */
export function arrivalTime(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const t: number = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/** First arrival at most {@link NEW_ARRIVAL_DAYS} days before `now` (stock not checked here). */
export function isRecentArrival(firstReceivedAt: string | null | undefined, now: Date): boolean {
  const t: number | null = arrivalTime(firstReceivedAt);
  if (t == null) return false;
  return now.getTime() - t <= NEW_ARRIVAL_DAYS * DAY_MS;
}

/** The earliest of the dates (ISO), or null when none is readable. */
export function earliestArrival(dates: Iterable<string | null | undefined>): string | null {
  let best: { t: number; iso: string } | null = null;
  for (const iso of dates) {
    const t: number | null = arrivalTime(iso);
    if (t != null && (best == null || t < best.t)) best = { t, iso: iso! };
  }
  return best?.iso ?? null;
}
