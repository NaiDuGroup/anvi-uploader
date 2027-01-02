import { settleOrderPlacesInTx } from "@/lib/photoLab/orderPlaces";
import { randomUUID } from "node:crypto";
import { storedLinePriceStillApplies } from "@/lib/orderLines/lineSpecKey";
import type { PositionLine } from "@/lib/orderCreate/samePositions";
import { renameGeneratedLayoutsInTx } from "@/lib/files/generatedLayoutName";
import {
  isManualUnitPriceType,
  resolveManualPriceInput,
  storedManualLineTotalMdl,
} from "@/lib/orderLines/manualLinePrice";
import type { File as DbFile, Order, OrderLine } from "@prisma/client";
import type { Prisma } from "@prisma/client";
import { LF_CUT_LINES_STARTED_CODE, lineLfContourCut, storedLfContourCutInput } from "@/lib/largeFormat/lfContourCut";
import { Prisma as PrismaNs } from "@prisma/client";
import { newLineProductionFields } from "@/lib/orderLineStatusSync";
import { ORDER_FILES_CHANGED_CODE } from "@/lib/orderEditCodes";
import { isWorkshopPhaseStatus } from "@/lib/orderStatusFromLines";
import { rederiveOrderStatusInTx } from "@/lib/orderLineStatusUpdate";
import { markLayoutFixedLinesInTx } from "@/lib/orderLineLayoutIssue";
import { LAYOUT_ISSUE_ARCHIVE_REASON } from "@/lib/layoutIssue";
import { diffOrderEdit, type OrderEditChange, type OrderHistorySnapshot } from "@/lib/orderEditDiff";
import { orderLineHistorySnapshot } from "@/lib/orderEditSnapshot";
import { logNameHintsLeft } from "@/lib/orderNameHintsLog";
import type {
  AdminOrderLineInput,
  LineFileInput,
  UpdateAdminOrderInput,
} from "@/lib/validations";
import type { MugLayoutData, NotebookLayoutData, PenLayoutData } from "@/lib/validations";
import { returnMugStockForOrder } from "@/lib/mug/mugOrderStock";
import { carryShopSheetFields, shopPackRunToKeep } from "@/lib/shop/shopOrderEdit";
import { magnetAtPaperSize, photoMagnetsOfFiles, photoRecordAfterEdit, type PhotoMagnet, type PhotoRecordFile } from "@/lib/shop/photoLineRecord";
import { movedPhotosLine, movedPhotosRecord } from "@/lib/walkIn/photoLineEdit";
import { isAtListPrice, listUnitPrice } from "@/lib/walkIn/listPrice";
import { lostChoiceNote, notesWith } from "@/lib/walkIn/printRecord";
import { returnMaterialStockForOrder } from "@/lib/stock/unified/materialOrderStock";
import { applyGiftSetsToResolved } from "@/lib/giftSet/giftSetServer";
import { storedGiftSetPrices, storedReadySets } from "@/lib/giftSet/giftSet";
import { returnNotebookStockForOrder } from "@/lib/notebook/notebookOrderStock";
import { returnPenStockForOrder } from "@/lib/pen/penOrderStock";
import {
  buildOrderDenormalizedScalars,
  computeOrderProductTypeForAdmin,
  deductStockForAdminOrderLines,
  adminOrderDtfRunQuantities,
  resolveAdminOrderLineProducts,
  resolveSheetProductLine,
  resolvedLineStockVariantId,
  type ResolvedAdminOrderLine,
} from "@/lib/adminOrderCreateHelpers";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import {
  groupLinesForPacking,
  resolveLargeFormatLineGroup,
} from "@/lib/largeFormat/lfCrossLinePacking";
import { withMatchedLfSizePresets } from "@/lib/largeFormat/lfSizePresetMatch";
import {
  businessCardTrimSize,
  parseBusinessCardLineData,
} from "@/lib/businessCard/parseBusinessCardLineData";
import { priceEditedSheetLine } from "@/lib/businessCard/manualSheetLinePrice";
import { applyManualLinePriceToResolved } from "@/lib/orderLines/applyManualLinePrice";
import { returnPrinterConsumablesForOrder } from "@/lib/stock/unified/printers";
import { toOrderPriceDecimal } from "@/lib/orderPriceDecimal";
import { isSheetProductType } from "@/lib/sheetProduct/sheetProductConfig";
import { workshopSheetAfterEdit } from "@/lib/sheetProduct/workshopSheet";
import { returnDtfStockForOrder } from "@/lib/dtf/dtfOrderStock";
import { dtfInputFromLineData } from "@/lib/dtf/dtfInputFromLineData";
import { parseDtfLineData } from "@/lib/dtf/parseDtfLineData";
import { returnUvStockForOrder } from "@/lib/uv/uvOrderStock";
import { uvInputFromLineData, withSavedMainZone } from "@/lib/uv/uvInputFromLineData";
import { keepReadOfDeletedLines } from "@/lib/comments/audienceDb";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { returnSublimationStockForOrder } from "@/lib/sublimation/sublimationOrderStock";
import { sublimationInputFromLineData } from "@/lib/sublimation/sublimationInputFromLineData";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import { CUSTOM_ITEM_PRODUCT_TYPE, parseCustomItemLineData } from "@/lib/customItem";
import { isStockItemProductType, parseStockItemLineData } from "@/lib/stockItem/stockItem";
import { returnStockItemStockForOrder } from "@/lib/stockItem/stockItemOrderStock";
import { stickerFileSizeColumns } from "@/lib/stickerSheet/stickerSheet";

export type OrderWithLinesAndFiles = Order & {
  orderLines: (OrderLine & { files: DbFile[] })[];
  files: DbFile[];
};

function collectFilesById(order: OrderWithLinesAndFiles): Map<string, DbFile> {
  const m = new Map<string, DbFile>();
  for (const line of order.orderLines) {
    for (const f of line.files) {
      m.set(f.id, f);
    }
  }
  for (const f of order.files) {
    m.set(f.id, f);
  }
  return m;
}

/** What every stored file of the order is as a photo magnet (null = on paper), by file id. */
function storedPhotoMagnets(order: OrderWithLinesAndFiles): Map<string, PhotoMagnet | null> {
  return new Map(
    order.orderLines.flatMap((l) => {
      const magnets = l.productType === "paper_print" ? photoMagnetsOfFiles(l.shopLineData, l.files) : [];
      return l.files.map((f, i) => [f.id, magnets[i] ?? null] as const);
    }),
  );
}

export function mergeExistingOrderFile(
  dbFile: DbFile,
  patch: {
    fileId: string;
    copies?: number;
    color?: "bw" | "color";
    paperType?: string;
    pageCount?: number | null;
    stickerSize?: { widthMm: number; heightMm: number } | null;
    photoMagnet?: PhotoMagnet | null;
    photoFinish?: LineFileInput["photoFinish"];
  },
  /** The magnet the file is now ({@link storedPhotoMagnets}). */
  storedMagnet: PhotoMagnet | null = null,
): LineFileInput {
  return {
    fileName: dbFile.fileName,
    fileUrl: dbFile.fileUrl,
    copies: patch.copies ?? dbFile.copies,
    color: patch.color ?? (dbFile.color === "color" ? "color" : "bw"),
    paperType:
      patch.paperType ??
      (dbFile.paperType != null ? dbFile.paperType : undefined),
    pageCount:
      patch.pageCount !== undefined
        ? patch.pageCount ?? undefined
        : dbFile.pageCount ?? undefined,
    // Sticker «Пакет файлов»: absent = as stored (a re-save keeps every design's own size).
    stickerSize:
      patch.stickerSize !== undefined
        ? patch.stickerSize
        : dbFile.stickerWidthMm != null && dbFile.stickerHeightMm != null
          ? { widthMm: dbFile.stickerWidthMm, heightMm: dbFile.stickerHeightMm }
          : null,
    // Photo magnet: absent = as stored, at the size the file has now.
    photoMagnet:
      patch.photoMagnet !== undefined
        ? patch.photoMagnet
        : magnetAtPaperSize(storedMagnet, patch.paperType ?? dbFile.paperType),
    photoFinish: patch.photoFinish,
  };
}

function parseJsonLayout<T>(raw: unknown): T | undefined {
  if (raw == null || typeof raw !== "object") return undefined;
  return raw as T;
}

/**
 * Large-format material of an edited line, mirroring create: a `materialFamilyKey`
 * (min-sufficient billing roll, e.g. «ORACAL MATT») or a concrete roll id.
 * - payload family key → family;
 * - payload roll id → that roll;
 * - neither → as stored: the family when the line was priced by family
 *   (`pricingPolicy: "min_sufficient_width"`), else the stored roll.
 * Without this an edit turned every family line into its billing roll and re-priced it.
 */
export function lfMaterialOrFamilyForUpdate(
  pl: { productType: string; largeFormatMaterialId?: string; materialFamilyKey?: string },
  dbMaterialId: string | null,
  prevLf: { pricingPolicy?: string; materialFamilyKey?: string } | null,
): { largeFormatMaterialId?: string; materialFamilyKey?: string } {
  if (pl.productType !== "large_format_print") {
    return pl.largeFormatMaterialId ? { largeFormatMaterialId: pl.largeFormatMaterialId } : {};
  }
  if (pl.materialFamilyKey) return { materialFamilyKey: pl.materialFamilyKey };
  if (pl.largeFormatMaterialId) return { largeFormatMaterialId: pl.largeFormatMaterialId };
  if (prevLf?.pricingPolicy === "min_sufficient_width" && prevLf.materialFamilyKey) {
    return { materialFamilyKey: prevLf.materialFamilyKey };
  }
  return dbMaterialId ? { largeFormatMaterialId: dbMaterialId } : {};
}

/**
 * Resolver input of every line of an update payload: existing files merged
 * with their stored rows, layouts and line settings the payload leaves out
 * taken from the stored line.
 */
export function buildAdminOrderUpdateLineInputs(
  order: OrderWithLinesAndFiles,
  validated: Pick<UpdateAdminOrderInput, "lines">,
): AdminOrderLineInput[] {
  const filesById = collectFilesById(order);
  const lineById = new Map(order.orderLines.map((l) => [l.id, l]));
  const magnets = storedPhotoMagnets(order);

  const lineInputs: AdminOrderLineInput[] = [];

  for (const pl of validated.lines) {
    const dbLine = pl.orderLineId ? lineById.get(pl.orderLineId) ?? null : null;

    const mergedFiles: LineFileInput[] = [];
    for (const spec of pl.files) {
      if ("fileId" in spec) {
        const dbf = filesById.get(spec.fileId);
        if (!dbf || dbf.orderId !== order.id) {
          throw new AdminOrderUpdateError(ORDER_FILES_CHANGED_CODE);
        }
        mergedFiles.push(mergeExistingOrderFile(dbf, spec, magnets.get(dbf.id)));
      } else {
        mergedFiles.push(spec);
      }
    }

    let mugLayoutData: MugLayoutData | undefined;
    let notebookLayoutData: NotebookLayoutData | undefined;

    if (pl.productType === "mug") {
      mugLayoutData =
        pl.mugLayoutData ??
        parseJsonLayout<MugLayoutData>(dbLine?.mugLayoutData) ??
        ({
          templateId: "text_photo",
          text: "",
          fontFamily: "Roboto",
          textColor: "#000000",
          backgroundColor: "transparent",
          photoUrls: [],
          photoSettings: [],
        } satisfies MugLayoutData);
    }

    if (pl.productType === "notebook") {
      notebookLayoutData =
        pl.notebookLayoutData ??
        parseJsonLayout<NotebookLayoutData>(dbLine?.notebookLayoutData) ??
        ({
          templateId: "text_photo",
          text: "",
          fontFamily: "Roboto",
          textColor: "#000000",
          backgroundColor: "transparent",
          photoUrls: [],
          photoSettings: [],
        } satisfies NotebookLayoutData);
    }

    const prevLf =
      pl.productType === "large_format_print"
        ? parseLargeFormatLineData(dbLine?.largeFormatLineData)
        : null;

    const prevBc =
      isSheetProductType(pl.productType)
        ? parseBusinessCardLineData(dbLine?.businessCardLineData)
        : null;
    /** Pre-preset rows only stored the footprint, so derive the finished size. */
    const prevBcTrim = prevBc ? businessCardTrimSize(prevBc) : null;
    // A tab opened before packs existed sends the line without its pack: saving that would drop every other design.
    if (prevBc?.postcard?.pack && pl.productType === "postcard" && pl.postcard != null && pl.postcard.pack == null) {
      throw new AdminOrderUpdateError("postcard_pack_files");
    }
    const prevCustom =
      pl.productType === CUSTOM_ITEM_PRODUCT_TYPE ? parseCustomItemLineData(dbLine?.customItemData) : null;
    const prevStock = isStockItemProductType(pl.productType) ? storedStockItemOf(dbLine) : null;

    const lineInput: AdminOrderLineInput = {
      productType: pl.productType,
      mugLayoutData,
      mugProductId: pl.mugProductId,
      mugOther: pl.mugOther,
      notebookLayoutData,
      notebookProductId: pl.notebookProductId,
      notebookOther: pl.notebookOther,
      // Pen fields were not passed through before, so editing an order with a pen line failed.
      penLayoutData:
        pl.productType === "pen"
          ? (pl.penLayoutData ?? parseJsonLayout<PenLayoutData>(dbLine?.penLayoutData))
          : undefined,
      penProductId: pl.penProductId,
      penOther: pl.penOther,
      // Concrete roll or family (as on create): the payload's choice when sent, else the stored one.
      ...lfMaterialOrFamilyForUpdate(pl, dbLine?.largeFormatMaterialId ?? null, prevLf),
      printWidthCm: pl.printWidthCm ?? prevLf?.printWidthCm,
      printHeightCm: pl.printHeightCm ?? prevLf?.printHeightCm,
      quantity: pl.quantity ?? prevLf?.quantity ?? prevBc?.quantity ?? prevCustom?.quantity ?? prevStock?.data?.quantity,
      customerType:
        pl.customerType ?? prevLf?.customerType ?? prevBc?.customerType,
      sheetPaperId:
        pl.sheetPaperId ?? dbLine?.sheetPaperId ?? prevBc?.paperSnapshot.id,
      cardSides: pl.cardSides ?? prevBc?.sides,
      /**
       * A pre-preset row must fall back to `"custom"` plus its stored trim
       * size: leaving this undefined would let the resolver apply the default
       * preset and silently resize the cards on an unrelated edit.
       */
      cardPresetId:
        pl.cardPresetId ?? (prevBc ? (prevBc.presetId ?? "custom") : undefined),
      cardTrimWidthCm: pl.cardTrimWidthCm ?? prevBcTrim?.widthCm,
      cardTrimHeightCm: pl.cardTrimHeightCm ?? prevBcTrim?.heightCm,
      sticker:
        pl.sticker ??
        (prevBc?.stickerSheet
          ? {
              shape: prevBc.stickerSheet.shape,
              widthMm: prevBc.stickerSheet.widthMm,
              heightMm: prevBc.stickerSheet.heightMm,
              cut: prevBc.stickerSheet.cut,
              format: prevBc.stickerSheet.format,
              quantityMode: prevBc.stickerSheet.quantityMode,
              // «Как резать» stays as stored (a line without it is cut by the shape).
              cutMode: prevBc.stickerSheet.cutModeChoice ?? prevBc.stickerSheet.cutMode ?? "shape",
              cutModeResolved: prevBc.stickerSheet.cutMode,
              ...(prevBc.stickerSheet.pooled ? { pooled: true } : {}),
            }
          : undefined),
      postcard:
        pl.postcard ??
        (prevBc?.postcard
          ? {
              purpose: prevBc.postcard.purpose,
              format: prevBc.postcard.format,
              wholeSheet: prevBc.postcard.wholeSheet,
              lamination: prevBc.postcard.lamination,
              creaseLines: prevBc.postcard.creaseLines,
              roundedCorners: prevBc.postcard.roundedCorners,
              figuredCut: false,
              ...(prevBc.postcard.pack ? { pack: prevBc.postcard.pack } : {}),
            }
          : undefined),
      // Flyer lamination: the payload's choice when sent (`null` clears), else the stored one
      // (a storefront line's `shopPrint.lamination` counts — the buyer paid for it).
      flyerLamination:
        pl.flyerLamination !== undefined
          ? pl.flyerLamination
          : (prevBc?.flyerLamination?.finish ?? prevBc?.shopPrint?.lamination ?? null),
      /** Honour explicit `null` (custom size) over previous preset; `undefined` keeps previous. */
      lfSizePresetId:
        pl.lfSizePresetId !== undefined
          ? pl.lfSizePresetId
          : (prevLf?.sizePresetSnapshot?.presetId ?? null),
      // Banner finishing / roll-up set: `undefined` keeps the stored one, `null` clears it, `{}` = asked, nothing chosen.
      lfFinishing: pl.lfFinishing !== undefined ? pl.lfFinishing : (prevLf?.finishing?.input ?? (prevLf?.noFinishing ? {} : null)),
      lfKit: pl.lfKit !== undefined ? pl.lfKit : (prevLf?.kit?.id ?? null),
      // «Резка по контуру»: the payload's option when sent (`null` clears), else the stored one.
      contourCut: pl.contourCut !== undefined ? lineLfContourCut(pl) : storedLfContourCutInput(prevLf?.contourCut),
      // «Край холста»: the payload's choice when sent, else the stored one (dropped when the material is no longer canvas).
      canvasEdge: pl.canvasEdge ?? prevLf?.canvasEdge,
      lfFileBatch: pl.lfFileBatch,
      dtf:
        pl.productType === "dtf_apparel"
          ? (pl.dtf ?? dtfInputFromLineData(parseDtfLineData(dbLine?.dtfLineData)))
          : undefined,
      uv:
        pl.productType === "uv_print"
          ? withSavedMainZone(pl.uv ?? uvInputFromLineData(parseUvLineData(dbLine?.uvLineData)), parseUvLineData(dbLine?.uvLineData))
          : undefined,
      sublimation:
        pl.productType === "sublimation_print"
          ? (pl.sublimation ??
            sublimationInputFromLineData(parseSublimationLineData(dbLine?.sublimationLineData)))
          : undefined,
      // «Набор»: sent with every line of a set; absent = the line is not (or no longer) in a set.
      set: pl.set,
      // «Другое изделие»: the payload's name / comment, else the stored ones.
      customItem:
        pl.productType === CUSTOM_ITEM_PRODUCT_TYPE
          ? (pl.customItem ?? (prevCustom ? { name: prevCustom.name, comment: prevCustom.comment } : undefined))
          : undefined,
      // «Товар со склада»: the payload's goods and comment, else the stored ones.
      stockItem: isStockItemProductType(pl.productType)
        ? (pl.stockItem ??
          (prevStock?.variantId ? { variantId: prevStock.variantId, comment: prevStock.data?.comment } : undefined))
        : undefined,
      files: mergedFiles,
    };

    if (lineInput.productType === "large_format_print") {
      if (
        (lineInput.largeFormatMaterialId == null && lineInput.materialFamilyKey == null) ||
        lineInput.printWidthCm == null ||
        !Number.isFinite(lineInput.printWidthCm) ||
        lineInput.printHeightCm == null ||
        !Number.isFinite(lineInput.printHeightCm) ||
        lineInput.quantity == null ||
        lineInput.customerType == null
      ) {
        throw new AdminOrderUpdateError("Incomplete large format line");
      }
    }

    if (isSheetProductType(lineInput.productType)) {
      const hasSize =
        lineInput.cardPresetId != null && lineInput.cardPresetId !== "custom"
          ? true
          : lineInput.cardTrimWidthCm != null &&
            lineInput.cardTrimHeightCm != null;
      if (
        lineInput.sheetPaperId == null ||
        lineInput.quantity == null ||
        !hasSize
      ) {
        throw new AdminOrderUpdateError("Incomplete business card line");
      }
    }

    lineInputs.push(lineInput);
  }

  return lineInputs;
}

/** The goods of a stored «Товар со склада» line; null for every other line. */
export function storedStockItemOf(dbLine: Pick<OrderLine, "productType" | "stockVariantId" | "stockItemData"> | null | undefined) {
  if (!dbLine || !isStockItemProductType(dbLine.productType)) return null;
  return { variantId: dbLine.stockVariantId, data: parseStockItemLineData(dbLine.stockItemData) };
}

export function resolvedLineSpecSource(r: ResolvedAdminOrderLine): PositionLine {
  return {
    productType: r.input.productType,
    files: r.input.files,
    stockVariantId: resolvedLineStockVariantId(r),
    customItemData: r.customItemExtras?.customItemData,
    stockItemData: r.stockItemExtras?.stockItemData,
    largeFormatLineData: r.largeFormatExtras?.largeFormatLineData,
    dtfLineData: r.dtfExtras?.dtfLineData,
    uvLineData: r.uvExtras?.uvLineData,
    sublimationLineData: r.sublimationExtras?.sublimationLineData,
    businessCardLineData: r.businessCardExtras?.businessCardLineData,
    setData: r.giftSetExtras?.setData,
  };
}

export function dbLineSpecSource(l: OrderWithLinesAndFiles["orderLines"][number]): PositionLine {
  return {
    productType: l.productType,
    files:
      l.productType === "paper_print"
        ? photoMagnetsOfFiles(l.shopLineData, l.files).map((photoMagnet, i) => ({ ...l.files[i]!, photoMagnet }))
        : l.files,
    stockVariantId: l.stockVariantId,
    customItemData: l.customItemData,
    stockItemData: l.stockItemData,
    largeFormatLineData: l.largeFormatLineData,
    dtfLineData: l.dtfLineData,
    uvLineData: l.uvLineData,
    sublimationLineData: l.sublimationLineData,
    businessCardLineData: l.businessCardLineData,
    setData: l.setData,
  };
}

/**
 * Staff «ручная цена» an edited UV / sublimation line ends up with: the
 * payload's figure when sent (null clears), else the stored line's (same
 * type). Null for other product types.
 */
export function printManualLineTotalAfterEdit(
  pl: { productType: string; manualLineTotalMdl?: number | null },
  dbLine: Pick<OrderLine, "productType" | "uvLineData" | "sublimationLineData"> | null | undefined,
): number | null {
  if (pl.productType !== "uv_print" && pl.productType !== "sublimation_print") return null;
  const same = dbLine && dbLine.productType === pl.productType ? dbLine : null;
  const stored = storedManualLineTotalMdl(
    pl.productType === "uv_print" ? same?.uvLineData : same?.sublimationLineData,
  );
  return resolveManualPriceInput(pl.manualLineTotalMdl, stored);
}

/** Build resolver input from PATCH payload + DB row fallback for layouts. */
export async function resolveLinesForAdminOrderUpdate(
  order: OrderWithLinesAndFiles,
  validated: UpdateAdminOrderInput,
  /** See {@link applyStoredLinePricesToResolved}. */
  opts?: { listPrices?: boolean },
): Promise<ResolvedAdminOrderLine[]> {
  const lineInputs = buildAdminOrderUpdateLineInputs(order, validated);

  // Same-material large-format lines share one layout and one retail minimum,
  // exactly as on order create — otherwise an edit would re-price them one by
  // one and the total would jump.
  const resolved: ResolvedAdminOrderLine[] = new Array(lineInputs.length);
  // A custom size on the material's price list is billed as that preset, on its own (not pooled).
  for (const [, lineIndices] of groupLinesForPacking(await withMatchedLfSizePresets(lineInputs))) {
    const groupResults = await resolveLargeFormatLineGroup(
      lineIndices.map((i) => ({ lineIndex: i, input: lineInputs[i]! })),
    );
    lineIndices.forEach((lineIndex, j) => {
      const result = groupResults[j]!;
      resolved[lineIndex] = {
        input: lineInputs[lineIndex]!,
        largeFormatExtras: {
          largeFormatMaterialId: result.largeFormatMaterialId,
          largeFormatLineData:
            result.largeFormatLineData as unknown as Prisma.InputJsonValue,
        },
      };
    });
  }
  // Storefront pack lines (flyers / cards) re-saved as they were: the buyer's run and pack price.
  const storedById = new Map(order.orderLines.map((l) => [l.id, l]));
  for (let i = 0; i < lineInputs.length; i++) {
    if (resolved[i]) continue;
    const pl = validated.lines[i];
    const dbLine = pl?.orderLineId ? storedById.get(pl.orderLineId) : undefined;
    const li = lineInputs[i]!;
    const keep = dbLine ? shopPackRunToKeep(dbLine, li) : null;
    if (!keep || !li.sheetPaperId) continue;
    const res = await resolveSheetProductLine({
      productType: li.productType as "flyer" | "business_card",
      sheetPaperId: li.sheetPaperId,
      quantity: keep.quantity,
      sides: li.cardSides ?? "one",
      cardPresetId: li.cardPresetId,
      cardTrimWidthCm: li.cardTrimWidthCm,
      cardTrimHeightCm: li.cardTrimHeightCm,
      customerType: "retail",
      shopPack: keep.shopPack,
      lamination: li.productType === "flyer" ? (li.flyerLamination ?? null) : null,
    });
    // A staff «ручная цена» is applied below (`applyStoredLinePricesToResolved`).
    resolved[i] = {
      input: { ...li, quantity: keep.quantity },
      businessCardExtras: {
        sheetPaperId: res.sheetPaperId,
        businessCardLineData: res.businessCardLineData as unknown as Prisma.InputJsonValue,
      },
    };
  }
  const dtfRuns = adminOrderDtfRunQuantities(lineInputs);
  for (let i = 0; i < lineInputs.length; i++) {
    if (resolved[i]) continue;
    const pl = validated.lines[i];
    const dbLine = pl?.orderLineId ? storedById.get(pl.orderLineId) : undefined;
    resolved[i] = await resolveAdminOrderLineProducts(lineInputs[i]!, dtfRuns[i], {
      // UV / sublimation without a rate: the staff «ручная цена» (sent or kept) bills it.
      allowUnpricedPrint: pl ? printManualLineTotalAfterEdit(pl, dbLine) != null : false,
      storedStockItem: storedStockItemOf(dbLine),
    });
  }

  applyStoredLinePricesToResolved(order, validated.lines, resolved, opts);
  carryShopSheetFieldsToResolved(order, validated.lines, resolved);

  // «Набор»: the set price wins over a line's manual price (staff may set the price of one set).
  // A saved set keeps its stored price when the template price changed since (season prices).
  // Same for a colour marked «Нет в наличии» since: the saved set may keep it.
  await applyGiftSetsToResolved(resolved, {
    allowManualPrice: true,
    storedPrices: storedGiftSetPrices(order.orderLines),
    storedReady: storedReadySets(order.orderLines),
  });

  return resolved;
}

/**
 * Prices an edit keeps from the stored lines (matched by `orderLineId`):
 * - a stored sheet-product line whose run did not change keeps its sold price
 *   (an unrelated edit must not re-price it at today's rate);
 * - staff «ручная цена» (sheet line total, snapshot line total, price per piece):
 *   a number sets it, null clears it, absent keeps the stored one — dealer
 *   edits never send it, so the studio's prices survive them (`manualLinePrice.ts`).
 * «Набор» lines are left to `applyGiftSetsToResolved`.
 */
export function applyStoredLinePricesToResolved(
  order: Pick<OrderWithLinesAndFiles, "orderLines">,
  lines: readonly { orderLineId?: string; manualLineTotalMdl?: number | null; manualUnitPriceMdl?: number | null; customerType?: string; files?: readonly object[] }[],
  resolved: ResolvedAdminOrderLine[],
  /**
   * Dealer edit: a studio price stays only while the line is what the studio
   * priced (`storedLinePriceStillApplies`): per piece — same spec (a new
   * quantity multiplies it); line total — same spec and quantity. Otherwise it
   * is dropped and the line waits for the studio again. Staff edits keep / set
   * prices as sent.
   */
  opts?: {
    dealerEdit?: boolean;
    /** Retail studio order: photos and documents of the price list follow it (`walkIn/listPrice.ts`) unless the staff typed a price. */
    listPrices?: boolean;
  },
): void {
  const lineById = new Map(order.orderLines.map((l) => [l.id, l]));
  lines.forEach((pl, i) => {
    const r = resolved[i];
    if (!r?.businessCardExtras) return;
    const next = parseBusinessCardLineData(r.businessCardExtras.businessCardLineData);
    if (!next) return;
    const dbLine = pl.orderLineId ? lineById.get(pl.orderLineId) : undefined;
    const prev =
      dbLine && dbLine.productType === r.input.productType
        ? parseBusinessCardLineData(dbLine.businessCardLineData)
        : null;
    const priced = priceEditedSheetLine(next, prev, pl.manualLineTotalMdl);
    r.businessCardExtras = {
      ...r.businessCardExtras,
      businessCardLineData: priced as unknown as Prisma.InputJsonValue,
    };
  });

  // Other lines: the manual line total in the snapshot / price per piece on the
  // line (`orderLines/manualLinePrice.ts`); absent keeps the stored one.
  lines.forEach((pl, i) => {
    const r = resolved[i];
    if (!r || r.giftSetExtras || isSheetProductType(r.input.productType)) return;
    const dbLine = pl.orderLineId ? lineById.get(pl.orderLineId) : undefined;
    if (opts?.dealerEdit && dbLine) {
      const kind = isManualUnitPriceType(r.input.productType) ? "unit" : "lineTotal";
      if (!storedLinePriceStillApplies(resolvedLineSpecSource(r), dbLineSpecSource(dbLine), kind)) {
        applyManualLinePriceToResolved(r, { manualLineTotalMdl: null, manualUnitPriceMdl: null }, dbLine);
        return;
      }
    }
    applyManualLinePriceToResolved(r, pl, dbLine ?? null);
    if (opts?.listPrices && pl.customerType !== "dealer" && r.input.productType === "paper_print") {
      // Photos moved out of a position of many: what they were ordered as, and its price, is there.
      applyListPrice(r, pl.manualUnitPriceMdl, dbLine ?? movedPhotosLine((pl.files ?? []).map((f) => (f as { fileId?: string }).fileId), order.orderLines));
    }
  });
}

/** `sent`: a number = typed by staff; null = no typed price; absent = as stored. */
export function applyListPrice(
  r: ResolvedAdminOrderLine,
  sent: number | null | undefined,
  dbLine?: Pick<OrderLine, "productType" | "shopLineData" | "manualUnitPriceMdl"> | null,
): void {
  const stored = dbLine?.productType === "paper_print" ? dbLine : null;
  if (sent != null) return;
  if (sent === undefined && stored?.manualUnitPriceMdl != null && !isAtListPrice(stored.shopLineData, stored.manualUnitPriceMdl)) {
    r.manualUnitPriceMdl = stored.manualUnitPriceMdl;
    return;
  }
  const unit = listUnitPrice(stored?.shopLineData, r.input.files);
  if (unit !== undefined) r.manualUnitPriceMdl = unit;
}

/**
 * Storefront sheet lines (flyers, cards): an edit keeps the checkout's
 * `artworkFit` / `shopPrint` in the line data (`carryShopSheetFields`).
 */
export function carryShopSheetFieldsToResolved(
  order: Pick<OrderWithLinesAndFiles, "orderLines">,
  lines: readonly { orderLineId?: string }[],
  resolved: ResolvedAdminOrderLine[],
): void {
  const lineById = new Map(order.orderLines.map((l) => [l.id, l]));
  lines.forEach((pl, i) => {
    const r = resolved[i];
    if (!r?.businessCardExtras || !pl.orderLineId) return;
    const dbLine = lineById.get(pl.orderLineId);
    if (!dbLine || dbLine.productType !== r.input.productType) return;
    r.businessCardExtras = {
      ...r.businessCardExtras,
      businessCardLineData: carryShopSheetFields(
        dbLine.businessCardLineData,
        r.businessCardExtras.businessCardLineData,
      ) as Prisma.InputJsonValue,
    };
  });
}

export class AdminOrderUpdateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminOrderUpdateError";
  }
}

function orderLinePersistFields(
  r: ResolvedAdminOrderLine,
  sortOrder: number,
): Prisma.OrderLineUncheckedCreateWithoutOrderInput {
  const li = r.input;
  return {
    sortOrder,
    productType: li.productType,
    mugLayoutData:
      li.productType === "mug" && li.mugLayoutData != null
        ? (li.mugLayoutData as unknown as Prisma.InputJsonValue)
        : PrismaNs.JsonNull,
    mugProductSnapshot:
      (r.mugExtras?.mugProductSnapshot as Prisma.InputJsonValue | undefined) ??
      PrismaNs.JsonNull,
    notebookLayoutData:
      li.productType === "notebook" && li.notebookLayoutData != null
        ? (li.notebookLayoutData as unknown as Prisma.InputJsonValue)
        : PrismaNs.JsonNull,
    notebookProductSnapshot:
      (r.notebookExtras?.notebookProductSnapshot as
        | Prisma.InputJsonValue
        | undefined) ?? PrismaNs.JsonNull,
    penLayoutData:
      li.productType === "pen" && li.penLayoutData != null
        ? (li.penLayoutData as unknown as Prisma.InputJsonValue)
        : PrismaNs.JsonNull,
    // Mug / pen / notebook lines reference their unified variant.
    stockVariantId: resolvedLineStockVariantId(r),
    penProductSnapshot:
      (r.penExtras?.penProductSnapshot as Prisma.InputJsonValue | undefined) ??
      PrismaNs.JsonNull,
    largeFormatMaterialId:
      li.productType === "large_format_print"
        ? (r.largeFormatExtras?.largeFormatMaterialId ?? null)
        : null,
    largeFormatLineData:
      li.productType === "large_format_print"
        ? ((r.largeFormatExtras?.largeFormatLineData ?? PrismaNs.JsonNull) as
            | Prisma.InputJsonValue
            | typeof PrismaNs.JsonNull)
        : PrismaNs.JsonNull,
    sheetPaperId:
      isSheetProductType(li.productType)
        ? (r.businessCardExtras?.sheetPaperId ?? null)
        : null,
    businessCardLineData:
      isSheetProductType(li.productType)
        ? ((r.businessCardExtras?.businessCardLineData ?? PrismaNs.JsonNull) as
            | Prisma.InputJsonValue
            | typeof PrismaNs.JsonNull)
        : PrismaNs.JsonNull,
    workshopSheet: r.businessCardExtras?.workshopSheet ?? null,
    dtfLineData:
      li.productType === "dtf_apparel" && r.dtfExtras
        ? (r.dtfExtras.dtfLineData as unknown as Prisma.InputJsonValue)
        : PrismaNs.JsonNull,
    uvLineData:
      li.productType === "uv_print" && r.uvExtras
        ? (r.uvExtras.uvLineData as unknown as Prisma.InputJsonValue)
        : PrismaNs.JsonNull,
    sublimationLineData:
      li.productType === "sublimation_print" && r.sublimationExtras
        ? (r.sublimationExtras.sublimationLineData as unknown as Prisma.InputJsonValue)
        : PrismaNs.JsonNull,
    manualUnitPriceMdl: r.manualUnitPriceMdl ?? null,
    customItemData: r.customItemExtras
      ? (r.customItemExtras.customItemData as unknown as Prisma.InputJsonValue)
      : PrismaNs.JsonNull,
    stockItemData: r.stockItemExtras
      ? (r.stockItemExtras.stockItemData as unknown as Prisma.InputJsonValue)
      : PrismaNs.JsonNull,
    setGroupId: r.giftSetExtras?.setGroupId ?? null,
    setData: r.giftSetExtras
      ? (r.giftSetExtras.setData as unknown as Prisma.InputJsonValue)
      : PrismaNs.JsonNull,
  };
}

export type AdminOrderScalarPatch = {
  phone: string;
  clientName: string | null;
  clientId: string | null;
  notes: string | null;
  price: number | null;
};

/**
 * A sticker «Пакет файлов» counted «листов»: each file's pieces as the
 * resolver laid them out (its sheets × its own count per sheet, the line
 * input's files one to one with the payload's); null for every other line.
 */
export function stickerPackResolvedCopies(r: ResolvedAdminOrderLine | undefined, fileCount: number): number[] | null {
  if (!r || r.input.productType !== "sticker_sheet") return null;
  const st = (r.businessCardExtras?.businessCardLineData as { stickerSheet?: { pooled?: boolean; quantityMode?: string } } | undefined)
    ?.stickerSheet;
  if (st?.pooled !== true || st.quantityMode !== "sheets" || r.input.files.length !== fileCount) return null;
  return r.input.files.map((f) => f.copies);
}

/**
 * Lines given «Резка по контуру» in one edit are saved as one line: it takes the
 * files of the others, which are then removed (`lfCutMergeRows.ts`); new files
 * join it too. The wizard never does that to a line whose work started; one
 * started while the form was open would vanish from the board (or the pieces
 * put on it would count as printed), so the save is refused. A line that waits
 * for a layout may get a new file in place of a removed one: the fix it waits
 * for. `order`: read under the order lock.
 */
export function assertCutLinesNotStarted(
  order: Pick<OrderWithLinesAndFiles, "orderLines">,
  lines: UpdateAdminOrderInput["lines"],
): void {
  const lineById = new Map(order.orderLines.map((l) => [l.id, l]));
  const lineByFileId = new Map(order.orderLines.flatMap((l) => l.files.map((f) => [f.id, l] as const)));
  for (const pl of lines) {
    const target = pl.orderLineId ? lineById.get(pl.orderLineId) : undefined;
    if (!target || pl.productType !== "large_format_print" || pl.contourCut == null) continue;
    const lineOf = pl.files.map((f) => ("fileId" in f ? lineByFileId.get(f.fileId) : undefined));
    const sources = lineOf.filter((l) => l != null && l.id !== target.id);
    const movedIntoStarted: boolean = sources.length > 0 && [target, ...sources].some((l) => l!.productionStatus !== "WAITING");
    const added: number = pl.files.filter((f) => !("fileId" in f)).length;
    const kept: number = lineOf.filter((l) => l?.id === target.id).length;
    // A stored line without files (they were deleted) gets its artwork back.
    const room: number =
      target.productionStatus === "WAITING" || target.files.length === 0
        ? Infinity
        : target.productionStatus === "NEEDS_LAYOUT"
          ? target.files.length - kept
          : 0;
    if (movedIntoStarted || added > room) throw new AdminOrderUpdateError(LF_CUT_LINES_STARTED_CODE);
  }
}

/**
 * Applies validated multi-line snapshot inside an existing transaction.
 */
export async function syncAdminOrderStructureInTx(
  tx: Prisma.TransactionClient,
  order: OrderWithLinesAndFiles,
  validated: Pick<UpdateAdminOrderInput, "lines">,
  resolved: ResolvedAdminOrderLine[],
  userId: string,
  scalarPatch: AdminOrderScalarPatch,
  opts?: {
    /**
     * Copy every file the edit drops (replaced or removed) to
     * `OrderFileArchive` before its row is deleted, so the staff keep the
     * previous version (dealer cabinet edits).
     */
    archiveRemovedFiles?: { reason: string };
    /**
     * Do not write the «order changed» history entry: the caller logs the
     * returned `changes` itself (dealer cabinet edit → `dealer_edited`).
     */
    skipChangeLog?: boolean;
  },
): Promise<{ archivedFiles: { id: string; fileName: string }[]; changes: OrderEditChange[] }> {
  assertCutLinesNotStarted(order, validated.lines);
  const filesById = collectFilesById(order);
  const before: OrderHistorySnapshot = {
    lines: order.orderLines.map(orderLineHistorySnapshot),
    price: order.price == null ? null : Number(order.price),
    phone: order.phone,
    clientId: order.clientId,
    clientName: order.clientName,
    notes: order.notes,
  };
  const oldLineIds = new Set(order.orderLines.map((l) => l.id));

  // «Товар со склада» first: it settles its variants whole, the per-variant returns below find nothing left of them.
  await returnStockItemStockForOrder(tx, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdById: userId,
  });
  // Rolls, paper, mugs / pens / notebooks: whatever the order still holds by the unified ledger
  // (independent of needsProcurement; rolls on the roll they sit on after layout transfers).
  await returnMaterialStockForOrder(tx, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdById: userId,
  });
  await returnMugStockForOrder(tx, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdById: userId,
  });
  await returnPenStockForOrder(tx, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdById: userId,
  });
  await returnNotebookStockForOrder(tx, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdById: userId,
  });
  await returnDtfStockForOrder(tx, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdById: userId,
  });
  await returnUvStockForOrder(tx, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdById: userId,
  });
  await returnSublimationStockForOrder(tx, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdById: userId,
  });
  // Ink / toner / DTF consumables: whatever the order still holds, by ledger (old orders: ink archive).
  await returnPrinterConsumablesForOrder(tx, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdById: userId,
  });

  // The workshop's «Лист» stays with an unchanged run (`workshopSheetAfterEdit`); new lines start on the default.
  const storedLines = new Map(order.orderLines.map((l) => [l.id, l]));
  validated.lines.forEach((pl, i) => {
    const r = resolved[i]!;
    const prev = pl.orderLineId ? storedLines.get(pl.orderLineId) : undefined;
    if (!r.businessCardExtras || !prev) return;
    r.businessCardExtras = {
      ...r.businessCardExtras,
      workshopSheet: workshopSheetAfterEdit(
        { productType: prev.productType, data: parseBusinessCardLineData(prev.businessCardLineData), workshopSheet: prev.workshopSheet },
        { productType: r.input.productType, data: parseBusinessCardLineData(r.businessCardExtras.businessCardLineData) },
      ),
    };
  });

  const targetLineIds: (string | null)[] = validated.lines.map((pl) => {
    if (pl.orderLineId && oldLineIds.has(pl.orderLineId)) {
      return pl.orderLineId;
    }
    return null;
  });

  for (let i = 0; i < targetLineIds.length; i++) {
    if (targetLineIds[i] !== null) continue;
    const fields = orderLinePersistFields(resolved[i]!, i);
    const nl = await tx.orderLine.create({
      data: {
        ...fields,
        orderId: order.id,
        // A line added by an edit starts where the order stands; in the
        // workshop phase it is new work (WAITING) and the order status is
        // re-derived below.
        ...(isWorkshopPhaseStatus(order.status)
          ? { productionStatus: "WAITING", workPlace: "workshop" }
          : newLineProductionFields(order.status)),
      },
    });
    targetLineIds[i] = nl.id;
  }

  const keepIds = new Set(targetLineIds.filter((id): id is string => id != null));

  for (let i = 0; i < targetLineIds.length; i++) {
    const id = targetLineIds[i]!;
    await tx.orderLine.update({
      where: { id },
      data: orderLinePersistFields(resolved[i]!, i),
    });
  }

  const magnets = storedPhotoMagnets(order);
  const desiredFileIds = new Set<string>();
  /** File URLs each kept line ends up with (to spot a replaced file on a «Нужен макет» line). */
  const newUrlsByLine = new Map<string, string[]>();
  /** New files of all lines, written in one query. */
  const newFiles: Prisma.FileCreateManyInput[] = [];
  /** Kept files already handled (one named twice in the request is written again, the last one wins). */
  const written = new Set<string>();
  /** Kept files that change, by what they change to: one query for all photos given another size. */
  const changedFiles = new Map<string, { ids: string[]; data: Prisma.FileUncheckedUpdateManyInput }>();
  const flushFiles = async (): Promise<void> => {
    for (const { ids, data } of changedFiles.values()) await tx.file.updateMany({ where: { id: { in: ids } }, data });
    changedFiles.clear();
  };
  /** Both sides / finish of walk-in prints whose record goes with this edit. */
  const lostChoices: (string | null)[] = [];

  for (let li = 0; li < validated.lines.length; li++) {
    const prismaLineId = targetLineIds[li]!;
    const lineUrls: string[] = newUrlsByLine.get(prismaLineId) ?? [];
    const recordFiles: PhotoRecordFile[] = [];
    newUrlsByLine.set(prismaLineId, lineUrls);
    // Sticker «Пакет файлов» of mixed sizes: every design keeps its own size on its row.
    const lineData = resolved[li]?.businessCardExtras?.businessCardLineData;
    // «Листов» pack: the pieces the server laid out (sheets × per sheet), never the sent ones.
    const packCopies = stickerPackResolvedCopies(resolved[li], validated.lines[li].files.length);
    let fileIndex = -1;
    for (const spec of validated.lines[li].files) {
      fileIndex += 1;
      if ("fileId" in spec) {
        const dbf = filesById.get(spec.fileId);
        if (!dbf || dbf.orderId !== order.id) {
          throw new AdminOrderUpdateError(ORDER_FILES_CHANGED_CODE);
        }
        desiredFileIds.add(spec.fileId);
        const merged = mergeExistingOrderFile(dbf, spec, magnets.get(dbf.id));
        recordFiles.push(merged);
        lineUrls.push(merged.fileUrl);
        const data = {
          orderLineId: prismaLineId,
          copies: packCopies?.[fileIndex] ?? merged.copies,
          color: merged.color,
          paperType: merged.paperType ?? null,
          pageCount: merged.pageCount ?? null,
          fileName: merged.fileName,
          fileUrl: merged.fileUrl,
          ...stickerFileSizeColumns(lineData, merged.stickerSize),
        };
        // A card pack holds hundreds of files: a row that stays as it is costs no query.
        // (`order` is read under the row lock, and a file is named once: see `written`.)
        const same = !written.has(spec.fileId) && (Object.keys(data) as (keyof typeof data)[]).every((k) => dbf[k] === data[k]);
        if (written.has(spec.fileId)) await flushFiles();
        if (!same) {
          // Name and key are the stored file's own (`mergeExistingOrderFile`): nothing to write.
          const { fileName: _name, fileUrl: _url, ...common } = data;
          void [_name, _url];
          const key: string = JSON.stringify(common);
          const group = changedFiles.get(key) ?? { ids: [] as string[], data: common };
          group.ids.push(spec.fileId);
          changedFiles.set(key, group);
        }
        written.add(spec.fileId);
      } else {
        lineUrls.push(spec.fileUrl);
        recordFiles.push(spec);
        const id = randomUUID();
        newFiles.push({
          id,
          orderId: order.id,
          orderLineId: prismaLineId,
          fileName: spec.fileName,
          fileUrl: spec.fileUrl,
          copies: packCopies?.[fileIndex] ?? spec.copies,
          color: spec.color,
          paperType: spec.paperType ?? null,
          pageCount: spec.pageCount ?? null,
          ...stickerFileSizeColumns(lineData, spec.stickerSize),
        });
        desiredFileIds.add(id);
      }
    }
    // Photo magnets: size, finish, copies and files of the print record follow the edit.
    const isPaper: boolean = validated.lines[li]!.productType === "paper_print";
    const before = storedLines.get(prismaLineId);
    // Walk-in photos given another size are a new line: what they were ordered as goes with them.
    const stored: unknown = before ? before.shopLineData : isPaper ? movedPhotosRecord(validated.lines[li]!.files.map((f) => ("fileId" in f ? f.fileId : undefined)), order.orderLines) : undefined;
    const record = photoRecordAfterEdit({
      stored,
      isPaper,
      files: recordFiles,
      site: order.source === "shop",
      manualUnitPriceMdl: resolved[li]!.manualUnitPriceMdl,
      locale: order.shopLocale,
    });
    if (isPaper) lostChoices.push(lostChoiceNote(stored, recordFiles, record));
    if (record !== undefined) {
      await tx.orderLine.update({
        where: { id: prismaLineId },
        data: { shopLineData: record === null ? PrismaNs.DbNull : (record as Prisma.InputJsonValue) },
      });
    }
  }
  await flushFiles();
  if (newFiles.length > 0) await tx.file.createMany({ data: newFiles });
  const notes: string | null = notesWith(scalarPatch.notes, lostChoices);

  // «Нужен макет» lines whose file set changed: the new file is the fix (step 3).
  const layoutFixedLineIds = order.orderLines
    .filter((l) => l.productionStatus === "NEEDS_LAYOUT" && newUrlsByLine.has(l.id))
    .filter((l) => {
      const before = l.files.map((f) => f.fileUrl).sort();
      const after = [...(newUrlsByLine.get(l.id) ?? [])].sort();
      return after.length > 0 && (before.length !== after.length || before.some((u, i) => u !== after[i]));
    })
    .map((l) => l.id);
  const fixedSet = new Set(layoutFixedLineIds);

  const archivedFiles: { id: string; fileName: string }[] = [];
  const archivedWithLine: { id: string; fileName: string; orderLineId: string }[] = [];
  const archiveReason =
    opts?.archiveRemovedFiles?.reason ?? (fixedSet.size > 0 ? LAYOUT_ISSUE_ARCHIVE_REASON : null);
  if (archiveReason) {
    const lineTypeById = new Map(order.orderLines.map((l) => [l.id, l.productType]));
    // Staff edit: only the replaced files of fixed lines are kept; dealer edit: every dropped file.
    const dropped = [...filesById.values()].filter(
      (f) => !desiredFileIds.has(f.id) && (opts?.archiveRemovedFiles || fixedSet.has(f.orderLineId)),
    );
    for (const f of dropped) {
      const row = await tx.orderFileArchive.create({
        data: {
          orderId: order.id,
          orderLineId: f.orderLineId,
          lineProductType: lineTypeById.get(f.orderLineId) ?? null,
          fileName: f.fileName,
          fileUrl: f.fileUrl,
          copies: f.copies,
          color: f.color,
          paperType: f.paperType,
          pageCount: f.pageCount,
          reason: archiveReason,
          archivedById: userId,
        },
        select: { id: true, fileName: true },
      });
      archivedFiles.push(row);
      archivedWithLine.push({ ...row, orderLineId: f.orderLineId });
    }
  }

  await tx.file.deleteMany({
    where: {
      orderId: order.id,
      id: { notIn: [...desiredFileIds] },
    },
  });

  await keepReadOfDeletedLines(tx, order.id, [...oldLineIds].filter((id) => !keepIds.has(id)));
  await tx.orderLine.deleteMany({
    where: {
      orderId: order.id,
      id: { notIn: [...keepIds] },
    },
  });

  const stockRes = await deductStockForAdminOrderLines(tx, {
    orderId: order.id,
    orderNumber: order.orderNumber,
    createdById: userId,
    resolved,
  });

  const orderProductType = computeOrderProductTypeForAdmin(resolved);
  const denorm = buildOrderDenormalizedScalars(orderProductType, resolved);

  await tx.order.update({
    where: { id: order.id },
    data: {
      ...denorm,
      phone: scalarPatch.phone,
      clientName: scalarPatch.clientName,
      clientId: scalarPatch.clientId,
      notes,
      price: toOrderPriceDecimal(scalarPatch.price),
      needsProcurement: stockRes.needsProcurement,
      procurementMeta:
        stockRes.needsProcurement && stockRes.procurementMeta != null
          ? stockRes.procurementMeta
          : PrismaNs.JsonNull,
    },
  });

  // Layout names follow the line's position and item (before the history reads them).
  await renameGeneratedLayoutsInTx(tx, order.id);

  // History: what this save changed (lines, quantities, price, client…); nothing → no entry.
  const afterLines = await tx.orderLine.findMany({
    where: { orderId: order.id },
    orderBy: { sortOrder: "asc" },
    include: { files: true },
  });
  const changes = diffOrderEdit(before, {
    lines: afterLines.map(orderLineHistorySnapshot),
    price: scalarPatch.price,
    phone: scalarPatch.phone,
    clientId: scalarPatch.clientId,
    clientName: scalarPatch.clientName,
    notes,
  });
  if (changes.length > 0 && !opts?.skipChangeLog) {
    await tx.orderLog.create({
      data: {
        orderId: order.id,
        userId,
        action: "field_updated",
        field: "order_structure",
        oldValue: "",
        newValue: "updated",
        metadata: { changes } as unknown as Prisma.InputJsonValue,
      },
    });
  }

  await logNameHintsLeft(tx, {
    orderId: order.id,
    userId,
    before: order,
    after: { notes, orderLines: afterLines },
  });

  // Flagged lines with a new file go back to WAITING (+ layoutFixedAt, logs).
  await markLayoutFixedLinesInTx(tx, {
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      orderLines: await tx.orderLine.findMany({
        where: { orderId: order.id },
        orderBy: { sortOrder: "asc" },
        select: { id: true, productionStatus: true },
      }),
    },
    lineIds: layoutFixedLineIds,
    userId,
    archivedFiles: archivedWithLine,
    // `archiveRemovedFiles` is the dealer cabinet edit: the client replaced the file.
    by: opts?.archiveRemovedFiles ? "client" : "staff",
  });

  // Lines added or removed in the workshop phase: the order status follows them.
  if (isWorkshopPhaseStatus(order.status)) {
    await rederiveOrderStatusInTx(tx, order.id, userId);
  }
  // Photos added, removed or turned into documents: their place, the lab queue and the status.
  await settleOrderPlacesInTx(tx, order.id, {
    userId,
    newLineIds: targetLineIds.filter((id): id is string => id != null && !oldLineIds.has(id)),
    filesChanged: true,
  });

  return { archivedFiles, changes };
}
