import { type ShopStringKey, type ShopT } from "@/lib/storefront/i18n";
import type { ShopCustomerStatus } from "../customerStatus";

/**
 * Account home rules. Pure (client-safe, unit-tested): which order is on top,
 * its stages, titles and the line under the greeting.
 */

/** What the rules read of an order. */
export interface AccountOrderState {
  status: ShopCustomerStatus;
  /** `Order.deliveryMethod`; anything but a courier is a pickup (as `buildShopOrderView`). */
  deliveryMethod: string | null;
  /** Pickup order waiting in the studio for its owner (`orderReadyForPickup`). */
  ready: boolean;
  createdAt: string;
  shippedAt: string | null;
}

export const isPickup = (method: string | null): boolean => method !== "courier_chisinau" && method !== "courier_moldova";

/** Label of the status pill. */
export function accountStatusKey(o: Pick<AccountOrderState, "status" | "deliveryMethod" | "ready">): ShopStringKey {
  // «Expediată» on a pickup order means it is waiting at the studio.
  if (o.ready || (o.status === "shipped" && isPickup(o.deliveryMethod))) return "stPickupReady";
  return `accSt${o.status}`;
}

/** The customer has to do something, or the studio has a question. */
export function accountStatusWarns(status: ShopCustomerStatus): boolean {
  return status === "pending_payment" || status === "issue";
}

export interface AccountStage {
  label: ShopStringKey;
  state: "done" | "current" | "todo";
  /** ISO date, only where the order really has one. */
  at: string | null;
}

/** Stage the order is at; −1 = not started (not paid yet). */
function currentStage(o: AccountOrderState): number {
  if (o.status === "pending_payment") return -1;
  if (o.status === "accepted" || o.status === "paid") return 0;
  if (o.status === "delivered") return 4;
  if (o.status === "shipped" || o.ready) return 2;
  return 1;
}

/**
 * Four stages of the live order: accepted → in work → with the courier / ready
 * for pickup → delivered / picked up. Unlike the order page's `orderSteps`, the
 * stage the order is AT is the current one. Null for an order with a question
 * («issue»): it is not drawn as progress.
 */
export function accountStages(o: AccountOrderState): AccountStage[] | null {
  if (o.status === "issue") return null;
  const pickup: boolean = isPickup(o.deliveryMethod);
  const now: number = currentStage(o);
  const labels: ShopStringKey[] = [
    "accStaccepted",
    "accStin_production",
    pickup ? "stPickupReady" : "stShipped",
    pickup ? "stPickedUp" : "stDelivered",
  ];
  const dates: (string | null)[] = [now >= 0 ? o.createdAt : null, null, now >= 2 ? o.shippedAt : null, null];
  return labels.map((label, i) => ({ label, state: i < now ? "done" : i === now ? "current" : "todo", at: dates[i]! }));
}

/** Newest first → the order on top, the other active ones, and past orders to repeat. */
export function splitHomeOrders<T extends { status: ShopCustomerStatus }>(
  orders: readonly T[],
  max: { others: number; repeat: number } = { others: 4, repeat: 3 },
): { live: T | null; others: T[]; repeat: T[] } {
  const active: T[] = orders.filter((o) => o.status !== "delivered");
  return {
    live: active[0] ?? null,
    others: active.slice(1, 1 + max.others),
    repeat: orders.filter((o) => o.status === "delivered").slice(0, max.repeat),
  };
}

/** Line under the greeting: orders in work, else awaiting payment, else with a question, else none. */
export function homeSummary(statuses: readonly ShopCustomerStatus[], t: ShopT): string {
  const count = (f: (s: ShopCustomerStatus) => boolean): number => statuses.filter(f).length;
  const working: number = count((s) => s === "accepted" || s === "paid" || s === "in_production" || s === "shipped");
  if (working) return t("accInWork", { n: working });
  const unpaid: number = count((s) => s === "pending_payment");
  if (unpaid) return t("accAwaitPay", { n: unpaid });
  const issues: number = count((s) => s === "issue");
  if (issues) return t("accHaveQuestion", { n: issues });
  return t("accNoActive");
}

/** An order line as its title needs it. */
export interface AccountLineText {
  title: string;
  quantity: number;
  /** Photo / document printing: the quantity is not a number of pieces. */
  noQty: boolean;
}

/** A big photo order is stored in parts of 50 files: the parts of one name are one product. */
export function withoutRepeatedPrints<T extends { text: AccountLineText | null }>(lines: readonly T[]): T[] {
  const seen = new Set<string>();
  return lines.filter(({ text }) => {
    if (!text?.noQty) return true;
    if (seen.has(text.title)) return false;
    seen.add(text.title);
    return true;
  });
}

/** «Tricou, 10 buc.» for one line, «Cană și încă 2 produse» for more; "" without lines. */
export function accountOrderTitle(lines: readonly AccountLineText[], t: ShopT): string {
  const first = lines[0];
  if (!first) return "";
  if (lines.length > 1) return t("accTitleMore", { title: first.title, n: lines.length - 1 });
  return first.quantity > 1 && !first.noQty ? `${first.title}, ${t("accPieces", { n: first.quantity })}` : first.title;
}

/** Files the browser can be shown a small picture of (`/api/shop/account/files/[id]/thumb`). */
export const ACCOUNT_THUMB_MAX_BYTES = 20 * 1024 * 1024;
const THUMB_EXT: ReadonlySet<string> = new Set(["png", "jpg", "jpeg", "webp", "tif", "tiff"]);

export function fileExt(name: string): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name);
  return m ? m[1]!.toLowerCase() : "";
}

export function accountFileHasThumb(f: { key: string; sizeBytes: number | null }): boolean {
  return THUMB_EXT.has(fileExt(f.key)) && (f.sizeBytes == null || f.sizeBytes <= ACCOUNT_THUMB_MAX_BYTES);
}
