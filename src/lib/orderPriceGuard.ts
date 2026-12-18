import { isAdmin } from "@/lib/roles";

/**
 * «Ждёт цены»: a dealer order without a price (`Order.price` NULL — a line the
 * studio prices: «Другое изделие», paper the price list does not cover, a UV /
 * sublimation print without a rate…) may be created and edited freely, but it
 * cannot go to print, be handed over or be marked paid until the studio sets
 * the price.
 *
 * The same rule holds for a staff order of any other client (the staff
 * wizard leaves the price empty when a line has none, instead of adding 0)
 * once it holds goods other than paper print ({@link isStaffGoodsOrder}).
 * Left out, as before: orders customers send themselves (print.anvi.md
 * uploads, the cabinet of a non-dealer), storefront orders, and staff orders
 * of paper print only — still priced at the counter.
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
 * Order statuses an unpriced order cannot move to: printing and every
 * status after it (ready in the workshop / studio, back in the studio, handed over).
 */
export const PRICE_REQUIRED_ORDER_STATUSES = [
  "WORKSHOP_PRINTING",
  "WORKSHOP_READY",
  "READY_IN_STUDIO",
  "RETURNED_TO_STUDIO",
  "DELIVERED",
] as const;

/** Line production statuses an unpriced order's lines cannot move to. */
export const PRICE_REQUIRED_LINE_STATUSES = ["PRINTING", "DONE"] as const;

export function orderStatusRequiresPrice(status: string | null | undefined): boolean {
  return (PRICE_REQUIRED_ORDER_STATUSES as readonly string[]).includes(status ?? "");
}

export function lineStatusRequiresPrice(status: string | null | undefined): boolean {
  return (PRICE_REQUIRED_LINE_STATUSES as readonly string[]).includes(status ?? "");
}

type PriceValue = number | string | { toString(): string } | null | undefined;

/** The line type staff may still price at the counter (a staff order of paper print only is not guarded). */
const COUNTER_PRICED_LINE_TYPE = "paper_print";

/**
 * A staff-made order (wizard of an admin / workshop account, not a storefront
 * order) with at least one line other than paper print: without a price it
 * waits for one like a dealer order.
 */
export function isStaffGoodsOrder(order: {
  source?: string | null;
  /** Role of the account that created the order (`Order.createdBy`); null = a customer / guest upload. */
  creatorRole?: string | null;
  lineProductTypes: readonly (string | null | undefined)[];
}): boolean {
  if (order.source === "shop") return false;
  if (!order.creatorRole || !isAdmin(order.creatorRole)) return false;
  return hasStaffGoodsLine(order.lineProductTypes);
}

/** A line other than paper print (an untyped row does not count). Shared with the staff wizard. */
export function hasStaffGoodsLine(lineProductTypes: readonly (string | null | undefined)[]): boolean {
  return lineProductTypes.some((t) => t != null && t !== "" && t !== COUNTER_PRICED_LINE_TYPE);
}

/** What decides whether an order without a price is «Без цены» (the price aside). */
export interface PriceGuardFacts {
  isDealerClient: boolean;
  /** {@link isStaffGoodsOrder}; absent = false. */
  staffGoodsOrder?: boolean;
}

/** A stored order row (Prisma) as {@link priceGuardFactsOf} reads it. */
export interface PriceGuardRow {
  source?: string | null;
  creator?: { role: string } | null;
  studioClient?: { isDealer: boolean } | null;
  orderLines?: readonly { productType?: string | null }[];
}

/** {@link PriceGuardFacts} of a stored order (select `source`, `creator.role`, `studioClient.isDealer`, `orderLines.productType`). */
export function priceGuardFactsOf(row: PriceGuardRow): PriceGuardFacts {
  return {
    isDealerClient: row.studioClient?.isDealer === true,
    staffGoodsOrder: isStaffGoodsOrder({
      source: row.source,
      creatorRole: row.creator?.role ?? null,
      lineProductTypes: (row.orderLines ?? []).map((l) => l.productType),
    }),
  };
}

/** True when the order may not go on without a price: a dealer's or a staff goods order. */
export function priceGuardApplies(facts: PriceGuardFacts): boolean {
  return facts.isDealerClient || facts.staffGoodsOrder === true;
}

/** An order whose price is not set yet («Без цены»): a dealer's or a staff goods order. */
export function isUnpricedOrder(order: { price: PriceValue } & PriceGuardFacts): boolean {
  return priceGuardApplies(order) && order.price == null;
}

/**
 * «Без цены» of an orders-list row (`fetchOrders` / ЦЕХ sidebar payload): `priceGuarded`
 * from the server; a payload without it (older poll) falls back to the dealer flag.
 */
export function listRowAwaitsPrice(order: {
  price?: PriceValue;
  priceGuarded?: boolean | null;
  isDealerOrder?: boolean | null;
}): boolean {
  return (order.priceGuarded ?? order.isDealerOrder === true) && order.price == null;
}

/**
 * Why a write must be refused, or null when it may go ahead. `next*` are the
 * values the write itself sets (a price typed in the same save counts).
 * Only moves count: an order already in a guarded status may be edited.
 */
export function priceGuardViolation(input: PriceGuardFacts & {
  /** Price after the write (the stored one when the write does not change it). */
  price: PriceValue;
  currentStatus?: string | null;
  nextStatus?: string | null;
  wasPaid?: boolean;
  nextPaid?: boolean | null;
}): typeof PRICE_REQUIRED_CODE | null {
  if (!isUnpricedOrder(input)) return null;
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
