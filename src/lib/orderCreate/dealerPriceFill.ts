import "server-only";
import type { ResolvedAdminOrderLine } from "@/lib/adminOrderCreateHelpers";
import { priceWithUrgencyFee } from "@/lib/dealerUrgency";
import {
  dealerFreeLines,
  dealerLineTotalsMdl,
  dealerOrderTotalMdl,
  dealerStoredLineTotalsMdl,
  type StoredDealerPriceLine,
} from "./dealerLinePrices";

/**
 * Staff edit of a dealer's order (`PATCH /api/admin/orders/[id]`): when the
 * order would be saved without a price but every line now has one (the
 * studio set the price of the «Другое изделие» / unpriced lines), the order
 * price is the dealer line sum (+ a charged dealer urgency fee), as on
 * creation. A price the staff typed is never replaced; non-dealer orders and
 * orders with a line still unpriced keep the price they were given (null).
 */
export async function fillDealerOrderPrice(params: {
  /** Stored price the save would write (goods + fee), null = none. */
  price: number | null;
  isDealerClient: boolean;
  resolved: ResolvedAdminOrderLine[];
  chargedUrgencyFeeMdl: number;
}): Promise<number | null> {
  if (params.price != null || !params.isDealerClient || params.resolved.length === 0) return params.price;
  const totals = await dealerLineTotalsMdl(params.resolved, new Map());
  const goods = dealerOrderTotalMdl(totals, dealerFreeLines(params.resolved));
  if (goods == null) return null;
  return priceWithUrgencyFee(goods, params.chargedUrgencyFeeMdl > 0 ? params.chargedUrgencyFeeMdl : null);
}

/** Two ways of adding up the same lines may differ by rounding. */
const SAME_PRICE_MDL = 0.05;
const samePrice = (a: number | null, b: number | null): boolean =>
  a != null && b != null && Math.abs(a - b) < SAME_PRICE_MDL;

/**
 * Staff edit that leaves a dealer's line without a price (a second side with no
 * dealer surcharge, a new paper line…): an order price that was just the sum
 * of the lines does not cover the new line, so it goes empty («Ждёт цены») and
 * the order cannot print until the studio prices it.
 *
 * Kept: a price typed in this edit (`typed`, or a figure that is neither the
 * stored price nor the sum of the lines that still have one — requests
 * without the flag), a stored price that was not the line sum (the staff set
 * it earlier), and any price while every line has one (a manual line price
 * counts). All prices are goods, without the urgency fee.
 */
export async function keepOrClearDealerPrice(params: {
  /** Goods price the save would write. */
  price: number | null;
  typed: boolean;
  isDealerClient: boolean;
  resolved: ResolvedAdminOrderLine[];
  stored: { goodsPrice: number | null; lines: readonly StoredDealerPriceLine[] };
}): Promise<number | null> {
  const { price, stored } = params;
  if (price == null || params.typed || !params.isDealerClient) return price;
  const free = dealerFreeLines(params.resolved);
  const totals = await dealerLineTotalsMdl(params.resolved, new Map());
  if (dealerOrderTotalMdl(totals, free) != null) return price;
  const pricedSum: number = totals.reduce<number>((sum, t, i) => (free[i] ? sum : sum + (t ?? 0)), 0);
  if (!samePrice(price, stored.goodsPrice) && !samePrice(price, pricedSum)) return price;
  const before = await dealerStoredLineTotalsMdl(stored.lines);
  // A set's box is stored as 0 («inside the set price»), an unpriced line as null.
  const storedSum = dealerOrderTotalMdl(before, before.map((t) => t === 0));
  return samePrice(stored.goodsPrice, storedSum) ? null : price;
}
