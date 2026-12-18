import { lineThreadInfoForOrders } from "@/lib/comments/threadsDb";
import { priceGuardApplies, priceGuardFactsOf } from "@/lib/orderPriceGuard";
import { Prisma } from "@prisma/client";
import { chisinauDayEndExclusive, chisinauDayStart } from "@/lib/chisinauDay";
import { adminDealerUrgencyView } from "@/lib/dealerUrgency";
import { uniqueByInvoice } from "@/lib/invoice/invoiceLinks";
import { prisma } from "./prisma";
import { orderSearchSql } from "./orderSearchSql";
import { orderOwnerFilterSql } from "./orderOwnerFilterSql";
import { orderExtraFilterSql } from "./orderExtraFilterSql";
import { orderNumberPinFromSearch } from "./orderSearchScope";
import { EMPTY_ORDER_EXTRA_FILTERS, type OrderExtraFilters } from "./orderExtraFilterParams";
import { getStaffUsersMap } from "./staffUsersCache";
import { LAYOUT_ISSUE_LINE_SELECT } from "./layoutIssue";
import { buildActorNameResolver } from "./resolveActorNames";
import { fillStockLinePhotoKeys } from "./orders/stockLinePhoto";
import { ORDER_STATUSES } from "./validations";
import type { OrderStatus } from "./validations";

/**
 * Workshop sidebar feed.
 *
 * Originally built into `fetchOrdersData` and shipped on every `/api/orders`
 * response. That coupled the (frequent) main list polling cadence to the
 * (much less time-sensitive) sidebar refresh. The sidebar query is the most
 * expensive part of the orders waterfall — it adds a CTE round-trip to compute
 * IDs and, when those IDs are not already in the current page, a second
 * `findMany` plus comment / unread queries.
 *
 * This module isolates that logic so `/api/orders/workshop-sidebar` can be
 * polled on its own cadence (e.g. 30 s instead of the 10 s used for the main
 * list), while `fetchOrdersData` invokes the same helper to keep the legacy
 * `/api/orders?includeWorkshop=true` behaviour intact for integration tests.
 */
const ORDER_LIST_SELECT = {
  id: true,
  orderNumber: true,
  phone: true,
  status: true,
  assignedTo: true,
  isWorkshop: true,
  isPrio: true,
  price: true,
  isPaid: true,
  notes: true,
  issueReason: true,
  createdBy: true,
  sentToWorkshopBy: true,
  clientName: true,
  clientId: true,
  productType: true,
  mugProductSnapshot: true,
  notebookProductSnapshot: true,
  penProductSnapshot: true,
  approvalFeedback: true,
  publicToken: true,
  expiresAt: true,
  createdAt: true,
  deletedAt: true,
  needsProcurement: true,
  procurementMeta: true,
  urgencyFee: true,
  urgencyByDealerAt: true,
  urgencyFeeWaivedAt: true,
  /** «Дилер» chip in the list: the selected client is a dealer. */
  studioClient: { select: { isDealer: true } },
  /** «Без цены» of a staff goods order (`orderPriceGuard.ts`): the creator is staff. */
  creator: { select: { role: true } },
  source: true,
  // Mirror the main /api/orders include so the workshop sidebar can also
  // render the "Cont N" badge without a separate /api/orders/invoice-info
  // round-trip. Filter to issued invoices only (DRAFTs have null `number`).
  invoiceLineItems: {
    where: { invoice: { number: { not: null } } },
    select: {
      id: true,
      invoice: { select: { id: true, number: true } },
    },
  },
} as const satisfies Prisma.OrderSelect;

const ORDER_LINE_LIST_SELECT = {
  id: true,
  orderId: true,
  sortOrder: true,
  productType: true,
  mugProductSnapshot: true,
  notebookProductSnapshot: true,
  stockVariantId: true,
  penProductSnapshot: true,
  largeFormatMaterialId: true,
  largeFormatLineData: true,
  // The panel renders the same line summaries as the main list (UV item / zones,
  // DTF, sublimation, sheets, shop print, «Набор» badge + set grouping).
  sheetPaperId: true,
  businessCardLineData: true,
  dtfLineData: true,
  uvLineData: true,
  sublimationLineData: true,
  shopLineData: true,
  customItemData: true,
  setData: true,
  productionStatus: true,
  ...LAYOUT_ISSUE_LINE_SELECT,
} as const satisfies Prisma.OrderLineSelect;

const ORDER_FILE_LIST_SELECT = {
  id: true,
  orderId: true,
  orderLineId: true,
  fileUrl: true,
  fileName: true,
  copies: true,
  color: true,
  paperType: true,
  pageCount: true,
} as const satisfies Prisma.FileSelect;

const WORKSHOP_SIDEBAR_STATUSES: OrderStatus[] = [
  "SENT_TO_WORKSHOP",
  "WORKSHOP_PRINTING",
  "WORKSHOP_READY",
];

export interface WorkshopSidebarUser {
  id: string;
  name: string;
  role: string;
}

export interface WorkshopSidebarParams {
  search?: string;
  onlyMine?: boolean;
  /** Raw `createdBy` param — same «Кто создал» filter as the main list. */
  createdBy?: string;
  /** Raw `client` param — same «Клиент / дилер» filter as the main list. */
  client?: string;
  needsProcurementOnly?: boolean;
  statuses?: OrderStatus[];
  dateFrom?: string;
  dateTo?: string;
  /** «Ещё фильтры» — same as the main list (already validated). */
  extra?: OrderExtraFilters;
}

export interface WorkshopSidebarResult {
  workshopOrders: Record<string, unknown>[];
}

export async function fetchWorkshopSidebarData(
  user: WorkshopSidebarUser,
  params: WorkshopSidebarParams = {},
): Promise<WorkshopSidebarResult> {
  const search = params.search?.trim() ?? "";
  const onlyMine = params.onlyMine ?? false;
  const needsProcurementOnly = params.needsProcurementOnly ?? false;
  const dateFrom = params.dateFrom?.trim() ?? "";
  const dateTo = params.dateTo?.trim() ?? "";

  const validStatuses = new Set<string>(ORDER_STATUSES as readonly string[]);
  const selectedStatuses: OrderStatus[] = (params.statuses ?? []).filter(
    (s) => validStatuses.has(s),
  ) as OrderStatus[];
  const wsStatusList =
    selectedStatuses.length > 0
      ? selectedStatuses.filter((s) =>
          (WORKSHOP_SIDEBAR_STATUSES as string[]).includes(s),
        )
      : WORKSHOP_SIDEBAR_STATUSES;

  // Same as the main list: an order-number search shows that order whatever the
  // filters (here: if it is in the workshop at all).
  const pin = orderNumberPinFromSearch(search);
  if (wsStatusList.length === 0 && pin == null) {
    return { workshopOrders: [] };
  }

  let searchFilter = orderSearchSql(search);
  let ownerFilter = await orderOwnerFilterSql(user.id, {
    createdBy: params.createdBy,
    client: params.client,
    onlyMine,
  });
  // Days are Chișinău calendar days, not UTC ones.
  const dateFromStart = chisinauDayStart(dateFrom);
  const dateToEnd = chisinauDayEndExclusive(dateTo);
  let dateFromFilter = dateFromStart
    ? Prisma.sql`AND created_at >= ${dateFromStart}`
    : Prisma.sql``;
  let dateToFilter = dateToEnd
    ? Prisma.sql`AND created_at < ${dateToEnd}`
    : Prisma.sql``;
  let needsProcurementFilter = needsProcurementOnly
    ? Prisma.sql`AND needs_procurement = true`
    : Prisma.sql``;
  let extraFilter = orderExtraFilterSql(user.id, params.extra ?? EMPTY_ORDER_EXTRA_FILTERS);
  let queryStatuses = wsStatusList;
  if (pin != null) {
    // `AND (pinned OR (selected statuses AND search AND filters))` in the search slot.
    const filtered =
      wsStatusList.length > 0
        ? Prisma.sql`(status = ANY(${wsStatusList}) ${searchFilter} ${ownerFilter} ${dateFromFilter} ${dateToFilter} ${needsProcurementFilter} ${extraFilter})`
        : Prisma.sql`false`;
    searchFilter = Prisma.sql`AND (order_number = ${pin} OR ${filtered})`;
    ownerFilter = dateFromFilter = dateToFilter = needsProcurementFilter = extraFilter = Prisma.empty;
    queryStatuses = WORKSHOP_SIDEBAR_STATUSES;
  }

  const wsRows = await prisma.$queryRaw<Array<{ id: string }>>`
    WITH ws_orders AS (
      SELECT id, is_prio, created_at
      FROM orders
      WHERE deleted_at IS NULL
        AND is_workshop = true
        AND status = ANY(${queryStatuses})
        ${searchFilter}
        ${ownerFilter}
        ${dateFromFilter}
        ${dateToFilter}
        ${needsProcurementFilter}${extraFilter}
    ),
    unread_orders AS (
      SELECT DISTINCT c.order_id
      FROM comments c
      JOIN ws_orders wo ON wo.id = c.order_id
      LEFT JOIN comment_reads cr
        ON cr.order_id = c.order_id AND cr.user_id = ${user.id}
      WHERE cr.read_at IS NULL OR c.created_at > cr.read_at
    )
    SELECT wo.id
    FROM ws_orders wo
    LEFT JOIN unread_orders u ON u.order_id = wo.id
    ORDER BY wo.is_prio DESC,
             (u.order_id IS NOT NULL) DESC,
             wo.created_at DESC,
             wo.id DESC
  `;

  const wsIds = wsRows.map((r) => r.id);
  if (wsIds.length === 0) {
    return { workshopOrders: [] };
  }

  const [orders, commentCounts, unreadRows, usersMap, lineThreadsByOrder] = await Promise.all([
    prisma.order.findMany({
      where: { id: { in: wsIds } },
      select: {
        ...ORDER_LIST_SELECT,
        files: { select: ORDER_FILE_LIST_SELECT },
        orderLines: {
          orderBy: { sortOrder: "asc" },
          select: ORDER_LINE_LIST_SELECT,
        },
      },
    }),
    prisma.comment.groupBy({
      by: ["orderId"],
      where: { orderId: { in: wsIds } },
      _count: { id: true },
    }),
    prisma.$queryRaw<Array<{ order_id: string; cnt: bigint }>>`
      SELECT c.order_id, COUNT(*)::bigint AS cnt
      FROM comments c
      LEFT JOIN comment_reads cr
        ON cr.order_id = c.order_id AND cr.user_id = ${user.id}
      WHERE c.order_id = ANY(${wsIds})
        AND (cr.read_at IS NULL OR c.created_at > cr.read_at)
      GROUP BY c.order_id
    `,
    getStaffUsersMap(),
    // «Ветка · N» / «Решено» chips on the ЦЕХ column line cards.
    lineThreadInfoForOrders(wsIds),
  ]);

  const totalMap = new Map(commentCounts.map((c) => [c.orderId, c._count.id]));
  const unreadCounts = new Map(
    unreadRows.map((r) => [r.order_id, Number(r.cnt)]),
  );
  const idIndex = new Map(wsIds.map((id, i) => [id, i]));
  orders.sort((a, b) => (idIndex.get(a.id) ?? 0) - (idIndex.get(b.id) ?? 0));

  const [actorName] = await Promise.all([
    buildActorNameResolver(
      usersMap,
      orders.flatMap((o) => [o.createdBy, o.sentToWorkshopBy, o.assignedTo]),
    ),
    // Sublimation / UV stock items: photo for the item plate (photos only, no prices).
    fillStockLinePhotoKeys(prisma, orders.flatMap((o) => o.orderLines)),
  ]);

  const enriched = orders.map((o) => {
    // Same `invoiceLinks` reshape as in `fetchOrdersData` so the public
    // payload contract is identical for the main list and the sidebar.
    const { invoiceLineItems, price, urgencyFee, urgencyByDealerAt, urgencyFeeWaivedAt, studioClient, creator, ...rest } = o;
    return {
      ...rest,
      isDealerOrder: studioClient?.isDealer === true,
      /** «Без цены» while `price` is empty: a dealer's or a staff goods order (`orderPriceGuard.ts`). */
      priceGuarded: priceGuardApplies(priceGuardFactsOf({ source: o.source, creator, studioClient, orderLines: o.orderLines })),
      dealerUrgency: adminDealerUrgencyView({ urgencyFee, urgencyByDealerAt, urgencyFeeWaivedAt }),
      // Mirror `fetchOrdersData`: serialise `Order.price` (Prisma.Decimal)
      // as a plain number for the client list payload.
      price: price == null ? null : Number(price.toString()),
      assignedToName: actorName(o.assignedTo),
      createdByName: actorName(o.createdBy),
      sentToWorkshopByName: actorName(o.sentToWorkshopBy),
      commentCount: totalMap.get(o.id) ?? 0,
      unreadCommentCount: unreadCounts.get(o.id) ?? 0,
      lineThreads: lineThreadsByOrder.get(o.id),
      comments: [],
      invoiceLinks: uniqueByInvoice(invoiceLineItems).map((li) => ({
        id: li.id,
        invoice: { id: li.invoice.id, number: li.invoice.number },
      })),
    };
  });

  return { workshopOrders: enriched as unknown as Record<string, unknown>[] };
}
