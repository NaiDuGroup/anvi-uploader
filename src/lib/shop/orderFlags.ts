import type { Prisma } from "@prisma/client";

/**
 * Storefront order flags shared by the admin, the cabinet and the debt
 * aggregates. Pure (client-safe; the Prisma import is type-only).
 */

/** Prefix of `Order.notes` for orders placed while the fake `test` payment provider runs. */
export const SHOP_TEST_ORDER_NOTE_PREFIX = "[ТЕСТ сайт]";

/**
 * A storefront test order: created while the test payment provider was active
 * (`paymentProvider='test'`, notes prefixed with {@link SHOP_TEST_ORDER_NOTE_PREFIX}).
 * Such orders deduct no stock and are not linked to a registry client.
 */
export function isShopTestOrder(order: {
  source?: string | null;
  paymentProvider?: string | null;
  notes?: string | null;
}): boolean {
  if (order.source !== "shop") return false;
  return order.paymentProvider === "test" || (order.notes ?? "").startsWith(SHOP_TEST_ORDER_NOTE_PREFIX);
}

/** `Order.paymentProvider` of storefront orders paid at hand-over («Оплата при получении»). */
export const SHOP_ON_DELIVERY_PROVIDER = "on_delivery";

/**
 * A storefront order paid on delivery (cash / card at hand-over): placed while
 * «Оплата только при получении» was on. It goes to work at once, like a studio
 * order; staff mark it paid by hand (DELIVERED does not).
 */
export function isPayOnDeliveryShopOrder(order: { source?: string | null; paymentProvider?: string | null }): boolean {
  return order.source === "shop" && order.paymentProvider === SHOP_ON_DELIVERY_PROVIDER;
}

/**
 * A storefront order whose online payment has not gone through (yet).
 * Pay-on-delivery orders are not: they are owed like studio orders.
 */
export function isUnpaidShopOrder(order: {
  source?: string | null;
  paymentStatus?: string | null;
  paymentProvider?: string | null;
}): boolean {
  return order.source === "shop" && order.paymentStatus !== "paid" && !isPayOnDeliveryShopOrder(order);
}

/**
 * Prisma condition matching unpaid storefront orders. They are prepaid online:
 * until the payment goes through they are not the client's debt and do not
 * show in the dealer cabinet. Use as `{ ..., NOT: UNPAID_SHOP_ORDER_WHERE }`.
 * Pay-on-delivery orders are not matched (`paymentProvider` null is kept in:
 * SQL `<>` alone would drop it).
 */
export const UNPAID_SHOP_ORDER_WHERE = {
  source: "shop",
  paymentStatus: { not: "paid" },
  OR: [{ paymentProvider: null }, { paymentProvider: { not: SHOP_ON_DELIVERY_PROVIDER } }],
} as const satisfies Prisma.OrderWhereInput;

/**
 * Whether an order adds to the client's debt («De plată»): not paid by staff
 * (`isPaid=false`) and not an unpaid storefront order.
 */
export function countsTowardClientDebt(order: {
  isPaid: boolean;
  source?: string | null;
  paymentStatus?: string | null;
  paymentProvider?: string | null;
}): boolean {
  return !order.isPaid && !isUnpaidShopOrder(order);
}

/** Why a storefront order cannot be opened in the admin order wizard (null = it can). */
export type ShopOrderEditBlockCode =
  | "test_order"
  | "paid_online"
  | "online_payment"
  | "paid_on_delivery"
  | "in_workshop"
  | "finished";

export interface ShopOrderEditBlock {
  code: ShopOrderEditBlockCode;
  /** Staff text (admin UI, Russian). */
  message: string;
}

/** Studio statuses in which a storefront order may still be edited in the wizard. */
const SHOP_EDITABLE_ORDER_STATUSES: ReadonlySet<string> = new Set(["NEW", "IN_PROGRESS", "ISSUE"]);
/** Line production statuses of work not yet started. */
const SHOP_EDITABLE_LINE_STATUSES: ReadonlySet<string> = new Set(["WAITING", "NEEDS_LAYOUT"]);

const SHOP_EDIT_TAIL = "Статус, оплату, заметки и трек-номер меняйте в списке заказов.";

export const SHOP_ORDER_EDIT_BLOCK_MESSAGES: Readonly<Record<ShopOrderEditBlockCode, string>> = {
  test_order: `Тестовый заказ сайта нельзя редактировать в мастере: он не списывал склад. ${SHOP_EDIT_TAIL}`,
  paid_online: `Заказ сайта оплачен клиентом онлайн: сумма уже списана с карты, мастер её изменил бы. ${SHOP_EDIT_TAIL}`,
  online_payment:
    `Заказ сайта с онлайн-оплатой: клиент может в любой момент оплатить прежнюю сумму по ссылке, поэтому в мастере его не меняют. ${SHOP_EDIT_TAIL}`,
  paid_on_delivery:
    `Заказ сайта уже отмечен оплаченным: деньги получены, мастер изменил бы сумму. Если заказ нужно исправить, сначала снимите отметку «Оплачен». ${SHOP_EDIT_TAIL}`,
  in_workshop: `Заказ сайта уже в работе в цеху: позиции отправлены в печать. ${SHOP_EDIT_TAIL}`,
  finished: `Заказ сайта уже готов или выдан. ${SHOP_EDIT_TAIL}`,
};

/**
 * Whether the staff may open a storefront order in the admin order wizard.
 * Allowed only for a pay-on-delivery order not yet marked paid, while the work
 * has not started. An online-payment order is never edited, paid or not: the
 * buyer may pay the old amount at any moment (`restartShopPayment` reads the
 * price without a lock), so a new price could never be trusted. Order in
 * a studio status (NEW / IN_PROGRESS / ISSUE), not sent to the workshop, and
 * every line still WAITING / NEEDS_LAYOUT. The save keeps the delivery and
 * the promo discount in the price and takes stock by delta
 * (`src/lib/shop/shopOrderEdit.ts`). Non-shop orders: always null.
 */
export function shopOrderEditBlock(order: {
  source?: string | null;
  paymentProvider?: string | null;
  paymentStatus?: string | null;
  isPaid?: boolean | null;
  notes?: string | null;
  status?: string | null;
  isWorkshop?: boolean | null;
  /** Leave out when not loaded (list rows): only the order status is checked then. */
  orderLines?: readonly { productionStatus?: string | null }[];
}): ShopOrderEditBlock | null {
  if (order.source !== "shop") return null;
  const block = (code: ShopOrderEditBlockCode): ShopOrderEditBlock => ({ code, message: SHOP_ORDER_EDIT_BLOCK_MESSAGES[code] });
  if (isShopTestOrder(order)) return block("test_order");
  if (order.paymentProvider !== SHOP_ON_DELIVERY_PROVIDER) {
    return block(order.paymentStatus === "paid" || order.paymentStatus === "refunded" ? "paid_online" : "online_payment");
  }
  if (order.isPaid === true || order.paymentStatus === "paid") return block("paid_on_delivery");
  const status = order.status ?? "NEW";
  if (status === "READY_IN_STUDIO" || status === "RETURNED_TO_STUDIO" || status === "DELIVERED") return block("finished");
  if (!SHOP_EDITABLE_ORDER_STATUSES.has(status) || order.isWorkshop === true) return block("in_workshop");
  if ((order.orderLines ?? []).some((l) => !SHOP_EDITABLE_LINE_STATUSES.has(l.productionStatus ?? "WAITING"))) {
    return block("in_workshop");
  }
  return null;
}

/**
 * What a storefront order's price holds besides its lines: delivery − promo
 * discount (`price = lines + delivery − discount`). The admin wizard edits the
 * lines' price; the server adds this back on save.
 */
export function shopOrderPriceExtrasMdl(order: {
  source?: string | null;
  deliveryPriceMdl?: number | string | { toString(): string } | null;
  promoDiscountMdl?: number | string | { toString(): string } | null;
}): number {
  if (order.source !== "shop") return 0;
  const num = (v: number | string | { toString(): string } | null | undefined): number => {
    if (v == null) return 0;
    const n = Number(typeof v === "number" ? v : v.toString());
    return Number.isFinite(n) ? n : 0;
  };
  return Math.round((num(order.deliveryPriceMdl) - num(order.promoDiscountMdl)) * 100) / 100;
}

/** Head of the storefront checkout's auto notes (see `buildShopStaffNotes`): «Сайт · Самовывоз…». */
const SHOP_AUTO_NOTE_HEAD = "Сайт · ";
/** Rows the checkout writes after the head: «1) …», «…и ещё 3 позиции», «Промокод X: −50 MDL». */
const SHOP_AUTO_NOTE_ROW = /^(\d+\) |…и ещё \d+ |Промокод )/;
/** A customer's own line note inside an auto row: «1) Баннер … — прим.: срочно». */
const SHOP_AUTO_NOTE_COMMENT = / — прим\.: (.+)$/;

export interface ShopOrderNotesParts {
  /** The notes start with the checkout's auto summary («Сайт · …», optionally after the test prefix). */
  auto: boolean;
  /** The auto summary as written (head + line rows), for a muted one-liner / tooltip. */
  summary: string;
  /** Customer line notes found in the auto rows («прим.: …»). */
  comments: string[];
  /** Any other lines (staff-written): shown as a normal sticky note. */
  extra: string[];
}

/**
 * Splits a storefront order's `notes` into the checkout's auto summary (it repeats
 * the lines and the delivery strip), the customer's own line notes, and anything
 * staff added. Non-auto notes come back as `auto: false` with every line in `extra`.
 */
export function splitShopOrderNotes(notes: string | null | undefined): ShopOrderNotesParts {
  const text = (notes ?? "").trim();
  const body = text.startsWith(SHOP_TEST_ORDER_NOTE_PREFIX)
    ? text.slice(SHOP_TEST_ORDER_NOTE_PREFIX.length).trimStart()
    : text;
  const lines = body.split("\n");
  if (!body.startsWith(SHOP_AUTO_NOTE_HEAD)) {
    return { auto: false, summary: "", comments: [], extra: text ? text.split("\n") : [] };
  }
  const summary: string[] = [lines[0]!];
  const comments: string[] = [];
  const extra: string[] = [];
  for (const raw of lines.slice(1)) {
    const line = raw.trim();
    if (!line) continue;
    if (SHOP_AUTO_NOTE_ROW.test(line)) {
      summary.push(line);
      const m = SHOP_AUTO_NOTE_COMMENT.exec(line);
      if (m) comments.push(m[1]!.trim());
    } else {
      extra.push(line);
    }
  }
  return { auto: true, summary: summary.join("\n"), comments, extra };
}

/**
 * Storefront order price after a staff edit of its lines: lines + delivery −
 * promo discount, never below 0. A fixed promo bigger than what is left is
 * applied only up to it (`discountMdl` is what the order then records, so the
 * buyer's page still adds up: subtotal = price − delivery + discount).
 */
export function shopOrderPriceFromLines(
  linesMdl: number,
  order: {
    deliveryPriceMdl?: number | string | { toString(): string } | null;
    promoDiscountMdl?: number | string | { toString(): string } | null;
  },
): { priceMdl: number; discountMdl: number } {
  const num = (v: number | string | { toString(): string } | null | undefined): number => {
    if (v == null) return 0;
    const n = Number(typeof v === "number" ? v : v.toString());
    return Number.isFinite(n) ? n : 0;
  };
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const delivery = num(order.deliveryPriceMdl);
  const discount = Math.max(0, num(order.promoDiscountMdl));
  const applied = r2(Math.min(discount, Math.max(0, linesMdl + delivery)));
  return { priceMdl: Math.max(0, r2(linesMdl + delivery - applied)), discountMdl: applied };
}
