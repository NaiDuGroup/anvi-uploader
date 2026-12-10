import { SHOP_ORDER_FILE_PREFIX } from "./constants";
import { isPayOnDeliveryShopOrder } from "./orderFlags";

/**
 * Status-change rules that differ for storefront orders. Pure (client-safe).
 */

/**
 * Setting DELIVERED marks a studio order paid (cash at hand-over). Storefront
 * orders are prepaid online: their paid flag comes from the payment provider,
 * so delivery never flips it. Pay-on-delivery storefront orders
 * (`paymentProvider='on_delivery'`) too: the courier hands the cash over
 * later, so staff mark them paid by hand (owner, 2026-11-09).
 * Dealers pay once a month for what has accumulated: their orders stay
 * unpaid until staff mark them paid by hand.
 */
export function deliveredAutoMarksPaid(order: {
  source: string | null | undefined;
  paymentProvider?: string | null;
  /** The order's client (`clients.is_dealer`); false / absent for guests and retail clients. */
  clientIsDealer?: boolean | null;
}): boolean {
  if (order.clientIsDealer === true) return false;
  return order.source !== "shop";
}

/**
 * Days a finished storefront order keeps its files, counted from the order's
 * creation (= upload): 6 months, like studio order files (`ORDER_FILE_LIFECYCLE_DAYS`).
 * Was 14 until 2026-12.
 */
export const SHOP_ORDER_FILE_MIN_RETENTION_DAYS = 180;
/** An unpaid storefront order is abandoned after this many days: its files may go. 6 months too (was 30). */
export const SHOP_ORDER_ABANDONED_DAYS = 180;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface ShopOrderRetentionInput {
  source: string;
  status: string;
  paymentStatus: string;
  isPaid: boolean;
  createdAt: Date;
  deletedAt: Date | null;
  /** `on_delivery`: paid at hand-over — the files stay like a paid order's. */
  paymentProvider?: string | null;
  /** Linked storefront account: its files stay while they belong to the account. */
  shopCustomerId?: string | null;
}

/**
 * Whether a storefront order's files (copied under `shop-orders/`, outside the
 * 180-day `uploads/` lifecycle) may be deleted now. They stay until the order is
 * DELIVERED or cancelled (moved to trash) — and at least
 * {@link SHOP_ORDER_FILE_MIN_RETENTION_DAYS} days after creation. An order
 * never paid is released after {@link SHOP_ORDER_ABANDONED_DAYS} days.
 * Studio orders are never selected (their files follow the R2 lifecycle).
 *
 * Account orders (`shopCustomerId` set) keep their files after delivery —
 * «Fișierele mele» / «Repetă comanda»; the customer deletes them there. Only
 * an account order never paid is released, after the same 180 days.
 */
export function shopOrderFilesReleasable(order: ShopOrderRetentionInput, now: Date = new Date()): boolean {
  if (order.source !== "shop") return false;
  const ageMs = now.getTime() - order.createdAt.getTime();
  // A pay-on-delivery order is worked on unpaid: never «abandoned».
  const paidNow = order.isPaid || order.paymentStatus === "paid" || isPayOnDeliveryShopOrder(order);
  if (order.shopCustomerId) return !paidNow && ageMs >= SHOP_ORDER_ABANDONED_DAYS * DAY_MS;
  const done = order.status === "DELIVERED" || order.deletedAt != null;
  if (done) return ageMs >= SHOP_ORDER_FILE_MIN_RETENTION_DAYS * DAY_MS;
  return !paidNow && ageMs >= SHOP_ORDER_ABANDONED_DAYS * DAY_MS;
}

/** Storage key of a storefront copy of an order upload: `uploads/x` → `shop-orders/x`. */
export function shopOrderFileKey(uploadKey: string): string {
  const k = uploadKey.replace(/^\//, "");
  return SHOP_ORDER_FILE_PREFIX + (k.startsWith("uploads/") ? k.slice("uploads/".length) : k);
}

export function isShopOrderFileKey(key: string): boolean {
  return key.replace(/^\//, "").startsWith(SHOP_ORDER_FILE_PREFIX);
}

/**
 * Storage keys that may really be deleted: a repeated account order reuses
 * the same `shop-orders/…` object, so a key still referenced by a File row
 * of an order that keeps its files stays (only the released rows are marked).
 * Keys outside `shop-orders/` are never returned.
 */
export function shopKeysSafeToDelete(keys: readonly string[], stillReferenced: ReadonlySet<string>): string[] {
  // Only storefront copies: never a `library/` key («Библиотека макетов») or anything else.
  return [...new Set(keys)].filter((k) => isShopOrderFileKey(k) && !stillReferenced.has(k));
}
