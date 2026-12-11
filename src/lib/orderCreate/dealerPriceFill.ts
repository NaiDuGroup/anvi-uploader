import "server-only";
import type { ResolvedAdminOrderLine } from "@/lib/adminOrderCreateHelpers";
import { priceWithUrgencyFee } from "@/lib/dealerUrgency";
import { dealerFreeLines, dealerLineTotalsMdl, dealerOrderTotalMdl } from "./dealerLinePrices";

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
