import { Prisma } from "@prisma/client";
import { chisinauDayEndExclusive, chisinauDayStart } from "@/lib/chisinauDay";
import { orderOwnerFilterSql } from "./orderOwnerFilterSql";
import { orderExtraFilterSql } from "./orderExtraFilterSql";
import {
  EMPTY_ORDER_EXTRA_FILTERS,
  orderExtraFiltersFromParams,
  type OrderExtraFilters,
} from "./orderExtraFilterParams";
import { ORDER_STATUSES } from "./validations";
import type { OrderStatus } from "./validations";

/**
 * «Без цены» (`orderPriceGuard.ts` in SQL, on `orders`): no price, not cancelled,
 * and a dealer's order — or a staff-made one (admin / workshop account, not the
 * storefront) with a line other than paper print (`isStaffGoodsOrder`).
 */
export const unpricedOrderSql = Prisma.sql`(orders.price IS NULL AND orders.cancelled_at IS NULL AND (
  EXISTS (SELECT 1 FROM clients c WHERE c.id = orders.client_id AND c.is_dealer = true)
  OR (
    orders.source <> 'shop'
    AND EXISTS (SELECT 1 FROM users u WHERE u.id = orders.created_by AND u.role IN ('admin', 'superadmin', 'workshop'))
    AND EXISTS (SELECT 1 FROM order_lines ol WHERE ol.order_id = orders.id AND ol.product_type <> 'paper_print')
  )
))`;

/** Filters of the admin orders list besides the search (raw request values). */
export interface OrderListFilterParams {
  /** Legacy «Мои заказы» checkbox (= `createdBy: "mine"` when `createdBy` is empty). */
  onlyMine?: boolean;
  /** «Кто создал»: raw `createdBy` param (`mine|dealers|shop|guests|<userId>`). */
  createdBy?: string;
  /** «Клиент / дилер»: raw `client` param (`dealers|<clientId>`). */
  client?: string;
  hideDelivered?: boolean;
  needsProcurementOnly?: boolean;
  /** Only orders with a «Нужен макет» line. */
  needsLayoutOnly?: boolean;
  /** «Без цены»: only dealer / staff goods orders the studio has not priced yet ({@link unpricedOrderSql}). */
  noPriceOnly?: boolean;
  statuses?: OrderStatus[];
  dateFrom?: string;
  dateTo?: string;
  /** «Ещё фильтры»: type / urgency / payment / delivery / «Передал в цех» (already validated). */
  extra?: OrderExtraFilters;
}

/**
 * `AND …` fragments (empty when off) of every list filter on `orders`: the
 * orders list (`fetchOrdersData`) and the «hidden by filters» count of a search
 * (`fetchOrderSearchHiddenCount`) build them here, so both always agree.
 */
export async function orderListFilterSql(userId: string, params: OrderListFilterParams) {
  const onlyMine = params.onlyMine ?? false;
  const createdBy = params.createdBy?.trim() ?? "";
  const client = params.client?.trim() ?? "";
  const hideDelivered = params.hideDelivered ?? false;
  const needsProcurementOnly = params.needsProcurementOnly ?? false;
  const needsLayoutOnly = params.needsLayoutOnly ?? false;
  const noPriceOnly = params.noPriceOnly ?? false;
  const dateFrom = params.dateFrom?.trim() ?? "";
  const dateTo = params.dateTo?.trim() ?? "";
  const extra = params.extra ?? EMPTY_ORDER_EXTRA_FILTERS;

  const validStatuses = new Set<string>(ORDER_STATUSES as readonly string[]);
  const selectedStatuses: OrderStatus[] = (params.statuses ?? []).filter(
    (s) => validStatuses.has(s),
  ) as OrderStatus[];

  // «Кто создал» + «Клиент / дилер» (legacy `onlyMine` = «Мои»).
  const ownerFilter = await orderOwnerFilterSql(userId, { createdBy, client, onlyMine });
  const hideDeliveredFilter = hideDelivered
    ? Prisma.sql`AND status != 'DELIVERED'`
    : Prisma.sql``;
  const statusFilter =
    selectedStatuses.length > 0
      ? Prisma.sql`AND status = ANY(${selectedStatuses})`
      : Prisma.sql``;
  // Days are Chișinău calendar days, not UTC ones.
  const dateFromStart = chisinauDayStart(dateFrom);
  const dateToEnd = chisinauDayEndExclusive(dateTo);
  const dateFromFilter = dateFromStart
    ? Prisma.sql`AND created_at >= ${dateFromStart}`
    : Prisma.sql``;
  const dateToFilter = dateToEnd
    ? Prisma.sql`AND created_at < ${dateToEnd}`
    : Prisma.sql``;
  const needsProcurementFilter = needsProcurementOnly
    ? Prisma.sql`AND needs_procurement = true`
    : Prisma.sql``;

  const needsLayoutFilter = needsLayoutOnly
    ? Prisma.sql`AND EXISTS (SELECT 1 FROM order_lines ol WHERE ol.order_id = orders.id AND ol.production_status = 'NEEDS_LAYOUT')`
    : Prisma.sql``;
  const noPriceFilter = noPriceOnly ? Prisma.sql`AND ${unpricedOrderSql}` : Prisma.sql``;
  const extraFilter = orderExtraFilterSql(userId, extra);

  return {
    selectedStatuses,
    ownerFilter,
    hideDeliveredFilter,
    statusFilter,
    dateFromFilter,
    dateToFilter,
    needsProcurementFilter,
    needsLayoutFilter,
    noPriceFilter,
    extraFilter,
    /** Every fragment above, in WHERE order. */
    all: [
      ownerFilter,
      hideDeliveredFilter,
      statusFilter,
      dateFromFilter,
      dateToFilter,
      needsProcurementFilter,
      needsLayoutFilter,
      noPriceFilter,
      extraFilter,
    ],
  };
}

/** The list filters of a `/api/orders…` query string (same keys as `GET /api/orders`). */
export function orderListFilterParamsFromSearch(searchParams: URLSearchParams): OrderListFilterParams {
  const statusesParam = searchParams.get("statuses")?.trim() ?? "";
  return {
    onlyMine: searchParams.get("onlyMine") === "true",
    createdBy: searchParams.get("createdBy") ?? "",
    client: searchParams.get("client") ?? "",
    hideDelivered: searchParams.get("hideDelivered") === "true",
    needsProcurementOnly: searchParams.get("needsProcurement") === "true",
    needsLayoutOnly: searchParams.get("needsLayout") === "true",
    noPriceOnly: searchParams.get("noPrice") === "true",
    statuses: statusesParam ? (statusesParam.split(",") as OrderStatus[]) : [],
    dateFrom: searchParams.get("dateFrom") ?? "",
    dateTo: searchParams.get("dateTo") ?? "",
    extra: orderExtraFiltersFromParams(searchParams),
  };
}
