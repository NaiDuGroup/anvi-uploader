"use client";

import { marginPercentOnCostBasis, sellOnCostBasis } from "@/lib/accounting/vatBasis";
import { notebookRowUvDtf } from "./notebookRowUvDtf";
import { shopPriceSignature, shopRowPrices } from "./shopEditPrices";
import { GIFT_SET_CATEGORY_CODE } from "@/lib/giftSet/giftSetCategory";
import {
  boxSizeFromSku,
  giftSetUnitPrice,
  isGiftSetBoxLineType,
  isLegacyReadySetLine,
  parseOrderLineSetData,
  readyZoneLineType,
  type GiftSetRole,
  type GiftSetTemplate,
  type GiftSetZone,
} from "@/lib/giftSet/giftSet";
import { readySetUvDescription, readyZoneExpectedPx } from "@/lib/giftSet/giftSetReadyLines";
import {
  giftSetBoxRows,
  giftSetGroupSlotIds,
  giftSetLineInput,
  withGiftSetBoxLines,
  giftSetReservedStock,
  giftSetSavedHeldMap,
  giftSetItemAlt,
  placeGiftSetRows,
  giftSetSwatchHex,
  giftSetRowFromLine,
  giftSetRowPlans,
  giftSetRowTotals,
  giftSetRowKeepsSet,
  giftSetPricedTemplate,
  giftSetSoldOutProblem,
  dissolveGiftSetAssigns,
  type GiftSetCatalogs,
  type GiftSetChoice,
  type GiftSetBoxRow,
  type GiftSetRowAssign,
} from "@/lib/giftSet/giftSetWizard";
import { GiftSetItemThumb } from "@/components/orders/GiftSetItemThumb";
import { procurementVariantIds } from "@/lib/giftSet/giftSetBoard";
import { readySetRowLine } from "./giftSetLines";
import { GiftSetDialog } from "@/app/admin/_components/GiftSetDialog";
import { PhotoPackDialog } from "@/app/admin/_components/PhotoPackDialog";
import { GiftSetPickerModal } from "@/app/admin/_components/GiftSetPickerModal";
import { GiftSetBadge } from "@/components/orders/GiftSetBadge";
import { GiftSetBlockFooter, GiftSetBlockHeader, GiftSetBlockItemRow } from "@/app/admin/_components/GiftSetOrderBlock";
import {
  giftSetCardPhoto,
  giftSetSameFileSources,
  giftSetUnitStock,
  withGiftSetManualPrice,
  withGiftSetQuantity,
  type GiftSetFileSource,
} from "@/lib/giftSet/giftSetCards";
import { AdminConfirmDialog } from "@/app/admin/_components/AdminConfirmDialog";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, Check, ChevronLeft, Copy, FileText, Flame, Link2, Loader2, Magnet, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WALK_IN_CROP_SKIN } from "@/components/photoCrop/cropSkin";
import { PhotoCropEditor } from "@/components/photoCrop/PhotoCropEditor";
import { PhotoRowNote } from "@/components/photoCrop/PhotoRowNote";
import { PhotoPrepareError, usePhotoRows, type PhotoRow } from "@/components/photoCrop/usePhotoRows";
import { FileDropzone } from "@/components/upload/FileDropzone";
import { isCroppablePicture } from "@/lib/photoCrop/staffPhotos";
import { BulkPaperSize, type PaperSizeFields } from "./BulkPaperSize";
import { WizardPhotoStep } from "./WizardPhotoStep";
import { NavLinkButton } from "@/components/ui/NavLinkButton";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { useOrdersStore } from "@/stores/useOrdersStore";
import type { SizeValidationResult } from "@/lib/imageDimensions";
import { getImageDimensions, layoutTarget, validateLayoutSize, type LayoutTarget } from "@/lib/imageDimensions";
import { layoutLowDpiNote, layoutSizeProblemText, layoutTargetText } from "@/lib/files/layoutSizeText";
import type {
  AdminOrderLineInput,
  AdminOrderUpdateLineInput,
  MugLayoutData,
  NotebookLayoutData,
  PenLayoutData,
  ProductType,
} from "@/lib/validations";
import {
  AdminCustomerForm,
  EMPTY_CUSTOMER_VALUE,
  parseAdminCopiesInput,
  type CustomerFormValue,
} from "@/app/admin/_components/orderForms";
import { PriceApartHint } from "@/app/admin/_components/orderForms/PriceApartHint";
import { resolveR2Key, uploadFile, uploadOncePerFile, type UploadResult } from "@/app/admin/_components/orderForms/uploadHelpers";
import { WizardLibraryPickButton, WizardReuseInfo, WizardMissingFileNote, WizardExpiredPhotosNote } from "@/app/admin/_components/library/WizardLibraryParts";
import { LibraryPickerDialog } from "@/app/admin/_components/library/LibraryPickerDialog";
import type { LibraryItem } from "@/app/admin/_components/library/libraryClient";
import {
  loadRepeatOrderFiles,
  reuseFromLibraryItem,
  type WizardReusedFile,
} from "@/app/admin/_components/library/wizardReuse";
import { buildDesignFileName } from "@/lib/design/fileName";
import { withoutMissingLayoutPhotos } from "./repeatOrder";
import type { DesignListItemJson } from "@/lib/design/designJson";
import type { MugProductOption } from "@/app/mug/_components/MugProductPicker";
import { mugUnitPriceMdl } from "@/lib/mug/mugUnitPrice";
import type { NotebookProductOption } from "@/app/notebook/_components/NotebookProductPicker";
import type { PenProductOption } from "@/app/pen/_components/PenProductPicker";
import { penLineTotalMdl } from "@/lib/pen/penLineTotal";
import { cn } from "@/lib/utils";
import { getProductTypeConfig } from "@/lib/productTypes";
import { localizedDtfName } from "@/lib/dtf/stockGarments";
import { adminTableOutlineIconButtonClass } from "@/app/admin/_components/AdminTableIconActions";
import {
  type CatalogSkuPickModalKind,
} from "@/app/admin/_components/CatalogSkuPickModal";
import {
  AdminPaperRowFields,
  withPhotoColor,
  type SlotPaperPrint,
} from "@/app/admin/_components/AdminPaperRowFields";
import { getPdfPageCount } from "@/app/admin/_lib/pdfPageCount";
import { orderSendFailure, orderSendText, sendOrder } from "@/lib/orderSubmit/sendOrder";
import { useSubmitIds } from "@/hooks/useSubmitIds";
import { pickedFileId } from "@/lib/orderSubmit/submitIds";
import { MenuSelect } from "@/components/ui/MenuSelect";
import {
  magnetPaperPrint,
  paperPrintFromStoredFile,
  photoPackLineIds,
  lfHydratedRowCopies,
  lfPackLineIds,
  wizardLineZoneIds,
  wizardRowFilesForLine,
} from "./adminOrderWizardHydrate";
import {
  canRemoveFileZone,
  rowZoneId,
  zoneFileName,
  zoneFileSpecs,
  zoneFilesNeedUpload,
  zoneFileHasArtwork,
  zoneFileTagFor,
  reconcileZoneFiles,
  type WizardZoneFile,
  type WizardZoneFiles,
} from "./zoneFiles";
import {
  wizardLineKey,
  minimalUploadReadyMugLayout,
  minimalUploadReadyNotebookLayout,
  applyMinimalLayoutJsonWhenNewUpload,
} from "./adminWizardLayoutPrepare";
import {
  convertPickedDesignerItem,
  designerCreateLine,
  designerProductForVariant,
  designerRowVariantId,
  designerUpdateLineFields,
  emptyWizardSublimationDraft,
  emptyWizardUvDraft,
  pickPrintMethodItem,
  type DesignerLineCatalogs,
} from "./designerLines";
import {
  buildStockMenuEntries,
  bulkPickTargetIds,
  rowMenuState,
  stockCategoryName,
  stockEntryLineId,
  stockEntryMethodKey,
  stockMenuCategories,
  UV_DTF_METHOD_LABEL,
  PHOTO_MAGNET_SERVICE,
  UV_DTF_STICKERS_SERVICE,
  type BulkMenuPick,
  type RowMenuState,
  type StockMenuEntry,
  type StockMethod,
} from "./stockMenu";
import { StockItemPickerModal } from "@/app/admin/_components/uv/StockItemPickerModal";
import type { ProductMenuClientService, ProductMenuCurrent, ProductMenuStockCategory } from "@/app/admin/_components/ProductTypeMenu";
import {
  adminLineProductTypes,
  adminProductMenuValue,
  isDesignerProductType,
  printMethodForDesignerProduct,
} from "@/lib/printMethods/designerProducts";
import { DesignerLineMethodHeader } from "@/app/admin/_components/printMethods/DesignerLineMethodHeader";
import {
  computeLargeFormatLinePricing,
  roundMoneyMdl,
} from "@/lib/largeFormat/largeFormatLinePricing";
import {
  hasLfLineExtras,
  lfExtrasDirectCostMdl,
  lfLineExtrasInputRu,
  lfLineTotalWithExtrasMdl,
  lfWizardLineTotalBreakdownMdl,
  type LfLineExtrasInput,
} from "@/lib/largeFormat/lfLineExtras";
import {
  computeLfRollOrderEconomics,
  effectiveLfMaterialCostPerLinearMeterMdl,
  lfRollEconomicsWithRevenueMargin,
} from "@/lib/largeFormat/lfRollOrderEconomics";
import {
  computeLfInkSellPriceMdl,
  lfInkMarkupMultiplierUsed,
  mergeLfPricingWithInkSell,
  type LfMaterialPricingResult,
} from "@/lib/largeFormat/lfInkSellPricing";
import {
  applyGroupMinimumSellTotal,
  applyLfMinimumLineSellTotalMdl,
} from "@/lib/largeFormat/lfMinimumLineSell";
import {
  applyLfSizePresetOverride,
  findMatchingLfSizePreset,
  lfLineMayMatchSizePreset,
  lfSizePresetIdForPricing,
  lfSizePresetsApplyTo,
} from "@/lib/largeFormat/lfPresetPricing";
import type { LfRollOrderEconomicsResult } from "@/lib/largeFormat/lfRollOrderEconomics";
import {
  LF_ROLL_PACK_MAX_QUANTITY,
  resolveEffectivePrintableWidthMeters,
} from "@/lib/largeFormat/largeFormatRollConstants";
import {
  computeLargeFormatRollLayout,
  type LargeFormatRollPackLayout,
} from "@/lib/largeFormat/largeFormatRollPack";
import { resolveGalleryWrapCm } from "@/lib/largeFormat/lfLayoutBorder";
import {
  packGroupTiles,
  GROUP_TILE_PACK_DEFAULT_GAP_CM,
  type GroupTilePackTile,
} from "@/lib/largeFormat/groupTilePack";
import type { AdminLargeFormatMaterialJson } from "@/lib/largeFormat/toAdminLargeFormatMaterialJson";
import type { WizardBootstrapData } from "@/lib/wizardBootstrap";
import { DtfLineEditor } from "@/app/admin/_components/dtf/DtfLineEditor";
import { ZoneFileField, type ZoneFileCandidate } from "@/app/admin/_components/ZoneFileField";
import { ProductTypeMenu } from "@/app/admin/_components/ProductTypeMenu";
import type { DtfCatalogJson } from "@/lib/dtf/dtfDto";
import type { DtfLineInput } from "@/lib/dtf/dtfLineInput";
import { dtfZoneFilePaperType, dtfZoneIdFromPaperType } from "@/lib/dtf/dtfConstants";
import { ArtworkSizeCheckLine } from "@/components/ArtworkSizeCheckLine";
import { PickedFileNotice } from "@/components/printClean/PickedFileNotice";
import {
  artworkErrorText,
  artworkProblem,
  ArtworkSizeError,
  artworkProblemOf,
  artworkProblemText,
  ruleSizeForFile,
  sublimationDraftArtworkRule,
  uvDraftArtworkRule,
  wholeSheetArtworkRule,
  type ArtworkProblem,
  type LineArtworkRule,
} from "@/lib/files/lineArtwork";
import { readLocalFileMetaCached } from "@/lib/files/useLocalFileMeta";
import { pickedPrintMethod, type PickedPrintMethod } from "@/lib/printClean/uploadCheck";
import { AdminMagnetRowFields } from "@/app/admin/_components/AdminMagnetRowFields";
import { isMagnetCopies, isWalkInPrintRecord, orderedPhotosOfFiles, photoMagnetsOfFiles, type PhotoMagnet } from "@/lib/shop/photoLineRecord";
import { isAtListPrice, listUnitPrice, recordOfFile } from "@/lib/walkIn/listPrice";
import { choiceLinesOfNotes, repeatedPrints, repeatsAsOneRow, type RepeatedPrint } from "@/lib/walkIn/repeatPrint";
import { listedPhotoSize, walkInFileKind } from "@/lib/walkIn/printPrice";
import {
  magnetUnitPrice,
  photoPaperType,
  photoSizeText,
  SHOP_MAGNET_DEFAULT_FINISH,
  SHOP_PHOTO_DEFAULT_SIZE,
  SHOP_PRINT_MAX_COPIES,
  shopPhotoSize,
} from "@/lib/storefront/printPrices";
import { paperPrintSizeCm, sizeFromStrings, type PrintSizeCm } from "@/lib/files/declaredPrintSize";
import {
  dtfDraftFromLineData,
  dtfDraftLayoutRuns,
  dtfDraftToInput,
  dtfDraftTotalPieces,
  emptyDtfDraft,
  newDtfLayoutKey,
  quoteDtfDraft,
  withDtfGarment,
  type DtfDraft,
  type DtfQuote,
} from "@/lib/dtf/dtfDraft";
import { isDtfErrorCode, type DtfErrorCode } from "@/lib/dtf/dtfErrors";
import { parseDtfLineData } from "@/lib/dtf/parseDtfLineData";
import { UvLineEditor, UvProfitPanel } from "@/app/admin/_components/uv/UvLineEditor";
import { buildUvLineData } from "@/lib/uv/buildUvLineData";
import type { UvLineData } from "@/lib/uv/types";
import type { UvCatalogJson, UvStockItemJson } from "@/lib/uv/dto";
import type { UvLineInput } from "@/lib/uv/uvLineInput";
import { uvZoneFilePaperType, uvZoneIdFromPaperType } from "@/lib/uv/uvConstants";
import {
  emptyUvStickersDraft,
  quoteUvDraft,
  uvConfirmItemText,
  uvDraftFromLineData,
  uvDraftItemSize,
  uvDraftQuantity,
  uvDraftToInput,
  withUvItem,
  type UvDraft,
  type UvQuote,
} from "@/lib/uv/uvDraft";
import { isUvErrorCode, type UvErrorCode } from "@/lib/uv/uvErrors";
import { parseUvLineData } from "@/lib/uv/parseUvLineData";
import { PillowArtworkNotes, PillowMaxNote } from "@/app/admin/_components/sublimation/PillowArtworkNotes";
import { PuzzleArtworkNotes } from "@/app/admin/_components/sublimation/PuzzleArtworkNotes";
import { puzzleShapeOfSku } from "@/lib/puzzle/puzzleShapeOfSku";
import { puzzleSizesText } from "@/lib/puzzle/puzzleText";
import { exactFlatSheetKind } from "@/lib/sublimation/flatSheet";
import { sublimationItemDisplayName } from "@/lib/sublimation/stockItems";
import { SublimationLineEditor } from "@/app/admin/_components/sublimation/SublimationLineEditor";
import type { SublimationCatalogJson } from "@/lib/sublimation/dto";
import type { SublimationLineInput } from "@/lib/sublimation/sublimationLineInput";
import { PILLOWS_CATEGORY_CODE, SUBLIMATION_FILE_PAPER_TYPE, sublimationSideFilePaperType } from "@/lib/sublimation/sublimationConstants";
import { NOTEBOOK_LAYOUT_PAPER_TYPE, NOTEBOOK_SIDES, notebookSideFilePaperType, notebookSideFromPaperType } from "@/lib/notebook/notebookSides";
import { notebookOffersSecondSide, notebookSecondSideUnitMdl, withNotebookSecondSide } from "@/lib/notebook/notebookSecondSide";
import {
  quoteSublimationDraft,
  sublimationDraftFromLineData,
  sublimationDraftQuantity,
  sublimationDraftSides,
  sublimationDraftToInput,
  withSublimationSource,
  type SublimationDraft,
  type SublimationQuote,
} from "@/lib/sublimation/sublimationDraft";
import { isSublimationErrorCode, type SublimationErrorCode } from "@/lib/sublimation/sublimationErrors";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import {
  formatAmountMdl,
  parseAmountMdl,
  round2,
  sanitizeMoneyInput,
} from "@/lib/money";
import type { LargeFormatCustomerType } from "@/lib/largeFormat/types";
import { parseLargeFormatLineData } from "@/lib/largeFormat/parseLargeFormatLineData";
import { LfRollPackPreview } from "@/app/admin/_components/LfRollPackPreview";
import { lfPieceFitsAcrossPrintableWidthCm } from "@/lib/largeFormat/lfPieceFitsPrintableWidthCm";
import {
  computeLfSheetLine,
  lfSheetItemFits,
  lfSheetLayoutAsRollPreview,
  lfSheetPrintableCm,
  lfSheetLineUnpriced,
  lfSheetsCountRu,
  lfSheetSizeCmLabel,
  type LfSheetLayoutPersisted,
} from "@/lib/largeFormat/lfSheet";
import { isSuperAdmin } from "@/lib/roles";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { PageSkeleton } from "@/app/admin/_components/PageSkeleton";
import {
  parseSelectionValue,
  lfSelectionMaterialFields,
  resolveFamilyPreviewMaterial,
  groupMaterialsForUi,
  selectionValueFromMaterialOrFamily,
  type MaterialOrFamily,
} from "@/lib/largeFormat/lfMaterialFamilyUi";
import { isLfCanvasMaterial, type LfCanvasEdge } from "@/lib/largeFormat/canvasEdge";
import { whiteEdgeReminder } from "@/lib/orderTypeHint/whiteEdgeHint";
import { CanvasEdgeField } from "@/components/orders/CanvasEdgeChoice";
import { BannerFinishingField } from "@/components/orders/BannerFinishingField";
import { LF_EYELET_COUNT_MAX } from "@/lib/largeFormat/lfFinishing";
import {
  isLfBannerMaterial,
  lfExtrasUpdateFields,
  lfFinishingAfterMaterial,
  lfFinishingRowFromStored,
  lfFinishingRowProblem,
  lfFinishingRowText,
  type LfEyeletsPick,
} from "@/lib/largeFormat/lfFinishingWizard";
import { lfMaterialFamilyKey } from "@/lib/largeFormat/lfMaterialFamily";
import {
  LF_CUT_FRAME_DEFAULT_LENGTH_MM,
  LF_CUT_FRAME_WIDTH_MM,
  type LfContourCutInput,
} from "@/lib/largeFormat/lfContourCutTypes";
import {
  LF_CONTOUR_CUT_MIN_SIDE_MM,
  lfContourCutMaxPieceMm,
  quoteLfContourCut,
  storedLfContourCutInput,
  type LfContourCutQuote,
  type LfContourCutSettings,
  LF_CUT_LINES_STARTED_CODE,
} from "@/lib/largeFormat/lfContourCut";
import { ORDER_FILES_CHANGED_CODE, type OrderChangedBody } from "@/lib/orderEditCodes";
import { lfContourCutLabel, lfContourCutPieceMessage, lfRollPickQuantity, lfSelectionAllowsContourCut } from "./lfContourCutWizard";
import { LfBulkSlotNote, LfContourCutFields } from "./LfContourCutFields";
import { allocatePooledPricingsByStandalone } from "@/lib/largeFormat/lfPooledAllocation";
import { resolveDealerUrgencyOffer } from "@/lib/dealerUrgency";
import {
  allocateLineTotalByQuantity,
  lfCutGroupLineId,
  lfCutGroupQuantity,
  lfCutMergeGroups,
  lfCutRowCopies,
  lfCutSourceLine,
  type LfCutSourceLine,
} from "./lfCutMergeRows";
import {
  expandLfBulkSelection,
  LF_BULK_INPUT_ACCEPT,
  lfBulkErrorText,
  STICKER_BULK_INPUT_ACCEPT,
  runUploadPool,
} from "./lfBulkFiles";
import type { AdminSheetPaperJson } from "@/lib/businessCard/toAdminSheetPaperJson";
import type { BusinessCardLineData } from "@/lib/businessCard/types";
import {
  BUSINESS_CARD_BACK_PAPER_TYPE,
  BUSINESS_CARD_DEFAULT_PRESET_ID,
  BUSINESS_CARD_FRONT_PAPER_TYPE,
  refitQuantityToWholeSheets,
  snapQuantityToWholeSheets,
  type BusinessCardSides,
} from "@/lib/businessCard/businessCardConstants";
import {
  findSheetProductPreset,
  isSheetProductPresetFor,
  isSheetProductType,
  sheetFootprintFromTrim,
  sheetProductConfig,
  type SheetProductPresetId,
} from "@/lib/sheetProduct/sheetProductConfig";
import {
  computeBusinessCardSheetLayout,
  sheetsForQuantity,
  type BusinessCardSheetLayout,
} from "@/lib/businessCard/businessCardSheetLayout";
import { isBusinessCardPackRun } from "@/lib/businessCard/businessCardLinePricing";
import { defaultSheetPaperId, sheetPaperAfterTypeChange, sheetPaperGsm } from "@/lib/businessCard/defaultSheetPaper";
import {
  priceSheetRun,
  sheetLinePricingOf,
  sheetPriceException,
  SHEET_FORMAT_SPECS,
  type SheetFormat,
  type SheetLinePricing,
  type SheetPriceException,
} from "@/lib/sheetProduct/sheetPrice";
import { effectiveSheetLine } from "@/lib/sheetProduct/workshopSheet";
import { SHOP_BC_PACKS } from "@/lib/storefront/businessCards";
import {
  STICKER_SHEET_DEFAULTS,
  buildStickerSheetLineData,
  computeStickerMixedLayout,
  computeStickerSheetLayout,
  isStickerSheetPaper,
  stickerPackIsMixed,
  stickerPackSizes,
  stickerPackSizesKey,
  stickerLineBySheets,
  stickerPerSheetOf,
  stickerSheetsFromCopies,
  type StickerMixedLayout,
  stickerCutModeOf,
  stickerLineKaymaMm,
  sheetLinePaperSheets,
  stickerRoundSheets,
  stickerSheetsForQuantity,
  type StickerCutMode,
  type StickerSheetSettings,
} from "@/lib/stickerSheet/stickerSheet";
import {
  defaultStickerDraft,
  stickerCopiesStrFromLineData,
  stickerDraftFromLineData,
  stickerDraftLineInput,
  stickerDraftLineQuantityMode,
  stickerDraftPieces,
  stickerDraftSizeMm,
  type StickerDraft,
} from "@/lib/stickerSheet/stickerSheetDraft";
import { StickerSheetRowFields, type StickerPooledRowFiles } from "@/app/admin/_components/StickerSheetRowFields";
import { STICKER_POOLED_MAX_FILES } from "@/lib/stickerSheet/stickerSheetFiles";
import {
  pooledCopiesFromPaths,
  pooledCopiesFromSheets,
  pooledPathTail,
  pooledSheetsFromPaths,
  pooledSheetsFromStored,
  pooledSizeFromPaths,
  pooledSizesFromPaths,
  pooledSizesFromStored,
  samePooledDesigns,
  samePooledSize,
  withPooledCopies,
  withPooledSize,
  type PooledSize,
} from "./stickerPooledRow";
import { LineNameHints } from "@/app/admin/_components/LineNameHints";
import { PostcardPackEditor, type PostcardPackQuote } from "@/app/admin/_components/postcardPack/PostcardPackEditor";
import {
  cardPackData,
  cardPackFromStored,
  cardPackMostlyUnused,
  cardPackPieces,
  cardPackSides,
  cardPackUploads,
  setCardPackAssembly,
  type CardPackDraft,
  type CardPackFile,
} from "@/lib/postcard/postcardPackDraft";
import { checkCardPackFiles } from "@/lib/postcard/postcardPackCheck";
import { postcardPackCounts } from "@/lib/postcard/postcardPackFiles";
import { usePackFileFacts } from "@/app/admin/_components/postcardPack/packThumbs";
import {
  planPostcardPack,
  POSTCARD_PACK_MAX_CARDS,
  postcardAssemblyFacts,
  postcardPackGroups,
  postcardPackSheetCount,
  type PostcardPackAssembly,
} from "@/lib/postcard/postcardPack";
import {
  CARD_PACK_INPUT_ACCEPT,
  cardPackLineInput,
  cardPackRowSettings,
  fetchArchive,
  packRowLineId,
  readCardPack,
  rowArchiveName,
  rowPdfName,
  sameLineFields,
  storedLineRun,
  type CardPackRead,
  type CardPackReadError,
} from "./cardPackRow";
import {
  normalizeHintText,
  parseHintPrefill,
  suggestLineTypes,
  THERMOS_CATEGORY_CODE,
  type TypeHintInput,
  type TypeHintTarget,
} from "@/lib/orderTypeHint/orderTypeHint";
import { namedPaperFormat, namedQuantity, type NamedPaperFormat } from "@/lib/orderTypeHint/nameQuantity";
import { carriedQuantity, withCarriedDraftQuantity, withRowQuantity } from "./rowQuantity";
import {
  FlyerLaminationField,
  PostcardFinishingFields,
  PostcardPurposeFields,
} from "@/app/admin/_components/PostcardRowFields";
import { isRegularSheetPaper } from "@/lib/businessCard/a3NativePaper";
import {
  POSTCARD_DEFAULTS,
  POSTCARD_FOLDED_PRESET_ID,
  POSTCARD_PURPOSE_DEFAULT_PRESET,
  POSTCARD_SHEET_FORMAT_SPECS,
  buildPostcardLineData,
  computePostcardLayout,
  pricePostcardRun,
  postcardSpiralKey,
  postcardSpiralMdl,
  quotePostcardPack,
  type PostcardLamination,
  type PostcardSettings,
  type PostcardSheetFormat,
} from "@/lib/postcard/postcard";
import {
  defaultPostcardDraft,
  postcardDraftFromLineData,
  postcardPricingKey,
  type PostcardDraft,
} from "@/lib/postcard/postcardDraft";
import {
  businessCardTrimSize,
  parseBusinessCardLineData,
} from "@/lib/businessCard/parseBusinessCardLineData";
import {
  storedManualSheetLineTotalMdl,
  withoutManualSheetLinePrice,
} from "@/lib/businessCard/manualSheetLinePrice";
import {
  isManualTotalSnapshotType,
  isManualUnitPriceType,
  storedManualLineTotalMdl,
  storedManualUnitPriceMdl,
} from "@/lib/orderLines/manualLinePrice";
import {
  CUSTOM_ITEM_COMMENT_MAX,
  CUSTOM_ITEM_NAME_MAX,
  CUSTOM_ITEM_PRODUCT_TYPE,
  parseCustomItemLineData,
  prefillCustomItem,
} from "@/lib/customItem";
import { customItemPrefills } from "./customItemPrefill";
import { isStockItemProductType, publicStockItemLineData, STOCK_ITEM_MAX_QUANTITY, STOCK_ITEM_PRODUCT_TYPE, stockItemDisplayName } from "@/lib/stockItem/stockItem";
import type { StockGoodsJson } from "@/lib/stockItem/stockItemCatalog";
import { PRODUCT_TYPE_ICONS } from "@/lib/productTypeIcons";
import { StockGoodsRowFields } from "./StockGoodsRowFields";
import { savedGoodsHeld, stockGoodsLeft, stockGoodsLineInput, stockGoodsUnitPriceMdl, type StockGoodsDraft } from "./stockGoodsRow";
import { editPriceStep, lineSumApartFromPrice, newOrderPriceField, type EditPriceState } from "./editPriceFill";
import { orderChangedSaveError, OrderChangedSaveError, restoreGoneFiles, type LoadedOrderFile } from "./orderChangedSave";
import { OrderChangedDialog } from "./OrderChangedDialog";
import { paperRowHint } from "./paperRowHint";
import {
  AdminBusinessCardRowFields,
  type BusinessCardArtworkVerdict,
} from "@/app/admin/_components/AdminBusinessCardRowFields";
import {
  checkBusinessCardArtwork,
  type BusinessCardSizeCm,
} from "@/lib/businessCard/businessCardArtworkCheck";
import {
  readBusinessCardArtworkSizeCm,
  readStoredBusinessCardArtworkSizeCm,
} from "@/app/admin/_lib/businessCardArtworkSize";
import { storedFileDownloadUrl } from "@/lib/files/storedFileDownloadUrl";
import { hasStaffGoodsLine } from "@/lib/orderPriceGuard";
import { CABINET_FILE_META_ENDPOINT } from "@/lib/files/useFileMeta";

function lfAdminSkuResolvedMaterialId(
  lfMaterialId: string | null,
  items: AdminLargeFormatMaterialJson[],
): string {
  return lfMaterialId && items.some((m) => m.id === lfMaterialId)
    ? lfMaterialId
    : items[0]!.id;
}

/**
 * Concrete roll for layout preview / validation / catalog price when the
 * slot may be a family selection. Uses pickBillingRoll (min-sufficient)
 * once dimensions are known — never sticks on the narrowest representative.
 */
function lfAdminPreviewMaterial(
  a: Pick<
    SlotAssign,
    | "lfSelectionValue"
    | "lfMaterialId"
    | "lfPrintWidthCmStr"
    | "lfPrintHeightCmStr"
    | "copiesStr"
    | "lfCustomerType"
  > & { lfContourCut?: LfContourCutInput | null },
  items: AdminLargeFormatMaterialJson[],
): AdminLargeFormatMaterialJson | null {
  if (items.length === 0) return null;
  const w = parseFloat(a.lfPrintWidthCmStr.replace(",", "."));
  const h = parseFloat(a.lfPrintHeightCmStr.replace(",", "."));
  // Cut lines: the roll is picked for one piece (frames are printed across it), as on the server.
  const q = lfRollPickQuantity(a.lfContourCut, parseAdminCopiesInput(a.copiesStr));
  const selectionValue =
    a.lfSelectionValue ??
    (a.lfMaterialId ? `material:${a.lfMaterialId}` : null);

  const resolved = resolveFamilyPreviewMaterial({
    selectionValue,
    materials: items,
    printWidthCm: Number.isFinite(w) && w > 0 ? w : null,
    printHeightCm: Number.isFinite(h) && h > 0 ? h : null,
    quantity: q,
    customerType: a.lfCustomerType,
  });
  if (resolved) return resolved;

  // Family selected but nothing fits yet — keep a representative so the
  // dropdown still shows; validation below treats fitsCross as false.
  const sel = parseSelectionValue(selectionValue);
  if (sel.type === "family" && sel.id) {
    const fallback = resolveFamilyPreviewMaterial({
      selectionValue,
      materials: items,
      printWidthCm: null,
      printHeightCm: null,
      quantity: 1,
      customerType: a.lfCustomerType,
    });
    if (fallback) return fallback;
  }

  const fallbackId = lfAdminSkuResolvedMaterialId(a.lfMaterialId, items);
  return items.find((m) => m.id === fallbackId) ?? items[0] ?? null;
}

/** Printable strip width across the roll (cm) for SKU pricing / validation. */
function lfSkuPrintableWidthCm(mat: AdminLargeFormatMaterialJson): number {
  return (
    resolveEffectivePrintableWidthMeters({
      printableWidthMeters: mat.printableWidthMeters,
      rollWidthMeters: mat.rollWidthMeters,
    }) * 100
  );
}

/** True when width/height are valid numerically but neither side fits printable width across the roll (rotation assumed). */
function lfSkuDimsExceedPrintable(
  mat: AdminLargeFormatMaterialJson,
  wStr: string,
  hStr: string,
): boolean {
  const w = parseFloat(wStr.replace(",", "."));
  const h = parseFloat(hStr.replace(",", "."));
  if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) return false;
  return !lfMatFitsPiece(mat, w, h);
}

/** A w×h piece fits the material: across the roll's printable width, or on the sheet (either way round). */
function lfMatFitsPiece(mat: AdminLargeFormatMaterialJson, w: number, h: number): boolean {
  if (mat.materialForm === "sheet") return mat.sheet != null && lfSheetItemFits(w, h, mat.sheet);
  return lfPieceFitsAcrossPrintableWidthCm(w, h, lfSkuPrintableWidthCm(mat));
}

/** `crop`: only when a photo has to be framed for its paper (`usePhotoRows`). */
type WizardStep = "files" | "crop" | "confirm";

/**
 * Client-side cap on wizard slots. Keep in sync with the server-side
 * `MAX_ORDER_LINES` in `adminOrderCreateHelpers.ts` — every file becomes its
 * own order line, so this is effectively the max positions per order.
 */
const MAX_WIZARD_SLOTS = 50;

const WIZARD_PRODUCT_TYPES: readonly ProductType[] = [
  "paper_print",
  "mug",
  "notebook",
  "pen",
  "large_format_print",
  "business_card",
  "flyer",
  "postcard",
  "sticker_sheet",
  "dtf_apparel",
  "uv_print",
  "sublimation_print",
  CUSTOM_ITEM_PRODUCT_TYPE,
  // «Товар со склада» has its own tile in the stock group (staff only, `goodsPicker`).
];

/**
 * Product menu of a line and of «Тип для выбранных»: pen / notebook / mug are
 * picked as items inside «UV-печать» / «Сублимация» (stage E), not as products.
 */
const ADMIN_LINE_PRODUCT_TYPES: readonly ProductType[] = adminLineProductTypes(WIZARD_PRODUCT_TYPES);

/** Product types that pick a SKU from a catalog; others have no SKU modal. */
const CATALOG_SKU_KIND_BY_PRODUCT: Partial<
  Record<ProductType, CatalogSkuPickModalKind>
> = {
  mug: "mug",
  notebook: "notebook",
  pen: "pen",
};

const StockGoodsIcon = PRODUCT_TYPE_ICONS.stock_item;
const NO_STOCK_GOODS: readonly StockGoodsJson[] = [];

interface NewOrderPageClientProps {
  /** Logged-in staff role (from server session) — drives LF pricing detail level. */
  staffRole: string;
  /**
   * «dealer»: the dealer cabinet's copy of the wizard. No client picker, no
   * manual prices, no costs or margins; the order is sent to
   * `POST /api/cabinet/orders`, which prices every line at the dealer tier.
   */
  audience?: "staff" | "dealer";
  initialProduct: string | null;
  initialMode: string | null;
  fromInvoiceLineItemId?: string | null;
  initialClientId?: string | null;
  /** Comma-separated Design Studio ids from `?designs=` (RSC fallback). */
  initialDesigns?: string | null;
  /** When set, wizard hydrates from GET /api/admin/orders/:id and PATCHes on save. */
  editOrderId?: string | null;
  /**
   * «Повторить заказ»: prefill a NEW order from this order (same client and
   * lines). Files come from the library or storage when still there; the
   * others are flagged «файл нужно загрузить заново».
   */
  repeatOrderId?: string | null;
  /**
   * Server-side bundle of catalog + economics data resolved by
   * {@link loadWizardBootstrap} during RSC render. Replaces the four
   * `useEffect` fetches we used to issue on mount, eliminating the
   * RSC → mount → fetch waterfall on `/admin/orders/new`.
   */
  bootstrap: WizardBootstrapData;
}

/** One table row: new upload and/or persisted server file + optional originating line id. */
export interface AdminWizardSlot {
  id: string;
  file?: File;
  existingFile?: {
    id: string;
    fileName: string;
    copies: number;
    color: string;
    paperType: string | null;
    pageCount: number | null;
    /** Storage key of the stored file (staff edit), when the order payload has it: «Тот же файл» in a set reuses it. */
    fileUrl?: string;
  };
  /** Present when loaded from `order_lines`; groups rows on PATCH. */
  sourceOrderLineId: string | null;
  /** Edit: that line as loaded (cut? started?), for «Резка по контуру» merging (`lfCutMergeRows.ts`). */
  sourceLine?: LfCutSourceLine;
  /** New order only: artwork sent as a link (Google Drive, …) instead of a file. */
  linkUrl?: string;
  /**
   * Already stored artwork reused as is (no upload, no copy): «Из библиотеки»
   * (`library/…`) or a file of the repeated order still in storage.
   */
  reuse?: WizardReusedFile;
  /** «Повторить заказ»: the original file is gone — shown until a file is attached. */
  missingFileName?: string;
  /** «Повторить заказ»: layout photos dropped because they are gone from storage. */
  expiredPhotoCount?: number;
  /**
   * Large-format «Пакет файлов»: every artwork of the row (new uploads),
   * printed once each on ONE order line. `file` is the first of them (size
   * prefill, preview). The row counts as one of the {@link MAX_WIZARD_SLOTS}.
   */
  bulkFiles?: File[];
  /** Edit: stored files of a «Пакет файлов» line (`existingFile` = the first). */
  bulkExisting?: { id: string; fileName: string; copies?: number }[];
  /** «Повторить заказ»: stored files of a «Пакет файлов» line still in storage (`reuse` = the first). */
  bulkReuse?: WizardReusedFile[];
  /** «Повторить заказ»: files of the «Пакет файлов» line that are gone from storage. */
  bulkMissingCount?: number;
  /**
   * Sticker «Пакет файлов»: copies of each file (parallel to the bulk list;
   * absent / short = 1). Large format ignores them (one print per file, see
   * `lfPackCopies`).
   */
  bulkCopies?: number[];
  /**
   * Large-format pack of a stored «Резка по контуру» line that has other copies
   * than 1 (parallel to the bulk list): the line keeps every piece.
   */
  lfPackCopies?: number[];
  /** True = the copies were not read from the file / folder name (default 1, to check). */
  bulkCopiesGuessed?: boolean[];
  /**
   * Sticker «Пакет файлов» counted «листов» (`StickerDraft.packBySheets`):
   * whole sheets of each file (parallel to the bulk list; absent / short = 1).
   * Its pieces follow (sheets × the design's count per sheet, `pooledStickerCopies`).
   */
  bulkSheets?: number[];
  /** True = the sheets were not read from the name (default 1, to check). */
  bulkSheetsGuessed?: boolean[];
  /**
   * Sticker «Пакет файлов»: each file's own size (mm, parallel to the bulk
   * list; null / absent = the row size). Read from the names at pick, typed in
   * the row's table, restored from `File.stickerWidthMm / stickerHeightMm`.
   */
  bulkSizes?: (PooledSize | null)[];
  /** Path each new file came from (archive / folder path, parallel to `bulkFiles`). */
  bulkPaths?: string[];
  /**
   * «Открытки и карточки» · «Пакет файлов»: what the row is called. Its files
   * are not here but in the row's `cardPack` (they are corrected there).
   */
  cardPackName?: string;
  /**
   * All files of a long line of photos (`photoPackLineIds`), one row: of an
   * edited order as stored (`existingFile` = the first), of a repeated one to
   * reuse. They get the row's size, colour and price; copies and deleted photos
   * come from `PhotoPackDialog`.
   */
  photoPack?: { id: string; fileName: string; copies: number; pageCount: number | null; reuse?: WizardReusedFile; isLink?: boolean; print?: RepeatedPrint | null }[];
  /** A repeated order: photos of the line that are no longer stored. */
  photoPackMissing?: number;
}

/** Files of a «Пакет файлов» row (0 for a normal row). */
function slotBulkCount(s: AdminWizardSlot): number {
  return s.bulkFiles?.length ?? s.bulkExisting?.length ?? s.bulkReuse?.length ?? 0;
}

function isBulkSlot(s: AdminWizardSlot): boolean {
  return slotBulkCount(s) > 0;
}

/** Copies of every file of a «Пакет файлов» row (sticker rows; each at least 1). */
function slotBulkCopies(s: AdminWizardSlot): number[] {
  return Array.from({ length: slotBulkCount(s) }, (_, i) => {
    const c = s.bulkCopies?.[i] ?? s.bulkExisting?.[i]?.copies ?? 1;
    return Number.isInteger(c) && c >= 1 ? c : 1;
  });
}

/** Pieces of every file of a large-format «Пакет файлов» row: one each, a stored cut line's own copies. */
function slotLfPackCopies(s: AdminWizardSlot): number[] {
  return Array.from({ length: slotBulkCount(s) }, (_, i) => s.lfPackCopies?.[i] ?? 1);
}

/** Pieces of a large-format «Пакет файлов» row. */
function slotLfPackPieces(s: AdminWizardSlot): number {
  return slotLfPackCopies(s).reduce((sum, c) => sum + c, 0);
}

/** Pieces of a large-format row: its copies, a «Пакет файлов» row those of its files (0 = not filled in). */
function lfRowPieces(s: AdminWizardSlot, a: Pick<SlotAssign, "copiesStr"> | undefined): number {
  return isBulkSlot(s) ? slotLfPackPieces(s) : (parseAdminCopiesInput(a?.copiesStr ?? "") ?? 0);
}

/** Whole sheets of every file of a sticker «Пакет файлов» row counted «листов» (each at least 1). */
function slotBulkSheets(s: AdminWizardSlot): number[] {
  return Array.from({ length: slotBulkCount(s) }, (_, i) => {
    const n = s.bulkSheets?.[i] ?? 1;
    return Number.isInteger(n) && n >= 1 ? n : 1;
  });
}

/** Last per-sheet counts of sticker sizes (a «листов» row asks for them on every render). */
const stickerPerSheetCache = new Map<string, number>();

/**
 * Stickers of one size on one sheet of a sticker row's format (A4+: one A4
 * half), with today's settings and the row's cut / kayma; 0 = does not fit.
 */
function stickerRowPerSheet(d: StickerDraft, size: PooledSize | null): number {
  if (!size) return 0;
  const input = {
    format: d.format,
    shape: d.shape,
    cut: d.cut,
    kaymaMm: stickerDraftCutOf(d).kaymaMm,
    marginMm: wizardStickerSettings.marginMm,
    gapMm: wizardStickerSettings.gapMm,
    widthMm: size.widthMm,
    heightMm: size.heightMm,
  };
  const key = JSON.stringify(input);
  let hit = stickerPerSheetCache.get(key);
  if (hit === undefined) {
    hit = stickerPerSheetOf(input);
    stickerPerSheetCache.set(key, hit);
    if (stickerPerSheetCache.size > 64) stickerPerSheetCache.delete(stickerPerSheetCache.keys().next().value!);
  }
  return hit;
}

/** Per-sheet count of every file of a sticker pack row (its own size, else the row's). */
function stickerPackPerSheetOf(s: AdminWizardSlot, d: StickerDraft): (index: number) => number {
  const row = stickerDraftSizeMm(d);
  const sizes = slotBulkSizes(s);
  return (i) => stickerRowPerSheet(d, sizes[i] ?? row);
}

/**
 * Copies of every file of a sticker «Пакет файлов» row as it is priced / sent:
 * typed pieces («штук»), or «листов» each file's sheets × its count per sheet.
 */
function pooledStickerCopies(s: AdminWizardSlot, a: SlotAssign | undefined): number[] {
  const d = a?.sticker;
  if (!d?.packBySheets) return slotBulkCopies(s);
  return pooledCopiesFromSheets(slotBulkSheets(s), stickerPackPerSheetOf(s, d));
}

/**
 * «Листов» pack of a stored line: each file's whole sheets (its copies ÷ its
 * count per sheet with today's settings, rounded up); null for other lines.
 */
function storedStickerPackSheets(
  bcd: BusinessCardLineData | null | undefined,
  files: ReadonlyArray<{ copies: number; stickerWidthMm?: number | null; stickerHeightMm?: number | null }>,
): number[] | null {
  if (!bcd || !stickerLineBySheets(bcd.stickerSheet)) return null;
  const d = stickerDraftFromLineData(bcd);
  if (!d) return null;
  const row = stickerDraftSizeMm(d);
  return pooledSheetsFromStored(files, (i) => {
    const f = files[i]!;
    return stickerRowPerSheet(d, f.stickerWidthMm != null && f.stickerHeightMm != null ? { widthMm: f.stickerWidthMm, heightMm: f.stickerHeightMm } : row);
  });
}

/** Pieces of a sticker «Пакет файлов» row: Σ copies (also «листов»). */
function slotStickerPackPieces(s: AdminWizardSlot, a: SlotAssign | undefined): number {
  return pooledStickerCopies(s, a).reduce((sum, c) => sum + c, 0);
}

/** Own size of every file of a sticker «Пакет файлов» row (null = the row size). */
function slotBulkSizes(s: AdminWizardSlot): (PooledSize | null)[] {
  return Array.from({ length: slotBulkCount(s) }, (_, i) => s.bulkSizes?.[i] ?? null);
}

/** A sticker row with a «Пакет файлов»: one pooled line, each file with its copies. */
function isPooledStickerSlot(s: AdminWizardSlot, a: SlotAssign | undefined): boolean {
  return a?.productType === "sticker_sheet" && isBulkSlot(s);
}

/**
 * The row's assign as it is priced / sent: a pooled sticker row counts the
 * pieces of its files (Σ copies, pieces mode), whatever the field holds, and
 * carries each file's own size and copies (`packDesigns`) for the layout.
 */
function pooledStickerAssign(s: AdminWizardSlot, a: SlotAssign): SlotAssign {
  if (!isPooledStickerSlot(s, a) || !a.sticker) return a;
  const copies = pooledStickerCopies(s, a);
  const copiesStr = String(copies.reduce((sum, c) => sum + c, 0));
  const sizes = slotBulkSizes(s);
  const packDesigns = copies.map((c, i) => ({ size: sizes[i] ?? null, copies: c }));
  if (
    a.copiesStr === copiesStr &&
    a.sticker.pooled === true &&
    a.sticker.quantityMode === "pieces" &&
    samePooledDesigns(a.sticker.packDesigns, packDesigns)
  ) {
    return a;
  }
  return { ...a, copiesStr, sticker: { ...a.sticker, pooled: true, quantityMode: "pieces", packDesigns } };
}

/** Last mixed layouts of sticker rows (wizard renders ask for them many times). */
const stickerMixedLayoutCache = new Map<string, StickerMixedLayout>();

/**
 * A sticker «Пакет файлов» row of DIFFERENT sizes, or counted «листов» (one
 * design per sheet), laid out (designs in the row's file order, ids = their
 * index); null for a row of one size in pieces or not a pack.
 */
function stickerRowMixedLayout(a: SlotAssign): StickerMixedLayout | null {
  const d = a.sticker;
  if (a.productType !== "sticker_sheet" || !d?.pooled || !d.packDesigns || d.packDesigns.length === 0) return null;
  const row = stickerDraftSizeMm(d);
  if (!row) return null;
  const designs = d.packDesigns.map((x, i) => ({
    id: String(i),
    widthMm: x.size?.widthMm ?? row.widthMm,
    heightMm: x.size?.heightMm ?? row.heightMm,
    copies: x.copies,
  }));
  if (!d.packBySheets && !stickerPackIsMixed(d.shape, designs)) return null;
  const input = {
    format: d.format,
    marginMm: wizardStickerSettings.marginMm,
    gapMm: wizardStickerSettings.gapMm,
    cut: d.cut,
    shape: d.shape,
    kaymaMm: stickerDraftCutOf(d).kaymaMm,
    designs,
    ...(d.packBySheets ? { quantityMode: "sheets" as const } : {}),
  };
  const key = JSON.stringify(input);
  let hit = stickerMixedLayoutCache.get(key);
  if (!hit) {
    hit = computeStickerMixedLayout(input);
    stickerMixedLayoutCache.set(key, hit);
    if (stickerMixedLayoutCache.size > 24) stickerMixedLayoutCache.delete(stickerMixedLayoutCache.keys().next().value!);
  }
  return hit;
}

/** «Ключ» of a sticker row's sizes and pieces (what a mixed / «листов» pack's sheets depend on; «» for one size in pieces). */
function stickerRowSizesKey(a: SlotAssign): string {
  const mixed = stickerRowMixedLayout(a);
  const d = a.sticker;
  if (!mixed || !d?.packDesigns) return "";
  const row = stickerDraftSizeMm(d)!;
  return stickerPackSizesKey({
    pooled: true,
    quantityMode: d.packBySheets ? "sheets" : "pieces",
    mixedSizes: mixed.mixed,
    sizes: stickerPackSizes(
      d.shape,
      d.packDesigns.map((x) => ({ widthMm: x.size?.widthMm ?? row.widthMm, heightMm: x.size?.heightMm ?? row.heightMm, copies: x.copies })),
    ),
  });
}

/** Files a row puts on its line: a «Пакет файлов» all of them, any other row one. */
function slotFileCount(s: AdminWizardSlot): number {
  return Math.max(1, slotBulkCount(s));
}

/** «Резка по контуру»: rows sent as one line (row id → its line's row ids, first = the line's row). */
function wizardLfCutMergeGroups(
  slots: readonly AdminWizardSlot[],
  assignBySlot: Record<string, SlotAssign>,
): Map<string, string[]> {
  return lfCutMergeGroups(
    slots.map((x) => ({
      id: x.id,
      files: slotFileCount(x),
      sourceOrderLineId: x.sourceOrderLineId,
      sourceLine: x.sourceLine,
      assign: assignBySlot[x.id],
    })),
  );
}

/**
 * Files of a «Пакет файлов» row on a line (one print each): new ones are
 * uploaded in parallel (pool of 6, retried), stored / reused ones are sent as is.
 */
async function bulkSlotLineFiles(
  s: AdminWizardSlot,
  uploadArtwork: (file: File) => Promise<UploadResult>,
  onProgress?: (done: number, total: number) => void,
): Promise<(({ fileName: string; fileUrl: string } | { fileId: string }) & { copies: number })[]> {
  const copies = slotBulkCopies(s);
  if (s.bulkFiles && s.bulkFiles.length > 0) {
    onProgress?.(0, s.bulkFiles.length);
    const up = await runUploadPool(s.bulkFiles, (f) => uploadArtwork(f), { onDone: onProgress });
    return up.map((u, i) => ({ fileName: u.fileName, fileUrl: u.fileUrl, copies: copies[i] ?? 1 }));
  }
  if (s.bulkExisting && s.bulkExisting.length > 0) {
    return s.bulkExisting.map((f, i) => ({ fileId: f.id, copies: copies[i] ?? 1 }));
  }
  if (s.bulkReuse && s.bulkReuse.length > 0) {
    return s.bulkReuse.map((r, i) => ({ fileName: r.fileName, fileUrl: r.fileUrl, copies: copies[i] ?? 1 }));
  }
  throw new Error("Missing file");
}

/** Pooled sticker files of a «Пакет файлов» row (new uploads / reused: name + url; stored: id), each with its copies. */
async function pooledStickerLineFiles(
  s: AdminWizardSlot,
  uploadArtwork: (file: File) => Promise<UploadResult>,
  onProgress?: (done: number, total: number) => void,
  /** Each file's copies as the row is priced (`pooledStickerCopies`: «листов» = sheets × per sheet). */
  copies?: readonly number[],
): Promise<
  (
    | { fileName: string; fileUrl: string; copies: number; color: "color"; paperType: string; stickerSize: PooledSize | null }
    | { fileId: string; copies: number; paperType: string; stickerSize: PooledSize | null }
  )[]
> {
  if (slotBulkCount(s) > STICKER_POOLED_MAX_FILES) throw new Error(lfBulkCopy().errorTooMany(STICKER_POOLED_MAX_FILES));
  const files = await bulkSlotLineFiles(s, uploadArtwork, onProgress);
  // Each design's own size (null = the row size; a stored file's own size is cleared that way too).
  const sizes = slotBulkSizes(s);
  return files.map((f, i) =>
    "fileId" in f
      ? { fileId: f.fileId, copies: copies?.[i] ?? f.copies, paperType: BUSINESS_CARD_FRONT_PAPER_TYPE, stickerSize: sizes[i] ?? null }
      : {
          fileName: f.fileName,
          fileUrl: f.fileUrl,
          copies: copies?.[i] ?? f.copies,
          color: "color" as const,
          paperType: BUSINESS_CARD_FRONT_PAPER_TYPE,
          stickerSize: sizes[i] ?? null,
        },
  );
}

/** «Пакет файлов» texts outside React (row names, thrown errors) in the current admin language. */
function lfBulkCopy() {
  return useLanguageStore.getState().t.admin.newOrderPage.lfBulk;
}

/**
 * Large-format line fields of «Резка по контуру» and «Пакет файлов»: the cut
 * (null clears a stored one) and, for a bulk row without the cut, `lfFileBatch`
 * so the server keeps every file on this one line. A cut line keeps its files
 * anyway, each with its own copies.
 */
function lfContourCutLineFields(
  a: SlotAssign,
  bulkCount: number,
): { contourCut: LfContourCutInput | null; lfFileBatch?: true } {
  return { contourCut: a.lfContourCut ?? null, ...(bulkCount > 0 && !a.lfContourCut ? { lfFileBatch: true as const } : {}) };
}

/** Text the «подсказка типа» reads for a row: the order comment and the row's file name / link. */
function typeHintInputForSlot(slot: AdminWizardSlot | undefined, notes: string, thermosTile: boolean): TypeHintInput {
  return {
    notes,
    thermosTile,
    fileNames: [slot?.file?.name ?? slot?.existingFile?.fileName ?? slot?.reuse?.fileName ?? null, slot?.linkUrl ?? null],
  };
}

/** File names of a «Пакет файлов» row. */
function slotBulkNames(s: AdminWizardSlot): string[] {
  return (
    s.bulkFiles?.map((f) => f.name) ??
    s.bulkExisting?.map((f) => f.fileName) ??
    s.bulkReuse?.map((f) => f.fileName) ??
    []
  );
}

/** Names of every artwork of a row: its own file, the reverse side, the other DTF / UV zones. */
function slotFileNames(s: AdminWizardSlot, a: SlotAssign): (string | null | undefined)[] {
  return [
    s.file?.name ?? s.existingFile?.fileName ?? s.reuse?.fileName ?? s.linkUrl,
    ...(isSheetProductType(a.productType) && a.bcSides === "two"
      ? [a.bcBackFile?.name ?? a.bcBackExistingFile?.fileName ?? a.bcBackReuse?.fileName]
      : []),
    ...(slotHasZoneFiles(a)
      ? Object.values(a.zoneFiles ?? {}).map((z) => z?.file?.name ?? z?.existing?.fileName ?? z?.reuse?.fileName)
      : []),
  ];
}

/** What «Оставить 1» / a typed quantity answers for: this file with this number (another file asks again). */
function quantityAnswerKey(s: AdminWizardSlot, named: number): string {
  return `${named}|${slotArtworkName(s) ?? ""}`;
}

/**
 * The file name says `named` pieces, the row has 1 (or nothing). `ask`: «Далее»
 * waits for an answer; `soft`: an untouched row of an old order; `sizes`: DTF,
 * counted by size — a note only.
 */
interface RowQuantityHint {
  named: number;
  blank: boolean;
  kind: "ask" | "soft" | "sizes";
}

/** Stock category the item picker opens on for a mug / notebook / pen / thermos hint. */
const TYPE_HINT_STOCK_CATEGORY: Partial<Record<TypeHintTarget, string>> = {
  mug: "mugs",
  notebook: "notebooks",
  pen: "pens",
  thermos: THERMOS_CATEGORY_CODE,
};

/**
 * Sheet paper of the named weight («300 гр» → a 300 g paper), matte or gloss
 * when the text says which; null when none has that weight.
 */
function sheetPaperForHint(
  papers: readonly { id: string; name: string; gsm: number | null }[],
  gsm: number | undefined,
  text: string,
): string | null {
  if (gsm == null) return null;
  const same = papers.filter((p) => sheetPaperGsm(p) === gsm);
  if (same.length === 0) return null;
  const t = normalizeHintText(text);
  const gloss = /глян|gloss|luci/.test(t);
  const matte = /(?<![a-zа-я])(мат|mat|matt|mate)(?![a-zа-я])|матов/.test(t);
  const pick =
    (gloss && same.find((p) => /gloss|глян|luci/i.test(p.name))) ||
    (matte && same.find((p) => /mat/i.test(p.name))) ||
    same[0]!;
  return pick.id;
}

/** Sheet imposition and DTF film nesting read the artwork, so a link will not do. */
function linkNotAllowedFor(productType: ProductType): boolean {
  return isSheetProductType(productType) || productType === "dtf_apparel";
}

function slotHasArtwork(s: AdminWizardSlot): boolean {
  return Boolean(s.file || s.existingFile || s.linkUrl || s.reuse || s.cardPackName);
}

/** Name shown for a row's artwork, or null when it has none. */
function slotArtworkName(s: AdminWizardSlot): string | null {
  if (isBulkSlot(s)) return lfBulkCopy().rowLabel(slotBulkCount(s));
  if (s.cardPackName) return s.cardPackName;
  return s.file?.name ?? s.existingFile?.fileName ?? s.reuse?.fileName ?? s.linkUrl ?? null;
}

/** File name a «Другое изделие» name is prefilled from (a «Пакет файлов» row has only a counter, not a name). */
function slotItemFileName(s: AdminWizardSlot | undefined): string | null {
  return !s || isBulkSlot(s) || s.cardPackName ? null : slotArtworkName(s);
}

type CatalogPick = { type: "catalog"; productId: string } | { type: "other" } | null;
type MugPick = CatalogPick;
type NbPick = CatalogPick;
type PenPick = CatalogPick;

interface SlotAssign {
  productType: ProductType;
  copiesStr: string;
  mugPick: MugPick;
  nbPick: NbPick;
  penPick: PenPick;
  /** Mug/notebook/pen: MDL per unit (× copies). Large format: optional full line total; empty = auto total. */
  linePriceStr: string;
  /** Edit: what the row's stored file was ordered as at the price list (`walkIn/listPrice.ts`), and the price it has. */
  walkIn?: { record: unknown; fileUrl: string; fileName: string; unitMdl: number | null };
  /** Set when `productType === "paper_print"`; cleared for every other row */
  paperPrint: SlotPaperPrint | null;
  /** «Другое изделие» (`custom_item`): free name + comment; the quantity is `copiesStr`. */
  customItem?: { name: string; comment: string } | null;
  /** «Товар со склада» (`stock_item`): the goods + comment; the quantity is `copiesStr`, the price per piece `linePriceStr`. */
  stockItem?: StockGoodsDraft | null;
  /**
   * Notebook «Печать с двух сторон» (variants with a second-side price): the
   * front cover is the row file, the back one rides in `zoneFiles.back`.
   */
  nbTwoSided?: boolean;
  /** Preserved layout JSON for mug/notebook/pen rows (esp. edit mode). */
  mugLayoutData?: MugLayoutData | null;
  notebookLayoutData?: NotebookLayoutData | null;
  penLayoutData?: PenLayoutData | null;
  /** DB JSON — used to resolve SKU selection after `/api/mug-products` loads. */
  mugProductSnapshot?: Record<string, unknown> | null;
  notebookProductSnapshot?: Record<string, unknown> | null;
  penProductSnapshot?: Record<string, unknown> | null;
  /** Legacy: concrete material ID (kept for backward compat / edit mode). */
  lfMaterialId: string | null;
  /**
   * Large format selection: either `material:<id>` or `family:<key>`.
   * When set, overrides `lfMaterialId` on submit.
   */
  lfSelectionValue: string | null;
  lfPrintWidthCmStr: string;
  lfPrintHeightCmStr: string;
  lfCustomerType: LargeFormatCustomerType;
  /** When non-null and material has presets, locks size + line total to this preset. */
  lfSizePresetId: string | null;
  /** Large format «Резка по контуру» (ORACAL MATT / GLOSS only); null / absent = off. */
  lfContourCut?: LfContourCutInput | null;
  /** «Край холста» (canvas only); null / absent = mirror. */
  lfCanvasEdge?: LfCanvasEdge | null;
  /**
   * Banner finishing (`BannerFinishingField`) or the roll-up set of a loaded
   * storefront line (not edited here); counted in the line price.
   */
  lfExtras?: LfLineExtrasInput | null;
  /** Banner: «Без люверсов» chosen, or «Своё количество» being typed; null / absent with no eyelets = not answered. */
  lfEyeletsPick?: LfEyeletsPick | null;
  /** Business cards / flyers: sheet paper the run is imposed on. */
  bcSheetPaperId: string | null;
  bcSides: BusinessCardSides;
  /** Finished size standard, or `"custom"` for the free-form pair below. */
  bcPresetId: SheetProductPresetId;
  bcTrimWidthStr: string;
  bcTrimHeightStr: string;
  /**
   * Business cards: back-side artwork. A double-sided run is one order line
   * with two files, so the reverse lives on the assignment instead of taking
   * a second wizard slot (which would bill and impose it separately).
   */
  bcBackFile: File | null;
  /**
   * Edit mode: reverse artwork already stored on the order line. Kept apart
   * from `bcBackFile` so an untouched row can be saved by file id instead of
   * forcing the manager to upload the same artwork again.
   */
  bcBackExistingFile: { id: string; fileName: string } | null;
  /** «Повторить заказ»: reverse artwork reused from storage / the library (no upload). */
  bcBackReuse?: WizardReusedFile | null;
  /**
   * Edit mode: the run and price the line was stored with. While the row's
   * paper, run, sides, tier and size still match, the row shows (and the
   * server keeps) this sold price instead of re-pricing at today's rate.
   */
  bcStored?: BcStoredPricing | null;
  /** Sticker sheets: shape, size, cut, format, run mode (null until the row becomes stickers). */
  sticker?: StickerDraft | null;
  /** Postcards: purpose, sheet, whole sheets, finishing (null until the row becomes postcards). */
  postcard?: PostcardDraft | null;
  /**
   * Postcards «Пакет файлов»: many designs on this one line. The run
   * (`copiesStr`) and the sides follow it (`withPostcardDraft`). Kept when the
   * row is switched to another type — that type is then refused, never sent
   * without the files.
   */
  cardPack?: CardPackDraft | null;
  /**
   * The row's files, run and type stay as they are: a pack of cards put together by the studio
   * (dealer edit; the server keeps it as stored), or a long line of photos (`AdminWizardSlot.photoPack`).
   */
  cardPackLocked?: boolean;
  /** Flyers: lamination per printed sheet at the postcard rates (absent = none). */
  flyerLamination?: PostcardLamination;
  /** DTF on apparel: garment, sizes and print zones (null until the row becomes DTF). */
  dtf: DtfDraft | null;
  /**
   * DTF / UV: artwork of the other zones (front + back on one garment, both
   * sides of one mug). The row's own file prints in `rowZoneId`; each other
   * zone may carry its file here, so the line is one item with several prints,
   * not one per file. Keyed by the zones of the row's current product.
   */
  zoneFiles?: WizardZoneFiles | null;
  /** DTF / UV: zone the row's own file prints in; unset = its stored tag, else the first zone. */
  rowZoneId?: string | null;
  /** UV print: stock or client item, quantity and print zones (null until the row becomes UV). */
  uv: UvDraft | null;
  /** Sublimation: stock blank and quantity (null until the row becomes sublimation). */
  sublimation: SublimationDraft | null;
  /** Design Studio source, when the row was prefilled from a saved design. */
  designId: string | null;
  /** «Набор»: the set this row belongs to (`lib/giftSet/giftSetWizard.ts`); null / absent = not in a set. */
  giftSet?: GiftSetRowAssign | null;
}

const DEFAULT_MAGNET: PhotoMagnet = { size: SHOP_PHOTO_DEFAULT_SIZE, finish: SHOP_MAGNET_DEFAULT_FINISH };

/** «10×15 · матовая». */
function magnetText(m: PhotoMagnet, t: TranslationDictionary): string {
  const size = shopPhotoSize(m.size);
  return [size ? photoSizeText(size) : m.size, t.photoMagnet[m.finish], m.card ? t.photoMagnet[m.card] : null, m.whole ? t.photoMagnet.whole : null]
    .filter(Boolean)
    .join(" · ");
}

/** The magnet a stored file is: told by the dealer view, else read from the line's print record. */
function storedFileMagnet(
  line: { shopLineData?: unknown; files: readonly { id: string; fileUrl?: string; fileName: string; paperType: string | null; photoMagnet?: PhotoMagnet | null }[] },
  file: { id: string; photoMagnet?: PhotoMagnet | null },
): PhotoMagnet | null {
  if (file.photoMagnet !== undefined) return file.photoMagnet;
  const magnets = photoMagnetsOfFiles(line.shopLineData, line.files.map((f) => ({ ...f, fileUrl: f.fileUrl ?? "" })));
  return magnets[line.files.findIndex((f) => f.id === file.id)] ?? null;
}

function defaultPaperPrint(): SlotPaperPrint {
  return {
    color: "bw",
    paperType: "A4",
    customWidth: "",
    customHeight: "",
    pageCount: undefined,
  };
}

function firstCatalogPick(items: { id: string }[]): CatalogPick {
  return items.length > 0
    ? { type: "catalog", productId: items[0]!.id }
    : { type: "other" };
}

interface BcStoredPricing {
  productType: ProductType;
  sheetPaperId: string | null;
  quantity: number;
  sides: BusinessCardSides;
  customerType: LargeFormatCustomerType;
  trimWidthCm: number;
  trimHeightCm: number;
  totalSellPriceMdl: number;
  pricePerSheetMdl: number;
  /** Pieces per sheet the line was laid out with. */
  cardsPerSheet: number;
  /** Postcards: the sheet it is printed on (the price's, or the workshop's «Лист»). */
  postcardFormat?: PostcardSheetFormat;
  /** Business cards / flyers: the sheets it is printed on, not the stored A4+ grid. */
  printed?: { format: SheetFormat; sheets: number; a4Sheets: number };
  /** Sticker sheets: shape / cut / format (and the cut made, kayma, «Пакет файлов») the price was sold with. */
  sticker?: {
    shape: string;
    cut: boolean;
    format: string;
    cutMode?: string;
    kaymaMm?: number;
    pooled?: boolean;
    /** A pack of mixed sizes: its sizes and pieces (`stickerPackSizesKey`). */
    sizesKey?: string;
  } | null;
  /** Postcards: what drove the sold price (`postcardPricingKey`). */
  postcardKey?: string | null;
  /** Postcards: the purpose sold, and the price exception it was sold by (`keepStoredSheetLinePricing`). */
  postcardPurpose?: string;
  exception?: SheetPriceException;
  /** Printed on an A3+-only paper (no exceptions there). */
  a3NativePaper?: boolean;
  /** Staff: the stored breakdown of an exception line («Цена по исключению: 10 лей / шт.»). */
  exceptionPricing?: SheetLinePricing;
  /** Postcards «Пакет файлов»: sheets the sold price was for (its plan, not the pieces, decides them). */
  packSheets?: number;
  /** Its books on a spiral (`postcardSpiralKey`), and the weight of the paper they were counted on. */
  packSpiral?: string;
  sheetPaperGsm?: number | null;
  /** Flyers: the lamination the price was sold with. */
  flyerLamination?: PostcardLamination;
}

/** Large-format print size of a new row (cm) until the user or the file sets it. */
const EMPTY_ASSIGN_LF_WIDTH = "100";
const EMPTY_ASSIGN_LF_HEIGHT = "100";

function defaultAssign(
  mugItems: MugProductOption[],
  nbItems: NotebookProductOption[],
  penItems: PenProductOption[],
  lfDefaultMaterialId: string | null,
  lfDefaultCustomerType: LargeFormatCustomerType = "retail",
  bcDefaultSheetPaperId: string | null = null,
): SlotAssign {
  return {
    productType: "paper_print",
    copiesStr: "1",
    linePriceStr: "",
    paperPrint: defaultPaperPrint(),
    mugPick: firstCatalogPick(mugItems),
    nbPick: firstCatalogPick(nbItems),
    penPick: firstCatalogPick(penItems),
    lfMaterialId: lfDefaultMaterialId,
    lfSelectionValue: lfDefaultMaterialId ? `material:${lfDefaultMaterialId}` : null,
    lfPrintWidthCmStr: EMPTY_ASSIGN_LF_WIDTH,
    lfPrintHeightCmStr: EMPTY_ASSIGN_LF_HEIGHT,
    lfCustomerType: lfDefaultCustomerType,
    lfSizePresetId: null,
    bcSheetPaperId: bcDefaultSheetPaperId,
    bcSides: "one",
    bcPresetId: BUSINESS_CARD_DEFAULT_PRESET_ID,
    bcTrimWidthStr: "",
    bcTrimHeightStr: "",
    bcBackFile: null,
    bcBackExistingFile: null,
    dtf: null,
    uv: null,
    sublimation: null,
    designId: null,
  };
}

/** Local price of a DTF row (null when the row is not DTF). */
function dtfSlotQuote(a: SlotAssign, catalog: DtfCatalogJson): DtfQuote | null {
  if (a.productType !== "dtf_apparel" || !a.dtf) return null;
  return quoteDtfDraft(a.dtf, a.lfCustomerType, catalog);
}

/** Ensures a DTF row has an editor draft and its copies mirror the total pieces. */
function withDtfDraft(a: SlotAssign, catalog: DtfCatalogJson): SlotAssign {
  if (a.productType !== "dtf_apparel") return a;
  const dtf: DtfDraft = a.dtf ?? emptyDtfDraft(catalog);
  const pieces: number = dtfDraftTotalPieces(dtf);
  const copiesStr: string = String(Math.max(1, pieces));
  // Zones removed: their files go; a removed row zone moves the row file to a free zone.
  const zoneFix = reconcileZoneFiles(dtf.zones, a.rowZoneId, a.zoneFiles);
  if (
    dtf === a.dtf &&
    copiesStr === a.copiesStr &&
    zoneFix.zoneFiles === a.zoneFiles &&
    zoneFix.rowZoneId === a.rowZoneId
  ) {
    return a;
  }
  return { ...a, dtf, copiesStr, ...zoneFix };
}

/**
 * Settings of «Наклейки на листе» for the wizard's local pricing, set from the
 * bootstrap on render (static for the page; the server prices with the same).
 */
let wizardStickerSettings: StickerSheetSettings = STICKER_SHEET_DEFAULTS;
/** «Открытки и карточки» settings, set from the bootstrap like the sticker ones. */
let wizardPostcardSettings: PostcardSettings = POSTCARD_DEFAULTS;

/** Postcard rows get a draft; a row leaving postcards drops it. */
function withPostcardDraft(
  a0: SlotAssign,
  /** A3+-only papers (postcards only): a row leaving postcards goes back to its default paper. */
  a3OnlyPaperIds?: ReadonlySet<string>,
  bcDefaultPaperId?: string | null,
): SlotAssign {
  const a: SlotAssign =
    a0.productType !== "postcard" &&
    isSheetProductType(a0.productType) &&
    a0.bcSheetPaperId != null &&
    a3OnlyPaperIds?.has(a0.bcSheetPaperId)
      ? { ...a0, bcSheetPaperId: bcDefaultPaperId ?? null }
      : a0;
  if (a.productType === "postcard") return withCardPackRun(a.postcard ? a : { ...a, postcard: defaultPostcardDraft() });
  // A pack on another type waits for the way back: what is printed and its finishing stay.
  return a.postcard == null || a.cardPack ? a : { ...a, postcard: null };
}

/** A «Пакет файлов» row: the run is Σ copies, the sides follow the backs, never a whole sheet. */
function withCardPackRun(a: SlotAssign): SlotAssign {
  if (!a.cardPack) return a;
  const copiesStr = String(cardPackPieces(a.cardPack));
  const bcSides = cardPackSides(a.cardPack);
  const postcard = a.postcard?.wholeSheet ? { ...a.postcard, wholeSheet: false } : a.postcard;
  return a.copiesStr === copiesStr && a.bcSides === bcSides && a.postcard === postcard
    ? a
    : { ...a, copiesStr, bcSides, postcard };
}

/** Flyers: the `flyerLamination` of an order line (null = none). */
function flyerLaminationInput(a: Pick<SlotAssign, "flyerLamination">): "gloss" | "matte" | null {
  return a.flyerLamination === "gloss" || a.flyerLamination === "matte" ? a.flyerLamination : null;
}

/** The `postcard` block of an order line. */
function postcardLineInput(
  d: PostcardDraft,
  pack?: NonNullable<AdminOrderLineInput["postcard"]>["pack"],
): NonNullable<AdminOrderLineInput["postcard"]> {
  return {
    purpose: d.purpose,
    format: d.format,
    wholeSheet: d.wholeSheet,
    lamination: d.lamination,
    creaseLines: d.creaseLines,
    roundedCorners: d.roundedCorners,
    // Never chosen in the order (owner, 2026-12-16): the workshop picks guillotine / Purcell on the board.
    figuredCut: false,
    ...(pack ? { pack } : {}),
  };
}

/**
 * Sticker rows get a draft and the sticker paper; a row leaving stickers drops
 * the draft and goes back off the sticker paper.
 */
function withStickerDraft(
  a: SlotAssign,
  stickerPaperId: string | null,
  bcDefaultPaperId: string | null,
): SlotAssign {
  // As above: paper and size of a «Пакет файлов» of cards stay for the way back.
  if (a.cardPack && a.productType !== "postcard") return a;
  if (a.productType === "sticker_sheet") {
    const sticker = a.sticker ?? defaultStickerDraft();
    const paperOk = a.bcSheetPaperId != null && a.bcSheetPaperId === stickerPaperId;
    if (sticker === a.sticker && paperOk && a.bcSides === "one") return a;
    return { ...a, sticker, bcSheetPaperId: paperOk ? a.bcSheetPaperId : stickerPaperId, bcSides: "one", bcPresetId: "custom" };
  }
  if (a.sticker == null && !(isSheetProductType(a.productType) && a.bcSheetPaperId === stickerPaperId && stickerPaperId)) return a;
  return {
    ...a,
    sticker: null,
    ...(isSheetProductType(a.productType) && a.bcSheetPaperId === stickerPaperId ? { bcSheetPaperId: bcDefaultPaperId } : {}),
  };
}

/** The cut a sticker row makes («по форме» / «одним контуром» / «каждую отдельно») and its kayma, with today's settings. */
function stickerDraftCutOf(d: StickerDraft): { mode: StickerCutMode; kaymaMm: number } {
  const r = stickerCutModeOf({
    shape: d.shape,
    cut: d.cut,
    cutModeChoice: d.cutMode,
    cutModeResolved: d.cutModeResolved ?? undefined,
    kaymaMm: wizardStickerSettings.kaymaMm,
  });
  return { mode: r.mode, kaymaMm: r.kaymaMm };
}

/** The `sticker` block of an order line from the row draft and its resolved size. */
function stickerLineInput(
  d: StickerDraft,
  trim: { trimWidthCm: number; trimHeightCm: number },
): NonNullable<AdminOrderLineInput["sticker"]> {
  return stickerDraftLineInput(d, trim);
}

function requireDtfInput(a: SlotAssign): DtfLineInput {
  const input: DtfLineInput | null = a.dtf ? dtfDraftToInput(a.dtf) : null;
  if (!input) throw new Error("dtf_details_required");
  return input;
}

/**
 * Artwork tag for a DTF row's own file: the row zone (`rowZoneId`), else
 * the zone the stored file already names, else the first zone.
 */
function dtfFilePaperType(a: SlotAssign, existingPaperType: string | null): string {
  const zoneId: string | null = slotRowZoneId(a, existingPaperType);
  if (!zoneId) throw new Error("dtf_details_required");
  return dtfZoneFilePaperType(zoneId);
}

/** Print zones of a DTF / UV row, sides of a two-sided sublimation row (empty for other rows). */
function slotFileZones(a: SlotAssign): readonly { id: string }[] {
  if (a.productType === "dtf_apparel") return a.dtf?.zones ?? [];
  if (a.productType === "uv_print") return a.uv?.zones ?? [];
  // A two-sided pillow: front and back; inside a «Набор» the line is one-sided.
  if (a.productType === "sublimation_print" && !a.giftSet) return sublimationDraftSides(a.sublimation);
  // A two-sided notebook: front and back cover (a «Набор» notebook is one-sided).
  if (a.productType === "notebook" && !a.giftSet && a.nbTwoSided) return NOTEBOOK_SIDES.map((id) => ({ id }));
  return [];
}

/** Zone a DTF / UV row's own file prints in (null when the row has no zones). */
function slotRowZoneId(a: SlotAssign, existingPaperType: string | null): string | null {
  const tag = zoneFileTagFor(a.productType);
  return tag ? rowZoneId(slotFileZones(a), a.rowZoneId, existingPaperType, tag) : null;
}

/**
 * Whether a row may carry a file per zone: DTF / UV outside a «Набор» (a
 * ready gift set already puts each print place on its own row).
 */
function slotHasZoneFiles(a: SlotAssign | undefined): boolean {
  return Boolean(a && !a.giftSet && zoneFileTagFor(a.productType));
}

/** Paper tag the row file is checked against (DTF / UV: its zone; others: the stored tag). */
function slotRowFilePaperType(a: SlotAssign, existingPaperType: string | null): string | null {
  const tag = zoneFileTagFor(a.productType);
  if (!tag || a.giftSet) return existingPaperType;
  const zoneId: string | null = slotRowZoneId(a, existingPaperType);
  return zoneId ? tag.paperType(zoneId) : existingPaperType;
}

/** A picked file and the exact size it is judged by (`realSize`: whole-sheet postcards, `lineArtwork.ts`). */
type ExactPickedFile = { file: File; size: PrintSizeCm; realSize?: LineArtworkRule["realSize"] };
const exactFitKey = (p: Omit<ExactPickedFile, "file">): string => `${p.size.widthCm}x${p.size.heightCm}${p.realSize ? ":p" : ""}`;

/** Print size of one DTF / UV zone (cm), for the artwork check of its file. */
function zoneDeclaredSize(a: SlotAssign, zoneId: string, dtfCatalog: DtfCatalogJson): PrintSizeCm | null {
  const tag = zoneFileTagFor(a.productType);
  return tag ? slotDeclaredSize(a, tag.paperType(zoneId), dtfCatalog) : null;
}

/**
 * Print size the row declares for its main file (cm), for the artwork check.
 * DTF / UV: the zone the file is tagged to (else the first zone).
 */
function slotDeclaredSize(
  a: SlotAssign,
  filePaperType: string | null,
  dtfCatalog: DtfCatalogJson,
): PrintSizeCm | null {
  switch (a.productType) {
    case "dtf_apparel": {
      const zones = a.dtf?.zones ?? [];
      const tagged = dtfZoneIdFromPaperType(filePaperType);
      const zone = zones.find((z) => z.id === tagged) ?? zones[0];
      if (!zone) return null;
      if (zone.presetId) {
        const preset = dtfCatalog.presets.find((p) => p.id === zone.presetId);
        return preset ? { widthCm: preset.widthCm, heightCm: preset.heightCm } : null;
      }
      return sizeFromStrings(zone.widthStr, zone.heightStr);
    }
    case "uv_print": {
      const zones = a.uv?.zones ?? [];
      const tagged = uvZoneIdFromPaperType(filePaperType);
      const zone = zones.find((z) => z.id === tagged) ?? zones[0];
      return zone ? sizeFromStrings(zone.widthStr, zone.heightStr) : null;
    }
    case "sublimation_print":
      return a.sublimation ? sizeFromStrings(a.sublimation.widthStr, a.sublimation.heightStr) : null;
    case "large_format_print":
      return sizeFromStrings(a.lfPrintWidthCmStr, a.lfPrintHeightCmStr);
    case "paper_print":
      // A polaroid is laid out on its card by the system (`polaroidSheet.ts`): the photo may have any proportions.
      return a.paperPrint && a.paperPrint.magnet?.size !== "polaroid"
        ? paperPrintSizeCm(a.paperPrint.paperType, a.paperPrint.customWidth, a.paperPrint.customHeight)
        : null;
    default:
      // Business cards / flyers have their own bleed check; mugs, notebooks, pens take the SKU size.
      return null;
  }
}

/** UV or film (DTF, UV-DTF): the files of such a row are looked at for hidden half-transparent places. */
function slotPrintMethod(a: SlotAssign): PickedPrintMethod | null {
  const film: boolean = a.productType === "uv_print" && (a.uv?.technique === "transfer" || a.uv?.source === "stickers");
  return pickedPrintMethod(film ? "uv_dtf" : a.productType);
}

/** Colour of the stock item of a UV / DTF row; null for a client's item. */
function slotItemHex(a: SlotAssign, uvCatalog: UvCatalogJson, dtfCatalog: DtfCatalogJson): string | null {
  if (a.productType === "dtf_apparel") {
    if (a.dtf?.garmentSource !== "stock") return null;
    return dtfCatalog.garments.find((g) => g.id === a.dtf?.garmentProductId)?.colorHex ?? null;
  }
  const pick = a.productType === "notebook" ? a.nbPick : a.productType === "pen" ? a.penPick : null;
  const id = a.productType === "uv_print" ? (a.uv?.source === "stock" ? a.uv.variantId : null) : pick?.type === "catalog" ? pick.productId : null;
  return id ? (uvCatalog.items.find((i) => i.id === id)?.colorHex ?? null) : null;
}

/** Local price of a UV row (null when the row is not UV). */
function uvSlotQuote(a: SlotAssign, catalog: UvCatalogJson): UvQuote | null {
  if (a.productType !== "uv_print" || !a.uv) return null;
  return quoteUvDraft(a.uv, a.lfCustomerType, catalog);
}

/** Ensures a UV row has an editor draft and its copies mirror the quantity. */
function withUvDraft(a: SlotAssign, catalog: UvCatalogJson): SlotAssign {
  if (a.productType !== "uv_print") return a;
  const uv: UvDraft = a.uv ?? emptyWizardUvDraft(catalog);
  const copiesStr: string = String(Math.max(1, uvDraftQuantity(uv)));
  // Zones removed: their files go; a removed row zone moves the row file to a free zone.
  const zoneFix = reconcileZoneFiles(uv.zones, a.rowZoneId, a.zoneFiles);
  if (
    uv === a.uv &&
    copiesStr === a.copiesStr &&
    zoneFix.zoneFiles === a.zoneFiles &&
    zoneFix.rowZoneId === a.rowZoneId
  ) {
    return a;
  }
  return { ...a, uv, copiesStr, ...zoneFix };
}

function requireUvInput(a: SlotAssign): UvLineInput {
  const input: UvLineInput | null = a.uv ? uvDraftToInput(a.uv) : null;
  if (!input) throw new Error("uv_details_required");
  return input;
}

/**
 * Artwork tag for a UV row's own file: the row zone (`rowZoneId`), else the
 * zone the stored file already names, else the first zone.
 */
function uvFilePaperType(a: SlotAssign, existingPaperType: string | null): string {
  const zoneId: string | null = slotRowZoneId(a, existingPaperType);
  if (!zoneId) throw new Error("uv_details_required");
  return uvZoneFilePaperType(zoneId);
}

/** Local price of a sublimation row (null when the row is not sublimation). */
function sublimationSlotQuote(a: SlotAssign, catalog: SublimationCatalogJson): SublimationQuote | null {
  if (a.productType !== "sublimation_print" || !a.sublimation) return null;
  return quoteSublimationDraft(a.sublimation, a.lfCustomerType, catalog);
}

/** Ensures a sublimation row has an editor draft and its copies mirror the quantity. */
function withSublimationDraft(a: SlotAssign, catalog: SublimationCatalogJson): SlotAssign {
  if (a.productType !== "sublimation_print") return a;
  const sublimation: SublimationDraft = a.sublimation ?? emptyWizardSublimationDraft(catalog);
  const copiesStr: string = String(Math.max(1, sublimationDraftQuantity(sublimation)));
  // Second side turned off: its file goes, the row file stays.
  const zoneFix = reconcileZoneFiles(sublimationDraftSides(sublimation), a.rowZoneId, a.zoneFiles);
  if (
    sublimation === a.sublimation &&
    copiesStr === a.copiesStr &&
    zoneFix.zoneFiles === a.zoneFiles &&
    zoneFix.rowZoneId === a.rowZoneId
  ) {
    return a;
  }
  return { ...a, sublimation, copiesStr, ...zoneFix };
}

function requireSublimationInput(a: SlotAssign): SublimationLineInput {
  const input: SublimationLineInput | null = a.sublimation ? sublimationDraftToInput(a.sublimation) : null;
  if (!input) throw new Error("subl_details_required");
  return a.giftSet ? { ...input, sides: undefined } : input;
}

/** Artwork tag of a sublimation row's own file: its side on a two-sided row, else the plain tag. */
function sublimationFilePaperType(a: SlotAssign, existingPaperType: string | null): string {
  const side: string | null = slotRowZoneId(a, existingPaperType);
  return side ? sublimationSideFilePaperType(side) : SUBLIMATION_FILE_PAPER_TYPE;
}

function newSlotId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/**
 * Notebook / pen row as a UV stock line: the item price for the row quantity
 * (run-size tier, or the dealer price for dealers) with its main print included,
 * plus purchase and ink costs from the item's print parameters. Null when the
 * row has no catalog item or the item is not in the UV catalog.
 */
function designerUvLine(a: SlotAssign, uvCatalog: UvCatalogJson): UvLineData | null {
  if (a.productType !== "notebook" && a.productType !== "pen") return null;
  const pick = a.productType === "notebook" ? a.nbPick : a.penPick;
  if (pick?.type !== "catalog") return null;
  const item = uvCatalog.items.find((i) => i.id === pick.productId);
  if (!item) return null;
  const quantity: number = Math.max(1, parseAdminCopiesInput(a.copiesStr) ?? 1);
  try {
    const data = buildUvLineData(
      {
        source: "stock",
        variantId: item.id,
        quantity,
        zones: [
          {
            id: "main",
            placement: "front",
            whiteLayers: item.printNorms.whiteLayers,
            varnish: item.printNorms.varnish,
            primer: item.printNorms.primer,
          },
        ],
      },
      a.lfCustomerType,
      { item, settings: uvCatalog.settings, inkCosts: uvCatalog.inkCosts },
    );
    // «Печать с двух сторон»: the back cover's surcharge and its print.
    return notebookRowTwoSided(a) ? withNotebookSecondSide(data, item, a.lfCustomerType) : data;
  } catch {
    return null;
  }
}

/**
 * Tag of a notebook row's own file: its cover on a two-sided row; a file that
 * named a cover before (the back was switched off) becomes a plain notebook
 * layout; else none (the stored tag stays).
 */
function notebookFilePaperType(a: SlotAssign, existingPaperType: string | null): string | undefined {
  if (notebookRowTwoSided(a)) {
    const side: string | null = slotRowZoneId(a, existingPaperType);
    return side ? notebookSideFilePaperType(side) : undefined;
  }
  return notebookSideFromPaperType(existingPaperType) ? NOTEBOOK_LAYOUT_PAPER_TYPE : undefined;
}

/** A notebook row printed on both covers (outside a «Набор»). */
function notebookRowTwoSided(a: SlotAssign): boolean {
  return a.productType === "notebook" && !a.giftSet && Boolean(a.nbTwoSided);
}

/**
 * Notebook row: the back cover stays only while the picked variant offers it
 * (or the row already carries a stored back file); otherwise it goes with its
 * file. A variant missing from the catalog keeps the row as it is.
 */
function withNotebookSides(a: SlotAssign, uvCatalog: UvCatalogJson): SlotAssign {
  if (!a.nbTwoSided) return a;
  let keep: boolean = a.productType === "notebook" && !a.giftSet;
  if (keep && a.nbPick?.type === "catalog") {
    const pickId: string = a.nbPick.productId;
    const item = uvCatalog.items.find((i) => i.id === pickId);
    if (item && !notebookOffersSecondSide(item) && !a.zoneFiles?.back?.existing) keep = false;
  } else if (keep) {
    keep = Boolean(a.zoneFiles?.back?.existing);
  }
  if (keep) return a;
  const zoneFix = reconcileZoneFiles([], a.rowZoneId, a.productType === "notebook" ? a.zoneFiles : null);
  return {
    ...a,
    nbTwoSided: false,
    ...(a.productType === "notebook" ? { zoneFiles: zoneFix.zoneFiles ?? null, rowZoneId: zoneFix.rowZoneId ?? null } : {}),
  };
}

/** A photo's finish and card, or a document's sides, as the server takes them. */
function repeatedPrintInput(pp: Pick<SlotPaperPrint, "photo" | "photoLook" | "sides">) {
  if (pp.photo) return { photoFinish: pp.photo, ...(pp.photoLook ? { photoLook: pp.photoLook } : {}) };
  return pp.sides ? { docSides: pp.sides } : {};
}

/** Photos and documents of the price list: the list price of what the row is now; null = none (a dealer's the studio names). */
function paperListUnitMdl(a: SlotAssign): number | null {
  const pp = a.paperPrint;
  if (!pp || a.lfCustomerType === "dealer" || (!a.walkIn && !pp.photo && !pp.sides)) return null;
  const file = { fileUrl: a.walkIn?.fileUrl ?? "", fileName: a.walkIn?.fileName ?? "" };
  // A long line of photos is one row with the copies of all of them, over the limit of one file.
  const copies: number = a.cardPackLocked ? 1 : (parseAdminCopiesInput(a.copiesStr) ?? 1);
  return (
    listUnitPrice(a.walkIn?.record, [
      { ...file, copies, color: pp.color, paperType: resolvedPaperStorageValue(pp), pageCount: pp.pageCount, photoFinish: pp.photo, photoMagnet: null, docSides: pp.sides },
    ]) ?? null
  );
}

/** Catalog price per piece: notebooks / pens by run size and customer type (UV catalog), else the dealer price for dealers or the retail sell price. */
function catalogUnitMdl(
  a: SlotAssign,
  mugById: Map<string, MugProductOption>,
  nbById: Map<string, NotebookProductOption>,
  penById: Map<string, PenProductOption>,
  uvCatalog: UvCatalogJson,
): number | null {
  // «Фотомагнит»: the price list, one price for retail and dealers.
  if (a.productType === "paper_print" && a.paperPrint?.magnet) return magnetUnitPrice(a.paperPrint.magnet.size);
  if (a.productType === "paper_print") return paperListUnitMdl(a);
  const uvLine: UvLineData | null = designerUvLine(a, uvCatalog);
  // A dealer's back cover without a dealer price: the studio prices the row.
  if (uvLine) return uvLine.pricing.priceNotSet ? null : round2(uvLine.pricing.unitItemPriceMdl);
  // Not in the UV catalog: the back cover has no price here.
  if (notebookRowTwoSided(a)) return null;
  const pick =
    a.productType === "mug"
      ? a.mugPick
      : a.productType === "notebook"
        ? a.nbPick
        : a.productType === "pen"
          ? a.penPick
          : null;
  if (pick?.type !== "catalog") return null;

  if (a.productType === "mug") {
    // Mugs: run-size tiers by the row quantity (dealer price when lower); no tiers: as below.
    const mug = mugById.get(pick.productId) as
      | (MugProductOption & { dealerPrice?: number | null })
      | undefined;
    if (!mug) return null;
    const unit = mugUnitPriceMdl(
      { sellPrice: mug.sellPrice ?? null, dealerPrice: mug.dealerPrice ?? null, priceTiers: mug.priceTiers },
      Math.max(1, parseAdminCopiesInput(a.copiesStr) ?? 1),
      a.lfCustomerType === "dealer" ? "dealer" : "retail",
      { dealerFallback: "retail" },
    );
    return unit == null || !Number.isFinite(unit) ? null : round2(unit);
  }

  const catalog = a.productType === "notebook" ? nbById : penById;
  const product = catalog.get(pick.productId) as
    | { sellPrice?: number | null; dealerPrice?: number | null }
    | undefined;
  // Dealers pay the dealer price when the item has one (bootstrap rows carry it).
  const dealer = product?.dealerPrice;
  const price =
    a.lfCustomerType === "dealer" && dealer != null && Number.isFinite(Number(dealer))
      ? dealer
      : product?.sellPrice;
  if (price == null || !Number.isFinite(Number(price))) return null;
  return round2(Number(price));
}

/**
 * Parse a per-line price entry from the admin order wizard. Accepts a
 * decimal value (comma or dot) since `Order.price` migrated to
 * `Decimal(12, 2)` — `1.5` / `1,5` → `1.5`, blank → `null`. Returns
 * `null` for invalid / negative input so the wizard treats the line as
 * "no manual price".
 */
function parsedLinePriceMdl(s: string): number | null {
  return parseAmountMdl(s);
}

/**
 * Staff «ручная цена» of a row as request fields (null clears it): the line
 * total for sheet / large-format / DTF / UV / sublimation lines, the price per
 * piece for paper / mug / notebook / pen lines. Stripped for dealers.
 */
function manualPriceLineFields(
  productType: string,
  linePriceStr: string,
): { manualLineTotalMdl?: number | null; manualUnitPriceMdl?: number | null } {
  const v = parsedLinePriceMdl(linePriceStr);
  if (isManualUnitPriceType(productType)) return { manualUnitPriceMdl: v };
  if (isSheetProductType(productType) || isManualTotalSnapshotType(productType)) return { manualLineTotalMdl: v };
  return {};
}

/** `customItem` of a «Другое изделие» row (the server trims and checks the name). */
function customItemLineInput(a: SlotAssign): { name: string; comment?: string } {
  const name = a.customItem?.name.trim() ?? "";
  const comment = a.customItem?.comment.trim() ?? "";
  return { name, ...(comment ? { comment } : {}) };
}

/** Dealer cabinet line: the server sets the tier; Design Studio links stay staff-only. */
function toDealerLine(line: AdminOrderLineInput): Omit<AdminOrderLineInput, "customerType" | "designId"> {
  const out: AdminOrderLineInput = { ...line };
  delete out.customerType;
  delete out.designId;
  delete out.manualLineTotalMdl;
  delete out.manualUnitPriceMdl;
  if (out.set) out.set = { ...out.set, manualUnitPriceMdl: undefined };
  return out;
}

/**
 * Send the dealer wizard's lines to `POST /api/cabinet/orders`. With `dryRun`
 * the server only prices them. Throws an Error whose message is the server's
 * error code (mapped to a localized text by the wizard).
 */
/** Server code of a dealer edit refused because the order can no longer be changed. */
const DEALER_ORDER_LOCKED_CODE = "order_locked";
/** Other orders were merged into this one while the form was open (`ORDER_EDIT_STALE_CODE`). */
const ORDER_MERGED_CODE = "order_merged";

/** «Срочно» as the server quotes it: the offer (fee from the dealer's card) and the order's state. */
interface DealerUrgencyQuote {
  available: boolean;
  feeMdl?: number;
  state: "off" | "dealer" | "staff";
  /** Fee already frozen on the order (edit, dealer urgency on). */
  orderFeeMdl?: number | null;
}

interface DealerQuoteResponse {
  id?: string;
  totalMdl?: number | null;
  goodsTotalMdl?: number | null;
  lineTotalsMdl?: (number | null)[];
  /** Edit: the positions are as they were, the order keeps its price. */
  priceKept?: boolean;
  urgency?: DealerUrgencyQuote;
  error?: string;
  code?: string;
}

async function postDealerOrder(
  lines: AdminOrderLineInput[],
  notes: string,
  dryRun: boolean,
  urgent?: boolean,
  /** See `SubmitIds`; a price preview needs none. */
  submitId?: string,
): Promise<DealerQuoteResponse> {
  return sendOrder<DealerQuoteResponse>("/api/cabinet/orders", {
    submitId,
    notes: notes.trim() || undefined,
    dryRun: dryRun || undefined,
    urgent: urgent || undefined,
    lines: lines.map(toDealerLine),
  });
}

/**
 * Dealer edit of an own order: `PUT /api/cabinet/orders/:id` with the
 * wizard's update lines (existing files by id, new ones uploaded). With
 * `dryRun` the server only prices them. Throws an Error whose message is the
 * server's error code (`order_locked`, …).
 */
async function putDealerOrderEdit(
  orderId: string,
  lines: AdminOrderUpdateLineInput[],
  notes: string,
  dryRun: boolean,
  urgent?: boolean,
  baseLineIds?: string[],
  /** Version the form was opened with; a price preview needs none. */
  baseVersion?: string,
): Promise<DealerQuoteResponse> {
  const res = await fetch(`/api/cabinet/orders/${orderId}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      notes: notes.trim() || null,
      dryRun: dryRun || undefined,
      urgent,
      baseLineIds,
      baseVersion,
      lines: lines.map((line) => {
        const out: AdminOrderUpdateLineInput = { ...line };
        delete out.customerType;
        delete out.designId;
        delete out.manualLineTotalMdl;
        delete out.manualUnitPriceMdl;
        return out;
      }),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as DealerQuoteResponse;
  if (!res.ok) {
    const artwork = artworkProblemOf(body);
    if (artwork) throw new ArtworkSizeError(artwork);
    const changed = orderChangedSaveError(body);
    if (changed) throw changed;
    // «invalid_lines» only says that `error` is about the lines.
    throw new Error((body.code === "invalid_lines" ? body.error : body.code) ?? body.error ?? "Failed to update order");
  }
  return body;
}

type LfWizardErrCopy = {
  orderFilesChanged: string;
  lfPackDoesNotFit: string;
  lfPackQuantityTooLarge: (max: number) => string;
  lfContourCut: Pick<
    TranslationDictionary["admin"]["newOrderPage"]["lfContourCut"],
    "tooBig" | "tooSmall" | "linesStartedRetry"
  >;
};

function formatLfAdminOrderSaveError(
  err: unknown,
  copy: LfWizardErrCopy,
  dtfErrors: Record<DtfErrorCode, string>,
  uvErrors: Record<UvErrorCode, string>,
  sublimationErrors: Record<SublimationErrorCode, string>,
): string {
  const msg = err instanceof Error ? err.message : "";
  if (isDtfErrorCode(msg)) return dtfErrors[msg];
  if (isUvErrorCode(msg)) return uvErrors[msg];
  if (isSublimationErrorCode(msg)) return sublimationErrors[msg];
  const giftSetErrors: Record<string, string> = useLanguageStore.getState().t.giftSet.errors;
  if (Object.hasOwn(giftSetErrors, msg)) return giftSetErrors[msg]!;
  const packErrors: Record<string, string> = useLanguageStore.getState().t.postcardPack.errors;
  if (packErrors[msg]) return packErrors[msg];
  if (msg === "too_many_order_lines" || msg === "Too many positions") return useLanguageStore.getState().t.orderSend.tooManyLines(MAX_WIZARD_SLOTS);
  if (msg === "lf_pack_does_not_fit") return copy.lfPackDoesNotFit;
  if (msg === "lf_contour_cut_does_not_fit") {
    const max = lfContourCutMaxPieceMm();
    return copy.lfContourCut.tooBig(max.widthMm / 10, max.heightMm / 10, LF_CUT_FRAME_WIDTH_MM / 10, LF_CUT_FRAME_DEFAULT_LENGTH_MM / 10);
  }
  if (msg === LF_CUT_LINES_STARTED_CODE) return copy.lfContourCut.linesStartedRetry;
  if (msg === ORDER_FILES_CHANGED_CODE) return copy.orderFilesChanged;
  if (msg === "lf_contour_cut_too_small") return copy.lfContourCut.tooSmall(LF_CONTOUR_CUT_MIN_SIDE_MM);
  if (msg === "lf_pack_quantity_too_large")
    return copy.lfPackQuantityTooLarge(LF_ROLL_PACK_MAX_QUANTITY);
  return msg || "Failed to save order";
}

function lfPricingFromSlotInputs(opts: {
  mat: AdminLargeFormatMaterialJson;
  printWidthCm: number;
  printHeightCm: number;
  quantity: number;
  customerType: LargeFormatCustomerType;
  /** When set, locks line total to `unitPriceMdl × quantity` (preset wins over ink/min uplift). */
  sizePreset?: { unitPriceMdl: number } | null;
  /** When set, aligns wizard pricing/stock econ with persisted order/server (ink markup + margins). */
  printEconomics: null | {
    inkMlPerSqmLargeFormatRoll: number;
    avgInkCostPerMlMdl: number;
    lfInkRetailMarkupMultiplier: number;
    lfInkDealerMarkupMultiplier: number;
    /** «Резка по контуру» settings (frame length, fee rates). */
    lfContourCut?: LfContourCutSettings;
  };
  /** Production setting: bump line total to at least this (MDL, 0 = off). From print-economics / accounting. */
  lfMinimumLineTotalMdl: number;
  /**
   * «Резка по контуру»: metres = frames × 0.37 and the cut fee on top (after the
   * retail minimum), as `resolveLargeFormatLine` on the server.
   */
  contourCut?: LfContourCutInput | null;
  /** Cut settings (frame length, fee rates); absent = defaults. */
  contourCutSettings?: LfContourCutSettings | null;
}):
  | {
      ok: true;
      printableWidthCm: number;
      pricing: LfMaterialPricingResult;
      layout: LargeFormatRollPackLayout;
      rollEconomics: LfRollOrderEconomicsResult | null;
      inkSellPerSqmMdl: number;
      minimumLineUpliftMdl: number;
      lfMinimumLineFloorMdl: number | null;
      /** Sheet material (VATMAN A1): sheets used, price per sheet; `layout` is the first sheet. */
      sheet?: { layout: LfSheetLayoutPersisted; pricePerSheetMdl: number; label: string };
      /** «Резка по контуру»: frames, cut metres and the fee included in `pricing.totalSellPrice`. */
      contourCut?: LfContourCutQuote;
    }
  | { ok: false; code: "does_not_fit" | "quantity_too_large" } {
  if (opts.mat.materialForm === "sheet") {
    // Whole sheets × price per sheet (or preset × qty), as the server's `resolveLargeFormatLine`.
    if (!opts.mat.sheet) return { ok: false, code: "does_not_fit" };
    const pe = opts.printEconomics;
    const res = computeLfSheetLine({
      sheet: opts.mat.sheet,
      material: {
        // Prices already resolved by the catalog JSON; the cost only feeds the profit lines.
        retailPricePerSheet: opts.mat.effectiveRetailPricePerSheet,
        dealerPricePerSheet: opts.mat.effectiveDealerPricePerSheet,
        avgCostPerSheet: opts.mat.costPerSheet,
        catalogCostPerSheet: opts.mat.costPerSheet ?? 0,
      },
      production: {
        lfRetailMarkupMultiplier: 0,
        lfDealerMarkupMultiplier: 0,
        lfMinimumLineTotalMdl: Number.isFinite(opts.lfMinimumLineTotalMdl) ? opts.lfMinimumLineTotalMdl : 0,
        inkMlPerSqmLargeFormatRoll: pe?.inkMlPerSqmLargeFormatRoll ?? 0,
      },
      avgInkCostPerMlMdl: pe?.avgInkCostPerMlMdl ?? 0,
      printWidthCm: opts.printWidthCm,
      printHeightCm: opts.printHeightCm,
      quantity: opts.quantity,
      customerType: opts.customerType,
      presetUnitPriceMdl: opts.sizePreset?.unitPriceMdl ?? null,
    });
    if (!res.ok) return { ok: false, code: res.code === "quantity_too_large" ? "quantity_too_large" : "does_not_fit" };
    const minFloor =
      opts.customerType !== "dealer" && opts.lfMinimumLineTotalMdl > 0 ? Math.round(opts.lfMinimumLineTotalMdl) : 0;
    return {
      ok: true,
      printableWidthCm: lfSheetPrintableCm(opts.mat.sheet).widthCm,
      pricing: res.pricing,
      layout: lfSheetLayoutAsRollPreview(res.layout),
      rollEconomics: pe ? res.economics : null,
      inkSellPerSqmMdl: 0,
      minimumLineUpliftMdl: res.minimumLineUpliftMdl,
      lfMinimumLineFloorMdl: res.minimumLineUpliftMdl > 0 && minFloor > 0 ? minFloor : null,
      sheet: {
        layout: res.layout,
        pricePerSheetMdl: res.pricePerSheetMdl,
        label: lfSheetsCountRu(res.layout.sheetsCount, opts.mat.sheet),
      },
    };
  }
  const printableM = resolveEffectivePrintableWidthMeters({
    printableWidthMeters: opts.mat.printableWidthMeters,
    rollWidthMeters: opts.mat.rollWidthMeters,
  });
  const printableWidthCm = printableM * 100;
  // Canvas adds a mirrored gallery-wrap margin (4 cm/side): price, packing and
  // ink economics use the wrapped size while the entered size is the face.
  const galleryWrapCm = resolveGalleryWrapCm(opts.mat.name);
  const effPrintWidthCm = opts.printWidthCm + 2 * galleryWrapCm;
  const effPrintHeightCm = opts.printHeightCm + 2 * galleryWrapCm;
  // Cut lines: stickers on 370 mm frames across the roll — the pack only checks one piece fits.
  const cutQuote = opts.contourCut
    ? quoteLfContourCut({
        printWidthCm: opts.printWidthCm,
        printHeightCm: opts.printHeightCm,
        quantity: opts.quantity,
        customerType: opts.customerType,
        input: opts.contourCut,
        prod: opts.contourCutSettings ?? {},
      })
    : null;
  if (opts.contourCut && !cutQuote) return { ok: false, code: "does_not_fit" };
  const pack = computeLargeFormatRollLayout({
    printableWidthCm,
    nominalRollWidthMeters: Number(opts.mat.rollWidthMeters),
    printWidthCm: effPrintWidthCm,
    printHeightCm: effPrintHeightCm,
    quantity: cutQuote ? 1 : opts.quantity,
  });
  if (!pack.ok) return { ok: false, code: pack.code };
  const lineLinearMeters = cutQuote ? cutQuote.linearMeters : pack.layout.calculatedLinearMeters;
  const effCostLm = effectiveLfMaterialCostPerLinearMeterMdl({
    catalogCostPerLm: opts.mat.costPerLinearMeter,
    avgCostPerLm: opts.mat.avgPurchaseCostPerLinearMeter,
  });
  const pricingMat = computeLargeFormatLinePricing({
    calculatedLinearMeters: lineLinearMeters,
    customerType: opts.customerType,
    material: {
      costPerLinearMeter: effCostLm,
      finalRetailPricePerLinearMeter: opts.mat.effectiveRetailPricePerLinearMeter ?? 0,
      finalDealerPricePerLinearMeter: opts.mat.effectiveDealerPricePerLinearMeter ?? 0,
      dealerPricePerLinearMeter: opts.mat.dealerPricePerLinearMeter,
      retailPricePerLinearMeter: opts.mat.retailPricePerLinearMeter,
      dealerPrintPricePerLinearMeter: opts.mat.dealerPrintPricePerLinearMeter,
      retailPrintPricePerLinearMeter: opts.mat.retailPrintPricePerLinearMeter,
    },
  });

  let pricing = pricingMat;
  let econCostsAfterInk: ReturnType<typeof computeLfRollOrderEconomics> | null = null;
  let rollEconomics: LfRollOrderEconomicsResult | null = null;
  let inkSellPerSqmMdl = 0;
  let minimumLineUpliftMdl = 0;
  let lfMinimumLineFloorMdl: number | null = null;

  const pe = opts.printEconomics;
  /** Compute ink COGS economics regardless of preset (for accounting/profit display). */
  if (
    pe &&
    Number.isFinite(pe.inkMlPerSqmLargeFormatRoll) &&
    pe.inkMlPerSqmLargeFormatRoll >= 0 &&
    Number.isFinite(pe.avgInkCostPerMlMdl) &&
    pe.avgInkCostPerMlMdl >= 0
  ) {
    const econCosts = computeLfRollOrderEconomics({
      printWidthCm: effPrintWidthCm,
      printHeightCm: effPrintHeightCm,
      quantity: opts.quantity,
      calculatedLinearMeters: lineLinearMeters,
      rollWidthMeters: Number(opts.mat.rollWidthMeters),
      effectiveMaterialCostPerLinearMeterMdl: effCostLm,
      inkMlPerSqm: pe.inkMlPerSqmLargeFormatRoll,
      avgInkCostPerMlMdl: pe.avgInkCostPerMlMdl,
      totalSellPriceMdl: pricingMat.materialSellPrice,
    });
    econCostsAfterInk = econCosts;

    if (opts.sizePreset && opts.sizePreset.unitPriceMdl > 0) {
      /** Preset wins: lock total = unit × qty, skip ink markup merge + min uplift. */
      pricing = applyLfSizePresetOverride({
        pricing: pricingMat,
        presetPriceMdl: opts.sizePreset.unitPriceMdl,
        quantity: opts.quantity,
        inkCostMdl: econCosts.inkCostMdl,
      });
    } else {
      const inkMarkupSlice = {
        lfInkRetailMarkupMultiplier: Number.isFinite(pe.lfInkRetailMarkupMultiplier)
          ? Math.max(0, pe.lfInkRetailMarkupMultiplier)
          : 0,
        lfInkDealerMarkupMultiplier: Number.isFinite(pe.lfInkDealerMarkupMultiplier)
          ? Math.max(0, pe.lfInkDealerMarkupMultiplier)
          : 0,
      };
      const inkSell = computeLfInkSellPriceMdl(
        econCosts.inkCostMdl,
        opts.customerType,
        inkMarkupSlice,
      );
      pricing = mergeLfPricingWithInkSell(pricingMat, inkSell);
      inkSellPerSqmMdl =
        econCosts.usefulAreaSqm > 1e-9 ? roundMoneyMdl(inkSell / econCosts.usefulAreaSqm) : 0;
    }
  } else if (opts.sizePreset && opts.sizePreset.unitPriceMdl > 0) {
    /** Preset without ink economics: still lock total. */
    pricing = applyLfSizePresetOverride({
      pricing: pricingMat,
      presetPriceMdl: opts.sizePreset.unitPriceMdl,
      quantity: opts.quantity,
    });
  }

  /** Minimum line uplift only applies when no preset is locked. */
  if (!opts.sizePreset || !(opts.sizePreset.unitPriceMdl > 0)) {
    // Dealers are exempt from the per-line minimum total (best price), mirroring
    // the server core `resolveLargeFormatLine`. Retail keeps the floor.
    const minFloor =
      opts.customerType !== "dealer" &&
      Number.isFinite(opts.lfMinimumLineTotalMdl) &&
      opts.lfMinimumLineTotalMdl > 0
        ? Math.round(opts.lfMinimumLineTotalMdl)
        : 0;
    const { pricing: pricingAfterMin, upliftMdl } =
      applyLfMinimumLineSellTotalMdl(pricing, minFloor);

    pricing = pricingAfterMin;
    minimumLineUpliftMdl = upliftMdl;
    lfMinimumLineFloorMdl = upliftMdl > 0 && minFloor > 0 ? minFloor : null;
  }
  // Cut fee on top of the print (after the retail minimum), as the server.
  if (cutQuote) pricing = { ...pricing, totalSellPrice: pricing.totalSellPrice + cutQuote.feeMdl };

  if (econCostsAfterInk !== null) {
    rollEconomics = lfRollEconomicsWithRevenueMargin(
      econCostsAfterInk,
      pricing.totalSellPrice,
    );
  }

  return {
    ok: true,
    printableWidthCm,
    pricing,
    layout: pack.layout,
    rollEconomics,
    inkSellPerSqmMdl,
    minimumLineUpliftMdl,
    lfMinimumLineFloorMdl,
    ...(cutQuote ? { contourCut: cutQuote } : {}),
  };
}

/**
 * Locate the active preset for a slot and return its per-piece price for the
 * chosen customer type. Returns null when no preset applies or the picked one
 * is not usable (deleted / inactive / wrong material).
 *
 * Without a picked preset, a typed size that is on the material's price list
 * counts as that preset (`auto: true`) — «прайс главнее», exactly as the
 * server (`findMatchingLfSizePreset` in `resolveLargeFormatLine` and before
 * same-material pooling): one concrete material, no «Резка по контуру», no
 * roll-up / X-banner set. Never for a dealer: dealers are billed per metre
 * (`lfSizePresetsApplyTo`), the size list only fills width / height.
 */
function lfActivePresetForSlot(
  a: SlotAssign,
  lfById: Map<string, AdminLargeFormatMaterialJson>,
): null | { unitPriceMdl: number; widthCm: number; heightCm: number; presetId: string; auto: boolean } {
  if (!a.lfMaterialId || !lfSizePresetsApplyTo(a.lfCustomerType)) return null;
  const m = lfById.get(a.lfMaterialId);
  const list = m?.sizePresets ?? [];
  let found = a.lfSizePresetId ? list.find((p) => p.id === a.lfSizePresetId && p.isActive) : undefined;
  if (!a.lfSizePresetId) {
    const sel = parseSelectionValue(a.lfSelectionValue ?? `material:${a.lfMaterialId}`);
    const eligible = lfLineMayMatchSizePreset({
      largeFormatMaterialId: sel.type === "material" ? a.lfMaterialId : null,
      materialFamilyKey: sel.type === "family" ? sel.id : null,
      contourCut: a.lfContourCut ?? null,
      lfKit: a.lfExtras?.kit ?? null,
    });
    if (eligible) {
      const w = parseFloat(a.lfPrintWidthCmStr.replace(",", "."));
      const h = parseFloat(a.lfPrintHeightCmStr.replace(",", "."));
      found = findMatchingLfSizePreset(list, w, h, a.lfCustomerType) ?? undefined;
    }
  }
  if (!found) return null;
  const unit = a.lfCustomerType === "dealer" ? found.dealerPriceMdl : found.retailPriceMdl;
  return {
    unitPriceMdl: Math.max(0, Math.round(unit)),
    widthCm: found.widthCm,
    heightCm: found.heightCm,
    presetId: found.id,
    auto: !a.lfSizePresetId,
  };
}

/** The slot's wide-format price calculation, or null while material / size / copies are incomplete. */
function lfSlotPricing(
  a: SlotAssign,
  lfById: Map<string, AdminLargeFormatMaterialJson>,
  lfItems: AdminLargeFormatMaterialJson[],
  lfPrintEconomics: Parameters<typeof lfPricingFromSlotInputs>[0]["printEconomics"],
  lfMinimumLineTotalMdl: number,
): { lf: ReturnType<typeof lfPricingFromSlotInputs>; w: number; h: number; q: number } | null {
  if (a.productType !== "large_format_print") return null;
  if (!a.lfMaterialId && !a.lfSelectionValue) return null;
  const m = lfAdminPreviewMaterial(a, lfItems);
  if (!m) return null;
  const q = parseAdminCopiesInput(a.copiesStr);
  if (q === null || q < 1) return null;
  const w = parseFloat(a.lfPrintWidthCmStr.replace(",", "."));
  const h = parseFloat(a.lfPrintHeightCmStr.replace(",", "."));
  if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) return null;
  // Use billing roll id for preset lookup when family-resolved.
  const aForPreset = { ...a, lfMaterialId: m.id };
  const preset = lfActivePresetForSlot(aForPreset, lfById);
  const lf = lfPricingFromSlotInputs({
    mat: m,
    printWidthCm: w,
    printHeightCm: h,
    quantity: q,
    customerType: a.lfCustomerType,
    sizePreset: preset ? { unitPriceMdl: preset.unitPriceMdl } : null,
    printEconomics: lfPrintEconomics,
    lfMinimumLineTotalMdl,
    contourCut: a.lfContourCut ?? null,
    contourCutSettings: lfPrintEconomics?.lfContourCut ?? null,
  });
  return { lf, w, h, q };
}

/** The slot's picked size preset as it prices the line: none for a dealer (billed per metre). */
function lfSlotPresetId(a: Pick<SlotAssign, "lfCustomerType" | "lfSizePresetId">): string | null {
  return lfSizePresetIdForPricing({ customerType: a.lfCustomerType, lfSizePresetId: a.lfSizePresetId });
}

/**
 * Dealer mode: the `/api/large-format-quote` request that prices this row (or a
 * merged cut line on `quantity` pieces) — the server price, so the preview
 * matches what is stored without the bundle carrying ink costs. Null when the
 * row is incomplete, has a manual price or a roll-up set (fixed price). Banner
 * finishing is not sent: it goes on top of this print price (`withRowLfExtrasMdl`).
 */
function dealerLfQuoteRequest(a: SlotAssign, quantity?: number): Record<string, unknown> | null {
  if (a.productType !== "large_format_print") return null;
  if (a.linePriceStr.trim() !== "" || a.lfExtras?.kit) return null;
  const sel = parseSelectionValue(a.lfSelectionValue ?? (a.lfMaterialId ? `material:${a.lfMaterialId}` : null));
  if (!sel.id || (sel.type !== "material" && sel.type !== "family")) return null;
  const q = quantity ?? parseAdminCopiesInput(a.copiesStr);
  const w = parseFloat(a.lfPrintWidthCmStr.replace(",", "."));
  const h = parseFloat(a.lfPrintHeightCmStr.replace(",", "."));
  if (q == null || q < 1 || !Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) return null;
  return {
    ...(sel.type === "family" ? { materialFamilyKey: sel.id } : { largeFormatMaterialId: sel.id }),
    printWidthCm: w,
    printHeightCm: h,
    quantity: q,
    lfSizePresetId: lfSlotPresetId(a),
    ...(a.lfContourCut ? { contourCut: a.lfContourCut } : {}),
  };
}

/** Print price of a row (shared roll layout / server quote) + its banner finishing. */
function withRowLfExtrasMdl(a: SlotAssign, printTotalMdl: number): number {
  return lfLineTotalWithExtrasMdl(
    printTotalMdl,
    {
      widthCm: parseFloat(a.lfPrintWidthCmStr.replace(",", ".")),
      heightCm: parseFloat(a.lfPrintHeightCmStr.replace(",", ".")),
      quantity: parseAdminCopiesInput(a.copiesStr) ?? 1,
    },
    a.lfExtras,
  );
}

function lfComputedLineTotalMdl(
  a: SlotAssign,
  lfById: Map<string, AdminLargeFormatMaterialJson>,
  lfItems: AdminLargeFormatMaterialJson[],
  lfPrintEconomics: Parameters<typeof lfPricingFromSlotInputs>[0]["printEconomics"],
  lfMinimumLineTotalMdl: number,
): number {
  const r = lfSlotPricing(a, lfById, lfItems, lfPrintEconomics, lfMinimumLineTotalMdl);
  if (!r || !r.lf.ok) return 0;
  return lfLineTotalWithExtrasMdl(r.lf.pricing.totalSellPrice, { widthCm: r.w, heightCm: r.h, quantity: r.q }, a.lfExtras);
}

/**
 * Keeps the size preset valid for the row's sheet product: switching between
 * business cards and flyers falls back to the new product's default size.
 */
function withSheetProductPreset(a: SlotAssign): SlotAssign {
  if (!isSheetProductType(a.productType)) return a;
  // A «Пакет файлов» switched to another type is refused there: its size waits for the way back.
  if (a.cardPack && a.productType !== "postcard") return a;
  if (isSheetProductPresetFor(a.productType, a.bcPresetId)) return a;
  return { ...a, bcPresetId: sheetProductConfig(a.productType).defaultPresetId };
}

/** Finished card size the row describes, or null while the custom pair is blank. */
function bcAssignTrimSize(
  a: SlotAssign,
): { trimWidthCm: number; trimHeightCm: number } | null {
  if (!isSheetProductType(a.productType)) return null;
  if (a.productType === "sticker_sheet") {
    const mm = a.sticker ? stickerDraftSizeMm(a.sticker) : null;
    return mm ? { trimWidthCm: mm.widthMm / 10, trimHeightCm: mm.heightMm / 10 } : null;
  }
  if (a.productType === "postcard" && a.postcard?.wholeSheet) {
    const spec = POSTCARD_SHEET_FORMAT_SPECS[a.postcard.format];
    return { trimWidthCm: spec.widthCm, trimHeightCm: spec.heightCm };
  }
  const config = sheetProductConfig(a.productType);
  const preset = findSheetProductPreset(a.productType, a.bcPresetId);
  if (preset) {
    return {
      trimWidthCm: preset.trimWidthCm,
      trimHeightCm: preset.trimHeightCm,
    };
  }
  const trimWidthCm = Number.parseFloat(a.bcTrimWidthStr.replace(",", "."));
  const trimHeightCm = Number.parseFloat(a.bcTrimHeightStr.replace(",", "."));
  const inRange = (cm: number): boolean =>
    Number.isFinite(cm) &&
    cm >= config.minSideCm &&
    cm <= config.maxSideCm;
  if (!inRange(trimWidthCm) || !inRange(trimHeightCm)) return null;
  return { trimWidthCm, trimHeightCm };
}

/**
 * How the row's card sits on its paper, independent of the run size. `null`
 * until paper and size are both set, or when the card does not fit the sheet.
 */
function bcSlotLayout(
  a: SlotAssign,
  paperById: Map<string, AdminSheetPaperJson>,
): {
  paper: AdminSheetPaperJson;
  trim: { trimWidthCm: number; trimHeightCm: number };
  layout: BusinessCardSheetLayout;
} | null {
  if (!isSheetProductType(a.productType)) return null;
  const paper = a.bcSheetPaperId ? paperById.get(a.bcSheetPaperId) : undefined;
  if (!paper) return null;
  const trim = bcAssignTrimSize(a);
  if (!trim) return null;
  if (a.productType === "sticker_sheet") {
    const layout = computeStickerSheetLayout({
      format: a.sticker?.format ?? "A3+",
      widthMm: trim.trimWidthCm * 10,
      heightMm: trim.trimHeightCm * 10,
      marginMm: wizardStickerSettings.marginMm,
      gapMm: wizardStickerSettings.gapMm,
      cut: a.sticker?.cut ?? true,
      shape: a.sticker?.shape,
      kaymaMm: a.sticker ? stickerDraftCutOf(a.sticker).kaymaMm : 0,
    });
    return layout.cardsPerSheet > 0 ? { paper, trim, layout } : null;
  }
  if (a.productType === "postcard") {
    const layout = postcardSlotLayout(a, trim, paper)?.layout;
    return layout && layout.cardsPerSheet > 0 ? { paper, trim, layout } : null;
  }
  const layout = computeBusinessCardSheetLayout({
    sheetWidthCm: paper.sheetWidthCm,
    sheetHeightCm: paper.sheetHeightCm,
    ...sheetFootprintFromTrim(
      trim.trimWidthCm,
      trim.trimHeightCm,
      sheetProductConfig(a.productType).bleedCm,
    ),
  });
  return layout.cardsPerSheet > 0 ? { paper, trim, layout } : null;
}

/**
 * Edit mode, run unchanged: the row still costs what the line was sold at, and
 * a postcard keeps the sheet it was laid out on (the server keeps both).
 */
function bcStoredFor(
  a: SlotAssign,
  trim: { trimWidthCm: number; trimHeightCm: number },
  quantity: number,
): BcStoredPricing | null {
  const st = a.bcStored;
  if (
    !st ||
    st.productType !== a.productType ||
    st.sheetPaperId !== a.bcSheetPaperId ||
    st.quantity !== quantity ||
    st.sides !== a.bcSides ||
    st.customerType !== a.lfCustomerType ||
    Math.abs(st.trimWidthCm - trim.trimWidthCm) >= 0.001 ||
    Math.abs(st.trimHeightCm - trim.trimHeightCm) >= 0.001
  ) {
    return null;
  }
  if (a.productType === "sticker_sheet") {
    const cut = a.sticker ? stickerDraftCutOf(a.sticker) : null;
    const same =
      st.sticker != null &&
      a.sticker != null &&
      cut != null &&
      st.sticker.shape === a.sticker.shape &&
      st.sticker.cut === a.sticker.cut &&
      st.sticker.format === a.sticker.format &&
      (st.sticker.cutMode ?? "shape") === cut.mode &&
      (st.sticker.kaymaMm ?? 0) === cut.kaymaMm &&
      (st.sticker.pooled === true) === (a.sticker.pooled === true) &&
      (st.sticker.sizesKey ?? "") === stickerRowSizesKey(a);
    return same ? st : null;
  }
  if (a.productType === "postcard") {
    // A pack is priced by the sheets of its plan, counted on the sheet it was sold on.
    const packSheets = a.cardPack
      ? postcardPackSheetCount(planPostcardPack({ ...cardPackData(a.cardPack), perSheet: st.cardsPerSheet }))
      : undefined;
    const same =
      st.postcardKey != null &&
      st.postcardKey === postcardPricingKey(a.postcard) &&
      (a.cardPackLocked ||
        (st.packSheets === packSheets && (st.packSpiral ?? "") === postcardSpiralKey(a.cardPack && cardPackData(a.cardPack), st.sheetPaperGsm))) &&
      postcardSamePriceItem(a, st, trim);
    return same ? st : null;
  }
  if (a.productType === "flyer") return (st.flyerLamination ?? "none") === (a.flyerLamination ?? "none") ? st : null;
  return st;
}

/**
 * The purpose is only a label while neither the stored line nor the row is
 * priced by «Исключения из формулы» (the server's `keepStoredSheetLinePricing`).
 */
function postcardSamePriceItem(
  a: SlotAssign,
  st: BcStoredPricing,
  trim: { trimWidthCm: number; trimHeightCm: number },
): boolean {
  const purpose = a.postcard?.purpose;
  if (st.postcardPurpose == null || purpose == null || purpose === st.postcardPurpose) return true;
  const now = sheetPriceException({
    priceItem: purpose,
    customerType: a.lfCustomerType,
    sides: a.bcSides,
    wholeSheet: a.postcard?.wholeSheet ? "A4+" : null,
    paper: st.a3NativePaper
      ? { retailPricePerSheet: 0, dealerPricePerSheet: 0, sheetWidthCm: 32, sheetHeightCm: 45 }
      : { retailPricePerSheet: 0, dealerPricePerSheet: 0 },
    settings: wizardPostcardSettings,
    ...trim,
    finishing: { lamination: a.postcard?.lamination ?? "none" },
  });
  return !st.exception && !now;
}

/**
 * The sheet a postcard row prints on, and its grid: the one the price picks
 * (A4+ / A3+, whichever is cheaper), the chosen one for a whole sheet, the
 * stored one while a stored line is unchanged. Null when the item fits none.
 */
function postcardSlotLayout(
  a: SlotAssign,
  trim: { trimWidthCm: number; trimHeightCm: number },
  paper: AdminSheetPaperJson,
): { format: PostcardSheetFormat; layout: BusinessCardSheetLayout } | null {
  const d = a.postcard ?? defaultPostcardDraft();
  const quantity = a.cardPack ? cardPackPieces(a.cardPack) : (parseAdminCopiesInput(a.copiesStr) ?? 0);
  const stored = bcStoredFor(a, trim, quantity)?.postcardFormat;
  if (stored) {
    return { format: stored, layout: computePostcardLayout({ format: stored, ...trim, wholeSheet: d.wholeSheet, figuredCut: false }) };
  }
  return pricePostcardRun({
    ...postcardBuildInput(a, d, { paper, trim }),
    sides: a.bcSides,
    // The run is not typed yet: the sheet of a single piece.
    quantity: Math.max(1, quantity),
    pack: a.cardPack ? cardPackData(a.cardPack) : null,
  });
}

/** Sheet a postcard row prints on; the draft's until size and paper are known. */
function postcardEffectiveFormat(a: SlotAssign, paper: AdminSheetPaperJson | null | undefined): PostcardSheetFormat {
  const d = a.postcard ?? defaultPostcardDraft();
  const trim = paper ? bcAssignTrimSize(a) : null;
  return (paper && trim ? postcardSlotLayout(a, trim, paper)?.format : null) ?? (paper?.a3Native ? "A3+" : d.format);
}

/**
 * Rewrites the row's run so the field itself shows whole sheets. `refit` is for
 * a new sheet capacity (nearest sheet); otherwise the typed run is rounded up.
 * Leaves the row alone while the size is incomplete or the input is not a number.
 */
function bcWithWholeSheetQuantity(
  a: SlotAssign,
  paperById: Map<string, AdminSheetPaperJson>,
  mode: "round_up" | "refit",
): SlotAssign {
  const imposed = bcSlotLayout(a, paperById);
  const typed = parseAdminCopiesInput(a.copiesStr);
  if (!imposed || typed === null || !isSheetProductType(a.productType)) return a;
  // Stickers: any run in pieces (or whole sheets typed in «листов»). Postcards: exact pieces.
  if (a.productType === "sticker_sheet" || a.productType === "postcard") return a;
  // A shop pack (100, 200…) of retail cards stays as typed.
  if (isBusinessCardPackRun(a.productType, a.lfCustomerType, typed)) return a;
  const { cardsPerSheet } = imposed.layout;
  const quantity =
    mode === "refit"
      ? refitQuantityToWholeSheets(typed, cardsPerSheet)
      : snapQuantityToWholeSheets(typed, cardsPerSheet);
  const copiesStr = String(
    Math.min(quantity, sheetProductConfig(a.productType).maxQuantity),
  );
  return copiesStr === a.copiesStr ? a : { ...a, copiesStr };
}

/**
 * Sheet geometry of a business-card row: the imposition, the run rounded up to
 * whole sheets and the sheets it consumes. Returns `null` when the row is not
 * yet resolvable (no paper, bad run size, or the card does not fit the sheet).
 */
function bcSlotGeometry(
  a: SlotAssign,
  paperById: Map<string, AdminSheetPaperJson>,
): {
  paper: AdminSheetPaperJson;
  trim: { trimWidthCm: number; trimHeightCm: number };
  layout: BusinessCardSheetLayout;
  /** Run after rounding up to fill whole sheets. */
  quantity: number;
  sheetsUsed: number;
} | null {
  const imposed = bcSlotLayout(a, paperById);
  if (!imposed) return null;
  const { paper, trim, layout } = imposed;

  const typedQuantity = parseAdminCopiesInput(a.copiesStr);
  if (typedQuantity === null || typedQuantity < 1) return null;
  if (a.productType === "sticker_sheet") {
    const pieces = a.sticker ? stickerDraftPieces(a.sticker, typedQuantity, layout.cardsPerSheet) : null;
    if (pieces === null) return null;
    // A pack of different sizes: the pages of its own layout.
    const mixed = stickerRowMixedLayout(a);
    if (mixed) return mixed.unfit.length > 0 ? null : { paper, trim, layout, quantity: pieces, sheetsUsed: mixed.sheets };
    // A4+ goes in pairs (sheets rounded up to even).
    const sheetsUsed = stickerSheetsForQuantity(pieces, layout.cardsPerSheet, a.sticker!.format);
    return { paper, trim, layout, quantity: pieces, sheetsUsed };
  }
  // Postcards: the run exactly as typed (pieces, or sheets for a whole sheet).
  if (a.productType === "postcard" && a.cardPack) {
    // «Пакет файлов»: the plan of its sets decides the sheets.
    const pack = cardPackData(a.cardPack);
    const sheetsUsed = postcardPackSheetCount(planPostcardPack({ ...pack, perSheet: layout.cardsPerSheet }));
    return { paper, trim, layout, quantity: cardPackPieces(a.cardPack), sheetsUsed };
  }
  if (a.productType === "postcard") {
    return { paper, trim, layout, quantity: typedQuantity, sheetsUsed: sheetsForQuantity(typedQuantity, layout.cardsPerSheet) };
  }

  const quantity = isSheetProductType(a.productType) && isBusinessCardPackRun(a.productType, a.lfCustomerType, typedQuantity)
    ? typedQuantity
    : snapQuantityToWholeSheets(typedQuantity, layout.cardsPerSheet);
  return {
    paper,
    trim,
    layout,
    quantity,
    sheetsUsed: sheetsForQuantity(quantity, layout.cardsPerSheet),
  };
}

/** A business-card artwork face: a fresh upload, or the id of a stored file. */
type BcArtworkKey = File | string;

/** Artwork faces a business-card row currently holds; the reverse only when double-sided. */
function bcArtworkKeys(
  slot: AdminWizardSlot,
  a: SlotAssign,
): { front: BcArtworkKey | null; back: BcArtworkKey | null } {
  // «Пакет файлов» checks its own files (`PostcardPackEditor`).
  if (a.cardPack || a.cardPackLocked) return { front: null, back: null };
  return {
    front: slot.file ?? slot.existingFile?.id ?? (slot.reuse ? resolveR2Key(slot.reuse.fileUrl) : null),
    back:
      a.bcSides === "two"
        ? (a.bcBackFile ?? a.bcBackExistingFile?.id ?? (a.bcBackReuse ? resolveR2Key(a.bcBackReuse.fileUrl) : null))
        : null,
  };
}

/**
 * Bleed verdict for one face against the row's chosen size. `null` when there
 * is nothing to judge yet: no file for that face, or no valid card size.
 */
function bcArtworkVerdict(
  key: BcArtworkKey | null,
  a: SlotAssign,
  sizes: ReadonlyMap<BcArtworkKey, BusinessCardSizeCm | null>,
): BusinessCardArtworkVerdict | null {
  if (key === null || !isSheetProductType(a.productType)) return null;
  // Stickers: no bleed rule, the operator lays them out in Camera Cut.
  if (a.productType === "sticker_sheet") return null;
  // A whole sheet is printed as drawn.
  if (a.productType === "postcard" && a.postcard?.wholeSheet) return null;
  const trim = bcAssignTrimSize(a);
  if (!trim) return null;
  if (!sizes.has(key)) return { kind: "checking" };
  const size = sizes.get(key) ?? null;
  if (size === null) return { kind: "unreadable" };
  return {
    kind: "checked",
    check: checkBusinessCardArtwork(
      size,
      { widthCm: trim.trimWidthCm, heightCm: trim.trimHeightCm },
      sheetProductConfig(a.productType).bleedCm,
    ),
  };
}

/**
 * A face holds the row back while it is still being measured or is proven to
 * miss the bleed. An undecodable file only warns: blocking on a guess would
 * stop formats the workshop can still print. Flyers drawn at the finished
 * size pass: their bleed is generated when the layout is built.
 */
function bcArtworkBlocks(
  verdict: BusinessCardArtworkVerdict | null,
  generatesMissingBleed: boolean,
): boolean {
  if (verdict?.kind === "checking") return true;
  if (verdict?.kind !== "checked" || verdict.check.ok) return false;
  return !(generatesMissingBleed && verdict.check.issue === "no_bleed");
}

/** What the postcard builder prices a row from (the run and the sides aside). */
function postcardBuildInput(
  a: SlotAssign,
  options: PostcardDraft,
  { paper, trim }: { paper: AdminSheetPaperJson; trim: { trimWidthCm: number; trimHeightCm: number } },
): Omit<Parameters<typeof buildPostcardLineData>[0], "sides" | "quantity" | "pack"> {
  return {
    paperSnapshot: {
      id: paper.id,
      name: paper.name,
      // The spirals of a calendar go by it, as on the server.
      gsm: paper.gsm,
      sheetWidthCm: paper.sheetWidthCm,
      sheetHeightCm: paper.sheetHeightCm,
      costPerSheet: paper.costPerSheet,
      retailPricePerSheet: paper.retailPricePerSheet,
      dealerPricePerSheet: paper.dealerPricePerSheet,
      retailPriceTwoSidesPerSheet: paper.retailPriceTwoSidesPerSheet,
      dealerPriceTwoSidesPerSheet: paper.dealerPriceTwoSidesPerSheet,
    },
    avgPaperCostPerSheet: paper.avgPurchaseCostPerSheet,
    presetId: a.bcPresetId as Parameters<typeof buildPostcardLineData>[0]["presetId"],
    trimWidthCm: trim.trimWidthCm,
    trimHeightCm: trim.trimHeightCm,
    options,
    customerType: a.lfCustomerType,
    settings: wizardPostcardSettings,
  };
}

/** The line price of a pack row as its price field shows it; null without a price. */
function cardPackShownTotalMdl(a: SlotAssign, paperById: Map<string, AdminSheetPaperJson>): number | null {
  const manual = parsedLinePriceMdl(a.linePriceStr);
  if (manual != null) return manual;
  const priced = bcSlotPricing(a, paperById);
  return priced && priced.pricePerSheetMdl > 0 ? priced.totalSellPriceMdl : null;
}

/** A «Пакет файлов» both ways: sets on their own sheets, and pooled. */
function cardPackQuotes(
  a: SlotAssign,
  paperById: Map<string, AdminSheetPaperJson>,
): { separate: PostcardPackQuote; mixed: PostcardPackQuote } | null {
  const geo = a.cardPack && a.postcard ? bcSlotGeometry(a, paperById) : null;
  if (!geo) return null;
  const quote = (separateSets: boolean): PostcardPackQuote | null => {
    const row: SlotAssign = { ...a, cardPack: { ...a.cardPack!, separateSets } };
    const sheet = postcardSlotLayout(row, geo.trim, geo.paper);
    if (!sheet) return null;
    const sold = bcStoredFor(row, geo.trim, cardPackPieces(row.cardPack!));
    if (sold) {
      const sheets = planPostcardPack({ ...cardPackData(row.cardPack!), perSheet: sheet.layout.cardsPerSheet });
      return {
        ...sheet,
        sheets,
        sheetsUsed: postcardPackSheetCount(sheets),
        totalMdl: sold.pricePerSheetMdl > 0 ? sold.totalSellPriceMdl : null,
      };
    }
    const q = quotePostcardPack({
      ...postcardBuildInput(a, a.postcard!, geo),
      pack: { ...cardPackData(a.cardPack!), separateSets },
    });
    if (!q.ok) return null;
    return {
      format: sheet.format,
      layout: sheet.layout,
      sheets: q.sheets,
      sheetsUsed: q.sheetsUsed,
      totalMdl: q.data.pricePerSheetMdl > 0 ? q.totalMdl : null,
    };
  };
  const separate = quote(true);
  const mixed = quote(false);
  return separate && mixed ? { separate, mixed } : null;
}

/**
 * Local mirror of the server business-card resolver, so the wizard shows the
 * same line total it will be charged. Returns `null` when the row is not yet
 * priceable (no paper, bad run size, or the card does not fit the sheet).
 */
function bcSlotPricing(
  a: SlotAssign,
  paperById: Map<string, AdminSheetPaperJson>,
): {
  layout: BusinessCardSheetLayout;
  sheetsUsed: number;
  cardsPerSheet: number;
  /** 0 = the paper has no price. */
  pricePerSheetMdl: number;
  totalSellPriceMdl: number;
  /** Run after rounding up to fill whole sheets. */
  quantity: number;
  /** Business cards / flyers: the sheets really printed (`sheetsUsed` is the stored A4+ grid). */
  printed?: { format: SheetFormat; sheets: number; a4Sheets: number };
  /** What the calculated price consists of (absent while the stored sold price is shown). */
  sheetPricing?: SheetLinePricing | null;
  /** A3+-only paper without a two-side price. */
  twoSidesRateFallback?: boolean;
} | null {
  const geo = bcSlotGeometry(a, paperById);
  if (!geo || !isSheetProductType(a.productType)) return null;
  const { paper, layout, quantity, sheetsUsed } = geo;
  const { bleedCm } = sheetProductConfig(a.productType);
  /** The grid on the sheet really printed, for the preview. */
  const gridOn = (format: SheetFormat): BusinessCardSheetLayout =>
    computeBusinessCardSheetLayout({
      sheetWidthCm: SHEET_FORMAT_SPECS[format].widthCm,
      sheetHeightCm: SHEET_FORMAT_SPECS[format].heightCm,
      ...sheetFootprintFromTrim(geo.trim.trimWidthCm, geo.trim.trimHeightCm, bleedCm),
    });

  const st = bcStoredFor(a, geo.trim, quantity);
  if (st) {
    return {
      layout: st.printed?.format === "A3+" ? gridOn("A3+") : layout,
      sheetsUsed,
      cardsPerSheet: layout.cardsPerSheet,
      quantity,
      pricePerSheetMdl: st.pricePerSheetMdl,
      totalSellPriceMdl: st.totalSellPriceMdl,
      printed: st.printed,
      ...(st.exceptionPricing ? { sheetPricing: st.exceptionPricing } : {}),
    };
  }

  if (a.productType === "sticker_sheet" && a.sticker) {
    const built = buildStickerSheetLineData({
      paperSnapshot: {
        id: paper.id,
        name: paper.name,
        sheetWidthCm: paper.sheetWidthCm,
        sheetHeightCm: paper.sheetHeightCm,
        costPerSheet: paper.costPerSheet,
        retailPricePerSheet: paper.retailPricePerSheet,
        dealerPricePerSheet: paper.dealerPricePerSheet,
      },
      avgPaperCostPerSheet: paper.avgPurchaseCostPerSheet,
      shape: a.sticker.shape,
      widthMm: geo.trim.trimWidthCm * 10,
      heightMm: geo.trim.trimHeightCm * 10,
      cut: a.sticker.cut,
      format: a.sticker.format,
      quantityMode: stickerDraftLineQuantityMode(a.sticker),
      quantity,
      customerType: a.lfCustomerType,
      settings: wizardStickerSettings,
      cutModeChoice: a.sticker.cutMode,
      cutModeResolved: a.sticker.cutModeResolved ?? undefined,
      pooled: a.sticker.pooled === true,
      // «Пакет файлов»: each design at its own size (null = the row's).
      designs: a.sticker.pooled
        ? a.sticker.packDesigns?.map((d) => ({ widthMm: d.size?.widthMm, heightMm: d.size?.heightMm, copies: d.copies }))
        : undefined,
    });
    if (!built.ok) return null;
    return {
      layout,
      sheetsUsed: built.data.sheetsUsed,
      cardsPerSheet: built.data.cardsPerSheet,
      quantity,
      pricePerSheetMdl: built.data.pricePerSheetMdl,
      totalSellPriceMdl: built.data.totalSellPriceMdl,
    };
  }

  if (a.productType === "postcard" && a.postcard) {
    const built = buildPostcardLineData({
      ...postcardBuildInput(a, a.postcard, geo),
      sides: a.bcSides,
      quantity,
      pack: a.cardPack ? cardPackData(a.cardPack) : null,
    });
    if (!built.ok) return null;
    return {
      layout,
      sheetsUsed,
      cardsPerSheet: layout.cardsPerSheet,
      quantity,
      pricePerSheetMdl: built.data.pricePerSheetMdl,
      totalSellPriceMdl: built.data.totalSellPriceMdl,
      sheetPricing: built.data.sheetPricing ?? null,
      twoSidesRateFallback: built.data.postcard?.twoSidesRateFallback,
    };
  }

  // The one price of every cut sheet product (`sheetPrice.ts`), as the server and the storefront.
  const price = priceSheetRun({
    trimWidthCm: geo.trim.trimWidthCm,
    trimHeightCm: geo.trim.trimHeightCm,
    quantity,
    sides: a.bcSides,
    customerType: a.lfCustomerType,
    paper,
    settings: wizardPostcardSettings,
    finishing: { lamination: a.productType === "flyer" ? flyerLaminationInput(a) : null },
  });
  if (!price) return null;
  return {
    layout: price.priced && price.sheet.format === "A3+" ? gridOn("A3+") : layout,
    sheetsUsed,
    cardsPerSheet: layout.cardsPerSheet,
    quantity,
    pricePerSheetMdl: price.totalMdl / sheetsUsed,
    totalSellPriceMdl: price.totalMdl,
    ...(price.priced
      ? { sheetPricing: sheetLinePricingOf(price), printed: { format: price.sheet.format, sheets: price.sheet.sheets, a4Sheets: price.sheet.a4Sheets } }
      : { sheetPricing: null }),
  };
}

function effectiveLineTotalMdl(
  a: SlotAssign,
  mugById: Map<string, MugProductOption>,
  nbById: Map<string, NotebookProductOption>,
  penById: Map<string, PenProductOption>,
  lfById: Map<string, AdminLargeFormatMaterialJson>,
  lfItems: AdminLargeFormatMaterialJson[],
  lfPrintEconomics: Parameters<typeof lfPricingFromSlotInputs>[0]["printEconomics"],
  lfMinimumLineTotalMdl: number,
  bcPaperById: Map<string, AdminSheetPaperJson>,
  dtfCatalog: DtfCatalogJson,
  uvCatalog: UvCatalogJson,
  sublimationCatalog: SublimationCatalogJson,
): number {
  if (a.productType === "dtf_apparel") {
    const manualLine = parsedLinePriceMdl(a.linePriceStr);
    if (manualLine !== null) return manualLine;
    const quote = dtfSlotQuote(a, dtfCatalog);
    return quote?.ok ? quote.data.pricing.totalSellPriceMdl : 0;
  }
  if (a.productType === "uv_print") {
    const manualLine = parsedLinePriceMdl(a.linePriceStr);
    if (manualLine !== null) return manualLine;
    const quote = uvSlotQuote(a, uvCatalog);
    return quote?.ok ? quote.data.pricing.totalSellPriceMdl : 0;
  }
  if (a.productType === "sublimation_print") {
    const manualLine = parsedLinePriceMdl(a.linePriceStr);
    if (manualLine !== null) return manualLine;
    const quote = sublimationSlotQuote(a, sublimationCatalog);
    return quote?.ok ? quote.data.pricing.totalSellPriceMdl : 0;
  }
  if (a.productType === "large_format_print") {
    const manualLine = parsedLinePriceMdl(a.linePriceStr);
    if (manualLine !== null) return manualLine;
    return lfComputedLineTotalMdl(a, lfById, lfItems, lfPrintEconomics, lfMinimumLineTotalMdl);
  }
  if (isSheetProductType(a.productType)) {
    const manualLine = parsedLinePriceMdl(a.linePriceStr);
    if (manualLine !== null) return manualLine;
    const pricing = bcSlotPricing(a, bcPaperById);
    // Paper without a price per sheet: not priced (a line minimum alone is no price).
    return pricing && pricing.pricePerSheetMdl > 0 ? pricing.totalSellPriceMdl : 0;
  }
  const cop = parseAdminCopiesInput(a.copiesStr);
  const copN = cop === null ? 0 : cop;
  const parsedUnit = parsedLinePriceMdl(a.linePriceStr);
  const catalogUnit = catalogUnitMdl(a, mugById, nbById, penById, uvCatalog);
  const unit = parsedUnit ?? catalogUnit;
  if (unit === null) return 0;
  // Pens: whole lei (24 × 36.46 = 875, not 875.04).
  if (a.productType === "pen") return penLineTotalMdl(Number(unit), copN);
  return round2(Number(unit) * copN);
}

function resolvedPaperStorageValue(pp: SlotPaperPrint): string {
  // A photo of a listed size, either way round, is that size of the list.
  const listed: string | null = pp.photo ? listedPhotoSize(`${pp.paperType}:${pp.customWidth.trim()}x${pp.customHeight.trim()}`) : null;
  if (listed) return photoPaperType(listed);
  return pp.paperType === "other" &&
    pp.customWidth.trim() &&
    pp.customHeight.trim()
    ? `other:${pp.customWidth.trim()}x${pp.customHeight.trim()}`
    : pp.paperType;
}

/** «Фото» is offered for one picture: not for a link, a PDF or a pack. */
function slotMayBePhoto(s: AdminWizardSlot): boolean {
  const name: string | null = s.linkUrl || isBulkSlot(s) || s.cardPackName ? null : slotArtworkName(s);
  return name !== null && ["picture", "tiff"].includes(walkInFileKind({ fileName: name }));
}

function parseLayoutJson<T>(raw: unknown): T | undefined {
  if (raw && typeof raw === "object") return raw as T;
  return undefined;
}

/** Measure persisted layout image vs current catalog print size (e.g. after product type change). */
async function validateLayoutFromExistingServerFile(
  /** A stored file id, or a same-origin URL (`/api/admin/file-by-key?key=…` for reused keys). */
  fileId: string,
  expected: LayoutTarget,
  /** Dealer edit: files on the dealer's own order come from the cabinet endpoint. */
  dealerMode = false,
): Promise<SizeValidationResult> {
  // Could not download / decode the stored file: nothing was measured, so it
  // must not turn into a fake «expected W×H, got 0×0» that blocks the order.
  const fallback: SizeValidationResult = {
    ok: true,
    unreadable: true,
    expected,
    actual: { width: 0, height: 0 },
    tolerance: 0.02,
  };
  try {
    const res = await fetch(fileId.startsWith("/") ? fileId : storedFileDownloadUrl(fileId, dealerMode), {
      credentials: "same-origin",
    });
    if (!res.ok) return fallback;
    const blob = await res.blob();
    const actual = await getImageDimensions(blob);
    return validateLayoutSize(actual, expected);
  } catch {
    return fallback;
  }
}

const CATALOG_SKU_KINDS = ["mug", "notebook", "pen"] as const;

/**
 * Print-area the uploaded layout must match, in pixels, for the catalog SKU
 * currently picked on the row. `null` when the row is on «Other» or the SKU is
 * not in the bundled catalog — neither case has a size to check against.
 */
function expectedLayoutPx(
  a: SlotAssign,
  kind: CatalogSkuPickModalKind,
  mugById: Map<string, MugProductOption>,
  nbById: Map<string, NotebookProductOption>,
  penById: Map<string, PenProductOption>,
): LayoutTarget | null {
  const pick =
    kind === "mug" ? a.mugPick : kind === "notebook" ? a.nbPick : a.penPick;
  if (pick?.type !== "catalog") return null;

  const catalog =
    kind === "mug" ? mugById : kind === "notebook" ? nbById : penById;
  const p = catalog.get(pick.productId);
  if (!p) return null;
  return layoutTarget(Number(p.printWidthCm), Number(p.printHeightCm), p.printDpi);
}

/** Measures whichever image the row currently holds — new upload or stored file. */
async function measureSlotLayout(
  slot: AdminWizardSlot,
  expected: LayoutTarget,
  dealerMode = false,
): Promise<SizeValidationResult | null> {
  if (slot.file) {
    try {
      return validateLayoutSize(await getImageDimensions(slot.file), expected);
    } catch {
      return {
        ok: false,
        expected,
        actual: { width: 0, height: 0 },
        tolerance: 0.02,
      };
    }
  }
  if (slot.existingFile) {
    return validateLayoutFromExistingServerFile(slot.existingFile.id, expected, dealerMode);
  }
  if (slot.reuse) {
    return validateLayoutFromExistingServerFile(resolveR2Key(slot.reuse.fileUrl), expected, dealerMode);
  }
  return null;
}

/**
 * Files of a DTF / UV row's other zones on an update payload, tagged to their
 * zones. Fresh uploads report progress on the row's checklist entry.
 */
async function zoneUpdateFiles(
  slot: AdminWizardSlot,
  a: SlotAssign,
  existingPaperType: string | null,
  copies: number,
  uploadArtwork: (file: File) => Promise<UploadResult>,
  onFileStatus?: (slotId: string, status: "uploading" | "done") => void,
): Promise<AdminOrderUpdateLineInput["files"]> {
  const tag = zoneFileTagFor(a.productType);
  if (!tag || !slotHasZoneFiles(a)) return [];
  const uploads: boolean = zoneFilesNeedUpload(a.zoneFiles);
  if (uploads) onFileStatus?.(slot.id, "uploading");
  const specs = await zoneFileSpecs(
    slotFileZones(a),
    slotRowZoneId(a, existingPaperType),
    a.zoneFiles,
    tag,
    uploadArtwork,
  );
  if (uploads) onFileStatus?.(slot.id, "done");
  return specs.map((f) =>
    "fileId" in f
      ? { fileId: f.fileId, copies, color: "color" as const, paperType: f.paperType }
      : { fileName: f.fileName, fileUrl: f.fileUrl, copies, color: "color" as const, paperType: f.paperType },
  );
}

/**
 * Files of a DTF / UV row's other zones on a new line, tagged to their zones
 * (fresh ones uploaded through `upload`).
 */
async function slotZoneCreateFiles(
  a: SlotAssign,
  copies: number,
  upload: (file: File) => Promise<{ fileName: string; fileUrl: string }>,
): Promise<{ fileName: string; fileUrl: string; copies: number; color: "color"; paperType: string }[]> {
  const tag = zoneFileTagFor(a.productType);
  if (!tag || !slotHasZoneFiles(a)) return [];
  const specs = await zoneFileSpecs(slotFileZones(a), slotRowZoneId(a, null), a.zoneFiles, tag, upload);
  return specs.map((f) => {
    // A new order has no stored files: an edit-only entry cannot reach here.
    if ("fileId" in f) throw new Error("Missing file");
    return { fileName: f.fileName, fileUrl: f.fileUrl, copies, color: "color" as const, paperType: f.paperType };
  });
}

type PaperRowUpload = (file: File, slotId: string) => Promise<UploadResult>;

async function buildAdminOrderUpdateLines(
  slots: AdminWizardSlot[],
  assignBySlot: Record<string, SlotAssign>,
  bcPaperById: Map<string, AdminSheetPaperJson>,
  onFileStatus?: (slotId: string, status: "uploading" | "done") => void,
  /** Uploads a new local file (dealer dry run: a placeholder, nothing is uploaded). */
  uploadArtwork: (file: File) => Promise<UploadResult> = uploadFile,
  /** «Набор» templates (each ready-set row becomes its own line built from its template zone). */
  giftSetTemplates: readonly GiftSetTemplate[] = [],
  /** Product type of each stored line (a ready-set row keeps its line id only when the type matches). */
  readySetStoredType: ReadonlyMap<string, string> = new Map(),
  /** «Набор»: stored box line id by set group (the box line keeps its id). */
  setBoxLineIds: ReadonlyMap<string, string> = new Map(),
  /** «Пакет файлов»: files uploaded so far of a bulk row. */
  onBulkProgress?: (slotId: string, done: number, total: number) => void,
  /**
   * Storefront order edit: every line tells the server the price the wizard
   * shows (`shopTotalMdl`, for the buyer's view on anvi.md). A row still at
   * the buyer's price sends it as its «ручная цена», so the line keeps the
   * price that was agreed (the studio list may differ).
   */
  shopPricing?: { rowTotal: (slotId: string) => number | null },
  /** Uploads the new file of a paper print row (made to the size of its paper). */
  uploadPaper: PaperRowUpload = uploadArtwork,
  /** Rows changed by hand: the rows of a stored line nobody touched stay together as they were stored. */
  touchedSlotIds: ReadonlySet<string> = new Set(),
): Promise<AdminOrderUpdateLineInput[]> {
  const out: AdminOrderUpdateLineInput[] = [];
  // «Резка по контуру»: rows with the same cut line settings are one line (`lfCutMergeRows.ts`).
  const cutGroups = wizardLfCutMergeGroups(slots, assignBySlot);
  const slotById = new Map(slots.map((x) => [x.id, x]));
  /** Rows already sent as part of an earlier (cut) line. */
  const sent = new Set<string>();
  /** Stored line ids already kept by a line (a stored cut line may split into several lines). */
  const lineIdsTaken = new Set<string>();
  const isCutSlot = (x: AdminWizardSlot): boolean => {
    const xa = assignBySlot[x.id];
    return xa?.productType === "large_format_print" && Boolean(xa.lfContourCut);
  };
  /**
   * A line as one row describes it, without its files. `lfQuantity`: pieces of a
   * large-format line when they are not the row's copies (cut line, pack).
   */
  const lineFields = (
    slot: AdminWizardSlot,
    lfQuantity?: number,
    /** «Пакет файлов» of cards: the designs of the line, by stored file URL. */
    cardPack?: NonNullable<AdminOrderLineInput["postcard"]>["pack"],
  ): Omit<AdminOrderUpdateLineInput, "orderLineId" | "shopTotalMdl" | "files"> => {
    const rawAssign = assignBySlot[slot.id];
    if (!rawAssign) throw new Error("Missing row config");
    // A pooled sticker row is priced / sent with its pieces = Σ copies of its files.
    const baseAssign: SlotAssign = pooledStickerAssign(slot, rawAssign);
    const bcGeometry =
      isSheetProductType(baseAssign.productType)
        ? bcSlotGeometry(baseAssign, bcPaperById)
        : null;
    if (isSheetProductType(baseAssign.productType) && !bcGeometry) {
      throw new Error("Invalid business card line");
    }

    const bulkCount: number = slotBulkCount(slot);
    return {
      productType: baseAssign.productType,
      ...designerUpdateLineFields(baseAssign),
      ...(baseAssign.productType === "large_format_print"
        ? { ...lfContourCutLineFields(baseAssign, bulkCount), canvasEdge: baseAssign.lfCanvasEdge ?? "mirror" }
        : {}),
      // Family selection → family key (billed on the min-sufficient roll, as on create);
      // sending its current billing roll instead would re-price the line on a concrete roll.
      ...(baseAssign.productType === "large_format_print" ? lfSelectionMaterialFields(baseAssign.lfSelectionValue, baseAssign.lfMaterialId) : {}),
      printWidthCm:
        baseAssign.productType === "large_format_print"
          ? parseFloat(baseAssign.lfPrintWidthCmStr.replace(",", "."))
          : undefined,
      printHeightCm:
        baseAssign.productType === "large_format_print"
          ? parseFloat(baseAssign.lfPrintHeightCmStr.replace(",", "."))
          : undefined,
      quantity:
        baseAssign.productType === "large_format_print"
          ? (lfQuantity ?? parseAdminCopiesInput(baseAssign.copiesStr) ?? undefined)
          : isSheetProductType(baseAssign.productType)
            ? // Send the run the row has been pricing: rounded up to whole
              // sheets, or the server rejects it as a partial sheet.
              (bcGeometry?.quantity ?? undefined)
            : baseAssign.productType === CUSTOM_ITEM_PRODUCT_TYPE || isStockItemProductType(baseAssign.productType)
              ? (parseAdminCopiesInput(baseAssign.copiesStr) ?? undefined)
              : undefined,
      customItem: baseAssign.productType === CUSTOM_ITEM_PRODUCT_TYPE ? customItemLineInput(baseAssign) : undefined,
      stockItem: isStockItemProductType(baseAssign.productType) ? stockGoodsLineInput(baseAssign.stockItem) : undefined,
      customerType:
        baseAssign.productType === "large_format_print" ||
        baseAssign.productType === "dtf_apparel" ||
        baseAssign.productType === "uv_print" ||
        baseAssign.productType === "sublimation_print" ||
        isSheetProductType(baseAssign.productType) ||
        (baseAssign.productType === "paper_print" && (baseAssign.walkIn || baseAssign.paperPrint?.photo))
          ? baseAssign.lfCustomerType
          : undefined,
      dtf: baseAssign.productType === "dtf_apparel" ? requireDtfInput(baseAssign) : undefined,
      uv: baseAssign.productType === "uv_print" ? requireUvInput(baseAssign) : undefined,
      sublimation:
        baseAssign.productType === "sublimation_print" ? requireSublimationInput(baseAssign) : undefined,
      lfSizePresetId:
        baseAssign.productType === "large_format_print"
          ? lfSlotPresetId(baseAssign)
          : undefined,
      // Banner finishing / roll-up set: always sent, `null` clears what the line had.
      ...(baseAssign.productType === "large_format_print" ? lfExtrasUpdateFields(baseAssign.lfExtras) : {}),
      sheetPaperId:
        isSheetProductType(baseAssign.productType)
          ? (baseAssign.bcSheetPaperId ?? undefined)
          : undefined,
      cardSides:
        isSheetProductType(baseAssign.productType)
          ? baseAssign.bcSides
          : undefined,
      cardPresetId:
        isSheetProductType(baseAssign.productType)
          ? baseAssign.bcPresetId
          : undefined,
      cardTrimWidthCm:
        isSheetProductType(baseAssign.productType)
          ? bcGeometry?.trim.trimWidthCm
          : undefined,
      cardTrimHeightCm:
        isSheetProductType(baseAssign.productType)
          ? bcGeometry?.trim.trimHeightCm
          : undefined,
      sticker:
        baseAssign.productType === "sticker_sheet" && baseAssign.sticker && bcGeometry
          ? stickerLineInput(baseAssign.sticker, bcGeometry.trim)
          : undefined,
      postcard:
        baseAssign.productType === "postcard" && baseAssign.postcard
          ? postcardLineInput(baseAssign.postcard, cardPack)
          : undefined,
      flyerLamination: baseAssign.productType === "flyer" ? flyerLaminationInput(baseAssign) : undefined,
      // Staff «ручная цена» (null clears it); stripped for dealers. A set line is priced by its set.
      ...(baseAssign.giftSet
        ? { set: giftSetLineInput(baseAssign.giftSet), customerType: baseAssign.lfCustomerType }
        : manualPriceLineFields(baseAssign.productType, baseAssign.linePriceStr)),
      designId: baseAssign.designId ?? undefined,
    };
  };
  /** Rows of one stored line that may be saved as one: untouched, or still the same line settings. */
  const sameStoredLine = (first: AdminWizardSlot, x: AdminWizardSlot): boolean => {
    if (!touchedSlotIds.has(first.id) && !touchedSlotIds.has(x.id)) return true;
    // Storefront photo set: every file has the buyer's own price, the line their sum (`shopTotalMdl`).
    const ownPrices = shopPricing && assignBySlot[x.id]?.productType === "paper_print";
    return sameLineFields(lineFields(first), lineFields(x), ownPrices ? ["manualUnitPriceMdl"] : []);
  };
  let i = 0;
  while (i < slots.length) {
    const s0 = slots[i]!;
    if (sent.has(s0.id)) {
      i++;
      continue;
    }
    let group: AdminWizardSlot[] = [s0];
    let lid = s0.sourceOrderLineId;
    const readySet: GiftSetRowAssign | null =
      assignBySlot[s0.id]?.giftSet?.role === "ready" ? assignBySlot[s0.id]!.giftSet! : null;
    i++;
    const isCutRow = isCutSlot(s0);
    if (isCutRow) {
      // A cut line is its merge group (or the row alone) — never the stored line's
      // other rows by position: a row whose settings changed becomes its own line.
      group = (cutGroups.get(s0.id) ?? [s0.id]).map((id) => slotById.get(id)!).filter((x) => !sent.has(x.id));
      lid = lfCutGroupLineId(group, lineIdsTaken);
    } else {
      // Ready sets, cut rows and a «Пакет файлов» of cards are lines of their own; so is every
      // studio large-format row (one artwork, one line — also after the cut of its line is taken off).
      group = storedLineRun(
        slots,
        i - 1,
        (x) =>
          sent.has(x.id) ||
          isCutSlot(x) ||
          (assignBySlot[x.id]?.productType === "large_format_print" && (!x.sourceLine?.shop || x.sourceLine.cut)) ||
          assignBySlot[x.id]?.giftSet?.role === "ready" ||
          Boolean(assignBySlot[x.id]?.cardPack),
        sameStoredLine,
      );
    }
    for (const g of group) sent.add(g.id);

    const rawBaseAssign = assignBySlot[group[0]!.id];
    if (!rawBaseAssign) throw new Error("Missing row config");
    // A pooled sticker row is priced / sent with its pieces = Σ copies of its files.
    const baseAssign: SlotAssign = pooledStickerAssign(group[0]!, rawBaseAssign);

    if (readySet != null) {
      // A ready gift set: every row (print place) is its own line — notebook / pen / UV.
      const template = giftSetTemplates.find((x) => x.id === readySet.templateId);
      const { line, paperType } = readySetRowLine(template, readySet, baseAssign.lfCustomerType, null);
      let file: AdminOrderUpdateLineInput["files"][number];
      if (s0.file || s0.linkUrl) {
        onFileStatus?.(s0.id, "uploading");
        const { fileName, fileUrl } = s0.file ? await uploadArtwork(s0.file) : { fileName: s0.linkUrl!, fileUrl: s0.linkUrl! };
        onFileStatus?.(s0.id, "done");
        file = { fileName, fileUrl, copies: readySet.quantity, color: "color", ...(paperType ? { paperType } : {}) };
      } else if (s0.existingFile) {
        file = { fileId: s0.existingFile.id, copies: readySet.quantity, color: "color", ...(paperType ? { paperType } : {}) };
      } else {
        throw new Error("Each row needs a file");
      }
      // A line of the same type keeps its id (a legacy one-line set C becomes new lines).
      const keepId =
        lid != null && !out.some((o) => o.orderLineId === lid) && readySetStoredType.get(lid) === line.productType;
      out.push({ ...line, orderLineId: keepId ? lid : undefined, files: [file] } as AdminOrderUpdateLineInput);
      continue;
    }

    const files: AdminOrderUpdateLineInput["files"] = [];
    let cardPack: NonNullable<AdminOrderLineInput["postcard"]>["pack"];
    for (const slot of group) {
      const a = assignBySlot[slot.id];
      if (!a) throw new Error("Missing row config");

      if (a.cardPack) {
        if (a.productType !== "postcard") throw new Error(useLanguageStore.getState().t.postcardPack.wrongType);
        const uploads = cardPackUploads(a.cardPack).length > 0;
        if (uploads) onFileStatus?.(slot.id, "uploading");
        const line = await cardPackLineInput(
          a.cardPack,
          uploadArtwork,
          onBulkProgress ? (done, total) => onBulkProgress(slot.id, done, total) : undefined,
        );
        if (uploads) onFileStatus?.(slot.id, "done");
        cardPack = line.pack;
        files.push(...line.files);
        continue;
      }

      // «Товар со склада»: nothing is printed, no files.
      if (isStockItemProductType(a.productType)) {
        if (parseAdminCopiesInput(baseAssign.copiesStr) === null) throw new Error("Invalid copies");
        continue;
      }

      // «Другое изделие»: the row's file, if any (none is fine).
      if (a.productType === CUSTOM_ITEM_PRODUCT_TYPE) {
        const copies = parseAdminCopiesInput(baseAssign.copiesStr);
        if (copies === null) throw new Error("Invalid copies");
        if (slot.file || slot.linkUrl || slot.reuse) {
          onFileStatus?.(slot.id, "uploading");
          const { fileName, fileUrl } = slot.file
            ? await uploadArtwork(slot.file)
            : slot.reuse
              ? { fileName: slot.reuse.fileName, fileUrl: slot.reuse.fileUrl }
              : { fileName: slot.linkUrl!, fileUrl: slot.linkUrl! };
          onFileStatus?.(slot.id, "done");
          files.push({ fileName, fileUrl, copies, color: "color" });
        } else if (slot.existingFile) {
          files.push({ fileId: slot.existingFile.id, copies, color: "color" });
        }
        continue;
      }

      if (isPooledStickerSlot(slot, a)) {
        // Sticker «Пакет файлов»: every design on this one line with its own copies.
        if (slot.bulkFiles) onFileStatus?.(slot.id, "uploading");
        files.push(
          ...(await pooledStickerLineFiles(
            slot,
            uploadArtwork,
            onBulkProgress ? (done, total) => onBulkProgress(slot.id, done, total) : undefined,
            pooledStickerCopies(slot, a),
          )),
        );
        if (slot.bulkFiles) onFileStatus?.(slot.id, "done");
        continue;
      }

      if (isBulkSlot(slot)) {
        // «Пакет файлов»: all artworks on this one line, one print each (a stored cut line: its own copies).
        if (a.productType !== "large_format_print") throw new Error(lfBulkCopy().lfOnly);
        const packCopies = slotLfPackCopies(slot);
        if (slot.bulkFiles) onFileStatus?.(slot.id, "uploading");
        const bulk = await bulkSlotLineFiles(
          slot,
          uploadArtwork,
          onBulkProgress ? (done, total) => onBulkProgress(slot.id, done, total) : undefined,
        );
        if (slot.bulkFiles) onFileStatus?.(slot.id, "done");
        bulk.forEach((f, k) => {
          const copies = packCopies[k] ?? 1;
          files.push(
            "fileId" in f
              ? { fileId: f.fileId, copies, color: "color", paperType: "large_format" }
              : { fileName: f.fileName, fileUrl: f.fileUrl, copies, color: "color", paperType: "large_format" },
          );
        });
        continue;
      }

      if (isSheetProductType(a.productType)) {
        // A double-sided run is one line carrying both faces: they are imposed
        // on the same sheet, so splitting them would bill two separate runs.
        // Per-file `copies` stays 1 — the run size lives on the line itself.
        // Untagged legacy files get their side tag written on first save, which
        // pins the face order the editor just showed.
        if (slot.file) {
          onFileStatus?.(slot.id, "uploading");
          const front = await uploadArtwork(slot.file);
          onFileStatus?.(slot.id, "done");
          files.push({
            fileName: front.fileName,
            fileUrl: front.fileUrl,
            copies: 1,
            color: "color",
            paperType: BUSINESS_CARD_FRONT_PAPER_TYPE,
          });
        } else if (slot.existingFile) {
          files.push({
            fileId: slot.existingFile.id,
            copies: 1,
            paperType: BUSINESS_CARD_FRONT_PAPER_TYPE,
          });
        } else if (slot.reuse) {
          files.push({
            fileName: slot.reuse.fileName,
            fileUrl: slot.reuse.fileUrl,
            copies: 1,
            color: "color",
            paperType: BUSINESS_CARD_FRONT_PAPER_TYPE,
          });
        } else {
          throw new Error("Each row needs a file");
        }

        if (a.bcSides === "two") {
          if (a.bcBackFile) {
            const back = await uploadArtwork(a.bcBackFile);
            files.push({
              fileName: back.fileName,
              fileUrl: back.fileUrl,
              copies: 1,
              color: "color",
              paperType: BUSINESS_CARD_BACK_PAPER_TYPE,
            });
          } else if (a.bcBackExistingFile) {
            files.push({
              fileId: a.bcBackExistingFile.id,
              copies: 1,
              paperType: BUSINESS_CARD_BACK_PAPER_TYPE,
            });
          } else if (a.bcBackReuse) {
            files.push({
              fileName: a.bcBackReuse.fileName,
              fileUrl: a.bcBackReuse.fileUrl,
              copies: 1,
              color: "color",
              paperType: BUSINESS_CARD_BACK_PAPER_TYPE,
            });
          } else {
            throw new Error("Back artwork required");
          }
        }
        continue;
      }

      if (slot.file || slot.linkUrl || slot.reuse) {
        onFileStatus?.(slot.id, "uploading");
        // A pasted link is stored as is (name = address), like on create;
        // a reused library / stored key as well (no copy).
        const { fileName, fileUrl } = slot.file
          ? await (a.productType === "paper_print" ? uploadPaper(slot.file, slot.id) : uploadArtwork(slot.file))
          : slot.reuse
            ? { fileName: slot.reuse.fileName, fileUrl: slot.reuse.fileUrl }
            : { fileName: slot.linkUrl!, fileUrl: slot.linkUrl! };
        onFileStatus?.(slot.id, "done");
        if (a.productType === "paper_print") {
          const paperCopies = parseAdminCopiesInput(a.copiesStr);
          if (paperCopies === null) throw new Error("Invalid copies");
          const pp = a.paperPrint;
          if (!pp) throw new Error("Paper options missing");
          files.push({
            fileName,
            fileUrl,
            copies: paperCopies,
            color: pp.color,
            paperType: resolvedPaperStorageValue(pp),
            pageCount: pp.pageCount,
            photoMagnet: pp.magnet ?? null,
            photoFinish: pp.photo,
          });
        } else if (a.productType === "large_format_print") {
          const lfCopies = parseAdminCopiesInput(a.copiesStr);
          if (lfCopies === null) throw new Error("Invalid copies");
          files.push({
            fileName,
            fileUrl,
            copies: lfCopies,
            color: "color",
            paperType: "large_format",
          });
        } else if (a.productType === "notebook") {
          const copies = parseAdminCopiesInput(a.copiesStr);
          if (copies === null) throw new Error("Invalid copies");
          const paperType: string | undefined = notebookFilePaperType(a, null);
          files.push({ fileName, fileUrl, copies, color: "color", ...(paperType ? { paperType } : {}) });
          // «Печать с двух сторон»: the back cover file.
          files.push(...(await zoneUpdateFiles(slot, a, null, copies, uploadArtwork, onFileStatus)));
        } else if (a.productType === "mug" || a.productType === "pen") {
          const copies = parseAdminCopiesInput(a.copiesStr);
          if (copies === null) throw new Error("Invalid copies");
          files.push({ fileName, fileUrl, copies, color: "color" });
        } else if (a.productType === "dtf_apparel") {
          const copies = parseAdminCopiesInput(a.copiesStr);
          if (copies === null) throw new Error("Invalid copies");
          files.push({
            fileName,
            fileUrl,
            copies,
            color: "color",
            paperType: dtfFilePaperType(a, null),
          });
          files.push(...(await zoneUpdateFiles(slot, a, null, copies, uploadArtwork, onFileStatus)));
        } else if (a.productType === "uv_print") {
          const copies = parseAdminCopiesInput(a.copiesStr);
          if (copies === null) throw new Error("Invalid copies");
          files.push({
            fileName,
            fileUrl,
            copies,
            color: "color",
            paperType: uvFilePaperType(a, null),
          });
          files.push(...(await zoneUpdateFiles(slot, a, null, copies, uploadArtwork, onFileStatus)));
        } else if (a.productType === "sublimation_print") {
          const copies = parseAdminCopiesInput(a.copiesStr);
          if (copies === null) throw new Error("Invalid copies");
          files.push({
            fileName,
            fileUrl,
            copies,
            color: "color",
            paperType: sublimationFilePaperType(a, null),
          });
          files.push(...(await zoneUpdateFiles(slot, a, null, copies, uploadArtwork, onFileStatus)));
        } else {
          throw new Error("Unknown product");
        }
      } else if (slot.existingFile) {
        const copies = parseAdminCopiesInput(a.copiesStr);
        if (copies === null) throw new Error("Invalid copies");
        if (a.productType === "dtf_apparel") {
          files.push({
            fileId: slot.existingFile.id,
            copies,
            color: "color",
            paperType: dtfFilePaperType(a, slot.existingFile.paperType),
          });
          files.push(
            ...(await zoneUpdateFiles(slot, a, slot.existingFile.paperType, copies, uploadArtwork, onFileStatus)),
          );
        } else if (a.productType === "uv_print") {
          files.push({
            fileId: slot.existingFile.id,
            copies,
            color: "color",
            paperType: uvFilePaperType(a, slot.existingFile.paperType),
          });
          files.push(
            ...(await zoneUpdateFiles(slot, a, slot.existingFile.paperType, copies, uploadArtwork, onFileStatus)),
          );
        } else if (a.productType === "sublimation_print") {
          files.push({
            fileId: slot.existingFile.id,
            copies,
            color: "color",
            paperType: sublimationFilePaperType(a, slot.existingFile.paperType),
          });
          files.push(
            ...(await zoneUpdateFiles(slot, a, slot.existingFile.paperType, copies, uploadArtwork, onFileStatus)),
          );
        } else if (slot.photoPack && a.productType === "paper_print" && a.paperPrint) {
          const paper = a.paperPrint;
          files.push(
            ...slot.photoPack.map((f) => ({
              fileId: f.id,
              copies: f.copies,
              color: paper.color,
              paperType: resolvedPaperStorageValue(paper),
              pageCount: f.pageCount ?? undefined,
              photoMagnet: paper.magnet ?? null,
            })),
          );
        } else if (a.productType === "paper_print" && a.paperPrint) {
          files.push({
            fileId: slot.existingFile.id,
            copies,
            color: a.paperPrint.color,
            paperType: resolvedPaperStorageValue(a.paperPrint),
            pageCount: a.paperPrint.pageCount,
            photoMagnet: a.paperPrint.magnet ?? null,
            photoFinish: a.paperPrint.photo,
          });
        } else if (a.productType === "large_format_print") {
          files.push({
            fileId: slot.existingFile.id,
            copies,
            color: "color",
            paperType: "large_format",
          });
        } else if (a.productType === "notebook") {
          const paperType: string | undefined = notebookFilePaperType(a, slot.existingFile.paperType);
          files.push({
            fileId: slot.existingFile.id,
            copies,
            color: "color",
            ...(paperType ? { paperType } : {}),
          });
          files.push(
            ...(await zoneUpdateFiles(slot, a, slot.existingFile.paperType, copies, uploadArtwork, onFileStatus)),
          );
        } else if (a.productType === "mug" || a.productType === "pen") {
          files.push({
            fileId: slot.existingFile.id,
            copies,
            color: "color",
          });
        } else {
          throw new Error("Unknown product");
        }
      } else {
        throw new Error("Each row needs a file");
      }
    }

    const orderLineId = isCutRow
      ? (lid ?? undefined)
      : lid != null && !lineIdsTaken.has(lid) && group.every((g) => g.sourceOrderLineId === lid)
        ? lid
        : undefined;
    if (orderLineId) lineIdsTaken.add(orderLineId);

    const lead = group[0]!;
    const lfQuantity: number | undefined =
      baseAssign.productType !== "large_format_print"
        ? undefined
        : isCutRow
          ? group.reduce((sum, g) => sum + lfRowPieces(g, assignBySlot[g.id]), 0)
          : isBulkSlot(lead)
            ? slotBulkCount(lead)
            : undefined;
    out.push({
      orderLineId,
      ...lineFields(lead, lfQuantity, cardPack),
      // A row without a price sends null: the server refuses rather than show the buyer 0 lei.
      ...(shopPricing
        ? {
            shopTotalMdl: group.some((g) => shopPricing.rowTotal(g.id) == null)
              ? null
              : Math.round(group.reduce((sum, g) => sum + (shopPricing.rowTotal(g.id) ?? 0), 0) * 100) / 100,
          }
        : {}),
      files,
    });
  }
  // «Набор»: each assembled set's box as its own line (no file), after the set's lines.
  return withGiftSetBoxLines(out, giftSetTemplates, setBoxLineIds);
}

/** Storefront order in the edit wizard: what its price holds besides the lines. */
interface WizardShopEdit {
  /** Delivery − promo discount: order price = lines + this. */
  extrasMdl: number;
  deliveryMdl: number;
  discountMdl: number;
  promoCode: string | null;
  paymentProvider: string | null;
  orderNumber: number | null;
}

function NewOrderWizard(props: NewOrderPageClientProps) {
  const {
    staffRole,
    fromInvoiceLineItemId = null,
    initialClientId = null,
    initialDesigns = null,
    editOrderId = null,
    repeatOrderId: repeatOrderIdProp = null,
    bootstrap,
    audience = "staff",
  } = props;
  const dealerMode: boolean = audience === "dealer";
  /** «Повторить заказ» (staff, new order only). */
  const repeatOrderId: string | null = dealerMode || editOrderId ? null : repeatOrderIdProp;
  /** Order the wizard hydrates from: the edited one, or the repeated one. */
  const sourceOrderId: string | null = editOrderId ?? repeatOrderId;
  /** Row whose «Из библиотеки» picker is open (`"new"` = add a row). */
  const [libraryPickFor, setLibraryPickFor] = useState<string | null>(null);
  const lfBreakdownFullDetail = !dealerMode && isSuperAdmin(staffRole);
  const router = useRouter();
  const searchParams = useSearchParams();
  const focusOrderLineParam = searchParams.get("line");
  /**
   * Where "cancel" and post-save navigation go. `?returnTo=` lets callers
   * (e.g. the admin client card) bring the user back to where they came
   * from; restricted to /admin/ paths so the param cannot redirect outside.
   */
  const returnToParam = searchParams.get("returnTo");
  const backHref = dealerMode
    ? editOrderId
      ? `/cabinet/orders/${editOrderId}`
      : "/cabinet/orders"
    : returnToParam && returnToParam.startsWith("/admin/")
      ? returnToParam
      : "/admin/orders";
  const { t, locale } = useLanguageStore();
  const { createAdminOrder } = useOrdersStore();

  const [step, setStep] = useState<WizardStep>("files");
  const [slots, setSlots] = useState<AdminWizardSlot[]>(() =>
    sourceOrderId ? [] : [{ id: newSlotId(), sourceOrderLineId: null }],
  );
  const [assignBySlot, setAssignBySlot] = useState<Record<string, SlotAssign>>({});
  /**
   * Dealer wizard: new rows have no type yet — the dealer picks one (the old
   * default «Печать на бумаге» was left on thermoses, mugs, pillows…). Staff and
   * hydrated rows are typed.
   */
  const [untypedSlotIds, setUntypedSlotIds] = useState<ReadonlySet<string>>(() => new Set());
  const markSlotTyped = useCallback((slotId: string): void => {
    setTouchedSlotIds((prev) => (prev.has(slotId) ? prev : new Set(prev).add(slotId)));
    setUntypedSlotIds((prev) => {
      if (!prev.has(slotId)) return prev;
      const next = new Set(prev);
      next.delete(slotId);
      return next;
    });
  }, []);
  const [selectedSlots, setSelectedSlots] = useState<Set<string>>(new Set());
  const selectAllCheckboxRef = useRef<HTMLInputElement>(null);
  /**
   * Row whose stock item picker (photos, every category and print method) is
   * open, and the tab it opens on. `slotId: null`: opened from «Тип для
   * выбранных» — the item goes to every selected row.
   */
  const [stockPicker, setStockPicker] = useState<{ slotId: string | null; category: string | null } | null>(null);
  /** «Товар со склада»: the row whose goods are being chosen («new» = a row is added for them). */
  const [goodsPicker, setGoodsPicker] = useState<string | null>(null);
  /** Edit: pieces per variant the saved order holds for its «Товар со склада» lines (available to this form). */
  const savedGoodsHeldRef = useRef<ReadonlyMap<string, number>>(new Map());
  /** «Убрать набор» waiting for the in-app confirm: the row clicked, all rows of its set, the set name. */
  const [giftSetRemove, setGiftSetRemove] = useState<{ ids: string[]; name: string } | null>(null);
  /**
   * «Набор» (assembled): an item row about to leave its set — removed (`run`
   * null) or changed to another product type / the client's item (`run` does
   * the change). Confirmed → the set dissolves (`dissolveGiftSet`).
   */
  const [giftSetLeave, setGiftSetLeave] = useState<{ slotId: string; role: GiftSetRole; run: (() => void) | null } | null>(null);
  /** Rows whose «подсказка типа» was answered «Нет, это бумага» (for this editing session). */
  const [dismissedTypeHints, setDismissedTypeHints] = useState<ReadonlySet<string>>(() => new Set());
  /** Rows whose «В имени A3, выбран A4» was answered «Оставить A4». */
  const [dismissedPaperHints, setDismissedPaperHints] = useState<ReadonlySet<string>>(() => new Set());
  /** «В имени файла 48 шт, в заказе 1» answered by hand («Оставить 1», typed): row id → `quantityAnswerKey`. */
  const [answeredQuantities, setAnsweredQuantities] = useState<ReadonlyMap<string, string>>(() => new Map());
  /** Edit mode: rows changed by hand; only they (and new files) must answer the quantity question. */
  const [touchedSlotIds, setTouchedSlotIds] = useState<ReadonlySet<string>>(() => new Set());
  const markSlotTouched = useCallback((slotId: string): void => {
    setTouchedSlotIds((prev) => (prev.has(slotId) ? prev : new Set(prev).add(slotId)));
  }, []);
  /** Blocked clicks on «Далее» / save: each one scrolls to the first open quantity question. */
  const [quantityNudge, setQuantityNudge] = useState(0);
  const firstOpenQuantityRef = useRef<string | null>(null);
  useEffect(() => {
    if (quantityNudge === 0 || step !== "files" || !firstOpenQuantityRef.current) return;
    const el = document.getElementById(`line-name-hints-${firstOpenQuantityRef.current}`);
    el?.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    el?.querySelector("button")?.focus({ preventScroll: true });
  }, [quantityNudge, step]);

  useEffect(() => {
    const el = selectAllCheckboxRef.current;
    if (!el) return;
    el.indeterminate =
      slots.length > 0 &&
      selectedSlots.size > 0 &&
      selectedSlots.size < slots.length;
  }, [slots.length, selectedSlots.size]);
  const [bulkProduct, setBulkProduct] = useState<ProductType>("paper_print");
  /** «Тип для выбранных» set to a stock item / client service (null: `bulkProduct`); «Применить» applies it. */
  const [bulkPick, setBulkPick] = useState<BulkMenuPick | null>(null);
  const [fileDragActive, setFileDragActive] = useState(false);

  useEffect(() => {
    if (step !== "files") setStockPicker(null);
    if (step !== "files") setGoodsPicker(null);
  }, [step]);

  const [customer, setCustomer] = useState<CustomerFormValue>(() =>
    dealerMode ? { ...EMPTY_CUSTOMER_VALUE, customerType: "dealer" } : EMPTY_CUSTOMER_VALUE,
  );
  /** Dealer mode: server price of the order shown on the confirm step. */
  const [dealerQuote, setDealerQuote] = useState<DealerQuoteState>({ status: "idle" });
  /** Staff edit: dealer urgency fee still charged on the order (price field = goods). */
  const [staffUrgencyFeeMdl, setStaffUrgencyFeeMdl] = useState(0);
  /** Edit: the order was made by staff (`createdByStaff` of the GET) — «Без цены» rules of staff goods orders. */
  const [editCreatedByStaff, setEditCreatedByStaff] = useState(true);
  /** Dealer mode: «Срочно» checkbox (initialised once from the order / the first quote). Staff for a dealer: the same box. */
  const [dealerUrgent, setDealerUrgent] = useState(false);
  const dealerUrgentInitRef = useRef(false);
  /**
   * Staff creating an order for a dealer client: the dealer's «Срочно» offer (fee
   * from their card / the global setting), the same checkbox as in the cabinet.
   * Null = not a dealer / urgency unavailable / still loading.
   */
  const [staffUrgencyOffer, setStaffUrgencyOffer] = useState<{ clientId: string; feeMdl: number } | null>(null);
  const staffUrgencyClientId: string | null =
    !dealerMode && !editOrderId && customer.selectedClient?.isDealer === true ? customer.selectedClient.id : null;
  useEffect(() => {
    if (!staffUrgencyClientId) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/admin/clients/${staffUrgencyClientId}`);
        if (!res.ok) return;
        const c = (await res.json()) as {
          isDealer?: boolean;
          urgencyDisabled?: boolean | null;
          dealerUrgency?: { amountMdl?: number | null; globalFeeMdl?: number | null };
        };
        const offer = resolveDealerUrgencyOffer(
          { globalFeeMdl: c.dealerUrgency?.globalFeeMdl ?? 0 },
          { isDealer: c.isDealer === true, urgencyFeeMdl: c.dealerUrgency?.amountMdl ?? null, urgencyDisabled: c.urgencyDisabled },
        );
        if (!cancelled) setStaffUrgencyOffer(offer.available ? { clientId: staffUrgencyClientId, feeMdl: offer.feeMdl } : null);
      } catch {
        // No offer: no checkbox (the order is made without urgency).
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [staffUrgencyClientId]);
  /** Fee of the staff «Срочно» checkbox for the picked dealer, or null (no checkbox). */
  const staffUrgencyOfferFeeMdl: number | null =
    staffUrgencyClientId && staffUrgencyOffer?.clientId === staffUrgencyClientId ? staffUrgencyOffer.feeMdl : null;

  const mugProductItems = bootstrap.mugProducts;
  const notebookProductItems = bootstrap.notebookProducts;
  const penProductItems = bootstrap.penProducts;
  const lfMaterialItems = bootstrap.lfMaterials;
  const dtfCatalog: DtfCatalogJson = bootstrap.dtfCatalog;
  const uvCatalog: UvCatalogJson = bootstrap.uvCatalog;
  const sublimationCatalog: SublimationCatalogJson = bootstrap.sublimationCatalog;
  const designerCatalogs: DesignerLineCatalogs = useMemo(
    () => ({ uv: uvCatalog, sublimation: sublimationCatalog }),
    [uvCatalog, sublimationCatalog],
  );
  /** «Набор»: templates and the catalogs its items are picked from. */
  const giftSetTemplates: readonly GiftSetTemplate[] = useMemo(() => bootstrap.giftSetTemplates ?? [], [bootstrap.giftSetTemplates]);
  const giftSetCatalogs: GiftSetCatalogs = useMemo(
    () => ({ uv: uvCatalog.items, sublimation: sublimationCatalog.items }),
    [uvCatalog, sublimationCatalog],
  );
  const [giftSetDialog, setGiftSetDialog] = useState<{ slotId: string; initial: GiftSetChoice | null } | null>(null);
  /** «Подарочные наборы» cards opened from this row (a card adds the set there). */
  const [giftSetPicker, setGiftSetPicker] = useState<string | null>(null);
  /** Public photo of each template (settings «Фото набора»). */
  const giftSetTemplateImages: Readonly<Record<string, string>> = useMemo(
    () => bootstrap.giftSetTemplateImages ?? {},
    [bootstrap.giftSetTemplateImages],
  );
  /** The «Подарочные наборы» tile in the product menu: like a stock category tile (photo + number of sets). */
  const giftSetMenuTile: { imageUrl: string | null; count: number; hint: string } = useMemo(() => {
    const active = giftSetTemplates.filter((x) => x.active);
    let imageUrl: string | null = null;
    for (const x of active) {
      const photo = giftSetCardPhoto(x, { templateImageUrl: giftSetTemplateImages[x.id] ?? null, catalogs: giftSetCatalogs });
      if (photo.kind === "photo") {
        imageUrl = photo.url;
        break;
      }
    }
    return { imageUrl, count: active.length, hint: active.map((x) => x.name).join(" · ") };
  }, [giftSetTemplates, giftSetTemplateImages, giftSetCatalogs]);
  /** Edit: product type of each stored line (a ready-set row keeps its line id only on a line of its type). */
  const storedLineTypesRef = useRef<Map<string, string>>(new Map());
  /** Lines the edited order had when this form was opened: the server refuses to save over lines merged in since. */
  const editBaseLineIdsRef = useRef<string[] | undefined>(undefined);
  /** Edit: version of the order this form knows (`orderEditGuard.ts`): the one it opened with, or was told to save over. */
  const editVersionRef = useRef<string | undefined>(undefined);
  /** Edit: the stored files as the form opened with them, by id. */
  const loadedFilesRef = useRef<ReadonlyMap<string, LoadedOrderFile>>(new Map());
  /** «Save my version»: the files the order has now (null: nobody changed it). */
  const currentFileIdsRef = useRef<ReadonlySet<string> | null>(null);
  /** A save refused because the order was edited meanwhile: the dialog is open. */
  const [orderChanged, setOrderChanged] = useState<OrderChangedBody | null>(null);
  /** Edit: a file uploaded by a refused save is not sent again by the next one. */
  const [uploadForEdit] = useState(() => uploadOncePerFile(uploadFile));
  const paperUploadsRef = useRef(new Map<string, Promise<UploadResult>>());
  /** Dealer edit: goods price the order was opened with (null = the studio has not priced it). */
  const [dealerPriceNowMdl, setDealerPriceNowMdl] = useState<number | null>(null);
  /** «Набор»: stored box line id by set group (edit: the box line is not a row; it keeps its id on save). */
  const setBoxLineIdsRef = useRef<Map<string, string>>(new Map());
  /** «Набор»: stock unit the saved order already holds per set group (box / set item SKU × N): the stock row counts it as available. */
  const savedSetUnitRef = useRef<Map<string, { sku: string | null; variantId: string | null; quantity: number }>>(new Map());
  /** Edit mode: what each saved set actually holds on the stock ledger (group id → variant id / `box:<SKU>` → units). */
  const savedSetHeldRef = useRef<Map<string, Map<string, number>> | null>(null);
  /** «Товар со склада»: every sellable goods variant (staff only; dealers get none). */
  const stockGoods: readonly StockGoodsJson[] = bootstrap.stockGoods ?? NO_STOCK_GOODS;
  const goodsById = useMemo(() => new Map(stockGoods.map((g) => [g.id, g])), [stockGoods]);
  const goodsPickerItems = useMemo(() => stockGoods.map((g) => ({ ...g, note: t.stockGoods.noPrint })), [stockGoods, t]);
  const methodTitle = useCallback(
    (m: StockMethod): string => getProductTypeConfig(m)?.getTitle(t) ?? m,
    [t],
  );
  /** Print method of a stock entry as the operator sees it: «UV-DTF» for a UV-DTF item (spiral notebooks), not «UV-печать». */
  const entryMethodTitle = useCallback(
    (entry: Pick<StockMenuEntry, "uvDtf">, m: StockMethod): string =>
      stockEntryMethodKey(entry, m) === "uv_dtf" ? UV_DTF_METHOD_LABEL : methodTitle(m),
    [methodTitle],
  );
  /** Every UV, sublimation and DTF stock item: product menu tiles and the item picker. */
  const stockEntries: StockMenuEntry[] = useMemo(
    () =>
      buildStockMenuEntries({
        uv: uvCatalog.items,
        sublimation: sublimationCatalog.items,
        dtf: dtfCatalog.garments,
      }).map((e) => {
        const exactKind = exactFlatSheetKind(e.categoryCode);
        const puzzle = exactKind ? sublimationCatalog.items.find((i) => i.id === e.id) : undefined;
        return {
          ...e,
          methodLabel: e.methods.map((m) => entryMethodTitle(e, m)).join(" / "),
          note:
            e.methods[0] === "dtf_apparel"
              ? ""
              : e.categoryCode === PILLOWS_CATEGORY_CODE
                ? t.pillows.artwork.max
                : puzzle?.printArea
                  ? puzzleSizesText(puzzle.puzzle?.blank, puzzle.printArea, locale, exactKind ?? "puzzle")
                  : undefined,
        };
      }),
    [uvCatalog, sublimationCatalog, dtfCatalog, entryMethodTitle, t.pillows.artwork.max, locale],
  );
  const stockMenuTiles: ProductMenuStockCategory[] = useMemo(
    () =>
      stockMenuCategories(stockEntries)
        // The bought-in gift set is ordered through «Набор» only (still listed in «Склад»).
        .filter((c) => c.code !== GIFT_SET_CATEGORY_CODE)
        .map((c) => ({
        code: c.code,
        title: stockCategoryName(c, locale),
        count: c.count,
        imageUrl: c.imageUrl,
      })),
    [stockEntries, locale],
  );
  /** «Термосы» tile: hints offer it only while the category has an item to pick. */
  const hasThermosTile: boolean = stockMenuTiles.some((c) => c.code === THERMOS_CATEGORY_CODE);
  const clientServiceTiles: ProductMenuClientService[] = useMemo(
    () => [
      { type: "uv_print", title: t.productPicker.clientUv, hint: t.productPicker.clientUvHint },
      {
        type: "uv_print",
        id: UV_DTF_STICKERS_SERVICE,
        title: t.productPicker.uvDtfStickers,
        hint: t.productPicker.uvDtfStickersHint,
      },
      { type: "sublimation_print", title: t.productPicker.clientSublimation, hint: t.productPicker.clientSublimationHint },
      { type: "dtf_apparel", title: t.productPicker.clientDtf, hint: t.productPicker.clientDtfHint },
    ],
    [t],
  );

  // Group materials by family for UI (ORACAL MATT shown as single option).
  const lfMaterialOptions = useMemo(() => {
    return groupMaterialsForUi(lfMaterialItems).map((item: MaterialOrFamily) => {
      const displayName = item.type === "family" ? item.displayName : item.material.name;
      const materialId = item.type === "family" ? item.representative.id : item.material.id;
      const selectionValue = selectionValueFromMaterialOrFamily(item);
      return {
        value: selectionValue,
        label: displayName,
        materialId,
      };
    });
  }, [lfMaterialItems]);

  const mugProductItemsRef = useRef<MugProductOption[]>(mugProductItems);
  const notebookProductItemsRef = useRef<NotebookProductOption[]>(
    notebookProductItems,
  );
  const penProductItemsRef = useRef<PenProductOption[]>(penProductItems);
  mugProductItemsRef.current = mugProductItems;
  notebookProductItemsRef.current = notebookProductItems;
  penProductItemsRef.current = penProductItems;
  const lfMaterialItemsRef = useRef<AdminLargeFormatMaterialJson[]>(lfMaterialItems);
  lfMaterialItemsRef.current = lfMaterialItems;
  // Ref-mirror of the order-level tier for use inside effects that we do NOT
  // want to re-run on tier change (e.g. one-shot design-URL hydration). The
  // dedicated mirror effect above normalizes all slots when the tier flips,
  // so a stale read here is harmless.
  const customerTypeRef = useRef(customer.customerType);
  customerTypeRef.current = customer.customerType;

  const bcDefaultSheetPaperIdRef = useRef<string | null>(
    bootstrap.sheetPapers.find((p) => isRegularSheetPaper(p))?.id ?? null,
  );
  bcDefaultSheetPaperIdRef.current = bootstrap.sheetPapers.find((p) => isRegularSheetPaper(p))?.id ?? null;
  wizardStickerSettings = bootstrap.stickerSheetSettings ?? STICKER_SHEET_DEFAULTS;
  wizardPostcardSettings = bootstrap.postcardSettings ?? POSTCARD_DEFAULTS;
  const dtfCatalogRef = useRef<DtfCatalogJson>(dtfCatalog);
  dtfCatalogRef.current = dtfCatalog;
  const uvCatalogRef = useRef<UvCatalogJson>(uvCatalog);
  uvCatalogRef.current = uvCatalog;
  const sublimationCatalogRef = useRef<SublimationCatalogJson>(sublimationCatalog);
  sublimationCatalogRef.current = sublimationCatalog;

  // Keep lfMaterialId aligned with min-sufficient billing roll when a family
  // is selected and dimensions are known (preview / validation / price).
  // DTF lines with the same layout share run-size prices: keep each draft's
  // layout run quantity equal to the pieces of its layout across the order.
  useEffect(() => {
    setAssignBySlot((prev) => {
      const runs = dtfDraftLayoutRuns(Object.values(prev).map((a) => (a.productType === "dtf_apparel" ? a.dtf : null)));
      let changed = false;
      const next = { ...prev };
      for (const [slotId, a] of Object.entries(prev)) {
        if (a.productType !== "dtf_apparel" || !a.dtf) continue;
        const want: number | undefined = a.dtf.layoutKey ? runs.get(a.dtf.layoutKey) : undefined;
        if (a.dtf.layoutRunQuantity === want) continue;
        next[slotId] = { ...a, dtf: { ...a.dtf, layoutRunQuantity: want } };
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [assignBySlot]);

  const lfFamilyBillingSyncKey = useMemo(() => {
    return Object.entries(assignBySlot)
      .filter(([, a]) => a.productType === "large_format_print")
      .map(
        ([id, a]) =>
          `${id}|${a.lfSelectionValue ?? ""}|${a.lfPrintWidthCmStr}|${a.lfPrintHeightCmStr}|${a.copiesStr}|${a.lfMaterialId ?? ""}|${a.lfContourCut ? "cut" : ""}`,
      )
      .join(";");
  }, [assignBySlot]);

  useEffect(() => {
    setAssignBySlot((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const [slotId, a] of Object.entries(prev)) {
        if (a.productType !== "large_format_print") continue;
        const sel = parseSelectionValue(
          a.lfSelectionValue ??
            (a.lfMaterialId ? `material:${a.lfMaterialId}` : null),
        );
        if (sel.type !== "family") continue;
        const w = parseFloat(a.lfPrintWidthCmStr.replace(",", "."));
        const h = parseFloat(a.lfPrintHeightCmStr.replace(",", "."));
        // Cut lines: the roll is picked for one piece (frames go across it), as on the server.
        const q = lfRollPickQuantity(a.lfContourCut, parseAdminCopiesInput(a.copiesStr));
        if (
          !Number.isFinite(w) ||
          w <= 0 ||
          !Number.isFinite(h) ||
          h <= 0 ||
          q === null
        ) {
          continue;
        }
        const billing = resolveFamilyPreviewMaterial({
          selectionValue: a.lfSelectionValue,
          materials: lfMaterialItemsRef.current,
          printWidthCm: w,
          printHeightCm: h,
          quantity: q,
          customerType: a.lfCustomerType,
        });
        if (billing && billing.id !== a.lfMaterialId) {
          next[slotId] = { ...a, lfMaterialId: billing.id };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [lfFamilyBillingSyncKey]);

  const printEconomics: WizardBootstrapData["printEconomics"] | null =
    bootstrap.printEconomics;

  /**
   * Business cards / flyers choose among the ordinary papers; postcards also among
   * the A3+-only ones (textured, 32×45); stickers use the self-adhesive one.
   */
  const bcPaperItems = useMemo(
    () => bootstrap.sheetPapers.filter((p) => isRegularSheetPaper(p)),
    [bootstrap.sheetPapers],
  );
  const postcardPaperItems = useMemo(
    () => bootstrap.sheetPapers.filter((p) => !isStickerSheetPaper(p)),
    [bootstrap.sheetPapers],
  );
  const stickerPaperItems = useMemo(
    () => bootstrap.sheetPapers.filter((p) => isStickerSheetPaper(p)),
    [bootstrap.sheetPapers],
  );
  const stickerPaperId: string | null = stickerPaperItems[0]?.id ?? null;
  const a3OnlyPaperIds = useMemo(
    () => new Set(bootstrap.sheetPapers.filter((p) => p.a3Native).map((p) => p.id)),
    [bootstrap.sheetPapers],
  );
  const bcDefaultSheetPaperId = bcPaperItems[0]?.id ?? null;

  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const submitIds = useSubmitIds();
  // «Повторить заказ» of another order is a new submission.
  useEffect(() => submitIds.clear(), [submitIds, sourceOrderId]);
  const [error, setError] = useState("");
  /** The rows a failed save was about: its message goes once they change. */
  const [failedRows, setFailedRows] = useState<{ slots: AdminWizardSlot[]; assign: Record<string, SlotAssign> } | null>(null);
  if (failedRows && (failedRows.slots !== slots || failedRows.assign !== assignBySlot)) {
    setFailedRows(null);
    setError("");
  }
  /** A refused save that goes back to the rows: its message is under them, so it is scrolled into view. */
  const errorTextRef = useRef<HTMLParagraphElement>(null);
  const showErrorRef = useRef(false);
  useEffect(() => {
    if (!showErrorRef.current || !error || step !== "files") return;
    showErrorRef.current = false;
    errorTextRef.current?.scrollIntoView({ block: "center" });
  }, [error, step]);
  const [designsHydrating, setDesignsHydrating] = useState(false);
  // Per-file upload progress shown on the confirm step while submitting a NEW
  // order. `uploadPhase` drives whether we render the file checklist
  // ("uploading") or the "creating order" state. `uploadStatuses` is keyed by
  // slot id (one file per slot in the create wizard).
  const [uploadPhase, setUploadPhase] = useState<
    "idle" | "uploading" | "creating"
  >("idle");
  const [uploadStatuses, setUploadStatuses] = useState<
    Record<string, "pending" | "uploading" | "done" | "error">
  >({});
  /** «Пакет файлов» rows while saving: files uploaded so far («Загружено 312 / 1000»). */
  const [bulkProgress, setBulkProgress] = useState<Record<string, { done: number; total: number }>>({});
  const onBulkProgress = useCallback((slotId: string, done: number, total: number): void => {
    setBulkProgress((prev) => ({ ...prev, [slotId]: { done, total } }));
  }, []);
  /** «Пакет файлов» picker: unpacking a zip, or why the pick was refused. */
  const [bulkPickState, setBulkPickState] = useState<{ busy: boolean; error: string }>({ busy: false, error: "" });
  /** «Открыть как пакет карточек» of a row with an archive: unpacking it, or why it failed. */
  const [archiveOpening, setArchiveOpening] = useState<Record<string, { busy: boolean; error: string }>>({});
  /** Sticker «Пакет файлов» table data per slot object (stable while the slot is unchanged). */
  const pooledRowCache = useRef(new WeakMap<AdminWizardSlot, StickerPooledRowFiles>());
  // Sticker rows with a «Пакет файлов» are pooled: pieces = Σ copies, counted in pieces;
  // a sticker row without one is not. So are the pieces of a large-format pack.
  // Kept in the row state so every total / summary agrees.
  useEffect(() => {
    setAssignBySlot((prev) => {
      let next = prev;
      for (const s of slots) {
        const a = prev[s.id];
        if (!a) continue;
        let synced: SlotAssign = a;
        if (a.productType === "large_format_print") {
          // «Пакет файлов» of wide format: its pieces are those of its files.
          const pieces = isBulkSlot(s) ? String(slotLfPackPieces(s)) : a.copiesStr;
          if (a.copiesStr !== pieces) synced = { ...a, copiesStr: pieces };
        } else if (a.productType === "sticker_sheet" && a.sticker) {
          if (isBulkSlot(s)) synced = pooledStickerAssign(s, a);
          else if (a.sticker.pooled) synced = { ...a, sticker: { ...a.sticker, pooled: undefined, packDesigns: undefined } };
        }
        if (synced === a) continue;
        if (next === prev) next = { ...prev };
        next[s.id] = synced;
      }
      return next;
    });
  }, [slots, assignBySlot]);
  const [editLoading, setEditLoading] = useState(Boolean(sourceOrderId));
  const [editLoadError, setEditLoadError] = useState("");
  /**
   * Storefront (anvi.md) order being edited: the price field is the lines'
   * price, the server adds the delivery and takes the promo off (`extrasMdl`).
   */
  const [shopEdit, setShopEdit] = useState<WizardShopEdit | null>(null);
  /**
   * Storefront order edit: rows still at the buyer's price — row id → the
   * price field text it was given and what the row sold then
   * (`shopPriceSignature`). A change of what the row sells drops the price.
   */
  const [shopPricedRows, setShopPricedRows] = useState<ReadonlyMap<string, { price: string; total: number; sig: string }>>(
    () => new Map(),
  );
  /** The edited order does not exist (or was deleted): show «Заказ не найден» instead of an empty form. */
  const [editNotFound, setEditNotFound] = useState(false);
  /**
   * Set only in edit mode when we detect a legacy order with mixed LF
   * customer tiers. Holds the normalized tier ("retail"|"dealer") so the
   * banner can render the correct localized label. Null = no banner.
   */
  const [mixedTierBanner, setMixedTierBanner] = useState<
    LargeFormatCustomerType | null
  >(null);
  /** Picked exact-size files measured against the print size (`key`) they were read for. */
  const [exactFit, setExactFit] = useState<ReadonlyMap<File, { key: string; problem: ArtworkProblem | null }>>(new Map());
  const [mugUploadOk, setMugUploadOk] = useState<
    Record<string, SizeValidationResult | null>
  >({});
  const [nbUploadOk, setNbUploadOk] = useState<
    Record<string, SizeValidationResult | null>
  >({});
  const [penUploadOk, setPenUploadOk] = useState<
    Record<string, SizeValidationResult | null>
  >({});
  /**
   * Measured size of each business-card artwork face (`null` = undecodable).
   * Keyed by the file itself, not the row, so changing the card size re-judges
   * instantly without downloading a stored file again.
   */
  const [bcArtworkSizes, setBcArtworkSizes] = useState<
    ReadonlyMap<BcArtworkKey, BusinessCardSizeCm | null>
  >(() => new Map());
  const bcArtworkMeasuringRef = useRef(new Set<BcArtworkKey>());

  useEffect(() => {
    if (editOrderId) return;
    if (!initialClientId) return;
    let cancelled = false;
    fetch(`/api/admin/clients/${initialClientId}`)
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const c = (await res.json()) as {
          id: string;
          kind: string;
          phone: string | null;
          personName: string | null;
          companyName: string | null;
          companyIdno: string | null;
          isDealer: boolean;
        };
        setCustomer((prev) => {
          if (prev.selectedClient?.id === c.id) return prev;
          const nm =
            c.kind === "LEGAL"
              ? c.companyName && c.personName
                ? `${c.companyName} — ${c.personName}`
                : c.companyName || c.personName || ""
              : c.personName || "";
          return {
            ...prev,
            selectedClient: c,
            phone: c.phone ?? prev.phone,
            clientName: nm || prev.clientName,
            customerType: c.isDealer ? "dealer" : "retail",
          };
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [initialClientId, editOrderId]);

  useEffect(() => {
    if (!sourceOrderId) {
      setEditLoading(false);
      setEditLoadError("");
      return;
    }

    let cancelled = false;
    setEditLoading(true);
    setEditLoadError("");

    setEditNotFound(false);

    // «Повторить заказ»: which of the order's files can be reused (library / storage).
    let repeatFiles: Record<string, WizardReusedFile | null> | null = null;
    let repeatMissingPhotos: Record<string, string[]> = {};
    const repeatFilesPromise = repeatOrderId
      ? loadRepeatOrderFiles(repeatOrderId).then((m) => {
          repeatFiles = m.files;
          repeatMissingPhotos = m.missingPhotos;
        })
      : Promise.resolve();

    // Dealers reopen their own order from a cost-free prefill (409 once printing started).
    fetch(dealerMode ? `/api/cabinet/orders/${sourceOrderId}/edit` : `/api/admin/orders/${sourceOrderId}`)
      .then(async (res) => {
        await repeatFilesPromise;
        if (dealerMode && res.status === 409) throw new Error(DEALER_ORDER_LOCKED_CODE);
        if (res.status === 404) {
          if (!cancelled) {
            setEditNotFound(true);
            setEditLoading(false);
          }
          return null;
        }
        if (!res.ok) {
          const body = await res.text();
          throw new Error(body || res.statusText);
        }
        return res.json() as Promise<{
          /** "shop" for storefront orders (see `shopEdit`). */
          source?: string;
          orderNumber?: number;
          /** Storefront orders: why they cannot be edited, and what the price holds besides the lines. */
          shopEdit?: Omit<WizardShopEdit, "orderNumber"> & { block: { code: string; message: string } | null };
          phone: string;
          clientName: string | null;
          clientId: string | null;
          notes: string | null;
          price: number | null;
          /** Sent back with the save (`orderEditGuard.ts`). */
          editVersion?: string;
          /** Dealer urgency fee still charged (inside `price`). */
          dealerUrgencyFeeMdl?: number;
          /** Staff GET only: made by an admin / workshop account (`orderPriceGuard.ts`). */
          createdByStaff?: boolean;
          studioClient: CustomerFormValue["selectedClient"];
          /** «Набор»: units each saved set holds on the stock ledger. */
          giftSetStockHeld?: Array<{ setGroupId: string; variantId: string; sku: string; quantity: number }>;
          orderLines: Array<{
            id: string;
            sortOrder: number;
            productType: string;
            /** Mug / pen / notebook variant of the unified stock (the id the picker uses). */
            stockVariantId?: string | null;
            largeFormatMaterialId?: string | null;
            largeFormatLineData?: unknown;
            sheetPaperId?: string | null;
            businessCardLineData?: unknown;
            /** Staff only: the workshop's «Лист». */
            workshopSheet?: string | null;
            productionStatus?: string | null;
            layoutIssueReason?: string | null;
            dtfLineData?: unknown;
            uvLineData?: unknown;
            sublimationLineData?: unknown;
            mugProductSnapshot?: unknown;
            notebookProductSnapshot?: unknown;
            penProductSnapshot?: unknown;
            mugLayoutData: unknown;
            notebookLayoutData: unknown;
            penLayoutData?: unknown;
            /** Paper / mug / notebook / pen / «Другое изделие»: staff «ручная цена» per piece. */
            manualUnitPriceMdl?: number | string | null;
            /** «Другое изделие»: name, comment, pieces. */
            customItemData?: unknown;
            stockItemData?: unknown;
            /** Dealer edit view: the studio's prices of the line (shown read-only). */
            studioPrice?: { unitMdl: number | null; lineTotalMdl: number | null } | null;
            /** Dealer edit view: what a sheet line was sold at (its line data carries no prices). */
            sheetSoldPrice?: { totalMdl: number; perSheetMdl: number; exception?: SheetPriceException } | null;
            /** «Набор»: set group id + set data. */
            setGroupId?: string | null;
            setData?: unknown;
            /** Storefront line as the buyer saw it (price, quantity). */
            shopLineData?: unknown;
            files: Array<{
              id: string;
              fileUrl?: string;
              fileName: string;
              copies: number;
              color: string;
              paperType: string | null;
              pageCount: number | null;
              /** Dealer edit view: the file as a photo magnet (staff read it from `shopLineData`). */
              photoMagnet?: PhotoMagnet | null;
              /** Sticker «Пакет файлов» of mixed sizes: the design's own size (mm). */
              stickerWidthMm?: number | null;
              stickerHeightMm?: number | null;
            }>;
          }>;
        }>;
      })
      .then((order) => {
        if (cancelled || !order) return;
        // Storefront orders: editable until paid online or sent to the workshop
        // (the server says why not). A repeat of one is a new studio order.
        const shopInfo = order.source === "shop" && editOrderId && !dealerMode ? (order.shopEdit ?? null) : null;
        if (order.source === "shop" && editOrderId && (dealerMode || !shopInfo || shopInfo.block)) {
          setEditLoadError(shopInfo?.block?.message ?? "Заказ сайта нельзя редактировать в мастере.");
          setEditLoading(false);
          return;
        }
        if (!order.orderLines?.length) {
          setEditLoadError("Order has no lines to edit");
          setEditLoading(false);
          return;
        }

        editBaseLineIdsRef.current = editOrderId ? order.orderLines.map((l) => l.id) : undefined;
        editVersionRef.current = editOrderId ? order.editVersion : undefined;
        currentFileIdsRef.current = null;
        loadedFilesRef.current = new Map(editOrderId ? order.orderLines.flatMap((l) => l.files).map((f) => [f.id, f]) : []);

        const mugs = mugProductItemsRef.current;
        const nbs = notebookProductItemsRef.current;
        const pens = penProductItemsRef.current;

        const lines = [...order.orderLines].sort(
          (a, b) => a.sortOrder - b.sortOrder,
        );
        const nextSlots: AdminWizardSlot[] = [];
        const nextAssign: Record<string, SlotAssign> = {};
        /** Row → line of the hydrated order it came from. */
        const slotRepeatSourceLine = new Map<string, string>();

        // «Набор»: units the saved order could not take (short → «Закупка»): not held.
        const shortVariantIds = procurementVariantIds(
          Boolean((order as { needsProcurement?: boolean }).needsProcurement),
          (order as { procurementMeta?: unknown }).procurementMeta,
        );
        // «Набор»: the ledger says what each saved set holds (short → nothing to add back).
        if (editOrderId) savedGoodsHeldRef.current = savedGoodsHeld(order.orderLines, order as { needsProcurement?: boolean; procurementMeta?: unknown });
        if (editOrderId) savedSetHeldRef.current = giftSetSavedHeldMap(order.giftSetStockHeld ?? []);
        /** Large-format lines that open as one «Пакет файлов» row; the other lines have a row per file. */
        const lfPackLines: Set<string> = lfPackLineIds(
          lines.map((line) => {
            const lfd = line.productType === "large_format_print" ? parseLargeFormatLineData(line.largeFormatLineData) : null;
            const ownPrice: number | null = dealerMode
              ? repeatFiles
                ? null
                : (line.studioPrice?.lineTotalMdl ?? null)
              : storedManualLineTotalMdl(line.largeFormatLineData);
            return {
              id: line.id,
              productType: line.productType,
              quantity: lfd?.quantity,
              files: line.files,
              cut: lfd != null && storedLfContourCutInput(lfd.contourCut) != null,
              // Rows of a line with its own price, a retail size preset or finishing are lines of their
              // own (`lfCutMergeKey`); the buyer's price of a storefront line stands on its one row.
              keepWhole:
                lfd != null &&
                (ownPrice != null ||
                  (lfd.sizePresetSnapshot?.presetId != null && lfd.customerType !== "dealer") ||
                  Boolean(lfFinishingRowFromStored(lfd).lfExtras) ||
                  (shopInfo != null && line.files.every((f) => f.copies === 1))),
              rows: isGiftSetBoxLineType(line.productType)
                ? 0
                : isStockItemProductType(line.productType)
                  ? 1
                : line.productType === CUSTOM_ITEM_PRODUCT_TYPE
                  ? repeatFiles
                    ? 1
                    : Math.max(1, line.files.length)
                  : wizardRowFilesForLine(line.productType, line.files, {
                      zoneIds: wizardLineZoneIds(line),
                      stickerPooled: parseBusinessCardLineData(line.businessCardLineData)?.stickerSheet?.pooled === true,
                    }).rowFiles.length,
            };
          }),
          MAX_WIZARD_SLOTS,
        );
        // A repeated shop order becomes a studio one, so its photos open as one row too.
        const printRefs = (l: (typeof lines)[number]) => l.files.map((x) => ({ ...x, fileUrl: x.fileUrl ?? "" }));
        const photoPacks =
          repeatFiles || !shopInfo
            ? photoPackLineIds(lines, MAX_WIZARD_SLOTS, repeatFiles ? (l) => repeatsAsOneRow(l.shopLineData, printRefs(l), MAX_WIZARD_SLOTS) : undefined)
            : new Set<string>();
        for (const line of lines) {
          // A storefront line is a cart line of the buyer: it never folds into another one.
          const sourceLine: LfCutSourceLine | undefined = editOrderId ? lfCutSourceLine(line, { shop: shopInfo != null }) : undefined;
          // «Набор»: what this set already took from stock (stock line; older orders: the first line).
          const heldSet = line.setGroupId ? parseOrderLineSetData(line.setData) : null;
          const heldSku = heldSet ? (heldSet.boxSku ?? heldSet.setItemSku ?? null) : null;
          // One-line ready set (v1): the set item is the UV line's own stock item.
          const legacyVariantId =
            heldSet && isLegacyReadySetLine(heldSet) ? (parseUvLineData(line.uvLineData)?.item?.variantId ?? null) : null;
          const heldVariantId = line.stockVariantId ?? legacyVariantId;
          const heldShort = Boolean(heldVariantId && shortVariantIds.has(heldVariantId));
          // Only an edit gets this order's stock back; a repeat is a new order.
          if (editOrderId && line.setGroupId && heldSet && (heldSku || legacyVariantId) && !heldShort) {
            savedSetUnitRef.current.set(line.setGroupId, { sku: heldSku, variantId: heldVariantId, quantity: heldSet.quantity });
          }
          // «Набор»: the stock line is not a row (no file) — the wizard sends it again with its set.
          if (isGiftSetBoxLineType(line.productType)) {
            if (line.setGroupId) setBoxLineIdsRef.current.set(line.setGroupId, line.id);
            storedLineTypesRef.current.set(line.id, line.productType);
            continue;
          }
          // «Товар со склада»: one row without a file. A dealer cannot order it again, only see it on the order.
          if (isStockItemProductType(line.productType)) {
            storedLineTypesRef.current.set(line.id, line.productType);
            if (dealerMode && !editOrderId) continue;
            const data = publicStockItemLineData(line.stockItemData);
            const variantId: string = line.stockVariantId ?? "";
            const sid = newSlotId();
            slotRepeatSourceLine.set(sid, line.id);
            nextSlots.push({ id: sid, ...(repeatFiles ? { sourceOrderLineId: null } : { sourceOrderLineId: line.id, sourceLine }) });
            const base = defaultAssign(
              mugs,
              nbs,
              pens,
              lfMaterialItemsRef.current[0]?.id ?? null,
              dealerMode ? "dealer" : "retail",
              bcDefaultSheetPaperIdRef.current,
            );
            const storedUnit = dealerMode ? (line.studioPrice?.unitMdl ?? null) : storedManualUnitPriceMdl(line.manualUnitPriceMdl);
            // A repeat is a new order: today's price of the goods, when the card has one.
            const unit = repeatFiles ? (stockGoodsUnitPriceMdl(goodsById.get(variantId), customerTypeRef.current) ?? storedUnit) : storedUnit;
            base.productType = STOCK_ITEM_PRODUCT_TYPE;
            base.paperPrint = null;
            base.copiesStr = String(data?.quantity ?? 1);
            base.stockItem = { variantId, comment: data?.comment ?? "", stored: data ? { variantId, data } : null };
            base.linePriceStr = unit != null ? String(unit) : "";
            nextAssign[sid] = base;
            continue;
          }
          // «Другое изделие»: a row per file (none: one row without a file), name / comment / pieces on the row.
          if (line.productType === CUSTOM_ITEM_PRODUCT_TYPE) {
            storedLineTypesRef.current.set(line.id, line.productType);
            const data = parseCustomItemLineData(line.customItemData);
            const lineFiles = [...line.files].sort((x, y) => x.fileName.localeCompare(y.fileName));
            // A repeat is a new order: one row (a row per file would repeat the quantity).
            const rows: ((typeof lineFiles)[number] | null)[] =
              lineFiles.length === 0 ? [null] : repeatFiles ? [lineFiles[0]!] : lineFiles;
            for (const f of rows) {
              const sid = newSlotId();
              slotRepeatSourceLine.set(sid, line.id);
              if (repeatFiles) {
                const reused: WizardReusedFile | null = f ? (repeatFiles[f.id] ?? null) : null;
                nextSlots.push({ id: sid, reuse: reused ?? undefined, sourceOrderLineId: null });
              } else {
                nextSlots.push({
                  id: sid,
                  ...(f
                    ? {
                        existingFile: {
                          id: f.id,
                          fileName: f.fileName,
                          copies: f.copies,
                          color: f.color,
                          paperType: f.paperType,
                          pageCount: f.pageCount,
                          ...(f.fileUrl ? { fileUrl: f.fileUrl } : {}),
                        },
                      }
                    : {}),
                  sourceOrderLineId: line.id,
                  sourceLine,
                });
              }
              const base = defaultAssign(
                mugs,
                nbs,
                pens,
                lfMaterialItemsRef.current[0]?.id ?? null,
                dealerMode ? "dealer" : "retail",
                bcDefaultSheetPaperIdRef.current,
              );
              base.productType = CUSTOM_ITEM_PRODUCT_TYPE;
              base.paperPrint = null;
              base.copiesStr = String(data?.quantity ?? f?.copies ?? 1);
              base.customItem = { name: data?.name ?? "", comment: data?.comment ?? "" };
              base.linePriceStr = "";
              if (!repeatFiles) {
                const storedManual = dealerMode
                  ? (line.studioPrice?.unitMdl ?? null)
                  : storedManualUnitPriceMdl(line.manualUnitPriceMdl);
                if (storedManual != null) base.linePriceStr = String(storedManual);
              }
              nextAssign[sid] = base;
            }
            continue;
          }
          const lineSet = line.setGroupId ? parseOrderLineSetData(line.setData) : null;
          // A ready gift set: its files in the order of the set's print places (thermos, notebook, pen).
          const zoneRank = (f: { paperType: string | null }): number => {
            const z = uvZoneIdFromPaperType(f.paperType);
            const k = z ? (lineSet?.zoneIds ?? []).indexOf(z) : -1;
            return k === -1 ? 99 : k;
          };
          const {
            rowFiles: lineRowFiles,
            businessCardBack,
            zoneFiles: storedZoneFiles,
            rowZoneId: storedRowZoneId,
            lfBatchFiles,
          } = wizardRowFilesForLine(
            line.productType,
            [...line.files].sort((a, b) =>
              lineSet?.kind === "ready" ? zoneRank(a) - zoneRank(b) : a.fileName.localeCompare(b.fileName),
            ),
            // DTF / UV: one item with a print per zone comes back as one row («Набор» lines excluded).
            // Large format «Пакет файлов»: every file on one row.
            {
              zoneIds: wizardLineZoneIds(line),
              lfFileBatch: lfPackLines.has(line.id),
              stickerPooled:
                line.productType === "sticker_sheet" &&
                parseBusinessCardLineData(line.businessCardLineData)?.stickerSheet?.pooled === true,
            },
          );
          const photoPack = photoPacks.has(line.id) ? lineRowFiles : null;
          const repeated = repeatFiles && line.productType === "paper_print" ? repeatedPrints(line.shopLineData, printRefs(line)) : null;
          const repeatedPrint = (x: (typeof line.files)[number]): RepeatedPrint | null => repeated?.[line.files.indexOf(x)] ?? null;
          /** Files of the pack the order can have: a repeated one only those still stored. */
          const packFiles = photoPack?.filter((x) => !repeatFiles || repeatFiles[x.id] != null) ?? [];
          const rowFiles = photoPack ? (packFiles.length > 0 ? packFiles : photoPack).slice(0, 1) : lineRowFiles;
          const packSlot: Pick<AdminWizardSlot, "cardPackName" | "photoPack"> =
            packFiles.length > 0
              ? {
                  cardPackName: useLanguageStore.getState().t.common.filesCount(packFiles.length),
                  photoPack: packFiles.map((x) => ({
                    id: x.id,
                    fileName: x.fileName,
                    copies: x.copies,
                    pageCount: x.pageCount,
                    ...(repeatFiles ? { reuse: repeatFiles[x.id]!, print: repeatedPrint(x) } : {}),
                    ...(/^https?:/i.test(repeatFiles?.[x.id]?.fileUrl ?? x.fileUrl ?? "") ? { isLink: true } : {}),
                  })),
                }
              : {};
          /** The other zones' files on the line's first row (a repeat reuses what is still stored). */
          const storedZoneFileEntries = (): WizardZoneFiles => {
            const zoneFiles: WizardZoneFiles = {};
            for (const { zoneId, file: zf } of storedZoneFiles ?? []) {
              const entry: WizardZoneFile | null = repeatFiles
                ? repeatFiles[zf.id]
                  ? { reuse: repeatFiles[zf.id]! }
                  : null
                : { existing: { id: zf.id, fileName: zf.fileName, paperType: zf.paperType } };
              if (entry) zoneFiles[zoneId] = entry;
            }
            return zoneFiles;
          };
          storedLineTypesRef.current.set(line.id, line.productType);
          /** «Пакет файлов» of a cut line: files printed more than once keep their copies. */
          const lfPackCopies = (files: readonly { copies: number }[]): { lfPackCopies?: number[] } =>
            line.productType === "large_format_print" && files.some((x) => x.copies !== 1) ? { lfPackCopies: files.map((x) => x.copies) } : {};
          // Sticker «Пакет файлов» of mixed sizes: its row size (the files' own sizes are against it).
          const storedStickerSheet =
            line.productType === "sticker_sheet" ? parseBusinessCardLineData(line.businessCardLineData)?.stickerSheet : null;
          const storedStickerRowSize =
            storedStickerSheet?.mixedSizes ? { widthMm: storedStickerSheet.widthMm, heightMm: storedStickerSheet.heightMm } : null;
          // Sticker «Пакет файлов» counted «листов»: each file's sheets come back (pieces ÷ its count per sheet).
          const storedStickerData =
            line.productType === "sticker_sheet" && stickerLineBySheets(storedStickerSheet)
              ? parseBusinessCardLineData(line.businessCardLineData)
              : null;
          // «Пакет файлов» of cards: one row with every design (a dealer's save leaves the studio's pack as stored).
          const storedPack =
            line.productType === "postcard" ? (parseBusinessCardLineData(line.businessCardLineData)?.postcard?.pack ?? null) : null;
          const cardPack = storedPack && !dealerMode ? cardPackFromStored(storedPack, line.files, repeatFiles) : null;
          for (const [rowIdx, f] of rowFiles.entries()) {
            const sid = newSlotId();
            slotRepeatSourceLine.set(sid, line.id);
            if (cardPack) {
              const { rowName } = useLanguageStore.getState().t.postcardPack;
              nextSlots.push({
                id: sid,
                ...(cardPack.cards.length > 0 ? { cardPackName: rowName } : { missingFileName: rowName }),
                sourceOrderLineId: repeatFiles ? null : line.id,
              });
            } else if (repeatFiles) {
              // A new order: reuse what is still stored, flag the rest. A
              // multi-file line becomes one row per file, as the server stores
              // new orders (`expandToOneFilePerLine`).
              if (lfBatchFiles) {
                // «Пакет файлов»: one row with the files still stored.
                const stored = repeatFiles;
                const keptFiles = lfBatchFiles.filter((bf) => stored[bf.id] != null);
                const kept: WizardReusedFile[] = keptFiles.map((bf) => stored[bf.id]!);
                nextSlots.push({
                  id: sid,
                  reuse: kept[0],
                  bulkReuse: kept.length > 0 ? kept : undefined,
                  bulkCopies: kept.length > 0 ? keptFiles.map((bf) => bf.copies) : undefined,
                  ...lfPackCopies(keptFiles),
                  ...(storedStickerRowSize ? { bulkSizes: pooledSizesFromStored(keptFiles, storedStickerRowSize) } : {}),
                  ...(storedStickerData && kept.length > 0 ? { bulkSheets: storedStickerPackSheets(storedStickerData, keptFiles) ?? undefined } : {}),
                  bulkMissingCount: lfBatchFiles.length - kept.length || undefined,
                  missingFileName: kept.length > 0 ? undefined : lfBulkCopy().rowLabel(lfBatchFiles.length),
                  sourceOrderLineId: null,
                });
              } else if (photoPack) {
                nextSlots.push({
                  id: sid,
                  ...packSlot,
                  ...(packFiles.length > 0
                    ? { photoPackMissing: photoPack.length - packFiles.length || undefined }
                    : { missingFileName: useLanguageStore.getState().t.common.filesCount(photoPack.length) }),
                  sourceOrderLineId: null,
                });
              } else {
              const reused: WizardReusedFile | null = repeatFiles[f.id] ?? null;
              nextSlots.push({
                id: sid,
                reuse: reused ?? undefined,
                missingFileName: reused ? undefined : f.fileName,
                sourceOrderLineId: null,
              });
              }
            } else {
              const counts = storedPack ? postcardPackCounts(storedPack) : null;
              nextSlots.push({
                id: sid,
                ...(counts ? { cardPackName: useLanguageStore.getState().t.postcardPack.lockedName(counts.designs, counts.pieces) } : {}),
                ...packSlot,
                ...(lfBatchFiles
                  ? {
                      bulkExisting: lfBatchFiles.map((bf) => ({ id: bf.id, fileName: bf.fileName, copies: bf.copies })),
                      bulkCopies: lfBatchFiles.map((bf) => bf.copies),
                      ...lfPackCopies(lfBatchFiles),
                      // Sticker pack of mixed sizes: each design's own size (the row size → null).
                      ...(storedStickerRowSize ? { bulkSizes: pooledSizesFromStored(lfBatchFiles, storedStickerRowSize) } : {}),
                      // «Листов»: each design's whole sheets.
                      ...(storedStickerData ? { bulkSheets: storedStickerPackSheets(storedStickerData, lfBatchFiles) ?? undefined } : {}),
                    }
                  : {}),
                existingFile: {
                  id: f.id,
                  fileName: f.fileName,
                  copies: f.copies,
                  color: f.color,
                  paperType: f.paperType,
                  pageCount: f.pageCount,
                  ...(f.fileUrl ? { fileUrl: f.fileUrl } : {}),
                },
                sourceOrderLineId: line.id,
                sourceLine,
              });
            }
            const base = defaultAssign(
              mugs,
              nbs,
              pens,
              lfMaterialItemsRef.current[0]?.id ?? null,
              // Dealers: every row is priced at the dealer tier from the start.
              dealerMode ? "dealer" : "retail",
              bcDefaultSheetPaperIdRef.current,
            );
            const pt = line.productType as ProductType;
            base.productType = pt;
            base.copiesStr = String(f.copies);
            base.linePriceStr = "";
            // Staff «ручная цена» saved on the line comes back into the price field:
            // per piece on every row, a line total on the line's first row only.
            if (dealerMode) {
              // The studio's price of the line (read-only for the dealer; the server keeps it on save).
              const studio: number | null = isManualUnitPriceType(pt)
                ? (line.studioPrice?.unitMdl ?? null)
                : rowIdx === 0
                  ? (line.studioPrice?.lineTotalMdl ?? null)
                  : null;
              if (studio != null && !repeatFiles) base.linePriceStr = String(studio);
            } else {
              const storedManual: number | null = isManualUnitPriceType(pt)
                ? storedManualUnitPriceMdl(line.manualUnitPriceMdl)
                : rowIdx === 0 && isManualTotalSnapshotType(pt)
                  ? storedManualLineTotalMdl(
                      pt === "large_format_print"
                        ? line.largeFormatLineData
                        : pt === "dtf_apparel"
                          ? line.dtfLineData
                          : pt === "uv_print"
                            ? line.uvLineData
                            : line.sublimationLineData,
                    )
                  : null;
              if (storedManual != null) base.linePriceStr = String(storedManual);
            }
            if (pt === "paper_print") {
              base.paperPrint = paperPrintFromStoredFile(f, storedFileMagnet(line, f));
              if (packFiles.length > 0) {
                base.copiesStr = String(packFiles.reduce((n, x) => n + x.copies, 0));
                base.cardPackLocked = true;
              }
              const print: RepeatedPrint | null = base.paperPrint.magnet ? null : repeatedPrint(f);
              if (print) {
                // A new order at the price list, also of anvi.md: the row says all its record did (one row of many documents: each file does).
                base.paperPrint = { ...base.paperPrint, photo: print.finish, photoLook: print.look, sides: packFiles.length > 0 ? undefined : print.sides, pageCount: base.paperPrint.pageCount ?? print.pages };
              }
              if (!dealerMode && !shopInfo && isWalkInPrintRecord(line.shopLineData)) {
                const ref = { fileUrl: f.fileUrl ?? "", fileName: f.fileName };
                const photo = orderedPhotosOfFiles(line.shopLineData, line.files.map((x) => ({ ...x, fileUrl: x.fileUrl ?? "" })))?.[line.files.indexOf(f)];
                if (!base.paperPrint.magnet && photo) base.paperPrint.photo = photo.finish;
                const atList: boolean =
                  order.studioClient?.isDealer !== true && isAtListPrice(line.shopLineData, storedManualUnitPriceMdl(line.manualUnitPriceMdl));
                // The price of the list follows the row; a typed one stays in the field.
                if (!repeatFiles) base.walkIn = { record: recordOfFile(line.shopLineData, ref), ...ref, unitMdl: storedManualUnitPriceMdl(line.manualUnitPriceMdl) };
                if (atList && (!repeatFiles || photo || print)) base.linePriceStr = "";
              }
            } else {
              base.paperPrint = null;
            }
            if (pt === "mug") {
              // Mug ids are unified variant ids.
              const mugId: string | null = line.stockVariantId ?? null;
              base.mugPick =
                mugId != null
                  ? { type: "catalog", productId: mugId }
                  : { type: "other" };
              base.mugLayoutData =
                parseLayoutJson<MugLayoutData>(line.mugLayoutData) ?? undefined;
              base.mugProductSnapshot =
                line.mugProductSnapshot != null &&
                typeof line.mugProductSnapshot === "object"
                  ? (line.mugProductSnapshot as Record<string, unknown>)
                  : null;
            }
            if (pt === "notebook") {
              // Notebook ids are unified variant ids.
              const nbId: string | null = line.stockVariantId ?? null;
              base.nbPick =
                nbId != null
                  ? { type: "catalog", productId: nbId }
                  : { type: "other" };
              base.notebookLayoutData =
                parseLayoutJson<NotebookLayoutData>(
                  line.notebookLayoutData,
                ) ?? undefined;
              base.notebookProductSnapshot =
                line.notebookProductSnapshot != null &&
                typeof line.notebookProductSnapshot === "object"
                  ? (line.notebookProductSnapshot as Record<string, unknown>)
                  : null;
              // «Печать с двух сторон»: the back cover file rides on the row.
              if (rowIdx === 0 && storedRowZoneId) {
                base.nbTwoSided = true;
                base.rowZoneId = storedRowZoneId;
                base.zoneFiles = storedZoneFileEntries();
              }
            }
            if (pt === "pen") {
              // Pen ids are unified variant ids.
              const penId: string | null = line.stockVariantId ?? null;
              base.penPick =
                penId != null
                  ? { type: "catalog", productId: penId }
                  : { type: "other" };
              base.penLayoutData =
                parseLayoutJson<PenLayoutData>(line.penLayoutData) ?? undefined;
              base.penProductSnapshot =
                line.penProductSnapshot != null &&
                typeof line.penProductSnapshot === "object"
                  ? (line.penProductSnapshot as Record<string, unknown>)
                  : null;
            }
            if (pt === "large_format_print") {
              const lfd = parseLargeFormatLineData(line.largeFormatLineData);
              base.lfMaterialId =
                line.largeFormatMaterialId ?? lfd?.materialSnapshot.id ?? null;
              // Populate selection value from lineData or fall back to materialId.
              if (lfd?.materialFamilyKey && lfd?.pricingPolicy === "min_sufficient_width") {
                base.lfSelectionValue = `family:${lfd.materialFamilyKey}`;
              } else if (base.lfMaterialId) {
                base.lfSelectionValue = `material:${base.lfMaterialId}`;
              } else {
                base.lfSelectionValue = null;
              }
              if (lfd) {
                // A cut line with several artworks: each row its file's copies.
                base.copiesStr = String(lfHydratedRowCopies(lfd, f.copies, rowFiles.length));
                base.lfPrintWidthCmStr = String(lfd.printWidthCm);
                base.lfPrintHeightCmStr = String(lfd.printHeightCm);
                base.lfCustomerType = lfd.customerType;
                base.lfSizePresetId = lfd.sizePresetSnapshot?.presetId ?? null;
                Object.assign(base, lfFinishingRowFromStored(lfd));
                // The cut as chosen only (no stored frames / metres / fee).
                base.lfContourCut = storedLfContourCutInput(lfd.contourCut);
                base.lfCanvasEdge = lfd.canvasEdge ?? null;
              }
              // «Пакет файлов»: the pieces of the files still on the row (a repeat may have lost some).
              const bulkRow = nextSlots[nextSlots.length - 1];
              if (lfBatchFiles && bulkRow && isBulkSlot(bulkRow)) base.copiesStr = String(slotLfPackPieces(bulkRow));
            }
            if (isSheetProductType(pt)) {
              const bcd = parseBusinessCardLineData(line.businessCardLineData);
              base.bcSheetPaperId =
                line.sheetPaperId ?? bcd?.paperSnapshot.id ?? null;
              base.bcBackExistingFile =
                businessCardBack != null && !repeatFiles
                  ? {
                      id: businessCardBack.id,
                      fileName: businessCardBack.fileName,
                    }
                  : null;
              base.bcBackReuse =
                businessCardBack != null && repeatFiles ? (repeatFiles[businessCardBack.id] ?? null) : null;
              if (cardPack) {
                base.bcBackExistingFile = null;
                base.bcBackReuse = null;
                base.cardPack = cardPack.cards.length > 0 ? cardPack : null;
              } else if (storedPack) base.cardPackLocked = true;
              if (bcd) {
                // Staff «ручная цена» saved on the line comes back into the price field.
                const storedManual = storedManualSheetLineTotalMdl(bcd);
                if (storedManual != null && !dealerMode) base.linePriceStr = String(storedManual);
                base.copiesStr = pt === "sticker_sheet" ? stickerCopiesStrFromLineData(bcd) : String(bcd.quantity);
                if (pt === "sticker_sheet") base.sticker = stickerDraftFromLineData(bcd);
                if (pt === "postcard") base.postcard = postcardDraftFromLineData(bcd);
                // Flyers: the wizard's lamination, or the one a storefront buyer paid for.
                if (pt === "flyer") base.flyerLamination = bcd.flyerLamination?.finish ?? bcd.shopPrint?.lamination ?? "none";
                base.bcSides = bcd.sides;
                base.lfCustomerType = bcd.customerType;
                const trim = businessCardTrimSize(bcd);
                // An unchanged run keeps the workshop's sheet (`workshopSheetAfterEdit`).
                const printed = effectiveSheetLine(pt, bcd, line.workshopSheet);
                base.bcPresetId = bcd.presetId ?? "custom";
                base.bcTrimWidthStr = String(trim.widthCm);
                base.bcTrimHeightStr = String(trim.heightCm);
                // The calculated price (a manual one lives in the price field). Dealers get it apart
                // from the line data; without it the row is priced by the calculator.
                const sold = dealerMode
                  ? (line.sheetSoldPrice ?? null)
                  : {
                      totalMdl: withoutManualSheetLinePrice(bcd).totalSellPriceMdl,
                      perSheetMdl: bcd.pricePerSheetMdl,
                    };
                base.bcStored = sold && {
                  productType: pt,
                  sheetPaperId: base.bcSheetPaperId,
                  quantity: bcd.quantity,
                  sides: bcd.sides,
                  customerType: bcd.customerType,
                  trimWidthCm: trim.widthCm,
                  trimHeightCm: trim.heightCm,
                  totalSellPriceMdl: sold.totalMdl,
                  pricePerSheetMdl: sold.perSheetMdl,
                  cardsPerSheet: bcd.cardsPerSheet,
                  postcardFormat: bcd.postcard?.figuredCut ? undefined : printed.postcard?.format,
                  printed:
                    pt === "business_card" || pt === "flyer"
                      ? { format: printed.printSheet?.format ?? "A4+", sheets: printed.sheetsUsed, a4Sheets: sheetLinePaperSheets(printed) }
                      : undefined,
                  sticker: bcd.stickerSheet
                    ? {
                        shape: bcd.stickerSheet.shape,
                        cut: bcd.stickerSheet.cut,
                        format: bcd.stickerSheet.format,
                        cutMode:
                          bcd.stickerSheet.shape === "contour" && bcd.stickerSheet.cut
                            ? (bcd.stickerSheet.cutMode ?? "shape")
                            : "shape",
                        kaymaMm: stickerLineKaymaMm(bcd.stickerSheet),
                        pooled: bcd.stickerSheet.pooled === true,
                        // A pack of mixed sizes / «листов»: what its sheets depend on (`stickerPackSizesKey`).
                        sizesKey: stickerPackSizesKey(bcd.stickerSheet),
                      }
                    : null,
                  postcardKey: postcardPricingKey(bcd.postcard),
                  ...(bcd.postcard
                    ? {
                        postcardPurpose: bcd.postcard.purpose,
                        ...(bcd.postcard.a3NativePaper ? { a3NativePaper: true } : {}),
                      }
                    : {}),
                  ...(dealerMode && line.sheetSoldPrice?.exception ? { exception: line.sheetSoldPrice.exception } : {}),
                  ...(bcd.sheetPricing?.exception
                    ? {
                        exception: bcd.sheetPricing.exception,
                        // A manual price hides it anyway; dealers never see the breakdown.
                        ...(dealerMode ? {} : { exceptionPricing: bcd.sheetPricing }),
                      }
                    : {}),
                  packSheets: bcd.postcard?.pack ? bcd.sheetsUsed : undefined,
                  packSpiral: postcardSpiralKey(bcd.postcard?.pack, bcd.paperSnapshot.gsm),
                  sheetPaperGsm: bcd.paperSnapshot.gsm ?? null,
                  flyerLamination: bcd.flyerLamination?.finish ?? bcd.shopPrint?.lamination ?? "none",
                };
              }
            }
            if (lineSet && line.setGroupId) {
              // «Набор»: the row keeps its set; its price comes from the set, not the price field.
              const ready = lineSet.kind === "ready";
              base.giftSet = giftSetRowFromLine(line.setGroupId, lineSet, {
                zoneId: ready ? (uvZoneIdFromPaperType(f.paperType) ?? undefined) : undefined,
                readyVariantId: ready ? (parseUvLineData(line.uvLineData)?.item?.variantId ?? undefined) : undefined,
              });
              // «Повторить заказ» is a new order: today's template price (the server has no stored price for it).
              // Nor a claim on a colour that is «Нет в наличии» now: another one has to be picked.
              if (repeatFiles) base.giftSet = { ...base.giftSet, savedPrice: null, savedReady: null };
              base.copiesStr = String(lineSet.quantity);
              base.linePriceStr = "";
              base.lfCustomerType = lineSet.customerType;
              if (ready) {
                // Wizard-side a ready-set row is a «print place» row (saved as notebook / pen / UV).
                base.productType = "uv_print";
                base.uv = null;
                nextAssign[sid] = base;
                continue;
              }
            }
            if (pt === "dtf_apparel") {
              const dtfData = parseDtfLineData(line.dtfLineData);
              if (dtfData) {
                base.dtf = dtfDraftFromLineData(dtfData, dtfCatalogRef.current);
                base.lfCustomerType = dtfData.customerType;
              }
              if (rowIdx === 0 && storedRowZoneId) {
                base.rowZoneId = storedRowZoneId;
                base.zoneFiles = storedZoneFileEntries();
              }
              nextAssign[sid] = withDtfDraft(base, dtfCatalogRef.current);
              continue;
            }
            if (pt === "uv_print") {
              const uvData = parseUvLineData(line.uvLineData);
              if (uvData) {
                base.uv = uvDraftFromLineData(uvData);
                base.lfCustomerType = uvData.customerType;
              }
              if (rowIdx === 0 && storedRowZoneId) {
                base.rowZoneId = storedRowZoneId;
                base.zoneFiles = storedZoneFileEntries();
              }
              nextAssign[sid] = withUvDraft(base, uvCatalogRef.current);
              continue;
            }
            if (pt === "sublimation_print") {
              const sublData = parseSublimationLineData(line.sublimationLineData);
              if (sublData) {
                base.sublimation = sublimationDraftFromLineData(sublData);
                base.lfCustomerType = sublData.customerType;
              }
              if (rowIdx === 0 && storedRowZoneId) {
                base.rowZoneId = storedRowZoneId;
                base.zoneFiles = storedZoneFileEntries();
              }
              nextAssign[sid] = withSublimationDraft(base, sublimationCatalogRef.current);
              continue;
            }
            // A repeat may have lost designs: the run is what is left.
            nextAssign[sid] = withCardPackRun(base);
          }
        }

        // A repeated order is priced at today's rates: drop the sold-price snapshots.
        // Layout photos gone from storage leave the mug / notebook / pen layout (with a warning).
        if (repeatFiles) {
          for (const sl of nextSlots) {
            const lineId = slotRepeatSourceLine.get(sl.id);
            const missing = lineId ? repeatMissingPhotos[lineId] : undefined;
            const a = nextAssign[sl.id];
            if (!missing?.length || !a) continue;
            const gone = new Set(missing);
            const mug = withoutMissingLayoutPhotos(a.mugLayoutData ?? undefined, gone);
            const nb = withoutMissingLayoutPhotos(a.notebookLayoutData ?? undefined, gone);
            const pen = withoutMissingLayoutPhotos(a.penLayoutData ?? undefined, gone);
            const removed = mug.removed + nb.removed + pen.removed;
            if (removed === 0) continue;
            nextAssign[sl.id] = {
              ...a,
              mugLayoutData: mug.layout ?? a.mugLayoutData,
              notebookLayoutData: nb.layout ?? a.notebookLayoutData,
              penLayoutData: pen.layout ?? a.penLayoutData,
            };
            sl.expiredPhotoCount = removed;
          }
          for (const sid of Object.keys(nextAssign)) nextAssign[sid] = { ...nextAssign[sid]!, bcStored: null };
        }

        // Derive the order-level tier from the hydrated LF lines. Client's
        // isDealer flag wins when a registered client is attached; otherwise
        // fall back to the first LF line's tier; else default to retail.
        // If distinct tiers were present, we normalize + flag for a banner
        // so the operator knows to double-check prices.
        const lfTiers = Object.values(nextAssign)
          .filter((a) => a.productType === "large_format_print")
          .map((a) => a.lfCustomerType);
        const hadMixedTiers = new Set(lfTiers).size > 1;
        // A storefront order is a retail sale, whoever the phone belongs to.
        const chosenTier: LargeFormatCustomerType = dealerMode
          ? "dealer"
          : shopInfo
          ? "retail"
          : order.studioClient
          ? order.studioClient.isDealer
            ? "dealer"
            : "retail"
          : lfTiers[0] ?? "retail";

        // Storefront order: every row starts at the buyer's price.
        const shopPriced = new Map<string, { price: string; total: number; sig: string }>();
        if (shopInfo) {
          for (const line of lines) {
            const rows = nextSlots
              .filter((x) => x.sourceOrderLineId === line.id)
              .map((x) => ({
                slotId: x.id,
                fileId: x.existingFile?.id ?? null,
                copies: Number(nextAssign[x.id]?.copiesStr) || 0,
              }));
            for (const [sid, { price, total }] of shopRowPrices(line, rows)) {
              const a = nextAssign[sid];
              if (!a || a.giftSet) continue;
              a.linePriceStr = price;
              shopPriced.set(sid, { price, total, sig: shopPriceSignature(a) });
            }
          }
        }
        setShopPricedRows(shopPriced);
        setShopEdit(
          shopInfo
            ? {
                extrasMdl: shopInfo.extrasMdl,
                deliveryMdl: shopInfo.deliveryMdl,
                discountMdl: shopInfo.discountMdl,
                promoCode: shopInfo.promoCode,
                paymentProvider: shopInfo.paymentProvider,
                orderNumber: order.orderNumber ?? null,
              }
            : null,
        );
        setSlots(nextSlots);
        setAssignBySlot(nextAssign);
        const staffFee = dealerMode || repeatFiles ? 0 : (order.dealerUrgencyFeeMdl ?? 0);
        setStaffUrgencyFeeMdl(staffFee);
        setDealerPriceNowMdl(
          dealerMode && editOrderId && order.price != null ? round2(Number(order.price) - (order.dealerUrgencyFeeMdl ?? 0)) : null,
        );
        // A repeat is a new staff order; an edit keeps who made the order.
        setEditCreatedByStaff(Boolean(repeatFiles) || order.createdByStaff !== false);
        // Dealer urgency fee still charged: the field is the goods price (price − fee);
        // the server adds the fee back on save. A repeat starts with a calculated price.
        // Storefront order: the field is the lines' price (price − delivery + promo discount).
        const loadedPriceStr: string =
          !repeatFiles && order.price != null && Number.isFinite(Number(order.price))
            ? round2(Number(order.price) - staffFee - (shopInfo?.extrasMdl ?? 0)).toFixed(2)
            : "";
        setCustomer({
          ...EMPTY_CUSTOMER_VALUE,
          phone: order.phone,
          clientName: order.clientName ?? "",
          // A repeat starts with an empty comment, but for what was chosen for files without a price.
          notes: repeatFiles ? choiceLinesOfNotes(order.notes) : (order.notes ?? ""),
          priceStr: loadedPriceStr,
          autoPriceStr: loadedPriceStr,
          selectedClient: order.studioClient ?? null,
          customerType: chosenTier,
        });
        setMixedTierBanner(hadMixedTiers ? chosenTier : null);
        setEditLoading(false);
      })
      .catch((e) => {
        if (!cancelled) {
          setEditLoadError(
            e instanceof Error ? e.message : "Failed to load order",
          );
          setEditLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // `dealerMode` is fixed for the page's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceOrderId]);

  const syncAssignForSlots = useCallback(() => {
    setAssignBySlot((prev) => {
      // Nothing to add or drop: the same object, so the message of a failed save stays (`failedRows`).
      if (slots.every((s) => prev[s.id]) && Object.keys(prev).length === slots.length) return prev;
      const next = { ...prev };
      for (const s of slots) {
        if (!next[s.id]) {
          next[s.id] = defaultAssign(
            mugProductItems,
            notebookProductItems,
            penProductItems,
            lfMaterialItems[0]?.id ?? null,
            customer.customerType,
            bcDefaultSheetPaperId,
          );
        }
      }
      for (const id of Object.keys(next)) {
        if (!slots.some((x) => x.id === id)) {
          delete next[id];
        }
      }
      return next;
    });
  }, [
    slots,
    mugProductItems,
    notebookProductItems,
    penProductItems,
    lfMaterialItems,
    customer.customerType,
    bcDefaultSheetPaperId,
  ]);

  // «Другое изделие»: an empty name comes from the row's file, when the type is
  // picked or a file is attached later (`customItemPrefills`).
  const customItemSeenFilesRef = useRef<ReadonlyMap<string, string | null>>(new Map());
  useEffect(() => {
    const { fill, seen } = customItemPrefills(
      slots.map((x) => ({
        id: x.id,
        custom: assignBySlot[x.id]?.productType === CUSTOM_ITEM_PRODUCT_TYPE,
        fileName: slotItemFileName(x),
        customItem: assignBySlot[x.id]?.customItem,
      })),
      customItemSeenFilesRef.current,
    );
    customItemSeenFilesRef.current = seen;
    if (fill.size === 0) return;
    setAssignBySlot((prev) => {
      const next = { ...prev };
      for (const [id, item] of fill) {
        const cur = next[id];
        if (cur && !cur.customItem?.name.trim()) next[id] = { ...cur, customItem: item };
      }
      return next;
    });
  }, [slots, assignBySlot]);

  // Dealer wizard: a row that appears without an assign (added, or a dropped file —
  // hydrated rows come with theirs) starts without a type. Runs before the
  // default assign of `syncAssignForSlots` lands, so it sees the new rows.
  // Staff ordering for a dealer (dealer price tier) gets the same rule — owner 2026-12-22:
  // staff for a dealer = the dealer's cabinet (see the effect below for rows made before).
  const rowsStartUntyped: boolean =
    dealerMode ||
    (customer.customerType === "dealer" && !editOrderId && !repeatOrderId && !(searchParams.get("designs") ?? initialDesigns));
  useEffect(() => {
    if (!rowsStartUntyped) return;
    const fresh = slots.filter((x) => !assignBySlot[x.id]).map((x) => x.id);
    const gone = [...untypedSlotIds].filter((id) => !slots.some((x) => x.id === id));
    if (fresh.length === 0 && gone.length === 0) return;
    setUntypedSlotIds((prev) => {
      if (fresh.every((id) => prev.has(id)) && gone.every((id) => !prev.has(id))) return prev;
      const next = new Set(prev);
      for (const id of fresh) next.add(id);
      for (const id of gone) next.delete(id);
      return next;
    });
  }, [rowsStartUntyped, slots, assignBySlot, untypedSlotIds]);

  // Staff wizard: rows made before a dealer was picked still carry the default
  // «Печать на бумаге» nobody chose — they become untyped like the cabinet's; back
  // to a retail client they show their default type again (staff retail unchanged).
  useEffect(() => {
    if (dealerMode) return;
    if (rowsStartUntyped) {
      const stale = slots.filter((x) => {
        const a = assignBySlot[x.id];
        return (
          a != null &&
          a.productType === "paper_print" &&
          !a.designId &&
          !x.sourceOrderLineId &&
          !isBulkSlot(x) &&
          !touchedSlotIds.has(x.id) &&
          !untypedSlotIds.has(x.id)
        );
      });
      if (stale.length === 0) return;
      setUntypedSlotIds((prev) => {
        const next = new Set(prev);
        for (const x of stale) next.add(x.id);
        return next;
      });
    } else if (untypedSlotIds.size > 0) {
      setUntypedSlotIds(new Set());
    }
  }, [dealerMode, rowsStartUntyped, slots, assignBySlot, touchedSlotIds, untypedSlotIds]);

  useEffect(() => {
    syncAssignForSlots();
  }, [syncAssignForSlots]);

  // Mirror the order-level tier (customer.customerType) into every slot's
  // `lfCustomerType`. Single source of truth: the tier picker in
  // `AdminCustomerForm`. Guards against no-op writes so we do not thrash React
  // into re-render loops.
  useEffect(() => {
    setAssignBySlot((prev) => {
      let changed = false;
      const next: Record<string, SlotAssign> = {};
      for (const [id, a] of Object.entries(prev)) {
        if (a.lfCustomerType === customer.customerType) {
          next[id] = a;
          continue;
        }
        next[id] = { ...a, lfCustomerType: customer.customerType };
        // «Товар со склада»: a new row still at the card's price follows the price type; a typed or saved price stays.
        if (isStockItemProductType(a.productType) && !a.stockItem?.stored) {
          const item = goodsById.get(a.stockItem?.variantId ?? "");
          const before = stockGoodsUnitPriceMdl(item, a.lfCustomerType);
          const now = stockGoodsUnitPriceMdl(item, customer.customerType);
          if (before != null && now != null && parsedLinePriceMdl(a.linePriceStr) === before) next[id].linePriceStr = String(now);
        }
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [customer.customerType, goodsById]);

  // Dealer cabinet: the tier is fixed to «dealer», so the mirror above never
  // re-runs after rows are (re)hydrated (edit prefill, repeat, new rows). Keep
  // every row on the dealer tier so step 1 shows the same prices the server
  // quotes on the confirm step — never retail prices.
  useEffect(() => {
    if (!dealerMode) return;
    if (Object.values(assignBySlot).every((a) => a.lfCustomerType === "dealer")) return;
    setAssignBySlot((prev) => {
      const next: Record<string, SlotAssign> = {};
      for (const [id, a] of Object.entries(prev)) {
        next[id] = a.lfCustomerType === "dealer" ? a : { ...a, lfCustomerType: "dealer" };
      }
      return next;
    });
  }, [dealerMode, assignBySlot]);

  // Design Studio prefill is a staff feature (admin designs API).
  const designsParam = dealerMode ? null : (searchParams.get("designs") ?? initialDesigns);
  const designsHydratedRef = useRef(false);

  useEffect(() => {
    if (editOrderId || designsHydratedRef.current || !designsParam) return;

    let cancelled = false;
    const ids = designsParam
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, MAX_WIZARD_SLOTS);
    if (ids.length === 0) return;

    const ds = useLanguageStore.getState().t.admin.designStudio;
    setDesignsHydrating(true);
    setError("");

    void (async () => {
      try {
        const res = await fetch(
          `/api/admin/designs/batch?ids=${encodeURIComponent(ids.join(","))}`,
        );
        if (cancelled) return;
        if (!res.ok) {
          setError(ds.orderPrefillFileFailed);
          return;
        }
        const data = (await res.json()) as { items: DesignListItemJson[] };
        const designs = (data.items ?? []).filter((d) => d.renderKey);
        if (cancelled) return;
        if (designs.length === 0) {
          setError(ds.orderPrefillNoRender);
          return;
        }

        const nextSlots: AdminWizardSlot[] = [];
        const nextAssign: Record<string, SlotAssign> = {};
        const fallback = defaultAssign(
          mugProductItemsRef.current,
          notebookProductItemsRef.current,
          penProductItemsRef.current,
          lfMaterialItemsRef.current[0]?.id ?? null,
          customerTypeRef.current,
          bcDefaultSheetPaperIdRef.current,
        );

        let fileFailed = false;
        for (const design of designs) {
          const fileRes = await fetch(resolveR2Key(design.renderKey!));
          if (cancelled) return;
          if (!fileRes.ok) {
            fileFailed = true;
            continue;
          }
          const blob = await fileRes.blob();
          const fileName = buildDesignFileName({
            title: design.title,
            sku: design.productSku,
            designId: design.id,
          });
          const file = new File([blob], fileName, { type: blob.type || "image/png" });
          const sid = newSlotId();
          nextSlots.push({ id: sid, file, sourceOrderLineId: null });

          const assign: SlotAssign = { ...fallback, designId: design.id, paperPrint: null };
          if (design.targetType === "mug" && design.mugProductId) {
            assign.productType = "mug";
            assign.mugPick = { type: "catalog", productId: design.mugProductId };
            assign.mugLayoutData = minimalUploadReadyMugLayout();
          } else if (design.targetType === "notebook" && design.notebookProductId) {
            assign.productType = "notebook";
            assign.nbPick = { type: "catalog", productId: design.notebookProductId };
            assign.notebookLayoutData = minimalUploadReadyNotebookLayout();
          } else {
            assign.productType = "paper_print";
            assign.paperPrint = defaultPaperPrint();
          }
          nextAssign[sid] = assign;
        }

        if (cancelled) return;
        if (nextSlots.length === 0) {
          setError(fileFailed ? ds.orderPrefillFileFailed : ds.orderPrefillNoRender);
          return;
        }
        designsHydratedRef.current = true;
        setSlots(nextSlots);
        setAssignBySlot(nextAssign);
        if (fileFailed) setError(ds.orderPrefillFileFailed);
      } catch {
        if (!cancelled) setError(ds.orderPrefillFileFailed);
      } finally {
        if (!cancelled) setDesignsHydrating(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [designsParam, editOrderId]);

  // Без preventDefault на dragover/drop браузер открывает файл вместо срабатывания зоны.
  useEffect(() => {
    if (step !== "files") return;
    const preventNav = (e: DragEvent) => {
      e.preventDefault();
    };
    window.addEventListener("dragover", preventNav);
    window.addEventListener("drop", preventNav);
    return () => {
      window.removeEventListener("dragover", preventNav);
      window.removeEventListener("drop", preventNav);
    };
  }, [step]);

  /** New pictures of plain paper print rows and the size each is printed at. */
  const paperPhotos = useMemo(
    (): PhotoRow[] =>
      slots.flatMap((s) => {
        const a = assignBySlot[s.id];
        if (!s.file || !a?.paperPrint || a.productType !== "paper_print" || untypedSlotIds.has(s.id)) return [];
        // A magnet, a set, a pack and a Design Studio render have their own layout.
        if (a.paperPrint.magnet || a.giftSet || a.cardPack || a.designId || isBulkSlot(s) || !isCroppablePicture(s.file)) return [];
        return [{ id: s.id, file: s.file, paperType: resolvedPaperStorageValue(a.paperPrint), gray: a.paperPrint.color === "bw" }];
      }),
    [slots, assignBySlot, untypedSlotIds],
  );
  /** Row whose photo is framed right in the rows. */
  const [framingId, setFramingId] = useState<string | null>(null);
  /** Row whose photos are open one by one. */
  const [photoPackFor, setPhotoPackFor] = useState<string | null>(null);
  const packSlot: AdminWizardSlot | undefined = photoPackFor ? slots.find((s) => s.id === photoPackFor) : undefined;
  const photoRows = usePhotoRows(paperPhotos, step === "crop", framingId);
  const framing = photoRows.photos.find((p) => p.id === framingId && p.preview);
  /** Row whose photo could not be made to its size when the order was sent. */
  const [unpreparedPhoto, setUnpreparedPhoto] = useState<string | null>(null);

  const stepOrder: WizardStep[] = photoRows.hasStep || step === "crop" ? ["files", "crop", "confirm"] : ["files", "confirm"];
  const totalSteps = stepOrder.length;
  const stepIndex = stepOrder.indexOf(step);

  const mugById = useMemo(
    () => new Map(mugProductItems.map((m) => [m.id, m])),
    [mugProductItems],
  );
  const nbById = useMemo(
    () => new Map(notebookProductItems.map((m) => [m.id, m])),
    [notebookProductItems],
  );
  const penById = useMemo(
    () => new Map(penProductItems.map((m) => [m.id, m])),
    [penProductItems],
  );
  const lfById = useMemo(
    () => new Map(lfMaterialItems.map((m) => [m.id, m])),
    [lfMaterialItems],
  );

  const lfPrintEconomicsPayload = useMemo((): Parameters<
    typeof lfPricingFromSlotInputs
  >[0]["printEconomics"] => {
    if (!printEconomics) return null;
    return {
      inkMlPerSqmLargeFormatRoll: printEconomics.inkMlPerSqmLargeFormatRoll,
      avgInkCostPerMlMdl: printEconomics.avgInkCostPerMlMdl,
      lfInkRetailMarkupMultiplier: printEconomics.lfInkRetailMarkupMultiplier,
      lfInkDealerMarkupMultiplier: printEconomics.lfInkDealerMarkupMultiplier,
      lfContourCut: printEconomics.lfContourCut,
    };
  }, [printEconomics]);

  const lfMinimumLineTotalMdlEffective =
    printEconomics?.lfMinimumLineTotalMdl ?? 0;

  const bcPaperById = useMemo(
    () => new Map(bootstrap.sheetPapers.map((p) => [p.id, p])),
    [bootstrap.sheetPapers],
  );

  const dealerTier: boolean = dealerMode || customer.customerType === "dealer";

  // ── Cross-line packing preview ─────────────────────────────────────────
  // Groups same-family (or, for concrete rolls, same-material — two or more
  // slots, no size preset) + same-customer-type LF slots and computes ONE
  // combined layout + pricing. Mirrors server-side `groupLinesForPacking`. Different customer types (dealer vs retail)
  // never share a group — each tier is billed on its own cheapest roll at
  // its own sell rate.
  interface LfFamilyGroupSlotResult {
    diagram: {
      printableWidthCm: number;
      totalAlongCm: number;
      placements: Array<{
        xCm: number;
        yCm: number;
        crossCm: number;
        alongCm: number;
        rotated: boolean;
      }>;
    };
    groupSize: number;
    slotTotalPriceMdl: number;
    /** Two or more rows: this row's price alone (its share never exceeds it). */
    standaloneTotalMdl?: number;
    /** This row's share of the shared layout's direct cost, roll + ink (staff only). */
    slotDirectCostMdl?: number;
    /**
     * The concrete roll picked for this group (cheapest total sell). Wizard
     * uses this to render "рассчитано по рулону X м" so the label always
     * matches the layout diagram — not the per-slot narrowest-sufficient
     * pick from `resolveFamilyPreviewMaterial`.
     */
    billingMaterialId: string;
    billingMaterialName: string;
    billingRollWidthMeters: number;
  }

  const lfFamilyGroupData = useMemo((): Map<string, LfFamilyGroupSlotResult> => {
    const result = new Map<string, LfFamilyGroupSlotResult>();
    type SlotInfo = {
      slotId: string;
      effW: number;
      effH: number;
      quantity: number;
      customerType: LargeFormatCustomerType;
      /** The row as entered (its price alone: `lfSlotPricing`). */
      assign: SlotAssign;
    };

    const familyGroupsMap = new Map<
      string,
      {
        infos: SlotInfo[];
        members: AdminLargeFormatMaterialJson[];
        /** Concrete-roll group: only billed together with 2+ slots. */
        concrete: boolean;
      }
    >();

    for (const s of slots) {
      const a = assignBySlot[s.id];
      if (!a || a.productType !== "large_format_print") continue;
      const sv =
        a.lfSelectionValue ??
        (a.lfMaterialId ? `material:${a.lfMaterialId}` : null);
      const sel = parseSelectionValue(sv);
      if (!sel.id) continue;
      const concrete = sel.type === "material";
      if (!concrete && sel.type !== "family") continue;
      // Size presets lock the line price — never pooled (a typed size on the price list too).
      if (concrete && (lfSlotPresetId(a) || lfActivePresetForSlot({ ...a, lfMaterialId: sel.id }, lfById))) continue;
      // «Резка по контуру»: priced by its own cut frames (server `groupLinesForPacking`).
      if (a.lfContourCut) continue;
      // Roll-up / X-banner sets have a fixed price.
      if (a.lfExtras?.kit) continue;

      const w = parseFloat(a.lfPrintWidthCmStr.replace(",", "."));
      const h = parseFloat(a.lfPrintHeightCmStr.replace(",", "."));
      const q = parseAdminCopiesInput(a.copiesStr);
      if (
        !Number.isFinite(w) ||
        w <= 0 ||
        !Number.isFinite(h) ||
        h <= 0 ||
        !q ||
        q < 1
      )
        continue;

      // Family members share the same base material name → same gallery-wrap
      // policy. Pick any member for wrap resolution.
      const members = lfMaterialItems.filter((m) =>
        concrete ? m.id === sel.id : lfMaterialFamilyKey(m.name) === sel.id,
      );
      if (members.length === 0) continue;
      // Sheet materials are priced per line in whole sheets (server does the same).
      if (members.some((m) => m.materialForm === "sheet")) continue;
      const galleryWrapCm = resolveGalleryWrapCm(members[0]!.name);
      const effW = w + 2 * galleryWrapCm;
      const effH = h + 2 * galleryWrapCm;

      // Composite key: same family AND same customer type share a group.
      // Mirrors server-side `groupLinesForPacking`.
      const groupKey = `${concrete ? "material:" : ""}${sel.id}::${a.lfCustomerType}`;
      const existing = familyGroupsMap.get(groupKey);
      if (existing) {
        existing.infos.push({
          slotId: s.id,
          effW,
          effH,
          quantity: q,
          customerType: a.lfCustomerType,
          assign: a,
        });
      } else {
        familyGroupsMap.set(groupKey, {
          infos: [
            { slotId: s.id, effW, effH, quantity: q, customerType: a.lfCustomerType, assign: a },
          ],
          members,
          concrete,
        });
      }
    }

    /**
     * One shared layout, step for step like the server's
     * `computeLargeFormatLineGroupBilling`: cheapest roll of the members, metres
     * by tile area, each slot priced (material + ink, each rounded per slot),
     * the group lifted to the retail minimum. Rounding the group total once
     * instead drifts a few MDL from the price the server stores.
     */
    const priceGroup = (infos: readonly SlotInfo[], members: readonly AdminLargeFormatMaterialJson[]) => {
      const customerType = infos[0]!.customerType;

      // Build tiles once (identical for every candidate roll).
      const tiles: GroupTilePackTile[] = [];
      for (let idx = 0; idx < infos.length; idx++) {
        const info = infos[idx]!;
        for (let copy = 1; copy <= info.quantity; copy++) {
          tiles.push({
            id: `S${idx}::${copy}`,
            label: `Pos ${idx + 1} (${copy}/${info.quantity})`,
            widthCm: info.effW,
            heightCm: info.effH,
            allowRotate: true,
          });
        }
      }

      // Try every roll in the family; pick the one with the lowest
      // material sell total (LM × per-LM sell rate for this customer type).
      type Candidate = {
        mat: AdminLargeFormatMaterialJson;
        printableCm: number;
        pack: ReturnType<typeof packGroupTiles>;
        totalLm: number;
        materialSellMdl: number;
      };
      let best: Candidate | null = null;
      for (const cand of members) {
        const printableM = resolveEffectivePrintableWidthMeters({
          printableWidthMeters: cand.printableWidthMeters,
          rollWidthMeters: cand.rollWidthMeters,
        });
        const printableCm = printableM * 100;
        const pack = packGroupTiles(
          tiles,
          printableCm,
          GROUP_TILE_PACK_DEFAULT_GAP_CM,
        );
        if (pack.unplacedTileIds.length > 0) continue;
        const totalLm = pack.totalAlongCm / 100;
        const perLmSell =
          customerType === "dealer"
            ? (cand.effectiveDealerPricePerLinearMeter ?? 0)
            : (cand.effectiveRetailPricePerLinearMeter ?? 0);
        const materialSellMdl = totalLm * perLmSell;
        if (!best || materialSellMdl < best.materialSellMdl) {
          best = { mat: cand, printableCm, pack, totalLm, materialSellMdl };
        }
      }
      if (!best) return null;

      const { mat: groupMat, pack, totalLm } = best;
      const totalArea = pack.placements.reduce(
        (sum, p) => sum + p.widthCm * p.heightCm,
        0,
      );

      const effCostLm = effectiveLfMaterialCostPerLinearMeterMdl({
        catalogCostPerLm: groupMat.costPerLinearMeter,
        avgCostPerLm: groupMat.avgPurchaseCostPerLinearMeter,
      });

      const pe = lfPrintEconomicsPayload;
      const directCosts: number[] = [];
      const slotPricings: LfMaterialPricingResult[] = infos.map((info, idx) => {
        const slotArea = pack.placements
          .filter((p) => p.tileId.startsWith(`S${idx}::`))
          .reduce((sum, p) => sum + p.widthCm * p.heightCm, 0);
        const lineLm = totalArea > 0 ? totalLm * (slotArea / totalArea) : 0;
        const pricingMat = computeLargeFormatLinePricing({
          calculatedLinearMeters: lineLm,
          customerType,
          material: {
            costPerLinearMeter: effCostLm,
            finalRetailPricePerLinearMeter:
              groupMat.effectiveRetailPricePerLinearMeter ?? 0,
            finalDealerPricePerLinearMeter:
              groupMat.effectiveDealerPricePerLinearMeter ?? 0,
            dealerPricePerLinearMeter: groupMat.dealerPricePerLinearMeter,
            retailPricePerLinearMeter: groupMat.retailPricePerLinearMeter,
            dealerPrintPricePerLinearMeter:
              groupMat.dealerPrintPricePerLinearMeter,
            retailPrintPricePerLinearMeter:
              groupMat.retailPrintPricePerLinearMeter,
          },
        });
        if (!pe) return mergeLfPricingWithInkSell(pricingMat, 0);
        const econ = computeLfRollOrderEconomics({
          printWidthCm: info.effW,
          printHeightCm: info.effH,
          quantity: info.quantity,
          calculatedLinearMeters: lineLm,
          rollWidthMeters: Number(groupMat.rollWidthMeters),
          effectiveMaterialCostPerLinearMeterMdl: effCostLm,
          inkMlPerSqm: pe.inkMlPerSqmLargeFormatRoll,
          avgInkCostPerMlMdl: pe.avgInkCostPerMlMdl,
          totalSellPriceMdl: pricingMat.materialSellPrice,
        });
        directCosts[idx] = econ.totalDirectCostMdl;
        return mergeLfPricingWithInkSell(
          pricingMat,
          computeLfInkSellPriceMdl(econ.inkCostMdl, customerType, pe),
        );
      });
      const { pricings } = applyGroupMinimumSellTotal(
        slotPricings,
        customerType === "dealer" ? 0 : lfMinimumLineTotalMdlEffective,
      );
      return { best, pricings, directCosts };
    };

    for (const [, { infos, members, concrete }] of familyGroupsMap) {
      // Include single-line families too — cheapest-roll may still differ
      // from the narrowest sufficient (e.g. rotation-friendly wider roll).
      // A lone concrete-roll slot keeps its own single-line price.
      if (infos.length === 0) continue;
      if (concrete && infos.length < 2) continue;

      const priced = priceGroup(infos, members);
      if (!priced) continue;
      const { best, pricings: pooledPricings, directCosts } = priced;
      const { mat: groupMat, printableCm, pack } = best;

      // Two or more rows: the pooled total split by each row's price alone, never
      // above it (`lfPooledAllocation.ts`, like the server). Alone = the one-line
      // price on a concrete roll; a family row alone = this group billing on it.
      const standaloneTotals: (number | null)[] | null =
        infos.length < 2
          ? null
          : infos.map((info) => {
              if (concrete) {
                const alone = lfSlotPricing(
                  info.assign,
                  lfById,
                  lfMaterialItems,
                  lfPrintEconomicsPayload,
                  lfMinimumLineTotalMdlEffective,
                );
                return alone?.lf.ok ? alone.lf.pricing.totalSellPrice : null;
              }
              return priceGroup([info], members)?.pricings[0]?.totalSellPrice ?? null;
            });
      const finalPricings = standaloneTotals
        ? allocatePooledPricingsByStandalone(pooledPricings, standaloneTotals)
        : pooledPricings;

      const diagram = {
        printableWidthCm: printableCm,
        totalAlongCm: pack.totalAlongCm,
        placements: pack.placements.map((p) => ({
          xCm: p.xCm,
          yCm: p.yCm,
          crossCm: p.widthCm,
          alongCm: p.heightCm,
          rotated: p.rotated,
        })),
      };

      for (let idx = 0; idx < infos.length; idx++) {
        const info = infos[idx]!;
        const slotPrice = finalPricings[idx]!.totalSellPrice;
        const alone = standaloneTotals?.[idx];

        result.set(info.slotId, {
          diagram,
          groupSize: infos.length,
          slotTotalPriceMdl: slotPrice,
          ...(typeof alone === "number" ? { standaloneTotalMdl: alone } : {}),
          ...(!dealerMode && directCosts[idx] != null ? { slotDirectCostMdl: directCosts[idx] } : {}),
          billingMaterialId: groupMat.id,
          billingMaterialName: groupMat.name,
          billingRollWidthMeters: Number(groupMat.rollWidthMeters),
        });
      }
    }

    return result;
  }, [
    slots,
    assignBySlot,
    lfMaterialItems,
    lfById,
    lfPrintEconomicsPayload,
    lfMinimumLineTotalMdlEffective,
    dealerMode,
  ]);

  /**
   * Dealer mode: the server prices of ALL the order's wide-format lines at once
   * (`/api/large-format-quote/order` — the same resolver as order create, shared
   * roll layouts included). The dealer bundle has the ink SELL rate only and the
   * server rounds ink cost to whole lei before the markup, so a local total can
   * be 1 lei off: step 1 shows the server's figures once loaded, the same the
   * confirm step and the saved order get.
   */
  const dealerLfOrderQuoteLines = useMemo((): { slotId: string; req: Record<string, unknown> }[] => {
    if (!dealerMode) return [];
    const out: { slotId: string; req: Record<string, unknown> }[] = [];
    const cutGroups = wizardLfCutMergeGroups(slots, assignBySlot);
    for (const s of slots) {
      const a = assignBySlot[s.id];
      if (!a || a.productType !== "large_format_print" || untypedSlotIds.has(s.id)) continue;
      // A merged «Резка по контуру» line is one order line: quoted on its first row, all pieces.
      const group = cutGroups.get(s.id);
      if (group && group[0] !== s.id) continue;
      const req = dealerLfQuoteRequest(a, group ? lfCutGroupQuantity(group, assignBySlot) : undefined);
      if (req) out.push({ slotId: s.id, req });
    }
    return out;
  }, [dealerMode, slots, assignBySlot, untypedSlotIds]);
  const dealerLfOrderQuoteKey: string = useMemo(
    () => JSON.stringify(dealerLfOrderQuoteLines.map((l) => l.req)),
    [dealerLfOrderQuoteLines],
  );
  /** Answers by request key (one per line set; null = the request failed). */
  const [dealerLfOrderQuotes, setDealerLfOrderQuotes] = useState<
    Record<string, ({ totalSellPriceMdl: number; standaloneSellPriceMdl?: number } | null)[] | null>
  >({});
  const dealerLfOrderQuotesRef = useRef(dealerLfOrderQuotes);
  dealerLfOrderQuotesRef.current = dealerLfOrderQuotes;
  useEffect(() => {
    if (dealerLfOrderQuoteLines.length === 0) return;
    const key = dealerLfOrderQuoteKey;
    if (key in dealerLfOrderQuotesRef.current) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        let lines: ({ totalSellPriceMdl: number; standaloneSellPriceMdl?: number } | null)[] | null = null;
        try {
          const res = await fetch("/api/large-format-quote/order", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ lines: JSON.parse(key) as unknown[] }),
          });
          const json = (await res.json().catch(() => null)) as { ok?: boolean; lines?: unknown } | null;
          if (res.ok && json?.ok && Array.isArray(json.lines)) {
            lines = json.lines.map((l) => {
              const v = l as { totalSellPriceMdl?: unknown; standaloneSellPriceMdl?: unknown } | null;
              if (!v || typeof v.totalSellPriceMdl !== "number") return null;
              return {
                totalSellPriceMdl: v.totalSellPriceMdl,
                ...(typeof v.standaloneSellPriceMdl === "number" ? { standaloneSellPriceMdl: v.standaloneSellPriceMdl } : {}),
              };
            });
          }
        } catch {
          lines = null;
        }
        if (cancelled) return;
        setDealerLfOrderQuotes((prev) => ({ ...prev, [key]: lines }));
      })();
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [dealerLfOrderQuoteLines, dealerLfOrderQuoteKey]);
  /** Dealer mode: the server price of each quoted row (a merged cut line: on its first row), when loaded. */
  const dealerLfServerBySlot = useMemo((): Map<string, { totalSellPriceMdl: number; standaloneSellPriceMdl?: number }> => {
    const out = new Map<string, { totalSellPriceMdl: number; standaloneSellPriceMdl?: number }>();
    const answer = dealerLfOrderQuotes[dealerLfOrderQuoteKey];
    if (!answer) return out;
    dealerLfOrderQuoteLines.forEach((l, i) => {
      const v = answer[i];
      if (v) out.set(l.slotId, v);
    });
    return out;
  }, [dealerLfOrderQuotes, dealerLfOrderQuoteKey, dealerLfOrderQuoteLines]);
  /** Dealer mode: the server total of this row / merged cut line (its first row), when loaded. */
  const dealerLfServerTotal = useCallback(
    (slotId: string): number | undefined => dealerLfServerBySlot.get(slotId)?.totalSellPriceMdl,
    [dealerLfServerBySlot],
  );

  /**
   * «Резка по контуру»: rows sent as ONE line (same cut settings) — priced once
   * on the total pieces (cut fee / minimum once), each row showing its share by
   * pieces (the shares add up to the line total the server stores).
   */
  const lfCutGroupData = useMemo((): Map<
    string,
    { fileCount: number; quantity: number; lineTotalMdl: number; slotTotalPriceMdl: number; leader: boolean; rowCopies: number; pack: boolean }
  > => {
    const result = new Map<
      string,
      { fileCount: number; quantity: number; lineTotalMdl: number; slotTotalPriceMdl: number; leader: boolean; rowCopies: number; pack: boolean }
    >();
    const groups = wizardLfCutMergeGroups(slots, assignBySlot);
    const slotById = new Map(slots.map((x) => [x.id, x]));
    const done = new Set<string>();
    for (const ids of groups.values()) {
      if (done.has(ids[0]!)) continue;
      ids.forEach((id) => done.add(id));
      const lead = assignBySlot[ids[0]!];
      if (!lead) continue;
      const quantity = lfCutGroupQuantity(ids, assignBySlot);
      const lineTotalMdl =
        dealerLfServerTotal(ids[0]!) ??
        lfComputedLineTotalMdl(
          { ...lead, copiesStr: String(quantity) },
          lfById,
          lfMaterialItems,
          lfPrintEconomicsPayload,
          lfMinimumLineTotalMdlEffective,
        );
      const copies = ids.map((id) => lfCutRowCopies(assignBySlot[id]?.copiesStr ?? "") ?? 0);
      const files = ids.map((id) => slotFileCount(slotById.get(id)!));
      const fileCount = files.reduce((sum, n) => sum + n, 0);
      const shares = allocateLineTotalByQuantity(lineTotalMdl, copies);
      ids.forEach((id, k) =>
        result.set(id, {
          fileCount,
          quantity,
          lineTotalMdl,
          slotTotalPriceMdl: shares[k]!,
          leader: k === 0,
          rowCopies: copies[k]!,
          pack: files[k]! > 1,
        }),
      );
    }
    return result;
  }, [slots, assignBySlot, lfById, lfMaterialItems, lfPrintEconomicsPayload, lfMinimumLineTotalMdlEffective, dealerLfServerTotal]);

  const editPageBlocking =
    Boolean(editOrderId) && !editLoadError && editLoading;

  /** «Набор»: line total of every set row (the set price split as the server bills it). */
  /** «Набор»: stock row of each set (A/B box, C set item), by the slot it follows. */
  const giftSetVariantInfo = useMemo(
    () => new Map(uvCatalog.items.map((i) => [i.id, { sku: i.sku, label: i.variantLabel?.trim() || null }])),
    [uvCatalog],
  );
  const giftSetBoxRowsBySlot: Map<string, GiftSetBoxRow> = useMemo(
    () =>
      giftSetBoxRows(
        slots.map((x) => ({ slotId: x.id, giftSet: assignBySlot[x.id]?.giftSet })),
        giftSetTemplates,
        giftSetVariantInfo,
      ),
    [slots, assignBySlot, giftSetTemplates, giftSetVariantInfo],
  );
  const giftSetTotals: Map<string, number> = useMemo(
    () =>
      giftSetRowTotals(
        slots.map((x) => ({ slotId: x.id, giftSet: assignBySlot[x.id]?.giftSet })),
        giftSetTemplates,
        dealerMode ? "dealer" : customer.customerType,
        { allowManualPrice: !dealerMode, uvItems: uvCatalog.items },
      ),
    [slots, assignBySlot, giftSetTemplates, dealerMode, customer.customerType, uvCatalog.items],
  );

  /** Line total of one row as the wizard prices it (set share, manual price, LF group share or catalog quote). */
  const slotLineTotalMdl = useCallback(
    (slotId: string): number => {
      const a = assignBySlot[slotId];
      if (!a) return 0;
      // Storefront row still at the buyer's price: their exact row total (not per piece × pieces).
      const shopRow = shopPricedRows.get(slotId);
      if (shopRow && a.linePriceStr === shopRow.price) return shopRow.total;
      const setTotal: number | undefined = giftSetTotals.get(slotId);
      if (setTotal !== undefined) return setTotal;
      const cutGroup = lfCutGroupData.get(slotId);
      if (cutGroup) return cutGroup.slotTotalPriceMdl;
      const groupData = lfFamilyGroupData.get(slotId);
      // Dealer: the server's price of the line (shared roll layouts included), once loaded.
      if (a.productType === "large_format_print") {
        const serverTotal = dealerLfServerTotal(slotId);
        if (serverTotal !== undefined) return withRowLfExtrasMdl(a, serverTotal);
      }
      if (
        groupData &&
        a.productType === "large_format_print" &&
        !parsedLinePriceMdl(a.linePriceStr)
      ) {
        return withRowLfExtrasMdl(a, groupData.slotTotalPriceMdl);
      }
      return effectiveLineTotalMdl(
        a,
        mugById,
        nbById,
        penById,
        lfById,
        lfMaterialItems,
        lfPrintEconomicsPayload,
        lfMinimumLineTotalMdlEffective,
        bcPaperById,
        dtfCatalog,
        uvCatalog,
        sublimationCatalog,
      );
    },
    [
      dtfCatalog,
      uvCatalog,
      sublimationCatalog,
      assignBySlot,
      mugById,
      nbById,
      penById,
      lfById,
      lfMaterialItems,
      lfPrintEconomicsPayload,
      lfMinimumLineTotalMdlEffective,
      lfFamilyGroupData,
      lfCutGroupData,
      dealerLfServerTotal,
      bcPaperById,
      giftSetTotals,
      shopPricedRows,
    ],
  );

  const orderLinesSubtotalMdl = useMemo(
    () => slots.reduce((sum, s) => sum + slotLineTotalMdl(s.id), 0),
    [slots, slotLineTotalMdl],
  );

  // Storefront order edit: a row keeps the buyer's price while it sells the same
  // thing. Until the staff touch a row its baseline follows the wizard's own
  // fill-ins (catalogs loading); a changed item / quantity / option drops the
  // price to the studio price list, a price typed by the staff is theirs.
  useEffect(() => {
    if (shopPricedRows.size === 0) return;
    let changed = false;
    const next = new Map(shopPricedRows);
    const drop: string[] = [];
    const slotIds = new Set(slots.map((x) => x.id));
    for (const [sid, st] of shopPricedRows) {
      const a = assignBySlot[sid];
      if (!a || !slotIds.has(sid) || a.linePriceStr !== st.price) {
        next.delete(sid);
        changed = true;
        continue;
      }
      const sig = shopPriceSignature(a);
      if (sig === st.sig) continue;
      if (!touchedSlotIds.has(sid)) {
        next.set(sid, { ...st, sig });
      } else {
        next.delete(sid);
        drop.push(sid);
      }
      changed = true;
    }
    if (drop.length > 0) {
      setAssignBySlot((prev) => {
        const out = { ...prev };
        for (const sid of drop) {
          const row = out[sid];
          if (row && row.linePriceStr === shopPricedRows.get(sid)?.price) out[sid] = { ...row, linePriceStr: "" };
        }
        return out;
      });
    }
    if (changed) setShopPricedRows(next);
  }, [shopPricedRows, assignBySlot, slots, touchedSlotIds]);

  /**
   * Row the catalog cannot price (the studio sets its price): paper print,
   * sheet paper without a price per sheet, UV / sublimation print without a
   * rate, a mug / notebook / pen off the catalog or without a price. A row
   * that is simply not filled in yet is not one of them.
   */
  const slotHasNoPrice = useCallback(
    (slotId: string): boolean => {
      const a = assignBySlot[slotId];
      if (!a || a.giftSet || parsedLinePriceMdl(a.linePriceStr) !== null) return false;
      // A dealer row without a type is not filled in yet.
      if (untypedSlotIds.has(slotId)) return false;
      if (a.productType === CUSTOM_ITEM_PRODUCT_TYPE || isStockItemProductType(a.productType)) return true;
      if (a.productType === "paper_print") return catalogUnitMdl(a, mugById, nbById, penById, uvCatalog) === null;
      if (isSheetProductType(a.productType)) {
        const pricing = bcSlotPricing(a, bcPaperById);
        return pricing != null && !(pricing.pricePerSheetMdl > 0);
      }
      if (a.productType === "uv_print") {
        const quote = uvSlotQuote(a, uvCatalog);
        return quote != null && !quote.ok && quote.code === "uv_price_not_set";
      }
      if (a.productType === "sublimation_print") {
        const quote = sublimationSlotQuote(a, sublimationCatalog);
        // Pillow without a dealer price: a valid line the studio prices.
        if (quote?.ok) return quote.data.pricing.priceNotSet === true;
        return quote != null && quote.code === "subl_price_not_set";
      }
      if (a.productType === "mug" || a.productType === "notebook" || a.productType === "pen") {
        const pick = a.productType === "mug" ? a.mugPick : a.productType === "notebook" ? a.nbPick : a.penPick;
        if (!pick) return false;
        if (pick.type !== "catalog") return true;
        return Boolean(pick.productId) && catalogUnitMdl(a, mugById, nbById, penById, uvCatalog) === null;
      }
      return false;
    },
    [
      assignBySlot,
      bcPaperById,
      uvCatalog,
      sublimationCatalog,
      mugById,
      nbById,
      penById,
      untypedSlotIds,
    ],
  );
  const anySlotHasNoPrice: boolean = slots.some((s) => slotHasNoPrice(s.id));
  /**
   * «Без цены» (`orderPriceGuard.ts`): a staff order of any client with goods other
   * than paper print waits for its price like a dealer's — a line without a price
   * leaves the order price empty (the server then refuses print / «Выдан» /
   * «оплачен»), never a partial sum that counts the line as 0.
   */
  const staffGoodsOrder: boolean =
    !dealerMode &&
    !shopEdit &&
    (!editOrderId || editCreatedByStaff) &&
    hasStaffGoodsLine(slots.map((s) => assignBySlot[s.id]?.productType));
  /** Photos and documents at the price list: the order has a price when each of them has, as on the upload page. */
  const listOrder: boolean = !dealerMode && !shopEdit && slots.some((s) => assignBySlot[s.id]?.productType === "paper_print" && (assignBySlot[s.id]?.walkIn || assignBySlot[s.id]?.paperPrint?.photo || assignBySlot[s.id]?.paperPrint?.sides));
  const unpricedWaits: boolean = dealerTier || staffGoodsOrder || listOrder;
  /** Staff wizard: an unpriced line makes the order «Без цены» — warn on the line and the total. */
  const staffNoPriceGuard: boolean = !dealerMode && (dealerTier || staffGoodsOrder) && anySlotHasNoPrice;
  /** The line sum leaves unpriced lines out: say so (staff: guarded orders and edits). */
  const partialLineSum: boolean = anySlotHasNoPrice && (unpricedWaits || Boolean(editOrderId));

  useEffect(() => {
    // Edit-режим: цена была сохранена админом ранее — не перетираем её
    // авто-расчётом из строк после гидрации. Если нужно пересчитать,
    // админ сам очистит поле "Цена". Без этого guard'а после загрузки
    // заказа поле затиралось суммой `orderLinesSubtotalMdl`, которая
    // часто равна 0 (paper_print без unit price, удалённый каталожный
    // SKU и т.п.) — что и проявлялось как "автоматически стирается
    // цена".
    if (editOrderId) return;

    // A dealer's (or a staff goods) order with a line the studio still prices
    // stays without a price («Ждёт цены»), never a partial sum. A price typed by
    // the staff stays whatever the lines are (`newOrderPriceField`).
    const next =
      orderLinesSubtotalMdl > 0 && !(unpricedWaits && anySlotHasNoPrice)
        ? round2(orderLinesSubtotalMdl).toFixed(2)
        : "";
    setCustomer((prev) => newOrderPriceField(prev, next));
  }, [orderLinesSubtotalMdl, editOrderId, unpricedWaits, anySlotHasNoPrice]);

  // Edit mode: an order price that is the sum of the lines follows them through
  // any changes (rows deleted, added, priced one by one); a price the staff set
  // apart from the lines is left alone, as above (`editPriceFill.ts`).
  // «Ждёт цены»: an order without a price gets the line sum as soon as every
  // line has a price (after loading, or when the staff price the last line) —
  // only on those changes, never while the staff type in the price field.
  // Until the staff change a line the price is not touched at all: every control
  // that moves the sum must mark its row (`markSlotTouched` / `markSlotTyped`),
  // set `linesEditedRef`, or change the rows or the price tier.
  const editPriceStateRef = useRef<{ price: EditPriceState; rows: string; tier: string; touched: boolean } | null>(null);
  /** A «Набор» changed by hand: its controls do not mark the rows in `touchedSlotIds`. */
  const linesEditedRef = useRef(false);
  useEffect(() => {
    if (!editOrderId || dealerMode) return;
    if (editLoading) {
      editPriceStateRef.current = null;
      linesEditedRef.current = false;
      return;
    }
    const before = editPriceStateRef.current;
    const rows: string = before?.rows ?? slots.map((x) => x.id).join();
    const tier: string = before?.tier ?? customer.customerType;
    const touched: boolean =
      before?.touched === true ||
      slots.some((x) => touchedSlotIds.has(x.id)) ||
      linesEditedRef.current ||
      tier !== customer.customerType ||
      rows !== slots.map((x) => x.id).join();
    const { state, action } = editPriceStep(before?.price ?? null, {
      price: parseAmountMdl(customer.priceStr),
      subtotal: orderLinesSubtotalMdl,
      allLinesPriced: !anySlotHasNoPrice,
      unpricedWaits,
      priceTyped: customer.priceStr !== customer.autoPriceStr,
      untouched: !touched,
    });
    editPriceStateRef.current = { price: state, rows, tier, touched };
    if (action === "keep") return;
    const next: string = action === "clear" ? "" : round2(orderLinesSubtotalMdl).toFixed(2);
    setCustomer((prev) => ({ ...prev, priceStr: next, autoPriceStr: next }));
  }, [
    orderLinesSubtotalMdl,
    anySlotHasNoPrice,
    editOrderId,
    editLoading,
    dealerMode,
    unpricedWaits,
    slots,
    touchedSlotIds,
    customer.priceStr,
    customer.autoPriceStr,
    customer.customerType,
  ]);

  /** The lines add up to another price than the one in the field (staff only). */
  const lineSumApartMdl: number | null =
    dealerMode || editLoading
      ? null
      : lineSumApartFromPrice({
          priceStr: customer.priceStr,
          subtotal: orderLinesSubtotalMdl,
          allLinesPriced: !anySlotHasNoPrice,
        });
  /** Puts the line sum in the price field; from then on it follows the lines again. */
  function takeLineSum(): void {
    const next: string = round2(orderLinesSubtotalMdl).toFixed(2);
    setCustomer((prev) => ({ ...prev, priceStr: next, autoPriceStr: next }));
  }

  const layoutFocusDoneRef = useRef(false);
  useEffect(() => {
    layoutFocusDoneRef.current = false;
  }, [editOrderId, focusOrderLineParam]);

  useEffect(() => {
    if (!editOrderId || editPageBlocking || layoutFocusDoneRef.current) return;
    if (!focusOrderLineParam) return;
    requestAnimationFrame(() => {
      document.getElementById("wizard-layout-focus")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
      layoutFocusDoneRef.current = true;
    });
  }, [editOrderId, editPageBlocking, focusOrderLineParam, slots.length]);

  /** First slot per line key — `?line=` scroll anchor targets this row. */
  const firstSlotIdByLineKey = useMemo(() => {
    const leaders = new Map<string, string>();
    for (const slot of slots) {
      const lk = wizardLineKey(slot);
      if (!leaders.has(lk)) leaders.set(lk, slot.id);
    }
    return leaders;
  }, [slots]);

  /** DTF row `id` takes the layout of row `otherId` (null: its own layout). */
  function setDtfSameLayout(id: string, otherId: string | null): void {
    markSlotTouched(id);
    setAssignBySlot((prev) => {
      const row = prev[id];
      if (!row?.dtf) return prev;
      if (otherId == null) {
        return { ...prev, [id]: { ...row, dtf: { ...row.dtf, layoutKey: undefined } } };
      }
      const other = prev[otherId];
      if (!other?.dtf) return prev;
      const key: string = other.dtf.layoutKey ?? newDtfLayoutKey();
      return {
        ...prev,
        [otherId]: { ...other, dtf: { ...other.dtf, layoutKey: key } },
        [id]: { ...row, dtf: { ...row.dtf, layoutKey: key } },
      };
    });
  }

  /** The number in the row's file name while it is still open: null when none, or «Оставить 1» was chosen. */
  function openNamedQuantity(slotId: string, a: SlotAssign | undefined): number | null {
    const s = slots.find((x) => x.id === slotId);
    if (!s || !a || isBulkSlot(s) || a.cardPack) return null;
    const named = namedQuantity(slotFileNames(s, a));
    return named != null && named > 1 && answeredQuantities.get(slotId) !== quantityAnswerKey(s, named) ? named : null;
  }

  function rowQuantityHint(s: AdminWizardSlot): RowQuantityHint | null {
    const a = assignBySlot[s.id];
    // A set has its own number of sets; stickers «в листах» count sheets, not pieces.
    if (!a || a.giftSet) return null;
    if (a.productType === "sticker_sheet" && a.sticker?.quantityMode === "sheets") return null;
    const current = a.copiesStr.trim();
    if (current !== "" && Number(current) !== 1) return null;
    const named = openNamedQuantity(s.id, a);
    if (named == null) return null;
    if (a.productType === "dtf_apparel") return { named, blank: false, kind: "sizes" };
    const mustAnswer = !editOrderId || !s.sourceOrderLineId || Boolean(s.file) || touchedSlotIds.has(s.id);
    return { named, blank: current === "", kind: mustAnswer ? "ask" : "soft" };
  }

  /** «В имени A3, выбран A4» of a paper row; null for a custom size, a studio-priced dealer row, or once answered. */
  function rowPaperHint(s: AdminWizardSlot, a: SlotAssign): { named: NamedPaperFormat; selected: string } | null {
    const selected = a.paperPrint?.paperType;
    if (a.productType !== "paper_print" || a.giftSet || !selected || selected === "other") return null;
    if (untypedSlotIds.has(s.id) || dismissedPaperHints.has(s.id)) return null;
    if (dealerMode && parsedLinePriceMdl(a.linePriceStr) !== null) return null;
    const named = namedPaperFormat(slotFileNames(s, a));
    return named && named !== selected ? { named, selected } : null;
  }

  /** The manager set the quantity (or chose «Оставить 1»): not asked again for this file. */
  function markQuantityAnswered(slotId: string): void {
    const s = slots.find((x) => x.id === slotId);
    const named = openNamedQuantity(slotId, assignBySlot[slotId]);
    if (!s || named == null) return;
    setAnsweredQuantities((prev) => new Map(prev).set(slotId, quantityAnswerKey(s, named)));
  }

  function setRowQuantity(slotId: string, quantity: number): void {
    markQuantityAnswered(slotId);
    const row = assignBySlot[slotId];
    if (!row) return;
    const next = withRowQuantity(row, quantity);
    // Business cards / flyers are printed on whole sheets, as after typing the run.
    const fitted = quantity > 1 ? bcWithWholeSheetQuantity(next, bcPaperById, "round_up") : next;
    updateSlot(slotId, {
      copiesStr: fitted.copiesStr,
      ...(fitted.uv !== row.uv ? { uv: fitted.uv } : {}),
      ...(fitted.sublimation !== row.sublimation ? { sublimation: fitted.sublimation } : {}),
    });
  }

  /** Copies and deleted photos of a long line (`PhotoPackDialog`); the row's price follows its copies. */
  function changePhotoPack(id: string, left: readonly { id: string; copies: number }[]): void {
    const copies = new Map(left.map((f) => [f.id, f.copies]));
    setSlots((prev) =>
      prev.map((s) => {
        if (s.id !== id || !s.photoPack) return s;
        const photoPack = s.photoPack.flatMap((f) => (copies.has(f.id) ? [{ ...f, copies: copies.get(f.id)! }] : []));
        const first = photoPack[0]!;
        return {
          ...s,
          photoPack,
          cardPackName: t.common.filesCount(photoPack.length),
          ...(s.existingFile ? { existingFile: { ...s.existingFile, id: first.id, fileName: first.fileName, copies: first.copies, pageCount: first.pageCount } } : {}),
        };
      }),
    );
    updateSlot(id, { copiesStr: String(left.reduce((n, f) => n + f.copies, 0)) });
  }

  function updateSlot(id: string, patch: Partial<SlotAssign>): void {
    markSlotTouched(id);
    if (patch.productType !== undefined) markSlotTyped(id);
    setAssignBySlot((prev) => {
      const prevRow = prev[id];
      const merged: SlotAssign = {
        ...defaultAssign(
          mugProductItems,
          notebookProductItems,
          penProductItems,
          lfMaterialItems[0]?.id ?? null,
          customer.customerType,
          bcDefaultSheetPaperId,
        ),
        ...prevRow,
        ...patch,
      };
      const productTypeChanged =
        patch.productType !== undefined &&
        prevRow?.productType !== patch.productType;
      // Dealer edit: the studio's price shown on a row applies to what the studio
      // priced — a spec change drops it (per piece: a new quantity is fine; a line
      // total: any change), as the server does (`storedLinePriceStillApplies`).
      const dealerSpecChanged =
        dealerMode &&
        Boolean(prevRow?.linePriceStr) &&
        Object.keys(patch).some((k) => {
          if (k === "linePriceStr") return false;
          if (k === "copiesStr") return !isManualUnitPriceType(merged.productType);
          if (k === "customItem") {
            return (patch.customItem?.name.trim().toLocaleLowerCase() ?? "") !== (prevRow?.customItem?.name.trim().toLocaleLowerCase() ?? "");
          }
          return (patch as Record<string, unknown>)[k] !== (prevRow as unknown as Record<string, unknown>)[k];
        });
      // A photo magnet and a print on paper are two products: a typed price does not carry over.
      const magnetChanged =
        prevRow != null && Boolean(prevRow.paperPrint?.magnet) !== Boolean(merged.paperPrint?.magnet);
      const linePriceStr = productTypeChanged || dealerSpecChanged || magnetChanged ? "" : merged.linePriceStr;
      const mergedWithPrice: SlotAssign = { ...merged, linePriceStr };
      // Another type keeps the run — the typed one, or the one in the file name.
      const carried = productTypeChanged ? carriedQuantity(merged.copiesStr, openNamedQuantity(id, prevRow)) : null;
      if (carried != null) mergedWithPrice.copiesStr = String(carried);
      const pt = mergedWithPrice.productType;
      let paperPrint = mergedWithPrice.paperPrint;
      if (pt !== "paper_print") {
        paperPrint = null;
      } else if (!paperPrint) {
        paperPrint = defaultPaperPrint();
      }
      let { lfMaterialId } = mergedWithPrice;
      if (pt === "large_format_print" && !lfMaterialId && lfMaterialItems[0]) {
        lfMaterialId = lfMaterialItems[0].id;
      }
      // Business cards start on 350 g, postcards on 300 g; a paper picked by hand or stored with the line stays.
      const storedSheetLine =
        prevRow != null &&
        isSheetProductType(prevRow.productType) &&
        slots.find((x) => x.id === id)?.sourceOrderLineId != null;
      const bcSheetPaperId =
        productTypeChanged && isSheetProductType(pt) && patch.bcSheetPaperId === undefined && !storedSheetLine
          ? sheetPaperAfterTypeChange(
              { productType: prevRow?.productType ?? "paper_print", paperId: prevRow?.bcSheetPaperId ?? null },
              pt,
              bcPaperItems,
            )
          : mergedWithPrice.bcSheetPaperId;
      const typeDefaultPaperId = defaultSheetPaperId(pt, bcPaperItems);
      let next: SlotAssign = withPostcardDraft(withStickerDraft(
        withSheetProductPreset({
          ...mergedWithPrice,
          bcSheetPaperId,
          paperPrint,
          lfMaterialId,
        }),
        stickerPaperId,
        typeDefaultPaperId,
      ), a3OnlyPaperIds, typeDefaultPaperId);
      // Keep the run on whole sheets when the sheet capacity changes. Custom
      // width/height are left out: refitting on every keystroke would jump the
      // run through the half-typed sizes; it is rounded on blur and submit.
      if (
        isSheetProductType(pt) &&
        (productTypeChanged ||
          patch.bcSheetPaperId !== undefined ||
          patch.bcPresetId !== undefined)
      ) {
        next = bcWithWholeSheetQuantity(next, bcPaperById, "refit");
      }
      next = withDtfDraft(next, dtfCatalog);
      next = withUvDraft(next, uvCatalog);
      next = withCarriedDraftQuantity(withSublimationDraft(next, sublimationCatalog), carried);
      // A pen / notebook (UV) or mug (sublimation) picked → that product's own line.
      next = convertPickedDesignerItem(prevRow, next, designerCatalogs);
      next = withNotebookSides(next, uvCatalog);
      return { ...prev, [id]: next };
    });
  }

  /** Item picked in the «UV-печать · Ручка» header of a pen / notebook / mug row. */
  function pickSlotPrintMethodItem(
    id: string,
    pick: Parameters<typeof pickPrintMethodItem>[2],
  ): void {
    markSlotTouched(id);
    setAssignBySlot((prev) => {
      const cur = prev[id];
      const method = cur ? printMethodForDesignerProduct(cur.productType) : null;
      if (!cur || !method) return prev;
      return { ...prev, [id]: pickPrintMethodItem(cur, method, pick, designerCatalogs) };
    });
  }

  /**
   * Stock item picked for a row (product menu category → item picker): the row
   * becomes that item's print-method line — or its pen / notebook / mug line.
   * `method` picks one of several print methods of the item (default: the first).
   */
  function pickSlotStockItem(slotId: string, entryId: string, method?: StockMethod): void {
    markSlotTyped(slotId);
    const entry: StockMenuEntry | undefined = stockEntries.find((e) => e.id === entryId);
    const row = assignBySlot[slotId];
    if (!entry || !row) return;
    const m: StockMethod = method && entry.methods.includes(method) ? method : entry.methods[0]!;
    if (m === "dtf_apparel") {
      const base: DtfDraft = row.productType === "dtf_apparel" && row.dtf ? row.dtf : emptyDtfDraft(dtfCatalog);
      updateSlot(slotId, { productType: "dtf_apparel", dtf: withDtfGarment(base, dtfCatalog, "stock", stockEntryLineId(entry, m)) });
      return;
    }
    // Leave paper / large-format / DTF rows the way the product menu does, then pick the item.
    if (row.productType !== m && !isDesignerProductType(row.productType)) updateSlot(slotId, { productType: m });
    setAssignBySlot((prev) => {
      const cur = prev[slotId];
      if (!cur) return prev;
      let next = pickPrintMethodItem(cur, m, { source: "stock", variantId: entry.id }, designerCatalogs);
      if (next.productType === "sublimation_print" && next.sublimation && next.sublimation.source !== "stock") {
        next = {
          ...next,
          sublimation: { ...withSublimationSource(next.sublimation, sublimationCatalog, "stock"), variantId: entry.id },
        };
      }
      return { ...prev, [slotId]: next };
    });
  }

  /** «Печать на изделии клиента» picked for a row: the print-method line with the client's own item. */
  function pickSlotClientService(slotId: string, type: string): void {
    markSlotTyped(slotId);
    const row = assignBySlot[slotId];
    if (!row) return;
    if (type === PHOTO_MAGNET_SERVICE) {
      if (row.productType === "paper_print" && row.paperPrint?.magnet) return;
      updateSlot(slotId, { productType: "paper_print", paperPrint: magnetPaperPrint(DEFAULT_MAGNET) });
    } else if (type === UV_DTF_STICKERS_SERVICE) {
      const base: UvDraft = row.productType === "uv_print" && row.uv ? row.uv : emptyUvStickersDraft();
      updateSlot(slotId, { productType: "uv_print", uv: withUvItem(base, uvCatalog, "stickers", null) });
    } else if (type === "uv_print") {
      const base: UvDraft = row.productType === "uv_print" && row.uv ? row.uv : emptyWizardUvDraft(uvCatalog);
      updateSlot(slotId, { productType: "uv_print", uv: withUvItem(base, uvCatalog, "client", null) });
    } else if (type === "sublimation_print") {
      const base: SublimationDraft =
        row.productType === "sublimation_print" && row.sublimation
          ? row.sublimation
          : emptyWizardSublimationDraft(sublimationCatalog);
      updateSlot(slotId, {
        productType: "sublimation_print",
        sublimation: withSublimationSource(base, sublimationCatalog, "client"),
      });
    } else if (type === "dtf_apparel") {
      const base: DtfDraft = row.productType === "dtf_apparel" && row.dtf ? row.dtf : emptyDtfDraft(dtfCatalog);
      updateSlot(slotId, { productType: "dtf_apparel", dtf: withDtfGarment(base, dtfCatalog, "client", null) });
    }
  }

  /**
   * «Подсказка типа» accepted: the row becomes the suggested type with what the
   * text says (run, sticker shape / size, postcard size, paper weight); the
   * file stays. Mug / notebook / pen / thermos open the item picker instead.
   */
  function applyTypeHint(slotId: string, target: TypeHintTarget): void {
    const row = assignBySlot[slotId];
    if (!row || row.productType !== "paper_print") return;
    const input = typeHintInputForSlot(slots.find((x) => x.id === slotId), customer.notes, hasThermosTile);
    const p = parseHintPrefill(target, input);
    const text = [input.notes ?? "", ...(input.fileNames ?? [])].filter(Boolean).join(" ");
    // Keep a run the manager already typed; only a blank / default 1 is replaced.
    // The row's own name goes before the comment; «Оставить 1» stays 1.
    const quantity = openNamedQuantity(slotId, row) ?? (answeredQuantities.has(slotId) ? null : p.quantity);
    const copies: Partial<SlotAssign> =
      quantity != null && (row.copiesStr.trim() === "" || row.copiesStr.trim() === "1")
        ? { copiesStr: String(quantity) }
        : {};
    if (target === "set") {
      setGiftSetPicker(slotId);
      return;
    }
    const category = TYPE_HINT_STOCK_CATEGORY[target];
    if (category) {
      setStockPicker({ slotId, category });
      return;
    }
    switch (target) {
      case "uv_dtf":
        pickSlotClientService(slotId, UV_DTF_STICKERS_SERVICE);
        return;
      case "uv_print":
        pickSlotClientService(slotId, "uv_print");
        return;
      case "dtf_apparel":
        updateSlot(slotId, { productType: "dtf_apparel" });
        return;
      case "large_format_print":
        updateSlot(slotId, {
          productType: "large_format_print",
          ...copies,
          ...(p.lfWidthCm != null && p.lfHeightCm != null
            ? { lfPrintWidthCmStr: String(p.lfWidthCm), lfPrintHeightCmStr: String(p.lfHeightCm), lfSizePresetId: null }
            : {}),
        });
        return;
      case "sticker_sheet": {
        const sticker: StickerDraft = { ...defaultStickerDraft() };
        if (p.stickerShape) sticker.shape = p.stickerShape;
        if (p.stickerWidthMm != null) sticker.widthStr = String(p.stickerWidthMm);
        if (p.stickerHeightMm != null) sticker.heightStr = String(p.stickerHeightMm);
        updateSlot(slotId, { productType: "sticker_sheet", ...copies, sticker });
        return;
      }
      case "postcard": {
        const postcard: PostcardDraft = {
          ...defaultPostcardDraft(),
          ...(p.postcardPurpose ? { purpose: p.postcardPurpose } : {}),
          ...(p.creaseLines ? { creaseLines: p.creaseLines } : {}),
        };
        const presetFromPurpose = p.postcardPurpose ? POSTCARD_PURPOSE_DEFAULT_PRESET[p.postcardPurpose] : null;
        const size: Partial<SlotAssign> =
          p.trimWidthCm != null && p.trimHeightCm != null
            ? { bcPresetId: "custom", bcTrimWidthStr: String(p.trimWidthCm), bcTrimHeightStr: String(p.trimHeightCm) }
            : p.postcardPresetId
              ? { bcPresetId: p.postcardPresetId as SheetProductPresetId }
              : presetFromPurpose
                ? { bcPresetId: presetFromPurpose }
                : {};
        const paperId = sheetPaperForHint(bcPaperItems, p.gsm, text);
        updateSlot(slotId, {
          productType: "postcard",
          ...copies,
          postcard,
          ...size,
          ...(p.twoSided ? { bcSides: "two" } : {}),
          ...(paperId ? { bcSheetPaperId: paperId } : {}),
        });
        return;
      }
      case "business_card":
      case "flyer": {
        const paperId = sheetPaperForHint(bcPaperItems, p.gsm, text);
        updateSlot(slotId, {
          productType: target,
          ...copies,
          ...(p.twoSided ? { bcSides: "two" } : {}),
          ...(paperId ? { bcSheetPaperId: paperId } : {}),
        });
        return;
      }
      default:
        return;
    }
  }

  /** Row in menu terms: which stock item (and print method) or client service it is. */
  function slotMenuState(a: SlotAssign): RowMenuState {
    return rowMenuState(
      {
        productType: a.productType,
        uv: a.uv,
        sublimation: a.sublimation,
        dtf: a.dtf,
        designerVariantId: designerRowVariantId(a),
      },
      stockEntries,
    );
  }

  function magnetMenuCurrent(a: SlotAssign): ProductMenuCurrent | null {
    const m = a.productType === "paper_print" ? a.paperPrint?.magnet : undefined;
    return m ? { title: t.photoMagnet.title, subtitle: magnetText(m, t), icon: Magnet } : null;
  }

  function slotMenuCurrent(state: RowMenuState): ProductMenuCurrent | null {
    if (state.kind === "stock") {
      return {
        title: localizedDtfName(state.entry.categoryNames, locale),
        subtitle: entryMethodTitle(state.entry, state.method),
        imageUrl: state.entry.imageUrl,
      };
    }
    if (state.kind === "client") {
      const service = clientServiceTiles.find((c) => (c.id ?? c.type) === (state.service ?? state.method));
      return { title: service?.title ?? methodTitle(state.method), subtitle: t.productPicker.clientGroup };
    }
    return null;
  }


  /** Template zone (print place) of a ready-set row. */
  function readySetZone(gs: GiftSetRowAssign): GiftSetZone | null {
    if (!gs.zoneId) return null;
    return giftSetTemplates.find((x) => x.id === gs.templateId)?.zones.find((z) => z.id === gs.zoneId) ?? null;
  }

  /**
   * Exact-size check of a ready-set row saved as a notebook / pen line (the
   * same rule as our notebooks and pens): the result, null while measuring,
   * undefined for the UV places (they get the UV proportions check).
   */
  function readySetLayoutCheck(slotId: string, a: SlotAssign): SizeValidationResult | null | undefined {
    const zone = a.giftSet?.role === "ready" ? readySetZone(a.giftSet) : null;
    const type = zone ? readyZoneLineType(zone.id) : null;
    if (type === "notebook") return nbUploadOk[slotId] ?? null;
    if (type === "pen") return penUploadOk[slotId] ?? null;
    return undefined;
  }

  /** A ready set whose colour is marked «Нет в наличии» (and was not saved so): why it cannot be ordered, or null. */
  function giftSetSoldOutText(gs: GiftSetRowAssign): string | null {
    const template = gs.role === "ready" ? giftSetTemplates.find((x) => x.id === gs.templateId) : undefined;
    if (!template) return null;
    const problem = giftSetSoldOutProblem(
      template,
      { readyVariantId: gs.readyVariantId ?? null, quantity: gs.quantity },
      uvCatalog.items,
      gs.savedReady,
    );
    return problem ? t.giftSet.pickProblem[problem] : null;
  }

  /** Print size a set row's file is shown against: the UV places of a ready set (proportions check, like UV). */
  function giftSetDeclaredSize(a: SlotAssign): PrintSizeCm | null {
    const zone = a.giftSet?.role === "ready" ? readySetZone(a.giftSet) : null;
    if (!zone || readyZoneLineType(zone.id) !== "uv_print") return null;
    return { widthCm: zone.widthCm, heightCm: zone.heightCm };
  }

  /** Stock item (variant) of a «Набор» row: the component, or the ready set's colour. */
  function giftSetRowItem(a: SlotAssign): UvStockItemJson | null {
    const gs = a.giftSet;
    if (!gs) return null;
    const variantId = gs.role === "ready" ? (gs.readyVariantId ?? null) : designerRowVariantId(a);
    if (!variantId) return null;
    return uvCatalog.items.find((i) => i.id === variantId) ?? sublimationCatalog.items.find((i) => i.id === variantId) ?? null;
  }

  /** «Проверка макета» of a set row (mug / notebook / pen catalog item, or a ready set's notebook / pen place). */
  function giftSetLayoutNote(v: SizeValidationResult | null | undefined, hasFile: boolean): ReactNode {
    if (!hasFile || v === undefined) return null;
    if (v == null) return <span className="text-gray-500">{t.admin.newOrderPage.layoutCheckPending}</span>;
    if (v.unreadable) return <span className="text-amber-700">{t.admin.newOrderPage.layoutCheckUnreadable}</span>;
    if (!v.ok) return <span className="text-red-600">{layoutSizeProblemText(v, t, locale)}</span>;
    const lowDpi = layoutLowDpiNote(v, t, locale);
    if (lowDpi) return <span className="text-amber-700">{lowDpi}</span>;
    return <span className="font-medium text-green-700">{t.admin.newOrderPage.layoutCheckOkShort}</span>;
  }

  /**
   * File of a set row inside the set block: name + size line, or «Прикрепить
   * файл» / «Из библиотеки» / «Тот же файл, что на кружке» while it has none.
   */
  function renderGiftSetRowFile(s: AdminWizardSlot, a: SlotAssign): ReactNode {
    const g = t.giftSet;
    const hasArt = slotHasArtwork(s);
    const name = slotArtworkName(s);
    const rowPaper = slotRowFilePaperType(a, s.existingFile?.paperType ?? null);
    const sources = hasArt ? [] : giftSetFileSources(s.id);
    const template = a.giftSet ? giftSetTemplates.find((x) => x.id === a.giftSet!.templateId) : undefined;
    const sourceLabel = (src: GiftSetFileSource): string => {
      const where = g.cards.sameFileWhere;
      if (src.role !== "ready") return g.cards.sameFile(where[src.role]);
      if (src.zoneId === "thermos" || src.zoneId === "notebook" || src.zoneId === "pen") return g.cards.sameFile(where[src.zoneId]);
      return g.cards.sameFileIn(template?.zones.find((z) => z.id === src.zoneId)?.label ?? src.zoneId ?? "");
    };
    return (
      <div className="flex min-w-0 flex-col gap-1 text-xs [&_.ml-7]:ml-0">
        {hasArt ? (
          <span className="flex min-w-0 items-center gap-1.5" data-testid="gift-set-row-file">
            <FileText className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
            <span className="min-w-0 truncate text-[13px] font-medium text-gray-900" title={name ?? undefined}>
              {name}
            </span>
          </span>
        ) : (
          <span className="text-gray-400">{s.missingFileName ? null : g.cards.noFile}</span>
        )}
        {(s.file || s.existingFile) && !a.cardPackLocked ? (
          <ArtworkSizeCheckLine
            file={s.file ?? null}
            fileId={s.existingFile?.id ?? null}
            metaEndpoint={dealerMode ? CABINET_FILE_META_ENDPOINT : undefined}
            exact={exactSizeFor(a, rowPaper) !== null}
            realSize={exactDraftRule(a)?.realSize}
            declared={exactSizeFor(a, rowPaper) ?? giftSetDeclaredSize(a)}
            itemSize={null}
          />
        ) : null}
        <PickedFileNotice file={s.file} method={slotPrintMethod(a)} itemHex={slotItemHex(a, uvCatalog, dtfCatalog)} />
        {s.reuse && !s.file ? (
          <WizardReuseInfo
            reuse={s.reuse}
            onClear={() => setSlots((prev) => prev.map((row) => (row.id === s.id ? { ...row, reuse: undefined } : row)))}
          />
        ) : null}
        {!hasArt && s.missingFileName ? <WizardMissingFileNote fileName={s.missingFileName} /> : null}
        {s.expiredPhotoCount ? <WizardExpiredPhotosNote count={s.expiredPhotoCount} /> : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <FileDropzone
            onFiles={(files) => {
              const f = files[0];
              if (f) setSlots((prev) => prev.map((row) => (row.id === s.id ? { ...row, file: f, linkUrl: undefined } : row)));
            }}
            ariaLabel={hasArt ? g.replaceFile : t.admin.newOrderPage.attachFileRowAriaLabel}
            className="flex cursor-pointer rounded text-xs font-medium text-gold hover:text-amber-900"
            dragActiveClassName="bg-gold-light/50 outline-2 outline-dashed outline-gold"
          >
            <span data-testid={hasArt ? "gift-set-replace-file" : "gift-set-attach-file"}>
              {hasArt ? g.replaceFile : t.admin.newOrderPage.attachFileRow}
            </span>
          </FileDropzone>
          {!hasArt && !dealerMode ? (
            <WizardLibraryPickButton onClick={() => setLibraryPickFor(s.id)} className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 hover:text-amber-900" />
          ) : null}
          {sources.map((src) => (
            <button
              key={src.slotId}
              type="button"
              data-testid="gift-set-same-file"
              className="inline-flex items-center gap-1 rounded-md border border-fuchsia-200 bg-fuchsia-50 px-1.5 py-0.5 font-medium text-fuchsia-800 hover:bg-fuchsia-100"
              title={slotArtworkName(slots.find((x) => x.id === src.slotId)!) ?? undefined}
              onClick={() => copyGiftSetFile(s.id, src.slotId)}
            >
              <Copy className="h-3 w-3" aria-hidden />
              {sourceLabel(src)}
            </button>
          ))}
        </div>
      </div>
    );
  }

  /**
   * One row of a «Набор» as part of the set block: the header first (once per
   * set), then this item as a compact sub-row, then the box / set item line
   * after the set's last row.
   */
  function renderGiftSetBlockRows(
    s: AdminWizardSlot,
    a: SlotAssign,
    checks: { mugV: SizeValidationResult | null | undefined; nbV: SizeValidationResult | null | undefined; penV: SizeValidationResult | null | undefined },
  ): ReactNode {
    const gs = a.giftSet!;
    const g = t.giftSet;
    const template = giftSetTemplates.find((x) => x.id === gs.templateId) ?? null;
    const ids = giftSetGroupSlotIds(s.id, giftSetRows());
    const first = ids[0] === s.id;
    const last = ids[ids.length - 1] === s.id;
    const ready = gs.role === "ready";
    const currency = t.admin.currency;
    const want = Math.max(0, gs.quantity);
    // Staff: stock left for this set (other rows of the unsaved order taken off, the edited set's own given back).
    const reserved: Map<string, number> | null = !dealerMode && (first || last) ? giftSetReservedFor(gs.groupId) : null;
    const left = (i: UvStockItemJson): number => i.stockQuantity - (reserved?.get(i.id) ?? 0);
    const findItem = (id: string | null | undefined): UvStockItemJson | undefined =>
      id ? (uvCatalog.items.find((i) => i.id === id) ?? sublimationCatalog.items.find((i) => i.id === id)) : undefined;
    const readyItem = ready ? findItem(gs.readyVariantId) : undefined;
    const boxSku = template?.kind === "assembled" ? template.boxSku : null;
    const boxStock = boxSku && reserved ? giftSetUnitStock(bootstrap.giftSetBoxStock?.[boxSku], reserved.get(`box:${boxSku}`) ?? 0, want) : null;

    let header: ReactNode = null;
    if (first) {
      const total = ids.reduce((sum, id) => sum + (giftSetTotals.get(id) ?? 0), 0);
      const unit = want > 0 ? Math.round((total / want) * 100) / 100 : 0;
      const rowItems = ids.map((id) => {
        const row = assignBySlot[id];
        return row?.giftSet && row.giftSet.role !== "ready" ? designerRowVariantId(row) : null;
      });
      const photo = template
        ? giftSetCardPhoto(template, {
            templateImageUrl: giftSetTemplateImages[template.id] ?? null,
            catalogs: giftSetCatalogs,
            readyVariantId: gs.readyVariantId ?? null,
            ...(template.kind === "assembled" ? { itemIds: rowItems } : {}),
          })
        : ({ kind: "icon" } as const);
      const notes: string[] = [];
      if (template) {
        // The saved order keeps the price it was sold at: say what the template says today.
        const priced = giftSetPricedTemplate(template, gs.readyVariantId ?? null, uvCatalog.items);
        const now = giftSetUnitPrice(priced, dealerMode ? "dealer" : customer.customerType).unitPriceMdl;
        const sp = gs.savedPrice;
        if (sp && sp.templateId === template.id && gs.manualUnitPriceMdl == null && sp.priceSource !== "manual" && unit > 0 && unit !== now) {
          notes.push(g.keptOldPrice(String(now).replace(".", ",")));
        }
        if (!dealerMode && customer.customerType === "dealer" && priced.dealerPriceMdl == null) notes.push(g.dealerPriceMissing);
      }
      // Items / boxes short for N sets (staff): the order still goes in, marked «Закупка».
      const short =
        reserved != null &&
        (ready
          ? Boolean(readyItem && left(readyItem) < want)
          : ids.some((id) => {
              const row = assignBySlot[id];
              const item = row ? findItem(designerRowVariantId(row)) : undefined;
              return Boolean(item && left(item) < want);
            }) || Boolean(boxStock?.short));
      header = (
        <GiftSetBlockHeader
          key={`${s.id}-head`}
          photo={photo}
          name={template?.name ?? gs.templateId}
          colour={readyItem?.variantLabel ?? null}
          quantity={gs.quantity}
          onQuantity={(n) => setGiftSetQuantity(s.id, n)}
          unitPrice={total > 0 ? formatAmountMdl(unit, currency) : null}
          totalPrice={total > 0 ? formatAmountMdl(total, currency) : null}
          manualPrice={gs.manualUnitPriceMdl}
          allowManualPrice={!dealerMode}
          onManualPrice={(price) => setGiftSetManualPrice(s.id, price)}
          onChangeSet={() => setGiftSetDialog({ slotId: s.id, initial: giftSetChoiceForSlot(s.id) })}
          onRemoveSet={() => removeGiftSet(s.id)}
          notes={notes}
          warning={short ? g.shortWarning : null}
          blocker={giftSetSoldOutText(gs)}
          t={t}
        />
      );
    }

    // The item: photo, name + variant («сменить»), print method, layout check.
    const item = giftSetRowItem(a);
    const comp = template?.components.find((c) => c.role === gs.role);
    const zone = gs.zoneId ? template?.zones.find((z) => z.id === gs.zoneId) : undefined;
    const readyType = zone ? readyZoneLineType(zone.id) : null;
    const label = zone?.label ?? comp?.label ?? (ready ? "" : g.roleNames[gs.role as GiftSetRole]);
    const method = ready ? "uv_print" : printMethodForDesignerProduct(gs.role as GiftSetRole);
    const methodTitle =
      method === "uv_print" && !ready && item?.printNorms?.transfer
        ? UV_DTF_METHOD_LABEL
        : method
          ? (getProductTypeConfig(method)?.getTitle(t) ?? method)
          : "";
    const hasFile = Boolean(s.file || s.existingFile || s.reuse) && !s.linkUrl;
    const check: SizeValidationResult | null | undefined = ready
      ? readySetLayoutCheck(s.id, a)
      : a.productType === "mug"
        ? checks.mugV
        : a.productType === "notebook"
          ? checks.nbV
          : a.productType === "pen"
            ? checks.penV
            : undefined;
    const iconOnly = ready && (readyType === "notebook" || readyType === "pen");
    const rowTotal = slotLineTotalMdl(s.id);
    const menuState: RowMenuState = slotMenuState(a);
    const itemCell = (
      <div className="flex min-w-0 items-start gap-2.5" data-testid="gift-set-row-item">
        {item ? (
          <GiftSetItemThumb
            imageUrl={iconOnly ? null : item.imageUrl}
            swatch={giftSetSwatchHex(item)}
            alt={giftSetItemAlt(item)}
            icon={iconOnly ? (readyType as "notebook" | "pen") : undefined}
          />
        ) : (
          <GiftSetItemThumb imageUrl={null} swatch={null} alt={label} icon="gift" />
        )}
        <div className="min-w-0 text-xs leading-snug">
          <p className="text-[13px] font-semibold text-gray-900">
            {ready ? g.fileFor(label) : label}
            {methodTitle ? " " : null}
            {methodTitle ? (
              <span className="ml-0.5 inline-block rounded bg-gold-light px-1 py-px align-middle text-[10px] font-medium text-gold-text">{methodTitle}</span>
            ) : null}
          </p>
          {item ? (
            <p className="text-gray-600">
              {ready
                ? zone
                  ? readySetUvDescription(zone, item.variantLabel ?? null)
                  : (item.variantLabel ?? item.itemNames.ru)
                : `${item.itemNames.ru ?? item.name}${item.variantLabel ? ` · ${item.variantLabel}` : ""}`}
              {!ready ? " " : null}
              {!ready ? (
                <button
                  type="button"
                  data-testid="gift-set-change-item"
                  title={g.cards.changeItemTitle}
                  className="ml-0.5 font-medium text-amber-700 underline-offset-2 hover:underline"
                  onClick={() => setStockPicker({ slotId: s.id, category: menuState.kind === "stock" ? menuState.entry.categoryCode : null })}
                >
                  {g.cards.changeItem}
                </button>
              ) : null}
            </p>
          ) : (
            // Dealers get no pointer to admin settings («Настройки → Шаблоны наборов»).
            <p className="text-amber-700">{ready && !dealerMode ? g.readyItemMissing : g.noVariants}</p>
          )}
          {zone ? (
            <p className="text-gray-500">{g.zoneSize(String(zone.widthCm).replace(".", ","), String(zone.heightCm).replace(".", ","))}</p>
          ) : null}
          {check !== undefined ? <p className="text-[11px]">{giftSetLayoutNote(check, hasFile)}</p> : null}
        </div>
      </div>
    );
    const priceCell = (
      <div className="leading-tight">
        <span className="block text-[13px] font-medium text-gray-700" data-testid="gift-set-row-total">
          {rowTotal > 0 ? formatAmountMdl(rowTotal, currency) : "—"}
        </span>
        {want > 0 && rowTotal > 0 ? (
          <span className="block text-[10px] text-gray-400">{g.lineShare(String(Math.round((rowTotal / want) * 100) / 100).replace(".", ","))}</span>
        ) : null}
      </div>
    );

    let footer: ReactNode = null;
    if (last) {
      const box = giftSetBoxRowsBySlot.get(s.id);
      if (box?.kind === "ready") {
        const variant = box.variantId ? uvCatalog.items.find((i) => i.id === box.variantId) : undefined;
        const st = variant && reserved ? giftSetUnitStock(variant.stockQuantity, reserved.get(variant.id) ?? 0, want) : null;
        footer = (
          <GiftSetBlockFooter
            key={`${s.id}-box`}
            icon={<GiftSetItemThumb imageUrl={variant?.imageUrl ?? null} swatch={variant ? giftSetSwatchHex(variant) : null} alt={box.name} size="sm" icon="gift" className="h-6 w-6" />}
            text={dealerMode ? g.cards.readyIncluded(box.name) : g.cards.readyAuto(box.name)}
            stock={st ? (st.left > 0 ? g.stockLeft(st.left) : g.variantOutOfStock) : null}
            short={st?.short ? g.boardProcurement : null}
          />
        );
      } else if (box) {
        const name = g.boxLine(boxSizeFromSku(box.boxSku) ?? box.boxSku);
        footer = (
          <GiftSetBlockFooter
            key={`${s.id}-box`}
            icon={<GiftSetItemThumb imageUrl={bootstrap.giftSetBoxImages?.[box.boxSku] ?? null} swatch={null} alt={name} size="sm" icon="box" className="h-6 w-6" />}
            text={dealerMode ? g.cards.boxIncluded(name) : g.cards.boxAuto(name)}
            stock={boxStock ? (boxStock.left > 0 ? g.stockLeft(boxStock.left) : g.variantOutOfStock) : null}
            short={boxStock?.short ? g.boardProcurement : null}
          />
        );
      } else {
        footer = <GiftSetBlockFooter key={`${s.id}-box`} icon={null} text={g.noBox} testId="gift-set-no-box" />;
      }
    }

    return (
      <Fragment key={s.id}>
        {header}
        <GiftSetBlockItemRow
          groupId={gs.groupId}
          item={itemCell}
          file={renderGiftSetRowFile(s, a)}
          price={priceCell}
          onRemove={() => removeSlot(s.id)}
          removeLabel={ready ? g.remove : g.cards.removeItem}
        />
        {footer}
      </Fragment>
    );
  }

  /** Rows with their set, for the «Набор» helpers. */
  function giftSetRows(): { slotId: string; giftSet: GiftSetRowAssign | null | undefined }[] {
    return slots.map((x) => ({ slotId: x.id, giftSet: assignBySlot[x.id]?.giftSet }));
  }

  /**
   * Removes a row. An item row of an assembled «Набор» leaves the set after a
   * confirm: the set dissolves, the other rows go at their normal price, the
   * box goes. A ready set's row removes the whole set (after a confirm): it
   * is one bought-in item.
   */
  function removeSlot(slotId: string): void {
    const ids: string[] = giftSetGroupSlotIds(slotId, giftSetRows());
    const gs = assignBySlot[slotId]?.giftSet;
    if (ids.length > 1 && gs && gs.role !== "ready") {
      setGiftSetLeave({ slotId, role: gs.role, run: null });
      return;
    }
    if (ids.length > 1) {
      removeGiftSet(slotId);
      return;
    }
    removeSlotIds(ids);
  }

  /**
   * Units the unsaved order takes beyond the stock counts (variant id,
   * `box:<SKU>`), apart from the set `excludeGroupId` — the set cards, the set
   * dialog and the set block subtract them from the stock they show.
   */
  function giftSetReservedFor(excludeGroupId: string | null): Map<string, number> {
    return giftSetReservedStock(
      slots.map((x) => {
        const row = assignBySlot[x.id];
        return {
          slotId: x.id,
          giftSet: row?.giftSet,
          variantId: row
            ? (designerRowVariantId(row) ??
              (row.productType === "uv_print" && row.uv?.source === "stock" ? row.uv.variantId : null) ??
              (row.productType === "sublimation_print" && row.sublimation?.source === "stock" ? row.sublimation.variantId : null))
            : null,
          quantity: row ? (parseAdminCopiesInput(row.copiesStr) ?? 0) : 0,
          saved: x.sourceOrderLineId != null,
        };
      }),
      giftSetTemplates,
      excludeGroupId,
      savedSetHeldRef.current ?? undefined,
    );
  }

  /** Number of sets typed in the set block: every row of the set (and so its box) takes it. */
  function setGiftSetQuantity(slotId: string, quantity: number): void {
    const groupId = assignBySlot[slotId]?.giftSet?.groupId;
    if (!groupId) return;
    linesEditedRef.current = true;
    setAssignBySlot((prev) => withGiftSetQuantity(prev, groupId, quantity));
  }

  /** «Своя цена за набор» (staff) from the set block's ⋯ menu; null = the template / saved price again. */
  function setGiftSetManualPrice(slotId: string, price: number | null): void {
    const groupId = assignBySlot[slotId]?.giftSet?.groupId;
    if (!groupId || dealerMode) return;
    linesEditedRef.current = true;
    setAssignBySlot((prev) => withGiftSetManualPrice(prev, groupId, price));
  }

  /** Rows of this row's set that have a file it may take («Тот же файл, что на кружке»). */
  function giftSetFileSources(slotId: string): GiftSetFileSource[] {
    return giftSetSameFileSources(
      slots.map((x) => ({
        slotId: x.id,
        giftSet: assignBySlot[x.id]?.giftSet,
        hasArtwork: slotHasArtwork(x),
        fileKey: x.file ?? x.reuse?.fileUrl ?? x.existingFile?.fileUrl ?? x.existingFile?.id ?? null,
        // A link, or a stored file whose key the page does not know (or a dealer may not reuse), cannot be shared.
        linkOnly: Boolean(
          (x.linkUrl && !x.file && !x.reuse) ||
            (x.existingFile && !x.file && !x.reuse && !sharableStoredKey(x.existingFile.fileUrl)),
        ),
      })),
      slotId,
    );
  }

  /** A stored file key another row may point at (dealers: only their own uploads). */
  function sharableStoredKey(key: string | undefined): string | null {
    if (!key) return null;
    if (dealerMode) return key.startsWith("uploads/") ? key : null;
    return key;
  }

  /**
   * «Тот же файл»: this row takes the file of another row of its set — the same
   * picked File (uploaded once on save), the same library / stored key. No
   * new upload; this row's own size checks run on it as on any file.
   */
  function copyGiftSetFile(targetSlotId: string, sourceSlotId: string): void {
    const src = slots.find((x) => x.id === sourceSlotId);
    if (!src) return;
    const storedKey = src.existingFile ? sharableStoredKey(src.existingFile.fileUrl) : null;
    const patch: Partial<AdminWizardSlot> | null = src.file
      ? { file: src.file }
      : src.reuse
        ? { reuse: src.reuse }
        : src.existingFile && storedKey
          ? { reuse: { fileName: src.existingFile.fileName, fileUrl: storedKey, source: "storage", libraryFileId: null } }
          : null;
    if (!patch) return;
    setSlots((prev) =>
      prev.map((row) => (row.id === targetSlotId ? { ...row, ...patch, linkUrl: undefined, missingFileName: undefined } : row)),
    );
  }

  /** «Убрать набор»: every row of the set goes (after a confirm). */
  function removeGiftSet(slotId: string): void {
    const ids: string[] = giftSetGroupSlotIds(slotId, giftSetRows());
    const gs = assignBySlot[slotId]?.giftSet;
    const template = gs ? giftSetTemplates.find((x) => x.id === gs.templateId) : null;
    setGiftSetRemove({ ids, name: template?.name ?? gs?.templateId ?? "" });
  }

  /**
   * A change of a row: runs at once, unless it takes an assembled set's item
   * row out of its set (another product type, the client's own item) — then
   * the manager confirms first and the set dissolves. `next` = what the row
   * becomes (null: another type for sure). Another SKU of the same type keeps the set.
   */
  function guardSetRowChange(
    slotId: string,
    next: { productType: string | null; stockItem: boolean } | null,
    run: () => void,
  ): void {
    const gs = assignBySlot[slotId]?.giftSet;
    if (!gs || gs.role === "ready" || (next?.productType && giftSetRowKeepsSet(gs, { productType: next.productType, stockItem: next.stockItem }))) {
      run();
      return;
    }
    setGiftSetLeave({ slotId, role: gs.role, run });
  }

  /** Designer product (mug / notebook / pen) a stock menu entry becomes, else null. */
  function stockEntryDesigner(entryId: string): string | null {
    const entry: StockMenuEntry | undefined = stockEntries.find((e) => e.id === entryId);
    if (!entry) return null;
    for (const m of entry.methods) {
      if (m === "dtf_apparel") continue;
      const d = designerProductForVariant(designerCatalogs, m, entry.id);
      if (d) return d;
    }
    return entry.methods[0] ?? null;
  }

  /**
   * The set of this row dissolves: its rows become ordinary rows at their
   * normal price, the box row goes (not written off). `remove`: the row itself goes too.
   */
  function dissolveGiftSet(slotId: string, remove: boolean): void {
    const groupId = assignBySlot[slotId]?.giftSet?.groupId;
    if (!groupId) return;
    linesEditedRef.current = true;
    setAssignBySlot((prev) => dissolveGiftSetAssigns(prev, groupId));
    if (remove) removeSlotIds([slotId]);
  }

  /** Sets (or clears, with null) the artwork of one DTF / UV zone of a row. */
  function setSlotZoneFile(slotId: string, zoneId: string, entry: WizardZoneFile | null): void {
    const cur = assignBySlot[slotId];
    if (!cur) return;
    const next: WizardZoneFiles = { ...(cur.zoneFiles ?? {}) };
    if (entry) next[zoneId] = entry;
    else delete next[zoneId];
    updateSlot(slotId, { zoneFiles: next });
  }

  /**
   * «Из загруженных»: another row's file becomes this zone's artwork and that
   * row goes — one item with two prints instead of two items.
   */
  function moveSlotFileToZone(targetSlotId: string, zoneId: string, sourceSlotId: string): void {
    const src = slots.find((x) => x.id === sourceSlotId);
    if (!src || src.id === targetSlotId) return;
    const entry: WizardZoneFile | null = src.file
      ? { file: src.file }
      : src.existingFile
        ? { existing: { id: src.existingFile.id, fileName: src.existingFile.fileName, paperType: src.existingFile.paperType } }
        : src.reuse
          ? { reuse: src.reuse }
          : null;
    if (!entry) return;
    setSlotZoneFile(targetSlotId, zoneId, entry);
    removeSlotIds([sourceSlotId]);
  }

  /**
   * Other rows of the same product (DTF / UV) whose only file may move into a zone of `selfId`;
   * `productType` null = a row of any product (a notebook's back cover often comes in as a paper row).
   */
  function zoneFileCandidates(selfId: string, productType: ProductType | null): ZoneFileCandidate[] {
    return slots.flatMap((o, oi) => {
      const oa = assignBySlot[o.id];
      if (o.id === selfId || !oa || (productType != null && oa.productType !== productType) || oa.giftSet) return [];
      if (o.linkUrl || !(o.file || o.existingFile || o.reuse)) return [];
      if (Object.values(oa.zoneFiles ?? {}).some(zoneFileHasArtwork)) return [];
      return [
        {
          slotId: o.id,
          position: oi + 1,
          fileName: slotArtworkName(o) ?? "",
          file: o.file ?? null,
          fileId: o.file ? null : (o.existingFile?.id ?? null),
        },
      ];
    });
  }

  /** File control of one zone of a DTF / UV row (the row zone just names the row's file). */
  function renderSlotZoneFile(s: AdminWizardSlot, a: SlotAssign, zone: { id: string }): ReactNode {
    const zones = slotFileZones(a);
    const zt = t.dtf.editor.zoneFile;
    if (zone.id === slotRowZoneId(a, s.existingFile?.paperType ?? null)) {
      if (zones.length < 2) return null;
      return (
        <p className="basis-full truncate pl-1 text-[11px] text-gray-500" title={slotArtworkName(s) ?? undefined}>
          {zt.rowFile}: {slotArtworkName(s) ?? "—"}
        </p>
      );
    }
    const entry = a.zoneFiles?.[zone.id];
    // A notebook's back cover: the same exact print size as the front.
    const nbSize: PrintSizeCm | null = a.productType === "notebook" ? notebookRowPrintSize(a) : null;
    return (
      <ZoneFileField
        fileName={zoneFileHasArtwork(entry) ? zoneFileName(entry) : null}
        file={entry?.file ?? null}
        fileId={entry?.file ? null : (entry?.existing?.id ?? null)}
        metaText={entry?.reuse?.metaText ?? null}
        declared={nbSize ?? exactSizeFor(a, uvZoneFilePaperType(zone.id)) ?? zoneDeclaredSize(a, zone.id, dtfCatalog)}
        exact={nbSize != null || exactSizeFor(a, uvZoneFilePaperType(zone.id)) !== null}
        printMethod={slotPrintMethod(a)}
        itemHex={slotItemHex(a, uvCatalog, dtfCatalog)}
        metaEndpoint={dealerMode ? CABINET_FILE_META_ENDPOINT : undefined}
        candidates={zoneFileCandidates(s.id, a.productType === "notebook" ? null : a.productType)}
        onUpload={(file) => setSlotZoneFile(s.id, zone.id, { file })}
        onPick={(sourceId) => moveSlotFileToZone(s.id, zone.id, sourceId)}
        onClear={() => setSlotZoneFile(s.id, zone.id, null)}
        t={t}
      />
    );
  }

  /** Print size of a catalog notebook row's covers (cm); null off the catalog. */
  function notebookRowPrintSize(a: SlotAssign): PrintSizeCm | null {
    if (a.nbPick?.type !== "catalog") return null;
    const p = nbById.get(a.nbPick.productId);
    const w = Number(p?.printWidthCm);
    const h = Number(p?.printHeightCm);
    return w > 0 && h > 0 ? { widthCm: w, heightCm: h } : null;
  }

  /** Turns the notebook back cover on / off; off drops the back file. */
  function setNotebookTwoSided(slotId: string, on: boolean): void {
    updateSlot(slotId, on ? { nbTwoSided: true } : { nbTwoSided: false, zoneFiles: null, rowZoneId: null });
  }

  /**
   * «Печать с двух сторон» of a catalog notebook whose card offers it: the
   * checkbox with the surcharge, then the front (row file) and back cover files.
   */
  function renderNotebookSides(s: AdminWizardSlot, a: SlotAssign): ReactNode {
    if (a.giftSet || a.nbPick?.type !== "catalog") return null;
    const pickId: string = a.nbPick.productId;
    const item = uvCatalog.items.find((i) => i.id === pickId);
    if (!a.nbTwoSided && !notebookOffersSecondSide(item)) return null;
    const nt = t.notebook.backSide;
    const surcharge: number | null = notebookSecondSideUnitMdl(item, a.lfCustomerType === "dealer" ? "dealer" : "retail");
    const backMissing: boolean = Boolean(a.nbTwoSided) && !zoneFileHasArtwork(a.zoneFiles?.back);
    return (
      <div className="space-y-1" data-testid="nb-two-sided">
        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[12px] text-gray-800">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-gray-300"
            checked={Boolean(a.nbTwoSided)}
            onChange={(ev) => setNotebookTwoSided(s.id, ev.target.checked)}
            data-testid="nb-two-sided-toggle"
          />
          {nt.checkbox}
          {surcharge != null ? (
            <span className="text-gray-500">
              +{formatAmountMdl(surcharge, t.admin.currency)} {nt.perPiece}
            </span>
          ) : (
            <span className="text-amber-700">{dealerMode ? t.cabinet.newOrder.studioPricesLine : nt.dealerPricePending}</span>
          )}
        </label>
        {a.nbTwoSided &&
          NOTEBOOK_SIDES.map((side) => (
            <div key={side} className="flex flex-wrap items-center gap-1.5" data-testid={`nb-side-${side}`}>
              <span className="w-28 shrink-0 text-[12px] font-semibold text-gray-700">{nt.sides[side]}</span>
              <div className="min-w-0 flex-1">{renderSlotZoneFile(s, a, { id: side })}</div>
            </div>
          ))}
        {backMissing && (
          <p
            data-testid="nb-missing-back"
            className="flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-900"
          >
            <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            {nt.missingBack}
          </p>
        )}
      </div>
    );
  }

  /** Pillow row: what is wrong with the picture of one side, or that a two-sided row has none. */
  function renderPillowArtworkNotes(
    s: AdminWizardSlot,
    a: SlotAssign,
    side: "front" | "back" | null,
  ): ReactNode {
    const ownSide: boolean = side === null || side === slotRowZoneId(a, s.existingFile?.paperType ?? null);
    const zone = ownSide || side === null ? undefined : a.zoneFiles?.[side];
    const hasFile: boolean = ownSide ? slotHasArtwork(s) : zoneFileHasArtwork(zone);
    const d = a.sublimation;
    const puzzle =
      d?.source === "stock" ? sublimationCatalog.items.find((i) => i.id === d.variantId && exactFlatSheetKind(i.categoryCode) != null) : undefined;
    const puzzleKind = exactFlatSheetKind(puzzle?.categoryCode);
    if (puzzle?.printArea && puzzleKind) {
      // Puzzle: the sizes always; the picture against the print file once there is one.
      return (
        <PuzzleArtworkNotes
          file={hasFile ? ((ownSide ? s.file : zone?.file) ?? null) : null}
          fileId={hasFile ? ((ownSide ? s.existingFile?.id : zone?.existing?.id) ?? null) : null}
          metaEndpoint={dealerMode ? CABINET_FILE_META_ENDPOINT : undefined}
          printSize={puzzle.printArea}
          blankSize={puzzle.puzzle?.blank ?? null}
          kind={puzzleKind}
          shape={puzzleShapeOfSku(puzzle.sku)}
        />
      );
    }
    // The largest print, said once a line (under the front of a two-sided one), with or without a file.
    const pillow: boolean =
      d?.source === "stock" && sublimationCatalog.items.some((i) => i.id === d.variantId && i.categoryCode === PILLOWS_CATEGORY_CODE);
    const maxNote: ReactNode = pillow && side !== "back" ? <PillowMaxNote /> : null;
    if (!hasFile) {
      return (
        <>
          {maxNote}
          {side ? (
            <p
              data-testid={`pillow-missing-${side}`}
              className="mt-1 flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs font-medium text-amber-900"
            >
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
              {t.pillows.artwork.missingSide[side]}
            </p>
          ) : null}
        </>
      );
    }
    return (
      <>
        {maxNote}
        <PillowArtworkNotes
          file={(ownSide ? s.file : zone?.file) ?? null}
          fileId={(ownSide ? s.existingFile?.id : zone?.existing?.id) ?? null}
          metaEndpoint={dealerMode ? CABINET_FILE_META_ENDPOINT : undefined}
        />
      </>
    );
  }

  /** Confirmation step: «Сублимация · Подушка сатин 40×40 см · двусторонняя печать» and the file of each side. */
  function sublimationConfirm(s: AdminWizardSlot, a: SlotAssign): Pick<ConfirmLine, "product" | "sideFiles"> {
    const d = a.sublimation;
    const item = d?.source === "stock" ? sublimationCatalog.items.find((i) => i.id === d.variantId) : undefined;
    const name: string | undefined = item
      ? sublimationItemDisplayName({ name: item.name, names: item.itemNames, variantLabel: item.variantLabel }, locale)
      : d?.description.trim();
    const sides = slotFileZones(a) as { id: "front" | "back" }[];
    const ownSide = slotRowZoneId(a, s.existingFile?.paperType ?? null);
    return {
      product: [t.sublimation.productType, name, sides.length > 0 ? t.sublimation.workshop.twoSided : null]
        .filter(Boolean)
        .join(" · "),
      ...(sides.length > 0
        ? {
            sideFiles: sides.map(({ id }) => ({
              label: t.sublimation.editor.sides[id],
              name: (id === ownSide ? slotArtworkName(s) : zoneFileName(a.zoneFiles?.[id])) ?? null,
            })),
          }
        : {}),
    };
  }

  /** Whether a zone of a DTF / UV row may go (the row file keeps a zone without its own file). */
  function canRemoveSlotZone(s: AdminWizardSlot, a: SlotAssign, zoneId: string): boolean {
    return canRemoveFileZone(slotFileZones(a), slotRowZoneId(a, s.existingFile?.paperType ?? null), a.zoneFiles, zoneId);
  }

  /** Drops these rows (a single row, or every row of a set). */
  function removeSlotIds(ids: string[]): void {
    if (stockPicker?.slotId != null && ids.includes(stockPicker.slotId)) {
      setStockPicker(null);
    }
    setSlots((prev) => prev.filter((x) => !ids.includes(x.id)));
    setSelectedSlots((prev) => {
      const n = new Set(prev);
      for (const id of ids) n.delete(id);
      return n;
    });
  }

  /** The set dialog's choice for the set a row belongs to (to edit it). */
  function giftSetChoiceForSlot(slotId: string): GiftSetChoice | null {
    const gs = assignBySlot[slotId]?.giftSet;
    if (!gs) return null;
    const variants: GiftSetChoice["variants"] = {};
    for (const id of giftSetGroupSlotIds(slotId, giftSetRows())) {
      const row = assignBySlot[id];
      const v = row ? designerRowVariantId(row) : null;
      if (row?.giftSet && row.giftSet.role !== "ready" && v) variants[row.giftSet.role] = v;
    }
    return {
      templateId: gs.templateId,
      quantity: gs.quantity,
      variants,
      readyVariantId: gs.readyVariantId ?? null,
      manualUnitPriceMdl: gs.manualUnitPriceMdl,
    };
  }

  /**
   * «Набор» applied to a row: the row (and its set's rows, when editing a set)
   * become the set's rows — assembled: a mug / notebook / pen row per item,
   * ready: one row per print place (one UV line on save). Files stay on the
   * rows of the same item / place; new rows are added under the first one.
   */
  function applyGiftSet(slotId: string, template: GiftSetTemplate, choice: GiftSetChoice): void {
    markSlotTyped(slotId);
    const rows = giftSetRows();
    const oldIds: string[] = giftSetGroupSlotIds(slotId, rows);
    const groupId: string = assignBySlot[slotId]?.giftSet?.groupId ?? newSlotId();
    const plans = giftSetRowPlans(template, choice);
    const free: string[] = [...oldIds];
    const take = (match: (a: SlotAssign | undefined) => boolean): string | null => {
      const k = free.findIndex((id) => match(assignBySlot[id]));
      if (k === -1) return null;
      return free.splice(k, 1)[0]!;
    };
    const planned: { id: string; plan: (typeof plans)[number] }[] = plans.map((plan) => {
      const id =
        take((a) => Boolean(a?.giftSet && (plan.zoneId ? a.giftSet.zoneId === plan.zoneId : a.giftSet.role === plan.role))) ??
        // The row the set was picked on (not yet in a set) takes the first item.
        take((a) => !a?.giftSet) ??
        newSlotId();
      return { id, plan };
    });
    // Rows of the old set nothing maps to: dropped when empty, else kept as plain rows.
    const leftovers = free;
    const firstOld = slots.findIndex((x) => oldIds.includes(x.id));
    // A new set goes after the lines already there (sets read A, B, C in the order added); an edited set stays put.
    const isNewSet = !assignBySlot[slotId]?.giftSet;
    // Edit: the price the saved set was sold at stays (unless the template / customer type changes).
    const savedPrice = assignBySlot[slotId]?.giftSet?.savedPrice ?? null;
    const savedReady = assignBySlot[slotId]?.giftSet?.savedReady ?? null;
    setSlots((prev) => {
      const byId = new Map(prev.map((x) => [x.id, x]));
      const groupRows: AdminWizardSlot[] = planned.map(({ id }) => byId.get(id) ?? { id, sourceOrderLineId: null });
      const keptLeftovers = leftovers.map((id) => byId.get(id)!).filter((x) => x && slotHasArtwork(x));
      return placeGiftSetRows(prev, oldIds, groupRows, keptLeftovers, { firstOld, isNewSet });
    });
    setAssignBySlot((prev) => {
      const next = { ...prev };
      for (const { id, plan } of planned) {
        const base: SlotAssign =
          prev[id] ??
          defaultAssign(
            mugProductItems,
            notebookProductItems,
            penProductItems,
            lfMaterialItems[0]?.id ?? null,
            customer.customerType,
            bcDefaultSheetPaperId,
          );
        const gs: GiftSetRowAssign = {
          groupId,
          templateId: template.id,
          role: plan.role,
          quantity: choice.quantity,
          manualUnitPriceMdl: choice.manualUnitPriceMdl,
          ...(savedPrice ? { savedPrice } : {}),
          ...(savedReady ? { savedReady } : {}),
          ...(plan.zoneId ? { zoneId: plan.zoneId, readyVariantId: plan.variantId } : {}),
        };
        if (plan.productType === "uv_print") {
          next[id] = {
            ...base,
            productType: "uv_print",
            uv: null,
            sublimation: null,
            dtf: null,
            paperPrint: null,
            copiesStr: String(choice.quantity),
            linePriceStr: "",
            giftSet: gs,
          };
        } else {
          const converted = pickPrintMethodItem(
            { ...base, giftSet: null, productType: base.giftSet?.role === "ready" ? "paper_print" : base.productType },
            plan.method,
            { source: "stock", variantId: plan.variantId },
            designerCatalogs,
          );
          next[id] = { ...converted, copiesStr: String(choice.quantity), linePriceStr: "", giftSet: gs };
        }
      }
      for (const id of leftovers) {
        const cur = next[id];
        if (!cur) continue;
        next[id] = cur.giftSet?.role === "ready"
          ? { ...cur, giftSet: null, productType: "paper_print", paperPrint: defaultPaperPrint() }
          : { ...cur, giftSet: null };
      }
      return next;
    });
  }

  /** A row waiting for its artwork (new files fill it); a «Другое изделие» row without a file is complete. */
  function isEmptyArtworkRow(s: AdminWizardSlot): boolean {
    const pt = assignBySlot[s.id]?.productType;
    return !slotHasArtwork(s) && pt !== CUSTOM_ITEM_PRODUCT_TYPE && !isStockItemProductType(pt);
  }

  /** Name of a «Товар со склада» row: the stock card now, else as saved. */
  function goodsRowName(a: SlotAssign | undefined): string | null {
    if (!a || !isStockItemProductType(a.productType) || !a.stockItem) return null;
    const item = goodsById.get(a.stockItem.variantId);
    if (item) return stockItemDisplayName({ names: item.itemNames, variantLabel: item.variantLabel }, locale);
    const stored = a.stockItem.stored;
    return stored && stored.variantId === a.stockItem.variantId ? stockItemDisplayName(stored.data, locale) : null;
  }

  /** «Товар со склада» chosen for a row (or a new row): its price per piece comes from the stock card and can be changed. */
  function pickGoods(picked: string, variantId: string): void {
    // The blank row a new order opens with is filled first, like with a new file.
    const blank =
      picked === "new"
        ? slots.find((x) => {
            const row = assignBySlot[x.id];
            return (
              isEmptyArtworkRow(x) &&
              !x.missingFileName &&
              x.sourceOrderLineId == null &&
              !touchedSlotIds.has(x.id) &&
              (row == null || (row.productType === "paper_print" && !row.giftSet))
            );
          })
        : undefined;
    const target = blank?.id ?? picked;
    const current = assignBySlot[target];
    const kept = isStockItemProductType(current?.productType) ? current?.stockItem : null;
    if (kept?.variantId === variantId) return;
    if (target === "new" && slots.length >= MAX_WIZARD_SLOTS) return;
    const id = target === "new" ? newSlotId() : target;
    markSlotTyped(id);
    if (target === "new") setSlots((prev) => [{ id, sourceOrderLineId: null }, ...prev]);
    // Nothing is printed: a file the row had goes.
    else setSlots((prev) => prev.map((x) => (x.id === id ? { id, sourceOrderLineId: x.sourceOrderLineId, sourceLine: x.sourceLine } : x)));
    updateSlot(id, {
      productType: STOCK_ITEM_PRODUCT_TYPE,
      stockItem: { variantId, comment: kept?.comment ?? "", stored: kept?.stored ?? null },
      cardPack: null,
      zoneFiles: {},
      ...(current ? {} : { copiesStr: "1" }),
    });
    const unit = stockGoodsUnitPriceMdl(goodsById.get(variantId), customer.customerType);
    updateSlot(id, { linePriceStr: unit != null ? String(unit) : "" });
  }

  /** Pieces left for a «Товар со склада» row; null when not known (dealers, archived goods). */
  function goodsLeft(slotId: string, a: SlotAssign): number | null {
    const item = a.stockItem ? goodsById.get(a.stockItem.variantId) : undefined;
    if (!item || dealerMode) return null;
    return stockGoodsLeft(
      slotId,
      item.id,
      item.stockQuantity,
      savedGoodsHeldRef.current,
      slots.map((x) => {
        const row = assignBySlot[x.id];
        const goods = isStockItemProductType(row?.productType) ? row?.stockItem : null;
        return { id: x.id, variantId: goods?.variantId ?? null, quantity: parseAdminCopiesInput(row?.copiesStr ?? "") ?? 0 };
      }),
    );
  }

  function addWizardRow(): void {
    setSlots((prev) => {
      if (prev.length >= MAX_WIZARD_SLOTS) return prev;
      return [{ id: newSlotId(), sourceOrderLineId: null }, ...prev];
    });
  }

  /**
   * Why «Далее» is disabled: one short reason per blocked row («№2 · file: …»),
   * shown next to the button. Empty when the step can advance.
   */
  function advanceBlockers(): string[] {
    if (step !== "files") return [];
    const np = t.admin.newOrderPage;
    const out: string[] = [];
    if (slots.length < 1) return [np.blockNoRows];
    if (slots.length > MAX_WIZARD_SLOTS) return [np.fileUploadHint(MAX_WIZARD_SLOTS)];
    slots.forEach((s, index) => {
      const reason = slotAdvanceBlocker(s);
      if (reason) {
        const name = goodsRowName(assignBySlot[s.id]) ?? slotArtworkName(s) ?? s.missingFileName ?? np.fileNotChosenPlaceholder;
        out.push(np.advanceBlockerRow(index + 1, name, reason));
      }
    });
    if (photoRows.measuring) out.push(t.photoCrop.reading);
    if (!dealerMode && customer.phone.length < 8) out.push(np.blockPhone);
    // Storefront order: every line needs a price — the buyer sees it on anvi.md.
    if (shopEdit) {
      slots.forEach((s, index) => {
        if (shopRowTotalOrNull(s.id) != null) return;
        const name = goodsRowName(assignBySlot[s.id]) ?? slotArtworkName(s) ?? s.missingFileName ?? np.fileNotChosenPlaceholder;
        out.push(np.advanceBlockerRow(index + 1, name, t.shopOrderEdit.blockNoPrice));
      });
    }
    return out;
  }

  /** Storefront order edit: the row's price, or null when it has none (the studio list cannot price it). */
  function shopRowTotalOrNull(slotId: string): number | null {
    if (slotHasNoPrice(slotId)) return null;
    const total = slotLineTotalMdl(slotId);
    return total > 0 ? total : null;
  }

  /** First reason one row blocks «Далее», or null. */
  function slotAdvanceBlocker(s: AdminWizardSlot): string | null {
    const np = t.admin.newOrderPage;
    if (untypedSlotIds.has(s.id)) return t.pricePending.chooseType;
    const custom = assignBySlot[s.id];
    // The whole set, not each of its files: said once, on its first row.
    if (custom?.giftSet && giftSetGroupSlotIds(s.id, giftSetRows())[0] === s.id) {
      const soldOut = giftSetSoldOutText(custom.giftSet);
      if (soldOut) return soldOut;
    }
    if (custom?.cardPack) {
      if (custom.productType !== "postcard") return t.postcardPack.wrongType;
      if (custom.cardPack.cards.length > POSTCARD_PACK_MAX_CARDS) return t.postcardPack.tooManyDesigns(POSTCARD_PACK_MAX_CARDS);
      const unused = cardPackMostlyUnused(custom.cardPack);
      if (unused > 0) return t.postcardPack.blockUnused(unused, custom.cardPack.files.length);
      if (!bcAssignTrimSize(custom)) return t.postcardPack.blockSize;
      const gsm = custom.bcSheetPaperId ? bcPaperById.get(custom.bcSheetPaperId)?.gsm : null;
      if (postcardSpiralMdl(cardPackData(custom.cardPack), gsm, wizardPostcardSettings) == null) {
        return t.postcardPack.errors.postcard_pack_spiral_too_thick;
      }
      const check = cardPackChecks.get(s.id);
      if (check?.problems.length) return t.postcardPack.blockFiles(check.problems.length);
      if (check?.pending) return t.postcardPack.checkingFiles(check.total - check.pending, check.total);
    }
    if (custom?.productType === CUSTOM_ITEM_PRODUCT_TYPE) {
      // «Другое изделие»: a name and the pieces; the file is optional.
      if (parseAdminCopiesInput(custom.copiesStr) === null) return np.blockCopies;
      if (!custom.customItem?.name.trim()) return t.pricePending.blockName;
      return null;
    }
    if (custom && isStockItemProductType(custom.productType)) {
      if (!custom.stockItem?.variantId) return t.stockGoods.blockPick;
      const pieces = parseAdminCopiesInput(custom.copiesStr);
      if (pieces === null || pieces > STOCK_ITEM_MAX_QUANTITY) return np.blockCopies;
      return null;
    }
    if (!slotHasArtwork(s)) return np.blockNoFile;
    const a = assignBySlot[s.id];
    if (!a) return np.blockNoProduct;
    if (s.linkUrl && linkNotAllowedFor(a.productType)) return np.blockLinkNotAllowed;
    const cop = parseAdminCopiesInput(a.copiesStr);
    if (cop === null) return np.blockCopies;
    // A ready gift set row: the set item colour and a file are all it needs (the size is checked under the file).
    if (a.giftSet?.role === "ready") {
      if (!a.giftSet.readyVariantId) return t.giftSet.pickProblem.ready_item_missing;
      const check = readySetLayoutCheck(s.id, a);
      if (check === undefined || s.linkUrl) return null;
      if (check === null) return np.blockLayoutChecking;
      return check.ok ? null : np.blockLayoutSize(layoutTargetText(check.expected, t, locale), check.expected.dpi);
    }
    if (a.productType === "paper_print") {
      if (!a.paperPrint) return np.blockPaperOptions;
      if (
        a.paperPrint.paperType === "other" &&
        (!a.paperPrint.customWidth.trim() ||
          !a.paperPrint.customHeight.trim())
      ) {
        return np.blockPaperOptions;
      }
      if (a.paperPrint.magnet && !isMagnetCopies(cop)) return t.photoMagnet.copiesInvalid(SHOP_PRINT_MAX_COPIES);
    }
    for (const [kind, pick, uploadOk] of [
      ["mug", a.mugPick, mugUploadOk],
      ["notebook", a.nbPick, nbUploadOk],
      ["pen", a.penPick, penUploadOk],
    ] as const) {
      if (a.productType !== kind) continue;
      if (!pick) return np.blockPickItem;
      if (pick.type === "catalog" && !pick.productId) return np.blockPickItem;
      // «Печать с двух сторон» needs the back cover file (without it the line is one-sided).
      if (kind === "notebook" && notebookRowTwoSided(a) && !zoneFileHasArtwork(a.zoneFiles?.back)) {
        return t.notebook.backSide.missingBack;
      }
      const v = uploadOk[s.id];
      if (pick.type === "catalog" && !s.linkUrl) {
        if (v === null || v === undefined) return np.blockLayoutChecking;
        if (!v.ok) {
          return np.blockLayoutSize(layoutTargetText(v.expected, t, locale), v.expected.dpi);
        }
      }
    }
    if (a.productType === "large_format_print") {
      if (!a.lfMaterialId && !a.lfSelectionValue) return np.blockLfMaterial;
      const w = parseFloat(a.lfPrintWidthCmStr.replace(",", "."));
      const h = parseFloat(a.lfPrintHeightCmStr.replace(",", "."));
      if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0)
        return np.blockLfSize;
      // Cut lines: the frame (37 × 100 cm), the minimum side and the inset decide, not the roll.
      if (a.lfContourCut) {
        const cutMsg = lfContourCutPieceMessage(w, h, a.lfContourCut, np.lfContourCut, lfPrintEconomicsPayload?.lfContourCut);
        if (cutMsg) return cutMsg;
      } else if (s.lfPackCopies) {
        // Without the cut a pack prints each file once: the other pieces would be lost.
        return np.lfBulk.ownCopiesNeedCut;
      }
      const mat = resolveFamilyPreviewMaterial({
        selectionValue:
          a.lfSelectionValue ??
          (a.lfMaterialId ? `material:${a.lfMaterialId}` : null),
        materials: lfMaterialItems,
        printWidthCm: w,
        printHeightCm: h,
        quantity: a.lfContourCut ? 1 : cop,
        customerType: a.lfCustomerType,
      });
      if (!mat) return np.blockLfDoesNotFit;
      const printableCm =
        resolveEffectivePrintableWidthMeters({
          printableWidthMeters: mat.printableWidthMeters,
          rollWidthMeters: mat.rollWidthMeters,
        }) * 100;
      if (mat.materialForm === "sheet" ? !lfMatFitsPiece(mat, w, h) : !lfPieceFitsAcrossPrintableWidthCm(w, h, printableCm)) {
        return np.blockLfDoesNotFit;
      }
      if (isLfBannerMaterial(mat.name)) {
        const problem = lfFinishingRowProblem(a);
        if (problem === "eyelets_required") return t.bannerFinishing.required;
        if (problem) return t.bannerFinishing.countRequired(LF_EYELET_COUNT_MAX);
      }
      const presetForCheck = lfActivePresetForSlot(
        { ...a, lfMaterialId: mat.id },
        lfById,
      );
      const lfCheck = lfPricingFromSlotInputs({
        mat,
        printWidthCm: w,
        printHeightCm: h,
        quantity: cop,
        customerType: a.lfCustomerType,
        sizePreset: presetForCheck ? { unitPriceMdl: presetForCheck.unitPriceMdl } : null,
        printEconomics: lfPrintEconomicsPayload,
        lfMinimumLineTotalMdl: lfMinimumLineTotalMdlEffective,
        contourCut: a.lfContourCut ?? null,
        contourCutSettings: lfPrintEconomicsPayload?.lfContourCut ?? null,
      });
      if (!lfCheck.ok) return np.blockLfPrice;
      // Sheet material without a price per sheet: never «0 MDL» — staff type the line price.
      if (
        lfCheck.sheet &&
        lfSheetLineUnpriced(lfCheck.sheet, presetForCheck?.unitPriceMdl ?? null) &&
        (dealerMode || parsedLinePriceMdl(a.linePriceStr) === null)
      ) {
        return dealerMode ? np.blockLfSheetNoPriceDealer : np.blockLfSheetNoPrice;
      }
    }
    // A pack the studio put together: the dealer's save keeps it as stored.
    if (isSheetProductType(a.productType) && !a.cardPackLocked) {
      if (!a.bcSheetPaperId) return np.blockBcPaper;
      // A double-sided run needs the reverse artwork; the front comes from
      // the row's own file like every other product. In edit mode the
      // reverse may already be on the order instead of freshly picked.
      if (a.bcSides === "two" && !a.cardPack && !a.bcBackFile && !a.bcBackExistingFile && !a.bcBackReuse) {
        return np.blockBcBack;
      }
      // Artwork made without bleed loses its edges in the cut.
      const faces = bcArtworkKeys(s, a);
      const { generatesMissingBleed } = sheetProductConfig(a.productType);
      if (
        bcArtworkBlocks(
          bcArtworkVerdict(faces.front, a, bcArtworkSizes),
          generatesMissingBleed,
        ) ||
        bcArtworkBlocks(
          bcArtworkVerdict(faces.back, a, bcArtworkSizes),
          generatesMissingBleed,
        )
      ) {
        return np.blockBcBleed;
      }
      if (
        !bcSlotPricing(a, bcPaperById) &&
        !parsedLinePriceMdl(a.linePriceStr)
      ) {
        return np.blockBcRun;
      }
    }
    if (a.productType === "dtf_apparel") {
      const quote = dtfSlotQuote(a, dtfCatalog);
      if (!quote?.ok) {
        return !quote || quote.code === "dtf_incomplete" ? np.blockIncomplete : t.dtf.errors[quote.code];
      }
    }
    for (const exact of exactPickedFiles(s, a)) {
      const fit = exactFit.get(exact.file);
      const key = exactFitKey(exact);
      if (fit?.key !== key) return np.blockLayoutChecking;
      if (fit.problem) return artworkProblemText(fit.problem, t.fileMeta, locale);
    }
    if (a.productType === "uv_print") {
      const quote = uvSlotQuote(a, uvCatalog);
      // No rate yet: dealers go in unpriced (the studio prices it); staff type the
      // line price («ручная цена») instead — the server bills that figure.
      const unpricedOk =
        !quote?.ok &&
        quote?.code === "uv_price_not_set" &&
        (dealerMode || parsedLinePriceMdl(a.linePriceStr) !== null);
      if (!quote?.ok && !unpricedOk) {
        return !quote || quote.code === "uv_incomplete" ? np.blockIncomplete : t.uv.errors[quote.code];
      }
      if (a.uv?.source === "client" && !a.uv.description.trim()) return np.blockClientItemDescription;
      // Dealers: the workshop must see the item and its real size (optional for staff).
      if (dealerMode && !a.giftSet && a.uv?.source === "client") {
        if (!uvDraftItemSize(a.uv)) return t.uv.editor.blockItemSize;
        if (!a.uv.photo) return t.uv.editor.blockItemPhoto;
      }
    }
    if (a.productType === "sublimation_print") {
      const quote = sublimationSlotQuote(a, sublimationCatalog);
      const unpricedOk =
        !quote?.ok &&
        quote?.code === "subl_price_not_set" &&
        (dealerMode || parsedLinePriceMdl(a.linePriceStr) !== null);
      if (!quote?.ok && !unpricedOk) {
        return !quote || quote.code === "subl_incomplete" ? np.blockIncomplete : t.sublimation.errors[quote.code];
      }
      if (a.sublimation?.source === "client" && !a.sublimation.description.trim()) {
        return np.blockClientItemDescription;
      }
    }
    return null;
  }

  const quantityHints = new Map<string, RowQuantityHint>();
  for (const s of slots) {
    const hint = rowQuantityHint(s);
    if (hint) quantityHints.set(s.id, hint);
  }
  const openQuantityRows = slots.filter((s) => quantityHints.get(s.id)?.kind === "ask");
  useEffect(() => {
    firstOpenQuantityRef.current = openQuantityRows[0]?.id ?? null;
  });

  /**
   * An exact layout size of the row (`lineArtwork.ts`): UV stock items with a card print area (and
   * thermoses), sublimation stock items (not pillows), whole-sheet postcards (the sheet). Mugs,
   * notebooks, pens and cards keep their own checks.
   */
  function exactDraftRule(a: SlotAssign): LineArtworkRule | null {
    if (a.giftSet) return null;
    if (a.productType === "uv_print") return uvDraftArtworkRule(a.uv, uvCatalog.items);
    if (a.productType === "sublimation_print") return sublimationDraftArtworkRule(a.sublimation, sublimationCatalog.items);
    if (a.productType === "postcard" && a.postcard?.wholeSheet) {
      const format = postcardEffectiveFormat(a, a.bcSheetPaperId ? bcPaperById.get(a.bcSheetPaperId) : null);
      const spec = POSTCARD_SHEET_FORMAT_SPECS[format];
      return wholeSheetArtworkRule({ widthCm: spec.widthCm, heightCm: spec.heightCm });
    }
    return null;
  }

  /** Picked (not stored) files of the row's exact-size print and the size each must have; none for other rows. */
  function exactPickedFiles(s: AdminWizardSlot, a: SlotAssign): ExactPickedFile[] {
    const rule = exactDraftRule(a);
    if (!rule) return [];
    const { realSize } = rule;
    const picked: ExactPickedFile[] = [];
    const rowSize = s.file ? ruleSizeForFile(rule, slotRowFilePaperType(a, s.existingFile?.paperType ?? null)) : null;
    if (s.file && rowSize) picked.push({ file: s.file, size: rowSize, realSize });
    else {
      const zoneFile = a.productType === "uv_print" ? (a.zoneFiles?.[a.uv!.zones[0]!.id]?.file ?? null) : null;
      if (zoneFile) picked.push({ file: zoneFile, size: rule.size, realSize });
    }
    // A whole-sheet postcard's reverse is the same sheet.
    if (a.productType === "postcard" && a.bcSides === "two" && a.bcBackFile) picked.push({ file: a.bcBackFile, size: rule.size, realSize });
    return picked;
  }

  /** Same rule for the size line of one file: the size to show and whether another one is refused. */
  function exactSizeFor(a: SlotAssign, paperType: string | null): PrintSizeCm | null {
    const rule = exactDraftRule(a);
    return rule ? ruleSizeForFile(rule, paperType) : null;
  }

  useEffect(() => {
    let alive = true;
    for (const s of slots) {
      const a = assignBySlot[s.id];
      for (const main of a ? exactPickedFiles(s, a) : []) {
        const key = exactFitKey(main);
        if (exactFit.get(main.file)?.key === key) continue;
        void readLocalFileMetaCached(main.file)
          // Not readable here: the server has its say.
          .catch(() => null)
          .then((meta) => {
            if (alive) setExactFit((prev) => new Map(prev).set(main.file, { key, problem: artworkProblem(meta, main.size, { realSize: main.realSize }) }));
          });
      }
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, assignBySlot, uvCatalog, sublimationCatalog, bcPaperById, exactFit]);

  // «Пакет файлов» of cards: every file read in the browser, judged by the server's own rule before anything is uploaded.
  const packFiles = useMemo(() => Object.values(assignBySlot).flatMap((a) => a.cardPack?.files ?? []), [assignBySlot]);
  /** PDFs of ordinary rows, by row: one with several pages can be opened as a pack. */
  const rowPdfs = useMemo(
    (): CardPackFile[] =>
      dealerMode
        ? []
        : slots.flatMap((s) => {
            const a = assignBySlot[s.id];
            const name = rowPdfName(s);
            if (!name || !a || a.giftSet || a.cardPack || isBulkSlot(s)) return [];
            if (a.productType !== "paper_print" && a.productType !== "postcard") return [];
            return [{ key: s.id, name, group: "", file: s.file, existing: s.existingFile && { ...s.existingFile, fileUrl: "" } }];
          }),
    [slots, assignBySlot, dealerMode],
  );
  const lookedFiles = useMemo(() => [...packFiles, ...rowPdfs], [packFiles, rowPdfs]);
  const packFactOf = usePackFileFacts(lookedFiles);
  /** Pages of the PDF of an ordinary row when it has several, else null. */
  function rowPdfPages(slotId: string): number | null {
    const f = rowPdfs.find((x) => x.key === slotId);
    if (!f) return null;
    const pages = (f.file || f.existing ? packFactOf(f)?.meta?.pageCount : null) ?? assignBySlot[slotId]?.paperPrint?.pageCount ?? 1;
    return pages > 1 ? pages : null;
  }
  const cardPackChecks = useMemo(() => {
    const out = new Map<string, ReturnType<typeof checkCardPackFiles>>();
    for (const [id, a] of Object.entries(assignBySlot)) {
      if (!a.cardPack) continue;
      const trim = bcAssignTrimSize(a);
      const sold = a.bcStored;
      out.set(
        id,
        checkCardPackFiles(
          a.cardPack,
          trim && { widthCm: trim.trimWidthCm, heightCm: trim.trimHeightCm },
          packFactOf,
          sold && { widthCm: sold.trimWidthCm, heightCm: sold.trimHeightCm },
        ),
      );
    }
    return out;
  }, [assignBySlot, packFactOf]);

  function canAdvance(): boolean {
    return advanceBlockers().length === 0;
  }

  useEffect(() => {
    if (step === "confirm") return;
    let cancelled = false;
    (async () => {
      const results: Record<
        CatalogSkuPickModalKind,
        Record<string, SizeValidationResult | null>
      > = { mug: {}, notebook: {}, pen: {} };

      for (const s of slots) {
        const a = assignBySlot[s.id];
        // «Набор» C: the set's notebook / pen take the exact size of their print place, like ours.
        const readyZone = a?.giftSet?.role === "ready" ? readySetZone(a.giftSet) : null;
        const readyType = readyZone ? readyZoneLineType(readyZone.id) : null;
        for (const kind of CATALOG_SKU_KINDS) {
          const expected =
            readyZone
              ? readyType === kind && !s.linkUrl
                ? readyZoneExpectedPx(readyZone)
                : null
              : a && a.productType === kind
                ? expectedLayoutPx(a, kind, mugById, nbById, penById)
                : null;
          results[kind][s.id] = expected
            ? await measureSlotLayout(s, expected, dealerMode)
            : null;
          if (cancelled) return;
        }
      }

      setMugUploadOk(results.mug);
      setNbUploadOk(results.notebook);
      setPenUploadOk(results.pen);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- readySetZone only reads giftSetTemplates
  }, [step, slots, assignBySlot, mugById, nbById, penById, giftSetTemplates, dealerMode]);

  useEffect(() => {
    if (step === "confirm") return;
    const pending: BcArtworkKey[] = [];
    for (const s of slots) {
      const a = assignBySlot[s.id];
      if (!isSheetProductType(a?.productType)) continue;
      const { front, back } = bcArtworkKeys(s, a);
      for (const key of [front, back]) {
        if (
          key !== null &&
          !bcArtworkSizes.has(key) &&
          !bcArtworkMeasuringRef.current.has(key)
        ) {
          pending.push(key);
        }
      }
    }
    if (pending.length === 0) return;
    // Not cancelled on re-render: results are keyed by file, so a late answer
    // is still right, and typing in the row must not restart a download.
    for (const key of pending) bcArtworkMeasuringRef.current.add(key);
    void Promise.all(
      pending.map(
        async (key) =>
          [
            key,
            typeof key === "string"
              ? await readStoredBusinessCardArtworkSizeCm(key, dealerMode)
              : await readBusinessCardArtworkSizeCm(key),
          ] as const,
      ),
    ).then((measured) => {
      for (const [key] of measured) bcArtworkMeasuringRef.current.delete(key);
      setBcArtworkSizes((prev) => {
        const next = new Map(prev);
        for (const [key, size] of measured) next.set(key, size);
        return next;
      });
    });
  }, [step, slots, assignBySlot, bcArtworkSizes, dealerMode]);

  /**
   * Size prefill from the picked file's physical size (the «100×50 см · 60 dpi»
   * under the file): once per row and product, a large-format row still on the
   * default 100×100 and a UV-DTF stickers row with an empty sticker size take
   * the file's size. Values the user has typed are never overwritten.
   */
  const sizePrefillDoneRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (step !== "files") return;
    for (const s of slots) {
      const a = assignBySlot[s.id];
      const file: File | undefined = s.file;
      if (!a || !file) continue;
      const kind: "lf" | "stickers" | null =
        a.productType === "large_format_print"
          ? "lf"
          : a.productType === "uv_print" && a.uv?.source === "stickers"
            ? "stickers"
            : null;
      if (!kind) continue;
      const key = `${s.id}|${kind}`;
      if (sizePrefillDoneRef.current.has(key)) continue;
      const isDefault =
        kind === "lf"
          ? !a.lfSizePresetId &&
            a.lfPrintWidthCmStr === EMPTY_ASSIGN_LF_WIDTH &&
            a.lfPrintHeightCmStr === EMPTY_ASSIGN_LF_HEIGHT
          : a.uv?.zones.length === 1 && !a.uv.zones[0]!.widthStr.trim() && !a.uv.zones[0]!.heightStr.trim();
      sizePrefillDoneRef.current.add(key);
      if (!isDefault) continue;
      const slotId: string = s.id;
      void readLocalFileMetaCached(file).then((meta) => {
        if (meta.metaStatus !== "ok" || !meta.widthMm || !meta.heightMm) return;
        const w: string = String(Math.round(meta.widthMm) / 10);
        const h: string = String(Math.round(meta.heightMm) / 10);
        setAssignBySlot((prev) => {
          const cur = prev[slotId];
          if (!cur) return prev;
          if (kind === "lf") {
            if (
              cur.productType !== "large_format_print" ||
              cur.lfSizePresetId ||
              cur.lfPrintWidthCmStr !== EMPTY_ASSIGN_LF_WIDTH ||
              cur.lfPrintHeightCmStr !== EMPTY_ASSIGN_LF_HEIGHT
            ) {
              return prev;
            }
            return { ...prev, [slotId]: { ...cur, lfPrintWidthCmStr: w, lfPrintHeightCmStr: h } };
          }
          const zone = cur.uv?.zones[0];
          if (
            cur.productType !== "uv_print" ||
            cur.uv?.source !== "stickers" ||
            cur.uv.zones.length !== 1 ||
            !zone ||
            zone.widthStr.trim() ||
            zone.heightStr.trim()
          ) {
            return prev;
          }
          return {
            ...prev,
            [slotId]: { ...cur, uv: { ...cur.uv, zones: [{ ...zone, widthStr: w, heightStr: h }] } },
          };
        });
      });
    }
  }, [step, slots, assignBySlot]);

  useEffect(() => {
    if (step === "confirm") return;
    let cancelled = false;
    (async () => {
      for (const s of slots) {
        const a = assignBySlot[s.id];
        if (a?.productType !== "paper_print" || !a.paperPrint || a.paperPrint.magnet) continue;
        if (a.paperPrint.pageCount !== undefined) continue;
        if (!s.file || s.file.type !== "application/pdf") continue;
        const count = await getPdfPageCount(s.file);
        if (cancelled) return;
        setAssignBySlot((prev) => {
          const cur = prev[s.id];
          if (!cur?.paperPrint || cur.paperPrint.pageCount !== undefined) {
            return prev;
          }
          return {
            ...prev,
            [s.id]: {
              ...cur,
              paperPrint: { ...cur.paperPrint, pageCount: count },
            },
          };
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [step, slots, assignBySlot]);

  // Dealer mode: price the order on the server when the confirm step opens,
  // before any file is uploaded (files travel as placeholders).
  useEffect(() => {
    if (!dealerMode || step !== "confirm") return;
    let cancelled = false;
    setDealerQuote({ status: "loading" });
    (async () => {
      try {
        const placeholder = async (file: File): Promise<UploadResult> => ({
          fileName: file.name,
          fileUrl: "pending-upload",
        });
        const res = editOrderId
          ? await putDealerOrderEdit(
              editOrderId,
              await buildAdminOrderUpdateLines(
                slots,
                applyMinimalLayoutJsonWhenNewUpload(slots, assignBySlot),
                bcPaperById,
                undefined,
                placeholder,
                giftSetTemplates,
                storedLineTypesRef.current,
                setBoxLineIdsRef.current,
                undefined,
                undefined,
                undefined,
                touchedSlotIds,
              ),
              "",
              true,
            )
          : await postDealerOrder(await buildCreateLines(placeholder), "", true);
        if (cancelled) return;
        const urgency: DealerUrgencyQuote = res.urgency ?? { available: false, state: "off" };
        if (!dealerUrgentInitRef.current) {
          dealerUrgentInitRef.current = true;
          setDealerUrgent(urgency.state === "dealer");
        }
        setDealerQuote({
          status: "ok",
          totalMdl: res.totalMdl ?? null,
          goodsTotalMdl: res.goodsTotalMdl !== undefined ? res.goodsTotalMdl : (res.totalMdl ?? null),
          lineTotalsMdl: res.lineTotalsMdl ?? [],
          priceKept: res.priceKept === true,
          urgency,
        });
      } catch {
        if (!cancelled) setDealerQuote({ status: "failed" });
      }
    })();
    return () => {
      cancelled = true;
    };
    // Rows cannot change on the confirm step; re-price only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealerMode, step]);

  /**
   * What the dealer's save sends as `urgent`: the checkbox, or nothing when the
   * quote did not load / the studio set it (the server then keeps it as is).
   */
  function dealerUrgentForSubmit(): boolean | undefined {
    if (dealerQuote.status !== "ok") return undefined;
    if (dealerQuote.urgency.state === "staff") return undefined;
    if (!dealerQuote.urgency.available && dealerQuote.urgency.state !== "dealer") return undefined;
    return dealerUrgent;
  }

  /** True (and scrolls to the first one) while a row still waits for its quantity answer. */
  function stopAtOpenQuantity(): boolean {
    if (openQuantityRows.length === 0) return false;
    setStep("files");
    setQuantityNudge((n) => n + 1);
    return true;
  }

  function goNext(): void {
    if (stopAtOpenQuantity()) return;
    if (step === "crop") photoRows.confirmAll();
    setStep(step === "files" && photoRows.toConfirm ? "crop" : "confirm");
  }

  function goBack(): void {
    if (stepIndex > 0) setStep(stepOrder[stepIndex - 1]!);
  }

  /**
   * Order lines of a new order, one per row. `upload` stores each file (a
   * placeholder for the dealer price preview); `onSlot` reports progress.
   */
  async function buildCreateLines(
    uploadArtwork: (file: File) => Promise<UploadResult>,
    onSlot?: (slotId: string, status: "uploading" | "done") => void,
    /** «Пакет файлов»: files uploaded so far of a bulk row. */
    onBulkProgress?: (slotId: string, done: number, total: number) => void,
    /** Uploads the file of a paper print row (made to the size of its paper). */
    uploadPaper: PaperRowUpload = uploadArtwork,
  ): Promise<AdminOrderLineInput[]> {
    const lines: AdminOrderLineInput[] = [];
    // «Резка по контуру»: rows with the same cut settings are one line, sent with its first row.
    const cutGroups = wizardLfCutMergeGroups(slots, assignBySlot);
    const slotById = new Map(slots.map((x) => [x.id, x]));
    /** Files of a large-format «Пакет файлов» row: every artwork once, those of a repeated cut line their own copies. */
    const lfPackLineFiles = async (
      s: AdminWizardSlot,
    ): Promise<{ fileName: string; fileUrl: string; copies: number; color: "color"; paperType: string }[]> => {
      const copies = slotLfPackCopies(s);
      const files = await bulkSlotLineFiles(
        s,
        uploadArtwork,
        onBulkProgress ? (done, total) => onBulkProgress(s.id, done, total) : undefined,
      );
      return files.map((f, k) => {
        if ("fileId" in f) throw new Error("Missing file");
        return { fileName: f.fileName, fileUrl: f.fileUrl, copies: copies[k] ?? 1, color: "color", paperType: "large_format" };
      });
    };
    /** Files of a merged cut line: each row's artwork with its own copies. */
    const cutGroupLineFiles = async (
      ids: readonly string[],
    ): Promise<{ fileName: string; fileUrl: string; copies: number; color: "color"; paperType: string }[]> => {
      const out: { fileName: string; fileUrl: string; copies: number; color: "color"; paperType: string }[] = [];
      for (const id of ids) {
        const m = slotById.get(id);
        if (m && isBulkSlot(m)) {
          onSlot?.(m.id, "uploading");
          out.push(...(await lfPackLineFiles(m)));
          onSlot?.(m.id, "done");
          continue;
        }
        const copies = lfCutRowCopies(assignBySlot[id]?.copiesStr ?? "");
        if (!m || copies == null) throw new Error("Invalid copies");
        if (!m.file && !m.linkUrl && !m.reuse) throw new Error("Missing file");
        onSlot?.(m.id, "uploading");
        const { fileName, fileUrl } = m.file
          ? await uploadArtwork(m.file)
          : m.reuse
            ? { fileName: m.reuse.fileName, fileUrl: m.reuse.fileUrl }
            : { fileName: m.linkUrl!, fileUrl: m.linkUrl! };
        onSlot?.(m.id, "done");
        out.push({ fileName, fileUrl, copies, color: "color", paperType: "large_format" });
      }
      return out;
    };
    for (const slot of slots) {
      const cutGroup: string[] | undefined = cutGroups.get(slot.id);
      if (cutGroup && cutGroup[0] !== slot.id) continue;
      const rawAssign = assignBySlot[slot.id];
      if (!rawAssign) throw new Error("Missing row config");
      // A pooled sticker row is priced / sent with its pieces = Σ copies of its files.
      const a: SlotAssign = pooledStickerAssign(slot, rawAssign);
      const localFile: File | undefined = slot.file;
      const linkUrl: string | undefined = slot.linkUrl;
      const reuse: WizardReusedFile | undefined = slot.reuse;
      // «Товар со склада»: the goods, pieces, price; no file.
      if (isStockItemProductType(a.productType)) {
        const qty = parseAdminCopiesInput(a.copiesStr);
        if (qty === null) throw new Error("Invalid copies");
        lines.push({
          productType: STOCK_ITEM_PRODUCT_TYPE,
          quantity: qty,
          stockItem: stockGoodsLineInput(a.stockItem),
          files: [],
          ...manualPriceLineFields(STOCK_ITEM_PRODUCT_TYPE, a.linePriceStr),
        });
        continue;
      }
      // «Другое изделие»: name, pieces, comment; the file is optional.
      if (a.productType === CUSTOM_ITEM_PRODUCT_TYPE) {
        const qty = parseAdminCopiesInput(a.copiesStr);
        if (qty === null) throw new Error("Invalid copies");
        if (localFile || linkUrl || reuse) onSlot?.(slot.id, "uploading");
        const uploaded =
          localFile || linkUrl || reuse
            ? localFile
              ? await uploadArtwork(localFile)
              : reuse
                ? { fileName: reuse.fileName, fileUrl: reuse.fileUrl }
                : { fileName: linkUrl!, fileUrl: linkUrl! }
            : null;
        lines.push({
          productType: CUSTOM_ITEM_PRODUCT_TYPE,
          quantity: qty,
          customItem: customItemLineInput(a),
          files: uploaded ? [{ fileName: uploaded.fileName, fileUrl: uploaded.fileUrl, copies: qty, color: "color" }] : [],
          ...manualPriceLineFields(CUSTOM_ITEM_PRODUCT_TYPE, a.linePriceStr),
        });
        if (uploaded) onSlot?.(slot.id, "done");
        continue;
      }
      if (a.cardPack) {
        // «Пакет файлов» of cards: one line, every design with its copies and back.
        if (a.productType !== "postcard" || !a.postcard) throw new Error(t.postcardPack.wrongType);
        const trim = bcAssignTrimSize(a);
        const priced = bcSlotPricing(a, bcPaperById);
        if (!a.bcSheetPaperId || !trim || !priced) throw new Error("Invalid business card line");
        onSlot?.(slot.id, "uploading");
        const { pack, files } = await cardPackLineInput(
          a.cardPack,
          uploadArtwork,
          onBulkProgress ? (done, total) => onBulkProgress(slot.id, done, total) : undefined,
        );
        lines.push({
          productType: "postcard",
          sheetPaperId: a.bcSheetPaperId,
          quantity: priced.quantity,
          cardSides: a.bcSides,
          cardPresetId: a.bcPresetId,
          cardTrimWidthCm: trim.trimWidthCm,
          cardTrimHeightCm: trim.trimHeightCm,
          postcard: postcardLineInput(a.postcard, pack),
          customerType: a.lfCustomerType,
          files: files.map((f) => {
            if ("fileId" in f) throw new Error("Missing file");
            return f;
          }),
          ...manualPriceLineFields("postcard", a.linePriceStr),
        });
        onSlot?.(slot.id, "done");
        continue;
      }
      // A repeated long line of photos: its stored files stay one position.
      const packed = slot.photoPack?.flatMap((f) => (f.reuse ? [{ ...f.reuse, copies: f.copies, pageCount: f.pageCount, print: f.print }] : [])) ?? [];
      if (packed.length > 0 && a.productType === "paper_print" && a.paperPrint) {
        const pp = a.paperPrint;
        lines.push({
          productType: "paper_print",
          photoPack: true,
          files: packed.map((f) => ({
            fileName: f.fileName,
            fileUrl: f.fileUrl,
            copies: f.copies,
            color: pp.color,
            paperType: resolvedPaperStorageValue(pp),
            pageCount: f.pageCount ?? f.print?.pages,
            ...(pp.magnet ? { photoMagnet: pp.magnet } : repeatedPrintInput({ ...pp, photo: f.print?.finish ?? pp.photo, photoLook: f.print?.look, sides: f.print?.sides })),
          })),
          ...(pp.photo || pp.sides ? { customerType: a.lfCustomerType } : {}),
          ...manualPriceLineFields("paper_print", a.linePriceStr),
        });
        onSlot?.(slot.id, "done");
        continue;
      }
      if (!localFile && !linkUrl && !reuse) throw new Error("Missing file");
      if (isBulkSlot(slot) && a.productType !== "large_format_print" && a.productType !== "sticker_sheet") {
        throw new Error(lfBulkCopy().lfOnly);
      }
      onSlot?.(slot.id, "uploading");
      // A pasted link is stored as is (name = address), like on the home page;
      // a reused library / stored key too — nothing is uploaded or copied.
      const upload = (f: File | undefined): Promise<UploadResult> =>
        f
          ? uploadArtwork(f)
          : Promise.resolve(
              reuse ? { fileName: reuse.fileName, fileUrl: reuse.fileUrl } : { fileName: linkUrl!, fileUrl: linkUrl! },
            );

      // A ready gift set: every row (print place) is its own line — notebook / pen / UV.
      if (a.giftSet?.role === "ready") {
        const gs = a.giftSet;
        const template = giftSetTemplates.find((x) => x.id === gs.templateId);
        const { line, paperType } = readySetRowLine(template, gs, a.lfCustomerType, null);
        const { fileName, fileUrl } = await upload(localFile);
        lines.push({
          ...line,
          files: [{ fileName, fileUrl, copies: gs.quantity, color: "color", ...(paperType ? { paperType } : {}) }],
        });
        onSlot?.(slot.id, "done");
        continue;
      }

      if (a.productType === "paper_print") {
        const paperCopies = parseAdminCopiesInput(a.copiesStr);
        if (paperCopies === null) throw new Error("Invalid copies");
        const pp = a.paperPrint;
        if (!pp) throw new Error("Paper options missing");
        const { fileName, fileUrl } = localFile ? await uploadPaper(localFile, slot.id) : await upload(undefined);
        lines.push({
          productType: "paper_print",
          designId: a.designId ?? undefined,
          files: [
            {
              fileName,
              fileUrl,
              copies: paperCopies,
              color: pp.color,
              paperType: resolvedPaperStorageValue(pp),
              pageCount: pp.pageCount,
              ...(pp.magnet ? { photoMagnet: pp.magnet } : repeatedPrintInput(pp)),
            },
          ],
          ...(pp.photo || pp.sides ? { customerType: a.lfCustomerType } : {}),
        });
      } else if (isDesignerProductType(a.productType)) {
        // Mug / notebook / pen — also when reached via UV or sublimation.
        const designerCopies = parseAdminCopiesInput(a.copiesStr);
        if (designerCopies === null) throw new Error("Invalid copies");
        const uploaded = await upload(localFile);
        const line = designerCreateLine(a, uploaded, designerCopies);
        if (notebookRowTwoSided(a)) {
          // «Печать с двух сторон»: the front cover is the row file, the back one rides on the line.
          line.files = [
            { ...line.files[0]!, paperType: notebookFilePaperType(a, null) },
            ...(await slotZoneCreateFiles(a, designerCopies, upload)),
          ];
        }
        lines.push(line);
      } else if (a.productType === "large_format_print") {
        const bulkCount: number = slotBulkCount(slot);
        const qty = cutGroup
          ? cutGroup.reduce((sum, id) => sum + lfRowPieces(slotById.get(id)!, assignBySlot[id]), 0)
          : bulkCount > 0
            ? slotLfPackPieces(slot)
            : parseAdminCopiesInput(a.copiesStr);
        if (qty === null) throw new Error("Invalid copies");
        const w = parseFloat(a.lfPrintWidthCmStr.replace(",", "."));
        const h = parseFloat(a.lfPrintHeightCmStr.replace(",", "."));
        if (!Number.isFinite(w) || !Number.isFinite(h)) {
          throw new Error("Invalid dimensions");
        }
        if (!a.lfMaterialId && !a.lfSelectionValue) throw new Error("Material required");
        // A normal row: its one file × quantity.
        const lfFiles: { fileName: string; fileUrl: string; copies: number; color: "color"; paperType: string }[] = cutGroup
          ? await cutGroupLineFiles(cutGroup)
          : bulkCount > 0
            ? await lfPackLineFiles(slot)
            : [{ ...(await upload(localFile)), copies: qty, color: "color", paperType: "large_format" }];

        // Parse selection: either material:id or family:key.
        const sel = parseSelectionValue(a.lfSelectionValue ?? `material:${a.lfMaterialId}`);
        if (!sel.id || (sel.type !== "material" && sel.type !== "family")) {
          throw new Error("Material required");
        }
        const familyOrMaterial =
          sel.type === "family"
            ? { materialFamilyKey: sel.id }
            : { largeFormatMaterialId: sel.id };

        lines.push({
          productType: "large_format_print",
          designId: a.designId ?? undefined,
          ...familyOrMaterial,
          printWidthCm: w,
          printHeightCm: h,
          quantity: qty,
          customerType: a.lfCustomerType,
          lfSizePresetId: lfSlotPresetId(a),
          ...(hasLfLineExtras(a.lfExtras) ? lfExtrasUpdateFields(a.lfExtras) : {}),
          ...(a.lfContourCut ? { contourCut: a.lfContourCut } : {}),
          ...(a.lfCanvasEdge === "white" ? { canvasEdge: "white" } : {}),
          ...(bulkCount > 0 && !a.lfContourCut ? { lfFileBatch: true } : {}),
          files: lfFiles,
        });
      } else if (isSheetProductType(a.productType)) {
        if (!a.bcSheetPaperId) throw new Error("Paper required");
        if (a.bcSides === "two" && !a.bcBackFile && !a.bcBackReuse) {
          throw new Error("Back artwork required");
        }
        const trim = bcAssignTrimSize(a);
        if (!trim) throw new Error("Card size required");
        // The run must fill whole sheets; take the rounded figure the row has
        // been pricing so the server does not reject it.
        const priced = bcSlotPricing(a, bcPaperById);
        if (!priced) throw new Error("Invalid business card line");

        if (isPooledStickerSlot(slot, a)) {
          // Sticker «Пакет файлов»: one pooled line, every design with its copies (quantity = Σ).
          const pooledFiles = await pooledStickerLineFiles(
            slot,
            uploadArtwork,
            onBulkProgress ? (done, total) => onBulkProgress(slot.id, done, total) : undefined,
            pooledStickerCopies(slot, a),
          );
          lines.push({
            productType: a.productType,
            designId: a.designId ?? undefined,
            sheetPaperId: a.bcSheetPaperId,
            quantity: pooledFiles.reduce((sum, f) => sum + f.copies, 0),
            cardSides: "one",
            cardPresetId: a.bcPresetId,
            cardTrimWidthCm: trim.trimWidthCm,
            cardTrimHeightCm: trim.trimHeightCm,
            sticker: a.sticker ? stickerLineInput(a.sticker, trim) : undefined,
            customerType: a.lfCustomerType,
            files: pooledFiles.map((f) => {
              if ("fileId" in f) throw new Error("Missing file");
              return f;
            }),
            // Staff «ручная цена», as for every line below; stripped for dealers.
            ...manualPriceLineFields(a.productType, a.linePriceStr),
          });
          onSlot?.(slot.id, "done");
          continue;
        }

        // One line, one or two files: the sheet is imposed in the workshop,
        // so the faces must stay together instead of becoming two lines.
        const front = await upload(localFile);
        const back = a.bcBackFile
          ? await upload(a.bcBackFile)
          : a.bcSides === "two" && a.bcBackReuse
            ? { fileName: a.bcBackReuse.fileName, fileUrl: a.bcBackReuse.fileUrl }
            : null;

        lines.push({
          productType: a.productType,
          designId: a.designId ?? undefined,
          sheetPaperId: a.bcSheetPaperId,
          quantity: priced.quantity,
          cardSides: a.bcSides,
          cardPresetId: a.bcPresetId,
          cardTrimWidthCm: trim.trimWidthCm,
          cardTrimHeightCm: trim.trimHeightCm,
          sticker:
            a.productType === "sticker_sheet" && a.sticker ? stickerLineInput(a.sticker, trim) : undefined,
          postcard: a.productType === "postcard" && a.postcard ? postcardLineInput(a.postcard) : undefined,
          flyerLamination: a.productType === "flyer" ? flyerLaminationInput(a) : undefined,
          customerType: a.lfCustomerType,
          files: [
            {
              fileName: front.fileName,
              fileUrl: front.fileUrl,
              copies: 1,
              color: "color",
              paperType: BUSINESS_CARD_FRONT_PAPER_TYPE,
            },
            ...(back
              ? [
                  {
                    fileName: back.fileName,
                    fileUrl: back.fileUrl,
                    copies: 1,
                    color: "color" as const,
                    paperType: BUSINESS_CARD_BACK_PAPER_TYPE,
                  },
                ]
              : []),
          ],
        });
      } else if (a.productType === "dtf_apparel") {
        const dtfCopies = parseAdminCopiesInput(a.copiesStr);
        if (dtfCopies === null) throw new Error("Invalid copies");
        const dtf: DtfLineInput = requireDtfInput(a);
        const { fileName, fileUrl } = await upload(localFile);
        // One garment, one print per zone: the other zones' files ride on this line.
        const zoneFiles = await slotZoneCreateFiles(a, dtfCopies, upload);
        lines.push({
          productType: "dtf_apparel",
          customerType: a.lfCustomerType,
          dtf,
          designId: a.designId ?? undefined,
          files: [
            {
              fileName,
              fileUrl,
              copies: dtfCopies,
              color: "color",
              paperType: dtfFilePaperType(a, null),
            },
            ...zoneFiles,
          ],
        });
      } else if (a.productType === "uv_print") {
        const uvCopies = parseAdminCopiesInput(a.copiesStr);
        if (uvCopies === null) throw new Error("Invalid copies");
        const uv: UvLineInput = requireUvInput(a);
        const { fileName, fileUrl } = await upload(localFile);
        // One item, one print per zone (both sides of a mug): the other zones' files ride on this line.
        const zoneFiles = await slotZoneCreateFiles(a, uvCopies, upload);
        lines.push({
          productType: "uv_print",
          customerType: a.lfCustomerType,
          uv,
          designId: a.designId ?? undefined,
          files: [
            {
              fileName,
              fileUrl,
              copies: uvCopies,
              color: "color",
              paperType: uvFilePaperType(a, null),
            },
            ...zoneFiles,
          ],
        });
      } else if (a.productType === "sublimation_print") {
        const sublCopies = parseAdminCopiesInput(a.copiesStr);
        if (sublCopies === null) throw new Error("Invalid copies");
        const sublimation: SublimationLineInput = requireSublimationInput(a);
        const { fileName, fileUrl } = await upload(localFile);
        // Two-sided item: the other side's file rides on this line.
        const zoneFiles = await slotZoneCreateFiles(a, sublCopies, upload);
        lines.push({
          productType: "sublimation_print",
          customerType: a.lfCustomerType,
          sublimation,
          designId: a.designId ?? undefined,
          files: [
            {
              fileName,
              fileUrl,
              copies: sublCopies,
              color: "color",
              paperType: sublimationFilePaperType(a, null),
            },
            ...zoneFiles,
          ],
        });
      } else {
        throw new Error("Unknown product type");
      }
      // Staff «ручная цена», stored on the line; stripped for dealers.
      const pushed = lines[lines.length - 1]!;
      if (a.giftSet) {
        // «Набор»: priced by its set on the server (dealers: the set's dealer price).
        pushed.set = giftSetLineInput(a.giftSet);
        pushed.customerType = a.lfCustomerType;
      } else {
        Object.assign(pushed, manualPriceLineFields(pushed.productType, a.linePriceStr));
      }
      onSlot?.(slot.id, "done");
    }
    // «Набор»: each assembled set's box as its own line (no file), after the set's lines.
    return withGiftSetBoxLines(lines, giftSetTemplates);
  }

  /**
   * The id of this order's content: the very lines that will be sent, with the
   * picked files in place of their upload keys, and the rest of the form. The
   * page count is read from the file in the background, so it is no change made
   * in the form. Only a retry of the unchanged form finds it again — every
   * opening of the wizard and every placed order starts anew.
   */
  async function contentSubmitId(form: Record<string, unknown>): Promise<string> {
    const picked = async (file: File, slotId?: string): Promise<UploadResult> => ({
      fileName: file.name,
      fileUrl: [`picked:${pickedFileId(file)}`, slotId ? photoRows.keyOf(slotId) : ""].filter(Boolean).join("|"),
    });
    const lines = await buildCreateLines((file) => picked(file), undefined, undefined, picked);
    return submitIds.for({
      ...form,
      lines: lines.map((l) => ({ ...l, files: l.files.map((f) => ({ ...f, pageCount: undefined })) })),
    });
  }

  /**
   * A save refused because the workshop started a line while the form was open
   * (`LF_CUT_LINES_STARTED_CODE`): the rows as they are, with what their stored
   * lines are now, so they are put together anew (`lfCutMergeRows.ts`) and the
   * price follows. `files`: the files of the lines started meanwhile. Null: the
   * order could not be read, or nothing in it explains the refusal.
   */
  async function refreshStartedLines(orderId: string): Promise<{ slots: AdminWizardSlot[]; files: string } | null> {
    const res = await fetch(dealerMode ? `/api/cabinet/orders/${orderId}/edit` : `/api/admin/orders/${orderId}`);
    if (!res.ok) return null;
    const order = (await res.json()) as { source?: string; orderLines: (Parameters<typeof lfCutSourceLine>[0] & { id: string })[] };
    const now = new Map(order.orderLines.map((l) => [l.id, lfCutSourceLine(l, { shop: order.source === "shop" })]));
    const lineNow = (s: AdminWizardSlot): LfCutSourceLine | undefined =>
      s.sourceLine && s.sourceOrderLineId ? now.get(s.sourceOrderLineId) : undefined;
    const started = slots.filter((s) => lineNow(s)?.started && !s.sourceLine!.started);
    if (started.length === 0) return null;
    const names = started.map((s) => slotArtworkName(s) ?? "").filter(Boolean);
    return {
      slots: slots.map((s) => {
        const line = lineNow(s);
        return line ? { ...s, sourceLine: line } : s;
      }),
      files: `${names.slice(0, 3).join(", ")}${names.length > 3 ? "…" : ""}`,
    };
  }

  async function handleSubmit(): Promise<void> {
    // Ref guard: the `submitting` state update is async, so a fast
    // double-click on the submit button can fire two `handleSubmit`
    // calls in the same tick (before React re-renders the disabled
    // button). The ref flips synchronously and short-circuits the
    // second invocation, preventing duplicate orders.
    if (submittingRef.current || stopAtOpenQuantity()) return;
    if (photoRows.toConfirm) {
      setStep("crop");
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    setError("");
    setUnpreparedPhoto(null);
    // A new order uploads anew on every try: a try whose answer got lost may have made an order with those files.
    const uploadPicked = editOrderId ? uploadForEdit : uploadOncePerFile(uploadFile);
    // One file at a time, right before it is sent: fifty ready photos at once are too much for a phone.
    const uploadReadyPaper: PaperRowUpload = async (file, slotId) => {
      const ready = await photoRows.readyFile(slotId);
      return ready ? uploadFile(ready) : uploadPicked(file);
    };
    const uploadPaperRow: PaperRowUpload = (file, slotId) => {
      if (!editOrderId) return uploadReadyPaper(file, slotId);
      // The ready photo is made anew every time: known by the row, its picture and its frame.
      const key = [slotId, pickedFileId(file), photoRows.keyOf(slotId)].join("|");
      const done = paperUploadsRef.current;
      let upload = done.get(key);
      if (!upload) {
        upload = uploadReadyPaper(file, slotId);
        done.set(key, upload);
        upload.catch(() => done.delete(key));
      }
      return upload;
    };
    let navigated = false;
    try {
      const priceField = parseAmountMdl(customer.priceStr) ?? undefined;

      if (editOrderId) {
        const patchAssign = applyMinimalLayoutJsonWhenNewUpload(
          slots,
          assignBySlot,
        );
        // Only rows with a NEW local file get uploaded on save; rows backed by
        // an already-stored file are reused. Track just those for the checklist.
        const uploadSlotIds = slots
          .filter((s) => s.file || (assignBySlot[s.id]?.cardPack && cardPackUploads(assignBySlot[s.id]!.cardPack!).length > 0) || (slotHasZoneFiles(assignBySlot[s.id]) && zoneFilesNeedUpload(assignBySlot[s.id]?.zoneFiles)))
          .map((s) => s.id);
        if (uploadSlotIds.length > 0) {
          setUploadPhase("uploading");
          setUploadStatuses(
            Object.fromEntries(
              uploadSlotIds.map((sid) => [sid, "pending"]),
            ) as Record<string, "pending" | "uploading" | "done" | "error">,
          );
        } else {
          setUploadPhase("creating");
        }
        const formLines = await buildAdminOrderUpdateLines(
          slots,
          patchAssign,
          bcPaperById,
          (slotId, status) =>
            setUploadStatuses((prev) => ({ ...prev, [slotId]: status })),
          uploadPicked,
          giftSetTemplates,
          storedLineTypesRef.current,
          setBoxLineIdsRef.current,
          onBulkProgress,
          shopEdit ? { rowTotal: shopRowTotalOrNull } : undefined,
          uploadPaperRow,
          touchedSlotIds,
        );
        const lines = currentFileIdsRef.current
          ? restoreGoneFiles(formLines, loadedFilesRef.current, currentFileIdsRef.current)
          : formLines;
        setUploadPhase("creating");
        const trimmedPrice = customer.priceStr.trim();
        const patchBody: Record<string, unknown> = {
          phone: customer.phone,
          clientName: customer.clientName.trim() || undefined,
          clientId: customer.selectedClient?.id ?? null,
          notes: customer.notes.trim() || null,
          baseLineIds: editBaseLineIdsRef.current,
          baseVersion: editVersionRef.current,
          lines,
        };
        if (trimmedPrice === "") {
          patchBody.price = null;
        } else {
          const pv = parseAmountMdl(trimmedPrice);
          if (pv !== null) {
            patchBody.price = pv;
            // Typed by the staff (not loaded, not the line sum): the server keeps it
            // even when a dealer line is left without a price.
            patchBody.priceTyped = customer.priceStr !== customer.autoPriceStr;
          }
        }
        if (dealerMode) {
          await putDealerOrderEdit(editOrderId, lines, customer.notes, false, dealerUrgentForSubmit(), editBaseLineIdsRef.current, editVersionRef.current);
          router.push(backHref);
          router.refresh();
          navigated = true;
          return;
        }
        const res = await fetch(`/api/admin/orders/${editOrderId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patchBody),
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as {
            error?: string;
            code?: string;
            detail?: string;
          };
          if (body.code === ORDER_MERGED_CODE) throw new Error(ORDER_MERGED_CODE);
          const changed = orderChangedSaveError(body);
          if (changed) throw changed;
          const artwork = artworkProblemOf(body);
          if (artwork) throw new ArtworkSizeError(artwork);
          if (body.detail || body.error) {
            console.error(
              "[PATCH /api/admin/orders/:id] %s — %s",
              body.error ?? `HTTP ${res.status}`,
              body.detail ?? "(no detail)",
            );
          }
          throw new Error(body.error ?? "Failed to update order");
        }
        router.push(backHref);
        router.refresh();
        navigated = true;
        return;
      }

      setUploadPhase("uploading");
      setUploadStatuses(
        // A «Другое изделие» row without a file uploads nothing: not counted.
        Object.fromEntries(slots.filter((s) => slotHasArtwork(s) || isEmptyArtworkRow(s)).map((s) => [s.id, "pending"])) as Record<
          string,
          "pending" | "uploading" | "done" | "error"
        >,
      );

      const staffForm = {
        phone: customer.phone,
        clientName: customer.clientName.trim() || undefined,
        clientId: customer.selectedClient?.id,
        notes: customer.notes.trim() || undefined,
        price: priceField,
        fromInvoiceLineItemId: fromInvoiceLineItemId ?? undefined,
        // Dealer client: «Срочно» as in the cabinet (the server adds the dealer's fee).
        ...(staffUrgencyOfferFeeMdl != null && dealerUrgent ? { urgent: true } : {}),
      };
      const submitId: string = await contentSubmitId(
        dealerMode ? { notes: customer.notes.trim(), urgent: dealerUrgentForSubmit() === true } : staffForm,
      );
      const lines: AdminOrderLineInput[] = await buildCreateLines(
        uploadPicked,
        (slotId, status) => setUploadStatuses((prev) => ({ ...prev, [slotId]: status })),
        onBulkProgress,
        uploadPaperRow,
      );

      setUploadPhase("creating");
      if (dealerMode) {
        const created = await postDealerOrder(lines, customer.notes, false, dealerUrgentForSubmit(), submitId);
        submitIds.clear();
        router.push(created.id ? `/cabinet/orders/${created.id}` : backHref);
        router.refresh();
        navigated = true;
        return;
      }
      await createAdminOrder({ ...staffForm, submitId, lines });
      submitIds.clear();

      router.push(backHref);
      router.refresh();
      navigated = true;
    } catch (err) {
      if (err instanceof OrderChangedSaveError) {
        // Asked in a dialog; closed without an answer, the form is as it was and the next save asks again.
        setOrderChanged(err.body);
        return;
      }
      if (editOrderId && err instanceof Error && err.message === LF_CUT_LINES_STARTED_CODE) {
        const refreshed = await refreshStartedLines(editOrderId).catch(() => null);
        if (refreshed) {
          setSlots(refreshed.slots);
          setFailedRows({ slots: refreshed.slots, assign: assignBySlot });
          setError(t.admin.newOrderPage.lfContourCut.linesStarted(refreshed.files));
          // The rows and the price are there to check (and a dealer gets a new quote on the way back).
          showErrorRef.current = true;
          setStep("files");
          return;
        }
      }
      setFailedRows({ slots, assign: assignBySlot });
      if (err instanceof PhotoPrepareError) setUnpreparedPhoto(err.rowId);
      setError(
        (err instanceof PhotoPrepareError ? t.photoCrop.staff.failed(err.fileName) : null) ??
        orderSendText(orderSendFailure(err), t.orderSend, !dealerMode) ??
        artworkErrorText(err, t.fileMeta, locale) ??
        (err instanceof Error && err.message === "artwork_larger_than_ordered"
          ? t.fileMeta.check.blocked
          : err instanceof Error && err.message === ORDER_MERGED_CODE
            ? t.orderMerge.editStale
          : err instanceof Error && err.message === DEALER_ORDER_LOCKED_CODE
            ? t.dealerOrder.lockedNow
            : err instanceof Error && err.message === "urgency_unavailable"
              ? t.dealerUrgency.unavailableError
            : formatLfAdminOrderSaveError(err, t.admin.newOrderPage, t.dtf.errors, t.uv.errors, t.sublimation.errors)),
      );
      // Surface which file failed: flip any still-uploading entry to "error".
      setUploadStatuses((prev) => {
        const next = { ...prev };
        for (const key of Object.keys(next)) {
          if (next[key] === "uploading") next[key] = "error";
        }
        return next;
      });
    } finally {
      submittingRef.current = false;
      // Keep the spinner up while the new RSC payload streams in;
      // resetting `submitting` here would briefly re-enable the
      // submit button mid-navigation and let a quick second click
      // fire a duplicate order.
      if (!navigated) {
        setSubmitting(false);
        setUploadPhase("idle");
      }
    }
  }

  /**
   * «Save my version»: over the order as the refusal showed it, so one more
   * change in between asks again. The other checks of the save stay as they are.
   */
  function saveOverChanges(): void {
    if (!orderChanged?.version) return;
    editVersionRef.current = orderChanged.version;
    currentFileIdsRef.current = new Set(orderChanged.fileIds ?? []);
    setOrderChanged(null);
    void handleSubmit();
  }

  /** The photo whose file could not be made goes as it was picked, and the order is sent again. */
  function sendUnpreparedAsIs(): void {
    if (!unpreparedPhoto) return;
    photoRows.sendAsPicked(unpreparedPhoto);
    void handleSubmit();
  }

  const [linkInput, setLinkInput] = useState("");

  /** Stored keys the rows already reuse (front and reverse): «уже в заказе» in the picker. */
  const libraryKeysInOrder = useMemo(() => {
    const keys = new Set<string>();
    for (const s of slots) {
      if (s.reuse && !s.file) keys.add(s.reuse.fileUrl);
      const back = assignBySlot[s.id]?.bcBackReuse;
      if (back && assignBySlot[s.id]?.bcSides === "two") keys.add(back.fileUrl);
      if (slotHasZoneFiles(assignBySlot[s.id])) {
        for (const zf of Object.values(assignBySlot[s.id]?.zoneFiles ?? {})) {
          if (zf.reuse && !zf.file) keys.add(zf.reuse.fileUrl);
        }
      }
    }
    return keys;
  }, [slots, assignBySlot]);

  /**
   * «Из библиотеки»: the picked item becomes the row's file (its stored key is
   * reused, nothing is uploaded). `"new"` → first empty row, else a new row on top.
   */
  function pickFromLibrary(item: LibraryItem): void {
    const reuse = reuseFromLibraryItem(item);
    const target = libraryPickFor;
    setLibraryPickFor(null);
    setSlots((prev) => {
      if (target && target !== "new" && prev.some((s) => s.id === target)) {
        return prev.map((s) => (s.id === target ? { ...s, reuse, missingFileName: undefined } : s));
      }
      const emptyIdx = prev.findIndex(isEmptyArtworkRow);
      if (emptyIdx !== -1) {
        return prev.map((s, i) => (i === emptyIdx ? { ...s, reuse, missingFileName: undefined } : s));
      }
      if (prev.length >= MAX_WIZARD_SLOTS) return prev;
      return [{ id: newSlotId(), reuse, sourceOrderLineId: null }, ...prev];
    });
  }

  /** Pasted link → its own row (into the first empty row, else a new one on top). */
  function addLinkSlot(): void {
    const url = linkInput.trim();
    if (!url) return;
    setSlots((prev) => {
      const emptyIdx = prev.findIndex(isEmptyArtworkRow);
      if (emptyIdx !== -1) {
        return prev.map((s, i) => (i === emptyIdx ? { ...s, linkUrl: url } : s));
      }
      if (prev.length >= MAX_WIZARD_SLOTS) return prev;
      return [{ id: newSlotId(), linkUrl: url, sourceOrderLineId: null }, ...prev];
    });
    setLinkInput("");
  }

  /** Sticker «Пакет файлов»: one file's copies typed in the row's table. */
  function setPooledCopies(slotId: string, index: number, copies: number): void {
    markSlotTouched(slotId);
    setSlots((prev) =>
      prev.map((x) => {
        if (x.id !== slotId) return x;
        const next = withPooledCopies(slotBulkCount(x), slotBulkCopies(x), x.bulkCopiesGuessed, index, copies);
        return { ...x, bulkCopies: next.copies, bulkCopiesGuessed: next.guessed };
      }),
    );
  }

  /** Sticker «Пакет файлов» «листов»: one file's whole sheets typed in the row's table. */
  function setPooledSheets(slotId: string, index: number, sheets: number): void {
    markSlotTouched(slotId);
    setSlots((prev) =>
      prev.map((x) => {
        if (x.id !== slotId) return x;
        const next = withPooledCopies(slotBulkCount(x), slotBulkSheets(x), x.bulkSheetsGuessed, index, sheets);
        return { ...x, bulkSheets: next.copies, bulkSheetsGuessed: next.guessed };
      }),
    );
  }

  /**
   * Sticker «Пакет файлов»: «Количество: штук / листов». To «листов» each file
   * gets the whole sheets its pieces take (rounded up); back to «штук» it keeps
   * the pieces its sheets hold — the run stays what it was.
   */
  function setPooledPackBySheets(slotId: string, bySheets: boolean): void {
    const a = assignBySlot[slotId];
    const slot = slots.find((x) => x.id === slotId);
    if (!a?.sticker || !slot || (a.sticker.packBySheets === true) === bySheets) return;
    markSlotTouched(slotId);
    const perSheet = stickerPackPerSheetOf(slot, a.sticker);
    const sticker: StickerDraft = { ...a.sticker, packBySheets: bySheets || undefined };
    if (bySheets) {
      const sheets = slotBulkCopies(slot).map((c, i) => Math.max(1, stickerSheetsFromCopies(c, perSheet(i))));
      setSlots((prev) => prev.map((x) => (x.id !== slotId ? x : { ...x, bulkSheets: sheets, bulkSheetsGuessed: x.bulkCopiesGuessed })));
    } else {
      const copies = pooledCopiesFromSheets(slotBulkSheets(slot), perSheet);
      setSlots((prev) => prev.map((x) => (x.id !== slotId ? x : { ...x, bulkCopies: copies, bulkCopiesGuessed: x.bulkSheetsGuessed })));
    }
    setAssignBySlot((prev) => (prev[slotId] ? { ...prev, [slotId]: { ...prev[slotId]!, sticker } } : prev));
  }

  /** Sticker «Пакет файлов»: one file's own size typed in the row's table (the row size → follows the row). */
  function setPooledSize(slotId: string, index: number, size: PooledSize | null): void {
    markSlotTouched(slotId);
    const a = assignBySlot[slotId];
    const row = a?.sticker ? stickerDraftSizeMm(a.sticker) : null;
    const slot = slots.find((x) => x.id === slotId);
    if (!slot) return;
    const next = withPooledSize(slotBulkCount(slot), slot.bulkSizes, index, size, row);
    // Every file now has the same own size: that is the row size (one size, no «разные размеры»).
    const first = next[0];
    if (a?.sticker && first && next.every((z) => z != null && samePooledSize(z, first))) {
      const fmt = (mm: number) => String(Math.round(mm * 10) / 10);
      const sticker = { ...a.sticker, widthStr: fmt(first.widthMm), heightStr: fmt(first.heightMm) };
      setAssignBySlot((prev) => (prev[slotId] ? { ...prev, [slotId]: { ...prev[slotId]!, sticker } } : prev));
      setSlots((prev) => prev.map((x) => (x.id !== slotId ? x : { ...x, bulkSizes: undefined })));
      return;
    }
    setSlots((prev) => prev.map((x) => (x.id !== slotId ? x : { ...x, bulkSizes: next })));
  }

  /** Sticker «Пакет файлов»: every file takes the row size («Всем один размер»). */
  function setPooledSizesToRow(slotId: string): void {
    markSlotTouched(slotId);
    setSlots((prev) => prev.map((x) => (x.id !== slotId ? x : { ...x, bulkSizes: undefined })));
  }

  /** What the sticker table of a pooled row shows (memoised per slot object, so the analysis does not restart). */
  function pooledStickerRowFiles(s: AdminWizardSlot): StickerPooledRowFiles {
    const cached = pooledRowCache.current.get(s);
    if (cached) return cached;
    const paths: string[] =
      s.bulkPaths ?? s.bulkFiles?.map((f) => f.name) ?? slotBulkNames(s);
    const value: StickerPooledRowFiles = {
      names: paths.map(pooledPathTail),
      paths,
      files: Array.from({ length: slotBulkCount(s) }, (_, i) => s.bulkFiles?.[i] ?? null),
      copies: slotBulkCopies(s),
      guessed: Array.from({ length: slotBulkCount(s) }, (_, i) => s.bulkCopiesGuessed?.[i] === true),
      sheets: slotBulkSheets(s),
      sheetsGuessed: Array.from({ length: slotBulkCount(s) }, (_, i) => s.bulkSheetsGuessed?.[i] === true),
      sizeFromNames: pooledSizeFromPaths(paths),
      sizes: slotBulkSizes(s),
      onCopiesChange: (index, copies) => setPooledCopies(s.id, index, copies),
      onSheetsChange: (index, sheets) => setPooledSheets(s.id, index, sheets),
      onBySheetsChange: (bySheets) => setPooledPackBySheets(s.id, bySheets),
      onSizeChange: (index, size) => setPooledSize(s.id, index, size),
      onAllToRowSize: () => setPooledSizesToRow(s.id),
    };
    pooledRowCache.current.set(s, value);
    return value;
  }

  /** «Резка» · «Авто» found in the artwork: stored on the draft only when it changes (not a user edit). */
  function applyStickerAutoCut(slotId: string, resolved: StickerCutMode, parts: number): void {
    setAssignBySlot((prev) => {
      const a = prev[slotId];
      if (!a?.sticker || (a.sticker.cutModeResolved === resolved && a.sticker.cutModeParts === parts)) return prev;
      return { ...prev, [slotId]: { ...a, sticker: { ...a.sticker, cutModeResolved: resolved, cutModeParts: parts } } };
    });
  }

  /**
   * «Пакет файлов»: the picked artworks (a .zip / .7z unpacked) become ONE row.
   * Large format: quantity = number of files, one print each; vinyl ORACAL
   * MATT is preselected when the catalog has it. Stickers: one pooled
   * «Наклейки на листе» line, each file with the copies its name / folder
   * states (else 1, highlighted to check). The row is on top.
   */
  async function onBulkFilesPick(list: FileList | File[], kind: "lf" | "sticker" = "lf"): Promise<void> {
    const picked: File[] = Array.from(list);
    if (picked.length === 0) return;
    if (slots.length >= MAX_WIZARD_SLOTS) {
      setBulkPickState({ busy: false, error: t.admin.newOrderPage.fileUploadHint(MAX_WIZARD_SLOTS) });
      return;
    }
    setBulkPickState({ busy: true, error: "" });
    const res = await expandLfBulkSelection(picked, { extraImages: kind === "sticker" });
    if (!res.ok) {
      setBulkPickState({ busy: false, error: lfBulkErrorText(res.code, t.admin.newOrderPage.lfBulk) });
      return;
    }
    setBulkPickState({
      busy: false,
      error: kind === "sticker" && res.skipped > 0 ? t.admin.stickerSheet.pooledSkipped(res.skipped) : "",
    });
    const { copies: bulkCopies, guessed: bulkCopiesGuessed } = pooledCopiesFromPaths(res.paths);
    // Stickers bought by the sheet («5 foi A4»): the pack is counted «листов», on the sheet the names state.
    const namedSheets = kind === "sticker" ? pooledSheetsFromPaths(res.paths) : null;
    const bySheets = namedSheets?.any === true;
    // Stickers: each file's size from its name / folder («10x9cm»); the most common one is the row size.
    const named = kind === "sticker" ? pooledSizesFromPaths(res.paths) : null;
    const fmtMm = (mm: number) => String(Math.round(mm * 10) / 10);
    const namedSticker: Partial<StickerDraft> =
      named?.rowSize != null
        ? {
            // A size that is not square (any file's) is not a circle.
            shape: [named.rowSize, ...named.sizes].some((z) => z != null && Math.abs(z.widthMm - z.heightMm) > 0.05) ? "rect" : "circle",
            widthStr: fmtMm(named.rowSize.widthMm),
            heightStr: fmtMm(named.rowSize.heightMm),
          }
        : {};
    // Into the first empty row (as normal picks), else a new row on top.
    const emptyRow = slots.find((s) => isEmptyArtworkRow(s) && !s.missingFileName && s.sourceOrderLineId == null);
    const sid: string = emptyRow?.id ?? newSlotId();
    const base: SlotAssign = defaultAssign(
      mugProductItems,
      notebookProductItems,
      penProductItems,
      lfMaterialItems[0]?.id ?? null,
      customer.customerType,
      bcDefaultSheetPaperId,
    );
    const matte = lfMaterialOptions.find((o) => o.value === "family:ORACAL MATT");
    const assign: SlotAssign =
      kind === "sticker"
        ? withStickerDraft(
            {
              ...base,
              productType: "sticker_sheet",
              paperPrint: null,
              copiesStr: String(bulkCopies.reduce((sum, c) => sum + c, 0)),
              sticker: {
                ...defaultStickerDraft(),
                ...namedSticker,
                pooled: true,
                ...(bySheets ? { packBySheets: true, ...(namedSheets?.format ? { format: namedSheets.format } : {}) } : {}),
              },
            },
            stickerPaperId,
            bcDefaultSheetPaperId,
          )
        : {
            ...base,
            productType: "large_format_print",
            paperPrint: null,
            copiesStr: String(res.files.length),
            ...(matte ? { lfSelectionValue: matte.value, lfMaterialId: matte.materialId } : {}),
          };
    setAssignBySlot((prev) => ({ ...prev, [sid]: assign }));
    if (kind === "sticker") markSlotTyped(sid);
    else markSlotTouched(sid);
    const bulkRow: AdminWizardSlot = {
      id: sid,
      file: res.files[0],
      bulkFiles: res.files,
      bulkPaths: res.paths,
      bulkCopies,
      bulkCopiesGuessed,
      ...(bySheets && namedSheets ? { bulkSheets: namedSheets.sheets, bulkSheetsGuessed: namedSheets.guessed } : {}),
      ...(named && named.sizes.some((z) => z != null) ? { bulkSizes: named.sizes } : {}),
      sourceOrderLineId: null,
    };
    setSlots((prev) =>
      prev.some((s) => s.id === sid)
        ? prev.map((s) => (s.id === sid ? bulkRow : s))
        : prev.length >= MAX_WIZARD_SLOTS
          ? prev
          : [bulkRow, ...prev],
    );
  }

  /** «Пакет файлов» of cards read from the names → the row's settings (its other fields stay). */
  function cardPackAssign(base: SlotAssign, read: CardPackRead, assembly: PostcardPackAssembly | null = null): SlotAssign {
    const settings = cardPackRowSettings(read);
    const paperId = sheetPaperForHint(bcPaperItems, read.names.gsm ?? undefined, read.paperText);
    return withCardPackRun({
      ...base,
      productType: "postcard",
      paperPrint: null,
      linePriceStr: "",
      bcStored: null,
      designId: null,
      sticker: null,
      postcard: { ...defaultPostcardDraft(), purpose: assembly ? "other" : settings.purpose, creaseLines: settings.creaseLines },
      bcPresetId: settings.presetId,
      bcTrimWidthStr: settings.trimWidthStr,
      bcTrimHeightStr: settings.trimHeightStr,
      bcSheetPaperId: paperId ?? defaultSheetPaperId("postcard", bcPaperItems),
      bcBackFile: null,
      bcBackExistingFile: null,
      bcBackReuse: null,
      cardPack: assembly ? setCardPackAssembly(read.draft, assembly) : read.draft,
    });
  }

  function cardPackErrorText(e: CardPackReadError): string {
    if ("files" in e) return t.postcardPack.pdfErrors[e.code](e.files.join(", "));
    return lfBulkErrorText(e.code, t.admin.newOrderPage.lfBulk);
  }

  /**
   * «Пакет файлов (карточки и листы)»: the pick becomes one row — one for each
   * size of an archive that holds several — on top or in the first empty one.
   */
  async function onCardPackPick(picked: File[]): Promise<void> {
    if (picked.length === 0) return;
    if (slots.length >= MAX_WIZARD_SLOTS) {
      setBulkPickState({ busy: false, error: t.admin.newOrderPage.fileUploadHint(MAX_WIZARD_SLOTS) });
      return;
    }
    setBulkPickState({ busy: true, error: "" });
    const read = await readCardPack(picked);
    if (!read.ok) {
      setBulkPickState({ busy: false, error: cardPackErrorText(read) });
      return;
    }
    const emptyRow = slots.find((s) => isEmptyArtworkRow(s) && !s.missingFileName && s.sourceOrderLineId == null);
    const reads = [read, ...read.others];
    const free = MAX_WIZARD_SLOTS - slots.length + (emptyRow ? 1 : 0);
    if (reads.length > free) {
      setBulkPickState({ busy: false, error: t.postcardPack.splitNoRoom(reads.length, free) });
      return;
    }
    setBulkPickState({ busy: false, error: read.skipped > 0 ? t.postcardPack.skipped(read.skipped) : "" });
    const emptyId = emptyRow?.id ?? null;
    const base: SlotAssign = defaultAssign(
      mugProductItems,
      notebookProductItems,
      penProductItems,
      lfMaterialItems[0]?.id ?? null,
      customer.customerType,
      bcDefaultSheetPaperId,
    );
    const rows = reads.map(
      (r, i): AdminWizardSlot => ({ id: (i === 0 ? emptyId : null) ?? newSlotId(), cardPackName: r.title || t.postcardPack.rowName, sourceOrderLineId: null }),
    );
    setAssignBySlot((prev) => ({ ...prev, ...Object.fromEntries(rows.map((row, i) => [row.id, cardPackAssign(base, reads[i]!)])) }));
    for (const row of rows) markSlotTyped(row.id);
    setSlots((prev) => {
      const replaces = prev.some((s) => s.id === emptyId);
      if (prev.length + rows.length - (replaces ? 1 : 0) > MAX_WIZARD_SLOTS) return prev;
      return replaces ? prev.flatMap((s) => (s.id === emptyId ? rows : [s])) : [...rows, ...prev];
    });
  }

  /**
   * «Открыть как пакет карточек»: the archive or the PDF of an ordinary row
   * (picked, stored or reused) becomes its pack; what its names do not say is
   * read from the order comment. `assembly` = the row is a calendar. An archive
   * of several sizes: the row takes the first one, the others are new rows
   * right after it.
   */
  async function openRowAsPack(slotId: string, assembly: PostcardPackAssembly | null = null): Promise<void> {
    const s = slots.find((x) => x.id === slotId);
    const name = s ? (rowArchiveName(s) ?? rowPdfName(s)) : null;
    if (!s || !name || archiveOpening[slotId]?.busy) return;
    const state = (busy: boolean, error: string) => setArchiveOpening((prev) => ({ ...prev, [slotId]: { busy, error } }));
    state(true, "");
    let file: File;
    try {
      file =
        s.file ??
        (await fetchArchive(s.existingFile ? storedFileDownloadUrl(s.existingFile.id, dealerMode) : resolveR2Key(s.reuse!.fileUrl), name));
    } catch {
      state(false, t.postcardPack.downloadFailed);
      return;
    }
    // The run of a PDF row is its number of calendars / copies; a row starts with 1.
    const typed = rowPdfName(s) ? parseAdminCopiesInput(assignBySlot[slotId]?.copiesStr ?? "") : null;
    const read = await readCardPack([file], { fallback: { notes: customer.notes, copies: typed && typed > 1 ? typed : null } });
    if (!read.ok) {
      state(false, cardPackErrorText(read));
      return;
    }
    const free = MAX_WIZARD_SLOTS - slots.length;
    if (read.others.length > free) {
      state(false, t.postcardPack.splitNoRoom(read.others.length + 1, free + 1));
      return;
    }
    state(false, "");
    const otherRows = read.others.map(
      (r): AdminWizardSlot => ({ id: newSlotId(), cardPackName: r.title || t.postcardPack.rowName, sourceOrderLineId: null }),
    );
    markSlotTouched(slotId);
    for (const id of [slotId, ...otherRows.map((r) => r.id)]) markSlotTyped(id);
    setAssignBySlot((prev) => {
      const own = prev[slotId];
      if (!own) return prev;
      const others = otherRows.map((r, i) => [r.id, cardPackAssign(own, read.others[i]!, assembly)] as const);
      return { ...prev, [slotId]: cardPackAssign(own, read, assembly), ...Object.fromEntries(others) };
    });
    setSlots((prev) => {
      const sourceOrderLineId = packRowLineId(prev, slotId);
      return prev.flatMap((x) =>
        x.id === slotId ? [{ id: x.id, sourceOrderLineId, cardPackName: read.title || t.postcardPack.rowName }, ...otherRows] : [x],
      );
    });
  }

  function onFilesPick(list: FileList | File[]): void {
    const arr = Array.from(list).slice(0, MAX_WIZARD_SLOTS);
    setSlots((prev) => {
      const merged = [...prev];
      const newRows: AdminWizardSlot[] = [];
      for (const f of arr) {
        const emptyIdx = merged.findIndex(isEmptyArtworkRow);
        if (emptyIdx !== -1) {
          merged[emptyIdx] = {
            ...merged[emptyIdx]!,
            file: f,
          };
        } else {
          if (merged.length + newRows.length >= MAX_WIZARD_SLOTS) break;
          newRows.push({
            id: newSlotId(),
            file: f,
            sourceOrderLineId: null,
          });
        }
      }
      return [...newRows, ...merged];
    });
  }

  /** Selected rows a bulk stock item / client service goes to (set rows keep their type). */
  function bulkTargetIds(): string[] {
    return bulkPickTargetIds(
      slots.map((x) => x.id),
      selectedSlots,
      assignBySlot,
    );
  }

  /**
   * Stock item / client service picked in «Тип для выбранных»: it becomes what
   * «Применить» applies and goes to the selected rows right away. Each row is
   * updated through functional state updates, so many rows in one go are safe.
   */
  function applyBulkPick(pick: BulkMenuPick): void {
    setBulkPick(pick);
    for (const id of bulkTargetIds()) {
      if (pick.kind === "stock") pickSlotStockItem(id, pick.entryId);
      else pickSlotClientService(id, pick.service);
    }
  }

  /** Ticked rows «Размер для выбранных» goes to: plain printing on paper (a magnet's size is its product). */
  function bulkSizeTargetIds(): string[] {
    return bulkTargetIds().filter((id) => {
      const a = assignBySlot[id];
      return a?.productType === "paper_print" && a.paperPrint != null && !a.paperPrint.magnet && !untypedSlotIds.has(id);
    });
  }

  /** The same as typing the size in each of the rows; a row that has it already stays untouched. */
  function applyBulkSize(size: PaperSizeFields): void {
    for (const id of bulkSizeTargetIds()) {
      const pp = assignBySlot[id]!.paperPrint!;
      const next: SlotPaperPrint = withPhotoColor(pp, { ...pp, ...(size.paperType === "other" ? size : { paperType: size.paperType }) });
      if (resolvedPaperStorageValue(next) !== resolvedPaperStorageValue(pp)) updateSlot(id, { paperPrint: next });
    }
  }

  /** «Применить»: the stock item / client service last picked in the bulk menu, else the product type. */
  function applyBulkSelection(): void {
    if (bulkPick) applyBulkPick(bulkPick);
    else applyBulkProduct();
  }

  /** «Тип для выбранных» in menu terms (selected tile + what the trigger shows). */
  function bulkMenuState(): RowMenuState {
    if (bulkPick?.kind === "stock") {
      const entry = stockEntries.find((e) => e.id === bulkPick.entryId);
      if (entry) return { kind: "stock", entry, method: entry.methods[0]! };
    }
    if (bulkPick?.kind === "client") {
      const method = clientServiceTiles.find((c) => (c.id ?? c.type) === bulkPick.service)?.type;
      if (method === "uv_print" || method === "sublimation_print" || method === "dtf_apparel") {
        return { kind: "client", method, service: bulkPick.service === method ? undefined : bulkPick.service };
      }
    }
    return { kind: "other" };
  }

  function applyBulkProduct(): void {
    if (selectedSlots.size === 0) return;
    for (const id of selectedSlots) markSlotTyped(id);
    setAssignBySlot((prev) => {
      const next = { ...prev };
      for (const id of selectedSlots) {
        const cur =
          next[id] ?? defaultAssign(
          mugProductItems,
          notebookProductItems,
          penProductItems,
          lfMaterialItems[0]?.id ?? null,
          customer.customerType,
          bcDefaultSheetPaperId,
        );
        // «Другое изделие»: an empty name comes from the row's file (also on rows that already have the type).
        if (bulkProduct === CUSTOM_ITEM_PRODUCT_TYPE && cur.productType === CUSTOM_ITEM_PRODUCT_TYPE) {
          next[id] = { ...cur, customItem: prefillCustomItem(cur.customItem, slotItemFileName(slots.find((x) => x.id === id))) };
          continue;
        }
        // A pen / notebook / mug row already is «UV-печать» / «Сублимация».
        const magnetToPaper = bulkProduct === "paper_print" && cur.paperPrint?.magnet != null;
        if (next[id] && adminProductMenuValue(cur.productType) === bulkProduct && !magnetToPaper) continue;
        // Rows of a «Набор» keep their type (change the set instead); so does a pack of the studio.
        if (cur.giftSet || cur.cardPackLocked) continue;
        const carried = bulkProduct === cur.productType ? null : carriedQuantity(cur.copiesStr, openNamedQuantity(id, cur));
        const slot = slots.find((x) => x.id === id);
        const storedSheetLine = isSheetProductType(cur.productType) && slot?.sourceOrderLineId != null;
        const typeDefaultPaperId = defaultSheetPaperId(bulkProduct, bcPaperItems);
        const switched: SlotAssign = withPostcardDraft(withStickerDraft(
          withSheetProductPreset({
            ...cur,
            productType: bulkProduct,
            ...(isSheetProductType(bulkProduct) && bulkProduct !== cur.productType && !storedSheetLine
              ? {
                  bcSheetPaperId: sheetPaperAfterTypeChange(
                    { productType: cur.productType, paperId: cur.bcSheetPaperId },
                    bulkProduct,
                    bcPaperItems,
                  ),
                }
              : {}),
            copiesStr: carried != null ? String(carried) : cur.copiesStr,
            linePriceStr:
              bulkProduct === cur.productType && !magnetToPaper ? cur.linePriceStr : "",
            paperPrint:
              bulkProduct === "paper_print"
                ? magnetToPaper
                  ? defaultPaperPrint()
                  : (cur.paperPrint ?? defaultPaperPrint())
                : null,
            ...(bulkProduct === CUSTOM_ITEM_PRODUCT_TYPE
              ? { customItem: prefillCustomItem(cur.customItem, slotItemFileName(slots.find((x) => x.id === id))) }
              : {}),
          }),
          stickerPaperId,
          typeDefaultPaperId,
        ), a3OnlyPaperIds, typeDefaultPaperId);
        const converted: SlotAssign = convertPickedDesignerItem(
          next[id],
          withCarriedDraftQuantity(
            withSublimationDraft(
              withUvDraft(
                withDtfDraft(
                  isSheetProductType(bulkProduct)
                    ? bcWithWholeSheetQuantity(switched, bcPaperById, "refit")
                    : switched,
                  dtfCatalog,
                ),
                uvCatalog,
              ),
              sublimationCatalog,
            ),
            carried,
          ),
          designerCatalogs,
        );
        // A bare print method («DTF-печать», «UV-печать», «Сублимация») means the
        // client's own item, as «Печать на изделии клиента» in the line menu — not
        // the first stock item (T-shirts).
        next[id] =
          converted.productType === "dtf_apparel" && converted.dtf
            ? { ...converted, dtf: withDtfGarment(converted.dtf, dtfCatalog, "client", null) }
            : converted.productType === "uv_print" && converted.uv
              ? { ...converted, uv: withUvItem(converted.uv, uvCatalog, "client", null) }
              : converted.productType === "sublimation_print" && converted.sublimation
                ? {
                    ...converted,
                    sublimation: withSublimationSource(converted.sublimation, sublimationCatalog, "client"),
                  }
                : converted;
      }
      return next;
    });
  }

  const stepLabels = [
    t.admin.newOrderPage.stepOrderBuilderLabel,
    ...(stepOrder.includes("crop") ? [t.photoCrop.title] : []),
    t.admin.newOrderPage.stepConfirmLabel,
  ];

  function lineSummaries(): ConfirmLine[] {
    const rows = lineSummaryRows();
    // «Резка по контуру»: rows of one merged line together, under one header.
    const cutGroups = wizardLfCutMergeGroups(slots, assignBySlot);
    if (cutGroups.size === 0) return rows;
    const byId = new Map(rows.map((r) => [r.id, r]));
    const out: ConfirmLine[] = [];
    const done = new Set<string>();
    for (const r of rows) {
      if (done.has(r.id)) continue;
      const ids = cutGroups.get(r.id);
      if (!ids) {
        out.push(r);
        continue;
      }
      const label = t.admin.newOrderPage.lfContourCut.mergedHead(
        slots.reduce((sum, x) => sum + (ids.includes(x.id) ? slotFileCount(x) : 0), 0),
        lfCutGroupQuantity(ids, assignBySlot),
        null,
      );
      ids.forEach((id, k) => {
        const m = byId.get(id);
        done.add(id);
        if (m) out.push({ ...m, cutGroup: { first: k === 0, label } });
      });
    }
    return out;
  }

  /** Step 2: what a «Пакет файлов» only took from the names and nobody has confirmed. */
  function unconfirmedPacks() {
    return slots.map((s) => {
      const cards = assignBySlot[s.id]?.cardPack?.cards ?? [];
      const copies = cards.filter((c) => c.copiesGuessed).length;
      const backs = cards.filter((c) => c.backGuessed).length;
      return copies + backs > 0 ? (
        <p
          key={s.id}
          data-testid="card-pack-unconfirmed"
          className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
        >
          <span className="font-medium">{slotArtworkName(s)}</span>: {t.postcardPack.unconfirmed(copies, backs)}
        </p>
      ) : null;
    });
  }

  function lineSummaryRows(): ConfirmLine[] {
    const seenSetGroups = new Set<string>();
    return slots.flatMap((s): ConfirmLine[] => {
      const a = assignBySlot[s.id];
      const gs = a?.giftSet ?? null;
      const setTemplate = gs ? giftSetTemplates.find((x) => x.id === gs.templateId) : undefined;
      const setInfo: ConfirmSetInfo | undefined = gs
        ? {
            first: !seenSetGroups.has(gs.groupId),
            label: t.giftSet.badge(setTemplate?.name ?? gs.templateId, gs.quantity),
            role:
              (gs.zoneId ? setTemplate?.zones.find((z) => z.id === gs.zoneId)?.label : undefined) ??
              setTemplate?.components.find((c) => c.role === gs.role)?.label ??
              (gs.role === "ready" ? "" : t.giftSet.roleNames[gs.role]),
            // The box is its own row now (packing note only on the workshop board).
            note: null,
          }
        : undefined;
      if (gs) seenSetGroups.add(gs.groupId);
      let cop = a ? a.copiesStr : "—";
      // Sticker sheets: the run with its unit («5 листов A3+» / «240 шт»).
      if (a?.productType === "sticker_sheet" && a.sticker) {
        const n = Number.parseInt(a.copiesStr, 10);
        if (Number.isInteger(n) && n > 0) {
          cop =
            a.sticker.quantityMode === "sheets"
              ? t.admin.stickerSheet.runSheets(stickerRoundSheets(n, a.sticker.format), a.sticker.format)
              : t.admin.stickerSheet.runPieces(n);
        }
      }
      // Postcards on whole sheets: «7 л. A3+ целиком».
      if (a?.productType === "postcard" && a.postcard?.wholeSheet) {
        const n = Number.parseInt(a.copiesStr, 10);
        if (Number.isInteger(n) && n > 0) cop = t.admin.sheetPrice.sheets(n, a.postcard.format);
      }
      const books = a?.cardPack ? postcardAssemblyFacts(cardPackData(a.cardPack)) : null;
      if (a?.cardPack) cop = t.postcardPack.pieces(cardPackPieces(a.cardPack));
      let product = "—";
      if (a?.productType === "paper_print")
        product = a.paperPrint?.magnet ? `${t.photoMagnet.title} · ${magnetText(a.paperPrint.magnet, t)}` : t.mug.productPaperPrint;
      else if (a?.productType === "mug") {
        // The mug itself (size, colour): the last look before the order must show a wrong pick.
        const mugId = designerRowVariantId(a);
        const mug = mugId ? sublimationCatalog.items.find((i) => i.id === mugId) : undefined;
        product = `${t.sublimation.productType} · ${
          mug
            ? sublimationItemDisplayName({ name: mug.name, names: mug.itemNames, variantLabel: mug.variantLabel }, locale)
            : t.mug.productMug
        }`;
      } else if (a?.productType === "notebook")
        product = [
          // Spiral notebooks (stock card «UV-DTF») are printed on film: «UV-DTF · Блокнот».
          notebookRowUvDtf(a, designerRowVariantId(a), uvCatalog.items)
            ? UV_DTF_METHOD_LABEL
            : t.uv.productType,
          t.notebook.productNotebook,
          notebookRowTwoSided(a) ? t.notebook.backSide.twoSided : null,
        ]
          .filter(Boolean)
          .join(" · ");
      else if (a?.productType === "pen") product = `${t.uv.productType} · ${t.admin.productTypePen}`;
      else if (a?.productType === "large_format_print") {
        // Sheet material: «Широкий формат · 2 листа A1», as on step 1.
        const lfSheet = lfSlotPricing(a, lfById, lfMaterialItems, null, 0);
        product =
          lfSheet?.lf.ok && lfSheet.lf.sheet
            ? `${t.admin.productTypeLargeFormat} · ${lfSheet.lf.sheet.label}`
            : t.admin.productTypeLargeFormat;
        if (a.lfContourCut) product = `${product} · ${lfContourCutLabel(a.lfContourCut, t.admin.newOrderPage.lfContourCut)}`;
        if (a.lfCanvasEdge === "white") product = `${product} · ${t.canvasEdge.whiteBadge}`;
        if (lfSheet && !a.lfExtras?.kit && isLfBannerMaterial(lfAdminPreviewMaterial(a, lfMaterialItems)?.name)) {
          product = `${product} · ${lfFinishingRowText(a, { widthCm: lfSheet.w, heightCm: lfSheet.h }, t.bannerFinishing)}`;
        }
        if (isBulkSlot(s)) cop = String(slotLfPackPieces(s));
      } else if (a?.productType === "business_card")
        product = t.admin.productTypeBusinessCard;
      else if (a?.productType === "flyer") product = t.admin.productTypeFlyer;
      else if (a?.productType === "sticker_sheet") product = t.admin.productTypeStickerSheet;
      else if (a?.productType === "postcard")
        product = [
          t.admin.productTypePostcard,
          books ? t.postcardPackBoard.assembly(books) : a.postcard ? t.admin.postcard.purposes[a.postcard.purpose] : null,
          a.cardPack && !books ? t.postcardPack.designs(a.cardPack.cards.length) : null,
          a.cardPack && !books && postcardPackGroups(a.cardPack.cards).length > 1
            ? t.postcardPack.sets(postcardPackGroups(a.cardPack.cards).length)
            : null,
        ]
          .filter(Boolean)
          .join(" · ");
      else if (a?.productType === "dtf_apparel") product = t.dtf.productType;
      else if (a?.productType === "uv_print")
        product =
          a.uv?.source === "stickers"
            ? t.productPicker.uvDtfStickers
            : [
                a.uv?.technique === "transfer" ? UV_DTF_METHOD_LABEL : t.uv.productType,
                gs ? "" : uvConfirmItemText(a.uv, uvCatalog, locale, t.uv.editor.cm),
              ].filter(Boolean).join(" · ");
      else if (a?.productType === "sublimation_print") product = sublimationConfirm(s, a).product;
      else if (a?.productType === CUSTOM_ITEM_PRODUCT_TYPE) {
        const name = a.customItem?.name.trim();
        product = name ? `${t.pricePending.customTypeLabel} · ${name}` : t.pricePending.customTypeLabel;
      } else if (isStockItemProductType(a?.productType)) product = t.stockGoods.typeLabel;
      const setItem = a ? giftSetRowItem(a) : null;
      const readyZone = gs?.role === "ready" ? readySetZone(gs) : null;
      const row: ConfirmLine = {
        id: s.id,
        name:
          goodsRowName(a) ??
          slotArtworkName(s) ??
          (a?.productType === CUSTOM_ITEM_PRODUCT_TYPE ? "—" : t.admin.newOrderPage.fileNotChosenPlaceholder),
        product:
          gs?.role === "ready" && setTemplate && gs.zoneId
            ? readyZoneLineType(gs.zoneId) === "notebook"
              ? `${t.uv.productType} · ${t.notebook.productNotebook}`
              : readyZoneLineType(gs.zoneId) === "pen"
                ? `${t.uv.productType} · ${t.admin.productTypePen}`
                : t.uv.productType
            : product,
        copies: cop,
        ...(a?.productType === "sublimation_print" && !gs ? { sideFiles: sublimationConfirm(s, a).sideFiles } : {}),
        ...(a && notebookRowTwoSided(a)
          ? {
              sideFiles: NOTEBOOK_SIDES.map((side) => ({
                label: t.notebook.backSide.sides[side],
                name:
                  (side === slotRowZoneId(a, s.existingFile?.paperType ?? null)
                    ? slotArtworkName(s)
                    : zoneFileName(a.zoneFiles?.[side])) ?? null,
              })),
            }
          : {}),
        ...(setInfo
          ? {
              set: {
                ...setInfo,
                ...(setItem
                  ? {
                      item:
                        gs?.role === "ready" && readyZone
                          ? readySetUvDescription(readyZone, setItem.variantLabel ?? null)
                          : `${setItem.itemNames.ru ?? setItem.name}${setItem.variantLabel ? ` · ${setItem.variantLabel}` : ""}`,
                      // A ready set's notebook / pen: the type icon, not the whole-set photo.
                      ...(gs?.role === "ready" && gs.zoneId && (readyZoneLineType(gs.zoneId) === "notebook" || readyZoneLineType(gs.zoneId) === "pen")
                        ? { imageUrl: null, icon: readyZoneLineType(gs.zoneId) as "notebook" | "pen" }
                        : { imageUrl: setItem.imageUrl }),
                      swatch: giftSetSwatchHex(setItem),
                    }
                  : {}),
                // «Термос из набора · чёрный» already names the component.
                ...(gs?.role === "ready" && readyZone && setItem ? { role: "" } : {}),
              },
            }
          : {}),
      };
      // «Набор»: the set's box row after its last item.
      const box = giftSetBoxRowsBySlot.get(s.id);
      if (!box || !setInfo) return [row];
      const ready = box.kind === "ready";
      const variantItem = ready && box.variantId ? uvCatalog.items.find((i) => i.id === box.variantId) : undefined;
      return [
        row,
        {
          id: `box-${box.groupId}`,
          name: ready ? t.giftSet.readyUnitNoFile : t.giftSet.boxNoFile,
          // Shown after the role («Набор с термосом · чёрный» / «Коробка набора · 30×23×8,5»): its SKU / the box item's own name.
          product: ready ? box.boxSku : (bootstrap.giftSetBoxNames?.[box.boxSku] ?? box.boxSku),
          copies: String(box.quantity),
          set: {
            first: false,
            label: setInfo.label,
            role: box.name,
            note: null,
            box: true,
            item: box.boxSku,
            imageUrl: ready ? (variantItem?.imageUrl ?? null) : (bootstrap.giftSetBoxImages?.[box.boxSku] ?? null),
            swatch: variantItem ? giftSetSwatchHex(variantItem) : null,
            icon: ready ? "gift" : "box",
          },
        },
      ];
    });
  }

  if (editOrderId && editNotFound) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-3 px-4 py-16 text-center text-gray-900">
        <h1 className="text-xl font-bold sm:text-2xl">{t.admin.editOrderPage.notFoundTitle}</h1>
        <p className="text-sm text-gray-600">{t.admin.editOrderPage.notFoundText}</p>
        <NavLinkButton
          href={backHref}
          variant="outline"
          size="sm"
          prefetch
          className="mt-2 gap-1"
          leadingIcon={<ChevronLeft className="h-4 w-4" />}
        >
          {t.admin.editOrderPage.backToOrders}
        </NavLinkButton>
      </div>
    );
  }

  return (
    <>
      <AdminConfirmDialog
        open={giftSetRemove !== null}
        title={t.giftSet.removeConfirmTitle(giftSetRemove?.name ?? "")}
        description={t.giftSet.removeConfirm}
        confirmLabel={t.giftSet.remove}
        cancelLabel={t.giftSet.cancel}
        onConfirm={() => {
          if (giftSetRemove) removeSlotIds(giftSetRemove.ids);
          setGiftSetRemove(null);
        }}
        onClose={() => setGiftSetRemove(null)}
      />
      <AdminConfirmDialog
        open={giftSetLeave !== null}
        title={t.giftSet.leaveConfirmTitle(giftSetLeave?.role ?? "mug", giftSetLeave?.run != null)}
        description={t.giftSet.leaveConfirm}
        confirmLabel={giftSetLeave?.run != null ? t.giftSet.leaveChange : t.giftSet.leaveRemove}
        cancelLabel={t.giftSet.cancel}
        onConfirm={() => {
          if (giftSetLeave) {
            dissolveGiftSet(giftSetLeave.slotId, giftSetLeave.run == null);
            giftSetLeave.run?.();
          }
          setGiftSetLeave(null);
        }}
        onClose={() => setGiftSetLeave(null)}
      />
      <OrderChangedDialog
        change={orderChanged}
        onReopen={() => window.location.reload()}
        onSaveAnyway={dealerMode ? undefined : saveOverChanges}
        onClose={() => setOrderChanged(null)}
      />
      <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:py-8 text-gray-900">
      <header className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <NavLinkButton
            href={backHref}
            variant="ghost"
            size="sm"
            prefetch
            className="h-auto gap-1 px-2 py-1 text-sm font-normal text-gray-600"
            leadingIcon={<ChevronLeft className="h-4 w-4" />}
          >
            {t.admin.newOrderPage.cancel}
          </NavLinkButton>
          <h1 className="text-xl font-bold sm:text-2xl">
            {editOrderId ? t.admin.editOrderPage.title : t.admin.newOrderPage.title}
          </h1>
        </div>
      </header>
      {repeatOrderId ? (
        <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="repeat-order-banner">
          {editLoading
            ? t.library.repeatLoading
            : slots.some((sl) => sl.missingFileName && !slotHasArtwork(sl))
              ? t.library.repeatMissing
              : t.library.repeatOk}
        </p>
      ) : null}

      <StepProgress
        current={stepIndex + 1}
        total={totalSteps}
        labels={stepLabels}
        formatLine={t.admin.newOrderPage.stepIndicator}
      />

      <div
        className={cn(
          "mt-4 rounded-2xl bg-white p-4 sm:p-6 shadow-sm border border-gray-200",
          "relative overflow-hidden",
          editPageBlocking && "min-h-[min(50vh,28rem)] sm:min-h-[min(55vh,30rem)]",
        )}
      >
        {step === "files" && (
          <>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              <div className="space-y-3 lg:col-span-3">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">
                {t.admin.newOrderPage.fileUploadTitle}
              </h2>
              <p className="mt-1 text-sm text-gray-500">
                {t.admin.newOrderPage.fileUploadHint(MAX_WIZARD_SLOTS)}
              </p>
              {designsHydrating && (
                <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-amber-800">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {t.admin.designStudio.orderPrefillLoading}
                </p>
              )}
            </div>
            <div
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-5 sm:py-6 transition-colors",
                fileDragActive
                  ? "border-gold bg-amber-50/80"
                  : "border-gray-300 bg-gray-50 hover:bg-gray-100",
              )}
              onDragEnter={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setFileDragActive(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setFileDragActive(false);
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = "copy";
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setFileDragActive(false);
                if (e.dataTransfer.files?.length) {
                  onFilesPick(e.dataTransfer.files);
                }
              }}
            >
              <label className="flex w-full cursor-pointer flex-col items-center justify-center">
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(ev) => {
                    if (ev.target.files?.length) onFilesPick(ev.target.files);
                    ev.target.value = "";
                  }}
                />
                <span className="text-sm font-medium text-gray-700">
                  {t.admin.newOrderPage.fileUploadDrop}
                </span>
                <span className="mt-1 text-xs text-gray-500">
                  {slots.length}/{MAX_WIZARD_SLOTS}
                </span>
              </label>
            </div>
            {!editOrderId && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-center gap-1.5 text-xs text-gray-500">
                  <Link2 className="h-3.5 w-3.5" aria-hidden />
                  <span>{t.upload.orPasteLink}</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="url"
                    inputMode="url"
                    autoComplete="off"
                    value={linkInput}
                    onChange={(e) => setLinkInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addLinkSlot();
                      }
                    }}
                    placeholder={t.upload.linkPlaceholder}
                    className="h-9 min-w-0 flex-1 rounded-md border border-gray-300 px-2.5 text-sm text-gray-900 placeholder:text-gray-400"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-9 shrink-0"
                    disabled={!linkInput.trim() || slots.filter(slotHasArtwork).length >= MAX_WIZARD_SLOTS}
                    onClick={addLinkSlot}
                  >
                    {t.upload.addLink}
                  </Button>
                </div>
              </div>
            )}
            {!dealerMode && (
              <div className="space-y-1" data-testid="lf-bulk-pick">
                <label
                  className={cn(
                    "flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50",
                    (bulkPickState.busy || slots.length >= MAX_WIZARD_SLOTS) && "pointer-events-none opacity-60",
                  )}
                  title={t.admin.newOrderPage.lfBulk.pickTitle}
                >
                  <input
                    type="file"
                    multiple
                    accept={LF_BULK_INPUT_ACCEPT}
                    className="hidden"
                    disabled={bulkPickState.busy || slots.length >= MAX_WIZARD_SLOTS}
                    onChange={(ev) => {
                      const list = ev.target.files ? Array.from(ev.target.files) : [];
                      ev.target.value = "";
                      void onBulkFilesPick(list);
                    }}
                  />
                  {bulkPickState.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  <span>{bulkPickState.busy ? t.admin.newOrderPage.lfBulk.pickBusy : t.admin.newOrderPage.lfBulk.pickButton}</span>
                </label>
                <p className="text-center text-[11px] text-gray-500">{t.admin.newOrderPage.lfBulk.pickHint}</p>
                <label
                  className={cn(
                    "flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50",
                    (bulkPickState.busy || slots.length >= MAX_WIZARD_SLOTS) && "pointer-events-none opacity-60",
                  )}
                  title={t.admin.stickerSheet.pooledPickTitle}
                  data-testid="sticker-bulk-pick"
                >
                  <input
                    type="file"
                    multiple
                    accept={STICKER_BULK_INPUT_ACCEPT}
                    className="hidden"
                    disabled={bulkPickState.busy || slots.length >= MAX_WIZARD_SLOTS}
                    onChange={(ev) => {
                      const list = ev.target.files ? Array.from(ev.target.files) : [];
                      ev.target.value = "";
                      void onBulkFilesPick(list, "sticker");
                    }}
                  />
                  {bulkPickState.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  <span>{bulkPickState.busy ? t.admin.stickerSheet.pooledBusy : t.admin.stickerSheet.pooledPickButton}</span>
                </label>
                <p className="text-center text-[11px] text-gray-500">{t.admin.stickerSheet.pooledPickHint}</p>
                <label
                  className={cn(
                    "flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50",
                    (bulkPickState.busy || slots.length >= MAX_WIZARD_SLOTS) && "pointer-events-none opacity-60",
                  )}
                  title={t.postcardPack.pickTitle}
                  data-testid="card-pack-pick"
                >
                  <input
                    type="file"
                    multiple
                    accept={CARD_PACK_INPUT_ACCEPT}
                    className="hidden"
                    disabled={bulkPickState.busy || slots.length >= MAX_WIZARD_SLOTS}
                    onChange={(ev) => {
                      const list = ev.target.files ? Array.from(ev.target.files) : [];
                      ev.target.value = "";
                      void onCardPackPick(list);
                    }}
                  />
                  {bulkPickState.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                  <span>{bulkPickState.busy ? t.postcardPack.pickBusy : t.postcardPack.pickButton}</span>
                </label>
                <p className="text-center text-[11px] text-gray-500">{t.postcardPack.pickHint}</p>
                {bulkPickState.error ? (
                  <p className="text-center text-xs font-medium text-red-600" role="alert">
                    {bulkPickState.error}
                  </p>
                ) : null}
              </div>
            )}
            {!dealerMode && (
              <div className="flex justify-center">
                <WizardLibraryPickButton
                  label={t.library.addFromLibrary}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50/60 px-3 text-sm font-medium text-amber-800 hover:bg-amber-100"
                  onClick={() => setLibraryPickFor("new")}
                />
              </div>
            )}
            {!dealerMode && stockGoods.length > 0 && (
              <div className="space-y-1">
                <Button
                  type="button"
                  variant="outline"
                  data-testid="stock-goods-add"
                  className="h-9 w-full gap-1.5 border-gray-300 text-sm font-medium text-gray-700"
                  disabled={slots.length >= MAX_WIZARD_SLOTS}
                  onClick={() => setGoodsPicker("new")}
                >
                  <StockGoodsIcon className="h-4 w-4" aria-hidden />
                  {t.stockGoods.typeLabel}
                </Button>
                <p className="text-center text-[11px] text-gray-500">{t.stockGoods.typeHint}</p>
              </div>
            )}
              </div>

              <div className="lg:col-span-9">
                {shopEdit ? (
                  <div
                    data-testid="wizard-shop-order-banner"
                    className="mb-4 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950"
                  >
                    <p className="font-medium">
                      {t.shopOrderEdit.bannerTitle(shopEdit.orderNumber)}
                      {shopEdit.paymentProvider === "on_delivery" ? ` · ${t.shopOrderEdit.payOnDelivery}` : ""}
                    </p>
                    <p className="mt-0.5 text-xs text-sky-900">{t.shopOrderEdit.bannerText}</p>
                  </div>
                ) : null}
                {mixedTierBanner ? (
                  <div className="mb-4 flex items-start justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    <p>
                      {t.admin.newOrderPage.lfMixedTierNormalized(
                        mixedTierBanner === "dealer"
                          ? t.admin.newOrderPage.lfDealer
                          : t.admin.newOrderPage.lfRetail,
                      )}
                    </p>
                    <button
                      type="button"
                      onClick={() => setMixedTierBanner(null)}
                      className="shrink-0 rounded p-0.5 text-amber-800 hover:bg-amber-100"
                      aria-label="Close"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ) : null}
                {dealerMode ? (
                  <label className="block">
                    <span className="text-sm font-medium text-gray-700">
                      {t.cabinet.newOrder.wizardNotesTitle}
                    </span>
                    <textarea
                      className="mt-1.5 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400"
                      rows={3}
                      maxLength={500}
                      placeholder={t.cabinet.newOrder.notesPlaceholder}
                      value={customer.notes}
                      onChange={(e) => setCustomer((prev) => ({ ...prev, notes: e.target.value }))}
                    />
                  </label>
                ) : (
                  <AdminCustomerForm
                    value={customer}
                    onChange={setCustomer}
                    t={t}
                    urgencyFeeMdl={staffUrgencyFeeMdl}
                    partialPrice={partialLineSum}
                    noPriceGuard={staffNoPriceGuard}
                    shopPrice={shopEdit}
                    lineSumApartMdl={lineSumApartMdl}
                    onUseLineSum={takeLineSum}
                  />
                )}
              </div>
            </div>

            {slots.length > 0 && (
              <div className="mt-6 space-y-4 border-t border-gray-100 pt-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 basis-full flex-wrap items-center gap-3 pl-3 sm:basis-auto">
                    <input
                      ref={selectAllCheckboxRef}
                      type="checkbox"
                      className="size-4 shrink-0 accent-gold"
                      checked={
                        slots.length > 0 && selectedSlots.size === slots.length
                      }
                      onChange={() => {
                        if (selectedSlots.size === slots.length) {
                          setSelectedSlots(new Set());
                        } else {
                          setSelectedSlots(new Set(slots.map((s) => s.id)));
                        }
                      }}
                      aria-label={t.admin.newOrderPage.bulkSelectAll}
                    />
                    <span className="shrink-0 whitespace-nowrap text-xs leading-none text-gray-500">
                      {t.admin.newOrderPage.bulkSetProduct}
                    </span>
                    {(() => {
                      const bulkState: RowMenuState = bulkMenuState();
                      return (
                        <ProductTypeMenu
                          className="min-w-[10rem] max-w-md flex-1 sm:min-w-[11rem]"
                          value={bulkProduct}
                          options={ADMIN_LINE_PRODUCT_TYPES}
                          onChange={(v) => {
                            setBulkProduct(v);
                            setBulkPick(null);
                          }}
                          buttonClassName="text-sm"
                          stockCategories={stockMenuTiles}
                          stockGroupLabel={t.productPicker.stockGroup}
                          selectedStockCategory={bulkState.kind === "stock" ? bulkState.entry.categoryCode : null}
                          onPickStockCategory={(code) => setStockPicker({ slotId: null, category: code })}
                          clientServices={clientServiceTiles}
                          clientGroupLabel={t.productPicker.clientGroup}
                          selectedClientService={
                            bulkState.kind === "client" ? (bulkState.service ?? bulkState.method) : null
                          }
                          onPickClientService={(service) => applyBulkPick({ kind: "client", service })}
                          photoMagnetEntry={{
                            selected: bulkPick?.kind === "client" && bulkPick.service === PHOTO_MAGNET_SERVICE,
                            onPick: () => applyBulkPick({ kind: "client", service: PHOTO_MAGNET_SERVICE }),
                          }}
                          current={
                            bulkPick?.kind === "client" && bulkPick.service === PHOTO_MAGNET_SERVICE
                              ? { title: t.photoMagnet.title, icon: Magnet }
                              : slotMenuCurrent(bulkState)
                          }
                        />
                      );
                    })()}
                    <Button
                      type="button"
                      size="sm"
                      className="shrink-0"
                      disabled={selectedSlots.size === 0}
                      title={selectedSlots.size === 0 ? t.admin.newOrderPage.bulkSelectRowsHint : undefined}
                      onClick={applyBulkSelection}
                    >
                      {t.admin.newOrderPage.bulkApply}
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={slots.length >= MAX_WIZARD_SLOTS}
                    onClick={addWizardRow}
                    className="shrink-0 border-gray-300 text-gray-800 hover:bg-gray-50"
                  >
                    <Plus className="mr-1.5 size-4" aria-hidden />
                    {t.admin.newOrderPage.addOrderPosition}
                  </Button>
                  {slots.some((s) => assignBySlot[s.id]?.productType === "paper_print" && !untypedSlotIds.has(s.id)) ? (
                    <BulkPaperSize rows={bulkSizeTargetIds().length} onApply={applyBulkSize} t={t} />
                  ) : null}
                </div>
                {openQuantityRows.length > 1 ? (
                  <div
                    data-testid="name-quantity-apply-all"
                    className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950"
                  >
                    <span className="min-w-0">{t.admin.newOrderPage.nameHint.openRows(openQuantityRows.length)}</span>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        for (const row of openQuantityRows) setRowQuantity(row.id, quantityHints.get(row.id)!.named);
                      }}
                    >
                      {t.admin.newOrderPage.nameHint.applyAll}
                    </Button>
                  </div>
                ) : null}
                {/* Size container: the name hints under a row stay as wide as what is on screen. */}
                <div className="@container overflow-x-auto">
                  <table className="w-full table-fixed min-w-[1060px] text-sm">
                    <colgroup>
                      <col style={{ width: "25%" }} />
                      <col style={{ width: "18%" }} />
                      <col style={{ width: "24%" }} />
                      <col style={{ width: "5.5rem" }} />
                      <col style={{ width: "4.75rem" }} />
                      <col style={{ width: "2.75rem" }} />
                    </colgroup>
                    <thead>
                      <tr className="border-b border-gray-200 text-left text-xs text-gray-500">
                        <th className="min-w-0 py-2 pl-3 pr-2 align-bottom font-normal">
                          {t.admin.newOrderPage.stepFilesLabel}
                        </th>
                        <th className="min-w-0 px-2.5 py-2 align-bottom font-normal">
                          {t.admin.newOrderPage.stepProductLabel}
                        </th>
                        <th className="min-w-0 px-2.5 py-2 align-bottom font-normal">
                          SKU
                        </th>
                        <th className="px-1 py-2 align-bottom text-center font-normal tabular-nums">
                          {t.admin.price}
                        </th>
                        <th className="w-[4.5rem] shrink-0 px-1 py-2 align-bottom text-center font-normal">
                          {t.upload.copiesLabel}
                        </th>
                        <th
                          className="min-w-0 py-2 pr-3 text-right align-bottom font-normal"
                          aria-hidden
                        />
                      </tr>
                    </thead>
                    <tbody>
                      {slots.map((s) => {
                        const a = assignBySlot[s.id];
                        if (!a) return null;
                        const checked = selectedSlots.has(s.id);
                        const mugCat =
                          a.mugPick?.type === "catalog"
                            ? mugById.get(a.mugPick.productId)
                            : undefined;
                        const nbCat =
                          a.nbPick?.type === "catalog"
                            ? nbById.get(a.nbPick.productId)
                            : undefined;
                        const penCat =
                          a.penPick?.type === "catalog"
                            ? penById.get(a.penPick.productId)
                            : undefined;
                        const mugV = mugUploadOk[s.id];
                        const nbV = nbUploadOk[s.id];
                        const penV = penUploadOk[s.id];
                        // «Набор»: the set's rows are one block (header, items, box line).
                        if (a.giftSet) return renderGiftSetBlockRows(s, a, { mugV, nbV, penV });

                        const suggestedUnitMdl = catalogUnitMdl(
                          a,
                          mugById,
                          nbById,
                          penById,
                          uvCatalog,
                        );
                        const designerUv: UvLineData | null = designerUvLine(a, uvCatalog);
                        // A dealer's back cover without a dealer price: no sum to show (the studio prices it; said by the checkbox).
                        const designerUvUnpriced: boolean =
                          designerUv?.pricing.priceNotSet === true && !a.giftSet && parsedLinePriceMdl(a.linePriceStr) == null;
                        const designerUvPanel =
                          designerUv && !designerUvUnpriced && (a.productType === "notebook" || a.productType === "pen") ? (
                            <UvProfitPanel
                              data={designerUv}
                              t={t}
                              locale={locale}
                              costsIncludeVat={printEconomics?.purchaseCostsIncludeVat ?? true}
                              hideCosts={dealerMode}
                              sell={
                                {
                                  unitPriceMdl: parsedLinePriceMdl(a.linePriceStr) ?? designerUv.pricing.unitItemPriceMdl,
                                  manual: parsedLinePriceMdl(a.linePriceStr) != null,
                                  ...(a.productType === "pen" ? { totalMdl: slotLineTotalMdl(s.id) } : {}),
                                }
                              }
                            />
                          ) : null;
                        let pricePlaceholder =
                          suggestedUnitMdl != null
                            ? String(suggestedUnitMdl)
                            : "";
                        let lfBillingRollWidthM: number | null = null;
                        let lfBillingMaterialName: string | null = null;
                        let lfBillingDimsW: number | null = null;
                        let lfBillingDimsH: number | null = null;
                        const familyGroupSlot = lfFamilyGroupData.get(s.id);
                        const cutGroupSlot = lfCutGroupData.get(s.id);
                        if (a.productType === "dtf_apparel") {
                          const dtfQuote = dtfSlotQuote(a, dtfCatalog);
                          pricePlaceholder = dtfQuote?.ok
                            ? String(dtfQuote.data.pricing.totalSellPriceMdl)
                            : "";
                        }
                        if (a.productType === "uv_print") {
                          const uvQuote = uvSlotQuote(a, uvCatalog);
                          pricePlaceholder = uvQuote?.ok
                            ? String(uvQuote.data.pricing.totalSellPriceMdl)
                            : "";
                        }
                        if (a.productType === "sublimation_print") {
                          const sublQuote = sublimationSlotQuote(a, sublimationCatalog);
                          pricePlaceholder = sublQuote?.ok && !sublQuote.data.pricing.priceNotSet
                            ? String(sublQuote.data.pricing.totalSellPriceMdl)
                            : "";
                        }
                        if (a.productType === "large_format_print") {
                          const dealerServerLf = !cutGroupSlot ? dealerLfServerTotal(s.id) : undefined;
                          const autoLf = cutGroupSlot
                            ? cutGroupSlot.slotTotalPriceMdl
                            : dealerServerLf !== undefined
                            ? withRowLfExtrasMdl(a, dealerServerLf)
                            : familyGroupSlot
                            ? withRowLfExtrasMdl(a, familyGroupSlot.slotTotalPriceMdl)
                            : lfComputedLineTotalMdl(
                                a,
                                lfById,
                                lfMaterialItems,
                                lfPrintEconomicsPayload,
                                lfMinimumLineTotalMdlEffective,
                              );
                          pricePlaceholder =
                            autoLf > 0 ? String(autoLf) : "";

                          // Resolve billing roll for family-based pricing hint.
                          // Priority 1: the group's picked roll (guaranteed
                          // to match the layout diagram). Priority 2: per-slot
                          // cheapest via resolveFamilyPreviewMaterial (used
                          // when the slot isn't part of a resolved group yet).
                          if (autoLf > 0 && a.lfSelectionValue) {
                            const w = parseFloat(a.lfPrintWidthCmStr.replace(",", "."));
                            const h = parseFloat(a.lfPrintHeightCmStr.replace(",", "."));
                            // Cut lines: the same one-piece roll the price is billed on.
                            const q = lfRollPickQuantity(a.lfContourCut, parseAdminCopiesInput(a.copiesStr));
                            if (Number.isFinite(w) && Number.isFinite(h) && q !== null && q > 0) {
                              const sel = parseSelectionValue(a.lfSelectionValue);
                              if (sel.type === "family") {
                                if (familyGroupSlot) {
                                  lfBillingRollWidthM = familyGroupSlot.billingRollWidthMeters;
                                  lfBillingMaterialName = familyGroupSlot.billingMaterialName;
                                  lfBillingDimsW = w;
                                  lfBillingDimsH = h;
                                } else {
                                  const billingMat = resolveFamilyPreviewMaterial({
                                    selectionValue: a.lfSelectionValue,
                                    materials: lfMaterialItems,
                                    printWidthCm: w,
                                    printHeightCm: h,
                                    quantity: q,
                                    customerType: a.lfCustomerType,
                                  });
                                  if (billingMat) {
                                    lfBillingRollWidthM = Number(billingMat.rollWidthMeters);
                                    lfBillingMaterialName = billingMat.name;
                                    lfBillingDimsW = w;
                                    lfBillingDimsH = h;
                                  }
                                }
                              }
                            }
                          }
                        }

                        const lk = wizardLineKey(s);
                        const goodsRow = isStockItemProductType(a.productType);
                        /** A dealer sees what the studio added from stock, but does not change it (the server keeps it as stored). */
                        const goodsLocked = goodsRow && dealerMode;
                        if (goodsRow) {
                          const unit = stockGoodsUnitPriceMdl(a.stockItem ? goodsById.get(a.stockItem.variantId) : undefined, a.lfCustomerType);
                          pricePlaceholder = unit != null ? String(unit) : "";
                        }
                        const wizardFileShownName =
                          (goodsRow ? t.stockGoods.noFile : null) ??
                          slotArtworkName(s) ??
                          s.missingFileName ??
                          t.admin.newOrderPage.fileNotChosenPlaceholder;
                        const layoutFocusAnchor =
                          Boolean(
                            editOrderId &&
                              focusOrderLineParam &&
                              wizardLineKey(s) === focusOrderLineParam,
                          ) && firstSlotIdByLineKey.get(lk) === s.id;


                        /** An archive waits in this row: it is printed only after it is opened as a pack. */
                        const archiveName = !dealerMode && !a.giftSet && !a.cardPack ? rowArchiveName(s) : null;
                        const pdfPages = rowPdfPages(s.id);
                        const typeHints =
                          a.productType === "paper_print" && !a.cardPack && !a.paperPrint?.magnet
                            ? suggestLineTypes({
                                ...typeHintInputForSlot(s, customer.notes, hasThermosTile),
                                manyPages: archiveName != null || pdfPages != null,
                              })
                            : [];
                        const rowHint = a.paperPrint?.magnet ? null : paperRowHint({
                          productType: a.productType,
                          dealerMode,
                          // A dealer's new row has no type yet: «termos» in the file name offers the stock thermos at once.
                          untyped:
                            untypedSlotIds.has(s.id) &&
                            (typeHints[0]?.target !== "thermos" || dismissedTypeHints.has(s.id)),
                          inGiftSet: Boolean(a.giftSet),
                          priced: parsedLinePriceMdl(a.linePriceStr) !== null,
                          hasSuggestion: typeHints.length > 0,
                          suggestionDismissed: dismissedTypeHints.has(s.id),
                        });
                        const quantityHint = quantityHints.get(s.id) ?? null;
                        const paperHint = rowHint === "type" ? null : rowPaperHint(s, a);
                        const cardPack = a.productType === "postcard" ? (a.cardPack ?? null) : null;
                        const hasNameHints = rowHint === "type" || quantityHint !== null || paperHint !== null;
                        return (
                          <Fragment key={s.id}>
                          <tr
                            id={
                              layoutFocusAnchor
                                ? "wizard-layout-focus"
                                : undefined
                            }
                            className={cn(!hasNameHints && !cardPack && "border-b border-gray-100")}
                          >
                            <td className="min-w-0 py-2 pl-3 pr-2 align-top">
                              <div className="flex min-w-0 flex-col gap-1.5">
                                <div className="flex min-w-0 items-center gap-3">
                                  <input
                                    type="checkbox"
                                    className="size-4 shrink-0 accent-gold"
                                    checked={checked}
                                    onChange={() => {
                                      setSelectedSlots((prev) => {
                                        const n = new Set(prev);
                                        if (n.has(s.id)) n.delete(s.id);
                                        else n.add(s.id);
                                        return n;
                                      });
                                    }}
                                  />
                                  <span
                                    className={cn("min-w-0 flex-1", goodsRow ? "text-xs leading-snug text-gray-500" : "truncate text-gray-900")}
                                    title={wizardFileShownName}
                                  >
                                    {wizardFileShownName}
                                  </span>
                                </div>
                                {isBulkSlot(s) ? (
                                  <LfBulkSlotNote
                                    names={slotBulkNames(s)}
                                    missingCount={s.bulkMissingCount ?? 0}
                                    notLargeFormat={a.productType !== "large_format_print" && a.productType !== "sticker_sheet"}
                                    pooledSticker={a.productType === "sticker_sheet"}
                                    ownCopiesPieces={s.lfPackCopies ? slotLfPackPieces(s) : null}
                                  />
                                ) : null}
                                {archiveName || pdfPages != null ? (
                                  <div
                                    className={cn(
                                      "ml-7 space-y-1.5 rounded-md border px-2 py-1.5 text-xs",
                                      // A document of many pages is an ordinary paper print: the offer stays quiet there.
                                      archiveName || a.productType === "postcard"
                                        ? "border-amber-200 bg-amber-50 text-amber-950"
                                        : "border-gray-200 bg-white text-gray-700",
                                    )}
                                    data-testid="row-archive-offer"
                                  >
                                    {archiveName ? (
                                      <>
                                        <p>{t.postcardPack.archiveNote}</p>
                                        <p className="text-[11px]">{t.postcardPack.archiveOther}</p>
                                      </>
                                    ) : (
                                      <p>{(a.productType === "postcard" ? t.postcardPack.pdfNote : t.postcardPack.pdfOffer)(pdfPages!)}</p>
                                    )}
                                    <Button
                                      type="button"
                                      variant={archiveName || a.productType === "postcard" ? "default" : "outline"}
                                      className="h-auto min-h-8 whitespace-normal px-3 py-1 text-xs"
                                      disabled={archiveOpening[s.id]?.busy === true}
                                      onClick={() => void openRowAsPack(s.id)}
                                    >
                                      {archiveOpening[s.id]?.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                                      {archiveOpening[s.id]?.busy ? t.postcardPack.pickBusy : archiveName ? t.postcardPack.openAsPack : t.postcardPack.openPdf}
                                    </Button>
                                    {archiveOpening[s.id]?.error ? (
                                      <p className="font-medium text-red-600" role="alert">
                                        {archiveOpening[s.id]!.error}
                                      </p>
                                    ) : null}
                                  </div>
                                ) : null}
                                {a.cardPack && a.productType !== "postcard" ? (
                                  <div className="ml-7 text-[11px] leading-snug" role="alert">
                                    <p className="font-medium text-red-600">{t.postcardPack.wrongType}</p>
                                    <button
                                      type="button"
                                      className="mt-0.5 font-semibold text-amber-800 underline underline-offset-2 hover:text-amber-950"
                                      onClick={() => guardSetRowChange(s.id, null, () => updateSlot(s.id, { productType: "postcard" }))}
                                    >
                                      {t.postcardPack.backToCards}
                                    </button>
                                  </div>
                                ) : null}
                                {(s.file || s.existingFile) && !a.cardPackLocked && (
                                  <ArtworkSizeCheckLine
                                    className="ml-7"
                                    file={s.file ?? null}
                                    fileId={s.existingFile?.id ?? null}
                                    metaEndpoint={dealerMode ? CABINET_FILE_META_ENDPOINT : undefined}
                                    exact={exactSizeFor(a, slotRowFilePaperType(a, s.existingFile?.paperType ?? null)) !== null}
                                    realSize={exactDraftRule(a)?.realSize}
                                    declared={
                                      exactSizeFor(a, slotRowFilePaperType(a, s.existingFile?.paperType ?? null)) ??
                                      (a.giftSet
                                        ? giftSetDeclaredSize(a)
                                        : slotDeclaredSize(a, slotRowFilePaperType(a, s.existingFile?.paperType ?? null), dtfCatalog))
                                    }
                                    itemSize={!a.giftSet && a.productType === "uv_print" && a.uv ? uvDraftItemSize(a.uv) : null}
                                    mute={photoRows.states.get(s.id)?.mute}
                                  />
                                )}
                                <PhotoRowNote className="ml-7" state={photoRows.states.get(s.id)} onFrame={() => setFramingId(s.id)} />
                                {photoRows.unopened.has(s.id) ? (
                                  <p className="ml-7 text-[11px] leading-snug text-amber-800">{t.photoCrop.notOpened}</p>
                                ) : null}
                                <PickedFileNotice
                                  className="ml-7"
                                  file={s.file}
                                  method={slotPrintMethod(a)}
                                  itemHex={slotItemHex(a, uvCatalog, dtfCatalog)}
                                />
                                {s.reuse && !s.file ? (
                                  <WizardReuseInfo
                                    reuse={s.reuse}
                                    onClear={() =>
                                      setSlots((prev) =>
                                        prev.map((row) => (row.id === s.id ? { ...row, reuse: undefined } : row)),
                                      )
                                    }
                                  />
                                ) : null}
                                {!slotHasArtwork(s) && s.missingFileName ? (
                                  <WizardMissingFileNote fileName={s.missingFileName} />
                                ) : null}
                {s.expiredPhotoCount ? <WizardExpiredPhotosNote count={s.expiredPhotoCount} /> : null}
                                {s.linkUrl && linkNotAllowedFor(a.productType) ? (
                                  <p className="ml-7 text-[11px] font-medium text-red-600">
                                    {t.admin.newOrderPage.linkNeedsFile}
                                  </p>
                                ) : null}
                                {!slotHasArtwork(s) && !dealerMode && !goodsRow ? (
                                  <WizardLibraryPickButton onClick={() => setLibraryPickFor(s.id)} />
                                ) : null}
                                {!slotHasArtwork(s) && !goodsRow ? (
                                  <FileDropzone
                                    onFiles={(files) => {
                                      const f = files[0];
                                      if (f) {
                                        setSlots((prev) =>
                                          prev.map((row) =>
                                            row.id === s.id
                                              ? { ...row, file: f }
                                              : row,
                                          ),
                                        );
                                      }
                                    }}
                                    ariaLabel={
                                      t.admin.newOrderPage.attachFileRowAriaLabel
                                    }
                                    className="ml-7 flex cursor-pointer rounded text-xs font-medium text-gold hover:text-amber-900"
                                    dragActiveClassName="bg-gold-light/50 outline-2 outline-dashed outline-gold"
                                  >
                                    <span>{t.admin.newOrderPage.attachFileRow}</span>
                                  </FileDropzone>
                                ) : null}
                                {a.giftSet && slotHasArtwork(s) ? (
                                  // «Набор»: a new file for this row only (the set stays; «Убрать» removes the whole set).
                                  <FileDropzone
                                    onFiles={(files) => {
                                      const f = files[0];
                                      if (f) {
                                        setSlots((prev) =>
                                          prev.map((row) =>
                                            row.id === s.id ? { ...row, file: f, linkUrl: undefined } : row,
                                          ),
                                        );
                                      }
                                    }}
                                    ariaLabel={t.giftSet.replaceFile}
                                    className="ml-7 flex cursor-pointer rounded text-xs font-medium text-gold hover:text-amber-900"
                                    dragActiveClassName="bg-gold-light/50 outline-2 outline-dashed outline-gold"
                                  >
                                    <span data-testid="gift-set-replace-file">{t.giftSet.replaceFile}</span>
                                  </FileDropzone>
                                ) : null}
                                {editOrderId && !a.giftSet &&
                                  CATALOG_SKU_KIND_BY_PRODUCT[a.productType] && (
                                    <FileDropzone
                                      accept="image/*"
                                      onFiles={(files) => {
                                        const f = files[0];
                                        if (f) {
                                          setSlots((prev) =>
                                            prev.map((row) =>
                                              row.id === s.id
                                                ? { ...row, file: f }
                                                : row,
                                            ),
                                          );
                                        }
                                      }}
                                      ariaLabel={
                                        t.admin.newOrderPage
                                          .replaceLayoutImageAriaLabel
                                      }
                                      className="ml-7 flex cursor-pointer rounded text-xs font-medium text-gold hover:text-amber-900"
                                      dragActiveClassName="bg-gold-light/50 outline-2 outline-dashed outline-gold"
                                    >
                                      <span>
                                        {t.admin.newOrderPage.replaceLayoutImage}
                                      </span>
                                    </FileDropzone>
                                  )}
                              </div>
                            </td>
                            <td className="min-w-0 px-2.5 py-2 align-top">
                              {(() => {
                                const menuState: RowMenuState = slotMenuState(a);
                                return (
                                  <>
                                    <ProductTypeMenu
                                      className="w-full max-w-full min-w-0"
                                      disabled={a.cardPackLocked === true || goodsLocked}
                                      value={adminProductMenuValue(a.productType)}
                                      options={ADMIN_LINE_PRODUCT_TYPES}
                                      onChange={(pt) => {
                                        // A dealer row without a type: picking the default type counts too.
                                        markSlotTyped(s.id);
                                        // «Печать на бумаге» on a magnet row: a plain print again.
                                        if (pt === "paper_print" && a.paperPrint?.magnet) {
                                          updateSlot(s.id, { paperPrint: defaultPaperPrint() });
                                          return;
                                        }
                                        // Pen / notebook / mug rows are shown as their print method.
                                        if (pt === adminProductMenuValue(a.productType)) return;
                                        // Another type takes a set row out of its set (confirm, the set dissolves).
                                        guardSetRowChange(s.id, null, () => updateSlot(s.id, { productType: pt }));
                                      }}
                                      buttonClassName="text-sm"
                                      stockCategories={stockMenuTiles}
                                      stockGroupLabel={t.productPicker.stockGroup}
                                      selectedStockCategory={
                                        menuState.kind === "stock" ? menuState.entry.categoryCode : null
                                      }
                                      onPickStockCategory={(code) => setStockPicker({ slotId: s.id, category: code })}
                                      clientServices={clientServiceTiles}
                                      clientGroupLabel={t.productPicker.clientGroup}
                                      selectedClientService={menuState.kind === "client" ? (menuState.service ?? menuState.method) : null}
                                      onPickClientService={(type) =>
                                        guardSetRowChange(s.id, null, () => pickSlotClientService(s.id, type))
                                      }
                                      current={
                                        untypedSlotIds.has(s.id)
                                          ? { title: t.pricePending.chooseType }
                                          : (magnetMenuCurrent(a) ?? slotMenuCurrent(menuState))
                                      }
                                      photoMagnetEntry={{
                                        selected: magnetMenuCurrent(a) != null,
                                        onPick: () => guardSetRowChange(s.id, null, () => pickSlotClientService(s.id, PHOTO_MAGNET_SERVICE)),
                                      }}
                                      stockGoodsEntry={
                                        stockGoods.length > 0
                                          ? {
                                              title: t.stockGoods.typeLabel,
                                              hint: t.stockGoods.typeHint,
                                              selected: goodsRow,
                                              onPick: () => setGoodsPicker(s.id),
                                            }
                                          : null
                                      }
                                      giftSetEntry={
                                        !a.giftSet && giftSetMenuTile.count > 0
                                          ? {
                                              title: t.giftSet.cards.menuTitle,
                                              hint: giftSetMenuTile.hint,
                                              imageUrl: giftSetMenuTile.imageUrl,
                                              count: giftSetMenuTile.count,
                                              onPick: () => setGiftSetPicker(s.id),
                                            }
                                          : null
                                      }
                                    />
                                    {(() => {
                                      if (rowHint !== "notPaper") return null;
                                      // Dealers leave «Печать на бумаге» on thermoses, pillows, puzzles…: one click to «Другое изделие».
                                      return (
                                        <div data-testid="not-paper-hint" className="mt-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] leading-snug text-amber-900">
                                          <p>{hasThermosTile ? t.pricePending.notPaperHintWithThermosTile : t.pricePending.notPaperHint}</p>
                                          <button
                                            type="button"
                                            data-testid="not-paper-switch"
                                            className="mt-1 font-semibold text-amber-800 underline underline-offset-2 hover:text-amber-950"
                                            onClick={() =>
                                              updateSlot(s.id, {
                                                productType: CUSTOM_ITEM_PRODUCT_TYPE,
                                                customItem: prefillCustomItem(a.customItem, slotItemFileName(s)),
                                              })
                                            }
                                          >
                                            {t.pricePending.notPaperAction}
                                          </button>
                                        </div>
                                      );
                                    })()}
                                    {menuState.kind === "stock" && menuState.entry.methods.length > 1 && (
                                      <div
                                        className="mt-1.5 inline-flex rounded-lg bg-gray-100 p-0.5"
                                        role="radiogroup"
                                        aria-label={t.productPicker.methodSwitch}
                                      >
                                        {menuState.entry.methods.map((m) => (
                                          <button
                                            key={m}
                                            type="button"
                                            role="radio"
                                            aria-checked={menuState.method === m}
                                            className={cn(
                                              "rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors",
                                              menuState.method === m
                                                ? "bg-white text-gray-900 shadow-sm ring-1 ring-gray-200"
                                                : "text-gray-500 hover:text-gray-800",
                                            )}
                                            onClick={() => {
                                              if (m === menuState.method) return;
                                              const entryId = menuState.entry.id;
                                              guardSetRowChange(
                                                s.id,
                                                {
                                                  productType:
                                                    m === "dtf_apparel" ? m : (designerProductForVariant(designerCatalogs, m, entryId) ?? m),
                                                  stockItem: true,
                                                },
                                                () => pickSlotStockItem(s.id, entryId, m),
                                              );
                                            }}
                                          >
                                            {entryMethodTitle(menuState.entry, m)}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </>
                                );
                              })()}
                            </td>
                            <td className="min-w-0 px-2.5 py-2 align-top">
                              {isDesignerProductType(a.productType) && (
                                <DesignerLineMethodHeader
                                  customerType={a.lfCustomerType}
                                  method={printMethodForDesignerProduct(a.productType)!}
                                  product={a.productType}
                                  items={
                                    a.productType === "mug"
                                      ? sublimationCatalog.items
                                      : uvCatalog.items
                                  }
                                  variantId={designerRowVariantId(a)}
                                  onPick={(pick) =>
                                    // Another mug / notebook / pen keeps a set row in its set; anything else dissolves it (confirm).
                                    guardSetRowChange(
                                      s.id,
                                      {
                                        productType:
                                          pick.source === "stock"
                                            ? designerProductForVariant(
                                                designerCatalogs,
                                                printMethodForDesignerProduct(a.productType)!,
                                                pick.variantId,
                                              )
                                            : null,
                                        stockItem: pick.source === "stock",
                                      },
                                      () => pickSlotPrintMethodItem(s.id, pick),
                                    )
                                  }
                                  onOpenPicker={() => {
                                    const st: RowMenuState = slotMenuState(a);
                                    setStockPicker({ slotId: s.id, category: st.kind === "stock" ? st.entry.categoryCode : null });
                                  }}
                                  t={t}
                                  locale={locale}
                                />
                              )}
                              {a.productType === "mug" && (
                                <div className="flex min-w-0 items-start gap-2.5 py-0.5">
                                  <div className="min-w-0 flex-1 space-y-1.5">
                                    {a.mugPick?.type === "catalog" && mugCat && !s.linkUrl ? (
                                      <div className="text-[10px] leading-snug">
                                        {mugV == null ? (
                                          <span className="text-gray-500">
                                            {t.admin.newOrderPage.layoutCheckPending}
                                          </span>
                                        ) : mugV.unreadable ? (
                                          <span className="text-amber-700">
                                            {t.admin.newOrderPage.layoutCheckUnreadable}
                                          </span>
                                        ) : !mugV.ok ? (
                                          <span className="text-red-600">
                                            {layoutSizeProblemText(mugV, t, locale)}
                                          </span>
                                        ) : layoutLowDpiNote(mugV, t, locale) ? (
                                          <span className="text-amber-700">{layoutLowDpiNote(mugV, t, locale)}</span>
                                        ) : (
                                          <span className="font-medium text-green-700">
                                            {t.admin.newOrderPage.layoutCheckOkShort}
                                          </span>
                                        )}
                                      </div>
                                    ) : null}
                                  </div>
                                </div>
                              )}
                              {a.productType === "notebook" && (
                                <div className="flex min-w-0 items-start gap-2.5 py-0.5">
                                  <div className="min-w-0 flex-1 space-y-1.5">
                                    {a.nbPick?.type === "catalog" && nbCat && !s.linkUrl ? (
                                      <div className="text-[10px] leading-snug">
                                        {nbV == null ? (
                                          <span className="text-gray-500">
                                            {t.admin.newOrderPage.layoutCheckPending}
                                          </span>
                                        ) : nbV.unreadable ? (
                                          <span className="text-amber-700">
                                            {t.admin.newOrderPage.layoutCheckUnreadable}
                                          </span>
                                        ) : !nbV.ok ? (
                                          <span className="text-red-600">
                                            {layoutSizeProblemText(nbV, t, locale)}
                                          </span>
                                        ) : layoutLowDpiNote(nbV, t, locale) ? (
                                          <span className="text-amber-700">{layoutLowDpiNote(nbV, t, locale)}</span>
                                        ) : (
                                          <span className="font-medium text-green-700">
                                            {t.admin.newOrderPage.layoutCheckOkShort}
                                          </span>
                                        )}
                                      </div>
                                    ) : null}
                                    {renderNotebookSides(s, a)}
                                  </div>
                                </div>
                              )}
                              {a.productType === "pen" && (
                                <div className="flex min-w-0 items-start gap-2.5 py-0.5">
                                  <div className="min-w-0 flex-1 space-y-1.5">
                                    {a.penPick?.type === "catalog" && penCat && !s.linkUrl ? (
                                      <div className="text-[10px] leading-snug">
                                        {penV == null ? (
                                          <span className="text-gray-500">
                                            {t.admin.newOrderPage.layoutCheckPending}
                                          </span>
                                        ) : penV.unreadable ? (
                                          <span className="text-amber-700">
                                            {t.admin.newOrderPage.layoutCheckUnreadable}
                                          </span>
                                        ) : !penV.ok ? (
                                          <span className="text-red-600">
                                            {layoutSizeProblemText(penV, t, locale)}
                                          </span>
                                        ) : layoutLowDpiNote(penV, t, locale) ? (
                                          <span className="text-amber-700">{layoutLowDpiNote(penV, t, locale)}</span>
                                        ) : (
                                          <span className="font-medium text-green-700">
                                            {t.admin.newOrderPage.layoutCheckOkShort}
                                          </span>
                                        )}
                                      </div>
                                    ) : null}
                                  </div>
                                </div>
                              )}
                              {designerUvPanel && <div className="mt-1.5">{designerUvPanel}</div>}
                              {a.productType === "large_format_print" && (
                                <div className="max-w-md space-y-2 py-0.5 text-sm">
                                  {lfMaterialItems.length === 0 ? (
                                    <p className="text-xs text-amber-800">
                                      {t.admin.lfMaterialCatalogSearchEmpty}
                                    </p>
                                  ) : (
                                    (() => {
                                      const wp = parseFloat(
                                        a.lfPrintWidthCmStr.replace(",", "."),
                                      );
                                      const hp = parseFloat(
                                        a.lfPrintHeightCmStr.replace(",", "."),
                                      );
                                      const dimsOk =
                                        Number.isFinite(wp) &&
                                        wp > 0 &&
                                        Number.isFinite(hp) &&
                                        hp > 0;
                                      // Family selection re-resolves to min-sufficient roll
                                      // once dims are known (same as server pickBillingRoll).
                                      const matCurrent = lfAdminPreviewMaterial(
                                        a,
                                        lfMaterialItems,
                                      );
                                      const resolvedMatId = matCurrent?.id
                                        ?? lfAdminSkuResolvedMaterialId(
                                          a.lfMaterialId,
                                          lfMaterialItems,
                                        );
                                      const billingResolved =
                                        dimsOk
                                          ? resolveFamilyPreviewMaterial({
                                              selectionValue:
                                                a.lfSelectionValue ??
                                                (a.lfMaterialId
                                                  ? `material:${a.lfMaterialId}`
                                                  : null),
                                              materials: lfMaterialItems,
                                              printWidthCm: wp,
                                              printHeightCm: hp,
                                              quantity: a.lfContourCut
                                                ? 1
                                                : (parseAdminCopiesInput(a.copiesStr) ?? 1),
                                              customerType: a.lfCustomerType,
                                            })
                                          : matCurrent;
                                      const dimInputWarn =
                                        Boolean(
                                          dimsOk &&
                                            billingResolved == null &&
                                            parseSelectionValue(
                                              a.lfSelectionValue ??
                                                (a.lfMaterialId
                                                  ? `material:${a.lfMaterialId}`
                                                  : null),
                                            ).type === "family",
                                        ) ||
                                        Boolean(
                                          matCurrent &&
                                            billingResolved &&
                                            lfSkuDimsExceedPrintable(
                                              billingResolved,
                                              a.lfPrintWidthCmStr,
                                              a.lfPrintHeightCmStr,
                                            ),
                                        );
                                      if (!matCurrent) {
                                        return (
                                          <p className="text-xs text-red-700">
                                            {t.admin.newOrderPage.lfMaterialLabel}: —
                                          </p>
                                        );
                                      }
                                      // Prefer the billing roll for layout/price when dims known.
                                      const matForLayout = billingResolved ?? matCurrent;
                                      const printableCm = lfSkuPrintableWidthCm(matForLayout);
                                      const isSheetMat = matForLayout.materialForm === "sheet";
                                      const sheetSizeLabel =
                                        matForLayout.sheet != null ? lfSheetSizeCmLabel(matForLayout.sheet) : "—";
                                      const fitsCross =
                                        dimsOk &&
                                        billingResolved != null &&
                                        lfMatFitsPiece(matForLayout, wp, hp);
                                      const qCop = parseAdminCopiesInput(a.copiesStr);
                                      // «Резка по контуру»: a size problem of the cut replaces the roll / price messages.
                                      const cutPieceMsg =
                                        dimsOk && a.lfContourCut
                                          ? lfContourCutPieceMessage(
                                              wp,
                                              hp,
                                              a.lfContourCut,
                                              t.admin.newOrderPage.lfContourCut,
                                              lfPrintEconomicsPayload?.lfContourCut,
                                            )
                                          : null;
                                      let lfResult: ReturnType<typeof lfPricingFromSlotInputs> | null =
                                        null;
                                      const presetForPreview = lfActivePresetForSlot(
                                        { ...a, lfMaterialId: matForLayout.id },
                                        lfById,
                                      );
                                      if (fitsCross && qCop !== null) {
                                        lfResult = lfPricingFromSlotInputs({
                                          mat: matForLayout,
                                          printWidthCm: wp,
                                          printHeightCm: hp,
                                          // A merged cut line is priced (and shown) on all its pieces.
                                          quantity: cutGroupSlot ? cutGroupSlot.quantity : qCop,
                                          customerType: a.lfCustomerType,
                                          sizePreset: presetForPreview
                                            ? { unitPriceMdl: presetForPreview.unitPriceMdl }
                                            : null,
                                          printEconomics: lfPrintEconomicsPayload,
                                          lfMinimumLineTotalMdl:
                                            lfMinimumLineTotalMdlEffective,
                                          contourCut: a.lfContourCut ?? null,
                                          contourCutSettings: lfPrintEconomicsPayload?.lfContourCut ?? null,
                                        });
                                      }
                                      // «Line total» = print + storefront finishing / roll-up set (same as the line price),
                                      // the same in the cabinet and in the staff wizard: a merged cut line its total,
                                      // a row of a shared roll layout its share (the row price), else the line alone.
                                      // Dealer: the server's line price once loaded (local ink rounding can be 1 lei off).
                                      const breakdownTotal: number | undefined = cutGroupSlot
                                        ? cutGroupSlot.lineTotalMdl
                                        : ((dealerMode ? dealerLfServerTotal(s.id) : undefined) ??
                                          familyGroupSlot?.slotTotalPriceMdl);
                                      // Shared roll layout of 2+ rows: «часть общей раскладки рулона · отдельно N».
                                      const pooledStandaloneMdl: number | null =
                                        !cutGroupSlot && familyGroupSlot && familyGroupSlot.groupSize > 1
                                          ? ((dealerMode
                                              ? dealerLfServerBySlot.get(s.id)?.standaloneSellPriceMdl
                                              : undefined) ??
                                            familyGroupSlot.standaloneTotalMdl ??
                                            null)
                                          : null;
                                      const lfTotals =
                                        lfResult && lfResult.ok && qCop !== null
                                          ? lfWizardLineTotalBreakdownMdl(
                                              breakdownTotal ?? lfResult.pricing.totalSellPrice,
                                              { widthCm: wp, heightCm: hp, quantity: qCop },
                                              a.lfExtras,
                                            )
                                          : null;
                                      // Rings / stands of the extras: the margin below counts them, as the saved line does (super admin only).
                                      const extrasCostMdl: number =
                                        lfBreakdownFullDetail && dimsOk && qCop !== null
                                          ? lfExtrasDirectCostMdl({ widthCm: wp, heightCm: hp, quantity: qCop }, a.lfExtras)
                                          : 0;
                                      const isBanner = isLfBannerMaterial(matForLayout.name);
                                      const activePresets = (matForLayout.sizePresets ?? []).filter(
                                        (p) => p.isActive,
                                      );
                                      // Picked from the list: size locked. Typed size on the list: priced as it, still editable.
                                      const presetLocked = presetForPreview != null && !presetForPreview.auto;
                                      const presetAutoMatched = presetForPreview?.auto === true;
                                      // Dealers: the list is a quick size picker only (no prices, billed per metre).
                                      const presetPricesShown = lfSizePresetsApplyTo(a.lfCustomerType);
                                      const PRESET_CUSTOM_VALUE = "__custom__";
                                      return (
                                        <>
                                          <div>
                                            <label className="mb-1 block text-[11px] font-medium text-gray-600">
                                              {t.admin.newOrderPage.lfMaterialLabel}
                                            </label>
                                            <MenuSelect<string>
                                              ariaLabel={t.admin.newOrderPage.lfMaterialLabel}
                                              className="w-full"
                                              value={a.lfSelectionValue ?? `material:${resolvedMatId}`}
                                              options={lfMaterialOptions}
                                              onChange={(selectionValue) => {
                                                /** Switching material drops any preset selection (size list differs per material). */
                                                const sel = parseSelectionValue(selectionValue);
                                                // Representative id for initial state; family dims
                                                // re-resolve via resolveFamilyPreviewMaterial / sync effect.
                                                const opt = lfMaterialOptions.find((o: { value: string; materialId: string | null }) => o.value === selectionValue);
                                                let matId = opt?.materialId ?? null;
                                                if (sel.type === "family") {
                                                  const preview = resolveFamilyPreviewMaterial({
                                                    selectionValue,
                                                    materials: lfMaterialItems,
                                                    printWidthCm: Number.isFinite(wp) && wp > 0 ? wp : null,
                                                    printHeightCm: Number.isFinite(hp) && hp > 0 ? hp : null,
                                                    quantity: parseAdminCopiesInput(a.copiesStr),
                                                    customerType: a.lfCustomerType,
                                                  });
                                                  if (preview) matId = preview.id;
                                                }
                                                updateSlot(s.id, {
                                                  lfMaterialId: matId,
                                                  lfSelectionValue: selectionValue,
                                                  lfSizePresetId: null,
                                                  // Contour cut is for ORACAL MATT / GLOSS only.
                                                  ...(a.lfContourCut &&
                                                  !lfSelectionAllowsContourCut(selectionValue, matId, lfMaterialItems)
                                                    ? { lfContourCut: null }
                                                    : {}),
                                                  // «Край холста» belongs to canvas: another material forgets it.
                                                  ...(isLfCanvasMaterial(lfById.get(matId ?? "")?.name)
                                                    ? {}
                                                    : { lfCanvasEdge: null }),
                                                  // Finishing belongs to the banner: another material forgets it.
                                                  ...lfFinishingAfterMaterial(
                                                    a,
                                                    matForLayout.name,
                                                    lfById.get(matId ?? "")?.name,
                                                  ),
                                                });
                                              }}
                                            />
                                          </div>
                                          {/* «Резка по контуру»: the same options for the dealer in the cabinet and for staff. */}
                                          {a.lfContourCut ||
                                          lfSelectionAllowsContourCut(a.lfSelectionValue, a.lfMaterialId, lfMaterialItems) ? (
                                            <LfContourCutFields
                                              value={a.lfContourCut ?? null}
                                              onChange={(lfContourCut) => updateSlot(s.id, { lfContourCut })}
                                            />
                                          ) : null}
                                          {isLfCanvasMaterial(matForLayout.name) ? (
                                            <CanvasEdgeField
                                              value={a.lfCanvasEdge ?? "mirror"}
                                              reminder={whiteEdgeReminder(a.lfCanvasEdge ?? "mirror", [
                                                customer.notes,
                                                ...(isBulkSlot(s) ? slotBulkNames(s) : slotFileNames(s, a)),
                                              ])}
                                              onChange={(lfCanvasEdge) => updateSlot(s.id, { lfCanvasEdge })}
                                            />
                                          ) : null}
                                          {isBanner && !a.lfExtras?.kit ? (
                                            <BannerFinishingField
                                              row={a}
                                              size={dimsOk ? { widthCm: wp, heightCm: hp } : null}
                                              quantity={qCop ?? 1}
                                              onChange={(next) => updateSlot(s.id, next)}
                                            />
                                          ) : hasLfLineExtras(a.lfExtras) ? (
                                            // Roll-up set of a storefront line (or finishing on another material): kept on save.
                                            <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900">
                                              Отделка:{" "}
                                              {lfLineExtrasInputRu(
                                                {
                                                  widthCm: Number.isFinite(wp) ? wp : 0,
                                                  heightCm: Number.isFinite(hp) ? hp : 0,
                                                  quantity: parseAdminCopiesInput(a.copiesStr) ?? 1,
                                                },
                                                a.lfExtras,
                                              )}
                                            </p>
                                          ) : null}
                                          {activePresets.length > 0 ? (
                                            <div>
                                              <label className="mb-1 block text-[11px] font-medium text-gray-600">
                                                {presetPricesShown
                                                  ? t.admin.newOrderPage.lfSizePresetLabel
                                                  : t.admin.newOrderPage.lfSizeQuickPickLabel}
                                              </label>
                                              <MenuSelect<string>
                                                ariaLabel={
                                                  presetPricesShown
                                                    ? t.admin.newOrderPage.lfSizePresetLabel
                                                    : t.admin.newOrderPage.lfSizeQuickPickLabel
                                                }
                                                className="w-full"
                                                value={
                                                  presetPricesShown
                                                    ? (a.lfSizePresetId ?? presetForPreview?.presetId ?? PRESET_CUSTOM_VALUE)
                                                    : (findMatchingLfSizePreset(activePresets, wp, hp)?.id ?? PRESET_CUSTOM_VALUE)
                                                }
                                                options={[
                                                  ...activePresets.map((p) => ({
                                                    value: p.id,
                                                    label: presetPricesShown
                                                      ? t.admin.newOrderPage.lfSizePresetOptionLabel(
                                                          p.widthCm,
                                                          p.heightCm,
                                                          p.retailPriceMdl,
                                                        )
                                                      : t.admin.newOrderPage.lfSizeOnlyOptionLabel(p.widthCm, p.heightCm),
                                                  })),
                                                  {
                                                    value: PRESET_CUSTOM_VALUE,
                                                    label:
                                                      t.admin.newOrderPage.lfSizePresetCustomOption,
                                                  },
                                                ]}
                                                onChange={(v) => {
                                                  if (v === PRESET_CUSTOM_VALUE) {
                                                    updateSlot(s.id, { lfSizePresetId: null });
                                                    return;
                                                  }
                                                  const picked = activePresets.find(
                                                    (p) => p.id === v,
                                                  );
                                                  if (!picked) return;
                                                  updateSlot(s.id, {
                                                    // Dealer: only the size (the line stays a per-metre custom size).
                                                    lfSizePresetId: presetPricesShown ? picked.id : null,
                                                    lfPrintWidthCmStr: String(picked.widthCm),
                                                    lfPrintHeightCmStr: String(picked.heightCm),
                                                  });
                                                }}
                                              />
                                              {!presetPricesShown ? null : presetLocked ? (
                                                <p className="mt-1 text-[10px] leading-snug text-gray-500">
                                                  {t.admin.newOrderPage.lfSizePresetLockedHint}
                                                </p>
                                              ) : presetAutoMatched ? (
                                                <p className="mt-1 text-[10px] leading-snug text-gray-500">
                                                  {t.admin.newOrderPage.lfSizePresetAutoMatchedHint}
                                                </p>
                                              ) : null}
                                            </div>
                                          ) : null}
                                          <div className="grid grid-cols-2 gap-2">
                                            <div>
                                              <label className="mb-0.5 block text-[11px] text-gray-600">
                                                {t.admin.newOrderPage.lfWidthCm}
                                              </label>
                                              <input
                                                className={cn(
                                                  "w-full rounded-md border px-2 py-1 text-sm",
                                                  dimInputWarn
                                                    ? "border-red-400 ring-1 ring-red-200"
                                                    : "border-gray-300",
                                                  presetLocked ? "bg-gray-100 text-gray-500" : "",
                                                )}
                                                aria-invalid={dimInputWarn}
                                                value={a.lfPrintWidthCmStr}
                                                readOnly={presetLocked}
                                                onChange={(e) =>
                                                  updateSlot(s.id, {
                                                    lfPrintWidthCmStr: e.target.value,
                                                  })
                                                }
                                              />
                                            </div>
                                            <div>
                                              <label className="mb-0.5 block text-[11px] text-gray-600">
                                                {t.admin.newOrderPage.lfHeightCm}
                                              </label>
                                              <input
                                                className={cn(
                                                  "w-full rounded-md border px-2 py-1 text-sm",
                                                  dimInputWarn
                                                    ? "border-red-400 ring-1 ring-red-200"
                                                    : "border-gray-300",
                                                  presetLocked ? "bg-gray-100 text-gray-500" : "",
                                                )}
                                                aria-invalid={dimInputWarn}
                                                value={a.lfPrintHeightCmStr}
                                                readOnly={presetLocked}
                                                onChange={(e) =>
                                                  updateSlot(s.id, {
                                                    lfPrintHeightCmStr: e.target.value,
                                                  })
                                                }
                                              />
                                            </div>
                                          </div>
                                          <div>
                                            <label className="mb-0.5 block text-[11px] text-gray-600">
                                              {t.admin.newOrderPage.lfCustomerType}
                                            </label>
                                            {/*
                                              Tier is set once at the order level
                                              (see AdminCustomerForm) and mirrored
                                              into every LF slot via effect. This
                                              readonly badge just shows the current
                                              tier so the row still makes sense.
                                            */}
                                            <div
                                              className={cn(
                                                "flex items-center gap-2 rounded-md border px-2 py-1 text-xs font-medium",
                                                a.lfCustomerType === "dealer"
                                                  ? "border-amber-200 bg-amber-50 text-amber-900"
                                                  : "border-gray-200 bg-gray-50 text-gray-700",
                                              )}
                                              aria-label={t.admin.newOrderPage.lfCustomerType}
                                            >
                                              <span>
                                                {a.lfCustomerType === "dealer"
                                                  ? t.admin.newOrderPage.lfDealer
                                                  : t.admin.newOrderPage.lfRetail}
                                              </span>
                                            </div>
                                          </div>
                                          <div className="mt-1 flex flex-col rounded-lg border border-gray-100 bg-gray-50/80 p-2 text-[11px] leading-relaxed text-gray-800">
                                            {isSheetMat ? (
                                              <p className="text-[10px] text-gray-500">
                                                {t.admin.lfSheet.sheetInfo(
                                                  sheetSizeLabel,
                                                  matForLayout.sheetMarginMm,
                                                )}
                                              </p>
                                            ) : (
                                              <>
                                            <p className="text-[10px] text-gray-500">
                                              {t.admin.newOrderPage.lfRollNominalWidthM(
                                                matForLayout.rollWidthMeters,
                                              )}
                                            </p>
                                            <p className="text-[10px] text-gray-500">
                                              {t.admin.newOrderPage.lfEffectivePrintableWidthCm(
                                                printableCm,
                                              )}
                                            </p>
                                              </>
                                            )}
                                            <div className="mt-2 flex flex-col gap-1">
                                              {!dimsOk ? (
                                                <p className="text-[11px] text-gray-500">
                                                  {t.admin.newOrderPage.lfLfPreviewEnterDimensions}
                                                </p>
                                              ) : null}
                                              {cutPieceMsg ? (
                                                <p
                                                  className="text-[11px] font-medium text-red-600"
                                                  data-testid="lf-contour-cut-size-error"
                                                >
                                                  {cutPieceMsg}
                                                </p>
                                              ) : null}
                                              {dimsOk && !cutPieceMsg && !fitsCross ? (
                                                <p className="text-[11px] font-medium text-red-600">
                                                  {isSheetMat
                                                    ? t.admin.lfSheet.doesNotFit(sheetSizeLabel)
                                                    : t.admin.newOrderPage.lfPrintExceedsPrintableWidthCm(
                                                        printableCm,
                                                        wp,
                                                        hp,
                                                      )}
                                                </p>
                                              ) : null}
                                              {dimsOk && fitsCross && qCop === null ? (
                                                <p className="text-[11px] text-gray-500">
                                                  {t.admin.newOrderPage.lfLfPreviewEnterCopies}
                                                </p>
                                              ) : null}
                                              {dimsOk &&
                                              !cutPieceMsg &&
                                              fitsCross &&
                                              qCop !== null &&
                                              lfResult &&
                                              !lfResult.ok ? (
                                                <p className="text-[11px] font-medium text-red-600">
                                                  {lfResult.code === "quantity_too_large"
                                                    ? t.admin.newOrderPage.lfPackQuantityTooLarge(
                                                        LF_ROLL_PACK_MAX_QUANTITY,
                                                      )
                                                    : isSheetMat
                                                      ? t.admin.lfSheet.doesNotFit(sheetSizeLabel)
                                                      : t.admin.newOrderPage.lfPackDoesNotFit}
                                                </p>
                                              ) : null}
                                              {cutGroupSlot ? (
                                                // «Резка по контуру» merged line: the line once (on its
                                                // first row, with the breakdown below), each row its share.
                                                <div data-testid="lf-contour-cut-merged">
                                                  {cutGroupSlot.leader ? (
                                                    <p className="mt-1 text-[11px] font-semibold text-gray-900" data-testid="lf-contour-cut-merged-head">
                                                      {t.admin.newOrderPage.lfContourCut.mergedHead(
                                                        cutGroupSlot.fileCount,
                                                        cutGroupSlot.quantity,
                                                        cutGroupSlot.lineTotalMdl > 0 ? cutGroupSlot.lineTotalMdl : null,
                                                      )}
                                                    </p>
                                                  ) : null}
                                                  <p className="text-[11px] text-gray-700" data-testid="lf-contour-cut-merged-share">
                                                    {t.admin.newOrderPage.lfContourCut.mergedShare(
                                                      cutGroupSlot.rowCopies,
                                                      cutGroupSlot.lineTotalMdl > 0 ? cutGroupSlot.slotTotalPriceMdl : null,
                                                      cutGroupSlot.pack,
                                                    )}
                                                  </p>
                                                </div>
                                              ) : null}
                                              {dimsOk &&
                                              fitsCross &&
                                              qCop !== null &&
                                              lfResult &&
                                              lfResult.ok &&
                                              !(cutGroupSlot && !cutGroupSlot.leader) ? (
                                                <>
                                                  {lfResult.sheet ? (
                                                    <p className="mt-1 text-[11px] font-medium text-gray-800">
                                                      {t.admin.lfSheet.sheetsCalc(lfResult.sheet.label)}
                                                      {" · "}
                                                      {lfResult.sheet.pricePerSheetMdl > 0
                                                        ? t.admin.lfSheet.pricePerSheetLine(lfResult.sheet.pricePerSheetMdl)
                                                        : t.admin.lfSheet.notPriced}
                                                    </p>
                                                  ) : (
                                                  <p className="mt-1 text-[10px] text-gray-600">
                                                    {t.admin.newOrderPage.lfLinearMetersCalc(
                                                      lfResult.pricing.calculatedLinearMeters,
                                                    )}
                                                  </p>
                                                  )}
                                                  {lfResult.contourCut ? (
                                                    <p
                                                      className="text-[11px] font-medium text-gray-800"
                                                      data-testid="lf-contour-cut-price"
                                                    >
                                                      {t.admin.newOrderPage.lfContourCut.priceLine(
                                                        lfResult.contourCut.frames,
                                                        lfResult.contourCut.contourMeters,
                                                        lfResult.contourCut.feeMdl,
                                                      )}
                                                    </p>
                                                  ) : null}
                                                  <div className="pr-1">
                                                    <div className="grid grid-cols-2 gap-x-2 gap-y-0.5">
                                                      {lfBreakdownFullDetail ? (
                                                        <>
                                                          <span>{t.admin.newOrderPage.lfMatCost}</span>
                                                          <span className="text-right tabular-nums">
                                                            {lfResult.pricing.materialCost}{" "}
                                                            {t.admin.currency}
                                                          </span>
                                                          <span>{t.admin.newOrderPage.lfMatSell}</span>
                                                          <span className="text-right tabular-nums">
                                                            {lfResult.pricing.materialSellPrice}{" "}
                                                            {t.admin.currency}
                                                          </span>
                                                          {lfResult.minimumLineUpliftMdl > 0 &&
                                                          lfResult.lfMinimumLineFloorMdl != null ? (
                                                            <span className="col-span-2 text-[10px] leading-snug text-amber-900">
                                                              {t.admin.newOrderPage.lfMinimumLineUpliftNote(
                                                                lfResult.lfMinimumLineFloorMdl,
                                                                lfResult.minimumLineUpliftMdl,
                                                              )}
                                                            </span>
                                                          ) : null}
                                                          {lfResult.pricing.printSellPrice > 0 ? (
                                                            <>
                                                              <span>
                                                                {t.admin.newOrderPage.lfInkSellRevenue}
                                                              </span>
                                                              <span className="text-right tabular-nums">
                                                                {
                                                                  lfResult.pricing.printSellPrice
                                                                }{" "}
                                                                {t.admin.currency}
                                                              </span>
                                                            </>
                                                          ) : null}
                                                          {lfTotals && lfTotals.extrasMdl !== 0 ? (
                                                            <>
                                                              <span>{t.admin.newOrderPage.lfExtrasSell}</span>
                                                              <span className="text-right tabular-nums">
                                                                {lfTotals.extrasMdl}{" "}
                                                                {t.admin.currency}
                                                              </span>
                                                            </>
                                                          ) : null}
                                                          <span className="font-semibold">
                                                            {t.admin.newOrderPage.lfTotal}
                                                          </span>
                                                          <span className="text-right font-semibold tabular-nums">
                                                            {lfTotals?.totalMdl ?? lfResult.pricing.totalSellPrice}{" "}
                                                            {t.admin.currency}
                                                          </span>
                                                          {pooledStandaloneMdl != null && familyGroupSlot ? (
                                                            <span
                                                              className="col-span-2 text-[10px] leading-snug text-gray-500"
                                                              data-testid="lf-pooled-share-note"
                                                            >
                                                              {t.admin.newOrderPage.lfPooledShareNote(
                                                                familyGroupSlot.groupSize,
                                                                pooledStandaloneMdl + (lfTotals?.extrasMdl ?? 0),
                                                                t.admin.currency,
                                                              )}
                                                            </span>
                                                          ) : null}
                                                          {printEconomics &&
                                                          lfResult.rollEconomics ? (
                                                            (() => {
                                                              const econ = lfResult.rollEconomics;
                                                              const inkMult = lfInkMarkupMultiplierUsed(
                                                                a.lfCustomerType,
                                                                {
                                                                  lfInkRetailMarkupMultiplier:
                                                                    printEconomics.lfInkRetailMarkupMultiplier,
                                                                  lfInkDealerMarkupMultiplier:
                                                                    printEconomics.lfInkDealerMarkupMultiplier,
                                                                },
                                                              );
                                                              // The line total above and its direct cost: finishing / set included, a pooled row its share.
                                                              const lineTotalMdl: number =
                                                                lfTotals?.totalMdl ?? lfResult.pricing.totalSellPrice;
                                                              const directCostMdl: number =
                                                                (familyGroupSlot?.slotDirectCostMdl ?? econ.totalDirectCostMdl) + extrasCostMdl;
                                                              const estProfit =
                                                                sellOnCostBasis(
                                                                  lineTotalMdl,
                                                                  printEconomics.purchaseCostsIncludeVat,
                                                                ) - directCostMdl;
                                                              const marginPercent: number =
                                                                marginPercentOnCostBasis(
                                                                  lineTotalMdl,
                                                                  directCostMdl,
                                                                  printEconomics.purchaseCostsIncludeVat,
                                                                );
                                                              return (
                                                                <>
                                                                  <span>
                                                                    {
                                                                      t.admin.newOrderPage
                                                                        .lfInkMlUsed
                                                                    }
                                                                  </span>
                                                                  <span className="text-right tabular-nums">
                                                                    {econ.inkMlUsed.toLocaleString(locale)}
                                                                  </span>
                                                                  <span>
                                                                    {
                                                                      t.admin.newOrderPage
                                                                        .lfInkCostLabel
                                                                    }
                                                                  </span>
                                                                  <span className="text-right tabular-nums">
                                                                    {econ.inkCostMdl}{" "}
                                                                    {t.admin.currency}
                                                                  </span>
                                                                  {lfResult.pricing.printSellPrice > 0 ? (
                                                                    <>
                                                                      <span className="text-[10px] text-gray-600">
                                                                        {t.admin.newOrderPage.lfInkMarkupApplied(
                                                                          inkMult,
                                                                        )}
                                                                      </span>
                                                                      <span className="text-right text-[10px] text-gray-600 tabular-nums">
                                                                        —
                                                                      </span>
                                                                      <span className="text-[10px] text-gray-600">
                                                                        {
                                                                          t.admin.newOrderPage
                                                                            .lfInkEffectiveSellPerSqm
                                                                        }
                                                                      </span>
                                                                      <span className="text-right text-[10px] tabular-nums text-gray-800">
                                                                        {lfResult.inkSellPerSqmMdl}{" "}
                                                                        {t.admin.currency}
                                                                      </span>
                                                                    </>
                                                                  ) : inkMult <= 0 ? (
                                                                    <>
                                                                      <span className="col-span-2 text-[10px] text-gray-500">
                                                                        {
                                                                          t.admin.newOrderPage
                                                                            .lfInkSellOffHint
                                                                        }
                                                                      </span>
                                                                    </>
                                                                  ) : null}
                                                                  <span className="font-medium">
                                                                    {isSheetMat
                                                                      ? t.admin.lfSheet.directCostLabel
                                                                      : t.admin.newOrderPage.lfDirectCostLabel}
                                                                  </span>
                                                                  <span className="text-right font-medium tabular-nums">
                                                                    {directCostMdl}{" "}
                                                                    {t.admin.currency}
                                                                  </span>
                                                                  <span>
                                                                    {
                                                                      t.admin.newOrderPage
                                                                        .lfMarginPercentLabel
                                                                    }
                                                                  </span>
                                                                  <span className="text-right tabular-nums text-emerald-800">
                                                                    {marginPercent}%
                                                                  </span>
                                                                  <span>
                                                                    {
                                                                      t.admin.newOrderPage
                                                                        .lfEfficiencyLabel
                                                                    }
                                                                  </span>
                                                                  <span className="text-right tabular-nums">
                                                                    {econ.materialEfficiencyPct}%
                                                                  </span>
                                                                  <span>
                                                                    {
                                                                      t.admin.newOrderPage
                                                                        .lfEstProfitAfterDirect
                                                                    }
                                                                  </span>
                                                                  <span className="text-right tabular-nums text-emerald-800">
                                                                    {Math.round(estProfit)}{" "}
                                                                    {t.admin.currency}
                                                                  </span>
                                                                </>
                                                              );
                                                            })()
                                                          ) : (
                                                            <>
                                                              <span>{t.admin.newOrderPage.lfProfit}</span>
                                                              <span className="text-right tabular-nums text-emerald-800">
                                                                {round2(lfResult.pricing.estimatedProfit + (lfTotals?.extrasMdl ?? 0) - extrasCostMdl)}{" "}
                                                                {t.admin.currency}
                                                              </span>
                                                            </>
                                                          )}
                                                        </>
                                                      ) : (
                                                        <>
                                                          {lfResult.minimumLineUpliftMdl > 0 &&
                                                          lfResult.lfMinimumLineFloorMdl != null ? (
                                                            <span className="col-span-2 text-[10px] leading-snug text-amber-900">
                                                              {t.admin.newOrderPage.lfMinimumLineUpliftNote(
                                                                lfResult.lfMinimumLineFloorMdl,
                                                                lfResult.minimumLineUpliftMdl,
                                                              )}
                                                            </span>
                                                          ) : null}
                                                          {lfResult.rollEconomics != null ? (
                                                            <>
                                                              {lfResult.rollEconomics.usefulAreaSqm >
                                                              1e-9 ? (
                                                                <>
                                                                  <span>
                                                                    {
                                                                      t.admin.newOrderPage
                                                                        .lfUsefulPrintAreaSqmLabel
                                                                    }
                                                                  </span>
                                                                  <span className="text-right tabular-nums">
                                                                    {lfResult.rollEconomics.usefulAreaSqm.toFixed(
                                                                      2,
                                                                    )}{" "}
                                                                    m²
                                                                  </span>
                                                                  <span>
                                                                    {
                                                                      t.admin.newOrderPage
                                                                        .lfPricePerPrintedSqm
                                                                    }
                                                                  </span>
                                                                  <span className="text-right tabular-nums">
                                                                    {roundMoneyMdl(
                                                                      (breakdownTotal ?? lfResult.pricing.totalSellPrice) /
                                                                        lfResult.rollEconomics
                                                                          .usefulAreaSqm,
                                                                    )}{" "}
                                                                    {t.admin.currency}
                                                                  </span>
                                                                </>
                                                              ) : null}
                                                              <span>
                                                                {
                                                                  t.admin.newOrderPage
                                                                    .lfEfficiencyLabel
                                                                }
                                                              </span>
                                                              <span className="text-right tabular-nums">
                                                                {
                                                                  lfResult.rollEconomics
                                                                    .materialEfficiencyPct
                                                                }
                                                                %
                                                              </span>
                                                            </>
                                                          ) : null}
                                                          {lfTotals && lfTotals.extrasMdl !== 0 ? (
                                                            <>
                                                              <span>{t.admin.newOrderPage.lfExtrasSell}</span>
                                                              <span className="text-right tabular-nums">
                                                                {lfTotals.extrasMdl}{" "}
                                                                {t.admin.currency}
                                                              </span>
                                                            </>
                                                          ) : null}
                                                          <span className="font-semibold">
                                                            {t.admin.newOrderPage.lfTotal}
                                                          </span>
                                                          <span className="text-right font-semibold tabular-nums">
                                                            {lfTotals?.totalMdl ?? lfResult.pricing.totalSellPrice}{" "}
                                                            {t.admin.currency}
                                                          </span>
                                                          {pooledStandaloneMdl != null && familyGroupSlot ? (
                                                            <span
                                                              className="col-span-2 text-[10px] leading-snug text-gray-500"
                                                              data-testid="lf-pooled-share-note"
                                                            >
                                                              {t.admin.newOrderPage.lfPooledShareNote(
                                                                familyGroupSlot.groupSize,
                                                                pooledStandaloneMdl + (lfTotals?.extrasMdl ?? 0),
                                                                t.admin.currency,
                                                              )}
                                                            </span>
                                                          ) : null}
                                                        </>
                                                      )}
                                                    </div>
                                                  </div>
                                                </>
                                              ) : null}
                                            </div>
                                            <LfRollPackPreview
                                              title={
                                                familyGroupSlot
                                                  ? `${t.admin.newOrderPage.lfPackPreviewTitle} ${t.admin.newOrderPage.lfPackPreviewRows(familyGroupSlot.groupSize)}`
                                                  : isSheetMat
                                                    ? t.admin.lfSheet.packPreviewTitle
                                                    : t.admin.newOrderPage.lfPackPreviewTitle
                                              }
                                              emptyHint={
                                                t.admin.newOrderPage.lfPackPreviewPlaceholder
                                              }
                                              diagram={
                                                familyGroupSlot
                                                  ? familyGroupSlot.diagram
                                                  : lfResult?.ok
                                                    ? {
                                                        printableWidthCm:
                                                          lfResult.layout.printableWidthCm,
                                                        totalAlongCm:
                                                          lfResult.layout.totalAlongCm,
                                                        placements:
                                                          lfResult.layout.placements,
                                                      }
                                                    : undefined
                                              }
                                            />
                                          </div>
                                    </>
                                  );
                                  })()
                                  )}
                                </div>
                              )}
                              {a.productType === "sticker_sheet" && a.sticker && (
                                <StickerSheetRowFields
                                  draft={a.sticker}
                                  copiesStr={a.copiesStr}
                                  paper={a.bcSheetPaperId ? (bcPaperById.get(a.bcSheetPaperId) ?? null) : null}
                                  pricing={bcSlotPricing(a, bcPaperById)}
                                  layout={bcSlotLayout(a, bcPaperById)?.layout ?? null}
                                  settings={wizardStickerSettings}
                                  artworkFile={isBulkSlot(s) ? null : (s.file ?? null)}
                                  pooled={isPooledStickerSlot(s, a) ? pooledStickerRowFiles(s) : null}
                                  mixed={stickerRowMixedLayout(a)}
                                  onChange={(patch) => updateSlot(s.id, patch)}
                                  onAutoCut={(resolved, parts) => applyStickerAutoCut(s.id, resolved, parts)}
                                  t={t}
                                  hideStock={dealerMode}
                                  dealerView={dealerMode}
                                  manualTotalMdl={parsedLinePriceMdl(a.linePriceStr)}
                                />
                              )}
                              {a.cardPackLocked ? (
                                <p className="rounded-md bg-gray-50 px-2 py-1.5 text-xs text-gray-700" data-testid="card-pack-locked">
                                  {s.photoPack ? t.photoCrop.staff.photoPack.note : t.postcardPack.dealerLocked}
                                </p>
                              ) : null}
                              {s.photoPack ? (
                                <Button type="button" variant="outline" className="h-9 self-start px-3 text-sm" onClick={() => setPhotoPackFor(s.id)} data-testid="photo-pack-open">
                                  {t.photoCrop.staff.photoPack.open}
                                </Button>
                              ) : null}
                              {s.photoPackMissing ? (
                                <p role="status" className="text-xs font-medium text-amber-800" data-testid="photo-pack-missing">
                                  {t.photoCrop.staff.photoPack.missing(s.photoPackMissing)}
                                </p>
                              ) : null}
                              {isSheetProductType(a.productType) && a.productType !== "sticker_sheet" && !a.cardPackLocked && (
                                <AdminBusinessCardRowFields
                                  productType={a.productType}
                                  assign={a}
                                  papers={a.productType === "postcard" ? postcardPaperItems : bcPaperItems}
                                  pricing={bcSlotPricing(a, bcPaperById)}
                                  cardsPerSheet={
                                    bcSlotLayout(a, bcPaperById)?.layout
                                      .cardsPerSheet ?? 0
                                  }
                                  packQuantities={
                                    a.productType === "business_card" && a.lfCustomerType === "retail"
                                      ? SHOP_BC_PACKS
                                      : undefined
                                  }
                                  onCustomSizeCommit={() => {
                                    const refit = bcWithWholeSheetQuantity(
                                      a,
                                      bcPaperById,
                                      "refit",
                                    );
                                    if (refit !== a) {
                                      updateSlot(s.id, {
                                        copiesStr: refit.copiesStr,
                                      });
                                    }
                                  }}
                                  frontArtwork={bcArtworkVerdict(
                                    bcArtworkKeys(s, a).front,
                                    a,
                                    bcArtworkSizes,
                                  )}
                                  backArtwork={bcArtworkVerdict(
                                    bcArtworkKeys(s, a).back,
                                    a,
                                    bcArtworkSizes,
                                  )}
                                  onChange={(patch) =>
                                    updateSlot(
                                      s.id,
                                      // A folded A5 is creased: picking it starts with one line.
                                      a.productType === "postcard" &&
                                        a.postcard &&
                                        patch.bcPresetId === POSTCARD_FOLDED_PRESET_ID &&
                                        a.postcard.creaseLines === 0
                                        ? { ...patch, postcard: { ...a.postcard, creaseLines: 1 } }
                                        : cardPack && patch.bcSheetPaperId !== undefined
                                          ? { ...patch, cardPack: { ...cardPack, paperChosen: true } }
                                          : patch,
                                    )
                                  }
                                  t={t}
                                  dealerView={dealerMode}
                                  manualTotalMdl={parsedLinePriceMdl(a.linePriceStr)}
                                  hideSize={a.productType === "postcard" && a.postcard?.wholeSheet === true}
                                  hideSides={cardPack != null}
                                  backExactSize={exactSizeFor(a, null)}
                                  metaEndpoint={dealerMode ? CABINET_FILE_META_ENDPOINT : undefined}
                                  hideSummary={a.productType === "postcard"}
                                  before={
                                    a.productType === "postcard" && a.postcard ? (
                                      <PostcardPurposeFields
                                        draft={a.postcard}
                                        onChange={(postcard) => {
                                          // A purpose starts with its usual size (only when it changes).
                                          // A pack's size comes from its files.
                                          const preset =
                                            !cardPack && postcard.purpose !== a.postcard!.purpose
                                              ? POSTCARD_PURPOSE_DEFAULT_PRESET[postcard.purpose]
                                              : null;
                                          updateSlot(s.id, preset ? { postcard, bcPresetId: preset } : { postcard });
                                        }}
                                        t={t}
                                      />
                                    ) : null
                                  }
                                  after={
                                    a.productType === "postcard" && a.postcard ? (
                                      <PostcardFinishingFields
                                        draft={a.postcard}
                                        format={postcardEffectiveFormat(
                                          a,
                                          a.bcSheetPaperId ? bcPaperById.get(a.bcSheetPaperId) : null,
                                        )}
                                        layout={bcSlotLayout(a, bcPaperById)?.layout ?? null}
                                        pricing={bcSlotPricing(a, bcPaperById)}
                                        paper={a.bcSheetPaperId ? (bcPaperById.get(a.bcSheetPaperId) ?? null) : null}
                                        settings={wizardPostcardSettings}
                                        artworkFile={s.file ?? null}
                                        isPack={cardPack != null}
                                        books={(cardPack && postcardAssemblyFacts(cardPackData(cardPack))) || null}
                                        sizeMissing={a.bcPresetId === "custom" && !(a.bcTrimWidthStr.trim() && a.bcTrimHeightStr.trim())}
                                        onChange={(postcard) => updateSlot(s.id, { postcard })}
                                        t={t}
                                        dealerView={dealerMode}
                                        manualTotalMdl={parsedLinePriceMdl(a.linePriceStr)}
                                      />
                                    ) : a.productType === "flyer" ? (
                                      <FlyerLaminationField
                                        value={a.flyerLamination ?? "none"}
                                        onChange={(flyerLamination) => updateSlot(s.id, { flyerLamination })}
                                        t={t}
                                      />
                                    ) : null
                                  }
                                />
                              )}
                              {a.productType === "dtf_apparel" && a.dtf && (
                                <DtfLineEditor
                                  value={a.dtf}
                                  onChange={(dtf) => updateSlot(s.id, { dtf })}
                                  catalog={dtfCatalog}
                                  hideCosts={dealerMode}
                                  showSourceToggle={false}
                                  pickerItems={stockEntries}
                                  onOpenGarmentPicker={() => {
                                    const st: RowMenuState = slotMenuState(a);
                                    setStockPicker({ slotId: s.id, category: st.kind === "stock" ? st.entry.categoryCode : null });
                                  }}
                                  quote={dtfSlotQuote(a, dtfCatalog) ?? { ok: false, code: "dtf_incomplete" }}
                                  customerType={a.lfCustomerType}
                                  layoutChoices={slots.flatMap((o, oi) => {
                                    const oa = assignBySlot[o.id];
                                    if (o.id === s.id || oa?.productType !== "dtf_apparel" || !oa.dtf) return [];
                                    const g = dtfCatalog.garments.find((x) => x.id === oa.dtf?.garmentProductId);
                                    return [{ id: o.id, position: oi + 1, label: g ? `${g.name} ${g.colorName}`.trim() : null }];
                                  })}
                                  sameLayoutAs={
                                    a.dtf.layoutKey
                                      ? (slots.find(
                                          (o) => o.id !== s.id && assignBySlot[o.id]?.dtf?.layoutKey === a.dtf?.layoutKey,
                                        )?.id ?? null)
                                      : null
                                  }
                                  onSameLayoutChange={(otherId) => setDtfSameLayout(s.id, otherId)}
                                  renderZoneFile={a.giftSet ? undefined : (zone) => renderSlotZoneFile(s, a, zone)}
                                  canRemoveZone={a.giftSet ? undefined : (zoneId) => canRemoveSlotZone(s, a, zoneId)}
                                  t={t}
                                  locale={locale}
                                />
                              )}
                              {a.productType === "uv_print" && a.uv && (
                                <UvLineEditor
                                  customerType={a.lfCustomerType}
                                  value={a.uv}
                                  onChange={(uv) => {
                                    if (uv.quantityStr !== a.uv?.quantityStr) markQuantityAnswered(s.id);
                                    updateSlot(s.id, { uv });
                                  }}
                                  catalog={uvCatalog}
                                  hideCosts={dealerMode}
                                  onOpenItemPicker={() => {
                                    const st: RowMenuState = slotMenuState(a);
                                    setStockPicker({ slotId: s.id, category: st.kind === "stock" ? st.entry.categoryCode : null });
                                  }}
                                  quote={uvSlotQuote(a, uvCatalog) ?? { ok: false, code: "uv_incomplete" }}
                                  t={t}
                                  locale={locale}
                                  costsIncludeVat={printEconomics?.purchaseCostsIncludeVat ?? true}
                                  requireItemDetails={dealerMode && !a.giftSet}
                                  manualPrice={!dealerMode && parsedLinePriceMdl(a.linePriceStr) !== null}
                                  renderZoneFile={a.giftSet ? undefined : (zone) => renderSlotZoneFile(s, a, zone)}
                                  canRemoveZone={a.giftSet ? undefined : (zoneId) => canRemoveSlotZone(s, a, zoneId)}
                                  artwork={{
                                    file: s.file ?? null,
                                    url: s.existingFile
                                      ? dealerMode
                                        ? `/api/cabinet/files/${s.existingFile.id}/preview`
                                        : `/api/preview/${s.existingFile.id}`
                                      : null,
                                    fileName: s.existingFile?.fileName ?? null,
                                  }}
                                />
                              )}
                              {a.productType === "sublimation_print" && a.sublimation && (
                                <SublimationLineEditor
                                  customerType={a.lfCustomerType}
                                  value={a.sublimation}
                                  onChange={(sublimation) => {
                                    if (sublimation.quantityStr !== a.sublimation?.quantityStr) markQuantityAnswered(s.id);
                                    updateSlot(s.id, { sublimation });
                                  }}
                                  catalog={sublimationCatalog}
                                  hideCosts={dealerMode}
                                  hideSecondSide={a.giftSet != null}
                                  manualPrice={!dealerMode && parsedLinePriceMdl(a.linePriceStr) !== null}
                                  renderArtworkNotes={(side) => renderPillowArtworkNotes(s, a, side)}
                                  renderSideFile={a.giftSet ? undefined : (side) => renderSlotZoneFile(s, a, { id: side })}
                                  quote={
                                    sublimationSlotQuote(a, sublimationCatalog) ?? { ok: false, code: "subl_incomplete" }
                                  }
                                  t={t}
                                  locale={locale}
                                  costsIncludeVat={printEconomics?.purchaseCostsIncludeVat ?? true}
                                  onOpenItemPicker={() => {
                                    const st: RowMenuState = slotMenuState(a);
                                    setStockPicker({ slotId: s.id, category: st.kind === "stock" ? st.entry.categoryCode : null });
                                  }}
                                />
                              )}
                              {a.productType === "paper_print" &&
                                !untypedSlotIds.has(s.id) &&
                                a.paperPrint?.magnet && (
                                  <AdminMagnetRowFields
                                    value={a.paperPrint.magnet}
                                    onChange={(magnet) => updateSlot(s.id, { paperPrint: magnetPaperPrint(magnet) })}
                                    t={t}
                                  />
                                )}
                              {a.productType === "paper_print" &&
                                !untypedSlotIds.has(s.id) &&
                                a.paperPrint &&
                                !a.paperPrint.magnet && (
                                  <AdminPaperRowFields
                                    value={a.paperPrint}
                                    onChange={(pp) =>
                                      updateSlot(s.id, { paperPrint: pp })
                                    }
                                    offerPhoto={!dealerMode && !shopEdit && slotMayBePhoto(s)}
                                    t={t}
                                  />
                                )}
                              {goodsRow && a.stockItem && (
                                <StockGoodsRowFields
                                  value={a.stockItem}
                                  item={goodsById.get(a.stockItem.variantId)}
                                  left={goodsLeft(s.id, a)}
                                  quantity={parseAdminCopiesInput(a.copiesStr) ?? 0}
                                  readOnly={goodsLocked}
                                  onOpenPicker={() => setGoodsPicker(s.id)}
                                  onComment={(comment) => updateSlot(s.id, { stockItem: { ...a.stockItem!, comment } })}
                                  t={t}
                                  locale={locale}
                                />
                              )}
                              {a.productType === CUSTOM_ITEM_PRODUCT_TYPE && (
                                <div data-testid="custom-item-fields" className="mt-1.5 flex min-w-0 flex-col gap-1.5">
                                  <input
                                    type="text"
                                    data-testid="custom-item-name"
                                    maxLength={CUSTOM_ITEM_NAME_MAX}
                                    aria-label={t.pricePending.nameLabel}
                                    placeholder={`${t.pricePending.nameLabel}: ${t.pricePending.namePlaceholder}`}
                                    className="w-full min-w-0 rounded-md border border-gray-300 px-2 py-1 text-sm text-gray-900 placeholder:text-gray-400"
                                    value={a.customItem?.name ?? ""}
                                    onChange={(e) =>
                                      updateSlot(s.id, {
                                        customItem: { name: e.target.value, comment: a.customItem?.comment ?? "" },
                                      })
                                    }
                                  />
                                  <textarea
                                    data-testid="custom-item-comment"
                                    rows={2}
                                    maxLength={CUSTOM_ITEM_COMMENT_MAX}
                                    aria-label={t.pricePending.commentLabel}
                                    placeholder={`${t.pricePending.commentLabel}: ${t.pricePending.commentPlaceholder}`}
                                    className="w-full min-w-0 resize-y rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-900 placeholder:text-gray-400"
                                    value={a.customItem?.comment ?? ""}
                                    onChange={(e) =>
                                      updateSlot(s.id, {
                                        customItem: { name: a.customItem?.name ?? "", comment: e.target.value },
                                      })
                                    }
                                  />
                                  <p className="text-[11px] leading-tight text-gray-500">
                                    {t.pricePending.fileOptional}
                                    {dealerMode
                                      ? parsedLinePriceMdl(a.linePriceStr) === null
                                        ? ` · ${t.pricePending.studioPrices}`
                                        : ""
                                      : ` · ${t.pricePending.staffCustomHint}`}
                                  </p>
                                </div>
                              )}
                            </td>
                            <td className="min-w-0 px-1 py-2 align-top text-center tabular-nums">
                              <div className="flex flex-col items-center gap-0.5">
                                {dealerMode ? (
                                  <span className="py-1 text-[13px] font-medium tabular-nums text-gray-900">
                                    {(() => {
                                      const total: number = slotLineTotalMdl(s.id);
                                      if (total > 0) return formatAmountMdl(total, t.admin.currency);
                                      return slotHasNoPrice(s.id) ? (
                                        <span className="text-[11px] font-normal leading-tight text-gray-500">
                                          {t.cabinet.newOrder.studioPricesLine}
                                        </span>
                                      ) : (
                                        "—"
                                      );
                                    })()}
                                  </span>
                                ) : (
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  autoComplete="off"
                                  maxLength={12}
                                  aria-label={t.admin.price}
                                  placeholder={pricePlaceholder}
                                  className="w-full min-w-[4.75rem] max-w-[8rem] rounded-md border border-gray-300 px-2 py-1 text-center text-[13px] font-medium tabular-nums text-gray-900 placeholder:text-gray-400"
                                  value={a.linePriceStr}
                                  onChange={(e) =>
                                    updateSlot(s.id, {
                                      linePriceStr: sanitizeMoneyInput(
                                        e.target.value,
                                        { maxIntegerDigits: 9 },
                                      ),
                                    })
                                  }
                                />
                                )}
                                {!dealerMode && unpricedWaits && slotHasNoPrice(s.id) && (
                                  <span
                                    data-testid="wizard-row-no-price"
                                    className="max-w-[8rem] text-[10px] font-medium leading-tight text-amber-800"
                                  >
                                    {dealerTier || staffGoodsOrder ? t.pricePending.staffNoPrice : t.orderEdit.notOnList}
                                  </span>
                                )}
                                {!dealerMode &&
                                  a.productType === "paper_print" &&
                                  (a.walkIn || a.paperPrint?.photo || a.paperPrint?.sides) &&
                                  parsedLinePriceMdl(a.linePriceStr) === null &&
                                  suggestedUnitMdl !== null && (
                                    <span data-testid="wizard-row-list-price" className="text-[10px] font-medium leading-tight text-gray-600">
                                      {t.orderEdit.listPrice(
                                        formatAmountMdl(suggestedUnitMdl, t.admin.currency),
                                        a.walkIn?.unitMdl != null && a.walkIn.unitMdl !== suggestedUnitMdl ? formatAmountMdl(a.walkIn.unitMdl, t.admin.currency) : null,
                                      )}
                                    </span>
                                  )}
                                {shopPricedRows.has(s.id) && (
                                  <span
                                    data-testid="wizard-row-shop-price"
                                    className="text-[10px] font-medium leading-tight text-sky-800"
                                  >
                                    {t.shopOrderEdit.rowShopPrice}
                                  </span>
                                )}
                                {!dealerMode &&
                                  !shopPricedRows.has(s.id) &&
                                  !isSheetProductType(a.productType) &&
                                  // «Товар со склада» always carries its price: a note only when it is not the card's.
                                  !(goodsRow && (pricePlaceholder === "" || parsedLinePriceMdl(a.linePriceStr) === Number(pricePlaceholder))) &&
                                  parsedLinePriceMdl(a.linePriceStr) != null && (
                                    // Manual price kept on qty / size changes: show the calculated one next to it.
                                    <span className="text-[10px] font-medium leading-tight text-amber-800">
                                      {(() => {
                                        const computed: number | null =
                                          pricePlaceholder !== "" && Number.isFinite(Number(pricePlaceholder))
                                            ? Number(pricePlaceholder)
                                            : null;
                                        return isManualUnitPriceType(a.productType)
                                          ? t.admin.manualUnitPriceNote(computed)
                                          : t.admin.sheetManualPriceNote(computed);
                                      })()}
                                    </span>
                                  )}
                                {lfBillingRollWidthM !== null && (
                                  <>
                                    <span className="text-[10px] leading-tight text-gray-500">
                                      {t.cabinet.newOrder.lfBillingRollHint(lfBillingRollWidthM)}
                                    </span>
                                    {lfBillingMaterialName !== null && lfBillingDimsW !== null && lfBillingDimsH !== null && (
                                      <span className="text-[10px] leading-tight text-gray-500">
                                        {t.cabinet.newOrder.lfBillingMaterialHint(
                                          lfBillingMaterialName,
                                          lfBillingDimsW,
                                          lfBillingDimsH
                                        )}
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                            <td className="max-w-[4.75rem] px-1 py-2 align-top text-center">
                              <input
                                inputMode="numeric"
                                autoComplete="off"
                                maxLength={a.productType === "sticker_sheet" || goodsRow ? 6 : a.productType === "flyer" || a.productType === "postcard" ? 5 : 4}
                                readOnly={
                                  a.productType === "dtf_apparel" ||
                                  a.productType === "uv_print" ||
                                  a.productType === "sublimation_print" ||
                                  Boolean(a.cardPack || a.cardPackLocked) ||
                                  goodsLocked ||
                                  isBulkSlot(s)
                                }
                                title={
                                  a.cardPack
                                    ? `${t.postcardPack.designs(a.cardPack.cards.length)} · ${t.postcardPack.pieces(cardPackPieces(a.cardPack))}`
                                    : isPooledStickerSlot(s, a)
                                    ? t.admin.stickerSheet.pooledTotal(slotBulkCount(s), slotStickerPackPieces(s, a))
                                    : isBulkSlot(s)
                                    ? s.lfPackCopies
                                      ? t.admin.newOrderPage.lfBulk.ownCopiesNote(slotLfPackPieces(s))
                                      : t.admin.newOrderPage.lfBulk.quantityTitle
                                    : a.productType === CUSTOM_ITEM_PRODUCT_TYPE
                                      ? t.pricePending.quantityLabel
                                      : undefined
                                }
                                aria-label={a.productType === CUSTOM_ITEM_PRODUCT_TYPE ? t.pricePending.quantityLabel : undefined}
                                className={cn(
                                  "mx-auto block w-full min-w-[3.75rem] max-w-[4.5rem] rounded-md border border-gray-300 px-2 py-1 text-center text-sm tabular-nums",
                                  (a.productType === "dtf_apparel" ||
                                    a.productType === "uv_print" ||
                                    a.productType === "sublimation_print" ||
                                    Boolean(a.cardPack || a.cardPackLocked) ||
                                    goodsLocked ||
                                    isBulkSlot(s)) &&
                                    "bg-gray-50 text-gray-500",
                                )}
                                value={
                                  isPooledStickerSlot(s, a)
                                    ? String(slotStickerPackPieces(s, a))
                                    : isBulkSlot(s)
                                      ? String(slotLfPackPieces(s))
                                      : a.copiesStr
                                }
                                onChange={(e) => {
                                  markQuantityAnswered(s.id);
                                  updateSlot(s.id, {
                                    // Digits only: letters made the row drop out of the total.
                                    copiesStr: e.target.value.replace(/\D/g, ""),
                                  });
                                }}
                                onBlur={() => {
                                  if (!isSheetProductType(a.productType)) return;
                                  const rounded = bcWithWholeSheetQuantity(
                                    a,
                                    bcPaperById,
                                    "round_up",
                                  );
                                  if (rounded !== a) {
                                    updateSlot(s.id, {
                                      copiesStr: rounded.copiesStr,
                                    });
                                  }
                                }}
                              />
                              {a.productType === CUSTOM_ITEM_PRODUCT_TYPE || goodsRow ? (
                                <span className="mt-0.5 block text-[10px] leading-tight text-gray-500">
                                  {t.pricePending.quantityLabel}
                                </span>
                              ) : null}
                            </td>
                            <td className="py-2 text-right align-top">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className={cn(
                                  adminTableOutlineIconButtonClass,
                                  "border-red-100 text-red-600 hover:border-red-200 hover:bg-red-50 hover:text-red-700",
                                )}
                                aria-label={
                                  t.admin.newOrderPage.removeFileAriaLabel
                                }
                                onClick={() => removeSlot(s.id)}
                              >
                                <Trash2
                                  className="h-4 w-4 shrink-0"
                                  aria-hidden
                                />
                              </Button>
                            </td>
                          </tr>
                          {hasNameHints ? (
                            <tr className="border-b border-gray-100">
                              <td colSpan={6} className="pb-3">
                                <LineNameHints
                                  id={`line-name-hints-${s.id}`}
                                  t={t}
                                  quantity={quantityHint}
                                  highlighted={quantityNudge > 0 && openQuantityRows[0]?.id === s.id}
                                  onSetQuantity={(n) => setRowQuantity(s.id, n)}
                                  typeHints={rowHint === "type" ? typeHints : []}
                                  onSwitchType={(target) =>
                                    typeHints[0]?.calendar
                                      ? void openRowAsPack(s.id, { binding: "spiral", edge: "top" })
                                      : // An archive becomes cards only as a pack: one design cannot be printed from it.
                                        target === "postcard" && archiveName
                                        ? void openRowAsPack(s.id)
                                        : applyTypeHint(s.id, target)
                                  }
                                  onDismissType={() => setDismissedTypeHints((prev) => new Set(prev).add(s.id))}
                                  paper={paperHint}
                                  onSetPaper={(paperType) =>
                                    a.paperPrint && updateSlot(s.id, { paperPrint: { ...a.paperPrint, paperType } })
                                  }
                                  onKeepPaper={() => setDismissedPaperHints((prev) => new Set(prev).add(s.id))}
                                />
                              </td>
                            </tr>
                          ) : null}
                          {cardPack ? (
                            <tr className="border-b border-gray-100">
                              <td colSpan={6} className="pb-3">
                                <PostcardPackEditor
                                  draft={cardPack}
                                  onChange={(next) => updateSlot(s.id, { cardPack: next })}
                                  trim={bcAssignTrimSize(a)}
                                  quotes={cardPackQuotes(a, bcPaperById)}
                                  shownTotalMdl={cardPackShownTotalMdl(a, bcPaperById)}
                                  manualPrice={parsedLinePriceMdl(a.linePriceStr) != null}
                                  paperGsmMissing={
                                    cardPack.names?.gsm != null &&
                                    sheetPaperForHint(bcPaperItems, cardPack.names.gsm, "") == null
                                      ? cardPack.names.gsm
                                      : null
                                  }
                                  check={cardPackChecks.get(s.id) ?? { problems: [], pending: 0, total: 0 }}
                                  factOf={packFactOf}
                                  t={t}
                                />
                              </td>
                            </tr>
                          ) : null}
                          </Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-gray-200 bg-gray-50/30">
                        <td colSpan={3} className="py-2 pl-3" aria-hidden />
                        <td className="min-w-0 px-1 py-2 align-middle text-center tabular-nums">
                          <div
                            className="mx-auto inline-block rounded-xl border border-gray-200 bg-gray-50/80 px-3 py-2.5 text-center"
                            aria-label={t.admin.newOrderPage.catalogLinesTotal}
                          >
                            <p className="text-base font-semibold tabular-nums text-gray-950 sm:text-lg">
                              {orderLinesSubtotalMdl > 0
                                ? `${formatAmountMdl(
                                    orderLinesSubtotalMdl,
                                    t.admin.currency,
                                  )}${partialLineSum ? " +" : ""}`
                                : "—"}
                            </p>
                            {partialLineSum && (
                              <p data-testid="wizard-partial-sum" className="mt-1 max-w-[14rem] text-[11px] font-normal leading-tight text-gray-500">
                                {!dealerMode
                                  ? staffNoPriceGuard && customer.priceStr.trim() === ""
                                    ? t.pricePending.staffNoPrice
                                    : t.pricePending.partialTotal
                                  : orderLinesSubtotalMdl > 0
                                    ? t.cabinet.newOrder.wizardTotalPartial
                                    : t.cabinet.newOrder.studioPricesLine}
                              </p>
                            )}
                            {dealerPriceNowMdl != null &&
                            (partialLineSum || Math.abs(dealerPriceNowMdl - orderLinesSubtotalMdl) >= 0.005) ? (
                              <p data-testid="dealer-price-now" className="mt-1 max-w-[14rem] text-[11px] font-normal leading-tight text-gray-500">
                                {t.orderEdit.dealerPriceNow(formatAmountMdl(dealerPriceNowMdl, t.admin.currency))}
                              </p>
                            ) : null}
                          </div>
                        </td>
                        <td colSpan={2} className="py-2 pr-3" aria-hidden />
                      </tr>
                    </tfoot>
                  </table>
                  {!dealerMode &&
                  printEconomics &&
                  (printEconomics.minimumOrderPriceMdl ?? 0) > 0 &&
                  orderLinesSubtotalMdl > 0 &&
                  orderLinesSubtotalMdl < (printEconomics.minimumOrderPriceMdl ?? 0) ? (
                    <p className="mt-2 text-center text-xs text-amber-800">
                      {t.admin.newOrderPage.lfMinimumOrderWarning(
                        printEconomics.minimumOrderPriceMdl ?? 0,
                      )}
                    </p>
                  ) : null}
                </div>
              </div>
            )}
          </>
        )}

        {step === "crop" && (
          <WizardPhotoStep
            photos={photoRows.photos}
            onChange={photoRows.decide}
            confirm={
              <Button onClick={goNext} disabled={photoRows.waiting}>
                {t.photoCrop.staff.confirmAll}
              </Button>
            }
          />
        )}
        {step === "confirm" && (
          <MultiConfirmStep
            t={t}
            editing={Boolean(editOrderId)}
            customer={customer}
            lines={lineSummaries()}
            dealerQuote={dealerMode ? dealerQuote : null}
            dealerUrgent={dealerUrgent}
            onDealerUrgentChange={setDealerUrgent}
            staffUrgencyFeeMdl={staffUrgencyOfferFeeMdl}
            shopPrice={shopEdit}
            lineSumApartMdl={lineSumApartMdl}
            onUseLineSum={takeLineSum}
          />
        )}
        {step === "confirm" ? unconfirmedPacks() : null}

        {editLoadError && (
          <p className="mt-4 text-sm text-red-600 text-center">
            {editLoadError === DEALER_ORDER_LOCKED_CODE ? t.dealerOrder.lockedNow : editLoadError}
          </p>
        )}
        {error && (
          <p ref={errorTextRef} className="mt-4 text-sm text-red-500 text-center">{error}</p>
        )}
        {error && unpreparedPhoto && !submitting ? (
          <div className="mt-2 text-center">
            <Button variant="outline" size="sm" onClick={sendUnpreparedAsIs} data-testid="photo-send-as-is">
              {t.photoCrop.staff.sendAsIs}
            </Button>
          </div>
        ) : null}

        {step === "confirm" && uploadPhase !== "idle" && (
          <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-gray-700">
                {uploadPhase === "creating"
                  ? editOrderId
                    ? t.admin.editOrderPage.saving
                    : t.admin.creatingOrder
                  : t.admin.newOrderPage.uploadProgressTitle}
              </span>
              {Object.keys(uploadStatuses).length > 0 && (
                <span className="text-xs text-gray-500 whitespace-nowrap">
                  {t.admin.newOrderPage.uploadProgressCount(
                    Object.values(uploadStatuses).filter((s) => s === "done")
                      .length,
                    Object.keys(uploadStatuses).length,
                  )}
                </span>
              )}
            </div>
            {Object.keys(uploadStatuses).length > 0 && (
              <ul className="space-y-1.5">
                {slots
                  .filter((s) => uploadStatuses[s.id] !== undefined)
                  .map((s) => {
                    const st = uploadStatuses[s.id] ?? "pending";
                    return (
                      <li
                        key={s.id}
                        className="flex items-center gap-2 text-sm"
                      >
                        {st === "done" ? (
                          <Check className="h-4 w-4 flex-shrink-0 text-green-600" />
                        ) : st === "uploading" ? (
                          <Loader2 className="h-4 w-4 flex-shrink-0 animate-spin text-gray-500" />
                        ) : st === "error" ? (
                          <span className="h-2 w-2 flex-shrink-0 rounded-full bg-red-500" />
                        ) : (
                          <span className="h-2 w-2 flex-shrink-0 rounded-full bg-gray-300" />
                        )}
                        <span
                          className={`truncate ${
                            st === "done"
                              ? "text-gray-500"
                              : st === "error"
                                ? "text-red-600"
                                : "text-gray-700"
                          }`}
                        >
                          {slotArtworkName(s) ?? "—"}
                        </span>
                        {bulkProgress[s.id] ? (
                          <span className="ml-auto shrink-0 text-xs tabular-nums text-gray-500" data-testid="lf-bulk-progress">
                            {t.admin.newOrderPage.lfBulk.progress(bulkProgress[s.id]!.done, bulkProgress[s.id]!.total)}
                          </span>
                        ) : null}
                      </li>
                    );
                  })}
              </ul>
            )}
          </div>
        )}

        {step === "files" && quantityNudge > 0 && openQuantityRows.length > 0 ? (
          <p
            role="alert"
            data-testid="name-quantity-blocked"
            className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950 sm:ml-auto sm:w-fit"
          >
            {t.admin.newOrderPage.nameHint.blocked(openQuantityRows.length)}
          </p>
        ) : null}

        {step !== "confirm" && !submitting && (() => {
          const blockers: string[] = advanceBlockers();
          if (blockers.length === 0) return null;
          return (
            <div
              role="status"
              className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 sm:ml-auto sm:max-w-xl"
            >
              <p className="font-medium">{t.admin.newOrderPage.advanceBlockersTitle}</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {blockers.slice(0, 6).map((b, i) => (
                  <li key={i} className="break-words">{b}</li>
                ))}
                {blockers.length > 6 && <li>…</li>}
              </ul>
            </div>
          );
        })()}

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {stepIndex > 0 && (
              <Button variant="outline" onClick={goBack} disabled={submitting}>
                {t.admin.newOrderPage.back}
              </Button>
            )}
          </div>
          <div className="flex items-center gap-2 sm:justify-end">
            {step !== "confirm" ? (
              <Button
                onClick={goNext}
                disabled={
                  // An open quantity question keeps it clickable: the click leads to the question.
                  (!canAdvance() && openQuantityRows.length === 0) ||
                  (step === "crop" && photoRows.waiting) ||
                  submitting ||
                  Boolean(editOrderId && editPageBlocking)
                }
              >
                {step === "crop" ? t.photoCrop.staff.confirmAll : t.admin.newOrderPage.next}
              </Button>
            ) : (
              <Button
                size="lg"
                onClick={handleSubmit}
                disabled={
                  !canAdvance() ||
                  submitting ||
                  Boolean(editOrderId && editPageBlocking)
                }
              >
                {submitting && (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                )}
                {submitting
                  ? editOrderId
                    ? t.admin.editOrderPage.saving
                    : t.admin.creatingOrder
                  : editOrderId
                    ? t.admin.editOrderPage.save
                    : t.admin.createOrder}
              </Button>
            )}
          </div>
        </div>
        {editPageBlocking ? (
          <div
            role="status"
            aria-live="polite"
            aria-busy="true"
            className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 rounded-2xl bg-white/95 text-gray-500"
          >
            <Loader2 className="h-8 w-8 animate-spin" aria-hidden />
            <span className="text-sm text-gray-600">{t.common.loading}</span>
          </div>
        ) : null}
      </div>
    </div>
      {step === "files" && packSlot?.photoPack ? (
        <PhotoPackDialog
          key={packSlot.id}
          photos={[...packSlot.photoPack].sort((x, y) => x.fileName.localeCompare(y.fileName, undefined, { numeric: true })).map((f) => ({
            id: f.id,
            fileName: f.fileName,
            copies: f.copies,
            thumb: f.isLink ? null : dealerMode ? `/api/cabinet/files/${f.id}/preview` : `/api/admin/library/order-file-thumb/${f.id}`,
          }))}
          onClose={() => setPhotoPackFor(null)}
          onDone={(left) => {
            changePhotoPack(packSlot.id, left);
            setPhotoPackFor(null);
          }}
        />
      ) : null}
      {step === "files" && framing ? (
        <PhotoCropEditor
          photos={[framing]}
          index={0}
          texts={{ ...t.photoCrop, asIs: t.photoCrop.staff.asIs }}
          skin={WALK_IN_CROP_SKIN}
          onIndex={() => undefined}
          onChange={photoRows.frame}
          onClose={() => setFramingId(null)}
        />
      ) : null}
      {libraryPickFor !== null ? (
        <LibraryPickerDialog
          usedKeys={libraryKeysInOrder}
          clientId={customer.selectedClient?.id ?? null}
          clientName={
            customer.selectedClient
              ? customer.selectedClient.companyName || customer.selectedClient.personName || customer.selectedClient.phone
              : null
          }
          onClose={() => setLibraryPickFor(null)}
          onPick={pickFromLibrary}
        />
      ) : null}
      <StockItemPickerModal
        open={stockPicker !== null}
        onClose={() => setStockPicker(null)}
        items={stockEntries}
        initialCategory={stockPicker?.category ?? null}
        value={(() => {
          if (stockPicker?.slotId === null) return bulkPick?.kind === "stock" ? bulkPick.entryId : null;
          const row = stockPicker ? assignBySlot[stockPicker.slotId] : undefined;
          const st: RowMenuState | null = row ? slotMenuState(row) : null;
          return st?.kind === "stock" ? st.entry.id : null;
        })()}
        onPick={(id) => {
          if (!stockPicker) return;
          const slotId = stockPicker.slotId;
          if (slotId === null) {
            applyBulkPick({ kind: "stock", entryId: id });
            return;
          }
          guardSetRowChange(slotId, { productType: stockEntryDesigner(id), stockItem: true }, () => pickSlotStockItem(slotId, id));
        }}
        customerType={customer.customerType}
        t={t}
        locale={locale}
      />
      <StockItemPickerModal
        open={goodsPicker !== null}
        onClose={() => setGoodsPicker(null)}
        items={goodsPickerItems}
        value={goodsPicker ? (assignBySlot[goodsPicker]?.stockItem?.variantId ?? null) : null}
        onPick={(id) => {
          const target = goodsPicker;
          if (!target) return;
          if (target === "new") pickGoods(target, id);
          else guardSetRowChange(target, null, () => pickGoods(target, id));
        }}
        customerType={customer.customerType}
        t={t}
        locale={locale}
      />
      <GiftSetPickerModal
        open={giftSetPicker !== null}
        onClose={() => setGiftSetPicker(null)}
        templates={giftSetTemplates}
        catalogs={giftSetCatalogs}
        customerType={dealerMode ? "dealer" : customer.customerType}
        hideStock={dealerMode}
        templateImages={giftSetTemplateImages}
        reserved={giftSetPicker !== null ? giftSetReservedFor(null) : new Map()}
        boxStock={bootstrap.giftSetBoxStock}
        onPick={(template, choice) => {
          const slotId = giftSetPicker;
          // The row may have gone meanwhile (it never does while the cards are open, but stay safe).
          if (slotId && assignBySlot[slotId] && !assignBySlot[slotId]!.giftSet) applyGiftSet(slotId, template, choice);
        }}
        t={t}
        locale={locale}
      />
      {giftSetDialog ? (
        <GiftSetDialog
          templates={giftSetTemplates}
          catalogs={giftSetCatalogs}
          customerType={dealerMode ? "dealer" : customer.customerType}
          allowManualPrice={!dealerMode}
          initial={giftSetDialog.initial}
          savedPrice={assignBySlot[giftSetDialog.slotId]?.giftSet?.savedPrice ?? null}
          savedReady={assignBySlot[giftSetDialog.slotId]?.giftSet?.savedReady ?? null}
          hideStock={dealerMode}
          reserved={giftSetReservedFor(assignBySlot[giftSetDialog.slotId]?.giftSet?.groupId ?? null)}
          boxStock={bootstrap.giftSetBoxStock}
          boxNames={bootstrap.giftSetBoxNames}
          boxImages={bootstrap.giftSetBoxImages}
          t={t}
          onClose={() => setGiftSetDialog(null)}
          onApply={(template, choice) => {
            applyGiftSet(giftSetDialog.slotId, template, choice);
            setGiftSetDialog(null);
          }}
        />
      ) : null}
    </>
  );
}

function StepProgress({
  current,
  total,
  labels,
  formatLine,
}: {
  current: number;
  total: number;
  labels: string[];
  formatLine: (current: number, total: number) => string;
}) {
  const pct = total > 0 ? (current / total) * 100 : 0;
  const stepName = labels[current - 1] ?? "";
  const line = `${formatLine(current, total)} — ${stepName}`;

  return (
    <div className="space-y-2">
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-gray-200"
        role="progressbar"
        aria-valuenow={current}
        aria-valuemin={1}
        aria-valuemax={total}
        aria-label={line}
      >
        <div
          className="h-full rounded-full bg-gold transition-[width] duration-300 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>
      <p
        className="text-center text-[11px] sm:text-xs text-gray-600"
        aria-live="polite"
      >
        {line}
      </p>
    </div>
  );
}

type DealerQuoteState =
  | { status: "idle" | "loading" | "failed" }
  | {
      status: "ok";
      totalMdl: number | null;
      /** Lines only, without the urgency fee. */
      goodsTotalMdl: number | null;
      lineTotalsMdl: (number | null)[];
      /** Edit: the positions are as they were, the order keeps its price. */
      priceKept: boolean;
      urgency: DealerUrgencyQuote;
    };

/** Fee the order carries when the checkbox is on: the frozen one (already urgent) or today's rate. */
function dealerUrgencyFeeFor(urgency: DealerUrgencyQuote): number {
  if (urgency.state === "dealer" && urgency.orderFeeMdl != null) return urgency.orderFeeMdl;
  return urgency.feeMdl ?? 0;
}

/** «Набор» on the confirm step: the set header (first row of a set) and the item. */
interface ConfirmSetInfo {
  first: boolean;
  label: string;
  role: string;
  note: string | null;
  /** The set's box row (no file, «входит в набор»). */
  box?: boolean;
  /** Item name (or the box SKU) and its photo / colour. */
  item?: string;
  imageUrl?: string | null;
  swatch?: string | null;
  /** No photo: box / gift icon (stock row) or notebook / pen icon (ready set row) instead of the colour dot. */
  icon?: "box" | "gift" | "notebook" | "pen";
}

/** One row of the confirm table. */
interface ConfirmLine {
  /** Two-sided sublimation: the file of each side (null = missing); replaces `name`. */
  sideFiles?: { label: string; name: string | null }[];
  id: string;
  name: string;
  product: string;
  copies: string;
  set?: ConfirmSetInfo;
  /** «Резка по контуру» merged line: rows listed together under one header. */
  cutGroup?: { first: boolean; label: string };
}

/**
 * «Срочно» of a dealer order: the dealer's own checkbox in the cabinet, and the
 * same checkbox for staff ordering for a dealer (same fee, same effect).
 */
function DealerUrgencyCheckbox({
  t,
  checked,
  feeMdl,
  onChange,
}: {
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  checked: boolean;
  feeMdl: number;
  onChange: (next: boolean) => void;
}) {
  return (
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors",
                    checked ? "border-red-300 bg-red-50/60" : "border-gray-200 hover:bg-gray-50",
                  )}
                >
                  <input
                    type="checkbox"
                    data-testid="dealer-urgent-checkbox"
                    className="mt-0.5 h-4 w-4 shrink-0 accent-red-600"
                    checked={checked}
                    onChange={(e) => onChange(e.target.checked)}
                  />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-gray-900">
                      <Flame className={cn("h-4 w-4", checked ? "text-red-600" : "text-gray-400")} aria-hidden />
                      {t.dealerUrgency.checkboxLabel}
                      <span className="font-medium tabular-nums text-gray-600">
                        {t.dealerUrgency.feeShort(feeMdl)}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-xs text-gray-500">{t.dealerUrgency.checkboxHint}</span>
                  </span>
                </label>
  );
}

function MultiConfirmStep({
  t,
  editing = false,
  customer,
  lines,
  dealerQuote = null,
  dealerUrgent = false,
  onDealerUrgentChange,
  staffUrgencyFeeMdl = null,
  shopPrice = null,
  lineSumApartMdl = null,
  onUseLineSum,
}: {
  t: ReturnType<typeof useLanguageStore.getState>["t"];
  /** Storefront order edit: the price is the lines' price; delivery / promo are added on save. */
  shopPrice?: WizardShopEdit | null;
  /** Edit mode: the button says «Сохранить», not «Создать заказ». */
  editing?: boolean;
  customer: CustomerFormValue;
  lines: ConfirmLine[];
  /** Dealer mode: server price instead of the staff contact / price block. */
  dealerQuote?: DealerQuoteState | null;
  dealerUrgent?: boolean;
  onDealerUrgentChange?: (next: boolean) => void;
  /**
   * Staff ordering for a dealer whose card offers «Срочно»: the same checkbox as
   * the dealer's (this fee, `dealerUrgent` state); null = not offered.
   */
  staffUrgencyFeeMdl?: number | null;
  /** The lines add up to this, another price than the order's (`PriceApartHint`). */
  lineSumApartMdl?: number | null;
  onUseLineSum?: () => void;
}) {
  const urgency = dealerQuote?.status === "ok" ? dealerQuote.urgency : null;
  const showUrgency = urgency != null && (urgency.available || urgency.state !== "off");
  const urgencyFee = urgency ? dealerUrgencyFeeFor(urgency) : 0;
  // Fee counted only for the dealer's own urgency (studio urgency is free).
  const feeInTotal = urgency && urgency.state !== "staff" && dealerUrgent ? urgencyFee : 0;
  const goodsTotal = dealerQuote?.status === "ok" ? dealerQuote.goodsTotalMdl : null;
  const shownTotal = goodsTotal != null ? Math.round((goodsTotal + feeInTotal) * 100) / 100 : null;
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-gray-900">
          {t.admin.newOrderPage.confirmTitle}
        </h2>
        <p className="mt-1 text-sm text-gray-500">
          {editing ? t.admin.newOrderPage.confirmHintEdit : t.admin.newOrderPage.confirmHint}
        </p>
      </div>

      <div className="overflow-x-auto rounded-xl border border-gray-200">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-gray-50 text-left text-xs text-gray-500">
              <th className="px-3 py-2">
                {t.admin.newOrderPage.confirmTableHeaderFile}
              </th>
              <th className="px-3 py-2">{t.admin.newOrderPage.stepProductLabel}</th>
              <th className="px-3 py-2 w-20">
                {t.admin.newOrderPage.confirmTableHeaderQty}
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((row) => (
              <Fragment key={row.id}>
                {row.cutGroup?.first ? (
                  <tr className="border-b border-sky-100 bg-sky-50/70" data-testid="confirm-cut-group-header">
                    <td colSpan={3} className="border-l-4 border-l-sky-400 px-3 py-1.5 text-xs font-semibold text-sky-900">
                      {row.cutGroup.label}
                    </td>
                  </tr>
                ) : null}
                {row.set?.first ? (
                  // «Набор»: one header row per set, its items (and box) in one tinted group under it.
                  <tr className="border-b border-fuchsia-100 bg-fuchsia-50/70" data-testid="confirm-set-header">
                    <td colSpan={3} className="border-l-4 border-l-fuchsia-400 px-3 py-1.5">
                      <GiftSetBadge label={row.set.label} />
                    </td>
                  </tr>
                ) : null}
                <tr className={cn("border-b border-gray-100", row.set && "bg-fuchsia-50/30")} data-testid={row.set?.box ? "confirm-set-box" : undefined}>
                  <td className={cn("max-w-xs truncate px-3 py-2", row.set && "border-l-4 border-l-fuchsia-300 pl-4", row.cutGroup && "border-l-4 border-l-sky-300 pl-4", row.set?.box && "text-gray-500")}>
                    {row.sideFiles
                      ? row.sideFiles.map((f) => (
                          <span key={f.label} className="block truncate" data-testid="confirm-side-file">
                            <span className="text-gray-500">{f.label}: </span>
                            {f.name ?? <span className="font-medium text-amber-700">{t.sublimation.workshop.sideFileMissing}</span>}
                          </span>
                        ))
                      : row.name}
                  </td>
                  <td className="px-3 py-2">
                    {row.set ? (
                      <span className="flex min-w-0 items-center gap-2">
                        <GiftSetItemThumb imageUrl={row.set.imageUrl} swatch={row.set.swatch} alt={row.set.item ?? row.set.role} size="sm" icon={row.set.icon} />
                        <span className="min-w-0">
                          <span className="block">
                            {row.set.role ? <span className="text-fuchsia-800">{row.set.role} · </span> : null}
                            {row.set.box ? row.product : row.set.item ?? row.product}
                          </span>
                          <span className="mt-0.5 block">
                            <GiftSetBadge label={row.set.label} className="text-[10px]" />
                          </span>
                        </span>
                      </span>
                    ) : (
                      row.product
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">{row.copies}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {dealerQuote ? (
        <dl className="grid grid-cols-1 gap-3 rounded-xl border border-gray-200 p-4">
          <div>
            <dt className="text-xs uppercase tracking-wide text-gray-400">
              {t.cabinet.newOrder.wizardTotalTitle}
            </dt>
            <dd className="mt-1 text-lg font-semibold tabular-nums text-gray-900">
              {dealerQuote.status === "ok" && shownTotal != null ? (
                formatAmountMdl(shownTotal, t.admin.currency)
              ) : dealerQuote.status === "ok" ? (
                (() => {
                  const known: number = dealerQuote.lineTotalsMdl.reduce<number>((sum, v) => sum + (v ?? 0), 0);
                  return known > 0
                    ? `${formatAmountMdl(known, t.admin.currency)} +`
                    : t.cabinet.newOrder.studioPricesLine;
                })()
              ) : dealerQuote.status === "failed" ? (
                "—"
              ) : (
                <span className="inline-flex items-center gap-1.5 text-sm font-normal text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {t.cabinet.newOrder.wizardTotalLoading}
                </span>
              )}
            </dd>
            {dealerQuote.status === "ok" && shownTotal != null && feeInTotal > 0 && goodsTotal != null && (
              <p data-testid="dealer-quote-breakdown" className="mt-1 text-xs tabular-nums text-gray-500">
                {t.dealerUrgency.goodsLine} {formatAmountMdl(goodsTotal, t.admin.currency)} ·{" "}
                {t.dealerUrgency.feeLine} {t.dealerUrgency.feeShort(feeInTotal)}
              </p>
            )}
            {dealerQuote.status === "ok" && dealerQuote.priceKept && (
              <p data-testid="dealer-price-kept" className="mt-1 text-xs text-gray-500">{t.orderEdit.dealerPriceKept}</p>
            )}
            {dealerQuote.status === "ok" && shownTotal == null && (
              <p className="mt-1 text-xs text-gray-500">{t.cabinet.newOrder.wizardTotalPartial}</p>
            )}
            {dealerQuote.status === "failed" && (
              <p className="mt-1 text-xs text-amber-800">{t.cabinet.newOrder.wizardTotalFailed}</p>
            )}
          </div>
          {showUrgency && urgency ? (
            <div data-testid="dealer-urgency-box">
              {urgency.state === "staff" ? (
                <p className="inline-flex items-center gap-1.5 text-sm font-medium text-red-700">
                  <Flame className="h-4 w-4" aria-hidden />
                  {t.dealerUrgency.staffSet}
                </p>
              ) : (
                <DealerUrgencyCheckbox
                  t={t}
                  checked={dealerUrgent}
                  feeMdl={urgencyFee}
                  onChange={(next) => onDealerUrgentChange?.(next)}
                />
              )}
            </div>
          ) : null}
          {customer.notes && (
            <div>
              <dt className="text-xs uppercase tracking-wide text-gray-400">
                {t.cabinet.newOrder.wizardNotesTitle}
              </dt>
              <dd className="mt-1 text-sm whitespace-pre-line text-gray-800">
                {customer.notes}
              </dd>
            </div>
          )}
        </dl>
      ) : (
      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-gray-200 p-4">
        <div>
          <dt className="text-xs uppercase tracking-wide text-gray-400">
            {t.common.phone}
          </dt>
          <dd className="mt-1 text-sm font-medium text-gray-800">
            {customer.phone || "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-gray-400">
            {t.admin.clientName}
          </dt>
          <dd className="mt-1 text-sm font-medium text-gray-800">
            {customer.clientName || "—"}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wide text-gray-400">
            {t.admin.price} ({t.admin.currency})
          </dt>
          <dd className="mt-1 text-sm font-medium text-gray-800">
            {customer.priceStr || "—"}
          </dd>
          {shopPrice && customer.priceStr ? (
            <dd data-testid="confirm-shop-price-hint" className="mt-0.5 text-xs text-gray-600">
              {t.shopOrderEdit.priceHint({
                deliveryMdl: shopPrice.deliveryMdl,
                discountMdl: shopPrice.discountMdl,
                promoCode: shopPrice.promoCode,
                totalMdl: Math.round(((parseAmountMdl(customer.priceStr) ?? 0) + shopPrice.extrasMdl) * 100) / 100,
              })}
            </dd>
          ) : null}
          {staffUrgencyFeeMdl != null && dealerUrgent && staffUrgencyFeeMdl > 0 ? (
            <dd data-testid="confirm-staff-urgency-price-hint" className="mt-0.5 text-xs text-gray-600">
              {t.dealerUrgency.priceHint(
                staffUrgencyFeeMdl,
                Math.round(((parseAmountMdl(customer.priceStr) ?? 0) + staffUrgencyFeeMdl) * 100) / 100,
              )}
            </dd>
          ) : null}
          {lineSumApartMdl != null && onUseLineSum ? (
            <dd className="mt-0.5">
              <PriceApartHint value={customer} lineSumMdl={lineSumApartMdl} onUse={onUseLineSum} t={t} />
            </dd>
          ) : null}
        </div>
        {staffUrgencyFeeMdl != null ? (
          <div className="sm:col-span-2" data-testid="staff-dealer-urgency-box">
            <DealerUrgencyCheckbox
              t={t}
              checked={dealerUrgent}
              feeMdl={staffUrgencyFeeMdl}
              onChange={(next) => onDealerUrgentChange?.(next)}
            />
          </div>
        ) : null}
        {customer.notes && (
          <div className="sm:col-span-2">
            <dt className="text-xs uppercase tracking-wide text-gray-400">
              {t.cabinet.newOrder.wizardNotesTitle}
            </dt>
            <dd className="mt-1 text-sm whitespace-pre-line text-gray-800">
              {customer.notes}
            </dd>
          </div>
        )}
      </dl>
      )}
    </div>
  );
}

/**
 * Shell component for the admin "New Order" / "Edit Order" wizard.
 *
 * The wizard depends on a sizeable catalog + economics bundle
 * ({@link WizardBootstrapData}) that previously came from SSR via
 * `loadWizardBootstrap()` during RSC render. To keep all admin pages on a
 * uniform "server = auth, client = data" pattern (see
 * `src/app/admin/(protected)/orders/new/page.tsx`), the bundle is now fetched
 * client-side from `/api/admin/wizard-bootstrap` on mount. While the request
 * is in flight we render a {@link PageSkeleton} instead of mounting the
 * heavyweight inner wizard, so we never need to thread a nullable
 * `bootstrap` through the rest of the component tree.
 */
export default function NewOrderPageClient(
  props: Omit<NewOrderPageClientProps, "bootstrap">,
) {
  const [bootstrap, setBootstrap] = useState<WizardBootstrapData | null>(null);
  const [bootstrapError, setBootstrapError] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    fetch(props.audience === "dealer" ? "/api/cabinet/wizard-bootstrap" : "/api/admin/wizard-bootstrap")
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.text();
          throw new Error(body || res.statusText);
        }
        return res.json() as Promise<WizardBootstrapData>;
      })
      .then((data) => {
        if (!cancelled) setBootstrap(data);
      })
      .catch((err) => {
        if (cancelled) return;
        setBootstrapError(err instanceof Error ? err.message : "Failed to load");
      });
    return () => {
      cancelled = true;
    };
  }, [props.audience]);

  if (bootstrapError) {
    return (
      <main className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-5">
        <p
          role="alert"
          className="rounded bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200"
        >
          {bootstrapError}
        </p>
      </main>
    );
  }

  if (!bootstrap) return <PageSkeleton variant="form" />;

  return <NewOrderWizard {...props} bootstrap={bootstrap} />;
}
