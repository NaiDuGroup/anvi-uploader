/**
 * Order-file lifecycle helpers.
 *
 * Order files (everything uploaded via POST /api/upload-url with the default
 * `order` scope) land in the main R2 bucket under keys of the form
 * `uploads/<Date.now()>-<nanoid>-<originalName>` and are deleted by an R2
 * lifecycle rule (`uploads-7d` in the Cloudflare dashboard, despite its name)
 * after `ORDER_FILE_LIFECYCLE_DAYS` days.
 *
 * These helpers let the UI show a small "X days left" badge by parsing the
 * upload timestamp directly from the storage key — no extra R2 calls.
 *
 * Storefront (source='shop') orders copy their files to `shop-orders/` at
 * checkout (outside this rule; no badge) and keep them until the order is
 * done — see `src/lib/shop/orderRules.ts` › `shopOrderFilesReleasable`.
 *
 * If the R2 lifecycle rule is ever changed again, update
 * `ORDER_FILE_LIFECYCLE_DAYS` here; that is the single source of truth used
 * by all badge renderings (order files and workshop batch layouts). Customer
 * and staff texts («6 месяцев» / «6 luni» / «6 months», i18n + docs/legal)
 * are plain text: change them too.
 */
/** 6 months. Until 2026-12 the rule was 7 days ({@link ORDER_FILE_LEGACY_LIFECYCLE_DAYS}). */
export const ORDER_FILE_LIFECYCLE_DAYS = 180;

/** The former R2 rule: files uploaded under it were deleted after 7 days. */
export const ORDER_FILE_LEGACY_LIFECYCLE_DAYS = 7;

/**
 * When the R2 rule went from 7 to 180 days. A file whose 7 days had run out
 * before this moment is already gone (the longer rule cannot bring it back);
 * a younger one gets the 180 days. The owner changed the rule in the
 * Cloudflare dashboard on 2026-12-10 around 17:50 UTC (rounded down to the hour).
 */
export const ORDER_FILE_LIFECYCLE_EXTENDED_AT = new Date("2026-12-10T17:00:00Z");

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

/**
 * Parses the upload timestamp from an order-file storage key.
 *
 * Returns `null` for:
 * - empty values
 * - absolute http(s) URLs (external links, e.g. Google Drive)
 * - non-`uploads/` keys (catalog photos, company logo)
 * - malformed keys without a 13-digit timestamp prefix
 */
export function parseOrderFileUploadedAt(fileUrl: string): Date | null {
  if (!fileUrl) return null;
  if (fileUrl.startsWith("http://") || fileUrl.startsWith("https://")) return null;
  const normalised = fileUrl.replace(/^\//, "");
  if (!normalised.startsWith("uploads/")) return null;
  const rest = normalised.slice("uploads/".length);
  const tsMatch = rest.match(/^(\d{13})-/);
  if (!tsMatch) return null;
  const ts = Number(tsMatch[1]);
  if (!Number.isFinite(ts)) return null;
  return new Date(ts);
}

/**
 * When the R2 lifecycle rule deletes an object stored at `uploadedAt`:
 * 180 days later, or 7 days later when those 7 days ran out before the rule
 * was extended ({@link ORDER_FILE_LIFECYCLE_EXTENDED_AT}).
 */
export function orderFileExpiryFromUpload(uploadedAt: Date): Date {
  const legacyExpiry = uploadedAt.getTime() + ORDER_FILE_LEGACY_LIFECYCLE_DAYS * ONE_DAY_MS;
  if (legacyExpiry < ORDER_FILE_LIFECYCLE_EXTENDED_AT.getTime()) return new Date(legacyExpiry);
  return new Date(uploadedAt.getTime() + ORDER_FILE_LIFECYCLE_DAYS * ONE_DAY_MS);
}

/**
 * Oldest upload time whose object still exists at `now` (the inverse of
 * {@link orderFileExpiryFromUpload}): newer than 180 days and not one of the
 * 7-day files already gone before the rule was extended.
 */
export function oldestLiveUploadAt(now: Date = new Date()): Date {
  const byCurrentRule = now.getTime() - ORDER_FILE_LIFECYCLE_DAYS * ONE_DAY_MS;
  const byLegacyRule = Math.min(
    now.getTime() - ORDER_FILE_LEGACY_LIFECYCLE_DAYS * ONE_DAY_MS,
    ORDER_FILE_LIFECYCLE_EXTENDED_AT.getTime() - ORDER_FILE_LEGACY_LIFECYCLE_DAYS * ONE_DAY_MS,
  );
  return new Date(Math.max(byCurrentRule, byLegacyRule));
}

/** Convenience: upload time + lifecycle window. `null` mirrors `parseOrderFileUploadedAt`. */
export function parseOrderFileExpiryAt(fileUrl: string): Date | null {
  const uploadedAt = parseOrderFileUploadedAt(fileUrl);
  if (!uploadedAt) return null;
  return orderFileExpiryFromUpload(uploadedAt);
}

export type LifecycleStatus =
  | { kind: "expired" }
  | { kind: "expiresToday" }
  | { kind: "daysLeft"; days: number };

/**
 * Maps a remaining-time delta to a discriminated status.
 *
 * Semantics use floor-of-full-days, so the badge shows the *guaranteed
 * minimum* days remaining (never lies optimistic).
 *
 * - past expiry → `expired`
 * - less than 24h left → `expiresToday`
 * - otherwise → `daysLeft` with `days = floor(hoursLeft / 24)` (>= 1)
 */
export function computeLifecycleStatus(expiry: Date, now: Date): LifecycleStatus {
  const msLeft = expiry.getTime() - now.getTime();
  if (msLeft <= 0) return { kind: "expired" };
  const hoursLeft = msLeft / ONE_HOUR_MS;
  if (hoursLeft < 24) return { kind: "expiresToday" };
  return { kind: "daysLeft", days: Math.floor(hoursLeft / 24) };
}
