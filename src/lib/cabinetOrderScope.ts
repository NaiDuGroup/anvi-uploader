import type { Prisma } from "@prisma/client";
import { UNPAID_SHOP_ORDER_WHERE } from "@/lib/shop/orderFlags";

/**
 * Orders the cabinet shows (list, detail, chat, file preview): live orders
 * plus orders the dealer cancelled. A dealer cancel soft-deletes the order
 * (`deletedAt`, so it leaves debt, boards and queues) but keeps
 * `cancelledAt`, and the cabinet keeps showing it greyed as «Отменён».
 * Orders deleted by the staff stay hidden. Combine with the owner filter
 * (`clientId`) and `NOT: UNPAID_SHOP_ORDER_WHERE`.
 */
export const CABINET_VISIBLE_ORDER_WHERE = {
  OR: [{ deletedAt: null }, { cancelledAt: { not: null } }],
} as const satisfies Prisma.OrderWhereInput;

/**
 * The customer's orders as the cabinet LIST shows them: visible (above) and
 * not an unpaid storefront order. One rule for the list, its «Новые
 * сообщения» chip / filter, the header badge, the toast and the order banner,
 * so they always agree and a notice never links to an order the list hides.
 */
export function cabinetListedOrdersWhere(clientId: string): Prisma.OrderWhereInput {
  return { clientId, ...CABINET_VISIBLE_ORDER_WHERE, NOT: UNPAID_SHOP_ORDER_WHERE };
}
