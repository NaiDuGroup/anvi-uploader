import "server-only";
import { isWorkshopPhaseStatus } from "@/lib/orderStatusFromLines";
import { settleOrderPlacesInTx } from "@/lib/photoLab/orderPlaces";
import type { StockItemLineData } from "@/lib/stockItem/stockItem";
import type { Prisma } from "@prisma/client";
import { HEAVY_TX_OPTIONS, prisma } from "@/lib/prisma";
import { renameGeneratedLayoutsInTx } from "@/lib/files/generatedLayoutName";
import {
  AdminOrderResolveError,
  adminOrderDtfRunQuantities,
  deductStockForAdminOrderLines,
  resolveAdminOrderLineProducts,
  resolvedLineStockVariantId,
  type ResolvedAdminOrderLine,
} from "@/lib/adminOrderCreateHelpers";
import {
  groupLinesForPacking,
  resolveLargeFormatLineGroup,
} from "@/lib/largeFormat/lfCrossLinePacking";
import { withMatchedLfSizePresets } from "@/lib/largeFormat/lfSizePresetMatch";
import { isSheetProductType } from "@/lib/sheetProduct/sheetProductConfig";
import { newLineProductionFields } from "@/lib/orderLineStatusSync";
import type { AdminOrderLineInput } from "@/lib/validations";
import { applyGiftSetsToResolved } from "@/lib/giftSet/giftSetServer";
import type { StoredGiftSetPrice, StoredReadySet } from "@/lib/giftSet/giftSet";
import { uvDealerLinesIssue } from "@/lib/uv/uvDealerClientItem";
import { stickerFileSizeColumns } from "@/lib/stickerSheet/stickerSheet";
import { photoRecordAfterEdit } from "@/lib/shop/photoLineRecord";

export interface ResolvedOrderLines {
  resolved: ResolvedAdminOrderLine[];
  /** Sell total of each large-format line (by line index), from the shared roll packing. */
  lfLineTotalsMdl: Map<number, number>;
  /** Lines of a shared layout (two or more): their price alone, by line index (`lfPooledAllocation.ts`). */
  lfStandaloneTotalsMdl: Map<number, number>;
}

/**
 * Resolve products, snapshots and prices of order lines. Large-format lines of
 * one material family are packed together (cheapest roll, proportional metres,
 * group minimum); every other line is resolved on its own.
 */
export async function resolveOrderLines(
  lineInputs: AdminOrderLineInput[],
  /** Passed to {@link resolveAdminOrderLineProducts} (dealer cabinet: unpriced UV / sublimation print allowed). */
  opts?: {
    allowUnpricedPrint?: boolean;
    /** Edit: the order's stored set prices — a saved set keeps its price when the template changed since. */
    storedGiftSetPrices?: ReadonlyMap<string, StoredGiftSetPrice>;
    /** Edit: the order's saved ready sets — their colour stays valid when it is sold out now. */
    storedReadySets?: ReadonlyMap<string, StoredReadySet>;
    /** Edit: the stored «Товар со склада» line behind each line input, by index (`storedStockItemOf`). */
    storedStockItems?: readonly ({ variantId: string | null; data: StockItemLineData | null } | null)[];
    /** Dealer cabinet: UV on a client's item needs its photo and real size (`uvDealerClientItemIssue`). */
    dealerCabinet?: boolean;
  },
): Promise<ResolvedOrderLines> {
  if (opts?.dealerCabinet) {
    const issue = uvDealerLinesIssue(lineInputs);
    if (issue) throw new AdminOrderResolveError(issue);
  }
  const resolved: ResolvedAdminOrderLine[] = new Array(lineInputs.length);
  const lfLineTotalsMdl = new Map<number, number>();
  const lfStandaloneTotalsMdl = new Map<number, number>();

  // A custom size on the material's price list is billed as that preset, on its own (not pooled).
  for (const [, lineIndices] of groupLinesForPacking(await withMatchedLfSizePresets(lineInputs))) {
    if (lineIndices.length < 1) continue;
    const groupResults = await resolveLargeFormatLineGroup(
      lineIndices.map((i) => ({ lineIndex: i, input: lineInputs[i]! })),
    );
    for (let j = 0; j < lineIndices.length; j++) {
      const lineIndex = lineIndices[j]!;
      const result = groupResults[j]!;
      resolved[lineIndex] = {
        input: lineInputs[lineIndex]!,
        largeFormatExtras: {
          largeFormatMaterialId: result.largeFormatMaterialId,
          largeFormatLineData: result.largeFormatLineData as unknown as Prisma.InputJsonValue,
        },
      };
      lfLineTotalsMdl.set(lineIndex, result.totalSellPriceMdl);
      if (result.standaloneTotalSellPriceMdl !== undefined) {
        lfStandaloneTotalsMdl.set(lineIndex, result.standaloneTotalSellPriceMdl);
      }
    }
  }

  const dtfRuns = adminOrderDtfRunQuantities(lineInputs);
  for (let i = 0; i < lineInputs.length; i++) {
    if (resolved[i]) continue;
    resolved[i] = await resolveAdminOrderLineProducts(lineInputs[i]!, dtfRuns[i], {
      allowUnpricedPrint: opts?.allowUnpricedPrint,
      storedStockItem: opts?.storedStockItems?.[i],
    });
  }
  // «Набор»: template check + set price (staff manual set price: applied again by the admin route).
  await applyGiftSetsToResolved(resolved, {
    allowManualPrice: false,
    storedPrices: opts?.storedGiftSetPrices,
    storedReady: opts?.storedReadySets,
  });

  return { resolved, lfLineTotalsMdl, lfStandaloneTotalsMdl };
}

const ORDER_WITH_LINES_INCLUDE = {
  files: true,
  orderLines: {
    orderBy: { sortOrder: "asc" as const },
    include: { files: true },
  },
} satisfies Prisma.OrderInclude;

export type CreatedOrderWithLines = Prisma.OrderGetPayload<{
  include: typeof ORDER_WITH_LINES_INCLUDE;
}>;

/**
 * Create the order, one order line per resolved line with its files, deduct
 * stock (flagging procurement when short; skipped with `skipStock`) and log `order_created`, in one
 * transaction. `afterCreate` runs inside the same transaction.
 */
export async function createOrderWithResolvedLines(params: {
  order: Prisma.OrderUncheckedCreateInput;
  resolved: ResolvedAdminOrderLine[];
  /**
   * User id written to stock movements and the order log. Null for an
   * anonymous storefront order: stock movements get no author and the log
   * row is written as "client" (like the public `POST /api/orders`).
   */
  actorId: string | null;
  /** Per line (by index): storefront cart-line snapshot for `OrderLine.shopLineData`. */
  shopLineData?: readonly (Prisma.InputJsonValue | undefined)[];
  /**
   * Do not deduct stock and do not flag procurement (storefront test orders
   * created while the fake `test` payment provider is active).
   */
  skipStock?: boolean;
  afterCreate?: (tx: Prisma.TransactionClient, order: CreatedOrderWithLines) => Promise<void>;
}): Promise<CreatedOrderWithLines> {
  const { resolved, actorId } = params;

  return prisma.$transaction(async (tx) => {
    const o = await tx.order.create({ data: params.order });

    for (let i = 0; i < resolved.length; i++) {
      const r = resolved[i]!;
      const li = r.input;
      await tx.orderLine.create({
        data: {
          orderId: o.id,
          sortOrder: i,
          productType: li.productType,
          ...newLineProductionFields(o.status),
          mugLayoutData:
            li.productType === "mug" && li.mugLayoutData != null
              ? (li.mugLayoutData as unknown as Prisma.InputJsonValue)
              : undefined,
          mugProductSnapshot: r.mugExtras?.mugProductSnapshot ?? undefined,
          notebookLayoutData:
            li.productType === "notebook" && li.notebookLayoutData != null
              ? (li.notebookLayoutData as unknown as Prisma.InputJsonValue)
              : undefined,
          notebookProductSnapshot: r.notebookExtras?.notebookProductSnapshot ?? undefined,
          penLayoutData:
            li.productType === "pen" && li.penLayoutData != null
              ? (li.penLayoutData as unknown as Prisma.InputJsonValue)
              : undefined,
          // Mugs, pens and notebooks reference the unified variant only.
          stockVariantId: resolvedLineStockVariantId(r) ?? undefined,
          penProductSnapshot: r.penExtras?.penProductSnapshot ?? undefined,
          largeFormatMaterialId:
            li.productType === "large_format_print"
              ? r.largeFormatExtras?.largeFormatMaterialId
              : undefined,
          largeFormatLineData:
            li.productType === "large_format_print"
              ? r.largeFormatExtras?.largeFormatLineData
              : undefined,
          sheetPaperId: isSheetProductType(li.productType)
            ? r.businessCardExtras?.sheetPaperId
            : undefined,
          businessCardLineData: isSheetProductType(li.productType)
            ? r.businessCardExtras?.businessCardLineData
            : undefined,
          dtfLineData:
            li.productType === "dtf_apparel" && r.dtfExtras
              ? (r.dtfExtras.dtfLineData as unknown as Prisma.InputJsonValue)
              : undefined,
          uvLineData:
            li.productType === "uv_print" && r.uvExtras
              ? (r.uvExtras.uvLineData as unknown as Prisma.InputJsonValue)
              : undefined,
          sublimationLineData:
            li.productType === "sublimation_print" && r.sublimationExtras
              ? (r.sublimationExtras.sublimationLineData as unknown as Prisma.InputJsonValue)
              : undefined,
          customItemData: r.customItemExtras
            ? (r.customItemExtras.customItemData as unknown as Prisma.InputJsonValue)
            : undefined,
          stockItemData: r.stockItemExtras
            ? (r.stockItemExtras.stockItemData as unknown as Prisma.InputJsonValue)
            : undefined,
          designId: li.designId ?? undefined,
          manualUnitPriceMdl: r.manualUnitPriceMdl ?? undefined,
          setGroupId: r.giftSetExtras?.setGroupId ?? undefined,
          setData: r.giftSetExtras ? (r.giftSetExtras.setData as unknown as Prisma.InputJsonValue) : undefined,
          // A site line brings its own snapshot; staff and dealer photo magnets get their print record.
          shopLineData:
            params.shopLineData?.[i] ??
            ((photoRecordAfterEdit({
              stored: null,
              isPaper: li.productType === "paper_print",
              files: li.files,
              site: false,
              manualUnitPriceMdl: r.manualUnitPriceMdl,
              locale: params.order.shopLocale,
            }) ?? undefined) as Prisma.InputJsonValue | undefined),
          files: {
            create: li.files.map((file) => ({
              orderId: o.id,
              fileName: file.fileName,
              fileUrl: file.fileUrl,
              copies: file.copies,
              color: file.color,
              paperType: file.paperType,
              pageCount: file.pageCount,
              // Sticker «Пакет файлов» of mixed sizes: each design's own size.
              ...stickerFileSizeColumns(r.businessCardExtras?.businessCardLineData, file.stickerSize),
            })),
          },
        },
      });
    }

    const stockRes = params.skipStock
      ? { needsProcurement: false, procurementMeta: undefined }
      : await deductStockForAdminOrderLines(tx, {
          orderId: o.id,
          orderNumber: o.orderNumber,
          createdById: actorId,
          resolved,
        });

    await renameGeneratedLayoutsInTx(tx, o.id);
    // Photos belong to the lab; an order created straight for the workshop queues them there.
    await settleOrderPlacesInTx(tx, o.id, {
      userId: actorId ?? "client",
      newLineIds: "all",
      created: true,
      handOver: isWorkshopPhaseStatus(o.status),
    });

    let out = await tx.order.findUniqueOrThrow({
      where: { id: o.id },
      include: ORDER_WITH_LINES_INCLUDE,
    });

    if (stockRes.needsProcurement && stockRes.procurementMeta) {
      out = await tx.order.update({
        where: { id: o.id },
        data: {
          needsProcurement: true,
          procurementMeta: stockRes.procurementMeta,
        },
        include: ORDER_WITH_LINES_INCLUDE,
      });
    }

    await tx.orderLog.create({
      data: {
        orderId: out.id,
        userId: actorId ?? "client",
        action: "order_created",
      },
    });

    if (params.afterCreate) await params.afterCreate(tx, out);

    return out;
  }, HEAVY_TX_OPTIONS);
}
