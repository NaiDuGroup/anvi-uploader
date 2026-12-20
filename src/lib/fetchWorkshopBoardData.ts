import { getUnseenMentionOrderIds } from "@/lib/comments/mentionsDb";
import { lineThreadInfoForOrders } from "@/lib/comments/threadsDb";
import { giftSetBoardFlags, giftSetBoardSkus, procurementVariantIds, type GiftSetBoardFlags } from "@/lib/giftSet/giftSetBoard";
import { isUnpricedOrder, priceGuardFactsOf } from "@/lib/orderPriceGuard";
import { Prisma } from "@prisma/client";
import { chisinauDayEndExclusive, chisinauDayStart } from "@/lib/chisinauDay";
import { adminDealerUrgencyView } from "@/lib/dealerUrgency";
import { loadLfSheetSpecs } from "@/lib/largeFormat/lfSheetSpecs";
import { loadPuzzleSheetFormats, sublimationLineVariantId } from "@/lib/sublimation/flatSheetSheets";
import { fillStockLinePhotoKeys, stockLinePhotoKeyOf } from "@/lib/orders/stockLinePhoto";
import { prisma } from "./prisma";
import { orderSearchSql } from "./orderSearchSql";
import { fillDtfGarmentNames } from "./dtf/dtfGarmentNames";
import { getStaffUsersMap } from "./staffUsersCache";
import { buildActorNameResolver } from "./resolveActorNames";
import { ORDER_STATUSES } from "./validations";
import type { OrderStatus } from "./validations";
import { groupLines } from "./workshopBoard/groupLines";
import { sortBoardFiles } from "./workshopBoard/sortBoardFiles";
import { WORKSHOP_PHASE_STATUSES } from "./orderStatusFromLines";
import type { WorkshopBoardData } from "./workshopBoard/types";
import type { LfRollCandidate, WorkshopBoardFile } from "./workshopBoard/types";
import { lfMaterialFamilyKey } from "./largeFormat/lfMaterialFamily";
import { effectiveLfMaterialCostPerLinearMeterMdl } from "./largeFormat/lfRollOrderEconomics";
import { findLfPricingMaterials } from "./largeFormat/lfMaterialStock";
import { resolveEffectivePrintableWidthMeters } from "./largeFormat/largeFormatRollConstants";
import { loadDtfSettings } from "./dtf/resolveDtfLine";

/**
 * Safety cap for active orders (newest first). Active orders are never displaced
 * by completed ones — completed orders have their own, separate cap below.
 */
const MAX_ACTIVE_ORDERS = 1000;

/** «Показать завершённые»: only the newest N completed orders (RETURNED_TO_STUDIO / DELIVERED). */
export const MAX_COMPLETED_ORDERS = 150;

/**
 * Orders on the board: the workshop phase. The order status is derived from
 * the lines there, so an order stays here while any line is waiting or
 * printing, and as WORKSHOP_READY once every line is done. Each line then
 * shows and filters by its own `productionStatus`.
 */
const BOARD_ACTIVE_STATUSES: OrderStatus[] = [...WORKSHOP_PHASE_STATUSES];

const BOARD_EXTENDED_STATUSES: OrderStatus[] = [
  ...WORKSHOP_PHASE_STATUSES,
  "RETURNED_TO_STUDIO",
  "DELIVERED",
];

export const ORDER_LINE_SELECT = {
  id: true,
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
  shopLineData: true,
  customItemData: true,
  setGroupId: true,
  setData: true,
  productionStatus: true,
  layoutIssueReason: true,
  layoutIssueNote: true,
  layoutIssueAt: true,
  layoutFixedAt: true,
  ownerReplacedAt: true,
  ownerReplacedRole: true,
  workshopCut: true,
  workshopLayout: true,
} as const satisfies Prisma.OrderLineSelect;

export const ORDER_FILE_SELECT = {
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

/** Active LF catalog rolls for the layout roll picker, with COGS per lm. */
async function fetchLfRollCandidates(): Promise<LfRollCandidate[]> {
  // Balance and cost come from each roll's unified stock variant.
  const materials = await findLfPricingMaterials(prisma, {
    where: { isActive: true, materialForm: "roll" },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });

  return materials.map((m) => {
    const printableWidthM = resolveEffectivePrintableWidthMeters({
      printableWidthMeters: m.printableWidthMeters?.toString() ?? null,
      rollWidthMeters: m.rollWidthMeters.toString(),
    });
    return {
      materialId: m.id,
      name: m.name,
      familyKey: lfMaterialFamilyKey(m.name),
      printableWidthCm: Math.round(printableWidthM * 100),
      rollWidthMeters: Number(m.rollWidthMeters),
      costPerLinearMeterMdl: effectiveLfMaterialCostPerLinearMeterMdl(m),
      stockLinearMeters: m.stockLm,
    };
  });
}

export interface WorkshopBoardUser {
  id: string;
  name: string;
  role: string;
}

export interface WorkshopBoardParams {
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  /** Include RETURNED_TO_STUDIO and DELIVERED in addition to the 3 active statuses. */
  includeDelivered?: boolean;
}

export async function fetchWorkshopBoardData(
  user: WorkshopBoardUser,
  params: WorkshopBoardParams = {},
): Promise<WorkshopBoardData> {
  const search = params.search?.trim() ?? "";
  const dateFrom = params.dateFrom?.trim() ?? "";
  const dateTo = params.dateTo?.trim() ?? "";
  const includeDelivered = params.includeDelivered ?? false;

  const validStatuses = new Set<string>(ORDER_STATUSES as readonly string[]);
  const activeStatusList = BOARD_ACTIVE_STATUSES.filter((s) => validStatuses.has(s));
  const completedStatusList = includeDelivered
    ? (BOARD_EXTENDED_STATUSES.filter(
        (s) => validStatuses.has(s) && !BOARD_ACTIVE_STATUSES.includes(s),
      ) as OrderStatus[])
    : [];

  const searchFilter = orderSearchSql(search);

  // Days are Chișinău calendar days, not UTC ones.
  const dateFromStart = chisinauDayStart(dateFrom);
  const dateToEnd = chisinauDayEndExclusive(dateTo);
  const dateFromFilter = dateFromStart
    ? Prisma.sql`AND created_at >= ${dateFromStart}`
    : Prisma.sql``;
  const dateToFilter = dateToEnd
    ? Prisma.sql`AND created_at < ${dateToEnd}`
    : Prisma.sql``;

  // Workshop role: sees all workshop orders (no `onlyMine` filter on board).
  // Admin/superadmin: same scope — the board is a production view, not a personal queue.
  const workshopFilter =
    user.role === "workshop"
      ? Prisma.sql`AND is_workshop = true`
      : Prisma.sql`AND is_workshop = true`;

  // Completed orders are fetched separately (newest first, capped) so they can never
  // push today's active orders out of the result.
  const completedCte =
    completedStatusList.length > 0
      ? Prisma.sql`completed_orders AS (
      SELECT id, is_prio, created_at
      FROM orders
      WHERE deleted_at IS NULL
        ${workshopFilter}
        AND status = ANY(${completedStatusList})
        ${searchFilter}
        ${dateFromFilter}
        ${dateToFilter}
      ORDER BY created_at DESC
      LIMIT ${MAX_COMPLETED_ORDERS}
    ),`
      : Prisma.sql``;
  const completedUnion =
    completedStatusList.length > 0
      ? Prisma.sql`UNION ALL SELECT * FROM completed_orders`
      : Prisma.sql``;

  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    WITH active_orders AS (
      SELECT id, is_prio, created_at
      FROM orders
      WHERE deleted_at IS NULL
        ${workshopFilter}
        AND status = ANY(${activeStatusList})
        ${searchFilter}
        ${dateFromFilter}
        ${dateToFilter}
      ORDER BY created_at DESC
      LIMIT ${MAX_ACTIVE_ORDERS}
    ),
    ${completedCte}
    board_orders AS (
      SELECT * FROM active_orders
      ${completedUnion}
    ),
    unread_orders AS (
      SELECT DISTINCT c.order_id
      FROM comments c
      JOIN board_orders bo ON bo.id = c.order_id
      LEFT JOIN comment_reads cr
        ON cr.order_id = c.order_id AND cr.user_id = ${user.id}
      WHERE cr.read_at IS NULL OR c.created_at > cr.read_at
    )
    SELECT bo.id
    FROM board_orders bo
    LEFT JOIN unread_orders u ON u.order_id = bo.id
    ORDER BY bo.is_prio DESC,
             (u.order_id IS NOT NULL) DESC,
             bo.created_at DESC
  `;

  const orderIds = rows.map((r) => r.id);
  if (orderIds.length === 0) {
    return { sections: [], lfRollCandidates: [], fetchedAt: new Date().toISOString() };
  }

  const [orders, commentCounts, unreadRows, usersMap, lfRollCandidates, dtfSettings, unseenMentionOrderIds, lineThreadsByOrder] = await Promise.all([
    prisma.order.findMany({
      where: { id: { in: orderIds } },
      select: {
        id: true,
        orderNumber: true,
        phone: true,
        clientName: true,
        status: true,
        isPrio: true,
        dealerEditedAt: true,
        studioClient: { select: { isDealer: true, companyName: true, personName: true } },
        source: true,
        creator: { select: { role: true } },
        price: true,
        urgencyFee: true,
        urgencyByDealerAt: true,
        urgencyFeeWaivedAt: true,
        notes: true,
        productType: true,
        mugProductSnapshot: true,
        notebookProductSnapshot: true,
        penProductSnapshot: true,
        createdAt: true,
        createdBy: true,
        sentToWorkshopBy: true,
        needsProcurement: true,
        procurementMeta: true,
        files: { select: ORDER_FILE_SELECT },
        orderLines: {
          orderBy: { sortOrder: "asc" },
          select: ORDER_LINE_SELECT,
        },
      },
    }),
    prisma.comment.groupBy({
      by: ["orderId"],
      where: { orderId: { in: orderIds } },
      _count: { id: true },
    }),
    prisma.$queryRaw<Array<{ order_id: string; cnt: bigint }>>`
      SELECT c.order_id, COUNT(*)::bigint AS cnt
      FROM comments c
      LEFT JOIN comment_reads cr
        ON cr.order_id = c.order_id AND cr.user_id = ${user.id}
      WHERE c.order_id = ANY(${orderIds})
        AND (cr.read_at IS NULL OR c.created_at > cr.read_at)
      GROUP BY c.order_id
    `,
    getStaffUsersMap(),
    fetchLfRollCandidates(),
    loadDtfSettings(),
    getUnseenMentionOrderIds(orderIds, user.id),
    lineThreadInfoForOrders(orderIds),
  ]);

  const totalMap = new Map(commentCounts.map((c) => [c.orderId, c._count.id]));
  const unreadCounts = new Map(unreadRows.map((r) => [r.order_id, Number(r.cnt)]));
  const idIndex = new Map(orderIds.map((id, i) => [id, i]));
  orders.sort((a, b) => (idIndex.get(a.id) ?? 0) - (idIndex.get(b.id) ?? 0));
  await fillDtfGarmentNames(orders.flatMap((o) => o.orderLines));

  // «Набор»: pack note + «Закупка» per set line (boxes / ready set items by SKU).
  const setSkus = giftSetBoardSkus(orders.flatMap((o) => o.orderLines));
  const setSkuVariants = setSkus.length
    ? await prisma.stockVariant.findMany({ where: { sku: { in: setSkus } }, select: { id: true, sku: true } })
    : [];
  const variantIdBySku = new Map(setSkuVariants.map((v) => [v.sku, v.id]));
  const setFlagsByLine = new Map<string, GiftSetBoardFlags>();
  for (const o of orders) {
    if (!o.orderLines.some((l) => l.setGroupId)) continue;
    const flags = giftSetBoardFlags(o.orderLines, procurementVariantIds(o.needsProcurement, o.procurementMeta), variantIdBySku);
    for (const [id, f] of flags) setFlagsByLine.set(id, f);
  }

  const actorName = await buildActorNameResolver(
    usersMap,
    orders.flatMap((o) => [o.createdBy, o.sentToWorkshopBy]),
  );

  // Sheet materials (VATMAN A1) by their current form: lines priced while the
  // material was a roll still go on the sheet card, never the roll layout.
  const lfSheetSpecs = await loadLfSheetSpecs(
    prisma,
    orders.flatMap((o) => o.orderLines.map((l) => l.largeFormatMaterialId)),
  );

  // Puzzles: the sheet each stock card prints them on now.
  const [puzzleSheets] = await Promise.all([
    loadPuzzleSheetFormats(
      prisma,
      orders.flatMap((o) => o.orderLines.map(sublimationLineVariantId)),
    ),
    // Sublimation / UV stock items: photo for the item plate (photos only, no prices).
    fillStockLinePhotoKeys(prisma, orders.flatMap((o) => o.orderLines)),
  ]);

  const rawOrders = orders.map((o) => ({
    id: o.id,
    orderNumber: o.orderNumber,
    phone: o.phone,
    clientName: o.clientName,
    status: o.status,
    isPrio: o.isPrio,
    dealerEditedAt: o.dealerEditedAt ? o.dealerEditedAt.toISOString() : null,
    isDealerOrder: o.studioClient?.isDealer === true,
    // Mug label tabs name the dealer's shelf; only dealers, to keep the payload small.
    dealerName: o.studioClient?.isDealer
      ? o.studioClient.companyName?.trim() || o.studioClient.personName?.trim() || null
      : null,
    noPrice: isUnpricedOrder({ price: o.price, ...priceGuardFactsOf(o) }),
    dealerUrgency: adminDealerUrgencyView(o),
    unreadCommentCount: unreadCounts.get(o.id) ?? 0,
    hasUnseenMention: unseenMentionOrderIds.has(o.id),
    lineThreads: lineThreadsByOrder.get(o.id),
    commentCount: totalMap.get(o.id) ?? 0,
    createdAt: o.createdAt.toISOString(),
    notes: o.notes,
    productType: o.productType,
    mugProductSnapshot: o.mugProductSnapshot,
    notebookProductSnapshot: o.notebookProductSnapshot,
    penProductSnapshot: o.penProductSnapshot,
    createdByName: actorName(o.createdBy),
    sentToWorkshopByName: actorName(o.sentToWorkshopBy),
    files: sortBoardFiles(o.files, o.orderLines).map((f) => ({
      id: f.id,
      fileName: f.fileName,
      fileUrl: f.fileUrl,
      copies: f.copies,
      color: f.color,
      paperType: f.paperType,
      pageCount: f.pageCount,
      orderLineId: f.orderLineId,
    } satisfies WorkshopBoardFile)),
    orderLines: o.orderLines.map((line) => ({
      id: line.id,
      sortOrder: line.sortOrder,
      productType: line.productType,
      mugProductSnapshot: line.mugProductSnapshot,
      notebookProductSnapshot: line.notebookProductSnapshot,
      stockVariantId: line.stockVariantId,
      penProductSnapshot: line.penProductSnapshot,
      largeFormatLineData: line.largeFormatLineData,
      lfSheetSpec: line.largeFormatMaterialId ? (lfSheetSpecs.get(line.largeFormatMaterialId) ?? null) : null,
      businessCardLineData: line.businessCardLineData,
      dtfLineData: line.dtfLineData,
      uvLineData: line.uvLineData,
      sublimationLineData: line.sublimationLineData,
      sublimationSheet: puzzleSheets.get(sublimationLineVariantId(line) ?? "") ?? null,
      stockItemPhotoKey: stockLinePhotoKeyOf(line),
      shopLineData: line.shopLineData,
      customItemData: line.customItemData,
      setData: line.setData,
      giftSetFlags: setFlagsByLine.get(line.id) ?? null,
      productionStatus: line.productionStatus,
      layoutIssueReason: line.layoutIssueReason,
      layoutIssueNote: line.layoutIssueNote,
      layoutIssueAt: line.layoutIssueAt?.toISOString() ?? null,
      layoutFixedAt: line.layoutFixedAt?.toISOString() ?? null,
      ownerReplacedAt: line.ownerReplacedAt?.toISOString() ?? null,
      ownerReplacedRole: line.ownerReplacedRole ?? null,
      workshopCut: line.workshopCut ?? null,
      workshopLayout: line.workshopLayout ?? null,
      files: [], // will be populated in groupLines via order.files filter
    })),
  }));

  const sections = groupLines(rawOrders, {
    dtfFilm: {
      printableWidthCm: dtfSettings.printableWidthCm,
      gapCm: dtfSettings.gapCm,
      layoutGapMm: dtfSettings.layoutGapMm,
    },
  });

  return { sections, lfRollCandidates, fetchedAt: new Date().toISOString() };
}
