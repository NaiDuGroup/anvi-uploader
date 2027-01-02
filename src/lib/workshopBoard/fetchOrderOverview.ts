import { prisma } from "@/lib/prisma";
import { isUnpricedOrder, priceGuardFactsOf } from "@/lib/orderPriceGuard";
import { adminDealerUrgencyView } from "@/lib/dealerUrgency";
import { fillDtfGarmentNames } from "@/lib/dtf/dtfGarmentNames";
import { loadDtfSettings } from "@/lib/dtf/resolveDtfLine";
import { giftSetBoardFlags, giftSetBoardSkus, procurementVariantIds } from "@/lib/giftSet/giftSetBoard";
import { loadLfSheetSpecs } from "@/lib/largeFormat/lfSheetSpecs";
import { loadPuzzleSheetFormats, sublimationLineVariantId } from "@/lib/sublimation/flatSheetSheets";
import { fillStockLinePhotoKeys, stockLinePhotoKeyOf } from "@/lib/orders/stockLinePhoto";
import { lineStatusForOrderStatus } from "@/lib/orderLineProductionStatus";
import type { HistoryEntry } from "@/lib/orderHistoryFormat";
import { orderLogsWithMerged } from "@/lib/orderMerge/orderMergeLookup";
import { serializeOrderPrice } from "@/lib/orderPriceDecimal";
import { buildActorNameResolver } from "@/lib/resolveActorNames";
import { getStaffUsersMap } from "@/lib/staffUsersCache";
import { ORDER_FILE_SELECT, ORDER_LINE_SELECT } from "@/lib/fetchWorkshopBoardData";
import { groupLines, type RawOrder } from "./groupLines";
import { sortBoardFiles } from "./sortBoardFiles";
import {
  canEditOrderFromOverview,
  canSeeOrderMoney,
  canViewOrderInOverview,
  canViewOrderInInboxSummary,
  historyForRole,
} from "./orderOverviewAccess";
import type { WorkshopOrderOverview, WorkshopOrderOverviewLine } from "./orderOverviewTypes";
import type { WorkshopBoardFile, WorkshopBoardLine } from "./types";
import { linePlaceOf } from "@/lib/photoLab/linePlace";
import { unreadForMeByOrder } from "@/lib/comments/audienceDb";
import { lineThreadInfoForOrders, loadThreadLines } from "@/lib/comments/threadsDb";

/** Compact history in the panel: the newest entries only. */
export const OVERVIEW_HISTORY_LIMIT = 12;

export interface OverviewUser {
  id: string;
  role: string;
}

/**
 * One order for the board's «Весь заказ» panel: every line described the way
 * the board describes it (same `groupLines` facts), plus header, notes and a
 * compact history. Null when the order is missing, deleted or outside the
 * user's scope (workshop → workshop orders only).
 */
export async function fetchOrderOverview(
  orderId: string,
  user: OverviewUser,
  /**
   * `inbox`: the «О заказе» column beside a discussion — any staff role, any order (the
   * staff discussion of every order is open to all staff), no history. Money
   * stays limited to `canSeeOrderMoney` either way.
   */
  opts: { scope?: "board" | "inbox" } = {},
): Promise<WorkshopOrderOverview | null> {
  const inbox = opts.scope === "inbox";
  const o = await prisma.order.findFirst({
    where: { id: orderId, deletedAt: null },
    select: {
      id: true,
      orderNumber: true,
      phone: true,
      clientName: true,
      status: true,
      isPrio: true,
      isWorkshop: true,
      source: true,
      price: true,
      isPaid: true,
      issueReason: true,
      dealerEditedAt: true,
      studioClient: { select: { isDealer: true } },
      creator: { select: { role: true } },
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
      orderLines: { orderBy: { sortOrder: "asc" }, select: ORDER_LINE_SELECT },
    },
  });
  if (!o) return null;
  if (inbox ? !canViewOrderInInboxSummary(user.role) : !canViewOrderInOverview(user.role, o)) return null;

  const [commentCount, unreadForMe, usersMap, dtfSettings, logs, threadLines, sentLog] = await Promise.all([
    prisma.comment.count({ where: { orderId: o.id } }),
    unreadForMeByOrder(user, [o.id]),
    getStaffUsersMap(),
    loadDtfSettings(),
    inbox
      ? Promise.resolve([] as Awaited<ReturnType<typeof orderLogsWithMerged>>)
      : // Money entries are dropped for the workshop: read a few more first.
        orderLogsWithMerged(o.id, OVERVIEW_HISTORY_LIMIT * 3),
    // Product name per line (stock card / snapshot / custom item), as in the discussion labels.
    inbox ? loadThreadLines(o.id) : Promise.resolve([]),
    inbox && o.sentToWorkshopBy
      ? prisma.orderLog.findFirst({
          where: {
            orderId: o.id,
            action: "status_changed",
            newValue: "SENT_TO_WORKSHOP",
            // Un-marking a printed line brings the status back: not a new hand-over.
            oldValue: { notIn: ["WORKSHOP_PRINTING", "WORKSHOP_READY"] },
          },
          orderBy: { createdAt: "desc" },
          select: { createdAt: true },
        })
      : Promise.resolve(null),
  ]);
  const threadLineById = new Map(threadLines.map((l) => [l.id, l]));

  await fillDtfGarmentNames(o.orderLines);

  const setSkus = giftSetBoardSkus(o.orderLines);
  const setSkuVariants = setSkus.length
    ? await prisma.stockVariant.findMany({ where: { sku: { in: setSkus } }, select: { id: true, sku: true } })
    : [];
  const setFlags = o.orderLines.some((l) => l.setGroupId)
    ? giftSetBoardFlags(
        o.orderLines,
        procurementVariantIds(o.needsProcurement, o.procurementMeta),
        new Map(setSkuVariants.map((v) => [v.sku, v.id])),
      )
    : new Map();
  const lfSheetSpecs = await loadLfSheetSpecs(prisma, o.orderLines.map((l) => l.largeFormatMaterialId));
  const [puzzleSheets] = await Promise.all([
    loadPuzzleSheetFormats(prisma, o.orderLines.map(sublimationLineVariantId)),
    // Sublimation / UV stock items: photo for the item plate (photos only, no prices).
    fillStockLinePhotoKeys(prisma, o.orderLines),
  ]);

  const logUserIds = logs.map((l) => l.userId).filter((id) => id !== "client");
  const actorName = await buildActorNameResolver(usersMap, [o.createdBy, o.sentToWorkshopBy, ...logUserIds]);
  const logUsers = logUserIds.length
    ? await prisma.user.findMany({ where: { id: { in: [...new Set(logUserIds)] } }, select: { id: true, role: true, studioCustomer: { select: { isDealer: true } } } })
    : [];
  const roleById = new Map(
    logUsers.map((u) => [u.id, u.role === "customer" ? (u.studioCustomer?.isDealer ? "dealer" : "client") : u.role]),
  );

  const files: WorkshopBoardFile[] = sortBoardFiles(o.files, o.orderLines).map((f) => ({
    id: f.id,
    fileName: f.fileName,
    fileUrl: f.fileUrl,
    copies: f.copies,
    color: f.color,
    paperType: f.paperType,
    pageCount: f.pageCount,
    orderLineId: f.orderLineId,
    ...(f.stickerWidthMm != null && f.stickerHeightMm != null ? { stickerWidthMm: f.stickerWidthMm, stickerHeightMm: f.stickerHeightMm } : {}),
  }));

  // Staff discussion per line: «Ветка · 3» / «Решено» on the panel's line rows and board cards.
  const lineThreads = (await lineThreadInfoForOrders([o.id])).get(o.id);

  const raw: RawOrder = {
    lineThreads,
    id: o.id,
    orderNumber: o.orderNumber,
    phone: o.phone,
    clientName: o.clientName,
    status: o.status,
    isPrio: o.isPrio,
    dealerEditedAt: o.dealerEditedAt?.toISOString() ?? null,
    isDealerOrder: o.studioClient?.isDealer === true,
    noPrice: isUnpricedOrder({ price: o.price, ...priceGuardFactsOf(o) }),
    dealerUrgency: adminDealerUrgencyView(o),
    unreadCommentCount: unreadForMe.get(o.id)?.comments ?? 0,
    commentCount,
    createdAt: o.createdAt.toISOString(),
    notes: o.notes,
    productType: o.productType,
    mugProductSnapshot: o.mugProductSnapshot,
    notebookProductSnapshot: o.notebookProductSnapshot,
    penProductSnapshot: o.penProductSnapshot,
    createdByName: actorName(o.createdBy),
    sentToWorkshopByName: actorName(o.sentToWorkshopBy),
    files,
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
      stockItemData: line.stockItemData,
      setData: line.setData,
      giftSetFlags: setFlags.get(line.id) ?? null,
      productionStatus: line.productionStatus,
      workPlace: line.workPlace,
      layoutIssueReason: line.layoutIssueReason,
      layoutIssueNote: line.layoutIssueNote,
      layoutIssueAt: line.layoutIssueAt?.toISOString() ?? null,
      layoutFixedAt: line.layoutFixedAt?.toISOString() ?? null,
      ownerReplacedAt: line.ownerReplacedAt?.toISOString() ?? null,
      ownerReplacedRole: line.ownerReplacedRole ?? null,
      workshopCut: line.workshopCut ?? null,
      workshopLayout: line.workshopLayout ?? null,
      workshopSheet: line.workshopSheet ?? null,
      files: [],
    })),
  };

  const sections = groupLines([raw], {
    everyPlace: true,
    dtfFilm: {
      printableWidthCm: dtfSettings.printableWidthCm,
      gapCm: dtfSettings.gapCm,
      layoutGapMm: dtfSettings.layoutGapMm,
    },
  });
  const boardById = new Map<string, WorkshopBoardLine>();
  for (const s of sections) for (const g of s.groups) for (const l of g.lines) boardById.set(l.orderLineId, l);

  const lines: WorkshopOrderOverviewLine[] =
    o.orderLines.length > 0
      ? o.orderLines.map((line, idx) => ({
          orderLineId: line.id,
          lineIndex: idx + 1,
          totalLines: o.orderLines.length,
          productType: line.productType,
          place: linePlaceOf(line),
          lineStatus: line.productionStatus ?? lineStatusForOrderStatus(o.status),
          lineThread: lineThreads?.[line.id] ?? null,
          ...(inbox
            ? {
                name: threadLineById.get(line.id)?.name ?? null,
                quantity: boardLineQuantity(boardById.get(line.id) ?? null),
              }
            : {}),
          board: boardById.get(line.id) ?? null,
          files: files.filter((f) => f.orderLineId === line.id),
        }))
      : [
          {
            orderLineId: "legacy",
            lineIndex: 1,
            totalLines: 1,
            productType: o.productType,
            lineStatus: lineStatusForOrderStatus(o.status),
            board: boardById.get("legacy") ?? null,
            files,
          },
        ];

  const history: HistoryEntry[] = logs.map((log) => ({
    id: log.id,
    action: log.action,
    field: log.field,
    oldValue: log.oldValue,
    newValue: log.newValue,
    metadata: (log.metadata as Record<string, unknown> | null) ?? null,
    createdAt: log.createdAt.toISOString(),
    fromOrder: log.fromOrder,
    userName: log.userId === "client" ? "Client" : (actorName(log.userId) ?? "Unknown"),
    userRole: log.userId === "client" ? "client" : (roleById.get(log.userId) ?? "unknown"),
  }));

  return {
    order: {
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      isPrio: o.isPrio,
      phone: o.phone,
      clientName: o.clientName,
      createdAt: o.createdAt.toISOString(),
      notes: o.notes,
      source: o.source,
      createdByName: raw.createdByName,
      sentToWorkshopByName: raw.sentToWorkshopByName,
      ...(inbox ? { sentToWorkshopAt: sentLog?.createdAt.toISOString() ?? null } : {}),
      dealerUrgency: raw.dealerUrgency ?? null,
      dealerEditedAt: raw.dealerEditedAt ?? null,
      isDealerOrder: o.studioClient?.isDealer === true,
      noPrice: isUnpricedOrder({ price: o.price, ...priceGuardFactsOf(o) }),
      issueReason: o.issueReason,
      commentCount,
      canEdit: canEditOrderFromOverview(user.role, o.source),
      ...(canSeeOrderMoney(user.role)
        ? { money: { priceMdl: serializeOrderPrice(o.price), isPaid: o.isPaid } }
        : {}),
    },
    lines,
    history: historyForRole(history, user.role).slice(0, OVERVIEW_HISTORY_LIMIT),
  };
}

/** Pieces / copies of a board line when its facts carry a quantity (null when they do not). */
export function boardLineQuantity(line: WorkshopBoardLine | null): number | null {
  const q = (line?.facts?.data as { quantity?: unknown } | undefined)?.quantity;
  return typeof q === "number" && Number.isFinite(q) && q > 0 ? q : null;
}
