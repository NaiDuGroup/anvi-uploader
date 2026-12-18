import { getUnseenMentionOrderIds } from "@/lib/comments/mentionsDb";
import { priceGuardApplies, priceGuardFactsOf } from "@/lib/orderPriceGuard";
import { lineThreadInfoForOrders } from "@/lib/comments/threadsDb";
import { Prisma } from "@prisma/client";
import { adminDealerUrgencyView } from "@/lib/dealerUrgency";
import { uniqueByInvoice } from "@/lib/invoice/invoiceLinks";
import { fillDtfGarmentNames } from "@/lib/dtf/dtfGarmentNames";
import { fillStockLinePhotoKeys } from "@/lib/orders/stockLinePhoto";
import { prisma, prismaCachesPreparedStatements } from "./prisma";
import { orderListFilterSql } from "./orderListFilterSql";
import {
  mergePinnedPage,
  orderNumberPinFromSearch,
  orderListSearchSql,
  orderPinLookupSql,
  pinnedPageWindow,
} from "./orderSearchScope";
import { EMPTY_ORDER_EXTRA_FILTERS, type OrderExtraFilters } from "./orderExtraFilterParams";
import {
  DEFAULT_ORDER_PAGE_SIZE,
  normalizeOrderPageLimit,
} from "./orderPagination";
import { getStaffUsersMap } from "./staffUsersCache";
import { getProcurementTodayCount } from "./procurementTodayCache";
import { fetchWorkshopSidebarData } from "./fetchWorkshopSidebar";
import { orderCountCap, orderListPagePlan } from "./orderListPagePlan";
import type { OrderStatus } from "./validations";
import { LAYOUT_ISSUE_LINE_SELECT } from "./layoutIssue";
import { staffLayoutIssueOrders, type LayoutIssueOrderRef } from "./layoutIssueQueries";

/**
 * `select` for the list query — mirrors the Order scalars callers consume
 * MINUS the heavy JSON columns (`mugLayoutData`, `notebookLayoutData`) which
 * can carry base64 preview images and are only needed by the order edit wizard
 * (which loads the full order separately via `/api/admin/orders/[id]`).
 * `mugProductSnapshot` / `notebookProductSnapshot` STAY: they drive per-line
 * product thumbnails. `procurementMeta` STAYS: powers the "needs procurement"
 * tooltip.
 *
 * `invoiceLineItems` is included here so the admin orders list can render
 * the "Cont N" badge in the same RSC payload as the row itself, instead of
 * issuing a separate `/api/orders/invoice-info?ids=…` round-trip after the
 * list renders. We filter `invoice.number IS NOT NULL` so DRAFT invoices
 * stay invisible until they are issued, matching the previous behaviour.
 *
 * `studioClient` previously lived here too — that badge is now driven by
 * the existing `clientId` scalar.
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
  dealerEditedAt: true,
  /** «Дилер» chip in the list: the selected client is a dealer. */
  studioClient: { select: { isDealer: true } },
  /** «Без цены» of a staff goods order (`orderPriceGuard.ts`): the creator is staff. */
  creator: { select: { role: true } },
  urgencyFee: true,
  urgencyByDealerAt: true,
  urgencyFeeWaivedAt: true,
  // Storefront orders: «Сайт» badge, payment state, customer and delivery.
  source: true,
  paymentStatus: true,
  paymentProvider: true,
  paymentRef: true,
  customerName: true,
  customerEmail: true,
  deliveryMethod: true,
  deliveryCity: true,
  deliveryAddress: true,
  deliveryNote: true,
  deliveryPriceMdl: true,
  promoCode: true,
  promoDiscountMdl: true,
  trackingNumber: true,
  shippedAt: true,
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
  sheetPaperId: true,
  businessCardLineData: true,
  dtfLineData: true,
  uvLineData: true,
  sublimationLineData: true,
  /** Storefront cart-line snapshot (photo / document print options per file). */
  shopLineData: true,
  /** «Другое изделие»: name, comment, quantity. */
  customItemData: true,
  /** «Набор»: badge «Набор: … ×N» on the line card. */
  setData: true,
  /** Per-line production status: badge next to the line code, «готово 1 из 3» in the list. */
  productionStatus: true,
  /** «Нужен макет»: reason, workshop comment, since when (red line card). */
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

interface FetchOrdersUser {
  id: string;
  name: string;
  role: string;
}

interface FetchOrdersParams {
  page?: number;
  limit?: number;
  search?: string;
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
  /** «Без цены»: dealer orders the studio has not priced yet (not cancelled by the dealer). */
  noPriceOnly?: boolean;
  statuses?: OrderStatus[];
  dateFrom?: string;
  dateTo?: string;
  /** «Ещё фильтры»: type / urgency / payment / delivery / «Передал в цех» (already validated). */
  extra?: OrderExtraFilters;
  includeWorkshop?: boolean;
}

export interface FetchOrdersResult {
  orders: Record<string, unknown>[];
  page: number;
  totalPages: number;
  /** Exact, or a lower bound when `totalCountCapped` (the list shows «1000+»). */
  totalCount: number;
  /** More orders than `totalCount` match: show «N+», keep «next page» enabled. */
  totalCountCapped: boolean;
  /**
   * The search named this order's number: it is first on page 1 and ignores
   * every list filter (see `orderSearchScope`). Absent otherwise.
   */
  pinnedOrderId?: string;
  workshopOrders?: Record<string, unknown>[];
  currentUser: { id: string; name: string; role: string };
  procurementTodayCount?: number;
  /** Every live order with a «Нужен макет» line (ignores the list filters): studio banner + nav badge. */
  layoutIssueOrders?: LayoutIssueOrderRef[];
  /**
   * Per-step millisecond timings for diagnostic Server-Timing headers.
   * Not serialised to the client JSON body — the API route reads it and
   * strips it before responding (see `/api/orders/route.ts`).
   */
  _timings?: Record<string, number>;
}

export async function fetchOrdersData(
  user: FetchOrdersUser,
  params: FetchOrdersParams = {},
): Promise<FetchOrdersResult> {
  const page = Math.max(1, params.page ?? 1);
  const limit = normalizeOrderPageLimit(params.limit ?? DEFAULT_ORDER_PAGE_SIZE);
  const search = params.search?.trim() ?? "";
  const onlyMine = params.onlyMine ?? false;
  const createdBy = params.createdBy?.trim() ?? "";
  const client = params.client?.trim() ?? "";
  const hideDelivered = params.hideDelivered ?? false;
  const needsProcurementOnly = params.needsProcurementOnly ?? false;
  const dateFrom = params.dateFrom?.trim() ?? "";
  const dateTo = params.dateTo?.trim() ?? "";
  const includeWorkshop = params.includeWorkshop ?? true;
  const extra = params.extra ?? EMPTY_ORDER_EXTRA_FILTERS;

  // Workshop has studio-admin parity — no is_workshop-only list filter.
  const workshopFilter = Prisma.sql``;
  // An order-number search pins that order: read apart, shown first, no filters.
  const pin = orderNumberPinFromSearch(search);
  const searchFilter = orderListSearchSql(search, pin);
  const {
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
  } = await orderListFilterSql(user.id, params);

  const whereSql = Prisma.sql`
    WHERE deleted_at IS NULL
      ${workshopFilter}
      ${searchFilter}
      ${ownerFilter}
      ${hideDeliveredFilter}
      ${statusFilter}
      ${dateFromFilter}
      ${dateToFilter}
      ${needsProcurementFilter}
      ${needsLayoutFilter}${extraFilter}
      ${noPriceFilter}
  `;

  const timings: Record<string, number> = {};
  const measure = async <T>(label: string, run: () => Promise<T>): Promise<T> => {
    const startedAt = Date.now();
    try {
      return await run();
    } finally {
      timings[label] = Math.max(timings[label] ?? 0, Date.now() - startedAt);
    }
  };

  const layoutIssuesPromise = measure("layoutIssueOrders", () => staffLayoutIssueOrders());

  // Page = live orders ∪ the newest DELIVERED orders per 🔥 group, sorted with
  // the full list key (see `orderListPagePlan` for why that is exact).
  // DELIVERED orders are read in one of two ways, each scanning them at most
  // once:
  // - `delivered_any`: up to `countCap + 1` filtered DELIVERED orders in any
  //   order (the cheapest plan: hash join, seq scan, any index). It is the
  //   count, and when it holds `countCap` or fewer rows it is every match, so
  //   it is also the candidate set;
  // - only when there are more (`countCap` ≥ offset + limit): `delivered_top`,
  //   the newest offset + limit per 🔥 group, read newest-first from the index;
  //   the filter then matches > countCap orders, so that walk stops early.
  //   The list says «1000+» then (an exact count of the whole archive grows
  //   with it, ~45 ms at 30× today's data).
  const plan = orderListPagePlan({ page, limit, statuses: selectedStatuses, hideDelivered });
  const countCap = orderCountCap(plan);
  // Order-number pin: rows `pageOffset`… of the filtered list (pinned order
  // excluded) make the page; `topK` (offset + limit) still covers them.
  const { pinnedIdPromise, pageOffset, pageLimit } = orderNumberPinQuery(pin, plan.offset, limit, measure);
  const NONE = Prisma.sql`SELECT NULL::text AS id, NULL::boolean AS is_prio, NULL::text AS status, NULL::timestamp AS created_at WHERE false`;
  const liveSelect = plan.live
    ? Prisma.sql`SELECT id, is_prio, status, created_at FROM orders ${whereSql} AND status <> 'DELIVERED'`
    : NONE;
  // `is_prio`, the limits and the cap are inlined (a boolean and computed
  // integers), not bind parameters: a cached generic plan (a prepared statement
  // after 5 runs on a direct connection) guesses 10% of the rows for a
  // parameter LIMIT.
  const topLimit = Prisma.raw(String(Math.trunc(plan.topK)));
  const capSql = Prisma.raw(String(Math.trunc(countCap)));
  const deliveredAny = plan.delivered
    ? Prisma.sql`SELECT id, is_prio, status, created_at FROM orders ${whereSql}
        AND status = 'DELIVERED' LIMIT ${capSql} + 1`
    : NONE;
  const deliveredNewest = (prio: boolean) =>
    plan.delivered
      ? Prisma.sql`SELECT id, is_prio, status, created_at FROM orders ${whereSql}
          AND status = 'DELIVERED' AND is_prio = ${Prisma.raw(prio ? "true" : "false")}
          ORDER BY created_at DESC, id DESC LIMIT ${topLimit}`
      : NONE;

  type PageRow = { id: string | null; live: bigint; delivered: bigint };
  const pageSql = Prisma.sql`
      WITH live_orders AS MATERIALIZED (
        ${liveSelect}
      ),
      delivered_any AS MATERIALIZED (
        ${deliveredAny}
      ),
      delivered_count AS (
        SELECT COUNT(*)::bigint AS n FROM delivered_any
      ),
      delivered_top AS MATERIALIZED (
        (${deliveredNewest(true)})
        UNION ALL
        (${deliveredNewest(false)})
      ),
      delivered_orders AS (
        SELECT * FROM delivered_any WHERE (SELECT n FROM delivered_count) <= ${capSql}
        UNION ALL
        SELECT * FROM delivered_top WHERE (SELECT n FROM delivered_count) > ${capSql}
      ),
      unread_orders AS (
        SELECT DISTINCT c.order_id
        FROM comments c
        JOIN live_orders lo ON lo.id = c.order_id
        LEFT JOIN comment_reads cr
          ON cr.order_id = c.order_id AND cr.user_id = ${user.id}
        WHERE cr.read_at IS NULL OR c.created_at > cr.read_at
      ),
      page_ids AS (
        SELECT fo.id,
               row_number() OVER (
                 ORDER BY fo.is_prio DESC,
                          (u.order_id IS NOT NULL) DESC,
                          CASE
                            WHEN fo.status = 'NEW' THEN 0
                            WHEN fo.status = 'IN_PROGRESS' THEN 0
                            WHEN fo.status = 'DELIVERED' THEN 2
                            ELSE 1
                          END ASC,
                          fo.created_at DESC,
                          fo.id DESC
               ) AS rn
        FROM (SELECT * FROM live_orders UNION ALL SELECT * FROM delivered_orders) fo
        LEFT JOIN unread_orders u ON u.order_id = fo.id
      ),
      counts AS (
        SELECT (SELECT COUNT(*) FROM live_orders)::bigint AS live,
               (SELECT n FROM delivered_count) AS delivered
      )
      SELECT p.id, counts.live, counts.delivered
      FROM counts
      LEFT JOIN page_ids p ON p.rn > ${pageOffset} AND p.rn <= ${pageOffset + pageLimit}
      ORDER BY p.rn
    `;
  // A generic plan guesses filter selectivity, and a wrong guess makes the
  // newest-first LIMIT walk the whole archive (a 1-letter search: 20 → 230 ms
  // at 30×). On a direct connection the statement is cached and polled, so ask
  // for a plan with the actual values; through the pooler that is always so.
  const pageRows = await measure("countAndListIds", () =>
    prismaCachesPreparedStatements()
      ? prisma
          .$transaction([
            prisma.$executeRaw`SET LOCAL plan_cache_mode = force_custom_plan`,
            prisma.$queryRaw<PageRow[]>(pageSql),
          ])
          .then(([, rows]) => rows)
      : prisma.$queryRaw<PageRow[]>(pageSql),
  );

  const liveCount = Number(pageRows[0]?.live ?? 0);
  const deliveredCount = Number(pageRows[0]?.delivered ?? 0);
  // More than `countCap` DELIVERED → «countCap+»: `totalCount` is then a lower
  // bound, and there is always a next page (countCap ≥ offset + limit). At or
  // below it `delivered_any` held every match, so the count is exact.
  const totalCountCapped = deliveredCount > countCap;
  const pinnedOrderId = await pinnedIdPromise;
  // The pinned order is one more row; a capped count stays «countCap+».
  const totalCount = totalCountCapped ? countCap : liveCount + deliveredCount + (pinnedOrderId ? 1 : 0);
  const totalPages = totalCount > 0 ? Math.ceil(totalCount / limit) : 0;
  const filteredIds = pageRows
    .map((r) => r.id)
    .filter((id): id is string => id !== null);
  const orderedIds = pin == null ? filteredIds : mergePinnedPage(filteredIds, pinnedOrderId, plan.offset, limit);
  const currentUser = { id: user.id, name: user.name, role: user.role };

  const layoutIssueOrders = await layoutIssuesPromise;

  if (orderedIds.length === 0) {
    const resp: FetchOrdersResult = {
      orders: [],
      page,
      totalPages: totalCount > 0 ? totalPages : 0,
      totalCount,
      totalCountCapped,
      ...(pinnedOrderId && { pinnedOrderId }),
      layoutIssueOrders,
      currentUser,
      _timings: timings,
    };
    resp.workshopOrders = [];
    return resp;
  }

  const wantWorkshopSidebar = includeWorkshop;

  const batchStartedAt = Date.now();
  const [
    orders,
    commentCounts,
    unreadRows,
    clientMessageCounts,
    unreadClientMessageRows,
    procurementTodayCount,
    sidebarResult,
    unseenMentionOrderIds,
    lineThreadsByOrder,
  ] =
    await Promise.all([
      measure("ordersFindMany", () =>
        prisma.order.findMany({
          where: { id: { in: orderedIds } },
          select: {
            ...ORDER_LIST_SELECT,
            files: { select: ORDER_FILE_LIST_SELECT },
            orderLines: {
              orderBy: { sortOrder: "asc" },
              select: ORDER_LINE_LIST_SELECT,
            },
          },
        }),
      ),
      measure("commentCounts", () =>
        prisma.comment.groupBy({
          by: ["orderId"],
          where: { orderId: { in: orderedIds } },
          _count: { id: true },
        }),
      ),
      measure(
        "unreadCounts",
        () =>
          prisma.$queryRaw<Array<{ order_id: string; cnt: bigint }>>`
            SELECT c.order_id, COUNT(*)::bigint AS cnt
            FROM comments c
            LEFT JOIN comment_reads cr
              ON cr.order_id = c.order_id AND cr.user_id = ${user.id}
            WHERE c.order_id = ANY(${orderedIds})
              AND (cr.read_at IS NULL OR c.created_at > cr.read_at)
            GROUP BY c.order_id
          `,
      ),
      measure("clientMessageCounts", () =>
        prisma.clientMessage.groupBy({
          by: ["orderId"],
          where: { orderId: { in: orderedIds } },
          _count: { id: true },
        }),
      ),
      measure(
        "unreadClientMessageCounts",
        () =>
          // Unread for staff = client (role = customer) messages newer than this
          // staff user's read watermark, so the sound fires on client replies.
          prisma.$queryRaw<Array<{ order_id: string; cnt: bigint }>>`
            SELECT m.order_id, COUNT(*)::bigint AS cnt
            FROM client_messages m
            JOIN users u ON u.id = m.user_id
            LEFT JOIN client_message_reads r
              ON r.order_id = m.order_id AND r.user_id = ${user.id}
            WHERE m.order_id = ANY(${orderedIds})
              AND u.role = 'customer'
              AND (r.read_at IS NULL OR m.created_at > r.read_at)
            GROUP BY m.order_id
          `,
      ),
      measure("procurementToday", () => getProcurementTodayCount(user.role)),
      wantWorkshopSidebar
        ? measure("workshopSidebar", () =>
            fetchWorkshopSidebarData(user, {
              search,
              onlyMine,
              createdBy,
              client,
              needsProcurementOnly,
              statuses: selectedStatuses,
              dateFrom,
              dateTo,
              extra,
            }),
          )
        : Promise.resolve(null as { workshopOrders: Record<string, unknown>[] } | null),
      measure("unseenMentions", () => getUnseenMentionOrderIds(orderedIds, user.id)),
      measure("lineThreads", () => lineThreadInfoForOrders(orderedIds)),
    ]);
  timings.batchTotal = Date.now() - batchStartedAt;

  const idIndex = new Map(orderedIds.map((id, i) => [id, i]));
  orders.sort((a, b) => (idIndex.get(a.id) ?? 0) - (idIndex.get(b.id) ?? 0));

  const [usersMap] = await Promise.all([
    measure("staffUsersMap", () => getStaffUsersMap()),
    measure("dtfGarmentNames", () => fillDtfGarmentNames(orders.flatMap((o) => o.orderLines))),
    // Sublimation / UV stock items: photo for the item plate (from the stock card; old orders too).
    measure("stockLinePhotos", () => fillStockLinePhotoKeys(prisma, orders.flatMap((o) => o.orderLines))),
  ]);

  // `getStaffUsersMap()` intentionally excludes customer-portal users, so orders
  // created/sent by a logged-in cabinet customer have no name in `usersMap`.
  // Resolve those actor ids with a small page-scoped lookup so the admin sees
  // the actual customer name instead of a generic "Client" fallback.
  const missingActorIds = new Set<string>();
  for (const o of orders) {
    for (const id of [o.createdBy, o.sentToWorkshopBy, o.assignedTo]) {
      if (id && !usersMap.has(id)) missingActorIds.add(id);
    }
  }
  const customerActorMap = new Map<string, string>();
  if (missingActorIds.size > 0) {
    const rows = await measure("customerActorNames", () =>
      prisma.user.findMany({
        where: { id: { in: [...missingActorIds] } },
        select: { id: true, name: true, displayName: true },
      }),
    );
    for (const u of rows) {
      customerActorMap.set(u.id, u.displayName ?? u.name);
    }
  }
  const resolveActorName = (id: string | null | undefined): string | null =>
    id ? usersMap.get(id) ?? customerActorMap.get(id) ?? null : null;

  const totalMap = new Map(commentCounts.map((c) => [c.orderId, c._count.id]));
  const unreadCounts = new Map(
    unreadRows.map((r) => [r.order_id, Number(r.cnt)]),
  );
  const clientMessageTotalMap = new Map(
    clientMessageCounts.map((c) => [c.orderId, c._count.id]),
  );
  const unreadClientMessageCounts = new Map(
    unreadClientMessageRows.map((r) => [r.order_id, Number(r.cnt)]),
  );

  const enriched = orders.map((o) => {
    // Reshape into `invoiceLinks` so the public API contract matches what
    // the now-removed /api/orders/invoice-info endpoint used to return.
    // The raw `invoiceLineItems` relation field is dropped from the payload.
    const {
      invoiceLineItems,
      price,
      deliveryPriceMdl,
      promoDiscountMdl,
      urgencyFee,
      urgencyByDealerAt,
      urgencyFeeWaivedAt,
      studioClient,
      creator,
      ...rest
    } = o;
    return {
      ...rest,
      /** «Дилер» chip: the order's client is a dealer (same flag as dealer pricing). */
      isDealerOrder: studioClient?.isDealer === true,
      /** «Без цены» while `price` is empty: a dealer's or a staff goods order (`orderPriceGuard.ts`). */
      priceGuarded: priceGuardApplies(priceGuardFactsOf({ source: o.source, creator, studioClient, orderLines: o.orderLines })),
      /** «срочно по заявке дилера · +50 лей» (null = no dealer request). */
      dealerUrgency: adminDealerUrgencyView({ urgencyFee, urgencyByDealerAt, urgencyFeeWaivedAt }),
      deliveryPriceMdl: deliveryPriceMdl == null ? null : Number(deliveryPriceMdl.toString()),
      promoDiscountMdl: promoDiscountMdl == null ? null : Number(promoDiscountMdl.toString()),
      // `Order.price` is `Decimal(12, 2)?` on the DB; serialise to a plain
      // JS number so existing list/badge code (`order.price | number | null`)
      // keeps working without a Decimal import on the client.
      price: price == null ? null : Number(price.toString()),
      assignedToName: resolveActorName(o.assignedTo),
      createdByName: resolveActorName(o.createdBy),
      sentToWorkshopByName: resolveActorName(o.sentToWorkshopBy),
      commentCount: totalMap.get(o.id) ?? 0,
      // Suppress unread badges for delivered orders — the job is done and
      // admins who open the app infrequently should not be flooded with old
      // comment notifications on closed orders.
      unreadCommentCount: o.status === "DELIVERED" ? 0 : (unreadCounts.get(o.id) ?? 0),
      hasUnseenMention: unseenMentionOrderIds.has(o.id),
      lineThreads: lineThreadsByOrder.get(o.id),
      clientMessageCount: clientMessageTotalMap.get(o.id) ?? 0,
      unreadClientMessageCount: o.status === "DELIVERED" ? 0 : (unreadClientMessageCounts.get(o.id) ?? 0),
      comments: [],
      // One badge per invoice (an urgent dealer order is billed as two lines: goods + «Срочность»).
      invoiceLinks: uniqueByInvoice(invoiceLineItems).map((li) => ({
        id: li.id,
        invoice: { id: li.invoice.id, number: li.invoice.number },
      })),
    };
  });

  return {
    orders: enriched as unknown as Record<string, unknown>[],
    page,
    totalPages,
    totalCount,
    totalCountCapped,
    ...(pinnedOrderId && { pinnedOrderId }),
    procurementTodayCount,
    layoutIssueOrders,
    ...(wantWorkshopSidebar && sidebarResult !== null && {
      workshopOrders: sidebarResult.workshopOrders,
    }),
    currentUser,
    _timings: timings,
  };
}

/**
 * Order-number pin (`orderSearchScope`): the lookup runs beside the page query,
 * which then reads the window `mergePinnedPage` needs. No pin: same window as
 * before, nothing extra runs.
 */
function orderNumberPinQuery(
  pin: number | null,
  offset: number,
  limit: number,
  measure: <T>(label: string, run: () => Promise<T>) => Promise<T>,
): { pinnedIdPromise: Promise<string | null>; pageOffset: number; pageLimit: number } {
  if (pin == null) return { pinnedIdPromise: Promise.resolve(null), pageOffset: offset, pageLimit: limit };
  const pinnedIdPromise = measure("pinnedOrder", () =>
    prisma.$queryRaw<Array<{ id: string }>>(orderPinLookupSql(pin)),
  ).then((rows) => rows[0]?.id ?? null);
  // Awaited after the page query: a failure there must not leave this one unhandled.
  pinnedIdPromise.catch(() => {});
  const window = pinnedPageWindow(offset, limit);
  return { pinnedIdPromise, pageOffset: window.offset, pageLimit: window.limit };
}
