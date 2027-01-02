import type { Prisma } from "@prisma/client";
import { Prisma as PrismaNs } from "@prisma/client";
import type { AdminOrderLineInput, CreateAdminOrderInput, PostcardLineInput, ProductType, StickerLineInput } from "@/lib/validations";
import { isA3NativePaper } from "@/lib/businessCard/a3NativePaper";
import { buildPostcardLineData, parsePostcardSettings, type PostcardPresetId } from "@/lib/postcard/postcard";
import { postcardPackIssue } from "@/lib/postcard/postcardPackFiles";
import {
  buildStickerSheetLineData,
  parseStickerSheetSettings,
  stickerDoesNotFitMessageRu,
  sheetLinePaperSheets,
  sheetLineTonerClicks,
} from "@/lib/stickerSheet/stickerSheet";
import { prisma } from "@/lib/prisma";
import { mugVariantToSnapshot, otherMugProductSnapshot } from "@/lib/mug/mugProductSnapshot";
import { loadMugVariant } from "@/lib/mug/mugVariant";
import {
  notebookVariantToSnapshot,
  otherNotebookProductSnapshot,
} from "@/lib/notebook/notebookProductSnapshot";
import { loadNotebookVariant } from "@/lib/notebook/notebookVariant";
import { computeOrderProductTypeFromLines } from "@/lib/computeOrderProductType";
import {
  procurementMetaToJson,
  type OrderProcurementMetaItem,
} from "@/lib/orderProcurement";
import { mugOrderStockQuantityFromFiles } from "@/lib/mug/mugOrderStockQuantity";
import { notebookOrderStockQuantityFromFiles } from "@/lib/notebook/notebookOrderStockQuantity";
import { notebookLineTwoSided, notebookPieceFiles, notebookSideFromPaperType } from "@/lib/notebook/notebookSides";
import { penOrderStockQuantityFromFiles } from "@/lib/pen/penOrderStockQuantity";
import { consumeMugLineStock } from "@/lib/mug/mugOrderStock";
import { consumeNotebookLineStock } from "@/lib/notebook/notebookOrderStock";
import { consumePenLineStock } from "@/lib/pen/penOrderStock";
import { loadPenVariant } from "@/lib/pen/penVariant";
import { penVariantToSnapshot, otherPenProductSnapshot } from "@/lib/pen/penProductSnapshot";
import { parseProductionCostsJson } from "@/lib/accounting/types";
import { getOrCreateAccountingSettings } from "@/lib/accounting/accountingSettings";
import { consumePrinterUse, printerInkCostPerMl } from "@/lib/stock/unified/printers";
import { PrinterCode, PrinterSlotRole } from "@/lib/stock/unified/printerMath";
import {
  computeLfRollOrderEconomics,
  effectiveLfMaterialCostPerLinearMeterMdl,
  lfRollEconomicsWithRevenueMargin,
} from "@/lib/largeFormat/lfRollOrderEconomics";
import {
  computeLfInkSellPriceMdl,
  lfInkMarkupMultiplierUsed,
  mergeLfPricingWithInkSell,
} from "@/lib/largeFormat/lfInkSellPricing";
import { applyLfMinimumLineSellTotalMdl } from "@/lib/largeFormat/lfMinimumLineSell";
import { computeLargeFormatLinePricing, roundMoneyMdl } from "@/lib/largeFormat/largeFormatLinePricing";
import { resolveLfSellRatesPerLinearMeterMdl } from "@/lib/largeFormat/lfResolveSellRates";
import { computeLargeFormatRollLayout } from "@/lib/largeFormat/largeFormatRollPack";
import { resolveGalleryWrapCm } from "@/lib/largeFormat/lfLayoutBorder";
import { withLfCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { resolveEffectivePrintableWidthMeters } from "@/lib/largeFormat/largeFormatRollConstants";
import { largeFormatMaterialToSnapshot } from "@/lib/largeFormat/toLargeFormatSnapshot";
import { isLfBannerMaterial } from "@/lib/largeFormat/lfFinishingWizard";
import { isEmptyLfFinishing } from "@/lib/largeFormat/lfFinishing";
import { applyLfLineExtras, hasLfLineExtras } from "@/lib/largeFormat/lfLineExtras";
import {
  isLfContourCutFamily,
  lfContourCutPieceIssue,
  lfContourCutSettings,
  LF_CONTOUR_CUT_MAX_QUANTITY,
  lineLfContourCut,
  quoteLfContourCut,
  withLfContourCutFee,
} from "@/lib/largeFormat/lfContourCut";
import type { LfContourCutInput } from "@/lib/largeFormat/lfContourCutTypes";
import { takeLfStandStock } from "@/lib/largeFormat/lfStandStock";
import type {
  LargeFormatCustomerType,
  LargeFormatLineData,
  LargeFormatMaterialSnapshot,
  LfSizePresetSnapshot,
} from "@/lib/largeFormat/types";
import {
  applyLfSizePresetOverride,
  lfSizePresetIdForPricing,
  selectLfSizePresetPriceMdl,
} from "@/lib/largeFormat/lfPresetPricing";
import { findMatchingActiveLfSizePreset } from "@/lib/largeFormat/lfSizePresetMatch";
import {
  isWholeSheetQuantity,
  snapQuantityToWholeSheets,
  type BusinessCardSides,
} from "@/lib/businessCard/businessCardConstants";
import {
  findSheetProductPreset,
  isSheetProductType,
  sheetFootprintFromTrim,
  sheetProductConfig,
  type SheetProductPresetId,
  type SheetProductType,
} from "@/lib/sheetProduct/sheetProductConfig";
import {
  computeBusinessCardSheetLayout,
  sheetsForQuantity,
} from "@/lib/businessCard/businessCardSheetLayout";
import { isBusinessCardPackRun, sheetLineMoney } from "@/lib/businessCard/businessCardLinePricing";
import { priceSheetRun, sheetLinePricingOf } from "@/lib/sheetProduct/sheetPrice";
import { effectiveSheetLine } from "@/lib/sheetProduct/workshopSheet";
import { sheetPaperToSnapshot } from "@/lib/businessCard/toSheetPaperSnapshot";
import { findSheetPaperPricing } from "@/lib/businessCard/sheetPaperStock";
import { findLfPricingMaterial, type LfPricingMaterial } from "@/lib/largeFormat/lfMaterialStock";
import { takeMaterialLineStock } from "@/lib/stock/unified/materialOrderStock";
import {
  computeLfSheetLine,
  LF_SHEET_NO_PRICE_CODE,
  lfLineStockQuantity,
  lfMaterialSheetSpec,
  lfSheetLineUnpriced,
} from "@/lib/largeFormat/lfSheet";
import {
  BUSINESS_CARD_LAYOUT_ALGORITHM_VERSION,
  type BusinessCardCustomerType,
  type BusinessCardLineData,
} from "@/lib/businessCard/types";
import { applyManualSheetLinePrice } from "@/lib/businessCard/manualSheetLinePrice";
import { DtfLineError } from "@/lib/dtf/dtfLineCalc";
import { deductDtfLineStock } from "@/lib/dtf/dtfOrderStock";
import { resolveDtfLine } from "@/lib/dtf/resolveDtfLine";
import { dtfLayoutRunQuantities } from "@/lib/dtf/dtfLayoutRuns";
import type { DtfLineData } from "@/lib/dtf/types";
import { UvLineError } from "@/lib/uv/uvLineCalc";
import { deductUvLineStock } from "@/lib/uv/uvOrderStock";
import { loadUvInkCosts, loadUvSettings, loadUvStockItem, resolveUvLine } from "@/lib/uv/resolveUvLine";
import { buildUvLineData } from "@/lib/uv/buildUvLineData";
import type { UvLineInput } from "@/lib/uv/uvLineInput";
import { giftSetExtraStockSkus, type OrderLineSetData } from "@/lib/giftSet/giftSet";
import { takeGiftSetBoxStock } from "@/lib/giftSet/giftSetStock";
import type { UvLineData } from "@/lib/uv/types";
import { SublimationLineError } from "@/lib/sublimation/sublimationLineCalc";
import { consumeMugPrintStock, deductSublimationLineStock } from "@/lib/sublimation/sublimationOrderStock";
import { sublimationSideFromPaperType } from "@/lib/sublimation/sublimationConstants";
import { resolveSublimationLine } from "@/lib/sublimation/resolveSublimationLine";
import type { SublimationLineData } from "@/lib/sublimation/types";
import { isMagnetCopies } from "@/lib/shop/photoLineRecord";
import { buildCustomItemLineData, CUSTOM_ITEM_PRODUCT_TYPE, type CustomItemLineData } from "@/lib/customItem";
import { isStockItemProductType, type StockItemLineData } from "@/lib/stockItem/stockItem";
import { resolveStockItemLine, StockItemLineError } from "@/lib/stockItem/stockItemCatalog";
import { consumeStockItemLineStock } from "@/lib/stockItem/stockItemOrderStock";

/** Hard cap on positions after each file is split onto its own line. */
export const MAX_ORDER_LINES = 50;

export class OrderLineLimitError extends Error {
  readonly code = "too_many_order_lines" as const;

  constructor() {
    super("too_many_order_lines");
    this.name = "OrderLineLimitError";
  }
}

type OneFileLine<F> = {
  productType: string;
  quantity?: number;
  /** Large-format «Пакет файлов»: all files stay on this one line (one print each). */
  lfFileBatch?: boolean;
  /** Paper: the photos of a repeated long line stay on this one line. */
  photoPack?: boolean;
  /** Large-format «Резка по контуру»: all files stay on this one line (each with its own copies). */
  contourCut?: unknown;
  files: F[];
};

function fileCopies(file: object): number | undefined {
  if (!("copies" in file)) return undefined;
  const copies = (file as { copies?: unknown }).copies;
  return typeof copies === "number" ? copies : undefined;
}

/**
 * One uploaded file becomes one order line. Line settings (product, SKU,
 * material, size) are copied. For large format the new line's quantity is
 * that file's copy count, so three artworks are three prints.
 * A line that already has a single file is returned unchanged.
 *
 * Sheet products (business cards, flyers) are exempt: a double-sided run
 * carries front and back in the same line and splitting them would bill (and
 * impose) two separate runs; so are the designs of a postcard «Пакет файлов». DTF, UV and sublimation lines are exempt too:
 * their files are the print zones / transfers of one run; so is a two-sided
 * notebook (front and back cover files, `notebook:<side>`). A large-format
 * «Пакет файлов» line (`lfFileBatch`) is exempt as well: its files are the
 * unique artworks of one run (e.g. 1000 stickers, one print each). So is a
 * large-format «Резка по контуру» line: its files are the artworks of one
 * sticker run (A × 60 + B × 40 = 100 pieces, the cut fee charged once). So are
 * the photos of a repeated long line (`photoPack`).
 */
export function expandToOneFilePerLine<T extends OneFileLine<F>, F>(
  lines: readonly T[],
  /** Extra lines to keep whole (dealer edit: a studio «Пакет файлов»; storefront edit: a line of the buyer). */
  keepWhole?: (line: T) => boolean,
): T[] {
  const out: T[] = [];
  for (const line of lines) {
    if (
      line.files.length <= 1 ||
      (isSheetProductType(line.productType) && line.productType !== "sticker_sheet") ||
      line.productType === "dtf_apparel" ||
      line.productType === "uv_print" ||
      line.productType === "sublimation_print" ||
      // A two-sided notebook: front and back cover of the same notebooks.
      (line.productType === "notebook" &&
        line.files.some((f) => notebookSideFromPaperType((f as { paperType?: string | null }).paperType) != null)) ||
      line.productType === CUSTOM_ITEM_PRODUCT_TYPE ||
      (line.productType === "large_format_print" && (line.lfFileBatch === true || line.contourCut != null)) ||
      // «Наклейки на листе» · «Пакет файлов»: the designs of one pooled run.
      (line.productType === "sticker_sheet" && (line as { sticker?: { pooled?: boolean } | null }).sticker?.pooled === true) ||
      (line.productType === "paper_print" && line.photoPack === true) ||
      keepWhole?.(line) === true
    ) {
      out.push(line);
      continue;
    }
    for (let i = 0; i < line.files.length; i++) {
      const file = line.files[i]!;
      const copies = fileCopies(file as object);
      out.push({
        ...line,
        ...("orderLineId" in line && i > 0 ? { orderLineId: undefined } : {}),
        // A manual line total belongs to the line once, not to every split part.
        ...("manualLineTotalMdl" in line && i > 0 ? { manualLineTotalMdl: null } : {}),
        // Same for the storefront line price the buyer sees.
        ...("shopTotalMdl" in line && i > 0 ? { shopTotalMdl: null } : {}),
        quantity:
          line.productType === "large_format_print" && copies != null
            ? copies
            : line.quantity,
        files: [file],
      });
    }
  }
  if (out.length > MAX_ORDER_LINES) {
    throw new OrderLineLimitError();
  }
  return out;
}

export type ResolvedAdminOrderLine = {
  input: AdminOrderLineInput;
  /** Mug line: unified «Кружки» variant (null for «другая кружка») + frozen snapshot. */
  mugExtras?: {
    stockVariantId: string | null;
    mugProductSnapshot: Prisma.InputJsonValue;
  };
  /** Notebook line: unified «Блокноты» variant (null for «другой блокнот») + frozen snapshot. */
  notebookExtras?: {
    stockVariantId: string | null;
    notebookProductSnapshot: Prisma.InputJsonValue;
  };
  /** Pen line: unified «Ручки» variant (null for «другая ручка») + frozen snapshot. */
  penExtras?: {
    stockVariantId: string | null;
    penProductSnapshot: Prisma.InputJsonValue;
  };
  largeFormatExtras?: {
    largeFormatMaterialId: string;
    largeFormatLineData: Prisma.InputJsonValue;
  };
  businessCardExtras?: {
    sheetPaperId: string;
    businessCardLineData: Prisma.InputJsonValue;
    /** Order edit: the workshop's sheet the line keeps (`OrderLine.workshopSheet`); absent = the default. */
    workshopSheet?: string | null;
  };
  dtfExtras?: {
    dtfLineData: DtfLineData;
  };
  uvExtras?: {
    uvLineData: UvLineData;
  };
  sublimationExtras?: {
    sublimationLineData: SublimationLineData;
  };
  /** Paper / mug / notebook / pen: staff «ручная цена» per piece (`OrderLine.manualUnitPriceMdl`; `orderLines/manualLinePrice.ts`). */
  manualUnitPriceMdl?: number | null;
  /** «Набор»: the set group and set data of the line (`giftSet/giftSetServer.ts` → `applyGiftSetsToResolved`). */
  giftSetExtras?: {
    setGroupId: string;
    setData: OrderLineSetData;
  };
  /** «Набор»: stock line of a set — the A/B box / C set item variant (null when the SKU is not a stock item). */
  setBoxExtras?: {
    stockVariantId: string | null;
  };
  /** «Другое изделие» (`custom_item`): name, comment, pieces (`OrderLine.customItemData`). */
  customItemExtras?: {
    customItemData: CustomItemLineData;
  };
  /** «Товар со склада» (`stock_item`): the variant sold and its snapshot (`OrderLine.stockItemData`). */
  stockItemExtras?: {
    stockVariantId: string;
    stockItemData: StockItemLineData;
  };
};

/** `OrderLine.stockVariantId` of a resolved line: the unified mug / pen / notebook variant, if any. */
export function resolvedLineStockVariantId(r: ResolvedAdminOrderLine): string | null {
  return (
    r.mugExtras?.stockVariantId ??
    r.penExtras?.stockVariantId ??
    r.notebookExtras?.stockVariantId ??
    r.setBoxExtras?.stockVariantId ??
    r.stockItemExtras?.stockVariantId ??
    null
  );
}

export function normalizeAdminOrderLineInputs(
  validated: CreateAdminOrderInput,
): AdminOrderLineInput[] {
  const lines: AdminOrderLineInput[] =
    validated.lines && validated.lines.length > 0
      ? validated.lines
      : [
          {
            productType: validated.productType ?? "paper_print",
            mugLayoutData: validated.mugLayoutData,
            mugProductId: validated.mugProductId,
            mugOther: validated.mugOther,
            notebookLayoutData: validated.notebookLayoutData,
            notebookProductId: validated.notebookProductId,
            notebookOther: validated.notebookOther,
            penLayoutData: validated.penLayoutData,
            penProductId: validated.penProductId,
            penOther: validated.penOther,
            files: validated.files!,
          },
        ];
  return expandToOneFilePerLine(lines);
}

/** Run quantity of each order line's DTF layout (null for other lines); pass to {@link resolveAdminOrderLineProducts}. */
export function adminOrderDtfRunQuantities(lines: readonly AdminOrderLineInput[]): (number | null)[] {
  return dtfLayoutRunQuantities(lines.map((l) => (l.productType === "dtf_apparel" ? l.dtf : null)));
}

export async function resolveAdminOrderLineProducts(
  line: AdminOrderLineInput,
  /** DTF: pieces of this line's layout across the order (see {@link adminOrderDtfRunQuantities}). */
  dtfLayoutRunQuantity?: number | null,
  /**
   * Dealer cabinet orders: a UV / sublimation print without a rate goes in
   * unpriced (`pricing.priceNotSet`, the studio prices it) instead of failing.
   * Staff lines with a «ручная цена» (`manualLineTotalMdl`) are let through the
   * same way on their own: the manual figure bills the line (dealer schemas
   * never carry it). An order edit that keeps a stored manual price passes
   * `allowUnpricedPrint` itself.
   */
  opts?: {
    allowUnpricedPrint?: boolean;
    /** Edit: the stored «Товар со склада» line (its goods stay even when archived since). */
    storedStockItem?: { variantId: string | null; data: StockItemLineData | null } | null;
  },
): Promise<ResolvedAdminOrderLine> {
  const isMug = line.productType === "mug";
  const isNotebook = line.productType === "notebook";
  const isPen = line.productType === "pen";
  const isLargeFormat = line.productType === "large_format_print";
  const sheetProductType = isSheetProductType(line.productType) ? line.productType : null;
  let mugExtras: ResolvedAdminOrderLine["mugExtras"];
  let notebookExtras: ResolvedAdminOrderLine["notebookExtras"];
  let penExtras: ResolvedAdminOrderLine["penExtras"];
  let largeFormatExtras: ResolvedAdminOrderLine["largeFormatExtras"];
  let businessCardExtras: ResolvedAdminOrderLine["businessCardExtras"];
  let dtfExtras: ResolvedAdminOrderLine["dtfExtras"];
  let uvExtras: ResolvedAdminOrderLine["uvExtras"];
  let sublimationExtras: ResolvedAdminOrderLine["sublimationExtras"];

  // The print record of a photo magnet counts whole copies up to the site's limit.
  if (line.productType === "paper_print" && line.files.some((f) => f.photoMagnet && !isMagnetCopies(f.copies))) {
    throw new AdminOrderResolveError("magnet_copies_invalid");
  }

  if (isMug) {
    if (line.mugOther) {
      mugExtras = {
        stockVariantId: null,
        mugProductSnapshot: otherMugProductSnapshot() as unknown as Prisma.InputJsonValue,
      };
    } else {
      // `mugProductId` carries the mug variant id (a legacy mug id still resolves).
      const v = await loadMugVariant(prisma, line.mugProductId, { activeOnly: true });
      if (!v) {
        throw new AdminOrderResolveError("Invalid mug product");
      }
      mugExtras = {
        stockVariantId: v.id,
        mugProductSnapshot: mugVariantToSnapshot(v) as unknown as Prisma.InputJsonValue,
      };
    }
  }

  if (isNotebook) {
    // «Печать с двух сторон»: the back cover goes with the front of the same notebooks.
    if (notebookLineTwoSided(line.files) && notebookPieceFiles(line.files).length === 0) {
      throw new AdminOrderResolveError("notebook_front_file_required");
    }
    if (line.notebookOther) {
      notebookExtras = {
        stockVariantId: null,
        notebookProductSnapshot:
          otherNotebookProductSnapshot() as unknown as Prisma.InputJsonValue,
      };
    } else {
      // `notebookProductId` carries the notebook variant id (a legacy notebook id still resolves).
      const v = await loadNotebookVariant(prisma, line.notebookProductId, { activeOnly: true });
      if (!v) {
        throw new AdminOrderResolveError("Invalid notebook product");
      }
      notebookExtras = {
        stockVariantId: v.id,
        notebookProductSnapshot:
          notebookVariantToSnapshot(v) as unknown as Prisma.InputJsonValue,
      };
    }
  }

  if (isPen) {
    if (line.penOther) {
      penExtras = {
        stockVariantId: null,
        penProductSnapshot: otherPenProductSnapshot() as unknown as Prisma.InputJsonValue,
      };
    } else {
      // `penProductId` carries the pen variant id (a legacy pen id still resolves).
      const v = await loadPenVariant(prisma, line.penProductId, { activeOnly: true });
      if (!v) {
        throw new AdminOrderResolveError("Invalid pen product");
      }
      penExtras = {
        stockVariantId: v.id,
        penProductSnapshot: penVariantToSnapshot(v) as unknown as Prisma.InputJsonValue,
      };
    }
  }

  if (isLargeFormat) {
    const res = await resolveLargeFormatLine({
      largeFormatMaterialId: line.largeFormatMaterialId,
      materialFamilyKey: line.materialFamilyKey,
      printWidthCm: line.printWidthCm!,
      printHeightCm: line.printHeightCm!,
      quantity: line.quantity!,
      customerType: line.customerType!,
      lfSizePresetId: line.lfSizePresetId ?? null,
      // A roll-up / X-banner set has its own price: its size is never matched to a preset.
      autoMatchSizePreset: !line.lfKit,
      // Staff «ручная цена» prices a sheet material that has no price per sheet.
      allowUnpriced: line.manualLineTotalMdl != null,
      contourCut: lineLfContourCut(line),
    });
    largeFormatExtras = {
      largeFormatMaterialId: res.largeFormatMaterialId,
      largeFormatLineData: withLfLineExtras(res.largeFormatLineData, line) as unknown as Prisma.InputJsonValue,
    };
  }

  if (sheetProductType === "sticker_sheet") {
    if (!line.sticker) throw new AdminOrderResolveError("sticker_details_required");
    const res = await resolveStickerSheetLine({
      sheetPaperId: line.sheetPaperId!,
      quantity: line.quantity!,
      sticker: line.sticker,
      customerType: line.customerType ?? "retail",
      // «Пакет файлов»: every design with its own size (absent = the line's) and copies.
      designs: line.sticker.pooled
        ? line.files.map((f) => ({ widthMm: f.stickerSize?.widthMm, heightMm: f.stickerSize?.heightMm, copies: f.copies }))
        : undefined,
    });
    // «Листов» pack: each file's pieces are its sheets × its own count per sheet, as
    // laid out on the server (the sent pieces are never trusted); the files store these.
    if (res.designCopies && res.designCopies.length === line.files.length) {
      const copies = res.designCopies;
      line = {
        ...line,
        quantity: copies.reduce((sum, c) => sum + c, 0),
        files: line.files.map((f, i) => ({ ...f, copies: copies[i]! })),
      };
    }
    businessCardExtras = {
      sheetPaperId: res.sheetPaperId,
      businessCardLineData: res.businessCardLineData as unknown as Prisma.InputJsonValue,
    };
  } else if (sheetProductType === "postcard") {
    if (!line.postcard) throw new AdminOrderResolveError("postcard_details_required");
    // «Пакет файлов»: checked on the merged files, so an edit that names stored files by id is covered too.
    const packIssue = line.postcard.pack
      ? postcardPackIssue(line.postcard.pack, {
          quantity: line.quantity,
          cardSides: line.cardSides,
          wholeSheet: line.postcard.wholeSheet,
          files: line.files,
        })
      : null;
    if (packIssue) throw new AdminOrderResolveError(packIssue);
    const res = await resolvePostcardLine({
      sheetPaperId: line.sheetPaperId!,
      quantity: line.quantity!,
      sides: line.cardSides ?? "one",
      cardPresetId: line.cardPresetId,
      cardTrimWidthCm: line.cardTrimWidthCm,
      cardTrimHeightCm: line.cardTrimHeightCm,
      postcard: line.postcard,
      customerType: line.customerType ?? "retail",
    });
    businessCardExtras = {
      sheetPaperId: res.sheetPaperId,
      businessCardLineData: res.businessCardLineData as unknown as Prisma.InputJsonValue,
    };
  } else if (sheetProductType) {
    const res = await resolveSheetProductLine({
      productType: sheetProductType,
      sheetPaperId: line.sheetPaperId!,
      quantity: line.quantity!,
      sides: line.cardSides ?? "one",
      cardPresetId: line.cardPresetId,
      cardTrimWidthCm: line.cardTrimWidthCm,
      cardTrimHeightCm: line.cardTrimHeightCm,
      customerType: line.customerType ?? "retail",
      lamination: sheetProductType === "flyer" ? (line.flyerLamination ?? null) : null,
    });
    businessCardExtras = {
      sheetPaperId: res.sheetPaperId,
      businessCardLineData: res.businessCardLineData as unknown as Prisma.InputJsonValue,
    };
  }
  // Staff «ручная цена»: stored on the line so it survives edits (`manualSheetLinePrice.ts`).
  if (businessCardExtras && line.manualLineTotalMdl != null) {
    businessCardExtras = {
      ...businessCardExtras,
      businessCardLineData: applyManualSheetLinePrice(
        businessCardExtras.businessCardLineData as unknown as BusinessCardLineData,
        line.manualLineTotalMdl,
      ) as unknown as Prisma.InputJsonValue,
    };
  }

  if (line.productType === "dtf_apparel") {
    if (!line.dtf) {
      throw new AdminOrderResolveError("dtf_details_required");
    }
    try {
      dtfExtras = {
        dtfLineData: await resolveDtfLine(line.dtf, line.customerType ?? "retail", dtfLayoutRunQuantity ?? undefined),
      };
    } catch (e) {
      if (e instanceof DtfLineError) throw new AdminOrderResolveError(e.code);
      throw e;
    }
  }

  if (line.productType === "uv_print") {
    if (!line.uv) {
      throw new AdminOrderResolveError("uv_details_required");
    }
    try {
      uvExtras = {
        // A gift set line is billed at the set price later (`applyGiftSetsToResolved`):
        // it needs no price of its own here. (Legacy ready set: one UV line on the set item.)
        uvLineData:
          line.set?.role === "ready" && line.uv.source === "stock"
            ? await resolveReadyGiftSetUvLine(line.uv, line.customerType ?? "retail")
            : await resolveUvLine(line.uv, line.customerType ?? "retail", {
                allowUnpriced: opts?.allowUnpricedPrint || Boolean(line.set) || line.manualLineTotalMdl != null,
              }),
      };
    } catch (e) {
      if (e instanceof UvLineError) throw new AdminOrderResolveError(e.code);
      throw e;
    }
  }

  if (line.productType === "sublimation_print") {
    if (!line.sublimation) {
      throw new AdminOrderResolveError("subl_details_required");
    }
    // Checked on the merged files, so an edit that names a stored file by id is covered too.
    // Two sides with a missing back file are fine: the board says so.
    const oneSided: boolean = Boolean(line.set) || line.sublimation.sides !== 2;
    if (oneSided && line.files.some((f) => sublimationSideFromPaperType(f.paperType) === "back")) {
      throw new AdminOrderResolveError("subl_back_file_one_side");
    }
    try {
      sublimationExtras = {
        sublimationLineData: await resolveSublimationLine(
          // «Набор»: the set price covers one side, so a second one is never taken for free.
          line.set ? { ...line.sublimation, sides: undefined } : line.sublimation,
          line.customerType ?? "retail",
          {
            // Staff «ручная цена» prices a client's item that has no rate.
            allowUnpriced: opts?.allowUnpricedPrint || line.manualLineTotalMdl != null,
          },
        ),
      };
    } catch (e) {
      if (e instanceof SublimationLineError) throw new AdminOrderResolveError(e.code);
      throw e;
    }
  }

  let customItemExtras: ResolvedAdminOrderLine["customItemExtras"];
  if (line.productType === CUSTOM_ITEM_PRODUCT_TYPE) {
    if (!line.customItem || line.quantity == null) {
      throw new AdminOrderResolveError("custom_item_details_required");
    }
    customItemExtras = { customItemData: buildCustomItemLineData(line.customItem, line.quantity) };
  }

  let stockItemExtras: ResolvedAdminOrderLine["stockItemExtras"];
  if (isStockItemProductType(line.productType)) {
    if (!line.stockItem || line.quantity == null) {
      throw new AdminOrderResolveError("stock_item_details_required");
    }
    try {
      stockItemExtras = await resolveStockItemLine(prisma, line.stockItem, line.quantity, opts?.storedStockItem);
    } catch (e) {
      if (e instanceof StockItemLineError) throw new AdminOrderResolveError(e.code);
      throw e;
    }
  }

  return {
    input: line,
    mugExtras,
    notebookExtras,
    penExtras,
    largeFormatExtras,
    businessCardExtras,
    dtfExtras,
    uvExtras,
    sublimationExtras,
    customItemExtras,
    stockItemExtras,
  };
}

/**
 * UV line of a ready gift set (C): the set item's variant with the template's
 * zones. The item may have no price of its own (the set price bills the line),
 * so a placeholder 1-piece tier stands in; the total is replaced later.
 */
async function resolveReadyGiftSetUvLine(input: UvLineInput, customerType: "retail" | "dealer"): Promise<UvLineData> {
  const [settings, inkCosts, item] = await Promise.all([loadUvSettings(), loadUvInkCosts(), loadUvStockItem(input.variantId)]);
  const priced = item && item.priceTiers.length === 0 ? { ...item, priceTiers: [{ minQty: 1, priceMdl: 1 }] } : item;
  return buildUvLineData(input, customerType, { item: priced, settings, inkCosts, allowUnpriced: true });
}

/**
 * Resolve a single sheet-product line (business card or flyer): validate the
 * paper, impose the piece on A4+, price the run by sheets and cuts,
 * and build the persisted {@link BusinessCardLineData} snapshot.
 *
 * Shared by the admin order pipeline ({@link resolveAdminOrderLineProducts}),
 * the cabinet order-create path (`POST /api/orders`) and the quote endpoint
 * (`POST /api/business-card-quote`), so the quoted price always equals the
 * price actually charged and stored.
 *
 * Throws {@link AdminOrderResolveError} with a stable code on invalid input.
 */
export async function resolveSheetProductLine(input: {
  productType: SheetProductType;
  sheetPaperId: string;
  quantity: number;
  sides: BusinessCardSides;
  /** Finished size standard; defaults to the product's default preset. */
  cardPresetId?: SheetProductPresetId;
  /** Required when `cardPresetId` is `"custom"`: finished size in cm. */
  cardTrimWidthCm?: number;
  cardTrimHeightCm?: number;
  customerType: BusinessCardCustomerType;
  /**
   * Quoting only: round the run up to fill whole sheets instead of rejecting it.
   * Order creation leaves this off so the stored run is exactly what the
   * customer agreed to.
   */
  snapQuantity?: boolean;
  /**
   * Storefront line: the run is the pack as ordered (the tail sheet's spare
   * cards are waste, not a bigger run) and the sell total is the one the shop
   * quoted (the same engine, except laminated business cards).
   */
  shopPack?: { totalSellPriceMdl: number };
  /**
   * Flyers only: lamination per printed sheet at the postcard rates
   * (`productionCosts.postcard`), owner 2026-12-15. Null / absent = none.
   */
  lamination?: "gloss" | "matte" | null;
  /**
   * Storefront invitations / menus: the item of «Исключения из формулы»
   * (`productionCosts.postcard.priceExceptions`) the line is priced by.
   */
  priceItem?: string | null;
}): Promise<{
  sheetPaperId: string;
  businessCardLineData: BusinessCardLineData;
  totalSellPriceMdl: number;
  sheetsUsed: number;
}> {
  const paper = await findSheetPaperPricing(prisma, input.sheetPaperId);
  // A3+-only paper (textured, 32×45) is printed only as postcards on whole A3+ sheets.
  if (!paper || !paper.isActive || isA3NativePaper(paper)) {
    throw new AdminOrderResolveError("bc_paper_not_found");
  }
  const config = sheetProductConfig(input.productType);
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new AdminOrderResolveError("bc_quantity_invalid");
  }
  if (input.quantity > config.maxQuantity) {
    throw new AdminOrderResolveError("bc_quantity_max");
  }

  const presetId = input.cardPresetId ?? config.defaultPresetId;
  const preset =
    presetId === "custom" ? undefined : findSheetProductPreset(input.productType, presetId);
  if (presetId !== "custom" && !preset) {
    throw new AdminOrderResolveError("bc_preset_unknown");
  }
  const cardTrimWidthCm = preset?.trimWidthCm ?? input.cardTrimWidthCm;
  const cardTrimHeightCm = preset?.trimHeightCm ?? input.cardTrimHeightCm;
  if (
    cardTrimWidthCm == null ||
    cardTrimHeightCm == null ||
    !(cardTrimWidthCm > 0) ||
    !(cardTrimHeightCm > 0)
  ) {
    throw new AdminOrderResolveError("bc_card_size_invalid");
  }
  // Artwork arrives at trim + bleed, and that larger footprint is what competes
  // for room on the sheet — 8.5 × 5.5 fits 10, not the 12 the trim size implies.
  const { cardWidthCm, cardHeightCm } = sheetFootprintFromTrim(
    cardTrimWidthCm,
    cardTrimHeightCm,
    config.bleedCm,
  );
  const paperSnapshot = sheetPaperToSnapshot(paper);

  const layout = computeBusinessCardSheetLayout({
    sheetWidthCm: paperSnapshot.sheetWidthCm,
    sheetHeightCm: paperSnapshot.sheetHeightCm,
    cardWidthCm,
    cardHeightCm,
  });
  if (layout.cardsPerSheet === 0) {
    throw new AdminOrderResolveError("bc_card_does_not_fit_sheet");
  }
  // Retail business cards also take the shop's pack sizes (100, 200…) as is.
  const packRun = isBusinessCardPackRun(input.productType, input.customerType, input.quantity);
  const quantity = input.snapQuantity && !input.shopPack && !packRun
    ? snapQuantityToWholeSheets(input.quantity, layout.cardsPerSheet)
    : input.quantity;
  if (!input.shopPack && !packRun && !isWholeSheetQuantity(quantity, layout.cardsPerSheet)) {
    throw new AdminOrderResolveError("bc_quantity_not_multiple");
  }
  if (quantity > config.maxQuantity) {
    throw new AdminOrderResolveError("bc_quantity_max");
  }

  const sheetsUsed = sheetsForQuantity(quantity, layout.cardsPerSheet);
  if (input.lamination && input.productType !== "flyer") {
    throw new AdminOrderResolveError("bc_lamination_invalid");
  }

  const acct = await getOrCreateAccountingSettings();
  const settings = parsePostcardSettings((acct.productionCosts as Record<string, unknown> | null)?.postcard);
  // The one price of every cut sheet product; the line itself is still laid out on A4+.
  const price = priceSheetRun({
    trimWidthCm: cardTrimWidthCm,
    trimHeightCm: cardTrimHeightCm,
    quantity,
    sides: input.sides,
    customerType: input.customerType,
    paper: paperSnapshot,
    settings,
    finishing: { lamination: input.lamination ?? null },
    priceItem: input.priceItem ?? null,
  });
  if (!price) throw new AdminOrderResolveError("bc_card_does_not_fit_sheet");
  const money = sheetLineMoney({
    totalSellPriceMdl: input.shopPack?.totalSellPriceMdl ?? price.totalMdl,
    quantity,
    sheetsUsed,
    paper: paperSnapshot,
    avgPaperCostPerSheet: paper.avgCostPerSheet,
  });

  const businessCardLineData: BusinessCardLineData = {
    paperSnapshot,
    cardWidthCm,
    cardHeightCm,
    presetId,
    cardTrimWidthCm,
    cardTrimHeightCm,
    bleedCm: config.bleedCm,
    sides: input.sides,
    quantity,
    cardsPerSheet: layout.cardsPerSheet,
    sheetsUsed,
    customerType: input.customerType,
    layout: {
      algorithmVersion: BUSINESS_CARD_LAYOUT_ALGORITHM_VERSION,
      columns: layout.columns,
      rows: layout.rows,
      cardsPerSheet: layout.cardsPerSheet,
      rotated: layout.rotated,
      gapCm: layout.gapCm,
      marginXCm: layout.marginXCm,
      marginYCm: layout.marginYCm,
      slotWidthCm: layout.slotWidthCm,
      slotHeightCm: layout.slotHeightCm,
    },
    ...money,
    ...(price.priced
      ? {
          sheetPricing: {
            ...sheetLinePricingOf(price),
            ...(money.totalSellPriceMdl !== price.totalMdl ? { listPrice: true as const } : {}),
          },
        }
      : {}),
    ...(input.shopPack ? { pricingSource: "shop_pack" as const } : {}),
    ...(input.lamination
      ? {
          flyerLamination: {
            finish: input.lamination,
            perSheetMdl: price.laminationMdl / Math.max(1, price.sheet.a4Sheets),
            laminationMdl: price.laminationMdl,
          },
        }
      : {}),
  };

  return {
    sheetPaperId: paper.id,
    businessCardLineData,
    totalSellPriceMdl: money.totalSellPriceMdl,
    sheetsUsed,
  };
}

/**
 * Resolve a sticker-sheet line («Наклейки на листе»): the sticker paper, the
 * grid inside the camera-mark margin, the sheet tier price and the paper cost.
 * Settings (tiers, margin, gap) from `productionCosts.stickerSheet`, defaults in code.
 */
export async function resolveStickerSheetLine(input: {
  sheetPaperId: string;
  quantity: number;
  sticker: StickerLineInput;
  customerType: BusinessCardCustomerType;
  /** «Пакет файлов»: the designs with their own sizes (mixed sizes are laid out together). */
  designs?: ReadonlyArray<{ widthMm?: number | null; heightMm?: number | null; copies: number }>;
}): Promise<{
  sheetPaperId: string;
  businessCardLineData: BusinessCardLineData;
  totalSellPriceMdl: number;
  sheetsUsed: number;
  /** «Листов» pack: each design's pieces as laid out (sheets × its count per sheet), in `designs` order. */
  designCopies?: number[];
}> {
  const paper = await findSheetPaperPricing(prisma, input.sheetPaperId);
  // A3+-only paper (textured, 32×45) is printed only as postcards on whole A3+ sheets.
  if (!paper || !paper.isActive || isA3NativePaper(paper)) {
    throw new AdminOrderResolveError("bc_paper_not_found");
  }
  const acct = await getOrCreateAccountingSettings();
  const settings = parseStickerSheetSettings(
    (acct.productionCosts as Record<string, unknown> | null)?.stickerSheet,
  );
  const built = buildStickerSheetLineData({
    paperSnapshot: sheetPaperToSnapshot(paper),
    avgPaperCostPerSheet: paper.avgCostPerSheet,
    shape: input.sticker.shape,
    widthMm: input.sticker.widthMm,
    heightMm: input.sticker.heightMm,
    cut: input.sticker.cut,
    format: input.sticker.format,
    quantityMode: input.sticker.quantityMode,
    quantity: input.quantity,
    customerType: input.customerType,
    settings,
    cutModeChoice: input.sticker.cutMode,
    cutModeResolved: input.sticker.cutModeResolved,
    pooled: input.sticker.pooled === true,
    designs: input.sticker.pooled === true ? input.designs : undefined,
  });
  if (!built.ok) {
    if (built.code === "sticker_does_not_fit_sheet") {
      throw new AdminOrderResolveError(
        stickerDoesNotFitMessageRu({
          format: input.sticker.format,
          widthMm: built.sizeMm?.widthMm ?? input.sticker.widthMm,
          heightMm: built.sizeMm?.heightMm ?? input.sticker.heightMm,
          cut: input.sticker.cut,
          marginMm: settings.marginMm,
        }),
      );
    }
    throw new AdminOrderResolveError(built.code);
  }
  return {
    sheetPaperId: paper.id,
    businessCardLineData: built.data,
    totalSellPriceMdl: built.data.totalSellPriceMdl,
    sheetsUsed: built.data.sheetsUsed,
    ...(built.designCopies ? { designCopies: built.designCopies } : {}),
  };
}

/**
 * Resolve a postcard line («Открытки и карточки»): the paper, the size (preset
 * or custom; a whole sheet is the sheet itself), the price with finishing, the
 * grid on the sheet the price picked (A4+ / A3+) and the paper cost. Settings from
 * `productionCosts.postcard`, defaults in code.
 */
export async function resolvePostcardLine(input: {
  sheetPaperId: string;
  quantity: number;
  sides: BusinessCardSides;
  cardPresetId?: string;
  cardTrimWidthCm?: number;
  cardTrimHeightCm?: number;
  postcard: PostcardLineInput;
  customerType: BusinessCardCustomerType;
}): Promise<{
  sheetPaperId: string;
  businessCardLineData: BusinessCardLineData;
  totalSellPriceMdl: number;
  sheetsUsed: number;
}> {
  const paper = await findSheetPaperPricing(prisma, input.sheetPaperId);
  if (!paper || !paper.isActive) {
    throw new AdminOrderResolveError("bc_paper_not_found");
  }
  const preset = input.cardPresetId ? findSheetProductPreset("postcard", input.cardPresetId) : undefined;
  const presetId: PostcardPresetId = (preset?.id as PostcardPresetId | undefined) ?? "custom";
  const trimWidthCm = preset ? preset.trimWidthCm : (input.cardTrimWidthCm ?? 0);
  const trimHeightCm = preset ? preset.trimHeightCm : (input.cardTrimHeightCm ?? 0);
  const acct = await getOrCreateAccountingSettings();
  const settings = parsePostcardSettings((acct.productionCosts as Record<string, unknown> | null)?.postcard);
  const built = buildPostcardLineData({
    paperSnapshot: sheetPaperToSnapshot(paper),
    avgPaperCostPerSheet: paper.avgCostPerSheet,
    presetId,
    trimWidthCm,
    trimHeightCm,
    sides: input.sides,
    quantity: input.quantity,
    options: input.postcard,
    pack: input.postcard.pack ?? null,
    customerType: input.customerType,
    settings,
  });
  if (!built.ok) throw new AdminOrderResolveError(built.code);
  return {
    sheetPaperId: paper.id,
    businessCardLineData: built.data,
    totalSellPriceMdl: built.data.totalSellPriceMdl,
    sheetsUsed: built.data.sheetsUsed,
  };
}

/**
 * Resolve a single large-format line: validate material + optional size preset,
 * compute roll layout, pricing (material + ink sell or preset override),
 * economics, and build the persisted {@link LargeFormatLineData} snapshot.
 *
 * Supports two modes:
 * 1. **Concrete roll**: pass `largeFormatMaterialId` — bills on that specific roll.
 * 2. **Material family**: pass `materialFamilyKey` — picks the minimally
 *    sufficient roll from the family and bills on that roll. Workshop may later
 *    print on a different family roll without changing the locked sell price.
 *
 * Shared by the admin order pipeline ({@link resolveAdminOrderLineProducts}),
 * the cabinet order-create path (`POST /api/orders`) and the price quote
 * endpoint (`POST /api/large-format-quote`) so the quoted price always equals
 * the price actually charged and stored.
 *
 * Throws {@link AdminOrderResolveError} with a stable code on invalid input.
 */
export async function resolveLargeFormatLine(input: {
  largeFormatMaterialId?: string;
  materialFamilyKey?: string;
  printWidthCm: number;
  printHeightCm: number;
  quantity: number;
  customerType: LargeFormatCustomerType;
  lfSizePresetId?: string | null;
  /**
   * Without a picked preset, a size that is on the material's price list is
   * billed as that preset («прайс главнее», `lfSizePresetMatch.ts`). Off for
   * roll-up / X-banner set lines (the set has its own price). Default on.
   */
  autoMatchSizePreset?: boolean;
  /**
   * Sheet material without a price per sheet: let the line through (staff typed
   * a manual line total). Otherwise it fails with `lf_sheet_no_price`.
   */
  allowUnpriced?: boolean;
  /**
   * «Резка по контуру» (ORACAL MATT / GLOSS only): roll metres become
   * frames × 0.37 and the cut fee is added on top (`lfContourCut.ts`).
   */
  contourCut?: LfContourCutInput | null;
}): Promise<{
  largeFormatMaterialId: string;
  largeFormatLineData: LargeFormatLineData;
  totalSellPriceMdl: number;
  calculatedLinearMeters: number;
}> {
  // Exactly one of materialId or familyKey must be provided.
  if (!input.largeFormatMaterialId && !input.materialFamilyKey) {
    throw new AdminOrderResolveError("Must provide largeFormatMaterialId or materialFamilyKey");
  }
  if (input.largeFormatMaterialId && input.materialFamilyKey) {
    throw new AdminOrderResolveError("Cannot provide both materialId and familyKey");
  }

  // Cut lines are priced by 370 mm frames, not the roll pack: the pack below only
  // checks the piece fits the roll (one piece), so the 500-piece pack cap does not apply.
  if (input.contourCut && input.quantity > LF_CONTOUR_CUT_MAX_QUANTITY) {
    throw new AdminOrderResolveError("lf_contour_cut_quantity_too_large");
  }
  const packQuantity: number = input.contourCut ? 1 : input.quantity;
  if (input.contourCut) {
    // Too small to cut / an inset that eats the piece / bigger than a cut frame —
    // checked before the roll pick so the message is about the cut, not the roll.
    const prodCut = parseProductionCostsJson((await getOrCreateAccountingSettings()).productionCosts);
    const issue = lfContourCutPieceIssue(
      input.printWidthCm * 10,
      input.printHeightCm * 10,
      input.contourCut,
      lfContourCutSettings(prodCut).lfContourCutFrameLengthMm,
    );
    if (issue) throw new AdminOrderResolveError(issue);
  }

  let m: LfPricingMaterial | null;
  let useFamilyBilling = false;
  let familyKey: string | undefined;

  if (input.materialFamilyKey) {
    // Material family mode: pick the cheapest-total-cost roll (may be wider
    // than the narrowest sufficient when packing benefits it).
    familyKey = input.materialFamilyKey;
    const { fetchFamilyRolls } = await import("./largeFormat/lfFamilyBilling");
    const { pickCheapestFamilyRollForTiles } = await import(
      "./largeFormat/lfCrossLinePacking"
    );

    const familyRolls = await fetchFamilyRolls(prisma, familyKey);
    if (familyRolls.length === 0) {
      throw new AdminOrderResolveError("lf_family_not_found");
    }

    // Family members share the same base material → same gallery-wrap policy.
    const galleryWrapCmFamily = resolveGalleryWrapCm(familyRolls[0]!.name);
    const effW = input.printWidthCm + 2 * galleryWrapCmFamily;
    const effH = input.printHeightCm + 2 * galleryWrapCmFamily;

    const tilesForPick: import("./largeFormat/groupTilePack").GroupTilePackTile[] =
      [];
    for (let i = 1; i <= packQuantity; i++) {
      tilesForPick.push({
        id: `T${i}`,
        label: `Copy ${i}`,
        widthCm: effW,
        heightCm: effH,
        allowRotate: true,
      });
    }

    const acctPre = await getOrCreateAccountingSettings();
    const prodPre = parseProductionCostsJson(acctPre.productionCosts);

    const cheapest = await pickCheapestFamilyRollForTiles({
      familyRolls,
      tiles: tilesForPick,
      customerType: input.customerType,
      prod: prodPre,
    });
    if (!cheapest) {
      throw new AdminOrderResolveError("lf_pack_does_not_fit");
    }

    m = cheapest.mat;
    useFamilyBilling = true;
  } else {
    // Concrete roll mode: use the provided material ID.
    m = await findLfPricingMaterial(prisma, input.largeFormatMaterialId!);
    if (!m || !m.isActive) {
      throw new AdminOrderResolveError("Invalid large format material");
    }
  }
  const contourCut: LfContourCutInput | null = input.contourCut ?? null;
  // Dealers: the size price list does not apply — a sent preset id is ignored,
  // the line is priced per metre like a custom size (`lfSizePresetIdForPricing`).
  const pickedPresetId: string | null = lfSizePresetIdForPricing(input);
  if (contourCut) {
    if (!isLfContourCutFamily(familyKey ?? m.name)) throw new AdminOrderResolveError("lf_contour_cut_material");
    if (m.materialForm === "sheet") throw new AdminOrderResolveError("lf_contour_cut_sheet");
    if (pickedPresetId) throw new AdminOrderResolveError("lf_contour_cut_with_preset");
  }
  // «Прайс главнее» (retail): a custom size equal to a preset of this material is billed
  // as the preset. One concrete material only (a family line is billed on the cheapest
  // roll, its presets belong to one roll); never with «Резка по контуру»; never for dealers.
  let sizePresetId: string | null = pickedPresetId;
  if (!sizePresetId && !useFamilyBilling && !contourCut && input.autoMatchSizePreset !== false) {
    sizePresetId =
      (await findMatchingActiveLfSizePreset(m.id, input.printWidthCm, input.printHeightCm, input.customerType))?.id ??
      null;
  }
  // Sheet material (VATMAN A1): whole sheets, price per sheet, no roll layout.
  if (m.materialForm === "sheet") {
    return resolveLargeFormatSheetLine(m, { ...input, lfSizePresetId: sizePresetId });
  }
  const printableM = resolveEffectivePrintableWidthMeters({
    printableWidthMeters: m.printableWidthMeters?.toString() ?? null,
    rollWidthMeters: m.rollWidthMeters.toString(),
  });
  const printableCm = printableM * 100;
  // Canvas ("Panza din bumbac") adds a mirrored gallery-wrap margin on every
  // side: the printed/material size grows by 2 × wrap per axis while the
  // entered size stays the visible face. Pricing, packing and ink economics
  // all use the wrapped size; only the stored face dims stay un-inflated.
  const galleryWrapCm = resolveGalleryWrapCm(m.name);
  const effPrintWidthCm = input.printWidthCm + 2 * galleryWrapCm;
  const effPrintHeightCm = input.printHeightCm + 2 * galleryWrapCm;
  const pack = computeLargeFormatRollLayout({
    printableWidthCm: printableCm,
    nominalRollWidthMeters: Number(m.rollWidthMeters),
    printWidthCm: effPrintWidthCm,
    printHeightCm: effPrintHeightCm,
    quantity: packQuantity,
  });
  if (!pack.ok) {
    throw new AdminOrderResolveError(
      pack.code === "quantity_too_large"
        ? "lf_pack_quantity_too_large"
        : "lf_pack_does_not_fit",
    );
  }
  const acct = await getOrCreateAccountingSettings();
  const prod = parseProductionCostsJson(acct.productionCosts);
  // Cut lines: stickers on 370 mm frames printed across the roll — metres = frames × 0.37.
  const cutQuote = contourCut
    ? quoteLfContourCut({
        printWidthCm: input.printWidthCm,
        printHeightCm: input.printHeightCm,
        quantity: input.quantity,
        customerType: input.customerType,
        input: contourCut,
        prod,
      })
    : null;
  if (contourCut && !cutQuote) throw new AdminOrderResolveError("lf_contour_cut_does_not_fit");
  const lineLinearMeters: number = cutQuote ? cutQuote.linearMeters : pack.layout.calculatedLinearMeters;
  const effLm = effectiveLfMaterialCostPerLinearMeterMdl(m);
  const resolvedSell = resolveLfSellRatesPerLinearMeterMdl({
    effectiveMaterialCostPerLinearMeterMdl: effLm,
    production: prod,
    material: m,
  });
  const snap = largeFormatMaterialToSnapshot(m, resolvedSell);
  const pricingMat = computeLargeFormatLinePricing({
    calculatedLinearMeters: lineLinearMeters,
    customerType: input.customerType,
    material: {
      costPerLinearMeter: effLm,
      finalRetailPricePerLinearMeter: resolvedSell.finalRetailPricePerLinearMeter,
      finalDealerPricePerLinearMeter: resolvedSell.finalDealerPricePerLinearMeter,
      dealerPricePerLinearMeter: m.dealerPricePerLinearMeter,
      retailPricePerLinearMeter: m.retailPricePerLinearMeter,
      dealerPrintPricePerLinearMeter: m.dealerPrintPricePerLinearMeter,
      retailPrintPricePerLinearMeter: m.retailPrintPricePerLinearMeter,
    },
  });

  const avgInkCostPerMl: number = (await printerInkCostPerMl(prisma, PrinterCode.LargeFormat)) ?? 0;
  const rollW = Number(m.rollWidthMeters);
  const econCosts = computeLfRollOrderEconomics({
    printWidthCm: effPrintWidthCm,
    printHeightCm: effPrintHeightCm,
    quantity: input.quantity,
    calculatedLinearMeters: lineLinearMeters,
    rollWidthMeters: rollW,
    effectiveMaterialCostPerLinearMeterMdl: effLm,
    inkMlPerSqm: prod.inkMlPerSqmLargeFormatRoll,
    avgInkCostPerMlMdl: avgInkCostPerMl,
    totalSellPriceMdl: pricingMat.materialSellPrice,
  });

  /** When a size preset is supplied, fetch + validate it; otherwise null. */
  let presetSnapshot: LfSizePresetSnapshot | undefined;
  if (sizePresetId) {
    const preset = await prisma.lfMaterialSizePreset.findUnique({
      where: { id: sizePresetId },
    });
    if (!preset || preset.materialId !== m.id || !preset.isActive) {
      throw new AdminOrderResolveError("lf_size_preset_invalid");
    }
    presetSnapshot = {
      presetId: preset.id,
      widthCm: preset.widthCm,
      heightCm: preset.heightCm,
      unitPriceMdl: selectLfSizePresetPriceMdl(preset, input.customerType),
      customerType: input.customerType,
    };
  }

  const inkSellMdl = presetSnapshot
    ? 0
    : computeLfInkSellPriceMdl(econCosts.inkCostMdl, input.customerType, prod);
  const multiplierUsedSnapshot = lfInkMarkupMultiplierUsed(input.customerType, prod);

  let pricingFinal: ReturnType<typeof computeLargeFormatLinePricing>;
  let lfMinUpliftMdl = 0;

  if (presetSnapshot) {
    /** Preset locks the line total — bypass ink markup merge + minimum uplift entirely. */
    pricingFinal = applyLfSizePresetOverride({
      pricing: pricingMat,
      presetPriceMdl: presetSnapshot.unitPriceMdl,
      quantity: input.quantity,
      inkCostMdl: econCosts.inkCostMdl,
    });
  } else {
    const pricing = mergeLfPricingWithInkSell(pricingMat, inkSellMdl);
    // Dealers are exempt from the per-line minimum total — they always get the
    // best price. Retail keeps the configured floor.
    const effectiveMinTotalMdl =
      input.customerType === "dealer" ? 0 : prod.lfMinimumLineTotalMdl;
    const uplifted = applyLfMinimumLineSellTotalMdl(pricing, effectiveMinTotalMdl);
    pricingFinal = uplifted.pricing;
    lfMinUpliftMdl = uplifted.upliftMdl;
  }

  const econ = lfRollEconomicsWithRevenueMargin(econCosts, pricingFinal.totalSellPrice);
  const inkSellPerSqmMdl =
    econCosts.usefulAreaSqm > 1e-9 ? roundMoneyMdl(inkSellMdl / econCosts.usefulAreaSqm) : 0;

  const printLineData: LargeFormatLineData = {
    materialSnapshot: snap,
    ...(presetSnapshot ? { sizePresetSnapshot: presetSnapshot } : {}),
    ...(useFamilyBilling && familyKey
      ? {
          pricingPolicy: "min_sufficient_width" as const,
          materialFamilyKey: familyKey,
          billingRoll: {
            materialId: m.id,
            materialSnapshot: snap,
          },
        }
      : {}),
    printWidthCm: input.printWidthCm,
    printHeightCm: input.printHeightCm,
    ...(galleryWrapCm > 0 ? { galleryWrapCm } : {}),
    quantity: input.quantity,
    customerType: input.customerType,
    ...pricingFinal,
    materialCost: econ.materialPurchaseCostMdl,
    estimatedProfit: pricingFinal.totalSellPrice - econ.totalDirectCostMdl,
    usefulAreaSqm: econ.usefulAreaSqm,
    writtenOffAreaSqm: econ.writtenOffAreaSqm,
    materialEfficiencyPct: econ.materialEfficiencyPct,
    materialPurchaseCostMdl: econ.materialPurchaseCostMdl,
    inkMlUsed: econ.inkMlUsed,
    inkCostMdl: econ.inkCostMdl,
    inkSellPriceMdl: inkSellMdl > 0 ? inkSellMdl : undefined,
    lfInkMarkupMultiplierUsed: inkSellMdl > 0 ? multiplierUsedSnapshot : undefined,
    inkSellPerSqmMdl:
      inkSellMdl > 0 && inkSellPerSqmMdl >= 0 ? inkSellPerSqmMdl : undefined,
    lfMinimumLineTotalSettingMdl:
      lfMinUpliftMdl > 0 ? prod.lfMinimumLineTotalMdl : undefined,
    lfMinimumLineSellUpliftMdl: lfMinUpliftMdl > 0 ? lfMinUpliftMdl : undefined,
    totalDirectCostMdl: econ.totalDirectCostMdl,
    marginPercent: econ.marginPercent,
    avgMaterialCostPerLinearMeterSnapshot: effLm,
    avgInkCostPerMlSnapshot: avgInkCostPerMl,
    inkMlPerSqmSettingUsed: prod.inkMlPerSqmLargeFormatRoll,
    inkCostPerSqmMdl: econ.inkCostPerSqmMdl,
    layout: {
      algorithmVersion: pack.layout.algorithmVersion,
      printableWidthCm: pack.layout.printableWidthCm,
      nominalRollWidthMeters: pack.layout.nominalRollWidthMeters,
      placements: pack.layout.placements.map((p) => ({
        xCm: p.xCm,
        yCm: p.yCm,
        crossCm: p.crossCm,
        alongCm: p.alongCm,
        rotated: p.rotated,
      })),
    },
  };
  // Cut fee on top of the print (after the retail minimum).
  const lineData: LargeFormatLineData =
    contourCut && cutQuote ? withLfContourCutFee(printLineData, contourCut, cutQuote) : printLineData;

  return {
    largeFormatMaterialId: m.id,
    largeFormatLineData: lineData,
    totalSellPriceMdl: lineData.totalSellPrice,
    calculatedLinearMeters: lineLinearMeters,
  };
}

/**
 * {@link resolveLargeFormatLine} for a wide-format sheet material: pieces
 * packed on sheets (printable area = sheet minus margin, rotation allowed),
 * line price = sheets × price per sheet (or preset × qty), stock and cost in
 * whole sheets (`sheetLayout`); no roll layout, `calculatedLinearMeters` 0.
 */
async function resolveLargeFormatSheetLine(
  m: LfPricingMaterial,
  input: {
    printWidthCm: number;
    printHeightCm: number;
    quantity: number;
    customerType: LargeFormatCustomerType;
    lfSizePresetId?: string | null;
    allowUnpriced?: boolean;
  },
): Promise<{
  largeFormatMaterialId: string;
  largeFormatLineData: LargeFormatLineData;
  totalSellPriceMdl: number;
  calculatedLinearMeters: number;
}> {
  const spec = lfMaterialSheetSpec(m);
  if (!spec) throw new AdminOrderResolveError("lf_sheet_size_missing");
  let presetSnapshot: LfSizePresetSnapshot | undefined;
  if (input.lfSizePresetId) {
    const preset = await prisma.lfMaterialSizePreset.findUnique({ where: { id: input.lfSizePresetId } });
    if (!preset || preset.materialId !== m.id || !preset.isActive) {
      throw new AdminOrderResolveError("lf_size_preset_invalid");
    }
    presetSnapshot = {
      presetId: preset.id,
      widthCm: preset.widthCm,
      heightCm: preset.heightCm,
      unitPriceMdl: selectLfSizePresetPriceMdl(preset, input.customerType),
      customerType: input.customerType,
    };
  }
  const acct = await getOrCreateAccountingSettings();
  const prod = parseProductionCostsJson(acct.productionCosts);
  const avgInkCostPerMl: number = (await printerInkCostPerMl(prisma, PrinterCode.LargeFormat)) ?? 0;
  // The variant of a sheet material counts sheets: its average / hint are per sheet.
  const sheetMaterial = {
    retailPricePerSheet: m.retailPricePerSheet,
    dealerPricePerSheet: m.dealerPricePerSheet,
    avgCostPerSheet: m.avgCostPerLm,
    catalogCostPerSheet: m.catalogCostPerLm,
  };
  const res = computeLfSheetLine({
    sheet: spec,
    material: sheetMaterial,
    production: prod,
    avgInkCostPerMlMdl: avgInkCostPerMl,
    printWidthCm: input.printWidthCm,
    printHeightCm: input.printHeightCm,
    quantity: input.quantity,
    customerType: input.customerType,
    presetUnitPriceMdl: presetSnapshot?.unitPriceMdl ?? null,
  });
  if (!res.ok) {
    throw new AdminOrderResolveError(
      res.code === "quantity_too_large" ? "lf_pack_quantity_too_large" : "lf_sheet_does_not_fit",
    );
  }
  // No price per sheet and no purchase cost: never a 0 (or bare-minimum) line.
  if (!input.allowUnpriced && lfSheetLineUnpriced(res, presetSnapshot?.unitPriceMdl ?? null)) {
    throw new AdminOrderResolveError(LF_SHEET_NO_PRICE_CODE);
  }
  const econ = res.economics;
  const snap: LargeFormatMaterialSnapshot = {
    ...largeFormatMaterialToSnapshot(m),
    materialForm: "sheet",
    sheetWidthCm: spec.sheetWidthCm,
    sheetHeightCm: spec.sheetHeightCm,
    sheetMarginMm: spec.marginMm,
    pricePerSheetMdl: res.pricePerSheetMdl,
    costPerSheetMdl: res.costPerSheetMdl,
  };
  const lineData: LargeFormatLineData = {
    materialSnapshot: snap,
    ...(presetSnapshot ? { sizePresetSnapshot: presetSnapshot } : {}),
    printWidthCm: input.printWidthCm,
    printHeightCm: input.printHeightCm,
    quantity: input.quantity,
    customerType: input.customerType,
    ...res.pricing,
    calculatedLinearMeters: 0,
    materialCost: econ.materialPurchaseCostMdl,
    usefulAreaSqm: econ.usefulAreaSqm,
    writtenOffAreaSqm: econ.writtenOffAreaSqm,
    materialEfficiencyPct: econ.materialEfficiencyPct,
    materialPurchaseCostMdl: econ.materialPurchaseCostMdl,
    inkMlUsed: econ.inkMlUsed,
    inkCostMdl: econ.inkCostMdl,
    lfMinimumLineTotalSettingMdl: res.minimumLineUpliftMdl > 0 ? prod.lfMinimumLineTotalMdl : undefined,
    lfMinimumLineSellUpliftMdl: res.minimumLineUpliftMdl > 0 ? res.minimumLineUpliftMdl : undefined,
    totalDirectCostMdl: econ.totalDirectCostMdl,
    marginPercent: econ.marginPercent,
    avgInkCostPerMlSnapshot: avgInkCostPerMl,
    inkMlPerSqmSettingUsed: prod.inkMlPerSqmLargeFormatRoll,
    inkCostPerSqmMdl: econ.inkCostPerSqmMdl,
    sheetLayout: res.layout,
  };
  return {
    largeFormatMaterialId: m.id,
    largeFormatLineData: lineData,
    totalSellPriceMdl: res.pricing.totalSellPrice,
    calculatedLinearMeters: 0,
  };
}

/**
 * Banner finishing / roll-up set of an order line on its resolved
 * large-format data (`lfLineExtras.ts`) and the canvas edge (free, canvas
 * only: `canvasEdge.ts`); unchanged without extras. Shared by
 * the single-line and the same-material group paths.
 */
export function withLfLineExtras(
  data: LargeFormatLineData,
  line: Pick<AdminOrderLineInput, "lfFinishing" | "lfKit" | "contourCut" | "canvasEdge">,
): LargeFormatLineData {
  const extras = { finishing: line.lfFinishing ?? null, kit: line.lfKit ?? null };
  // Cut stickers take no banner finishing / stand set.
  if (data.contourCut && hasLfLineExtras(extras)) throw new AdminOrderResolveError("lf_contour_cut_with_extras");
  const res = applyLfLineExtras(data, extras);
  if (!res.ok) throw new AdminOrderResolveError(res.code);
  // Banner asked about its finishing, nothing chosen: recorded, so the layout knows there is no hem to fold.
  const noFinishing =
    line.lfFinishing != null && isEmptyLfFinishing(line.lfFinishing) && !line.lfKit && isLfBannerMaterial(data.materialSnapshot.name);
  const out = noFinishing ? { ...res.data, noFinishing: true as const } : res.data;
  return withLfCanvasEdge(withLfContourCut(out, line.contourCut ?? null), line.canvasEdge);
}

/**
 * Customer orders and quotes: eyelets, hem and pockets are offered for the
 * outdoor banner only, so a request with them on another material is refused.
 */
export function assertLfFinishingOnBanner(data: LargeFormatLineData): void {
  if (data.finishing && !isLfBannerMaterial(data.materialSnapshot.name)) {
    throw new AdminOrderResolveError("lf_finishing_banner_only");
  }
}

/**
 * «Резка по контуру» stored on the line data (`contourCut`). Only vinyl of the
 * ORACAL MATT / GLOSS families can be contour-cut: the resolved material's
 * family is checked here (the schema only sees a family key, not a material id).
 * `null` drops it; an option the resolver already priced (`frames`, `feeMdl`)
 * is returned unchanged.
 */
export function withLfContourCut(
  data: LargeFormatLineData,
  contourCut: LfContourCutInput | null,
): LargeFormatLineData {
  if (contourCut == null) {
    if (data.contourCut == null) return data;
    const { contourCut: _drop, ...rest } = data;
    void _drop;
    return rest;
  }
  // Already priced by the resolver (frames, contour metres, fee): keep it.
  if (data.contourCut != null) return data;
  const familySource = data.materialFamilyKey ?? data.materialSnapshot.name;
  if (!isLfContourCutFamily(familySource)) throw new AdminOrderResolveError("lf_contour_cut_family");
  return { ...data, contourCut };
}

export class AdminOrderResolveError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminOrderResolveError";
  }
}

export function computeOrderProductTypeForAdmin(
  resolved: ResolvedAdminOrderLine[],
): ProductType | "mixed" {
  // A set's box line is packaging, not a product of its own.
  return computeOrderProductTypeFromLines(
    resolved.flatMap((r) => (r.input.productType === "set_box" ? [] : [{ productType: r.input.productType }])),
  );
}

export function buildOrderDenormalizedScalars(
  orderProductType: ProductType | "mixed",
  resolved: ResolvedAdminOrderLine[],
): {
  productType: string;
  mugLayoutData: Prisma.InputJsonValue | typeof PrismaNs.JsonNull;
  mugProductSnapshot: Prisma.InputJsonValue | typeof PrismaNs.JsonNull;
  notebookLayoutData: Prisma.InputJsonValue | typeof PrismaNs.JsonNull;
  notebookProductSnapshot: Prisma.InputJsonValue | typeof PrismaNs.JsonNull;
  penProductSnapshot: Prisma.InputJsonValue | typeof PrismaNs.JsonNull;
} {
  if (orderProductType === "mixed") {
    return {
      productType: "mixed",
      mugLayoutData: PrismaNs.JsonNull,
      mugProductSnapshot: PrismaNs.JsonNull,
      notebookLayoutData: PrismaNs.JsonNull,
      notebookProductSnapshot: PrismaNs.JsonNull,
      penProductSnapshot: PrismaNs.JsonNull,
    };
  }
  const first = resolved[0]!;
  const li = first.input;
  if (orderProductType === "mug") {
    return {
      productType: "mug",
      mugLayoutData:
        li.mugLayoutData != null
          ? (li.mugLayoutData as unknown as Prisma.InputJsonValue)
          : PrismaNs.JsonNull,
      mugProductSnapshot: first.mugExtras?.mugProductSnapshot ?? PrismaNs.JsonNull,
      notebookLayoutData: PrismaNs.JsonNull,
      notebookProductSnapshot: PrismaNs.JsonNull,
      penProductSnapshot: PrismaNs.JsonNull,
    };
  }
  if (orderProductType === "notebook") {
    return {
      productType: "notebook",
      mugLayoutData: PrismaNs.JsonNull,
      mugProductSnapshot: PrismaNs.JsonNull,
      notebookLayoutData:
        li.notebookLayoutData != null
          ? (li.notebookLayoutData as unknown as Prisma.InputJsonValue)
          : PrismaNs.JsonNull,
      notebookProductSnapshot:
        first.notebookExtras?.notebookProductSnapshot ?? PrismaNs.JsonNull,
      penProductSnapshot: PrismaNs.JsonNull,
    };
  }
  if (orderProductType === "pen") {
    return {
      productType: "pen",
      mugLayoutData: PrismaNs.JsonNull,
      mugProductSnapshot: PrismaNs.JsonNull,
      notebookLayoutData: PrismaNs.JsonNull,
      notebookProductSnapshot: PrismaNs.JsonNull,
      penProductSnapshot: first.penExtras?.penProductSnapshot ?? PrismaNs.JsonNull,
    };
  }
  if (orderProductType === "large_format_print") {
    return {
      productType: "large_format_print",
      mugLayoutData: PrismaNs.JsonNull,
      mugProductSnapshot: PrismaNs.JsonNull,
      notebookLayoutData: PrismaNs.JsonNull,
      notebookProductSnapshot: PrismaNs.JsonNull,
      penProductSnapshot: PrismaNs.JsonNull,
    };
  }
  // Remaining types (paper_print, business_card, flyer) carry no denormalized
  // product snapshot, so only the order-level product type is echoed back.
  return {
    productType: orderProductType,
    mugLayoutData: PrismaNs.JsonNull,
    mugProductSnapshot: PrismaNs.JsonNull,
    notebookLayoutData: PrismaNs.JsonNull,
    notebookProductSnapshot: PrismaNs.JsonNull,
    penProductSnapshot: PrismaNs.JsonNull,
  };
}

type Tx = Prisma.TransactionClient;

export async function deductStockForAdminOrderLines(
  tx: Tx,
  params: {
    orderId: string;
    orderNumber: number;
    /** Null for an anonymous storefront order. */
    createdById: string | null;
    resolved: ResolvedAdminOrderLine[];
  },
): Promise<{ needsProcurement: boolean; procurementMeta: Prisma.InputJsonValue | undefined }> {
  const procurementIssues: OrderProcurementMetaItem[] = [];

  const dbLines = await tx.orderLine.findMany({
    where: { orderId: params.orderId },
    orderBy: { sortOrder: "asc" },
    select: { id: true },
  });
  if (dbLines.length !== params.resolved.length) {
    throw new Error(
      `Stock deduct out of sync: ${dbLines.length} lines vs ${params.resolved.length} resolved`,
    );
  }

  for (let i = 0; i < params.resolved.length; i++) {
    const r = params.resolved[i]!;
    const orderLineId = dbLines[i]!.id;
    const li = r.input;
    // Every printed mug (stock or «other») uses Epson paper / tape / ink by the `mugs` norm.
    if (li.productType === "mug") {
      await consumeMugPrintStock(tx, {
        quantity: mugOrderStockQuantityFromFiles(li.files),
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
      });
    }
    if (r.stockItemExtras) {
      const issue = await consumeStockItemLineStock(tx, {
        variantId: r.stockItemExtras.stockVariantId,
        data: r.stockItemExtras.stockItemData,
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
      });
      if (issue) procurementIssues.push(issue);
    } else if (
      li.productType === "mug" &&
      r.mugExtras &&
      !li.mugOther &&
      r.mugExtras.stockVariantId
    ) {
      const issue = await consumeMugLineStock(tx, {
        variantId: r.mugExtras.stockVariantId,
        quantity: mugOrderStockQuantityFromFiles(li.files),
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
        snapshot: r.mugExtras.mugProductSnapshot,
      });
      if (issue) procurementIssues.push(issue);
    } else if (
      li.productType === "notebook" &&
      r.notebookExtras &&
      !li.notebookOther &&
      r.notebookExtras.stockVariantId
    ) {
      const issue = await consumeNotebookLineStock(tx, {
        variantId: r.notebookExtras.stockVariantId,
        quantity: notebookOrderStockQuantityFromFiles(li.files),
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
        snapshot: r.notebookExtras.notebookProductSnapshot,
      });
      if (issue) procurementIssues.push(issue);
    } else if (
      li.productType === "pen" &&
      r.penExtras &&
      !li.penOther &&
      r.penExtras.stockVariantId
    ) {
      const issue = await consumePenLineStock(tx, {
        variantId: r.penExtras.stockVariantId,
        quantity: penOrderStockQuantityFromFiles(li.files),
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
        snapshot: r.penExtras.penProductSnapshot,
      });
      if (issue) procurementIssues.push(issue);
    } else if (li.productType === "large_format_print" && r.largeFormatExtras) {
      const data = r.largeFormatExtras.largeFormatLineData as unknown as LargeFormatLineData;
      const inkMl = data.inkMlUsed ?? 0;
      // Roll metres (or whole sheets of a sheet material) from the material's unified
      // variant; short → `lf_roll` entry, nothing taken.
      const rollIssue = await takeMaterialLineStock(tx, {
        kind: "roll",
        materialId: r.largeFormatExtras.largeFormatMaterialId,
        quantity: lfLineStockQuantity(data),
        ...(data.sheetLayout ? { lfUnit: "sheets" as const } : {}),
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
      });
      if (rollIssue) procurementIssues.push(rollIssue);
      // Roll-up / X-banner: one stand per set, when the stand is a stock item.
      if (data.kit) {
        const standIssue = await takeLfStandStock(tx, {
          standSku: data.kit.standSku,
          quantity: data.quantity,
          orderId: params.orderId,
          orderNumber: params.orderNumber,
          orderLineId,
          createdById: params.createdById,
        });
        if (standIssue) procurementIssues.push(standIssue);
      }
      // Ink is a printer consumable: it never blocks the order (the colours may go below zero).
      await consumePrinterUse(tx, {
        printerCode: PrinterCode.LargeFormat,
        role: PrinterSlotRole.Ink,
        amount: inkMl,
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
      });
    } else if (li.productType === "dtf_apparel" && r.dtfExtras) {
      const issues = await deductDtfLineStock(tx, r.dtfExtras.dtfLineData, {
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
      });
      procurementIssues.push(...issues);
    } else if (li.productType === "uv_print" && r.uvExtras) {
      const issues = await deductUvLineStock(tx, r.uvExtras.uvLineData, {
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
      });
      procurementIssues.push(...issues);
    } else if (li.productType === "sublimation_print" && r.sublimationExtras) {
      const issues = await deductSublimationLineStock(tx, r.sublimationExtras.sublimationLineData, {
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
      });
      procurementIssues.push(...issues);
    } else if (isSheetProductType(li.productType) && r.businessCardExtras) {
      // The sheets it is really printed on, not the stored A4+ grid.
      const data = effectiveSheetLine(
        li.productType,
        r.businessCardExtras.businessCardLineData as unknown as BusinessCardLineData,
        r.businessCardExtras.workshopSheet,
      );
      if (data.sheetsUsed <= 0) {
        continue;
      }
      // Paper sheets from the paper's unified variant; short → `sheet_paper` entry, nothing taken.
      // Sticker sheets: an A4 takes half an A3+ sticker sheet.
      const paperIssue = await takeMaterialLineStock(tx, {
        kind: "sheet",
        materialId: r.businessCardExtras.sheetPaperId,
        quantity: sheetLinePaperSheets(data),
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
      });
      if (paperIssue) procurementIssues.push(paperIssue);
      // Ricoh toner in clicks (cartridge yield is quoted per A4 page): per printed side,
      // an A3+ sheet = 2 clicks. Never blocks, writes nothing until yields are set.
      await consumePrinterUse(tx, {
        printerCode: PrinterCode.Ricoh,
        role: PrinterSlotRole.Toner,
        amount: sheetLineTonerClicks(data),
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId,
        createdById: params.createdById,
      });
    }
  }

  // «Набор»: the box (A/B) / the ready set item (C) through the set's stock line
  // (`set_box`, setData.boxSku), once per set. Nothing else carries a set SKU now.
  for (let i = 0; i < params.resolved.length; i++) {
    const set = params.resolved[i]!.giftSetExtras?.setData;
    for (const sku of giftSetExtraStockSkus(set)) {
      const boxIssue = await takeGiftSetBoxStock(tx, {
        boxSku: sku,
        quantity: set!.quantity,
        orderId: params.orderId,
        orderNumber: params.orderNumber,
        orderLineId: dbLines[i]!.id,
        createdById: params.createdById,
      });
      if (boxIssue) procurementIssues.push(boxIssue);
    }
  }

  const procurementMeta =
    procurementIssues.length === 0
      ? undefined
      : procurementIssues.length === 1
        ? procurementMetaToJson(procurementIssues[0]!)
        : procurementMetaToJson(procurementIssues);

  return {
    needsProcurement: procurementIssues.length > 0,
    procurementMeta,
  };
}
