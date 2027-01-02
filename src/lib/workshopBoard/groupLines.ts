import { lineArtworkRule } from "@/lib/files/lineArtwork";
import { notebookLineTwoSided, notebookPieceFiles } from "@/lib/notebook/notebookSides";
import { isThermosUvLine } from "@/lib/uv/thermosLine";
import { PENS_CATEGORY_CODE } from "@/lib/pen/penVariant";
import { MUGS_CATEGORY_CODE } from "@/lib/mug/mugVariant";
import { stickerPreviewFromLineData, stickerSheetPrintLayout, stickerSheetSummaryRu } from "@/lib/stickerSheet/stickerSheet";
import { postcardCutPrintLayout, postcardFinishingRu, postcardPreviewFromLineData, postcardStepsRu, postcardSummaryRu, postcardWorkshopCut } from "@/lib/postcard/postcard";
import { lfLineSheetLayout, lfSheetsCountRu, type LfSheetSpec } from "@/lib/largeFormat/lfSheet";
import { lfLineCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { lfLineEyelets } from "@/lib/largeFormat/lfEyeletMarks";
import { lfFinishingHasNoFold } from "@/lib/largeFormat/lfFinishing";
import { sheetWorkshopLayout } from "@/lib/sheetProduct/buttCut";
import { effectiveSheetLine, workshopSheetFacts } from "@/lib/sheetProduct/workshopSheet";
import { lfLineExtrasRu } from "@/lib/largeFormat/lfLineSummaryLabel";
import { packTilesOnSheets } from "@/lib/largeFormat/lfSheetLayoutPack";
import { prepareTiles } from "@/lib/largeFormat/layoutTiles";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import {
  businessCardTrimSize,
  parseBusinessCardLineData,
} from "@/lib/businessCard/parseBusinessCardLineData";
import {
  isSheetProductType,
  sheetPaperDisplayName,
} from "@/lib/sheetProduct/sheetProductConfig";
import { lfMaterialFamilyKey } from "@/lib/largeFormat/lfMaterialFamily";
import { parseMugProductSnapshot } from "@/lib/mug/mugProductSnapshot";
import { parseNotebookProductSnapshot } from "@/lib/notebook/notebookProductSnapshot";
import { parsePenProductSnapshot } from "@/lib/pen/penProductSnapshot";
import { mugProductDisplayNameFromSnapshot } from "@/lib/mug/mugProductLabels";
import { notebookProductDisplayNameFromSnapshot } from "@/lib/notebook/notebookProductLabels";
import { penProductDisplayNameFromSnapshot } from "@/lib/pen/penProductLabels";
import type { ProductType } from "@/lib/validations";
import { PRODUCT_TYPES } from "@/lib/validations";
import { dtfZoneIdFromPaperType } from "@/lib/dtf/dtfConstants";
import { DEFAULT_DTF_SETTINGS } from "@/lib/dtf/dtfSettings";
import { parseDtfLineData } from "@/lib/dtf/parseDtfLineData";
import type { DtfLineData } from "@/lib/dtf/types";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { uvItemDisplayName } from "@/lib/uv/stockItems";
import { uvZoneIdFromPaperType } from "@/lib/uv/uvConstants";
import { DEFAULT_UV_SETTINGS } from "@/lib/printMethods/uvSettings";
import { estimateDtfFilmLinearMeters } from "@/lib/dtf/dtfLineCalc";
import type { UvLineData } from "@/lib/uv/types";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import { sublimationComponentName, sublimationItemDisplayName } from "@/lib/sublimation/stockItems";
import {
  SUBLIMATION_SIDES,
  sublimationSideFromPaperType,
} from "@/lib/sublimation/sublimationConstants";
import { isExactFlatSheetCategory, isFlatSheetCategory, type FlatSheetFormat } from "@/lib/sublimation/flatSheet";
import { puzzleShapeOfSku } from "@/lib/puzzle/puzzleShapeOfSku";
import type {
  WorkshopBoardLine,
  WorkshopBoardGroup,
  WorkshopBoardSection,
  BoardSectionKey,
  BoardSubcategoryKey,
  WorkshopBoardSubcategory,
  WorkshopBoardFile,
  LineFacts,
  WorkshopBoardAggregate,
  DtfFilmSpec,
  DtfLineFacts,
  UvLineFacts,
  SublimationLineFacts,
  PostcardPackFacts,
} from "./types";
import { BUSINESS_CARD_BACK_PAPER_TYPE } from "@/lib/businessCard/businessCardConstants";
import type { PostcardPackData } from "@/lib/postcard/postcardPack";
import { SECTION_ORDER, SUBCATEGORY_ORDER } from "./types";
import { giftSetBadgeLabel, giftSetPackNote, isLegacyReadySetLine, parseOrderLineSetData } from "@/lib/giftSet/giftSet";
import { paperLineLabelRu } from "./paperLineLabel";
import { lineStatusForOrderStatus } from "@/lib/orderLineProductionStatus";
import { isStockItemProductType, parseStockItemLineData, stockItemDisplayNames } from "@/lib/stockItem/stockItem";
import { goodsFollowOthers } from "@/lib/stockItem/stockItemStatus";
import { isLabOutstanding, isWorkshopLine } from "@/lib/photoLab/linePlace";
import { boardLineStatus } from "@/lib/orderStatusFromLines";
import { layoutAttentionRank } from "@/lib/layoutIssue";
import type { LineParamKey } from "@/lib/orderEditDiff";
import { CUSTOM_ITEM_PRODUCT_TYPE, parseCustomItemLineData } from "@/lib/customItem";

// ─── Raw input shape (from server enriched orders) ────────────────────────────

export interface RawOrderLine {
  id: string;
  sortOrder: number;
  productType: string;
  /** `OrderLine.workPlace`; null = the workshop. */
  workPlace?: string | null;
  mugProductSnapshot: unknown;
  notebookProductSnapshot: unknown;
  /** Unified «Ручки» variant of a pen line (display reads the frozen snapshot). */
  stockVariantId?: string | null;
  penProductSnapshot: unknown;
  largeFormatLineData: unknown;
  /**
   * Current sheet spec of the line's wide-format material when it is a sheet
   * material (VATMAN A1); absent for rolls. A line priced while the material was
   * still a roll has no `sheetLayout` and a roll snapshot: this keeps it off the
   * roll layout.
   */
  lfSheetSpec?: LfSheetSpec | null;
  businessCardLineData?: unknown;
  dtfLineData?: unknown;
  uvLineData?: unknown;
  sublimationLineData?: unknown;
  /** Puzzles: the sheet (A3 / A3+) the line's stock card says now (`loadPuzzleSheetFormats`). */
  sublimationSheet?: FlatSheetFormat | null;
  /** Sublimation / UV stock item: storage key of its photo on the stock card (`fillStockLinePhotoKeys`). */
  stockItemPhotoKey?: string | null;
  /** Storefront cart line (`OrderLine.shopLineData`): names a print-shop paper product. */
  shopLineData?: unknown;
  /** «Другое изделие» (`OrderLine.customItemData`): name, comment, pieces. */
  customItemData?: unknown;
  /** «Товар со склада» (`OrderLine.stockItemData`): the goods, comment, pieces. */
  stockItemData?: unknown;
  /** «Набор» (`OrderLine.setData`): badge on the card. */
  setData?: unknown;
  /** «Набор»: pack note + «Закупка» of the line's set (`giftSet/giftSetBoard.ts`). */
  giftSetFlags?: { packNote: string | null; procurement: boolean } | null;
  /** `OrderLine.productionStatus`; absent → the order status's line status (legacy rows). */
  productionStatus?: string;
  /** «Нужен макет» details (`src/lib/layoutIssue.ts`). */
  layoutIssueReason?: string | null;
  layoutIssueNote?: string | null;
  layoutIssueAt?: string | null;
  layoutFixedAt?: string | null;
  ownerReplacedAt?: string | null;
  ownerReplacedRole?: string | null;
  /** Postcards: `OrderLine.workshopCut` (the board's «Рез»); null / absent = the line's default. */
  workshopCut?: string | null;
  /** Guillotine sheet lines: `OrderLine.workshopLayout` (the board's «Раскладка»); null / absent = «С припусками». */
  workshopLayout?: string | null;
  /** Business cards / flyers / postcards: `OrderLine.workshopSheet` (the board's «Лист»); null / absent = the default sheet. */
  workshopSheet?: string | null;
  files: WorkshopBoardFile[];
}

export interface RawOrder {
  id: string;
  orderNumber: number;
  phone: string;
  clientName: string | null;
  status: string;
  isPrio: boolean;
  /** Last dealer edit from the cabinet (ISO), if any. */
  dealerEditedAt?: string | null;
  /** The order's client is a dealer (`StudioCustomer.isDealer`). */
  isDealerOrder?: boolean;
  /** Dealer orders: company (or person) name of the dealer, for the mug label tabs. */
  dealerName?: string | null;
  /** «Без цены»: a dealer order the studio has not priced yet (cannot go to print). */
  noPrice?: boolean;
  /** Dealer urgency request (fee + waived), if any. */
  dealerUrgency?: { feeMdl: number; waived: boolean } | null;
  unreadCommentCount: number;
  /** Red «@» chip: the reader has an unseen mention in this order's comments. */
  hasUnseenMention?: boolean;
  /** Staff discussion per line id: «Ветка · 3» / «Решено». */
  lineThreads?: Record<string, { count: number; resolved: boolean }>;
  commentCount: number;
  createdAt: string;
  notes: string | null;
  orderLines: RawOrderLine[];
  /** Files at order level (legacy orders without `orderLines`) */
  files: WorkshopBoardFile[];
  mugProductSnapshot?: unknown;
  notebookProductSnapshot?: unknown;
  penProductSnapshot?: unknown;
  productType: string;
  createdByName: string | null;
  sentToWorkshopByName: string | null;
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

/** «Набор: Ручка + блокнот + кружка ×3» + the component («Ручка») of a set line; null outside a set. */
function giftSetBoardBadge(
  raw: unknown,
  flags: RawOrderLine["giftSetFlags"],
): WorkshopBoardLine["giftSet"] {
  const d = parseOrderLineSetData(raw);
  if (!d) return null;
  return {
    label: giftSetBadgeLabel(d),
    role: isLegacyReadySetLine(d) ? null : d.roleLabel,
    quantity: d.quantity,
    packNote: flags?.packNote ?? giftSetPackNote(d.kind, d.boxSku),
    procurement: flags?.procurement === true,
  };
}

function isValidProductType(value: string): value is ProductType {
  return (PRODUCT_TYPES as readonly string[]).includes(value);
}

/** Files of a postcard pack by id: the board opens and previews them (the pack itself names their URLs). */
function postcardPackFacts(pack: PostcardPackData, files: readonly WorkshopBoardFile[]): PostcardPackFacts {
  const side = (back: boolean) =>
    new Map(files.filter((f) => (f.paperType === BUSINESS_CARD_BACK_PAPER_TYPE) === back).map((f) => [f.fileUrl, f.id]));
  const fronts = side(false);
  const backs = side(true);
  return {
    separateSets: pack.separateSets,
    ...(pack.assembly ? { assembly: pack.assembly } : {}),
    ...(pack.exactSize ? { exactSize: true as const } : {}),
    ...(pack.headUpBacks ? { headUpBacks: true as const } : {}),
    cards: pack.cards.map((c) => ({
      frontId: fronts.get(c.front) ?? null,
      backId: c.back == null ? null : (backs.get(c.back) ?? null),
      hasBack: c.back != null,
      copies: c.copies,
      group: c.group,
    })),
  };
}

function extractLineFacts(line: RawOrderLine): LineFacts | null {
  const pt = line.productType;

  if (pt === "large_format_print") {
    const data = parseLargeFormatLineData(line.largeFormatLineData);
    if (!data) return null;
    const name = data.materialSnapshot?.name;
    if (typeof name !== "string" || name.trim() === "") return null;
    // Sheet material (stored layout, or the material is a sheet now): no roll widths.
    const sheetLayout = lfLineSheetLayout(data, line.lfSheetSpec);
    const canvasEdge = lfLineCanvasEdge(data);
    const eyelets = lfLineEyelets(data);
    return {
      kind: "lf",
      data: {
        materialName: name.trim(),
        rollWidthMeters:
          !sheetLayout && typeof data.materialSnapshot?.rollWidthMeters === "string"
            ? data.materialSnapshot.rollWidthMeters
            : null,
        printableWidthMeters:
          !sheetLayout && typeof data.materialSnapshot?.printableWidthMeters === "string"
            ? data.materialSnapshot.printableWidthMeters
            : null,
        widthCm: data.printWidthCm,
        heightCm: data.printHeightCm,
        quantity: data.quantity,
        linearMeters: data.calculatedLinearMeters,
        ...(canvasEdge ? { canvasEdge } : {}),
        ...(lfLineExtrasRu(data) ? { extrasRu: lfLineExtrasRu(data)! } : {}),
        ...(eyelets ? { eyelets } : {}),
        ...(lfFinishingHasNoFold(data.finishing) ? { noFold: true as const } : {}),
        ...(data.contourCut?.enabled === true && !sheetLayout
          ? {
              contourCut: {
                shape: data.contourCut.shape,
                ...(data.contourCut.radiusMm != null ? { radiusMm: data.contourCut.radiusMm } : {}),
                ...(data.contourCut.insetMm != null ? { insetMm: data.contourCut.insetMm } : {}),
                outline: data.contourCut.outline === true,
                ...(data.contourCut.frames != null ? { frames: data.contourCut.frames } : {}),
              },
            }
          : {}),
        ...(sheetLayout
          ? {
              sheets: {
                count: sheetLayout.sheetsCount,
                label: lfSheetsCountRu(sheetLayout.sheetsCount, sheetLayout),
                // Sheet size / margin for the layout: the material's current spec
                // (the PDF page size), else the one stored with the line.
                sheetWidthCm: line.lfSheetSpec?.sheetWidthCm ?? sheetLayout.sheetWidthCm,
                sheetHeightCm: line.lfSheetSpec?.sheetHeightCm ?? sheetLayout.sheetHeightCm,
                marginMm: line.lfSheetSpec?.marginMm ?? sheetLayout.marginMm,
                ...(data.sheetPool
                  ? {
                      pooled: {
                        stockSheets: data.sheetPool.stockSheets,
                        poolSheets: data.sheetPool.poolSheets,
                        orderNumbers: data.sheetPool.orderNumbers,
                      },
                    }
                  : {}),
              },
            }
          : {}),
      },
    };
  }

  if (isSheetProductType(pt)) {
    const stored = parseBusinessCardLineData(line.businessCardLineData);
    if (!stored) return null;
    // Everything below is said of the sheet the line is really printed on.
    const data = effectiveSheetLine(pt, stored, line.workshopSheet);
    const trim = businessCardTrimSize(data);
    // A «Пакет файлов» of mixed sizes is laid out from its files (each design at its own size).
    const stickerPreview = data.stickerSheet ? stickerPreviewFromLineData(data, line.files) : null;
    const stickerPrint = data.stickerSheet ? stickerSheetPrintLayout(data, line.files) : null;
    // Postcards: guillotine / Purcell is the workshop's choice on the board.
    const postcardCut = data.postcard ? postcardWorkshopCut(data, line.workshopCut) : null;
    const postcardPurcell = data.postcard ? postcardCutPrintLayout(data, postcardCut) : null;
    const layoutMode = sheetWorkshopLayout(pt, data, line.workshopLayout, line.workshopCut);
    const sheet = workshopSheetFacts(pt, stored, line.workshopSheet, postcardCut);
    return {
      kind: "sheet_product",
      data: {
        paperName: sheetPaperDisplayName(data.paperSnapshot),
        sheetWidthCm: data.postcard?.sheetWidthCm ?? data.printSheet?.widthCm ?? data.paperSnapshot.sheetWidthCm,
        sheetHeightCm: data.postcard?.sheetHeightCm ?? data.printSheet?.heightCm ?? data.paperSnapshot.sheetHeightCm,
        cardWidthCm: data.cardWidthCm,
        cardHeightCm: data.cardHeightCm,
        cardTrimWidthCm: trim.widthCm,
        cardTrimHeightCm: trim.heightCm,
        quantity: data.quantity,
        cardsPerSheet: data.cardsPerSheet,
        sheetsUsed: data.sheetsUsed,
        sides: data.sides,
        ...(layoutMode ? { layoutMode } : {}),
        ...(sheet ? { sheet } : {}),
        ...(sheetFinishingRu(data) ? { finishingRu: sheetFinishingRu(data)! } : {}),
        ...(data.stickerSheet && stickerPreview && stickerPrint
          ? {
              sticker: {
                ...stickerPreview,
                summaryRu: stickerSheetSummaryRu(data.stickerSheet),
                // Mixed sizes: no one count per sheet — the line's average (not shown on the card).
                printPerSheet: stickerPrint.mixed ? data.cardsPerSheet : stickerPrint.layout.cardsPerSheet,
                printSheets: stickerPrint.sheets,
                perSheetChanged: stickerPrint.perSheetChanged,
              },
            }
          : {}),
        ...(data.postcard && postcardPreviewFromLineData(data, postcardCut)
          ? {
              postcard: {
                summaryRu: postcardSummaryRu(data),
                stepsRu: postcardStepsRu(
                  data,
                  postcardCut,
                  postcardPurcell ? { sheets: postcardPurcell.sheets, perSheet: postcardPurcell.cut.layout.cardsPerSheet } : null,
                ),
                preview: postcardPreviewFromLineData(data, postcardCut)!,
                format: data.postcard.format,
                ...(data.postcard.wholeSheet ? { wholeSheet: true } : {}),
                ...(postcardCut ? { cut: postcardCut } : {}),
                ...(data.postcard.pack ? { pack: postcardPackFacts(data.postcard.pack, line.files) } : {}),
                ...(postcardPurcell
                  ? {
                      purcell: {
                        perSheet: postcardPurcell.cut.layout.cardsPerSheet,
                        sheets: postcardPurcell.sheets,
                        perSheetChanged: postcardPurcell.perSheetChanged,
                        orderSheets: data.sheetsUsed,
                      },
                    }
                  : {}),
              },
            }
          : {}),
      },
    };
  }

  if (pt === "mug") {
    const snap = parseMugProductSnapshot(line.mugProductSnapshot);
    if (!snap) return null;
    const qty = line.files.reduce((s, f) => s + f.copies, 0);
    return {
      kind: "mug",
      data: {
        sku: snap.sku ?? "—",
        displayName: mugProductDisplayNameFromSnapshot(snap, "ru"),
        imageUrl: (snap as Record<string, unknown>).imageUrl as string | null,
        bodyColorHex: snap.bodyColorHex ?? null,
        handleColorHex: snap.handleColorHex ?? null,
        quantity: qty,
        ...(snap.printWidthCm != null && snap.printHeightCm != null
          ? { printWidthCm: snap.printWidthCm, printHeightCm: snap.printHeightCm }
          : {}),
      },
    };
  }

  if (pt === "notebook") {
    const snap = parseNotebookProductSnapshot(line.notebookProductSnapshot);
    if (!snap) return null;
    // A two-sided notebook: the back cover file prints the same notebooks.
    const qty = notebookPieceFiles(line.files).reduce((s, f) => s + f.copies, 0);
    return {
      kind: "notebook",
      data: {
        sku: snap.sku ?? "—",
        displayName: notebookProductDisplayNameFromSnapshot(snap, "ru"),
        imageUrl: (snap as Record<string, unknown>).imageUrl as string | null,
        coverColorHex: snap.coverColorHex ?? null,
        paperKind: snap.paperKind ?? null,
        quantity: qty,
        ...(notebookLineTwoSided(line.files) ? { twoSided: true as const } : {}),
        ...(snap.uvDtf === true ? { transfer: true as const, filmMeters: notebookFilmMeters(line.files, snap.printWidthCm, snap.printHeightCm) } : {}),
        ...(snap.printWidthCm != null && snap.printHeightCm != null
          ? { printWidthCm: snap.printWidthCm, printHeightCm: snap.printHeightCm }
          : {}),
      },
    };
  }

  if (pt === "pen") {
    const snap = parsePenProductSnapshot(line.penProductSnapshot);
    if (!snap) return null;
    const qty = line.files.reduce((s, f) => s + f.copies, 0);
    return {
      kind: "pen",
      data: {
        sku: snap.sku,
        displayName: penProductDisplayNameFromSnapshot(snap, "ru"),
        imageUrl: snap.imageUrl ?? null,
        bodyColorHex: snap.bodyColorHex,
        clipColorHex: snap.clipColorHex,
        quantity: qty,
      },
    };
  }

  if (pt === "dtf_apparel") {
    const data = parseDtfLineData(line.dtfLineData);
    if (!data) return null;
    return { kind: "dtf", data: dtfLineFacts(data, line.files) };
  }

  if (pt === "uv_print") {
    const data = parseUvLineData(line.uvLineData);
    if (!data) return null;
    const facts = uvLineFacts(data, line.files);
    if (data.item && line.stockItemPhotoKey) facts.imageUrl = line.stockItemPhotoKey;
    // «Набор» C: the thermos is the set's (written off by the set), not a client item.
    const set = parseOrderLineSetData(line.setData);
    if (set?.kind === "ready" && set.zoneId && data.source === "client") facts.giftSetItem = true;
    return { kind: "uv", data: facts };
  }

  if (pt === "sublimation_print") {
    const data = parseSublimationLineData(line.sublimationLineData);
    if (!data) return null;
    const item = data.item;
    const client = item ? null : (data.clientItem ?? null);
    const facts: SublimationLineFacts = {
      source: item ? "stock" : "client",
      variantId: item?.variantId ?? null,
      itemName: item ? sublimationItemDisplayName(item, "ru") : `изделие клиента: ${client?.description ?? "—"}`,
      ...(item
        ? {
            itemNames: {
              ro: sublimationItemDisplayName(item, "ro"),
              ru: sublimationItemDisplayName(item, "ru"),
              en: sublimationItemDisplayName(item, "en"),
            },
          }
        : {}),
      sku: item?.sku ?? null,
      ...(item && line.stockItemPhotoKey ? { imageUrl: line.stockItemPhotoKey } : {}),
      colorHex: item?.colorHex ?? null,
      categoryCode: item?.categoryCode ?? null,
      sizeLabel: client ? `${client.widthCm}×${client.heightCm} см` : null,
      clientItemNotes: client?.notes ?? null,
      quantity: data.quantity,
      ...(data.sides === 2
        ? {
            twoSided: true,
            sides: SUBLIMATION_SIDES.map((side) => ({
              side,
              fileId: line.files.find((f) => sublimationSideFromPaperType(f.paperType) === side)?.id ?? null,
            })),
          }
        : {}),
      ...(item?.component ? { componentName: sublimationComponentName(item.component, "ru") } : {}),
      // Pillows and puzzles: the print size on the flat sheets; puzzles also the blank and the sheet.
      ...(isFlatSheetCategory(item?.categoryCode) && data.printSize ? { printSize: data.printSize } : {}),
      ...(isFlatSheetCategory(item?.categoryCode) && data.blankSize ? { blankSize: data.blankSize } : {}),
      ...(isFlatSheetCategory(item?.categoryCode) && line.sublimationSheet ? { sheet: line.sublimationSheet } : {}),
      ...(isExactFlatSheetCategory(item?.categoryCode) && puzzleShapeOfSku(item?.sku) ? { shape: puzzleShapeOfSku(item?.sku)! } : {}),
      // A stock mug goes on the A4 mug sheets at the print area of its card (`stockMugLineTiles`).
      ...(item?.categoryCode === MUGS_CATEGORY_CODE && data.printSize ? { mugPrintSize: data.printSize } : {}),
      fileCount: line.files.length,
    };
    return { kind: "sublimation", data: facts };
  }

  if (pt === "paper_print") {
    const qty = line.files.reduce((s, f) => s + f.copies, 0);
    const paperTypes = [...new Set(line.files.map((f) => f.paperType ?? ""))].filter(Boolean);
    const colors = [...new Set(line.files.map((f) => f.color))];
    const paperType = paperTypes.length === 1 ? paperTypes[0] : "mixed";
    return {
      kind: "paper",
      data: {
        paperType,
        label: paperLineLabelRu(paperType, line.shopLineData),
        color: colors.length === 1 ? colors[0] : "mixed",
        quantity: qty,
      },
    };
  }

  if (pt === CUSTOM_ITEM_PRODUCT_TYPE) {
    const data = parseCustomItemLineData(line.customItemData);
    return {
      kind: "custom",
      data: {
        name: data?.name ?? "—",
        comment: data?.comment ?? null,
        quantity: data?.quantity ?? line.files.reduce((s, f) => s + f.copies, 0),
        fileCount: line.files.length,
      },
    };
  }

  if (isStockItemProductType(pt)) {
    const data = parseStockItemLineData(line.stockItemData);
    const names = data ? stockItemDisplayNames(data) : { ru: "—", ro: "—", en: "—" };
    return {
      kind: "stock_goods",
      data: {
        variantId: line.stockVariantId ?? null,
        name: names.ru,
        names,
        sku: data?.sku || null,
        imageUrl: line.stockItemPhotoKey ?? null,
        comment: data?.comment ?? null,
        quantity: data?.quantity ?? 0,
      },
    };
  }

  return null;
}

const DTF_GROUP_KEY = "dtf::film";
const DTF_GROUP_LABEL = "DTF";

const DEFAULT_DTF_FILM: DtfFilmSpec = {
  printableWidthCm: DEFAULT_DTF_SETTINGS.printableWidthCm,
  gapCm: DEFAULT_DTF_SETTINGS.gapCm,
};

function dtfLineFacts(data: DtfLineData, files: readonly WorkshopBoardFile[]): DtfLineFacts {
  const fileIdByZone = new Map<string, string>();
  for (const f of files) {
    const zoneId: string | null = dtfZoneIdFromPaperType(f.paperType);
    if (zoneId && !fileIdByZone.has(zoneId)) fileIdByZone.set(zoneId, f.id);
  }
  return {
    garmentSource: data.garmentSource,
    garmentKind: data.garment?.kind ?? null,
    garmentName: data.garment?.name ?? null,
    garmentNames: data.garment?.names ?? null,
    colorName: data.garment?.colorName ?? null,
    colorHex: data.garment?.colorHex ?? null,
    quantity: data.quantity,
    sizes: data.sizes.map((s) => ({ size: s.size, quantity: s.quantity })),
    transfers: data.zones.map((z) => ({
      zoneId: z.id,
      placement: z.placement,
      ...(z.placementNote ? { placementNote: z.placementNote } : {}),
      presetLabel: z.presetLabel,
      customSize: z.customSize,
      widthCm: z.widthCm,
      heightCm: z.heightCm,
      fileId: fileIdByZone.get(z.id) ?? null,
      ...(z.noPress ? { noPress: true } : {}),
      ...(z.unplaced ? { unplaced: true } : {}),
    })),
    filmLinearMeters: data.consumption.filmLinearMeters,
    ...(data.clientMode ? { clientMode: data.clientMode } : {}),
    ...(data.clientItemKind ? { clientItemKind: data.clientItemKind } : {}),
    ...(data.clientItemNote ? { clientItemNote: data.clientItemNote } : {}),
  };
}

const UV_CLIENT_GROUP_KEY = "uv::client";
const UV_CLIENT_GROUP_LABEL = "UV · изделия клиента";
const UV_DTF_CLIENT_GROUP_KEY = "uvdtf::client";
const UV_DTF_CLIENT_GROUP_LABEL = "UV-DTF · изделия клиента";
/** Plain UV-DTF stickers (menu «UV-DTF наклейки»): no item, one shared card. */
const UV_DTF_STICKERS_GROUP_KEY = "uvdtf::stickers";
const UV_DTF_STICKERS_GROUP_LABEL = "UV-DTF · наклейки";
const SUBLIMATION_CLIENT_GROUP_KEY = "subl::client";
const SUBLIMATION_CLIENT_GROUP_LABEL = "Сублимация · изделия клиента";

function uvLineFacts(data: UvLineData, files: readonly WorkshopBoardFile[]): UvLineFacts {
  const fileIdByZone = new Map<string, string>();
  for (const f of files) {
    const zoneId: string | null = uvZoneIdFromPaperType(f.paperType);
    if (zoneId && !fileIdByZone.has(zoneId)) fileIdByZone.set(zoneId, f.id);
  }
  const artworkRule = lineArtworkRule({ productType: "uv_print", uvLineData: data });
  return {
    source: data.source,
    variantId: data.item?.variantId ?? null,
    itemName: data.item ? uvItemDisplayName(data.item, "ru") : null,
    sku: data.item?.sku ?? null,
    colorHex: data.item?.colorHex ?? null,
    clientItemDescription: data.clientItem?.description ?? null,
    clientItemNotes: data.clientItem?.notes ?? null,
    ...(data.clientItem?.itemWidthCm != null && data.clientItem.itemHeightCm != null
      ? { clientItemWidthCm: data.clientItem.itemWidthCm, clientItemHeightCm: data.clientItem.itemHeightCm }
      : {}),
    ...(data.clientItem?.photo ? { clientItemPhoto: data.clientItem.photo } : {}),
    ...(isThermosUvLine(data) ? { thermos: true } : {}),
    ...(data.item?.categoryCode ? { categoryCode: data.item.categoryCode } : {}),
    ...(artworkRule ? { artworkRule } : {}),
    quantity: data.quantity,
    ...(data.technique === "transfer"
      ? { transfer: true, filmMeters: data.consumption.filmMeters ?? 0 }
      : {}),
    zones: data.zones.map((z) => ({
      zoneId: z.id,
      placement: z.placement,
      placementLabel: z.placementLabel,
      customSize: z.customSize,
      widthCm: z.widthCm,
      heightCm: z.heightCm,
      whiteLayers: z.whiteLayers,
      varnish: z.varnish,
      primer: z.primer === true,
      fileId: fileIdByZone.get(z.id) ?? null,
    })),
  };
}

function groupKey(facts: LineFacts): string {
  switch (facts.kind) {
    // LF lines group by material *family* (name without the roll-size token),
    // so ORACAL MATT 1.27 and 1.62 jobs land on one card and can share a layout.
    case "lf":
      // Sheet materials (VATMAN A1) print sheet by sheet: never on a roll card.
      if (facts.data.sheets) return `lfsheet::${facts.data.materialName}`;
      // Cut stickers (Purcell) share the family card: their cut frames go on
      // the same roll layout as the plain prints («Собрать макет»).
      return `lf::${lfMaterialFamilyKey(facts.data.materialName)}`;
    // Same paper and the same number of passes print together.
    case "sheet_product": return `sheet::${facts.data.paperName}::${facts.data.sides}`;
    case "mug": return `mug::${facts.data.sku}`;
    // UV-DTF covers go on the film, apart from direct UV covers of the same notebook.
    case "notebook": return facts.data.transfer ? `nb::uvdtf::${facts.data.sku}` : `nb::${facts.data.sku}`;
    case "pen": return `pen::${facts.data.sku}`;
    // Every DTF job prints on the same film, so they share one card and one layout.
    case "dtf": return DTF_GROUP_KEY;
    // Stock items of one variant print together; client items share one card.
    // UV-DTF stickers are printed on film, apart from direct UV on the item.
    case "uv":
      if (facts.data.transfer) {
        if (facts.data.variantId) return `uvdtf::${facts.data.variantId}`;
        return facts.data.source === "stickers" ? UV_DTF_STICKERS_GROUP_KEY : UV_DTF_CLIENT_GROUP_KEY;
      }
      if (facts.data.giftSetItem) return `uv::set::${facts.data.clientItemDescription ?? ""}`;
      return facts.data.variantId ? `uv::${facts.data.variantId}` : UV_CLIENT_GROUP_KEY;
    // Blanks of one variant print and press together; client items share one card.
    case "sublimation": return facts.data.variantId ? `subl::${facts.data.variantId}` : SUBLIMATION_CLIENT_GROUP_KEY;
    // A storefront product (desk calendar) does not share a card with plain prints of its format.
    case "paper": return `paper::${facts.data.label}::${facts.data.color}`;
    // One card per item name («Подушка», «Пазл»).
    case "custom": return `custom::${facts.data.name.trim().toLowerCase()}`;
    case "stock_goods": return `stock::${facts.data.variantId ?? facts.data.name}`;
  }
}

function groupLabel(facts: LineFacts): string {
  switch (facts.kind) {
    case "lf": return facts.data.materialName;
    // Cards of one paper are split by sides: say so, or two cards read «A4+ 300gr» alike.
    case "sheet_product": return `${facts.data.paperName} · ${facts.data.sides === "two" ? "2 стороны" : "1 сторона"}`;
    case "mug": return facts.data.displayName;
    case "notebook": return facts.data.transfer ? `UV-DTF · ${facts.data.displayName}` : facts.data.displayName;
    case "pen": return facts.data.displayName;
    case "dtf": return DTF_GROUP_LABEL;
    case "uv":
      if (facts.data.transfer) {
        if (facts.data.itemName) return `UV-DTF · ${facts.data.itemName}`;
        return facts.data.source === "stickers" ? UV_DTF_STICKERS_GROUP_LABEL : UV_DTF_CLIENT_GROUP_LABEL;
      }
      if (facts.data.giftSetItem) return `UV · ${facts.data.clientItemDescription ?? "—"}`;
      return facts.data.itemName ? `UV · ${facts.data.itemName}` : UV_CLIENT_GROUP_LABEL;
    case "sublimation":
      return facts.data.variantId ? `Сублимация · ${facts.data.itemName}` : SUBLIMATION_CLIENT_GROUP_LABEL;
    case "paper": return `${facts.data.label} · ${facts.data.color}`;
    case "custom": return facts.data.name;
    case "stock_goods": return facts.data.name;
  }
}

function factsQty(facts: LineFacts): number {
  switch (facts.kind) {
    case "lf": return facts.data.quantity;
    case "sheet_product": return facts.data.quantity;
    case "mug": return facts.data.quantity;
    case "notebook": return facts.data.quantity;
    case "pen": return facts.data.quantity;
    case "dtf": return facts.data.quantity;
    case "uv": return facts.data.quantity;
    case "sublimation": return facts.data.quantity;
    case "paper": return facts.data.quantity;
    case "custom": return facts.data.quantity;
    case "stock_goods": return facts.data.quantity;
  }
}

function sectionSortKey(key: BoardSectionKey): number {
  return SECTION_ORDER.indexOf(key);
}

/** Film (m) of a UV-DTF notebook line: every cover file × copies on the default UV-DTF film (board summary only). */
function notebookFilmMeters(files: readonly { copies: number }[], widthCm: number | undefined, heightCm: number | undefined): number {
  if (widthCm == null || heightCm == null) return 0;
  const { uvDtfPrintableWidthCm, uvDtfGapCm } = DEFAULT_UV_SETTINGS;
  const covers: number = files.reduce((s, f) => s + f.copies, 0);
  const m: number = estimateDtfFilmLinearMeters([{ id: "cover", widthCm, heightCm }], covers, {
    printableWidthCm: uvDtfPrintableWidthCm + uvDtfGapCm,
    gapCm: uvDtfGapCm,
  });
  return m > 0 ? Math.round(Math.max(0, m - uvDtfGapCm / 100) * 1000) / 1000 : 0;
}

/**
 * Board section of a line. UV and UV-DTF are printed on the same UV printer, so
 * since 2026-12-17 they share one section «UV» (`uv_print`): UV-DTF lines
 * (stickers, spiral notebooks, UV-DTF mugs) are its first subcategories
 * (`boardSubcategoryKey`). Notebooks and pens are UV subcategories too; mug
 * lines (sublimation mugs) are a subcategory of «Сублимация» (owner, 2026-12-17).
 */
export function boardSectionKey(pt: ProductType, facts: LineFacts): BoardSectionKey {
  void facts;
  if (pt === "notebook" || pt === "pen") return "uv_print";
  if (pt === "mug") return "sublimation_print";
  return pt;
}

/** The line is printed as UV-DTF (on film, then stuck on / handed over as stickers). */
export function isUvDtfFacts(facts: LineFacts): boolean {
  return (facts.kind === "uv" || facts.kind === "notebook") && facts.data.transfer === true;
}

/**
 * Subcategory of a line inside its section: notebooks, thermoses, pens and UV
 * mugs are done in one go on the UV printer, apart from the other UV items;
 * mugs likewise inside «Сублимация». UV-DTF lines get their own subcategories
 * by the item the film goes on («UV-DTF · Блокноты» / «Кружки» / «Наклейки» / «Прочие изделия»).
 */
export function boardSubcategoryKey(facts: LineFacts): BoardSubcategoryKey {
  if (isUvDtfFacts(facts)) {
    if (facts.kind === "notebook") return "uv_dtf_notebook";
    if (facts.kind === "uv" && facts.data.categoryCode === MUGS_CATEGORY_CODE) return "uv_dtf_mug";
    if (facts.kind === "uv" && facts.data.source === "stickers") return "uv_dtf_sticker";
    return "uv_dtf_other";
  }
  if (facts.kind === "notebook") return "notebook";
  // Pen product lines and UV lines on a stock pen.
  if (facts.kind === "pen" || (facts.kind === "uv" && facts.data.categoryCode === PENS_CATEGORY_CODE)) return "pen";
  // Mugs: the mug line (sublimation), and UV / sublimation lines on a stock mug.
  if (facts.kind === "mug") return "mug";
  if ((facts.kind === "uv" || facts.kind === "sublimation") && facts.data.categoryCode === MUGS_CATEGORY_CODE) return "mug";
  // «Набор» C: the set's own item is its thermos.
  if (facts.kind === "uv" && (facts.data.thermos === true || facts.data.giftSetItem === true)) return "thermos";
  return "other";
}

/** The product type a section stands for (every board section is one product type now). */
function sectionProductType(key: BoardSectionKey): ProductType {
  return key === "uv_dtf" ? "uv_print" : key;
}

/** Sort lines within a group: prio → line status bucket → createdAt desc (comments never move a card) */
const STATUS_SORT_ORDER: Record<string, number> = {
  SENT_TO_WORKSHOP: 0,
  WORKSHOP_PRINTING: 1,
  WORKSHOP_READY: 2,
  RETURNED_TO_STUDIO: 3,
  DELIVERED: 4,
  ISSUE: 5,
  NEW: 6,
  IN_PROGRESS: 7,
  READY_IN_STUDIO: 8,
};

function sortLines(lines: WorkshopBoardLine[], now: Date = new Date()): WorkshopBoardLine[] {
  return [...lines].sort((a, b) => {
    // «Ждёт макет» first (oldest flag first), then «✓ Макет исправлен» (newest fix first).
    const aAtt = layoutAttentionRank(a, now);
    const bAtt = layoutAttentionRank(b, now);
    if (aAtt !== bAtt) return aAtt - bAtt;
    if (aAtt === 0) {
      const d = (a.layoutIssue?.since ?? "").localeCompare(b.layoutIssue?.since ?? "");
      if (d !== 0) return d;
    }
    if (aAtt === 1) {
      const d = (b.layoutFixedAt ?? "").localeCompare(a.layoutFixedAt ?? "");
      if (d !== 0) return d;
    }
    if (a.isPrio !== b.isPrio) return a.isPrio ? -1 : 1;
    // The line's own status in the workshop phase (a waiting mug of an order
    // whose banner prints sorts with the waiting work).
    const aSt = STATUS_SORT_ORDER[boardLineStatus(a.status, a.lineStatus)] ?? 99;
    const bSt = STATUS_SORT_ORDER[boardLineStatus(b.status, b.lineStatus)] ?? 99;
    if (aSt !== bSt) return aSt - bSt;
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

/**
 * LF group label + meta derived from *all* lines of a family group:
 *  • label — the single material name when the whole group was ordered on one
 *    roll, else the family name (e.g. "ORACAL MATT");
 *  • rollWidthMeters / printableWidthMeters — taken from the widest ordered
 *    roll, so legacy consumers keep a width every tile is known to fit;
 *  • materialBreakdown — per-material line tally for the card badges.
 */
function buildLfGroupMeta(
  lines: WorkshopBoardLine[],
): { label: string | null; meta: WorkshopBoardGroup["meta"] } {
  const counts = new Map<string, number>();
  let widest: { rollWidthMeters: string | null; printableWidthMeters: string | null } | null = null;
  let widestRollM = -1;
  let familyKey = "";

  for (const line of lines) {
    if (line.facts.kind !== "lf") continue;
    const data = line.facts.data;
    counts.set(data.materialName, (counts.get(data.materialName) ?? 0) + 1);
    if (!familyKey) familyKey = lfMaterialFamilyKey(data.materialName);
    const rollM = Number(data.rollWidthMeters);
    const rollValue = Number.isFinite(rollM) ? rollM : 0;
    if (rollValue > widestRollM) {
      widestRollM = rollValue;
      widest = {
        rollWidthMeters: data.rollWidthMeters,
        printableWidthMeters: data.printableWidthMeters,
      };
    }
  }

  if (counts.size === 0) return { label: null, meta: {} };

  const materialBreakdown = [...counts.entries()]
    .map(([name, lineCount]) => ({ name, lineCount }))
    .sort((a, b) => b.lineCount - a.lineCount || a.name.localeCompare(b.name));

  return {
    label: counts.size === 1 ? materialBreakdown[0]!.name : familyKey,
    meta: {
      rollWidthMeters: widest?.rollWidthMeters ?? null,
      printableWidthMeters: widest?.printableWidthMeters ?? null,
      familyKey,
      materialBreakdown,
    },
  };
}

/** Above this many pieces the card keeps the per-line sum (the modal still pools). */
const CARD_POOL_MAX_TILES = 400;

/**
 * Sheets of a sheet-material card with lines pooled like the layout modal:
 * confirmed lines count their whole-sheet share of their pool, the rest are
 * packed together on shared sheets. Never more than the per-line sum.
 */
function pooledSheetsCount(
  lines: WorkshopBoardLine[],
  sheet: { sheetWidthCm: number; sheetHeightCm: number; marginMm: number },
  naive: number,
): number {
  let confirmed = 0;
  const open: WorkshopBoardLine[] = [];
  for (const l of lines) {
    if (l.facts.kind !== "lf") continue;
    const pooled = l.facts.data.sheets?.pooled;
    if (pooled) confirmed += pooled.stockSheets;
    else open.push(l);
  }
  const tiles = prepareTiles(open, new Map(), true);
  if (tiles.length > CARD_POOL_MAX_TILES) return naive;
  const packed = packTilesOnSheets(tiles, sheet);
  const openNaive = open.reduce((s, l) => s + (l.facts.kind === "lf" ? (l.facts.data.sheets?.count ?? 0) : 0), 0);
  // Pieces that fit no sheet keep their per-line sheets.
  const openCount = packed.unplacedTileIds.length > 0 ? openNaive : Math.min(openNaive, packed.sheets.length);
  return Math.min(naive, confirmed + openCount);
}

function makeAggregate(lines: WorkshopBoardLine[]): WorkshopBoardAggregate {
  const orderIds = new Set(lines.map((l) => l.orderId));
  const totalQty = lines.reduce((s, l) => s + factsQty(l.facts), 0);
  const hasLf = lines.every((l) => l.facts.kind === "lf");
  // UV-DTF stickers are sold per linear metre of film.
  const hasUvDtf =
    lines.length > 0 &&
    lines.every((l) => (l.facts.kind === "uv" || l.facts.kind === "notebook") && l.facts.data.transfer === true);
  // Sheet-material group: total whole sheets instead of metres.
  const sheetLines = hasLf ? lines.filter((l) => l.facts.kind === "lf" && l.facts.data.sheets) : [];
  if (hasLf && sheetLines.length === lines.length && lines.length > 0) {
    const first = lines[0]!.facts;
    const naive = lines.reduce((s, l) => s + (l.facts.kind === "lf" ? (l.facts.data.sheets?.count ?? 0) : 0), 0);
    const sheet = first.kind === "lf" ? first.data.sheets : undefined;
    const count = sheet ? pooledSheetsCount(lines, sheet, naive) : naive;
    const label = sheet ? lfSheetsCountRu(count, sheet) : `${count}`;
    return {
      lineCount: lines.length,
      orderCount: orderIds.size,
      totalQty,
      totalSheetsLabel: count < naive ? `${label} (по строкам ${naive})` : label,
    };
  }
  const totalLinearMeters = hasLf
    ? lines.reduce(
        (s, l) => s + (l.facts.kind === "lf" ? l.facts.data.linearMeters : 0),
        0,
      )
    : hasUvDtf
      ? lines.reduce((s, l) => s + (l.facts.kind === "uv" || l.facts.kind === "notebook" ? (l.facts.data.filmMeters ?? 0) : 0), 0)
      : undefined;
  return {
    lineCount: lines.length,
    orderCount: orderIds.size,
    totalQty,
    ...(totalLinearMeters !== undefined ? { totalLinearMeters } : {}),
  };
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Pure grouping function: flat list of enriched orders → grouped board tree.
 *
 * Groups each `OrderLine` by `productType → material/SKU key`, then sorts
 * groups by descending line count (most work visible first) and lines within
 * each group by prio → status → createdAt.
 */
export interface GroupLinesOptions {
  /** «Весь заказ»: describe lines made elsewhere too. The board itself never shows them. */
  everyPlace?: boolean;
  /** Current DTF film settings; defaults apply when omitted. */
  dtfFilm?: DtfFilmSpec;
}

export function groupLines(
  orders: RawOrder[],
  options: GroupLinesOptions = {},
): WorkshopBoardSection[] {
  // Map: section key → groupKey → { lines, firstFacts }
  const sectionMap = new Map<
    BoardSectionKey,
    Map<string, { label: string; lines: WorkshopBoardLine[]; firstFacts: LineFacts }>
  >();

  for (const order of orders) {
    // Resolve the list of lines to iterate
    const rawLines: RawOrderLine[] =
      order.orderLines && order.orderLines.length > 0
        ? order.orderLines.map((line) => ({
            ...line,
            files: order.files.filter((f) => f.orderLineId === line.id),
          }))
        : [
            // Legacy single-line order
            {
              id: "legacy",
              sortOrder: 0,
              productType: order.productType,
              mugProductSnapshot: order.mugProductSnapshot ?? null,
              notebookProductSnapshot: order.notebookProductSnapshot ?? null,
              penProductSnapshot: order.penProductSnapshot ?? null,
              largeFormatLineData: null,
              files: order.files,
            },
          ];

    const totalLines = rawLines.length;
    const labPhotos = rawLines.filter(isLabOutstanding).reduce((n, l) => n + l.files.reduce((k, f) => k + Math.max(0, f.copies), 0), 0);

    // «Товар со склада» goes along with the printed lines (like a set's box): a note on their
    // cards, no card of its own. Only an order with nothing to print gets a card for its goods.
    const goodsFollow = goodsFollowOthers(rawLines);
    const stockGoods = goodsFollow
      ? rawLines.flatMap((l) => {
          const facts = isStockItemProductType(l.productType) ? extractLineFacts(l) : null;
          return facts?.kind === "stock_goods" ? [{ names: facts.data.names, quantity: facts.data.quantity }] : [];
        })
      : [];

    rawLines.forEach((rawLine, idx) => {
      // Photos of the lab and studio lines are not the workshop's work: no cards, no layouts, no counts.
      if (!options.everyPlace && !isWorkshopLine(rawLine)) return;
      if (!options.everyPlace && goodsFollow && isStockItemProductType(rawLine.productType)) return;
      if (!isValidProductType(rawLine.productType)) return;
      const pt = rawLine.productType as ProductType;

      const facts = extractLineFacts(rawLine);
      if (!facts) return;

      const key = groupKey(facts);
      const label = groupLabel(facts);

      const sectionKey = boardSectionKey(pt, facts);
      if (!sectionMap.has(sectionKey)) {
        sectionMap.set(sectionKey, new Map());
      }
      const groupMap = sectionMap.get(sectionKey)!;

      if (!groupMap.has(key)) {
        groupMap.set(key, { label, lines: [], firstFacts: facts });
      }

      const boardLine: WorkshopBoardLine = {
        uid: `${order.id}::${rawLine.id}`,
        orderId: order.id,
        orderLineId: rawLine.id,
        lineThread: order.lineThreads?.[rawLine.id] ?? null,
        orderNumber: order.orderNumber,
        lineIndex: idx + 1,
        totalLines,
        ...(labPhotos > 0 ? { labPhotos } : {}),
        ...(stockGoods.length > 0 && !isStockItemProductType(pt) ? { stockGoods } : {}),
        phone: order.phone,
        clientName: order.clientName,
        status: order.status,
        lineStatus: rawLine.productionStatus ?? lineStatusForOrderStatus(order.status),
        layoutIssue:
          rawLine.productionStatus === "NEEDS_LAYOUT"
            ? {
                reason: rawLine.layoutIssueReason ?? null,
                note: rawLine.layoutIssueNote ?? null,
                since: rawLine.layoutIssueAt ?? null,
              }
            : null,
        layoutFixedAt: rawLine.layoutFixedAt ?? null,
        ownerReplacedAt: rawLine.ownerReplacedAt ?? null,
        ownerReplacedRole: rawLine.ownerReplacedRole ?? null,
        isPrio: order.isPrio,
        dealerEditedAt: order.dealerEditedAt ?? null,
        isDealerOrder: order.isDealerOrder === true,
        ...(order.dealerName ? { dealerName: order.dealerName } : {}),
        noPrice: order.noPrice === true,
        dealerUrgency: order.dealerUrgency ?? null,
        unreadCommentCount: order.unreadCommentCount,
        hasUnseenMention: order.hasUnseenMention === true,
        commentCount: order.commentCount,
        createdAt: order.createdAt,
        productType: pt,
        facts,
        files: rawLine.files,
        notes: order.notes,
        giftSet: giftSetBoardBadge(rawLine.setData, rawLine.giftSetFlags),
        createdByName: order.createdByName,
        sentToWorkshopByName: order.sentToWorkshopByName,
      };

      groupMap.get(key)!.lines.push(boardLine);
    });
  }

  const sections: WorkshopBoardSection[] = [];

  for (const [sectionKey, groupMap] of sectionMap.entries()) {
    const groups: WorkshopBoardGroup[] = [];

    for (const [key, { label, lines, firstFacts }] of groupMap.entries()) {
      const sorted = sortLines(lines);
      const aggregate = makeAggregate(sorted);

      let meta: WorkshopBoardGroup["meta"] = {};
      let resolvedLabel = label;
      if (firstFacts.kind === "lf") {
        const lf = buildLfGroupMeta(sorted);
        meta = lf.meta;
        if (lf.label) resolvedLabel = lf.label;
        if (firstFacts.data.sheets) {
          // Sheet card: never a roll width (the roll layout reads these).
          meta.lfSheet = true;
          meta.rollWidthMeters = null;
          meta.printableWidthMeters = null;
        }
        if (sorted.some((l) => l.facts.kind === "lf" && l.facts.data.contourCut)) {
          meta.lfContourCut = true;
        }
      } else if (firstFacts.kind === "mug") {
        meta.bodyColorHex = firstFacts.data.bodyColorHex;
        meta.handleColorHex = firstFacts.data.handleColorHex;
      } else if (firstFacts.kind === "notebook") {
        meta.coverColorHex = firstFacts.data.coverColorHex;
      } else if (firstFacts.kind === "pen") {
        meta.bodyColorHex = firstFacts.data.bodyColorHex;
        meta.clipColorHex = firstFacts.data.clipColorHex;
      } else if (firstFacts.kind === "dtf") {
        meta.dtfFilm = options.dtfFilm ?? DEFAULT_DTF_FILM;
      }

      groups.push({ key, label: resolvedLabel, aggregate, lines: sorted, meta });
    }

    // Sort groups: most lines first; tie-break by totalQty desc
    groups.sort((a, b) => {
      if (b.aggregate.lineCount !== a.aggregate.lineCount) {
        return b.aggregate.lineCount - a.aggregate.lineCount;
      }
      const aLm = a.aggregate.totalLinearMeters ?? a.aggregate.totalQty;
      const bLm = b.aggregate.totalLinearMeters ?? b.aggregate.totalQty;
      return bLm - aLm;
    });

    // Subcategories: groups split by the kind of item (each group has one kind:
    // its key is per SKU / variant). Only when something other than «other» is there.
    const bySub = new Map<BoardSubcategoryKey, WorkshopBoardGroup[]>();
    for (const g of groups) {
      const sub = boardSubcategoryKey(g.lines[0]!.facts);
      const list = bySub.get(sub) ?? [];
      list.push(g);
      bySub.set(sub, list);
    }
    const hasNamedSub = [...bySub.keys()].some((k) => k !== "other");
    const subcategories: WorkshopBoardSubcategory[] | undefined = hasNamedSub
      ? SUBCATEGORY_ORDER.filter((k) => bySub.has(k)).map((k) => {
          const subGroups = bySub.get(k)!;
          return { key: k, groups: subGroups, totals: makeAggregate(subGroups.flatMap((g) => g.lines)) };
        })
      : undefined;
    const orderedGroups = subcategories ? subcategories.flatMap((s) => s.groups) : groups;

    const allLines = orderedGroups.flatMap((g) => g.lines);
    const totals = makeAggregate(allLines);
    // UV-DTF block of the UV section: every UV-DTF line once (film metres for the one film layout).
    const uvDtfLines = allLines.filter((l) => isUvDtfFacts(l.facts));
    const uvDtf = uvDtfLines.length > 0 ? { totals: makeAggregate(uvDtfLines) } : undefined;

    sections.push({
      key: sectionKey,
      productType: sectionProductType(sectionKey),
      groups: orderedGroups,
      totals,
      ...(subcategories ? { subcategories } : {}),
      ...(uvDtf ? { uvDtf } : {}),
    });
  }

  // Sort sections in canonical order
  sections.sort((a, b) => sectionSortKey(a.key) - sectionSortKey(b.key));

  return sections;
}

/** Finishing of a sheet line in Russian (print shop product + lamination; flyer lamination; business-card lamination / corners), or null. */
export function sheetFinishingRu(data: {
  shopPrint?: { finishingRu?: string };
  shopFinishing?: { lamination?: string; roundedCorners?: boolean };
  flyerLamination?: { finish?: string };
}): string | null {
  if (data.shopPrint?.finishingRu) return data.shopPrint.finishingRu;
  const fl = data.flyerLamination?.finish;
  if (fl) return `ламинация ${fl === "matte" ? "мат" : "глянец"}`;
  const f = data.shopFinishing;
  if (!f) return null;
  const parts: string[] = [];
  if (f.lamination) parts.push(`ламинация ${f.lamination === "matte" ? "мат" : "глянец"}`);
  if (f.roundedCorners) parts.push("скруглённые углы");
  return parts.length ? parts.join(" · ") : null;
}

/**
 * Name + quantity of one order line as the staff see it on the board
 * («Кружка 330 мл белая» ×10), for the order history edit diff. `optionsKey`
 * changes when the line's print options change (size, zones, paper…);
 * null when the line cannot be read (legacy rows).
 */
export function lineHistorySummary(
  line: RawOrderLine,
): { name: string; qty: number; optionsKey: string; params: Partial<Record<LineParamKey, string>>; otherOptionsKey: string } | null {
  const facts = extractLineFacts(line);
  if (!facts) return null;
  let name: string;
  if (facts.kind === "paper") name = facts.data.label;
  else if (facts.kind === "dtf") {
    const garment = facts.data.garmentNames?.ru ?? facts.data.garmentName;
    name = garment ? `DTF · ${garment}` : DTF_GROUP_LABEL;
  } else name = groupLabel(facts);
  // The canvas edge has its own history sentence (`line_canvas_edge`).
  // «Раскладка» and «Лист» of a sheet line are production too (`line_workshop_layout`, `line_workshop_sheet`).
  const { quantity: _qty, canvasEdge: _edge, eyelets: _eyelets, noFold: _noFold, layoutMode: _layout, sheet, ...rest } = facts.data as unknown as { quantity?: number } & Record<string, unknown>;
  void _qty;
  void _edge;
  // Said by `extrasRu` already.
  void _eyelets;
  void _noFold;
  void _layout;
  // The sheet of cut cards and what follows from it: picked by the price or the workshop, not an option of the order.
  if (sheet && !(sheet as { whole?: true }).whole) {
    for (const k of ["sheetWidthCm", "sheetHeightCm", "cardsPerSheet", "sheetsUsed"]) delete rest[k];
  }
  // Postcards: the workshop's cut (and what follows from it) is production, with its own sentence (`line_workshop_cut`).
  if (rest.postcard && typeof rest.postcard === "object") {
    const { cut: _cut, purcell: _purcell, stepsRu: _steps, preview: _preview, ...pc } = rest.postcard as Record<string, unknown>;
    void _cut;
    void _purcell;
    void _steps;
    void _preview;
    if (pc.wholeSheet !== true) {
      delete pc.format;
      if (typeof pc.summaryRu === "string") pc.summaryRu = pc.summaryRu.replace(/ · A[34]\+$/, "");
    }
    // A pack has its own sentence (`line_pack`); its sides follow from it.
    if (pc.pack) {
      delete pc.pack;
      delete rest.sides;
    }
    rest.postcard = pc;
  }
  // DTF / UV facts carry file ids (replaced files show up as a file change instead).
  const optionsKey = JSON.stringify(rest, (k, v) => (k === "fileId" || k === "fileIds" ? undefined : v));
  return { name, qty: factsQty(facts), optionsKey, ...lineHistoryParams(facts, line) };
}

/**
 * Options of a line that read as words in the order history (sizes, finishing…)
 * and `otherOptionsKey` for the choices that do not (placement, white layers…).
 * What only follows from the quantity (sheets, metres, frames, eyelet counts) is
 * in neither. Values are the board's own texts: no raw keys, no prices.
 */
function lineHistoryParams(
  facts: LineFacts,
  line: RawOrderLine,
): { params: Partial<Record<LineParamKey, string>>; otherOptionsKey: string } {
  const num = (n: number) => String(Math.round(n * 100) / 100);
  const size = (w: number, h: number) => `${num(w)}×${num(h)}`;
  const params: Partial<Record<LineParamKey, string>> = {};
  const set = (key: LineParamKey, value: string | null | undefined) => {
    const v = value?.trim();
    if (v) params[key] = v;
  };
  let other: unknown = null;
  switch (facts.kind) {
    case "lf":
      set("size", size(facts.data.widthCm, facts.data.heightCm));
      set("finishing", facts.data.extrasRu?.replace(/ \(\d+ шт\.\)/g, "").replace(/, \d+ рам[а-я]+/g, ""));
      break;
    case "sheet_product": {
      const d = facts.data;
      const postcard = d.postcard ? parseBusinessCardLineData(line.businessCardLineData)?.postcard : null;
      if (d.sticker) set("sticker", d.sticker.summaryRu);
      else if (!d.postcard?.wholeSheet) set("size", size(d.cardTrimWidthCm, d.cardTrimHeightCm));
      set("finishing", [d.finishingRu, postcard ? postcardFinishingRu(postcard) : null].filter(Boolean).join(" · "));
      other = { purpose: postcard?.purpose ?? null, wholeSheet: d.postcard?.wholeSheet === true };
      break;
    }
    case "dtf": {
      const d = facts.data;
      set("garmentSizes", d.sizes.filter((s) => s.quantity > 0).map((s) => `${s.size} × ${s.quantity}`).join(", "));
      set("printSize", d.transfers.map((z) => size(z.widthCm, z.heightCm)).join(", "));
      set("itemColor", d.colorName);
      set("item", d.clientItemNote);
      other = {
        source: d.garmentSource,
        mode: d.clientMode,
        kind: d.clientItemKind,
        zones: d.transfers.map((z) => [z.placement, z.placementNote, z.noPress, z.unplaced]),
      };
      break;
    }
    case "uv": {
      const d = facts.data;
      set("printSize", d.zones.map((z) => size(z.widthCm, z.heightCm)).join(", "));
      set("item", d.clientItemDescription);
      if (d.clientItemWidthCm != null && d.clientItemHeightCm != null) set("size", size(d.clientItemWidthCm, d.clientItemHeightCm));
      other = {
        notes: d.clientItemNotes,
        zones: d.zones.map((z) => [z.placement, z.placementLabel, z.whiteLayers, z.varnish, z.primer]),
      };
      break;
    }
    case "sublimation": {
      const d = facts.data;
      if (d.source === "client") {
        set("size", d.sizeLabel?.replace(/ см$/, ""));
        set("item", d.itemName.replace(/^изделие клиента: /, ""));
      }
      other = { notes: d.clientItemNotes, component: d.componentName };
      break;
    }
    case "paper":
      if (facts.data.color === "color" || facts.data.color === "bw") set("colorMode", facts.data.color);
      break;
    case "custom":
    case "stock_goods":
      set("comment", facts.data.comment);
      break;
    // Mugs, notebooks, pens: the product name says it all.
    case "mug":
    case "notebook":
    case "pen":
      break;
  }
  return { params, otherOptionsKey: JSON.stringify(other) };
}
