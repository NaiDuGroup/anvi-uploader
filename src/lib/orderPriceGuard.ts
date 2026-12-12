/**
 * «Ждёт цены»: a dealer order without a price (`Order.price` NULL — a line the
 * studio prices: «Другое изделие», paper the price list does not cover, a UV /
 * sublimation print without a rate…) may be created and edited freely, but it
 * cannot go to print, be handed over or be marked paid until the studio sets
 * the price. Other customers' orders are not affected.
 *
 * Pure and client-safe: the server checks every status / payment write with
 * it; the orders list (status menu, «оплачен» chip) and the workshop board
 * (status menu, «Печатается» / «Готово» line buttons) disable those actions
 * with the hint «Сначала назначьте цену заказа».
 */

/** API error code; the body's `error` carries {@link PRICE_REQUIRED_MESSAGE} for the toast. */
export const PRICE_REQUIRED_CODE = "price_required";
export const PRICE_REQUIRED_MESSAGE = "Сначала назначьте цену заказа";

/**
 * Order statuses an unpriced dealer order cannot move to: printing and every
 * status after it (ready in the workshop / studio, back in the studio, handed over).
 */
export const PRICE_REQUIRED_ORDER_STATUSES = [
  "WORKSHOP_PRINTING",
  "WORKSHOP_READY",
  "READY_IN_STUDIO",
  "RETURNED_TO_STUDIO",
  "DELIVERED",
] as const;

/** Line production statuses an unpriced dealer order's lines cannot move to. */
export const PRICE_REQUIRED_LINE_STATUSES = ["PRINTING", "DONE"] as const;

export function orderStatusRequiresPrice(status: string | null | undefined): boolean {
  return (PRICE_REQUIRED_ORDER_STATUSES as readonly string[]).includes(status ?? "");
}

export function lineStatusRequiresPrice(status: string | null | undefined): boolean {
  return (PRICE_REQUIRED_LINE_STATUSES as readonly string[]).includes(status ?? "");
}

type PriceValue = number | string | { toString(): string } | null | undefined;

/** A dealer order whose price is not set yet («Без цены»). */
export function isUnpricedDealerOrder(order: { price: PriceValue; isDealerClient: boolean }): boolean {
  return order.isDealerClient && order.price == null;
}

/**
 * Why a write must be refused, or null when it may go ahead. `next*` are the
 * values the write itself sets (a price typed in the same save counts).
 * Only moves count: an order already in a guarded status may be edited.
 */
export function priceGuardViolation(input: {
  isDealerClient: boolean;
  /** Price after the write (the stored one when the write does not change it). */
  price: PriceValue;
  currentStatus?: string | null;
  nextStatus?: string | null;
  wasPaid?: boolean;
  nextPaid?: boolean | null;
}): typeof PRICE_REQUIRED_CODE | null {
  if (!isUnpricedDealerOrder({ price: input.price, isDealerClient: input.isDealerClient })) return null;
  if (
    input.nextStatus != null &&
    input.nextStatus !== input.currentStatus &&
    orderStatusRequiresPrice(input.nextStatus)
  ) {
    return PRICE_REQUIRED_CODE;
  }
  if (input.nextPaid === true && input.wasPaid !== true) return PRICE_REQUIRED_CODE;
  return null;
}

export class PriceRequiredError extends Error {
  readonly code = PRICE_REQUIRED_CODE;
  constructor(readonly orderIds: string[] = []) {
    super(PRICE_REQUIRED_MESSAGE);
    this.name = "PriceRequiredError";
  }
}

/** JSON body of the 409 answer (`error` is what the global API toast shows). */
export function priceRequiredBody(orderIds?: readonly string[]): { error: string; code: string; orderIds?: string[] } {
  return {
    error: PRICE_REQUIRED_MESSAGE,
    code: PRICE_REQUIRED_CODE,
    ...(orderIds && orderIds.length > 0 ? { orderIds: [...orderIds] } : {}),
  };
}
