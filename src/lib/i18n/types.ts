import type { StickerCutMode } from "@/lib/stickerSheet/stickerSheet";
import type { DtfDictionary } from "./dtf/types";
import type { FileMetaText } from "@/lib/files/fileMetaFormat";
import type { UvDictionary } from "./uv/types";
import type { LayoutIssueDictionary } from "./layoutIssue/types";
import type { OrderMergeDictionary } from "./orderMerge/types";
import type { PhotoLabDictionary } from "./photoLab/types";
import type { OrderEditDictionary } from "./orderEdit/types";
import type { DebtWriteOffDictionary } from "./debtWriteOff/types";
import type { OrderPanelDictionary } from "./orderPanel/types";
import type { DealerUrgencyDictionary } from "./dealerUrgency/types";
import type { OrderHistoryDictionary } from "./orderHistory/types";
import type { LibraryDictionary } from "./library/types";
import type { LfFillersDictionary } from "./lfFillers/types";
import type { PostcardPackDictionary } from "./postcardPack/types";
import type { PostcardPackBoardDictionary } from "./postcardPackBoard/types";
import type { AnnouncementsDictionary } from "./announcements/types";
import type { PhotoCropDictionary } from "./photoCrop/types";
import type { SublimationDictionary } from "./sublimation/types";
import type { PrintMethodsDictionary } from "./printMethods/types";
import type { ImportsDictionary } from "./imports/types";
import type { ShopListingDictionary } from "./shopListing/types";
import type { PillowsDictionary } from "./pillows/types";
import type { ShopOrderEditDictionary } from "./shopOrderEdit/types";
import type { StockBulkDictionary } from "./stockBulk/types";
import type { CorporateDictionary } from "./corporate/types";
import type { ShopReportDictionary } from "./shopReport/types";
import type { WorkshopAnalyticsDictionary } from "./workshopAnalytics/types";
import type { InboxDictionary } from "./inbox/types";
import type { ShopFunnelDictionary } from "./shopFunnel/types";
import type { ShopPromoDictionary } from "./shopPromo/types";
import type { ProductPickerGroup } from "../productPickerGroup";
export type Locale = "ro" | "ru" | "en";

/** Stock areas shown on the Склад hub; each has one name used by its hub card and its page heading. */
export type StockSectionId =
  | "mugs"
  | "notebooks"
  | "pens"
  | "dtf"
  | "uv"
  | "printers"
  | "lfMaterials"
  | "sheetPapers";

export const LOCALES: Locale[] = ["ro", "ru", "en"];

export const LOCALE_LABELS: Record<Locale, string> = {
  ro: "Română",
  ru: "Русский",
  en: "English",
};

export const LOCALE_FLAGS: Record<Locale, string> = {
  ro: "🇲🇩",
  ru: "🇷🇺",
  en: "🇬🇧",
};

export const DEFAULT_LOCALE: Locale = "ro";

export interface TranslationDictionary {
  common: {
    orderId: string;
    status: string;
    phone: string;
    files: string;
    file: string;
    /** «1 файл / 2 файла / 5 файлов» — a count with its plural form. */
    filesCount: (n: number) => string;
    created: string;
    createdBySentBy: string;
    createdByClient: string;
    statusChangedBy: string;
    actions: string;
    refresh: string;
    submit: string;
    submitting: string;
    copied: string;
    loading: string;
    submitted: string;
    imageLoadError: string;
    unexpectedError: string;
    tryAgain: string;
    notFoundTitle: string;
    notFoundText: string;
    goHome: string;
    /** Accessible names: list pagination arrows and the language button. */
    prevPage: string;
    nextPage: string;
    language: string;
    /** Cancel button of in-app confirm dialogs. */
    cancel: string;
  };
  productWindow: {
    details: string;
    choose: string;
    chosen: string;
    close: string;
    photo: (n: number, total: number) => string;
  },
  photoCrop: PhotoCropDictionary;
  upload: {
    title: string;
    subtitle: string;
    dragDrop: string;
    browseFiles: string;
    addMore: string;
    phoneLabel: string;
    phonePlaceholder: string;
    phoneError: string;
    submitOrder: string;
    colorOption: string;
    bwOption: string;
    colorModeLabel: string;
    stepFiles: string;
    stepDetails: string;
    stepConfirm: string;
    next: string;
    /** Design step: «Next» is disabled until the layout has a photo or text. */
    layoutEmptyHint: string;
    /** Same hint on templates without text (panorama_no_text, pen photo_only). */
    layoutEmptyHintPhoto: string;
    /** Same hint on the pen «Doar logo» template. */
    layoutEmptyHintLogo: string;
    back: string;
    paperSize: string;
    paperA0: string;
    paperA1: string;
    paperA2: string;
    paperA3: string;
    paperA4: string;
    paperA5: string;
    paperA6: string;
    paperOther: string;
    /** Human labels of internal file `paperType` tags (never show the raw tag). */
    fileKindStickerArtwork: string;
    /** «Открытки и карточки»: front / back artwork. */
    fileKindPostcardFront: string;
    fileKindPostcardBack: string;
    fileKindFront: string;
    fileKindBack: string;
    fileKindLargeFormat: string;
    fileKindMugLayout: string;
    fileKindNotebookLayout: string;
    fileKindPenLayout: string;
    fileKindArtwork: string;
    widthCm: string;
    heightCm: string;
    notesLabel: string;
    notesPlaceholder: string;
    applyAll: string;
    sameSettings: string;
    differentSettings: string;
    copiesLabel: string;
    copiesQuickPresetsAria: string;
    /** «10×15 cm» in the format list. */
    sizeCm: (size: string) => string;
    /** Pictures and documents together, the colour not chosen by hand. */
    colorByKind: string;
    /** The order before it is sent. */
    summaryTitle: string;
    summaryColor: string;
    summaryBw: string;
    gdprTitle: string;
    /** The single required checkbox (files checked + data consent), split so the policy link renders inline: before + link + after. */
    gdprConsentBefore: string;
    gdprConsentLink: string;
    gdprConsentAfter: string;
    gdprSubmit: string;
    dataNotice: string;
    errorRateLimited: string;
    errorFileTooLarge: string;
    errorSubmitFailed: string;
    orPasteLink: string;
    linkPlaceholder: string;
    addLink: string;
    externalLink: string;
    invalidLink: string;
  };
  privacy: {
    bannerText: string;
    learnMore: string;
    modalTitle: string;
    modalBody: string;
    /** «More in the Privacy Policy» after the modal body: before + link + after. */
    moreBefore: string;
    moreLink: string;
    moreAfter: string;
    retentionBadge: string;
    modalClose: string;
    successReminder: string;
  };
  success: {
    title: string;
    message: string;
    copyLink: string;
    viewStatus: string;
    /** Guest success screen: «Написать нам» + off-hours notice. */
    contact: {
      title: string;
      hint: string;
      /** Instagram has no prefill — the text is copied instead. */
      copiedHint: string;
      copyFailed: string;
      /** Prefilled chat message. */
      message: (orderNumber: string, trackUrl: string) => string;
      closedTitle: string;
      /** `when` = whenToday/whenTomorrow/whenOn, or empty when the week has no hours. */
      closedBody: (when: string) => string;
      closedBodyNoHours: string;
      whenToday: (at: string) => string;
      whenTomorrow: (at: string) => string;
      whenOn: (dayOn: string, at: string) => string;
      /** «в понедельник» */
      weekdayOn: Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", string>;
      lunchTitle: string;
      lunchBody: (at: string) => string;
    };
  };
  admin: {
    title: string;
    workshopTitle: string;
    navOrders: string;
    navLibrary: string;
    navClients: string;
    /** Top nav: warehouse hub (workshop / super admin only) */
    navStock: string;
    /** Warehouse hub page subtitle */
    stockHubIntro: string;
    /** Stock hub section heading: products / catalogs */
    stockHubSectionProducts: string;
    /** Stock hub section heading: materials / consumables */
    stockHubSectionMaterials: string;
    /** Single source for stock section names: hub cards and page headings both read these. */
    stockSections: Record<StockSectionId, { title: string; hint: string }>;
    /** Link from mug/notebook catalog back to /admin/stock */
    backToStockHub: string;
    navPrimaryAriaLabel: string;
    /** Phone bottom tab bar: «Меню» tab that opens the full nav sheet */
    mobileNavMenu: string;
    /** Phone bottom tab bar: short label for the workshop board */
    mobileNavWorkshop: string;
    /** aria-label of the phone bottom tab bar */
    mobileNavAria: string;
    /** Phone order card: «⋯» secondary actions menu */
    orderMoreActions: string;
    appShellSubtitle: string;
    clientPickerLabel: string;
    clientPickerNone: string;
    clientPickerClear: string;
    clientPickerSearch: string;
    clientPickerEmpty: string;
    clientPickerLoading: string;
    orderClientFromRegistryLockedHint: string;
    orderStudioClient: string;
    orderRegistrySourceBadge: string;
    clientsTitle: string;
    clientsSubtitle: string;
    clientsAdd: string;
    clientsSearchPlaceholder: string;
    clientsKindIndividual: string;
    clientsKindLegal: string;
    clientsPhone: string;
    clientsPersonName: string;
    clientsCompanyName: string;
    clientsCompanyIdno: string;
    /** «Доп. контакты» on the client card (admin only). */
    clientsExtraContacts: string;
    clientsExtraContactsPlaceholder: string;
    clientsEdit: string;
    clientsDelete: string;
    clientsDeleteHasInvoices: string;
    clientsDeleteHasLinks: string;
    clientsSave: string;
    clientsCreating: string;
    clientsUpdating: string;
    clientsNoRows: string;
    clientsLoading: string;
    clientsConfirmDeleteTitle: string;
    clientsConfirmDeleteBody: string;
    clientsDuplicatePhone: string;
    clientsDuplicateIdnoOf: string;
    clientsDuplicatePhoneOf: string;
    clientsDuplicateOpen: string;
    clientsDuplicateUse: string;
    clientsSaveFailed: string;
    clientsValidationFailed: string;
    clientsUnauthorized: string;
    clientsLoadFailed: string;
    /** Customer-portal admin extensions (superadmin only). */
    clientsDealerColumn: string;
    clientsDealerYes: string;
    clientsDealerNo: string;
    clientsPortalColumn: string;
    clientsPortalCreated: string;
    clientsPortalNone: string;
    clientsCreatePortalAccount: string;
    clientsPortalModalTitle: string;
    clientsPortalIntro: string;
    clientsPortalPasswordLabel: string;
    clientsPortalPasswordHint: string;
    clientsPortalRegenerate: string;
    clientsPortalCreate: string;
    clientsPortalCreating: string;
    clientsPortalCreatedSuccess: string;
    clientsPortalHandoverHint: string;
    clientsPortalCopy: string;
    clientsPortalCopied: string;
    clientsPortalDone: string;
    clientsPortalCreateFailed: string;
    /** Clients list: debt column header (unpaid orders total, MDL). */
    clientsDebtColumn: string;
    clientsOrdersColumn: string;
    /** Clients list: filter toggle showing only clients with debt. */
    clientsDebtorsOnly: string;
    clientsDealersOnly: string;
    /** Clients list: summary tiles, kind / cabinet filters, last order column, row actions. */
    clientsSummaryTotal: string;
    clientsSummaryDealers: string;
    clientsSummaryDebtors: string;
    clientsSummaryDebtTotal: string;
    clientsKindAll: string;
    clientsKindLegalPlural: string;
    clientsKindIndividualPlural: string;
    clientsWithPortal: string;
    clientsResetFilters: string;
    clientsResetAllFilters: string;
    clientsNoMatch: string;
    clientsSearchShortcut: string;
    clientsLastOrderColumn: string;
    clientsSleeping: string;
    clientsSleepingHint: string;
    clientsTurnoverHint: string;
    clientsOpenOrders: string;
    clientsOpenCard: string;
    clientsNewOrderShort: string;
    clientsNewOrderHint: string;
    clientsCopyPhone: string;
    clientsCopyIdno: string;
    clientsLastOrderShort: string;
    clientsDealerConfirmOnTitle: (name: string) => string;
    clientsDealerConfirmOnBody: string;
    clientsDealerConfirmOffTitle: (name: string) => string;
    clientsDealerConfirmOffBody: string;
    clientsDealerConfirmOn: string;
    clientsDealerConfirmOff: string;
    clientsDebtNoAmount: string;
    clientsCopyFailed: string;
    clientsSortLabel: string;
    clientsSortUpdated: string;
    clientsSortNameAsc: string;
    clientsSortNameDesc: string;
    clientsSortOrders: string;
    clientsSortDebt: string;
    clientsSortLastOrder: string;
    clientsSortLastOrderOld: string;
    clientsMenuRemoveDealer: string;
    clientsPortalNeedsPhone: string;
    clientsPortalErrNeedPhone: string;
    clientsPortalErrExists: string;
    clientsPortalErrPhoneTaken: string;
    clientsPortalErrPassword: string;
    clientsPortalErrForbidden: string;
    clientsPortalErrNotFound: string;
    clientsKindFilterLabel: string;
    clientsOrdersCountAria: (n: number) => string;
    clientsSummaryTotalShort: string;
    clientsSummaryDebtShort: string;
    clientsNoDebt: string;
    /** Badge next to the debt amount: number of unpaid orders. */
    clientsUnpaidOrdersBadge: (n: number) => string;
    /** Admin client card (/admin/clients/[id]). */
    clientCardTitle: string;
    clientCardBack: string;
    clientCardLoadFailed: string;
    clientCardSummaryDebt: string;
    clientCardSummaryUnpaidOrders: string;
    clientCardSummaryOrders: string;
    clientCardSummaryPaidTotal: string;
    clientCardOrdersTitle: string;
    clientCardNoOrders: string;
    clientCardColOrder: string;
    clientCardColDate: string;
    clientCardColProduct: string;
    clientCardColStatus: string;
    clientCardColAmount: string;
    clientCardColPayment: string;
    /** Row of the client card orders table: when the order was marked paid. */
    clientCardPaidAt: (date: string) => string;
    /** Bulk settle: button marking every unpaid order of the client as paid. */
    clientCardMarkAllPaid: string;
    clientCardMarkAllPaidConfirmTitle: string;
    /** `count` unpaid orders totalling `amount` (formatted with currency). */
    clientCardMarkAllPaidConfirmBody: (count: number, amount: string) => string;
    clientCardMarkPaidBusy: string;
    clientCardMarkPaidDone: (count: number) => string;
    clientCardMarkPaidFailed: string;
    /** Tooltip on the amount cell: click to edit the order price in place. */
    clientCardPriceEditHint: string;
    clientCardPriceSaveFailed: string;
    searchPlaceholder: string;
    clearSearch: string;
    noOrders: string;
    /** Above the list: the order the search named by number is shown whatever the filters. */
    searchPinnedNote: (orderNumber: number) => string;
    /** «Ещё 3 заказа по этому поиску скрыты фильтрами» (the «показать» link follows). */
    searchHiddenByFilters: (count: number) => string;
    /** Link after `searchHiddenByFilters`: clears the filters, keeps the search. */
    searchHiddenShow: string;
    loadingOrders: string;
    order: string;
    take: string;
    workshop: string;
    ready: string;
    issue: string;
    startPrinting: string;
    filesCount: (count: number) => string;
    /** Tooltip / aria: total mugs & notebooks to manufacture on this line / order slice. */
    orderPiecesQtyLabel: (n: number) => string;
    /** Inline admin badge: mug/notebook piece count (distinct from paper file ×N copies). */
    orderSkuPiecesBadge: (n: number) => string;
    /** Tooltip / aria for paper-print ×N copies on one file row. */
    paperFileCopiesLabel: (n: number) => string;
    /** Order mixes several product families (e.g. paper + mug). */
    productTypeMixed: string;
    /** Wide-format roll printing line */
    productTypeLargeFormat: string;
    /** Business cards imposed on sheet paper */
    productTypeBusinessCard: string;
    productTypeBusinessCardHint: string;
    productTypeFlyer: string;
    productTypeFlyerHint: string;
    /** «Наклейки на листе»: self-adhesive A3+ / A4+, contour cut on the Purcell. */
    productTypeStickerSheet: string;
    productTypeStickerSheetHint: string;
    /** «Открытки и карточки»: postcards, invitations, diplomas… with finishing. */
    productTypePostcard: string;
    productTypePostcardHint: string;
    postcard: {
      purposeLabel: string;
      purposes: Record<"postcard" | "invitation" | "menu" | "diploma" | "certificate" | "voucher" | "card" | "bookmark" | "other", string>;
      wholeSheet: string;
      wholeSheetHint: string;
      laminationLabel: string;
      laminationNone: string;
      laminationGloss: string;
      laminationMatte: string;
      creaseLabel: string;
      roundedCorners: string;
      doesNotFit: string;
      /** A3+-only paper (textured, 32×45): always A3+, priced per sheet. */
      a3OnlyHint: string;
      twoSidesFallback: string;
      /** Collapsed block: creasing, rounded corners, «лист целиком». */
      extraWork: string;
      wholeSheetFormat: string;
    };
    /** Price of business cards / postcards / flyers in the order form (`SheetPriceBlock`). */
    sheetPrice: {
      num: (n: number) => string;
      sheets: (sheets: number, format: string) => string;
      print: (mdl: string) => string;
      cut: (mdl: string) => string;
      lamination: (mdl: string) => string;
      crease: (mdl: string) => string;
      corners: (mdl: string) => string;
      /** Spirals of a calendar / block. */
      binding: (mdl: string) => string;
      /** «1000 cards for 850» applied. */
      capped: string;
      /** «Исключения из формулы»: the price per piece the line is sold at. */
      exception: (mdl: string) => string;
      /** Staff note under the price of an exception line. */
      exceptionNote: string;
      perPiece: (mdl: number) => string;
      stock: (have: string, need: number, unit: string) => string;
    };
    stickerSheet: {
      shapeLabel: string;
      shapeCircle: string;
      shapeRect: string;
      shapeRounded: string;
      shapeContour: string;
      diameterMm: string;
      widthMm: string;
      heightMm: string;
      cutLabel: string;
      cutYes: string;
      cutNo: string;
      formatLabel: string;
      quantityLabel: string;
      modePieces: string;
      modeSheets: string;
      perSheetSummary: (perSheet: number, sheets: number) => string;
      piecesSummary: (pieces: number) => string;
      perSheetPrice: (price: number, format: string) => string;
      doesNotFit: string;
      sizeMissing: string;
      sizeOutOfRange: (min: number, max: number) => string;
      noPaper: string;
      marginsHint: (marginMm: number, gapMm: number) => string;
      manualPriceHint: string;
      /** Run above the per-line cap (pieces). */
      tooManyPieces: (max: number) => string;
      /** Step-2 summary: the run with units («5 листов A3+», «240 шт»). */
      runSheets: (sheets: number, format: string) => string;
      runPieces: (pieces: number) => string;
      /** A4+ pairs: «5 → 6 листов A4+ (3 листа A3+)»; raw === rounded → «6 листов A4+ = 3 листа A3+». */
      a4PairNote: (raw: number, rounded: number) => string;
      /** Under the A4+ preview: two A4+ are printed on one A3+. */
      a4PairCaption: string;
      /** Board: «Печать» (PDF, one page per sheet). */
      downloadPrint: string;
      /** Board: «Рез» (CameraCut PDF, one page). */
      downloadCut: string;
      printTitle: string;
      /** «Печать» tooltip of a print-only line (no marks). */
      printTitleNoCut: string;
      /** Line without an artwork file: buttons disabled. */
      noFile: string;
      /** Line with several files: PRINT / CUT refused. */
      multipleFiles: (n: number) => string;
      /** Tooltip: all sheets alike, so one cut page serves every sheet. */
      cutTitle: string;
      building: string;
      downloadFailed: string;
      /** «по контуру» without transparency: cut with rounded corners. */
      tracedFallback: string;
      /** Old line: fewer per sheet now that the marks are kept clear. */
      perSheetChanged: (perSheet: number, sheets: number) => string;
      /** Traced cut: parts thinner than 1 mm cut with a white border around them. */
      thinPartsWidened: string;
      /** Traced cut: an opaque near-white background was keyed out. */
      backgroundRemoved: string;
      /** The file's proportions differ from the ordered size (> 3 %): it is stretched. */
      aspectMismatch: string;
      /** «Резка» of a «по контуру» sticker. */
      cutModeLabel: string;
      cutModeAuto: string;
      cutModeShape: string;
      cutModeOutline: string;
      /** A ready sheet laid out by the client: every sticker on it gets its own cut. */
      cutModeEach: string;
      cutModeEachHint: string;
      cutModeHint: (kaymaMm: number) => string;
      /** «Авто» resolved from the artwork: parts found and the mode chosen. */
      cutModeAutoParts: (parts: number, mode: StickerCutMode) => string;
      /** Board card of a ready sheet: how many stickers are on it. */
      eachCount: (stickers: number) => string;
      /** «Пакет файлов» of a sticker line. */
      pooledPick: string;
      pooledPickTitle: string;
      /** Wizard: the sticker «Пакет файлов» pick button and the hint under it. */
      pooledPickButton: string;
      pooledPickHint: string;
      pooledColFile: string;
      pooledColCopies: string;
      pooledCheckCopies: string;
      pooledTotal: (designs: number, pieces: number) => string;
      pooledSizeFromNames: (widthMm: number, heightMm: number) => string;
      pooledApplySize: string;
      pooledClear: string;
      pooledBusy: string;
      pooledSkipped: (n: number) => string;
      pooledError: string;
      pooledSevenZipError: string;
      /** Board: page arrows of a pooled line. */
      pagePrev: string;
      pageNext: string;
      pageOf: (page: number, pages: number) => string;
      pooledSummary: (designs: number, pieces: number, sheets: number) => string;
      filesShowAll: (n: number) => string;
      filesCollapse: string;
      cutTitlePooled: string;
      /** «Пакет файлов» of mixed sizes. */
      pooledColSize: string;
      pooledSizeTitle: string;
      pooledSizeInvalid: string;
      pooledAspect: string;
      mixedSizes: (sizes: string) => string;
      mixedSizesHint: string;
      allOneSize: string;
      widthDefaultMm: string;
      heightDefaultMm: string;
      diameterDefaultMm: string;
      mixedSheetsSummary: (sheets: number) => string;
      /** «Пакет файлов» counted in whole sheets («Количество: штук / листов»). */
      pooledColSheets: string;
      pooledCheckSheets: string;
      /** «5 л. = 230 шт»: a file's sheets and the stickers they hold. */
      pooledSheetsPieces: (sheets: number, pieces: number) => string;
      /** «20 листов A4 = 10 листов A3+» (A4+) / «10 листов A3+». */
      pooledSheetsTotal: (sheets: number, format: "A3+" | "A4+") => string;
      pooledSheetsOdd: string;
      pooledBySheetsHint: string;
      mixedSizesHintBySheets: string;
      /** Board: «5 л. · 230 шт» next to a file of a «листов» pack. */
      boardFileSheets: (sheets: number, pieces: number) => string;
      /**
       * «По контуру» + cut, fresh files without a transparent background (the
       * knife cuts the rounded rectangle instead): `bad` of the row's `total`
       * files, their short names, the corner radius («12» / «12–14», mm).
       */
      contourNoAlpha: (bad: number, total: number, names: readonly string[], radiusMm: string) => string;
      /** Button under it when no file has a transparent background: the row → «Прямоугольник». */
      contourNoAlphaToRect: string;
    };
    /** Sheet line with a staff manual price: shown under the row's total. */
    sheetManualPriceNote: (computedMdl: number | null) => string;
    /** Paper / mug / notebook / pen: staff price per piece next to the calculated one. */
    manualUnitPriceNote: (computedUnitMdl: number | null) => string;
    productTypePen: string;
    /** Admin order list: LF line size badge, e.g. 60×90 cm */
    lfOrderLineSizeLabel: (widthCm: number, heightCm: number) => string;
    /** Admin order list: LF line piece count tooltip */
    lfOrderLineQtyLabel: (n: number) => string;
    lfFilePrintCopiesBadge: (n: number) => string;
    /** Admin order list: badge showing number of different LF designs on a line, e.g. "2 дизайна" */
    lfOrderLineDesignsCount: (n: number) => string;
    /** Pieces of a line with several designs («125 шт»), next to «3 дизайна». */
    lfOrderLineDesignsPieces: (qty: number) => string;
    /** Per-file download action in orders list Files column tooltip / aria-label. */
    downloadFile: string;
    downloadAll: string;
    filesShowList: (count: number) => string;
    filesHideList: string;
    takenBy: string;
    specs: string;
    notes: string;
    allSameSettings: string;
    color: string;
    bw: string;
    copies: string;
    paper: string;
    pages: string;
    pagesCount: (n: number) => string;
    issueModalTitle: string;
    issueReasons: {
      fileCorrupt: string;
      wrongFormat: string;
      lowQuality: string;
      missingPages: string;
      other: string;
    };
    issueReasonPlaceholder: string;
    issueConfirm: string;
    returnToWork: string;
    deliver: string;
    received: string;
    comments: string;
    noComments: string;
    commentPlaceholder: string;
    sendComment: string;
    newComments: string;
    commentEdit: string;
    commentDelete: string;
    commentSave: string;
    commentCancel: string;
    commentEdited: string;
    commentDeleteConfirm: string;
    /** Separate client-facing message channel (admin side). */
    clientChat: string;
    clientChatButton: string;
    clientChatPlaceholder: string;
    clientChatEmpty: string;
    clientChatClientBadge: string;
    clientChatSending: string;
    newClientMessages: string;
    notesEdit: string;
    notesAdd: string;
    notesPlaceholder: string;
    notesSave: string;
    notesCancel: string;
    loggedInAs: string;
    roleAdmin: string;
    roleSuperAdmin: string;
    roleWorkshop: string;
    roleAccountant: string;
    roleCustomer: string;
    usersRoleLockedHint: string;
    newOrder: string;
    createOrder: string;
    /** Wizard page strings (`/admin/orders/new`) */
    newOrderPage: {
      title: string;
      /** Step 1: upload files */
      stepFilesLabel: string;
      /** Progress label when files + product assignment share one wizard step */
      stepFilesProductsLabel: string;
      /** Step 2: product / SKU per row */
      stepAssignLabel: string;
      stepProductLabel: string;
      stepModeLabel: string;
      stepDesignLabel: string;
      /** Progress label: step 1 after merging client into builder (two-step wizard) */
      stepOrderBuilderLabel: string;
      /** Retail subtotal hint: SKU price × copies, catalog lines only */
      catalogLinesTotal: string;
      stepClientLabel: string;
      stepConfirmLabel: string;
      stepIndicator: (current: number, total: number) => string;
      cancel: string;
      next: string;
      back: string;
      createSuccess: string;
      confirmTitle: string;
      confirmHint: string;
      /** Edit mode: the button says «Сохранить». */
      confirmHintEdit: string;
      /** Heading of the per-file upload checklist shown while submitting */
      uploadProgressTitle: string;
      /** Upload checklist counter, e.g. "Uploaded 2 of 4" */
      uploadProgressCount: (done: number, total: number) => string;
      /** Confirmation table: file name column */
      confirmTableHeaderFile: string;
      /** Confirmation table: quantity / copies column */
      confirmTableHeaderQty: string;
      fileUploadTitle: string;
      /** Upload hint with the max files/positions per order (MAX_WIZARD_SLOTS). */
      fileUploadHint: (max: number) => string;
      fileUploadDrop: string;
      bulkSelectAll: string;
      bulkSetProduct: string;
      bulkApply: string;
      bulkSelectRowsHint: string;
      bulkSetSize: string;
      bulkSizeRowsHint: string;
      /** Append an empty wizard row (up to catalog limit). */
      addOrderPosition: string;
      /** Per-row file picker label when no upload yet (`aria-label` on input wrapper). */
      attachFileRowAriaLabel: string;
      /** Visible link/control to attach a layout file without using the bulk drop-zone. */
      attachFileRow: string;
      /** «Подсказка типа» on a «Печать на бумаге» row whose comment / file name names another product. */
      /** «В имени файла 48 шт, в заказе 1»: what the file name says about a row (`LineNameHints`). */
      nameHint: {
        /** `blank`: the quantity field is empty. */
        quantity: (named: number, blank: boolean) => string;
        /** DTF: garments are counted by size, nothing to set in one click. */
        quantityBySize: (named: number) => string;
        setQuantity: (named: number) => string;
        keepOne: string;
        /** Bar over the table, two or more open questions. */
        openRows: (count: number) => string;
        applyAll: string;
        /** Next to «Далее» after a blocked click. */
        blocked: (count: number) => string;
        paper: (named: string, selected: string) => string;
        setPaper: (named: string) => string;
        keepPaper: (selected: string) => string;
      };
      typeHint: {
        looksLike: (type: string) => string;
        switchTo: string;
        /** Mug / notebook / pen: the switch opens the stock item picker. */
        pickItem: string;
        dismiss: string;
        also: string;
        /** «Термос» (stock item tile). */
        thermos: string;
        set: string;
        setHint: string;
        /** Button of the gift set hint: opens the «Набор» dialog. */
        makeSet: string;
        /** A calendar in a many-page PDF / an archive: opened as a pack on a spiral. */
        calendarHint: string;
        makeCalendar: string;
      };
      /** A pasted link cannot be imposed on a sheet / DTF film: the file itself is needed. */
      linkNeedsFile: string;
      /** Shown beside checkbox when row has no file yet. */
      fileNotChosenPlaceholder: string;
      /** «Далее» disabled: heading of the list of reasons. */
      advanceBlockersTitle: string;
      /** One reason: «№2 · file.pdf: reason». */
      advanceBlockerRow: (position: number, name: string, reason: string) => string;
      blockNoRows: string;
      blockNoFile: string;
      blockNoProduct: string;
      blockLinkNotAllowed: string;
      blockCopies: string;
      blockPaperOptions: string;
      blockPickItem: string;
      blockLayoutChecking: string;
      /** `needed` is «5 × 0,6 см» (`layoutTargetText`); no pixels in order forms. */
      blockLayoutSize: (needed: string, dpi: number) => string;
      blockLfMaterial: string;
      blockLfSize: string;
      blockLfDoesNotFit: string;
      blockLfPrice: string;
      /** Sheet material without a price per sheet (staff: type the line price). */
      blockLfSheetNoPrice: string;
      /** Same, dealer wizard (no manual price). */
      blockLfSheetNoPriceDealer: string;
      blockBcPaper: string;
      blockBcBack: string;
      blockBcBleed: string;
      blockBcRun: string;
      blockIncomplete: string;
      blockClientItemDescription: string;
      blockPhone: string;
      /** Sheet paper without a price per sheet (staff): type the line price. */
      bcPaperNoPrice: string;
      /** Empty state inside fixed-height roll schematic frame. */
      lfPackPreviewPlaceholder: string;
      /** Remove one file from the wizard list (step 1) — `aria-label` */
      removeFileAriaLabel: string;
      /** Heading above per-file dimension checks for mug/notebook uploads */
      layoutChecksTitle: string;
      /** Shown while validating an image file */
      layoutCheckPending: string;
      /** Full-screen catalog picker (mug) */
      catalogSkuModalTitleMug: string;
      /** Full-screen catalog picker (notebook) */
      catalogSkuModalTitleNotebook: string;
      /** Full-screen catalog picker (pen) */
      catalogSkuModalTitlePen: string;
      catalogSkuSearchPlaceholder: string;
      catalogSkuGridEmpty: string;
      /** Opens the SKU grid modal (`aria-label` on compact trigger) */
      catalogSkuOpenPickerAriaLabel: string;
      /** Table action: open modal to change SKU */
      catalogSkuChangeProduct: string;
      /** Table action: open modal when no catalog product */
      catalogSkuAddProduct: string;
      lfMaterialLabel: string;
      /** LF wizard: pick a size from the material's price-list presets (when defined). */
      lfSizePresetLabel: string;
      lfSizePresetCustomOption: string;
      lfSizePresetOptionLabel: (
        widthCm: number,
        heightCm: number,
        priceMdl: number,
      ) => string;
      lfSizePresetLockedHint: string;
      /** A typed size that is on the material's price list: priced as that preset. */
      lfSizePresetAutoMatchedHint: string;
      /** Dealer: the material's sizes as a quick size picker (no price list for dealers). */
      lfSizeQuickPickLabel: string;
      lfSizeOnlyOptionLabel: (widthCm: number, heightCm: number) => string;
      lfWidthCm: string;
      lfHeightCm: string;
      lfQuantity: string;
      lfCustomerType: string;
      lfRetail: string;
      lfDealer: string;
      /**
       * Banner shown in edit mode when a legacy order contained LF lines
       * with mixed price tiers. All lines are normalized to `chosenTierLabel`
       * (already localized "Retail" / "Dealer"). Old orders will no longer
       * exist after this fix rolls out to new orders, but the banner keeps
       * the audit trail visible.
       */
      lfMixedTierNormalized: (chosenTierLabel: string) => string;
      lfRollMaxWidth: (rollWidthM: string) => string;
      /** Nominal roll width label (catalog field). */
      lfRollNominalWidthM: (rollWidthM: string) => string;
      /** Derived printable width across roll (cm), after trim / optional override. */
      lfEffectivePrintableWidthCm: (cm: number) => string;
      lfPackPreviewTitle: string;
      /** After the title: how many rows share the roll layout. */
      lfPackPreviewRows: (rows: number) => string;
      /** Save refused: a file of the form is no longer in the order. */
      orderFilesChanged: string;
      /** Row of a shared roll layout: its price is a share; what it would cost alone. */
      lfPooledShareNote: (groupSize: number, aloneMdl: number, currency: string) => string;
      lfPackDoesNotFit: string;
      /** «Пакет файлов» (large format): many artworks on one line, one print each. */
      lfBulk: {
        pickButton: string;
        pickBusy: string;
        pickTitle: string;
        pickHint: string;
        lfOnly: string;
        quantityTitle: string;
        eachFileNote: string;
        /** Pack of a stored cut line whose files have other copies than 1: the pieces of all of them. */
        ownCopiesNote: (pieces: number) => string;
        /** Such a pack without the cut: it could only be printed once per file. */
        ownCopiesNeedCut: string;
        missing: (count: number) => string;
        progress: (done: number, total: number) => string;
        rowLabel: (count: number) => string;
        errorSevenZip: string;
        errorBadZip: string;
        errorEmpty: string;
        errorTooMany: (max: number) => string;
      };
      /** «Резка по контуру» of a large-format row (ORACAL MATT / GLOSS). */
      lfContourCut: {
        checkbox: string;
        shapeRect: string;
        shapeRounded: string;
        shapeTraced: string;
        /** Under the shape picker when «по контуру картинки» is chosen. */
        tracedHint: string;
        radiusSuffix: string;
        radiusAria: string;
        inset: string;
        insetAria: string;
        mm: string;
        outline: string;
        hint: string;
        /** Row / confirm label: «Резка по контуру: скруглённый R3 мм · чёрная обводка». */
        summary: (shape: string, outline: boolean) => string;
        priceLine: (frames: number, contourMeters: number, feeMdl: number) => string;
        /** First row of a merged cut line: the line once («Одна позиция: 3 файла, 125 шт · 212 MDL за позицию»). */
        mergedHead: (files: number, quantity: number, lineTotalMdl: number | null) => string;
        /** Every row of a merged cut line: its share («Этот файл: 60 шт · 127,2 MDL из суммы позиции»; `pack` = a «Пакет файлов» row). */
        mergedShare: (copies: number, rowShareMdl: number | null, pack: boolean) => string;
        roundedShort: (radiusMm: number) => string;
        /** Piece bigger than a cut frame: max usable piece (cm) and the frame (cm). */
        tooBig: (maxWcm: number, maxHcm: number, frameWcm: number, frameLcm: number) => string;
        /** Piece side below the cut minimum (mm). */
        tooSmall: (minMm: number) => string;
        /**
         * Save refused: the workshop started a line meanwhile that this save would
         * put together with others. The form has put the rows together anew;
         * `files`: the files of that line.
         */
        linesStarted: (files: string) => string;
        /** The same, but the form could not read the order again. */
        linesStartedRetry: string;
        /** The inset leaves no cut shape: largest inset for this size (mm). */
        insetTooLarge: (maxInsetMm: number) => string;
      };
      lfPackQuantityTooLarge: (max: number) => string;
      lfLinearMetersCalc: (meters: number) => string;
      /** LF compact breakdown: useful printed area (layout × qty). */
      lfUsefulPrintAreaSqmLabel: string;
      /** LF compact breakdown: total line price ÷ useful printed m². */
      lfPricePerPrintedSqm: string;
      lfMatCost: string;
      lfMatSell: string;
      lfPrintSell: string;
      /** Revenue from ink markup (shown when printSellPrice > 0). */
      lfInkSellRevenue: string;
      /** Marks row for applied LF ink markup multiplier vs COGS */
      lfInkMarkupApplied: (multiplier: number) => string;
      /** Effective ink sell rate per printed m² (useful layout area). */
      lfInkEffectiveSellPerSqm: string;
      /** Shown when ink markup multipliers are 0 in accounting settings. */
      lfInkSellOffHint: string;
      lfTotal: string;
      /** Storefront finishing / roll-up set part of a large-format line total. */
      lfExtrasSell: string;
      lfProfit: string;
      lfInkMlUsed: string;
      lfInkCostLabel: string;
      lfDirectCostLabel: string;
      lfMarginPercentLabel: string;
      lfEfficiencyLabel: string;
      /** Gross profit estimate after roll + ink direct cost (wizard LF detail). */
      lfEstProfitAfterDirect: string;
      lfMinimumOrderWarning: (minimumMdl: number) => string;
      /** LF line bumped to accounting floor (floor MDL, uplift MDL → material sell). */
      lfMinimumLineUpliftNote: (floorMdl: number, upliftMdl: number) => string;
      lfWidthExceedsRoll: string;
      /** Print size does not fit across printable width (rotation allowed): max cross = printableCm */
      lfPrintExceedsPrintableWidthCm: (
        printableCm: number,
        widthCm: number,
        heightCm: number,
      ) => string;
      lfLfPreviewEnterDimensions: string;
      lfLfPreviewEnterCopies: string;
      /** Short label for successful layout check in the table */
      layoutCheckOkShort: string;
      /** The stored file could not be read, the size was not checked (does not block). */
      layoutCheckUnreadable: string;
      /** Edit order: replace mug/notebook layout PNG from disk */
      replaceLayoutImage: string;
      replaceLayoutImageAriaLabel: string;
    };
    /** Full-screen edit order wizard (`/admin/orders/[id]/edit`) */
    editOrderPage: {
      title: string;
      save: string;
      saving: string;
      notFoundTitle: string;
      notFoundText: string;
      backToOrders: string;
    };
    /** Catalog edit form: print parameters block (size + DPI + 3D toggle) */
    printDimensions: {
      sectionTitle: string;
      widthCm: string;
      heightCm: string;
      dpi: string;
      printDpi: string;
      has3dPreview: string;
      has3dPreviewLabel: string;
      printMethod: string;
      printSublimation: string;
      printUv: string;
      printUvDtf: string;
      printBoth: string;
      printMethodHint: string;
      has3dPreviewHint: string;
      pixelPreview: (w: number, h: number) => string;
      pixelLabel: string;
      colorsDisabledHint: string;
    };
    /** Layout uploads: validation messages for catalog product size mismatch */
    layoutValidation: {
      /** Sizes are «5 × 0,6 см»; `actual` is the file's size at the same `dpi` (`layoutSizeProblemText`). */
      sizeMismatch: (needed: string, dpi: number, actual: string) => string;
      /** Right proportions, under the lowest dpi we take: refused. `fileDpi` is what it gives at the needed size. */
      sizeLowDpi: (needed: string, dpi: number, minDpi: number, fileDpi: number) => string;
      /** Right proportions, enough dots to print but fewer than needed: a warning, the layout passes. */
      lowDpiNote: (needed: string, fileDpi: number) => string;
      /** The file is not a picture we can measure (a PDF, a broken file). */
      sizeUnreadable: (needed: string, dpi: number) => string;
      requiredSizeHint: (needed: string, dpi: number) => string;
      readDimensionsFailed: string;
    };
    /** "Click to enlarge" hint shown above the compact uploaded layout preview */
    layoutPreviewZoomHint: string;
    /** Aria-label for the zoom-in icon button on the compact preview */
    layoutPreviewOpen: string;
    /** Aria-label for the close button on the zoomed preview modal */
    layoutPreviewClose: string;
    /** 3D preview: mug handle colour (admin pilot) */
    mugHandleColor: string;
    mugHandleColorHint: string;
    mugHandleColorCustom: string;
    mugProductPickLabel: string;
    mugProductPickHint: string;
    mugProductCatalogEmpty: string;
    mugProductOtherLabel: string;
    mugProductOtherHint: string;
    /** @deprecated No longer shown on catalog page; kept for compatibility */
    mugCatalogSubtitle: string;
    mugCatalogAdd: string;
    /** @deprecated Refresh control removed from catalog page */
    mugCatalogReload: string;
    mugCatalogSearchPlaceholder: string;
    mugCatalogSearchEmpty: string;
    /** Table badge when SKU is active in catalog */
    mugCatalogBadgeActive: string;
    /** Table badge when SKU is hidden */
    mugCatalogBadgeInactive: string;
    mugCatalogColSku: string;
    mugCatalogColNameRo: string;
    mugCatalogColNameRu: string;
    mugCatalogColNameEn: string;
    /** Modal: heading above RO/RU/EN name fields */
    mugCatalogNamesSection: string;
    mugCatalogColPhoto: string;
    mugCatalogColStock: string;
    /** @deprecated Hint removed from catalog page */
    mugCatalogStockHint: string;
    mugCatalogPhotoDrop: string;
    mugCatalogSkuTaken: string;
    /** Print width below the height: the wrap runs along the width. */
    mugCatalogPrintSizeTurned: string;
    mugCatalogPrintSizeSwap: string;
    mugCatalogColBody: string;
    mugCatalogColHandle: string;
    mugCatalogColInner: string;
    mugCatalogColRim: string;
    mugCatalogSurfaceSection: string;
    mugCatalogFinish: string;
    mugCatalogFinishGlossy: string;
    mugCatalogFinishMatte: string;
    mugCatalogFinishMetallic: string;
    mugCatalogFinishGlitter: string;
    mugCatalogFinishMarble: string;
    mugCatalogGradient: string;
    mugCatalogGradientHint: string;
    mugCatalogGradientHeight: string;
    mugCatalogPreview3d: string;
    mugCatalogAutofillTitle: string;
    mugCatalogAutofillHint: string;
    mugCatalogAutofillButton: string;
    mugCatalogAutofillDone: string;
    mugCatalogAutofillError: string;
    mugCatalogAutofillNoteSupplierSize: string;
    mugCatalogAutofillNoteSupplierColor: string;
    mugCatalogAutofillNoteNameColor: string;
    mugCatalogAutofillNoteNoColor: string;
    mugCatalogAutofillNoteSpoon: string;
    mugCatalogAutofillNoteMarble: string;
    mugCatalogAutofillNoteDecor: string;
    mugCatalogShapeSection: string;
    mugCatalogShapeHint: string;
    mugCatalogShapePresetStd330: string;
    mugCatalogShapePresetTall450: string;
    mugCatalogShapePresetConical: string;
    mugCatalogShapePresetEnamel: string;
    mugCatalogShapePresetTumbler: string;
    mugCatalogBodyHeight: string;
    mugCatalogTopDiameter: string;
    mugCatalogBottomDiameter: string;
    mugCatalogCorkHeight: string;
    mugCatalogCorkHint: string;
    mugCatalogBaseRound: string;
    mugCatalogBaseRoundHint: string;
    mugCatalogHasLid: string;
    mugCatalogHandle: string;
    mugCatalogHandleClassic: string;
    mugCatalogHandleHeart: string;
    mugCatalogHandleNone: string;
    /** Section heading above body/handle/inner/rim pickers */
    mugCatalogColorsSection: string;
    mugCatalogColActive: string;
    mugCatalogColSellPrice: string;
    mugCatalogFieldPurchaseCost: string;
    mugCatalogColDealerPrice: string;
    mugCatalogTiersTitle: string;
    mugCatalogTiersHint: string;
    mugCatalogTiersEmpty: string;
    mugCatalogSellFromTiers: string;
    mugCatalogTiersErrorInvalid: string;
    mugCatalogTiersErrorDuplicate: string;
    mugCatalogTiersErrorNeedSingle: string;
    mugCatalogTiersErrorTooMany: string;
    mugCatalogOpenEdit: string;
    mugCatalogCopy: string;
    mugCatalogDelete: string;
    mugCatalogDeleteConfirmTitle: string;
    mugCatalogDeleteConfirmDescription: (name: string) => string;
    mugCatalogDeleteBlockedTitle: string;
    mugCatalogDeleteBlockedDescription: string;
    mugCatalogDeleteDeactivateInstead: string;
    mugCatalogDeleteFailed: string;
    /** Table header above copy/edit icons */
    mugCatalogColActions: string;
    mugCatalogModalAddTitle: string;
    mugCatalogModalEditTitle: string;
    mugCatalogCancel: string;
    mugCatalogInternalNotes: string;
    mugCatalogSave: string;
    /** Mug stock: create/restore order */
    orderStockInsufficient: (requested: number, available: number) => string;
    mugCatalogReceiptOpen: string;
    notebookProductPickLabel: string;
    notebookProductPickHint: string;
    notebookProductCatalogEmpty: string;
    notebookProductOtherLabel: string;
    notebookProductOtherHint: string;
    notebookCatalogAdd: string;
    notebookCatalogSearchPlaceholder: string;
    notebookCatalogSearchEmpty: string;
    notebookCatalogBadgeActive: string;
    notebookCatalogBadgeInactive: string;
    notebookCatalogColSku: string;
    notebookCatalogColNameRo: string;
    notebookCatalogColNameRu: string;
    notebookCatalogColNameEn: string;
    notebookCatalogNamesSection: string;
    notebookCatalogColPhoto: string;
    notebookCatalogColStock: string;
    notebookCatalogPhotoDrop: string;
    notebookCatalogSkuTaken: string;
    notebookCatalogColCover: string;
    notebookCatalogColStrap: string;
    notebookCatalogColBookmark: string;
    notebookLook: {
      section: string;
      hint: string;
      presetA5Hard: string;
      presetA6Hard: string;
      presetA5Spiral: string;
      presetSpiralPen: string;
      width: string;
      height: string;
      thickness: string;
      binding: string;
      bindingHardcover: string;
      bindingSpiral: string;
      finish: string;
      finishLeather: string;
      finishMatte: string;
      details: string;
      strap: string;
      bookmark: string;
      pen: string;
      stickyWindow: string;
      wireColor: string;
      penColor: string;
      accent: string;
      accentNone: string;
      accentBottom: string;
      accentSpine: string;
      accentColor: string;
      accentShare: string;
      textureCork: string;
      texturePlain: string;
      preview3d: string;
      autofillTitle: string;
      autofillHint: string;
      autofillButton: string;
      autofillDone: string;
      autofillError: string;
      noteSupplierSize: string;
      noteSupplierColor: string;
      notePhotoColor: string;
      noteNameColor: string;
      noteNoColor: string;
      notePrintArea: string;
    };
    notebookCatalogColorsSection: string;
    notebookCatalogColPaperKind: string;
    notebookCatalogPaperKindHint: string;
    notebookPaperKindRuled: string;
    notebookPaperKindSquared: string;
    notebookPaperKindDated: string;
    notebookCatalogColActive: string;
    notebookCatalogColSellPrice: string;
    notebookCatalogFieldPurchaseCost: string;
    notebookCatalogColDealerPrice: string;
    notebookCatalogOpenEdit: string;
    notebookCatalogCopy: string;
    notebookCatalogDelete: string;
    notebookCatalogDeleteConfirmTitle: string;
    notebookCatalogDeleteConfirmDescription: (name: string) => string;
    notebookCatalogDeleteBlockedTitle: string;
    notebookCatalogDeleteBlockedDescription: string;
    notebookCatalogDeleteDeactivateInstead: string;
    notebookCatalogDeleteFailed: string;
    notebookCatalogColActions: string;
    notebookCatalogModalAddTitle: string;
    notebookCatalogModalEditTitle: string;
    notebookCatalogCancel: string;
    notebookCatalogInternalNotes: string;
    notebookCatalogSave: string;
    notebookCatalogReceiptOpen: string;
    penCatalogSubtitle: string;
    penCatalogAdd: string;
    penCatalogSearchPlaceholder: string;
    penCatalogSearchEmpty: string;
    penCatalogEmpty: string;
    penCatalogSearchEmptyHint: string;
    penCatalogEmptyHint: string;
    penCatalogColSku: string;
    penCatalogColNameRo: string;
    penCatalogColNameRu: string;
    penCatalogColNameEn: string;
    penCatalogNamesSection: string;
    penCatalogColPhoto: string;
    penCatalogColStock: string;
    penCatalogPhotoDrop: string;
    penCatalogSkuTaken: string;
    penCatalogColBody: string;
    penCatalogColClip: string;
    penCatalogColorsSection: string;
    penCatalogColActive: string;
    penCatalogColSellPrice: string;
    penCatalogFieldPurchaseCost: string;
    penCatalogColDealerPrice: string;
    penCatalogColPrice: string;
    penCatalogColStatus: string;
    penCatalogColActions: string;
    penCatalogModalAddTitle: string;
    penCatalogModalEditTitle: string;
    penCatalogCancel: string;
    penCatalogInternalNotes: string;
    penCatalogSave: string;
    penCatalogBadgeActive: string;
    penCatalogBadgeInactive: string;
    penCatalogOpenEdit: string;
    penCatalogDelete: string;
    penCatalogDeleteConfirmTitle: string;
    penCatalogDeleteConfirmDescription: (penName: string) => string;
    penCatalogDeleteBlockedTitle: string;
    penCatalogDeleteBlockedDescription: string;
    penCatalogDeleteDeactivateInstead: string;
    penCatalogDeleteFailed: string;
    penCatalogCopy: string;
    penCatalogReceiptOpen: string;
    lfMaterialCatalogAdd: string;
    lfMaterialCatalogSearchPlaceholder: string;
    lfMaterialCatalogSearchEmpty: string;
    lfMaterialCatalogBadgeActive: string;
    lfMaterialCatalogBadgeInactive: string;
    lfMaterialCatalogColName: string;
    lfMaterialCatalogColRollWidthM: string;
    /** Wide-format materials sold as sheets (VATMAN A1): admin page, receipt, order wizard. */
    lfSheet: {
      formLabel: string;
      formRoll: string;
      formSheet: string;
      sheetWidthCm: string;
      sheetHeightCm: string;
      marginMm: string;
      retailPerSheet: string;
      dealerPerSheet: string;
      pricePerSheetHint: string;
      formSwitchHint: string;
      sheetSizeRequired: string;
      rollWidthInCmHint: string;
      colSheetSize: string;
      colMargin: string;
      colStockSheets: string;
      colAvgPerSheet: string;
      colPricePerSheet: string;
      /** Unit after a per-sheet price: «MDL / лист». */
      sheetsShort: string;
      /** «2 листа», «5 листов». */
      sheetsQty: (n: number) => string;
      receiptTitle: string;
      receiptQtySheets: string;
      receiptAvgHint: string;
      consumptionHistory: string;
      packPreviewTitle: string;
      directCostLabel: string;
      /** Wizard: «Лист 61×86 см, поле 5 мм». */
      sheetInfo: (sizeCm: string, marginMm: number) => string;
      /** Wizard: «Листов (расчёт): 3 листа A1». */
      sheetsCalc: (label: string) => string;
      /** «Не помещается на лист 61×86». */
      doesNotFit: (sizeCm: string) => string;
      pricePerSheetLine: (priceMdl: number) => string;
      notPriced: string;
      /** Procurement tooltip: sheets needed vs in stock. */
      procurementDetail: (requested: number, stock: number) => string;
    };
    /** Optional catalog override; empty uses roll width minus trim. */
    lfMaterialCatalogColPrintableWidthM: string;
    lfMaterialCatalogPrintableWidthHint: string;
    /** Material COGS hint (WA or legacy). */
    lfMaterialCatalogColEffectiveCostLm: string;
    lfMaterialCatalogColFinalRetailLm: string;
    lfMaterialCatalogColFinalDealerLm: string;
    /** Optional per-material override; empty uses accounting multipliers × effective cost. */
    lfMaterialCatalogManualRetailLmOptional: string;
    lfMaterialCatalogManualDealerLmOptional: string;
    lfMaterialCatalogManualPriceHint: string;
    lfMaterialCatalogManualPriceBadge: string;
    lfMaterialCatalogEffectiveCostHint: string;
    lfMaterialCatalogReferenceInkCostPerSqm: string;
    lfMaterialCatalogColActive: string;
    lfMaterialCatalogColActions: string;
    lfMaterialCatalogModalAddTitle: string;
    lfMaterialCatalogModalEditTitle: string;
    lfMaterialCatalogCancel: string;
    lfMaterialCatalogSave: string;
    lfMaterialCatalogDelete: string;
    lfMaterialCatalogDeleteConfirmTitle: string;
    lfMaterialCatalogDeleteConfirmDescription: (materialName: string) => string;
    lfMaterialCatalogLoadErrorGeneric: string;
    lfMaterialCatalogLoadErrorSetup: string;
    lfMaterialCatalogLoadErrorUnauthorized: string;
    lfMaterialCatalogColStockLm: string;
    lfMaterialCatalogColAvgLm: string;
    lfMaterialCatalogColPurchaseM2: string;
    lfMaterialCatalogReceiptBtn: string;
    /** Per-material price list of fixed sizes (e.g. canvas 21x30 / 30x42 / ...). */
    lfSizePresetsBtn: string;
    lfSizePresetsTitle: string;
    lfSizePresetsAdd: string;
    lfSizePresetsWidthCm: string;
    lfSizePresetsHeightCm: string;
    lfSizePresetsRetail: string;
    lfSizePresetsDealer: string;
    lfSizePresetsSortOrder: string;
    lfSizePresetsActive: string;
    lfSizePresetsActions: string;
    lfSizePresetsEmpty: string;
    lfSizePresetsCountBadge: (n: number) => string;
    lfSizePresetsDuplicateSizeError: string;
    lfSizePresetsSaveFailed: string;
    lfSizePresetsDeleteConfirmTitle: string;
    lfSizePresetsDeleteConfirmBody: (size: string) => string;
    lfRollReceiptModalTitle: string;
    lfRollReceiptQtyLm: string;
    lfRollReceiptTotalMdl: string;
    lfRollReceiptDate: string;
    lfRollReceiptSupplier: string;
    lfRollReceiptNote: string;
    lfRollReceiptSave: string;
    lfRollReceiptHistory: string;
    lfRollReceiptFailed: string;
    sheetPaperCatalogIntro: string;
    sheetPaperCatalogAdd: string;
    sheetPaperCatalogSearchPlaceholder: string;
    sheetPaperCatalogSearchEmpty: string;
    sheetPaperCatalogEmpty: string;
    sheetPaperCatalogColName: string;
    sheetPaperCatalogGsm: string;
    sheetPaperCatalogGsmHint: string;
    sheetPaperCatalogColSheetSize: string;
    sheetPaperCatalogColStockSheets: string;
    sheetPaperCatalogColAvgCost: string;
    sheetPaperCatalogColRetail: string;
    sheetPaperCatalogColDealer: string;
    sheetPaperCatalogColActive: string;
    sheetPaperCatalogColActions: string;
    sheetPaperCatalogWidthCm: string;
    sheetPaperCatalogHeightCm: string;
    sheetPaperCatalogCostPerSheet: string;
    sheetPaperCatalogCostHint: string;
    sheetPaperCatalogPriceHint: string;
    /** A3+-only paper (sheet ≥ 32×45): price per whole A3+ sheet, both sides. */
    sheetPaperCatalogRetailTwoSides: string;
    sheetPaperCatalogDealerTwoSides: string;
    sheetPaperCatalogA3NativeHint: string;
    sheetPaperCatalogA3NativeBadge: string;
    /** Cards that fit one sheet at the studio standard size. */
    sheetPaperCatalogCardsPerSheet: (n: number) => string;
    sheetPaperCatalogModalAddTitle: string;
    sheetPaperCatalogModalEditTitle: string;
    sheetPaperCatalogSave: string;
    sheetPaperCatalogCancel: string;
    sheetPaperCatalogDelete: string;
    sheetPaperCatalogDeleteConfirmTitle: string;
    sheetPaperCatalogDeleteConfirmDescription: (paperName: string) => string;
    /** Archive of rolls / sheet papers (archived = hidden from new orders, history kept). */
    materialArchive: {
      archive: string;
      unarchive: string;
      deleteForever: string;
      showArchive: string;
      badge: string;
      archiveConfirmTitle: string;
      archiveConfirmDescription: (name: string) => string;
      deleteForeverConfirmTitle: string;
      deleteForeverConfirmDescription: (name: string) => string;
      hasHistoryError: string;
      archiveEmpty: string;
    };
    sheetPaperCatalogSaveFailed: string;
    sheetPaperCatalogLoadError: string;
    /** Shared detailed stock receipt UI for piece catalogs (mugs, notebooks, pens). */
    catalogStockReceiptBtn: string;
    catalogStockItemReceiptTitle: string;
    catalogStockBulkReceiptTitle: string;
    catalogStockReceiptQty: string;
    catalogStockReceiptTotalMdl: string;
    catalogStockReceiptUnitCost: string;
    catalogStockReceiptDate: string;
    catalogStockReceiptSupplier: string;
    catalogStockReceiptNote: string;
    catalogStockReceiptSave: string;
    catalogStockReceiptFailed: string;
    catalogStockReceiptInvalidLine: string;
    catalogStockReceiptNoLines: string;
    catalogStockReceiptInvoiceTotal: string;
    catalogStockReceiptSearch: string;
    catalogStockReceiptCurrentStock: string;
    catalogStockAvgCost: string;
    catalogStockAvgCostHint: string;
    catalogStockCostFromCatalog: string;
    catalogStockReceiptsTitle: string;
    catalogStockMovementsTitle: string;
    catalogStockHistoryEmpty: string;
    catalogStockHistoryLoading: string;
    catalogStockMovementSale: (orderNum: number) => string;
    catalogStockMovementReturn: string;
    catalogStockMovementReceipt: string;
    catalogStockMovementAdjust: string;
    sheetPaperReceiptBtn: string;
    sheetPaperReceiptModalTitle: string;
    sheetPaperReceiptQtySheets: string;
    sheetPaperReceiptTotalMdl: string;
    sheetPaperReceiptDate: string;
    sheetPaperReceiptSupplier: string;
    sheetPaperReceiptNote: string;
    sheetPaperReceiptSave: string;
    sheetPaperReceiptFailed: string;
    sheetPaperHistoryBtn: string;
    sheetPaperHistoryTitle: string;
    sheetPaperHistoryEmpty: string;
    sheetPaperHistoryLoading: string;
    sheetPaperMovementSale: (orderNum: number) => string;
    sheetPaperMovementReturn: string;
    sheetPaperMovementReceipt: string;
    sheetPaperMovementAdjust: string;
    /** Admin order list / workshop: business-card line summary. */
    bcOrderLineRunLabel: (quantity: number) => string;
    bcOrderLineSheetsLabel: (sheets: number) => string;
    bcOrderLineSidesOne: string;
    bcOrderLineSidesTwo: string;
    /** Storefront card: how the artwork is put on the card (crop to fill / fit with white margins). */
    bcOrderLineFitCover: string;
    bcOrderLineFitContain: string;
    /** Storefront sheet products: lamination finish and rounded corners (business cards). */
    bcOrderLineLaminationGloss: string;
    bcOrderLineLaminationMatte: string;
    bcOrderLineRoundedCorners: string;
    bcOrderLineCardSizeLabel: (widthCm: number, heightCm: number) => string;
    /** "10 per sheet" — makes the run/sheet relation explicit in summaries. */
    bcOrderLinePerSheetLabel: (cardsPerSheet: number) => string;
    /** Admin wizard: bleed check of the uploaded business-card artwork. */
    bcArtworkFaceFront: string;
    bcArtworkFaceBack: string;
    bcArtworkChecking: (face: string) => string;
    bcArtworkOk: (face: string, requiredW: number, requiredH: number) => string;
    flyerArtworkBleedGenerated: (face: string, bleedMm: number) => string;
    bcArtworkNoBleed: (
      face: string,
      requiredW: number,
      requiredH: number,
      trimW: number,
      trimH: number,
      bleedMm: number,
    ) => string;
    bcArtworkTooSmall: (
      face: string,
      actualW: number,
      actualH: number,
      requiredW: number,
      requiredH: number,
    ) => string;
    bcArtworkWrongProportions: (
      face: string,
      actualW: number,
      actualH: number,
      requiredW: number,
      requiredH: number,
    ) => string;
    bcArtworkUnreadable: (face: string, bleedMm: number) => string;
    /** Workshop board: build and download the imposition PDF. */
    bcLayoutDownloadBtn: string;
    bcLayoutBuilding: string;
    bcLayoutFailed: string;
    bcLayoutNotRaster: string;
    bcLayoutPdfUnreadable: string;
    /** Production settings: minimum sell per business-card line. */
    printProcessLargeFormatRoll: string;
    printProcessUvRigid: string;
    printProcessDtfTextile: string;
    lfRollConsumptionHistory: string;
    stockConsumptionEmpty: string;
    stockConsumptionKindOrderSale: string;
    stockConsumptionKindOrderReturn: string;
    stockConsumptionKindProcurementBacklog: string;
    /** Layout printed on this roll instead of the ordered one (−lm). */
    stockConsumptionKindLayoutTransferOut: string;
    /** Counterpart: lm returned to the previously charged roll (+lm). */
    stockConsumptionKindLayoutTransferBack: string;
    stockConsumptionKindLayoutPoolReturn: string;
    stockConsumptionLabelMaterialCost: string;
    stockConsumptionLabelMaterialSell: string;
    stockConsumptionOrderNumber: (n: number) => string;
    clientName: string;
    clientNamePlaceholder: string;
    clientPhonePlaceholder: string;
    copiesInputPlaceholder: string;
    filterAll: string;
    rowsPerPage: string;
    /** Tooltip on a capped orders count («1000+»): more than `n` orders match. */
    ordersCountCappedHint: (n: number) => string;
    filterMine: string;
    filterCreatedBy: string;
    filterCreatedByAll: string;
    filterCreatedByStaff: string;
    filterCreatedByDealers: string;
    filterCreatedByShop: string;
    filterCreatedByGuests: string;
    filterCreatedBySearch: string;
    filterClient: string;
    filterClientAll: string;
    filterClientDealers: string;
    filterClientDealerBadge: string;
    filterCreatedByNotFound: string;
    filterClientNotFound: string;
    filterCreatedByDealerUser: (name: string) => string;
    filterCreatedByCabinetUser: (name: string) => string;
    filterClientSearch: string;
    filterClientTypeHint: string;
    filterActiveLabel: string;
    filterChipRemove: string;
    filterResetAll: string;
    /** «Ещё фильтры» (stage 2) of the admin orders list. */
    filterMore: string;
    filterMoreActive: (count: number) => string;
    filterType: string;
    filterTypeAll: string;
    filterTypeCount: (count: number) => string;
    filterTypeSearch: string;
    filterTypeClear: string;
    filterUrgentOnly: string;
    filterUrgentChip: string;
    filterPaid: string;
    filterPaidAll: string;
    filterPaidYes: string;
    filterPaidNo: string;
    filterDelivery: string;
    filterDeliveryAll: string;
    filterDeliveryPickup: string;
    filterDeliveryCourierChisinau: string;
    filterDeliveryCourierMoldova: string;
    filterSentBy: string;
    filterSentByAll: string;
    filterSentBySearch: string;
    filterSentByEmpty: string;
    filterInProgress: string;
    filterProcurementOnly: string;
    procurementTodayBanner: (count: number) => string;
    procurementBadge: string;
    procurementDetail: (requested: number, stockAtOrder: number) => string;
    procurementDetailLfRoll: (requestedLm: number, stockLm: number) => string;
    procurementDetailInk: (
      requestedMl: number,
      stockMl: number,
      processName?: string,
    ) => string;
    filterWorkshop: string;
    workshopSidebarHint: string;
    filterByStatus: string;
    filterByStatusAll: string;
    filterByDate: string;
    filterDateFrom: string;
    filterDateTo: string;
    filterDateClear: string;
    orderCreated: string;
    creatingOrder: string;
    createdByLabel: string;
    sentByLabel: string;
    editOrder: string;
    deleteOrder: string;
    deleteConfirm: string;
    deleteConfirmText: string;
    cancel: string;
    save: string;
    saving: string;
    prio: string;
    prioOn: string;
    prioOff: string;
    price: string;
    pricePlaceholder: string;
    currency: string;
    paid: string;
    unpaid: string;
    markPaid: string;
    markUnpaid: string;
    history: string;
    noHistory: string;
    historyOrderCreated: string;
    /** Short badge per order-log action (unknown actions fall back to the raw code). */
    historyActionLabels: Record<string, string>;
    historyStatusChanged: (from: string, to: string) => string;
    historyFieldUpdated: (field: string, from: string, to: string) => string;
    historyFileAdded: (fileName: string) => string;
    historyFileRemoved: (fileName: string) => string;
    historyFileUpdated: (fileName: string) => string;
    historyFieldPrice: string;
    historyFieldPrio: string;
    historyFieldPaid: string;
    historyFieldNotes: string;
    historyFieldPhone: string;
    historyFieldClientName: string;
    historyFieldClientId: string;
    historyFieldIssueReason: string;
    historyValueTrue: string;
    historyValueFalse: string;
    historyValueEmpty: string;
    historyClient: string;
    historyOrderDeleted: string;
    historyOrderRestored: string;
    /** Paynet paid another amount than the order total (the order is not settled). */
    historyPaymentMismatch: (paid: string, total: string, ref: string) => string;
    /** Top nav: invoices ("Cont spre plata"). Studio admin + superadmin. */
    navInvoices: string;
    /** Top nav: bookkeeping hub (reconciliation + e-Factura). Admin + superadmin. */
    navBookkeeping: string;
    /** Short subtitle under the bookkeeping page title. */
    bookkeepingSubtitle: string;
    /** Bookkeeping segment: bank reconciliation / debtors. */
    bookkeepingTabReconciliation: string;
    /** Bookkeeping segment: outgoing fiscal invoices (seller). */
    bookkeepingTabSales: string;
    /** Bookkeeping segment: outgoing payments / purchases (buyer). */
    bookkeepingTabPurchases: string;
    bookkeepingTabSettlements: string;
    bookkeepingTabQuestions: string;
    /** @deprecated Prefer bookkeepingTabSales */
    bookkeepingTabFiscal: string;
    /** Legacy label (kept for i18n reuse). */
    navReconciliation: string;
    /** Legacy label (kept for i18n reuse). */
    navFiscalInvoices: string;
    /** Top nav: supplier / outgoing payments analysis. Admin + superadmin. */
    navSuppliers: string;
    /** Top nav: app settings (supplier/company profile). Superadmin only. */
    navSettings: string;
    /** Top nav: profit / accounting analytics. Superadmin only. */
    navAccounting: string;
    navTrash: string;
    navDesignStudio: string;
    designStudio: {
      title: string;
      subtitle: string;
      clipartNav: string;
      newDesign: string;
      searchTitle: string;
      allTags: string;
      selectedCount: (n: number) => string;
      createOrder: string;
      emptyLibrary: string;
      noPreview: string;
      duplicate: string;
      toOrder: string;
      deleteDesignTitle: string;
      deleteDesignDescription: string;
      deletePartialFailed: (failed: number, total: number) => string;
      sizeCm: (w: number, h: number) => string;
      createTitle: string;
      nameLabel: string;
      defaultTitle: string;
      targetNotebook: string;
      targetMug: string;
      targetCustom: string;
      widthCm: string;
      heightCm: string;
      cancel: string;
      create: string;
      createFailed: string;
      backToLibrary: string;
      notFound: string;
      loadFailed: string;
      backStudio: string;
      undo: string;
      redo: string;
      save: string;
      saving: string;
      saved: string;
      saveError: string;
      clipartTitle: string;
      clipartSubtitle: string;
      uploadHeading: string;
      categoryLabel: string;
      categoryPlaceholder: string;
      tagsLabel: string;
      dropClipart: string;
      search: string;
      allCategories: string;
      emptyAssets: string;
      delete: string;
      deleteAssetTitle: string;
      deleteAssetDescription: string;
      uploadFailed: string;
      tabText: string;
      tabPhoto: string;
      tabClipart: string;
      tabShapes: string;
      tabBackground: string;
      textHint: string;
      emptyText: string;
      presetName: string;
      presetHeadline: string;
      presetDedication: string;
      presetFooter: string;
      shapeRect: string;
      shapeEllipse: string;
      shapeLine: string;
      bgHint: string;
      customColor: string;
      photoHint: string;
      photoFormats: string;
      photoFailed: string;
      clipartSearch: string;
      clipartEmpty: string;
      inspectorEmpty: string;
      kindText: string;
      kindImage: string;
      kindShape: string;
      bringForward: string;
      sendBackward: string;
      alignCanvas: string;
      alignLeft: string;
      alignCenter: string;
      alignRight: string;
      alignTop: string;
      alignMiddle: string;
      alignBottom: string;
      layers: string;
      layerLocked: string;
      position: string;
      posX: string;
      posY: string;
      width: string;
      height: string;
      rotation: (deg: number) => string;
      opacity: (pct: number) => string;
      content: string;
      font: string;
      latinOnly: string;
      size: string;
      tracking: string;
      lineHeight: (v: string) => string;
      color: string;
      crop: string;
      fitContain: string;
      fitCover: string;
      flip: string;
      mask: string;
      maskNone: string;
      maskRounded: string;
      maskCircle: string;
      maskHeart: string;
      border: string;
      thickness: string;
      fill: string;
      noFill: string;
      withFill: string;
      stroke: string;
      line: string;
      cornerRadius: string;
      radius: string;
      zoomIn: string;
      zoomOut: string;
      zoomFit: string;
      zoomPercent: (n: number) => string;
      orderPrefillLoading: string;
      orderPrefillNoRender: string;
      orderPrefillFileFailed: string;
    };
    trashTitle: string;
    trashSubtitle: string;
    trashEmpty: string;
    trashInfo: string;
    trashDeletedAt: string;
    trashDeletedBy: string;
    trashDaysRemaining: string;
    trashRestore: string;
    trashRestoring: string;
    trashPermanentDelete: string;
    trashPermanentConfirmText: string;
    trashRestored: string;
    trashMoveToTrash: string;
    navUsers: string;
    /** Top nav: standalone workshop batch layout tools (workshop / super admin only). */
    navWorkshopBatches: string;
    usersTitle: string;
    usersSubtitle: string;
    usersAdd: string;
    usersLogin: string;
    usersDisplayName: string;
    usersRole: string;
    usersPassword: string;
    usersNewPassword: string;
    usersNewPasswordHint: string;
    usersSave: string;
    usersCreating: string;
    usersUpdating: string;
    usersEdit: string;
    usersDelete: string;
    usersDeleteConfirm: string;
    usersCannotDeleteSelf: string;
    usersNoRows: string;
  };
  statuses: {
    NEW: string;
    IN_PROGRESS: string;
    READY_IN_STUDIO: string;
    SENT_TO_WORKSHOP: string;
    WORKSHOP_PRINTING: string;
    WORKSHOP_READY: string;
    RETURNED_TO_STUDIO: string;
    DELIVERED: string;
    ISSUE: string;
  };
  /** Order status as the cabinet client / track page sees it (`ClientVisibleStatus`). */
  clientStatuses: {
    accepted: string;
    queued: string;
    printing: string;
    readyInWorkshop: string;
    readyInStudio: string;
    delivered: string;
    issue: string;
    cancelled: string;
  };
  /** Short texts under the client status (cabinet order page, track page) and around it. */
  clientStatusText: {
    acceptedHint: string;
    deliveredHint: string;
    pickupAddress: (address: string) => string;
    /** Timeline step when the order came from the workshop to the studio. */
    movedFromWorkshop: string;
    /** Orders list quick filter covering both «ready» states. */
    pickupFilter: string;
  };
  track: {
    title: string;
    errorTitle: string;
    issueMessage: string;
    refresh: string;
    lastUpdated: string;
    expiredInfo: string;
    contactInfo: string;
    errorNotFound: string;
    errorExpired: string;
    newPrint: string;
  };
  mug: {
    productPaperPrint: string;
    productPaperPrintHint: string;
    productMug: string;
    mugDesignerHint: string;
    mugUploadHint: string;
    chooseProduct: string;
    chooseTemplate: string;
    uploadPhotos: string;
    addPhoto: string;
    removePhoto: string;
    photoSlot: (n: number) => string;
    addText: string;
    textPlaceholder: string;
    fontFamily: string;
    textColor: string;
    preview: string;
    rotate3d: string;
    loading3d: string;
    confirmLayout: string;
    stepTemplate: string;
    stepMug: string;
    stepCustomize: string;
    stepPreview: string;
    stepDetails: string;
    /** Compact progress subtitle, e.g. "2/6 · Mug" */
    stepProgressLine: (current: number, total: number, stepName: string) => string;
    /** Hint under the photo uploader, e.g. "Up to 3 photos". `n` is the template's `maxPhotos`. */
    maxPhotos: (n: number) => string;
    generating: string;
    templateClassic: string;
    templatePhotoTextPhoto: string;
    templatePhotoText: string;
    templateTextPhoto: string;
    templateFullOverlay: string;
    templateCollage: string;
    templatePanorama: string;
    templatePanoramaNoText: string;
    templateThreePhotos: string;
    templatePolaroidTrio: string;
    templateBigQuote: string;
    templateHeartLove: string;
    fitCover: string;
    fitContain: string;
    alignLeft: string;
    alignCenter: string;
    alignRight: string;
    background: string;
    /** Hint shown above colour swatches when some are hidden because they match the mug body colour. */
    paletteFilteredHint: string;
    confirmHint: string;
    mugModeEditor: string;
    mugModeUpload: string;
    uploadReadyLayout: string;
    uploadLayoutHint: string;
    removeLayout: string;
    mugProductPickLabel: string;
    mugProductPickHint: string;
    mugProductCatalogEmpty: string;
    mugProductOtherLabel: string;
    mugProductOtherHint: string;
    productNotebook: string;
  };
  notebook: {
    productNotebook: string;
    /** «Печать с двух сторон»: back cover of a notebook (order wizard, stock card). */
    backSide: {
      checkbox: string;
      /** After the surcharge: «за шт.». */
      perPiece: string;
      /** Staff view of a dealer row whose card has no dealer back-cover price. */
      dealerPricePending: string;
      sides: { front: string; back: string };
      missingBack: string;
      /** Order summary: «двусторонняя печать». */
      twoSided: string;
      stockTitle: string;
      stockHint: string;
    };
    notebookDesignerHint: string;
    notebookUploadHint: string;
    chooseTemplate: string;
    uploadPhotos: string;
    addPhoto: string;
    removePhoto: string;
    photoSlot: (n: number) => string;
    addText: string;
    textPlaceholder: string;
    fontFamily: string;
    textColor: string;
    preview: string;
    rotate3d: string;
    loading3d: string;
    confirmLayout: string;
    stepTemplate: string;
    stepNotebook: string;
    stepCustomize: string;
    stepPreview: string;
    stepDetails: string;
    stepProgressLine: (current: number, total: number, stepName: string) => string;
    /** Hint under the photo uploader, e.g. "Up to 3 photos". `n` is the template's `maxPhotos`. */
    maxPhotos: (n: number) => string;
    generating: string;
    templateClassic: string;
    templatePhotoTextPhoto: string;
    templatePhotoText: string;
    templateTextPhoto: string;
    templatePanorama: string;
    templatePanoramaNoText: string;
    templateThreePhotos: string;
    templatePolaroidTrio: string;
    templateBigQuote: string;
    templateHeartLove: string;
    templateCollage: string;
    templateSplitHorizontal: string;
    templateGridQuad: string;
    fitCover: string;
    fitContain: string;
    background: string;
    /** Hint shown above colour swatches when some are hidden because they match the notebook cover colour. */
    paletteFilteredHint: string;
    confirmHint: string;
    notebookModeEditor: string;
    notebookModeUpload: string;
    uploadReadyLayout: string;
    uploadLayoutHint: string;
    removeLayout: string;
    notebookProductPickLabel: string;
    notebookProductPickHint: string;
    notebookProductCatalogEmpty: string;
    notebookProductOtherLabel: string;
    notebookProductOtherHint: string;
  };
  pen: {
    productPen: string;
    penEditorHint: string;
    penEditor2DTitle: string;
    pen3dPreviewUnavailable: string;
    penComingSoon: string;
    penModeEditor: string;
    stepTemplate: string;
    stepPen: string;
    stepCustomize: string;
    stepPreview: string;
    stepDetails: string;
    stepProgressLine: (step: number, total: number, stepName: string) => string;
    chooseTemplate: string;
    templateTextOnly: string;
    templateLogoText: string;
    templateTextLogo: string;
    templateLogoOnly: string;
    templatePhotoOnly: string;
    uploadLogos: string;
    addLogo: string;
    textLabel: string;
    textPlaceholder: string;
    fontLabel: string;
    textColorLabel: string;
    backgroundColorLabel: string;
    fitCover: string;
    fitContain: string;
    confirmLayout: string;
    confirmHint: string;
    generating: string;
    penProductPickLabel: string;
    penProductPickHint: string;
    penProductCatalogEmpty: string;
    penProductOtherLabel: string;
    penProductOtherHint: string;
  };
  /** Walk-in thermos and pillow: their pages are the constructor (`i18n.constructor.ts`). */
  thermos: {
    productThermos: string;
  };
  pillow: {
    productPillow: string;
    fileFront: string;
    fileBack: string;
  };
  /** Walk-in photo puzzle (`/puzzle`): the constructor. */
  puzzle: {
    productPuzzle: string;
  };
  /** Walk-in mouse pad (`/mousepad`): the constructor. */
  mousepad: {
    productMousepad: string;
  };
  /** Why an order form was not sent (`lib/orderSubmit/sendOrder.ts`). */
  orderSend: {
    lost: string;
    offline: string;
    signedOut: string;
    conflict: string;
    staffConflict: string;
    /** More positions than an order can hold (`too_many_order_lines`). */
    tooManyLines: (max: number) => string;
  };
  approve: {
    title: string;
    subtitle: string;
    approveButton: string;
    requestChangesButton: string;
    feedbackPlaceholder: string;
    feedbackLabel: string;
    sendFeedback: string;
    approvedTitle: string;
    approvedMessage: string;
    changesRequestedTitle: string;
    changesRequestedMessage: string;
    alreadyApproved: string;
    alreadyRequested: string;
    editMugLayout: string;
    editNotebookLayout: string;
    clientFeedback: string;
    preview2d: string;
    preview3d: string;
  };
  login: {
    title: string;
    nameLabel: string;
    namePlaceholder: string;
    passwordLabel: string;
    passwordPlaceholder: string;
    submitButton: string;
    loggingIn: string;
    error: string;
    errorServer: string;
    logout: string;
  };
  productPicker: {
    /** Placeholder for the search input above the product grid */
    searchPlaceholder: string;
    /** Shown when search/filter yields no results */
    noResults: string;
    /** Section heading when picking a product (step 1 of the picker) */
    pickProduct: string;
    /** Section heading when picking a mode (step 2 of the picker) */
    pickMode: string;
    /** Back button label between mode-step and product-step */
    back: string;
    /** Admin order menu: stock categories («Кружки», «Блокноты»…). */
    stockGroup: string;
    /** Admin order menu: printing on the client's own item. */
    clientGroup: string;
    clientUv: string;
    clientUvHint: string;
    uvDtfStickers: string;
    uvDtfStickersHint: string;
    clientSublimation: string;
    clientSublimationHint: string;
    clientDtf: string;
    clientDtfHint: string;
    /** Print method switch on a row whose item can be printed several ways. */
    methodSwitch: string;
    /** Section headings in the order wizard product menu */
    groups: Record<ProductPickerGroup, string>;
  };
  /** Customer-portal (личный кабинет) UI. */
  cabinet: {
    headerTitle: string;
    navOrders: string;
    navProfile: string;
    navNewOrder: string;
    /** Cabinet nav: invoices list (read-only). */
    navInvoices: string;
    /** Cabinet invoices (read-only). */
    invoices: {
      pageTitle: string;
      pageSubtitle: string;
      empty: string;
      colNumber: string;
      colDate: string;
      colAmount: string;
      colStatus: string;
      colValidUntil: string;
      statusIssued: string;
      statusPaid: string;
      statusCancelled: string;
      statusExpired: string;
      detailTitle: (n: string) => string;
      detailBack: string;
      detailDownloadPdf: string;
      detailNotPaidHint: string;
      detailPaidHint: string;
      detailCancelledHint: string;
    };
    logout: string;
    loginCta: string;
    loginButton: string;
    dealerBadge: string;
    /** "Welcome, X" greeting on the dashboard. */
    welcome: (name: string) => string;
    ordersTitle: string;
    ordersSubtitle: string;
    ordersEmpty: string;
    ordersEmptyHint: string;
    ordersStartNew: string;
    /** Compact "+ Comandă" button used in the orders header (desktop + mobile FAB). */
    newOrderButton: string;
    /** Counter shown below the orders title, e.g. "3 orders". */
    ordersCount: (n: number) => string;
    orderProductPaper: string;
    /** Order with positions of different products. */
    orderProductMixed: string;
    orderProductMug: string;
    orderProductNotebook: string;
    orderProductPen: string;
    orderProductLargeFormat: string;
    orderProductBusinessCard: string;
    orderProductFlyer: string;
    /** Table column headers for the desktop orders list view. */
    ordersColStatus: string;
    ordersColNumber: string;
    ordersColDate: string;
    ordersColProduct: string;
    ordersColFiles: string;
    ordersColAmount: string;
    /** "Amount due" summary above the orders table. */
    amountDue: string;
    amountDuePaidAll: string;
    amountDueUnpaidCount: (n: number) => string;
    /** Filter strings used in the orders list toolbar. */
    ordersFilterAllStatuses: string;
    ordersFilterClear: string;
    ordersSearchPlaceholder: string;
    ordersNoMatches: string;
    /** Sort picker label (phone layout, where there are no column headers). */
    ordersSortLabel: string;
    /** Files cell of the orders list: "3 files", show all / hide. */
    ordersFilesCount: (n: number) => string;
    ordersFilesShowAll: (n: number) => string;
    /** Header of a multi-position order in the list, «3 позиции». */
    ordersPositionsCount: (n: number) => string;
    /** Under the positions shown in a list row, «ещё 2 позиции». */
    ordersMorePositions: (n: number) => string;
    ordersFilesHide: string;
    orderCreatedAt: string;
    orderPrice: string;
    orderPaid: string;
    orderUnpaid: string;
    orderViewDetails: string;
    orderDetailTitle: (n: number) => string;
    orderDetailFiles: string;
    orderDetailNotes: string;
    orderDetailBack: string;
    orderDetailNoFiles: string;
    /** Client <-> studio message thread on the order detail screen. */
    orderDetailMessages: string;
    messagesEmpty: string;
    messagePlaceholder: string;
    messageSend: string;
    messageSending: string;
    messagesYou: string;
    messagesStudio: string;
    messageEdited: string;
    /** Toast + badge for new unread studio messages in the cabinet. */
    newMessageToast: string;
    /** Toast: new studio messages in several orders at once («Новые сообщения в 3 заказах»). */
    newMessagesInOrders: (orders: number) => string;
    /** Order page banner: unread studio message(s), click scrolls to the chat. */
    studioMessageBanner: (count: number) => string;
    studioMessageBannerGo: string;
    /** Orders list quick filter: orders with unread studio messages. */
    filterUnreadMessages: string;
    unreadMessages: string;
    /** Per-file action buttons on the cabinet order detail screen. */
    orderFilePreview: string;
    orderFileDownload: string;
    orderFileClose: string;
    /** Hint shown in preview modal for non-image, non-PDF files. */
    orderFilePreviewUnavailable: string;
    /** Plural-ish "X pages" / "× N copies" used in file meta line. */
    orderFilePages: (n: number) => string;
    orderFileCopies: (n: number) => string;
    /** Layout preview heading on the order detail screen (mug/notebook). */
    orderDetailLayout: string;
    /** Order detail: positions block heading, «Позиции (3)». */
    orderDetailPositions: (n: number) => string;
    /** Order detail: client-visible status history card. */
    orderDetailStatusHistory: string;
    /** Order detail: why the order has a problem (status «issue»). */
    orderDetailIssueReason: string;
    /** Order detail: the customer's own comment on the proof approval page. */
    orderDetailApprovalFeedback: string;
    /** Order detail: «оплачено 3 ноября» under the paid badge. */
    orderDetailPaidAt: (date: string) => string;
    /** Order detail: phone the studio will call about this order. */
    orderDetailContactPhone: string;
    profileTitle: string;
    profileSubtitle: string;
    profilePhone: string;
    profilePhoneLocked: string;
    profilePersonName: string;
    profileCompanyName: string;
    profileCompanyIdno: string;
    profileEmail: string;
    profileNewPassword: string;
    profileNewPasswordHint: string;
    profileSave: string;
    profileSaving: string;
    profileSaved: string;
    profileSaveFailed: string;
    /** Banner shown to dealers across the cabinet so they know prices are wholesale. */
    dealerPricingBanner: string;
    /** Placeholder cards on the orders dashboard. */
    productLinks: {
      title: string;
      paper: string;
      mug: string;
      notebook: string;
    };
    /** Dedicated /cabinet/orders/new page. */
    newOrder: {
      title: string;
      subtitle: string;
      backToOrders: string;
      paperTitle: string;
      paperDescription: string;
      mugTitle: string;
      mugDescription: string;
      notebookTitle: string;
      notebookDescription: string;
      cta: string;
      /** Compact product type tabs at the top of the wide form. */
      tabPaper: string;
      tabMug: string;
      tabNotebook: string;
      tabPen: string;
      /** Large-format (wide-format roll printing) tab + section. */
      tabLargeFormat: string;
      lfMaterialLabel: string;
      lfSizeLabel: string;
      /** "Custom size" chip shown alongside the material's size presets. */
      lfPresetCustom: string;
      lfWidthLabel: string;
      lfHeightLabel: string;
      lfQuantityLabel: string;
      /** Final price block heading. */
      lfEstimatedPrice: string;
      /** Unit of a per-linear-meter rate, bare (the amount carries the currency): "240,00 MDL / m". */
      lfPerLinearMeter: string;
      /** Linear meters consumed, e.g. "≈ 1.8 m of roll". */
      lfLinearMeters: (meters: number) => string;
      /** Sheet material (VATMAN A1): «3 листа A1». */
      lfSheetsCount: (count: number, format: string) => string;
      /** «Не помещается на лист 61×86». */
      lfSheetDoesNotFit: (sizeCm: string) => string;
      lfPerSheet: string;
      lfSheetDoesNotFitAny: string;
      /** Sheet material without a price yet. */
      lfSheetNoPrice: string;
      lfSheetPreviewTitle: string;
      lfSheetPreviewEmpty: string;
      /** Roll-pack diagram heading + empty hint. */
      lfPreviewTitle: string;
      lfPreviewEmpty: string;
      /** Validation / pricing errors surfaced inline. */
      lfDoesNotFit: string;
      lfQuantityTooLarge: string;
      lfRequiresLogin: string;
      /** Tier pills next to the price. */
      lfTierRetail: string;
      lfTierDealer: string;
      /** Informational hint showing which roll width was used for family-based pricing. */
      lfBillingRollHint: (widthMeters: number) => string;
      /** Dealer order wizard: confirm-step total computed by the server. */
      wizardTotalTitle: string;
      wizardTotalLoading: string;
      wizardTotalPartial: string;
      wizardTotalFailed: string;
      wizardNotesTitle: string;
      /** Dealer wizard: a line without a price — the studio prices it. */
      studioPricesLine: string;
      /** Informational hint showing billing material name and print dimensions (admin only). */
      lfBillingMaterialHint: (materialName: string, widthCm: number, heightCm: number) => string;
      /** File picker for the print-ready artwork. */
      lfUploadLabel: string;
      lfUploadHint: string;
      lfFileChosen: (name: string) => string;
      /** Shown while there are no active large-format materials. */
      lfNoMaterials: string;
      /** Business cards tab + section. */
      tabBusinessCard: string;
      tabFlyer: string;
      bcPaperLabel: string;
      bcQuantityLabel: string;
      /** Run size chips (12 / 96 / 500 ...). */
      bcQuantityPresetLabel: (n: number) => string;
      bcSidesLabel: string;
      bcSidesOne: string;
      bcSidesTwo: string;
      bcCardSizeLabel: string;
      /** Finished-size picker: two studio standards plus a free-form size. */
      bcSizeLabel: string;
      /** "9 × 5 cm · 12 per sheet". */
      bcSizePresetLabel: (
        widthCm: number,
        heightCm: number,
        cardsPerSheet: number,
      ) => string;
      bcSizeCustomLabel: string;
      bcSizeCustomWidth: string;
      bcSizeCustomHeight: string;
      /** Explains that artwork must include bleed on every side. */
      bcBleedHint: (bleedMm: number) => string;
      flyerBleedHint: (bleedMm: number) => string;
      /** "120 cards = 10 sheets (12 per sheet)". */
      bcSheetsSummary: (
        quantity: number,
        sheets: number,
        cardsPerSheet: number,
      ) => string;
      /** "Rounded 100 up to 108 so every sheet is full". */
      bcQuantitySnapHint: (requested: number, snapped: number) => string;
      /** Hint under the run field: "in steps of 12". */
      bcQuantityStepHint: (cardsPerSheet: number) => string;
      bcQuantityPacksHint: (packs: string) => string;
      bcPreviewTitle: string;
      bcEstimatedPrice: string;
      /** Unit of the per-sheet rate, bare: "15,00 MDL / sheet". */
      bcPerSheet: string;
      /** Unit of a per-card (shop-priced) business-card rate, bare: "1,50 MDL / card". */
      bcPerCard: string;
      bcUploadLabelFront: string;
      bcUploadLabelBack: string;
      bcUploadHint: string;
      bcNoPapers: string;
      bcRequiresLogin: string;
      bcDoesNotFit: string;
      flyerUploadLabelFront: string;
      flyerUploadLabelBack: string;
      flyerUploadHint: string;
      flyerNoPapers: string;
      flyerDoesNotFit: string;
      /** Notes textarea (optional). */
      notesLabel: string;
      notesPlaceholder: string;
      /** Banner above the form: "Sending order as Victoria · +373..." */
      sendingAs: (name: string) => string;
      /** Button labels. */
      submit: string;
      submitting: string;
      /** Generic submit failure. */
      submitFailed: string;
      /** Stock conflict from POST /api/orders (mug/notebook). */
      stockInsufficient: (requested: number, available: number) => string;
      /** Multi-position order builder (fixed product blocks). */
      /** Drop hint inside the mug/notebook block dropzones. */
      blockDropTitle: string;
      /** Adds an expandable editor row to the mug/notebook block. */
      designInEditor: string;
      /** Header of an editor row (layout designed in the editor). */
      editorRowTitle: string;
      /** Aria label of the compact per-row SKU select. */
      modelLabel: string;
      /** Adds another large-format sub-position. */
      lfAddSize: string;
      removePosition: string;
      positionsSummary: (n: number) => string;
      estimatedTotal: string;
    };
  };
  /** Customer-portal authentication screens. */
  cabinetAuth: {
    loginTitle: string;
    loginSubtitle: string;
    loginPhoneLabel: string;
    loginPasswordLabel: string;
    loginSubmit: string;
    loginSubmitting: string;
    loginError: string;
    noAccessContactStudio: string;
    haveAccount: string;
    goToLogin: string;
    /** Button label of the standalone CTA at the bottom of public landing pages. */
    publicCtaButton: string;
    /** Discreet toggle shown under the client form to reveal the staff form. */
    staffToggle: string;
    /** Toggle shown under the staff form to return to the client form. */
    clientToggle: string;
  };
  /** Tier-aware pricing labels (used both in cabinet and in editors). */
  pricing: {
    retailTier: string;
    dealerTier: string;
    /** Compact pill near a price, e.g. "Dealer". */
    tierBadgeRetail: string;
    tierBadgeDealer: string;
  };
  /** Admin invoices ("Cont spre plata") page + workflow. */
  invoices: {
    pageTitle: string;
    pageSubtitle: string;
    newButton: string;
    backToList: string;
    listLoading: string;
    listEmpty: string;
    listEmptyHint: string;
    colNumber: string;
    colDate: string;
    colClient: string;
    colStatus: string;
    colAmount: string;
    colValidUntil: string;
    colCreatedBy: string;
    createdByUnknown: string;
    statusDraft: string;
    statusIssued: string;
    statusPaid: string;
    statusCancelled: string;
    statusExpired: string;
    filterStatus: string;
    filterStatusAll: string;
    filterClient: string;
    filterDateFrom: string;
    filterDateTo: string;
    filterClear: string;
    filterAuthor: string;
    filterAuthorAll: string;
    filterAuthorMine: string;
    searchPlaceholder: string;
    newTitle: string;
    payerSection: string;
    payerSelect: string;
    payerSelected: string;
    payerCreate: string;
    payerCreated: string;
    payerCompanyHint: string;
    payerIndividualHint: string;
    payerMissingFields: string;
    itemsSection: string;
    itemsAddLine: string;
    itemsAddFromOrder: string;
    itemsHeaderArticle: string;
    itemsHeaderQty: string;
    itemsHeaderUnit: string;
    itemsHeaderPrice: string;
    itemsHeaderTotal: string;
    itemsRemove: string;
    itemsLinkedOrder: (n: number) => string;
    itemsUnitDefault: string;
    itemsDescriptionPlaceholder: string;
    paramsSection: string;
    paramIssueDate: string;
    paramValidityDays: string;
    paramLocale: string;
    paramNotes: string;
    notesPlaceholder: string;
    totalsSection: string;
    totalSubtotal: string;
    totalVat: string;
    totalDue: string;
    saveDraft: string;
    saveChanges: string;
    saving: string;
    savedDraft: string;
    saveFailed: string;
    issueAndDownload: string;
    issuing: string;
    issuedSuccess: string;
    issueFailed: string;
    detailIssue: string;
    detailMarkPaid: string;
    detailMarkUnpaid: string;
    detailCancel: string;
    detailDownloadPdf: string;
    detailEdit: string;
    detailDelete: string;
    detailHistory: string;
    detailHistoryCreated: string;
    detailHistoryCreatedBy: (name: string) => string;
    detailHistoryIssued: string;
    detailHistoryPaid: string;
    detailHistoryCancelled: string;
    detailValidUntil: string;
    detailExpired: string;
    /** Goods of an order whose products cannot be named. */
    orderGoods: string;
    detailLinkedOrder: (n: number) => string;
    detailLinkedOrderOpen: string;
    detailNoLines: string;
    markPaidTitle: string;
    markPaidNoteLabel: string;
    markPaidNotePlaceholder: string;
    markPaidConfirm: string;
    markUnpaidTitle: string;
    markUnpaidBody: string;
    markUnpaidConfirm: string;
    editTitle: string;
    cancelTitle: string;
    cancelReasonLabel: string;
    cancelReasonPlaceholder: string;
    cancelConfirm: string;
    deleteTitle: string;
    deleteBody: string;
    deleteConfirm: string;
    fromOrderTitle: string;
    fromOrderHint: string;
    fromOrderEmpty: string;
    fromOrderSelectClientFirst: string;
    fromOrderAdd: string;
    /** Badge shown on the order detail/list when an order is referenced by an invoice. */
    orderInvoiceBadge: (number: string) => string;
    errorClientRequired: string;
    errorLineItemsRequired: string;
    errorInvalidStatus: string;
    issuedAtLabel: string;
    paidAtLabel: string;
    cancelledAtLabel: string;
    paidNoteLabel: string;
    cancelReasonShownLabel: string;
    /** Section header on client modal/page showing recent invoices. */
    clientHistoryTitle: string;
    clientHistoryEmpty: string;
    clientHistoryNew: string;
    /** Top of /admin/orders/[id] when an order is linked to one or more invoices. */
    orderLinkedInvoicesTitle: string;
  };
  /** Static labels printed on the generated invoice PDF. */
  pdfInvoice: {
    heading: string;
    supplier: string;
    payer: string;
    date: string;
    invoiceNo: string;
    fiscalCode: string;
    address: string;
    iban: string;
    bank: string;
    bic: string;
    article: string;
    qty: string;
    priceInclVat: string;
    total: string;
    includingVat: string;
    totalDue: string;
    validity: (days: number) => string;
    director: string;
    chiefAccountant: string;
    unitBuc: string;
  };
  /** Supplier / company profile settings (superadmin). */
  settings: {
    pageTitle: string;
    pageSubtitle: string;
    saveButton: string;
    saving: string;
    saved: string;
    saveFailed: string;
    saveProductionPartialFailed: string;
    sectionCompany: string;
    sectionBank: string;
    sectionInvoice: string;
    sectionSignatures: string;
    /** Customer-portal CTA on public landing pages. */
    sectionPublicSite: string;
    fieldShowCabinetLoginCta: string;
    fieldShowCabinetLoginCtaHint: string;
    /** Small caption above the hint paragraph in the public-site section. */
    fieldShowCabinetLoginCtaHintTitle: string;
    fieldShowCabinetLoginCtaOn: string;
    fieldShowCabinetLoginCtaOff: string;
    fieldName: string;
    fieldFiscalCode: string;
    fieldAddress: string;
    fieldIban: string;
    fieldBankName: string;
    fieldBic: string;
    fieldDirectorName: string;
    fieldAccountantName: string;
    fieldVatRate: string;
    fieldVatRateHint: string;
    fieldInvoiceValidityDays: string;
    fieldInvoiceNumberPadding: string;
    fieldDefaultLocale: string;
    fieldCurrency: string;
    fieldLogoPath: string;
    fieldLogoPathHint: string;
    logoUploadButton: string;
    logoRemoveButton: string;
    logoUploading: string;
    logoUploadFailed: string;
    fieldLogoOptionalUrl: string;
    /** Production economics (same API as accounting settings). */
    productionSectionTitle: string;
    productionSectionGeneral: string;
    productionSectionLf: string;
    productionSectionPrintMethods: string;
    productionPrintMethodsHint: string;
    /** «Исключения из формулы»: price per piece for named kinds of items (postcard purposes). */
    priceExceptions: {
      title: string;
      hint: string;
      item: string;
      retailOne: string;
      retailTwo: string;
      dealerOne: string;
      dealerTwo: string;
      dealerEmpty: string;
      add: string;
      remove: string;
      removeTitle: (item: string) => string;
      removeText: string;
      empty: string;
      invalid: string;
    };
    nextInvoiceNumber: (n: string) => string;
  };
  /** Superadmin accounting / profit analytics. */
  accounting: {
    pageTitle: string;
    amountsBasisWithVat: string;
    amountsBasisExVat: string;
    vatCutoverTitle: string;
    vatCutoverIntro: string;
    vatCutoverPoints: readonly string[];
    vatCutoverCounts: (items: number) => string;
    vatCutoverMarkups: string;
    vatCutoverNorms: string;
    vatCutoverConvertNorms: string;
    vatCutoverConfirmLabel: (word: string) => string;
    vatCutoverApply: string;
    vatCutoverApplied: (date: string) => string;
    vatCutoverFailed: string;
    pageSubtitle: string;
    presetToday: string;
    presetYesterday: string;
    presetThisWeek: string;
    presetThisMonth: string;
    loadError: string;
    loading: string;
    ordersEmpty: string;
    allocationNote: string;
    summaryRevenue: string;
    summaryNetProfit: string;
    summaryProductCost: string;
    summaryProductionCost: string;
    summaryTaxes: string;
    summaryOverhead: string;
    summaryMargin: string;
    colOrder: string;
    colDate: string;
    colCustomer: string;
    colRevenue: string;
    colProductCost: string;
    colProductionCost: string;
    colTaxes: string;
    colOverhead: string;
    colNetProfit: string;
    colMargin: string;
    missingCostBadge: string;
    breakdownTitle: (orderNum: number) => string;
    breakdownClose: string;
    breakdownRevenue: string;
    breakdownProductCost: string;
    breakdownProduction: string;
    breakdownOverhead: string;
    breakdownTaxes: string;
    breakdownNet: string;
    breakdownMargin: string;
    /** «Набор» profit: per set of the order, and the «Наборы» summary of the period. */
    giftSetBlockTitle: (name: string, quantity: number) => string;
    giftSetItemCost: string;
    giftSetPrintCost: string;
    giftSetBoxCost: string;
    giftSetTotalCost: string;
    giftSetRevenue: string;
    giftSetProfit: string;
    giftSetMissingCost: string;
    giftSetsSummaryTitle: string;
    giftSetsSummaryHint: string;
    giftSetsColTemplate: string;
    giftSetsColCount: string;
    giftSetsColRevenue: string;
    giftSetsColCost: string;
    giftSetsColProfit: string;
    sectionProduction: string;
    sectionExpenses: string;
    productionMugPrint: string;
    productionPackaging: string;
    productionOther: string;
    productionInkMlPerSqmLf: string;
    productionMinimumOrderPrice: string;
    productionLfRetailMarkupMultiplier: string;
    productionLfDealerMarkupMultiplier: string;
    /** LF roll: ink sell ≈ ink COGS × multiplier (retail tier). */
    productionLfInkRetailMarkupMultiplier: string;
    /** LF roll: ink sell ≈ ink COGS × multiplier (dealer tier). */
    productionLfInkDealerMarkupMultiplier: string;
    productionLfInkMarkupMultiplierHint: string;
    /** Min sell total applied per large-format order line, retail only (0 = none). */
    productionLfMinimumLineTotalMdl: string;
    productionLfContourCutTitle: string;
    productionLfContourCutHint: string;
    productionLfContourCutFrameLengthMm: string;
    productionLfContourCutRetail: string;
    productionLfContourCutDealer: string;
    productionLfContourCutMinMdl: string;
    productionLfContourCutPerFrameMdl: string;
    productionLfContourCutPerMeterMdl: string;
    saveProduction: string;
    savingProduction: string;
    savedProduction: string;
    saveProductionFailed: string;
    expensesTitle: string;
    expensesAdd: string;
    expensesEdit: string;
    expensesDelete: string;
    expensesConfirmDelete: string;
    expensesName: string;
    expensesType: string;
    expensesAmount: string;
    expensesPeriod: string;
    expensesStart: string;
    expensesEnd: string;
    expensesActive: string;
    expensesNotes: string;
    expensesSave: string;
    expensesSaving: string;
    expensesEmpty: string;
    expenseTypeRent: string;
    expenseTypeTax: string;
    expenseTypeEquipmentDepreciation: string;
    expenseTypeConsumables: string;
    expenseTypeElectricity: string;
    expenseTypeOther: string;
    expensePeriodDaily: string;
    expensePeriodMonthly: string;
    expensePeriodYearly: string;
    expensePeriodOneTime: string;
    expensesAccruedInRange: string;
    yes: string;
    no: string;
    invalidAmount: string;
  };
  /**
   * Small badge next to an order file showing how much of its R2 lifecycle
   * window is left. See `src/lib/orderFileLifecycle.ts`.
   */
  fileLifecycle: {
    /** Storage lifecycle has elapsed — file is no longer downloadable. */
    expired: string;
    /** Less than 24 hours remaining. */
    expiresToday: string;
    /** Whole days remaining (>=1). Locales apply their own pluralisation. */
    daysLeft: (days: number) => string;
  };
  /** Workshop board dashboard strings (`/admin/workshop-board`). */
  workshopBoard: {
    title: string;
    navLink: string;
    refresh: string;
    emptyBoard: string;
    /** The search found nothing: «Ничего не найдено по «…»». */
    searchNothingFound: (query: string) => string;
    /** Group card collapse toggle (aria-label / title). */
    groupCollapse: string;
    groupExpand: string;
    emptySection: string;
    /** Section header labels by product type. */
    sectionLf: string;
    sectionBusinessCard: string;
    sectionFlyer: string;
    sectionStickerSheet: string;
    sectionPostcard: string;
    sectionMug: string;
    sectionNotebook: string;
    sectionPaper: string;
    sectionPen: string;
    /** Subcategories inside a section (notebooks / thermoses / pens / UV mugs under UV print). */
    subcategory: {
      uv_dtf_notebook: string;
      uv_dtf_mug: string;
      uv_dtf_sticker: string;
      uv_dtf_other: string;
      notebook: string;
      thermos: string;
      pen: string;
      mug: string;
      other: string;
    };
    /** Queue item «Плёнка UV-DTF» of the «UV» section (one film layout for all UV-DTF lines). */
    queueFilm: string;
    /** UV-DTF line card: what the film goes on («→ блокнот»); `other` when the item has no name. */
    uvDtfTarget: { notebook: string; mug: string; sticker: string; other: string };
    uvDtfTargetTitle: string;
    /** Aggregate badges on group headers. */
    groupLinesCount: (n: number) => string;
    groupOrdersCount: (n: number) => string;
    groupTotalQty: (n: number) => string;
    groupTotalLm: (m: number) => string;
    rollWidth: (m: string) => string;
    /** Filter: show RETURNED + DELIVERED in addition to active pipeline */
    includeDelivered: string;
    pollingPaused: string;
    /** Queue (left column on desktop, chips on phones). */
    queueTitle: string;
    queueAll: string;
    queueMultiSelectHint: string;
    /** Queue card bottom row, active work only: «3 ждут», «1 печатается», «1 проблема». */
    queueWaiting: (n: number) => string;
    queuePrinting: (n: number) => string;
    queueIssue: (n: number) => string;
    /** Queue card with every line done: «Всё готово». */
    queueAllDone: string;
    /** Queue card with some (not all) lines done: «8 из 12 готово». */
    queueDoneOf: (done: number, total: number) => string;
    /** «Ещё N строк в других очередях» under the search, with «Показать все». */
    queueHidden: (n: number) => string;
    queueShowAll: string;
    /** Phone / tablet: first chip of the second row — the whole picked section («Весь UV», «Вся сублимация»). */
    queueWholeSection: (section: string, label: string) => string;
    /** Under a search after «Показать все»: the saved pick comes back when the search is cleared. */
    queueSearchShowsAll: string;
    volumeSheets: (n: number) => string;
    /** Phase 2 placeholder button on LF group header */
    assembleLayoutCta: string;
    assembleLayoutCtaSoon: string;
    /** Paper group label components */
    paperColorLabel: string;
    paperBwLabel: string;
    /** Calm mark next to the quantity 1: «в имени 48 шт». */
    nameQuantity: (named: number) => string;
    nameQuantityTitle: (named: number) => string;
    paperMixedLabel: string;
    /** Layout planner modal */
    layoutModalTitle: (materialName: string) => string;
    layoutPrintableWidth: (cm: number) => string;
    layoutGap: (cm: number) => string;
    layoutCurrentLength: (m: number) => string;
    layoutNaiveLength: (m: number) => string;
    layoutSaved: (m: number, pct: number) => string;
    layoutUnplaced: (n: number) => string;
    layoutClose: string;
    layoutTilesCount: (n: number) => string;
    /** Shown when a material (e.g. BANNER MATT) prints a blank margin per piece. */
    layoutWhiteBorder: (cm: number) => string;
    /** Shown for canvas: a mirrored gallery-wrap margin is added on every side. */
    layoutGalleryWrap: (cm: number) => string;
    layoutDownloadPdf: string;
    /** Layout longer than one PDF page (5 m): downloaded as N separate files. */
    layoutPartsNotice: (count: number) => string;
    /** One part button: «Часть 1 из 2 (2,70 м)». */
    layoutPartDownload: (index: number, count: number, lengthM: number) => string;
    layoutPartsDownloadAll: string;
    layoutGeneratingPdf: string;
    layoutPdfError: string;
    layoutPdfUnplacedBlocked: string;
    /** Line selection panel inside the layout planner modal. */
    layoutLinesTitle: (selected: number, total: number) => string;
    layoutSelectAll: string;
    layoutDeselectAll: string;
    layoutNoLinesSelected: string;
    /** Checkbox toggling the white border (e.g. BANNER MATT 4 cm) on/off. */
    layoutIncludeBorder: (cm: number) => string;
    /** Banner ordered without hem or pockets. */
    layoutNoHem: string;
    layoutEyelets: (n: number) => string;
    layoutEyeletStepH: (cm: string) => string;
    layoutEyeletStepV: (cm: string) => string;
    /** One-sided eyelets and a file lying the other way: which side is not known. */
    layoutEyeletsUnmarked: string;
    /** Hint under the SVG: click a tile to rotate or undo. */
    /** Sheet materials (VATMAN A1): layout of the group's pieces on whole sheets. */
    sheetLayoutCta: string;
    /** «Раскладка резки» (ORACAL contour-cut frames for the Purcell / CameraCut). */
    paperGang: {
      cta: string;
      title: string;
      subtitle: (paper: string) => string;
      pickTitle: string;
      selectedCount: (n: number, total: number) => string;
      selectAll: string;
      selectNone: string;
      pickHint: string;
      colLine: string;
      colClient: string;
      colSize: string;
      colQty: string;
      colSides: string;
      colSheets: string;
      colCut: string;
      sidesOne: string;
      sidesTwo: string;
      cutGuillotine: string;
      cutPurcell: string;
      wholeSheet: string;
      filesTitle: string;
      planning: string;
      noFiles: string;
      fileSummary: (format: string, sides: string, lines: number, sheets: number, pages: number) => string;
      download: string;
      building: string;
      downloaded: string;
      failed: string;
      purcellCutNote: string;
      cutButton: (label: string) => string;
      problemsTitle: string;
      close: string;
    };
    purcellPrintTitle: string;
    purcellCutTitle: string;
    /** Purcell needs more sheets than the order (priced for the guillotine grid). */
    purcellMoreSheets: (sheets: number, orderSheets: number, perSheet: number) => string;
    /** Purcell postcards: what the CUT file cuts (by the front file's transparency). */
    purcellCutShape: {
      traced: string;
      rect: string;
      /** Why it is a rectangle (reason code → text); unknown codes → `rect` alone. */
      reasons: Record<"no_alpha" | "opaque" | "vector" | "empty" | "too_small" | "unreadable", string>;
      thin: string;
      trimSized: string;
      loading: string;
    };
    /** Postcards: «Рез: Гильотина | Purcell» — the workshop's choice per line. */
    postcardCut: {
      label: string;
      guillotine: string;
      purcell: string;
      title: string;
      saveFailed: string;
    };
    /** «Лист» of a business card / flyer / postcard line: which sheet to print on. */
    workshopSheet: {
      label: string;
      take: (format: string, perSheet: number, sheets: number) => string;
      whole: (format: string, sheets: number) => string;
      cheaper: string;
      title: string;
      saveFailed: string;
      finished: string;
      noChoice: string;
    };
    sheetLayout: {
      label: string;
      bleed: string;
      butt: string;
      title: string;
      saveFailed: string;
      edgeChecking: string;
      edgeFlat: string;
      edgeNotFlat: string;
      edgeUnknown: string;
      /** Tooltip of the hint: each side's verdict. */
      edgeDetail: (front: string, back: string | null) => string;
      sideFlat: (hex: string) => string;
      sideNotFlat: string;
      buttWarning: string;
    };
    cutLayout: {
      cta: string;
      title: string;
      /** «7 рамок 370×1000 мм (последняя 370×380) · 500 шт. · печать 2.59 м»; `lastLengthMm` = `lengthMm` when not short. */
      summary: (frames: number, widthMm: number, lengthMm: number, lastLengthMm: number, pieces: number, printMeters: number) => string;
      /** Size of one frame: «370×420 мм». */
      frameSize: (widthMm: number, lengthMm: number) => string;
      /** Under the frames: they go on the roll in «Собрать макет». */
      rollViaLayoutHint: string;
      /** Small badge of a cut line on the family card. */
      lineBadge: string;
      /** Roll layout: tile caption of a frame, «Рамка 9826-2 · 370×660 мм». */
      frameTileLabel: (label: string, widthMm: number, lengthMm: number) => string;
      /** Roll layout: «Файлы реза (2)». */
      cutFilesTitle: (n: number) => string;
      /** Roll layout: the frame lies turned on the roll. */
      cutFileTurned: string;
      /** Roll layout: the frame lies as in its CUT file. */
      cutFileAsIs: string;
      downloadAllCut: string;
      framesLoading: string;
      /** «Готовлю рамки 3/7». */
      framesPreparing: (done: number, total: number) => string;
      errFramesNotReady: string;
      noneSelected: string;
      linesCount: (n: number) => string;
      hint: string;
      heldLines: (n: number) => string;
      close: string;
      frameLength: string;
      recalc: string;
      downloadAll: string;
      downloading: (done: number, total: number) => string;
      lengthRange: (min: number, max: number) => string;
      recalcToDownload: string;
      unplaced: (n: number) => string;
      tracedNote: string;
      /** A file of a traced line has no transparent background: cut as a rectangle. */
      tracedFallback: string;
      thinPartsWidened: string;
      backgroundRemoved: string;
      aspectMismatch: string;
      /** Artwork thumbnails / traced contours still loading. */
      contoursLoading: string;
      noLines: string;
      computing: string;
      pieces: (n: number) => string;
      print: string;
      cut: string;
      frameAria: (label: string) => string;
      errLineNeedsLayout: string;
      errNotContourCut: string;
      errLineNotFound: string;
      errFrameNotFound: string;
      errBuild: string;
      errBuildCode: (code: string) => string;
      errPlan: string;
      /** Planner «Файлы реза»: orders on the frame, «#9846, #9847». */
      frameOrders: (orders: string) => string;
      /** Ticks / frame length differ from the roll layout defaults: numbers differ from the printed frames. */
      customPickWarning: string;
      /** Back to the roll layout's ticks and frame length. */
      resetToRollDefaults: string;
    };
    /** «Лист 61×86 см · поле 5 мм · 2 листа». */
    layoutSheetInfo: (sizeLabel: string, marginMm: number, sheets: number) => string;
    /** Caption above one sheet of the preview: «Лист 1». */
    layoutSheetCaption: (n: number) => string;
    layoutSheetsTotal: (n: number) => string;
    /** Sheets if every line were printed on its own sheets. */
    layoutSheetsNaive: (n: number) => string;
    layoutSheetsSaved: (n: number) => string;
    layoutRotateHint: string;
    /** Clears all manual orientation pins and re-packs. */
    layoutResetPins: string;
    /**
     * Preflight of the files on the roll: the PDF stretches a file over its
     * tile, so proportions that differ from the order distort the print.
     */
    layoutStretchTitle: (n: number) => string;
    /** One flagged line: the file's size, the ordered size, the stretch (%). */
    layoutStretchRow: (file: string, order: string, pct: number) => string;
    layoutStretchHint: string;
    /** Tooltip on a flagged tile. */
    layoutStretchTile: (label: string, pct: number) => string;
    layoutStretchChecking: string;
    /** Every checked file matches its order. */
    layoutStretchAllOk: string;
    /** Files whose proportions cannot be read (PSD, missing from storage…). */
    layoutStretchUnchecked: (n: number) => string;
    /** Roll picker (families with several roll widths, e.g. ORACAL MATT). */
    layoutRollPickerTitle: string;
    /** Per-roll line: layout length (m) and material cost (MDL). */
    layoutRollCost: (m: number, mdl: number) => string;
    /** Badge on the cheapest fitting roll. */
    layoutRollBest: string;
    /** Savings of the recommended roll vs the next fitting alternative. */
    layoutRollSavings: (mdl: number) => string;
    /** Roll whose printable width cannot fit every selected tile. */
    layoutRollDoesNotFit: string;
    /** Roll stock is below the length this layout consumes. */
    layoutRollLowStock: (availableLm: number) => string;
    /** Board card hint: printing the whole group on `name` saves `mdl` MDL. */
    groupCheaperRollHint: (name: string, mdl: number) => string;
    /** Confirm-print button: moves stock write-off onto the selected roll. */
    layoutConfirmRollCta: string;
    layoutConfirmRollBusy: string;
    /** Result: `moved` lines transferred, `skipped` already on this roll. */
    layoutConfirmRollDone: (moved: number, skipped: number) => string;
    layoutConfirmRollError: string;
    /** Sheet layout: «Подтвердить печать: 2 листа». */
    layoutConfirmSheetsCta: (sheetsLabel: string) => string;
    layoutConfirmSheetsHint: string;
    layoutConfirmSheetsBusy: string;
    layoutConfirmSheetsDone: (returnedLabel: string) => string;
    layoutConfirmSheetsAlready: string;
    layoutConfirmSheetsNoSaving: string;
    layoutConfirmSheetsError: (code: string) => string;
    /** Line already printed in a confirmed pooled layout. */
    layoutSheetPooledBadge: (poolSheetsLabel: string, orders: string) => string;
    /** Warning appended when the target roll balance went below zero. */
    layoutConfirmRollNegativeStock: (name: string) => string;
    /**
     * Notebook batch layout tool: drop 2–4 A5 cover PNGs and get one
     * side-by-side layout for the UV flatbed. See
     * `src/app/admin/_components/NotebookBatchLayoutTool.tsx`.
     */
    nbBatchTitle: string;
    nbBatchSubtitle: string;
    nbBatchDropHint: string;
    nbBatchDropHintActive: string;
    /** Live counter: "3 of 4 files". */
    nbBatchFileCount: (current: number, max: number) => string;
    nbBatchLimits: (min: number, max: number) => string;
    nbBatchBrowseCta: string;
    nbBatchCta: string;
    nbBatchBusy: string;
    nbBatchClear: string;
    nbBatchRemove: string;
    nbBatchColorUnknown: string;
    /** Aria-label for the "move file left/right" preview buttons. */
    nbBatchMoveLeft: string;
    nbBatchMoveRight: string;
    /** Preview footer: combined pixel + physical size. */
    nbBatchOutputSize: (widthPx: number, heightPx: number, widthCm: number, heightCm: number) => string;
    /** Explains the drop-order → left-to-right physical placement rule. */
    nbBatchOrderExplain: string;
    /** Shown when composition fails. */
    nbBatchError: string;
    /** Notebook batch, per cover (manual tool and board): its size on the bed and the file's resolution there. */
    nbTileSize: (widthCm: number, heightCm: number, dpi: number) => string;
    /** The file lay the other way and is turned 90° counter-clockwise. */
    nbTileTurned: string;
    /** Board batch: other proportions than the order's print size — fitted whole, `mm` unprinted on two sides. */
    nbTileFitted: (mm: number) => string;
    /** Printed below 200 dpi. */
    nbTileLowDpi: (dpi: number) => string;
    /** The cover has another size than most covers of the batch (`ref*`: theirs). */
    nbTileOtherSize: (widthCm: number, heightCm: number, refWidthCm: number, refHeightCm: number) => string;
    /**
     * Pen batch layout tool: drop 2-12 pen artwork PNGs (591x71 @ 300 DPI)
     * and get a single side-by-side PNG matching the UV jig geometry. See
     * `src/app/admin/_components/PenBatchLayoutTool.tsx`.
     */
    penBatchTitle: string;
    penBatchSubtitle: string;
    penBatchDropHint: string;
    penBatchDropHintActive: string;
    penBatchFileCount: (current: number, max: number) => string;
    penBatchLimits: (min: number, max: number) => string;
    penBatchCta: string;
    penBatchBusy: string;
    penBatchClear: string;
    penBatchRemove: string;
    penBatchColorUnknown: string;
    penBatchMoveLeft: string;
    penBatchMoveRight: string;
    penBatchOutputSize: (
      widthPx: number,
      heightPx: number,
      widthCm: number,
      heightCm: number,
    ) => string;
    penBatchOrderExplain: string;
    /**
     * Per-tile warning when the source pixel size or DPI diverges from the
     * standard (591x71 px @ 300 DPI). `actualDpi === null` means the file
     * carries no readable `pHYs` chunk (e.g. JPEG or PNG without one).
     */
    penBatchOffSpec: (
      actualWidthPx: number,
      actualHeightPx: number,
      actualDpi: number | null,
    ) => string;
    /** Top banner summarising off-spec tiles. */
    penBatchOffSpecBanner: (count: number) => string;
    /** Second line under the banner spelling out the standard and what happens to other files. */
    penBatchStandardHint: string;
    penBatchError: string;
    /** Per tile: the file lay the other way and is turned 90°. */
    penTileTurned: string;
    /** Per tile: other proportions than the slot — fitted whole and centred, `mm` unprinted on two sides. */
    penTileFitted: (mm: number) => string;
    // ─── Pen batch: configurable geometry (presets + custom) ───────────────
    /** Section label above the preset chips. */
    penGeometryTitle: string;
    /** Chip labels. */
    penGeometryPresetStandard: string;
    penGeometryPresetLong: string;
    penGeometryPresetCustom: string;
    /** Field labels when the "custom" chip is active. */
    penGeometryFieldWidth: string;
    penGeometryFieldHeight: string;
    penGeometryFieldGapH: string;
    penGeometryFieldGapV: string;
    /** Link to re-select the standard preset. */
    penGeometryResetToStandard: string;
    /** Summary line shown below the chips when a non-custom preset is active. */
    penGeometrySummary: (
      widthCm: number,
      heightCm: number,
      gapHCm: number,
      gapVCm: number,
    ) => string;
    /**
     * Auto-batcher CTA on the notebook section header + modal copy.
     * Flow: collect SENT_TO_WORKSHOP notebook files → split into ≤ 8-slot
     * PNGs → download + save to 6-month history → flip orders to
     * WORKSHOP_PRINTING. See `SendNotebookSectionToWorkshopModal.tsx`.
     */
    /** Button on the section header: "Собрать · N блокнотов". `fresh` is the
     *  number of eligible tiles (SENT_TO_WORKSHOP). */
    sendNotebookSectionCta: (fresh: number) => string;
    /** Tooltip when the button is disabled because fewer than 2 fresh tiles. */
    sendNotebookSectionNeedMore: string;
    /** Modal H2. */
    sendNotebookSectionTitle: string;
    /** Stat line: "N блокнотов из K заказов готовы к печати". */
    sendNotebookSectionFreshStat: (tiles: number, orders: number) => string;
    /** Stat line (only shown when > 0): "N уже на станке / готовы — пропустим". */
    sendNotebookSectionSkippedStat: (tiles: number) => string;
    /** Stat line: "Будет собрано M макетов (PNG)". */
    sendNotebookSectionBatchStat: (batches: number) => string;
    /** Primary CTA inside the modal: "Собрать и отправить". */
    sendNotebookSectionStart: string;
    sendNotebookSectionCancel: string;
    sendNotebookSectionClose: string;
    /** Progress label while fetching tile blobs. */
    sendNotebookSectionProgressFetch: (current: number, total: number) => string;
    /** Progress label while composing a batch. */
    sendNotebookSectionProgressCompose: (current: number, total: number) => string;
    /** Progress label while PATCHing order statuses. */
    sendNotebookSectionProgressStatus: (current: number, total: number) => string;
    /** Done headline. */
    sendNotebookSectionDone: string;
    /** Red-panel headline shown when batchesGenerated===0 && statusesUpdated===0. */
    sendNotebookSectionFailedTitle: string;
    /** Result bullet: "M PNG скачано" (the download only). */
    sendNotebookSectionResultGenerated: (count: number) => string;
    /** Result bullet: PNGs also saved to the 6-month history. */
    sendNotebookSectionResultHistorySaved: (count: number) => string;
    /** Result bullet: "K заказов переведено в WORKSHOP_PRINTING". */
    sendNotebookSectionResultStatuses: (count: number) => string;
    /** Warning: source files that did not download. */
    sendNotebookSectionResultFilesFailed: (count: number) => string;
    /** Warning: layouts (PNGs) that were not built. */
    sendNotebookSectionResultLayoutsFailed: (count: number) => string;
    /** Warning: order status updates that failed. */
    sendNotebookSectionResultStatusesFailed: (count: number) => string;
    /** Warning: downloaded PNGs not saved to the history (like the mug sheets). */
    sendNotebookSectionResultHistoryFailed: (count: number) => string;
    /** Warning: a line left out of the PNGs (it keeps waiting): its file is a PDF, or not a PNG / JPEG. */
    sendNotebookSectionLeftOut: (
      orderNumber: number,
      fileName: string,
      reason: "pdf" | "unreadable" | "alone" | "compose",
    ) => string;
    /**
     * Auto-batcher CTA on the mug section header + modal copy. Same flow as
     * the notebook one, but the output is an A4 sublimation sheet holding two
     * designs. See `SendMugSectionToWorkshopModal.tsx`.
     */
    /** Button on the section header: "Собрать · N кружек". */
    sendMugSectionCta: (fresh: number) => string;
    /** Tooltip when the button is disabled because there is nothing fresh. */
    sendMugSectionNeedMore: string;
    /** Modal H2. */
    sendMugSectionTitle: string;
    /** Stat line: "N кружек из K заказов готовы к печати". */
    sendMugSectionFreshStat: (tiles: number, orders: number) => string;
    /** Stat line (only shown when > 0): "N уже печатаются — пропустим". */
    sendMugSectionSkippedStat: (tiles: number) => string;
    /** Stat line: "Будет собрано M листов A4". */
    sendMugSectionSheetStat: (sheets: number) => string;
    /** Static reminder of the sheet geometry shown in the modal. */
    sendMugSectionGeometryHint: string;
    /** Primary CTA inside the modal. */
    sendMugSectionStart: string;
    sendMugSectionCancel: string;
    sendMugSectionClose: string;
    /** Progress label while fetching designs. */
    sendMugSectionProgressFetch: (current: number, total: number) => string;
    /** Progress label while composing a sheet. */
    sendMugSectionProgressCompose: (current: number, total: number) => string;
    /** Progress label while PATCHing order statuses. */
    sendMugSectionProgressStatus: (current: number, total: number) => string;
    /** Done headline. */
    sendMugSectionDone: string;
    /** Red-panel headline shown when nothing landed at all. */
    sendMugSectionFailedTitle: string;
    /** Result bullet: "M листов скачано". */
    sendMugSectionResultGenerated: (count: number) => string;
    /** Result bullet: "K заказов переведено в WORKSHOP_PRINTING". */
    sendMugSectionResultStatuses: (count: number) => string;
    /** Warning bullet when something misfired. */
    sendMugSectionResultWarnings: (
      composeOrFetch: number,
      statuses: number,
      uploads: number,
    ) => string;
    /** Warning bullet when a design's aspect ratio drifted from its mug's print area. */
    sendMugSectionResultAspectWarnings: (count: number) => string;
    /** Prints that got no label tab (no room on their sheet): sort them by the board. */
    sendMugSectionResultUnlabeled: (count: number) => string;
  };
    /** Standalone workshop tools page (`/admin/workshop-batches`). */
  workshopBatches: {
    /** Nav label shown in the AdminAppShell top nav. */
    navLink: string;
    /** H1 on the page. */
    pageTitle: string;
    /** One-line explanation under the H1. */
    pageSubtitle: string;
    /** Tab labels above the tool + history rail. */
    tabNotebook: string;
    tabPen: string;
    tabFreepack: string;
    tabMug: string;
    tabBooklet: string;
    /** Section header above each history list. */
    historyTitle: (kind: "notebook" | "pen" | "freepack" | "mug" | "pillow" | "booklet") => string;
    /** Empty-state text under a history rail. */
    historyEmpty: string;
    /** Badge for a live entry with more than 24h left. */
    historyExpiresIn: (days: number) => string;
    /** Badge for the last day of the lifecycle window. */
    historyExpiresToday: string;
    /** Badge shown when the R2 lifecycle rule has already deleted the object. */
    historyExpired: string;
    /** Shown under the file name, e.g. "автор: Anvi". */
    historyCreatedBy: (name: string) => string;
    historyDownload: string;
    historyDelete: string;
    historyDeleteConfirm: string;
    historyDeleteTitle: string;
    historyDeleteError: string;
    /** Toast-ish warning under the tool when the DB upload after compose fails. */
    historyLoadError: string;
    historyUploadWarn: string;
    /** Small counter shown next to the section header. */
    historyCount: (n: number) => string;
    /** Tile size hint on each card, e.g. "3 × 71 = 213 px" summary. */
    historyTileCount: (n: number) => string;
    /** File size hint (KB). */
    historySizeKb: (kb: number) => string;
    /** Free-pack tool copy — see `FreepackBatchLayoutTool.tsx`. */
    freepack: {
      /** Collapsed-tool header. */
      title: string;
      /** One-line explanation under the header. */
      subtitle: string;
      /** Primary drop hint (text in the dashed box). */
      dropHint: string;
      /** Replacement text while a drag hovers the dropzone. */
      dropHintActive: string;
      /** Min/max files hint under the drop hint. */
      limits: (min: number, max: number) => string;
      /** Pill-style counter: "X / MAX" or "X of MAX". */
      fileCount: (n: number, max: number) => string;
      /** Explainer under the tile list. */
      orderExplain: string;
      /** Blocking error for a tile wider than the row cap. */
      tileTooWide: (
        widthPx: number,
        maxWidthPx: number,
        maxWidthCm: number,
      ) => string;
      /** Soft amber warning when the source DPI is not 300. */
      dpiWarn: (widthPx: number, heightPx: number, dpi: number) => string;
      /** Per tile: the resolution written in its file (null = none). */
      tileDpi: (dpi: number | null) => string;
      /**
       * Per tile: its file states another dpi than the sheet (file 1's), so it
       * prints at another size than it was made for — not resampled.
       */
      tileDpiMismatch: (dpi: number, sheetDpi: number, printedWidthCm: number, printedHeightCm: number, ownWidthCm: number, ownHeightCm: number) => string;
      /** Banner: how many tiles print at another size because of their dpi. */
      dpiMismatchWarn: (count: number, sheetDpi: number) => string;
      /** Soft amber warning when dropped tiles have different (w×h). */
      mixedSizesWarn: (uniqueCount: number) => string;
      /** Projected output size in the preview footer. */
      outputSize: (
        widthPx: number,
        heightPx: number,
        widthCm: number,
        heightCm: number,
      ) => string;
      /** Spinner label on the compose button. */
      busy: string;
      /** Primary CTA. */
      cta: string;
      /** Secondary "clear all tiles" button. */
      clear: string;
      moveLeft: string;
      moveRight: string;
      remove: string;
      /** Generic compose-failure banner (no detail — details go to console). */
      error: string;
    };
    /** Mug A4 sheet tool copy — see `MugSheetLayoutTool.tsx`. */
    mug: {
      /** Collapsed-tool header. */
      title: string;
      /** One-line explanation under the header. */
      subtitle: string;
      /** Primary drop hint (text in the dashed box). */
      dropHint: string;
      /** Replacement text while a drag hovers the dropzone. */
      dropHintActive: string;
      /** Min/max files hint under the drop hint. */
      limits: (min: number, max: number) => string;
      /** Pill-style counter: "X / MAX". */
      fileCount: (n: number, max: number) => string;
      /** Explainer under the tile list. */
      orderExplain: string;
      /** Label of the custom print-size inputs (width × height, cm): files of other proportions get it. */
      printSize: string;
      /** aria-label of each file's print-size dropdown. */
      tileSize: string;
      /** Dropdown choices: the catalog's standard / 180 ml mug and the custom size above. */
      sizeStandard: (widthCm: number, heightCm: number) => string;
      sizeSmall: (widthCm: number, heightCm: number) => string;
      sizeCustom: (widthCm: number, heightCm: number) => string;
      /** Short size names inside the "what fits one sheet" lists. */
      shortStandard: string;
      shortSmall: string;
      shortCustom: (widthCm: number, heightCm: number) => string;
      /** One arrangement of a sheet, e.g. "1 стандартная + 1 маленькая"; parts are "N × name". */
      comboPart: (count: number, name: string) => string;
      /** Tooltip of a size choice that would not fit the sheet with the other files. */
      sizeNoRoom: string;
      /** Files refused because the set no longer fits one A4; `combos` = what one sheet holds. */
      notOnOneSheet: (combos: string[]) => string;
      /** In place of the drop zone when nothing more fits. */
      sheetFull: (combos: string[]) => string;
      /** Sheet geometry for the chosen print size: cut box (cm) and slots per A4. */
      geometrySummary: (cutWidthCm: number, cutHeightCm: number, slots: number) => string;
      /** Same for a sheet of several sizes: cut box of each size and files on this sheet. */
      geometryMixed: (cutBoxes: { widthCm: number; heightCm: number }[], slots: number) => string;
      /** Print size that does not fit an A4 sheet. */
      sizeTooBig: string;
      /** Soft amber warning when a design's aspect ratio drifts from the print size. */
      aspectWarn: (
        widthPx: number,
        heightPx: number,
        printWidthCm: number,
        printHeightCm: number,
      ) => string;
      /** aria-label of each file's turn dropdown. */
      tileTurn: string;
      /** Turn choices. `auto`: by the file's proportions; `turns` = what auto does with this file (null = leaves it). */
      turnAuto: (turns: "cw" | "ccw" | null) => string;
      turnCw: string;
      turnCcw: string;
      turnNone: string;
      /** Under a file that will be turned: which way, and (auto) that its top must be checked. */
      turnedNote: (direction: "cw" | "ccw", auto: boolean) => string;
      /** Spinner label on the compose button. */
      busy: string;
      /** Primary CTA. */
      cta: string;
      /** Secondary "clear all tiles" button. */
      clear: string;
      moveLeft: string;
      moveRight: string;
      remove: string;
      /** Generic compose-failure banner (no detail — details go to console). */
      error: string;
    };
    /** A5 booklet on a spiral — see `BookletA5LayoutTool.tsx`. */
    booklet: {
      title: string;
      subtitle: string;
      dropHint: string;
      dropHintActive: string;
      /** Accepted files under the drop hint (landscape booklet: 210 × 148). */
      limits: (maxPages: number, landscape: boolean) => string;
      /** Booklet orientation switch: chosen from the cover, the operator may change it. */
      orientationLabel: string;
      orientationPortrait: string;
      orientationLandscape: string;
      /** Under the switch: what the orientation means and whether it came from the cover. */
      orientationHint: (landscape: boolean, fromCover: boolean) => string;
      /** Pages of the other orientation kept aside: not in the booklet. */
      parkedNote: (count: number) => string;
      parkedRemove: string;
      /** While files are being read: "Читаю файлы… 3 / 10". */
      reading: (done: number, total: number) => string;
      /** Checkbox: the last page is the back cover. */
      backCover: string;
      backCoverHint: string;
      /** Copies field label. */
      copies: string;
      /** Row role labels. */
      roleCover: string;
      roleBackCover: string;
      roleInner: (page: number, leaf: number, side: "front" | "back") => string;
      /** Spine zone caption on the thumbnails. */
      spineZone: string;
      /** Per-picture bleed dropdown. */
      bleedLabel: string;
      bleedNone: string;
      bleedMm: (mm: number) => string;
      /** PDF page facts under the name. */
      pdfPageOf: (page: number, pages: number) => string;
      pdfBleed: (mm: number) => string;
      pdfNoBleed: string;
      /** Refusals: file name (+ page) and why. */
      refusedLandscape: (name: string, size: string) => string;
      /** A portrait page in a landscape booklet. */
      refusedPortrait: (name: string, size: string) => string;
      refusedSize: (name: string, size: string, landscape: boolean) => string;
      refusedUnreadable: (name: string) => string;
      refusedEncrypted: (name: string) => string;
      refusedType: (name: string) => string;
      /** A multi-page PDF with refused pages is not added at all (later pages would shift). Pages are 1-based. */
      refusedPdfWhole: (name: string, refusedPages: number[], pages: number) => string;
      /** Per page: other proportions than A5 — fitted whole and centred, `mm` blank on two sides. */
      pageFitted: (offPct: number, mm: number) => string;
      tooMany: (max: number) => string;
      orderExplain: string;
      /** Summary line pieces. */
      summaryPages: (pages: number, covers: number, inner: number, leaves: number) => string;
      summaryBlankBack: string;
      summaryBlock: (sheets: number, runs: number, total: number) => string;
      summaryCover: (sheets: number, runs: number, total: number) => string;
      summaryNoBlock: string;
      extraBook: (made: number) => string;
      /** Operator instructions. */
      instrTitle: string;
      instrBlock: (landscape: boolean) => string;
      /** Duplex by hand (fronts, the stack turned over, backs) and the automatic-duplex setting. */
      instrDuplexManual: string;
      instrDuplexAuto: string;
      instrCover: (backCover: boolean) => string;
      instrStack: string[];
      instrPairs: (runs: number, made: number) => string[];
      instrCoverAssembly: (backCover: boolean) => string;
      instrSpine: (landscape: boolean) => string;
      /** Compose button + results. */
      cta: string;
      busy: (done: number, total: number) => string;
      downloadBlock: (sheets: number) => string;
      downloadCover: (sheets: number) => string;
      ready: string;
      historyTooBig: string;
      /** History card: pages of the booklet. */
      historyPages: (n: number) => string;
      clear: string;
      moveUp: string;
      moveDown: string;
      remove: string;
      error: string;
    };
  };
  /** Incoming supplier invoices (e-Factura, we are the buyer) → stock receipts. */
  dtf: DtfDictionary;
  /** Size line under uploaded files (weight, dpi, print size). */
  fileMeta: FileMetaText;
  /** «UV-печать» order lines. */
  uv: UvDictionary;
  /** «Нужен макет» on an order line (board, studio orders, cabinet). */
  layoutIssue: LayoutIssueDictionary;
  /** «Открытки и карточки» · «Пакет файлов» in the order wizard. */
  postcardPack: PostcardPackDictionary;
  /** «Пакет файлов» of cards on the board, in order lists and the cabinet. */
  postcardPackBoard: PostcardPackBoardDictionary;
  /** «Отделка баннера» of the order wizard (`BannerFinishingField`) and its texts (`LfFinishingWords`). */
  bannerFinishing: {
    eyelets: string;
    none: string;
    corners: string;
    perimeter: string;
    count: string;
    spacing: string;
    cm: (n: number) => string;
    countLabel: string;
    required: string;
    countRequired: (max: number) => string;
    pcs: (n: number) => string;
    pieces: (n: number) => string;
    meters: (m: string) => string;
    perMeter: (mdl: number) => string;
    hem: string;
    pockets: string;
    edges: Record<"top" | "bottom" | "left" | "right", string>;
    total: (mdl: number) => string;
    textNone: string;
    textCorners: (count: number) => string;
    textSpacing: (cm: number, count: number) => string;
    textCount: (count: number) => string;
  };
  /** «Край холста»: mirrored or white folded sides of a canvas print. */
  canvasEdge: {
    label: string;
    mirror: string;
    white: string;
    hint: string;
    /** Line badge, only for white. */
    whiteBadge: string;
    reminder: string;
    setWhite: string;
    /** Layout window: margin and number of white pieces. */
    layoutWhite: (cm: number, pieces: number) => string;
    /** Layout window, above the download: lines that ask for white but are mirrored. */
    layoutReminder: (lines: number) => string;
    saveFailed: string;
  };
  orderPanel: OrderPanelDictionary;
  orderMerge: OrderMergeDictionary;
  photoLab: PhotoLabDictionary;
  orderEdit: OrderEditDictionary;
  /** «Списать остаток» on a sales invoice (debtors / settlements). */
  debtWriteOff: DebtWriteOffDictionary;
  dealerUrgency: DealerUrgencyDictionary;
  orderHistory: OrderHistoryDictionary;
  /** «Сублимация» order lines. */
  sublimation: SublimationDictionary;
  /** «DTF / UV: прайс и нормы» pages. */
  printMethods: PrintMethodsDictionary;
  imports: ImportsDictionary;
  stockBulk: StockBulkDictionary;
  shopListing: ShopListingDictionary;
  pillows: PillowsDictionary;
  /** Staff edit of a storefront order in the order wizard. */
  shopOrderEdit: ShopOrderEditDictionary;
  /** «Заявки компаний» + settings «Уведомления». */
  corporate: CorporateDictionary;
  /** Admin «Сайт: заказы и воронка» report (orders part, nav, sub-tabs). */
  shopReport: ShopReportDictionary;
  workshopAnalytics: WorkshopAnalyticsDictionary;
  /** Order discussions: mentions, replies, «Входящие». */
  inbox: InboxDictionary;
  /** Admin report: storefront funnel analytics section. */
  shopFunnel: ShopFunnelDictionary;
  /** Admin «Промокоды» (storefront promo codes). */
  shopPromo: ShopPromoDictionary;
  purchases: {
    title: string;
    intro: string;
    /** Bookkeeping → Purchases sub-tabs. */
    subTabInvoices: string;
    subTabPayments: string;
    checkNow: string;
    checking: string;
    lastSync: (when: string) => string;
    neverSynced: string;
    mockMode: string;
    syncDone: (imported: number, autoPosted: number) => string;
    syncPartial: (failed: number) => string;
    syncFailedSchema: string;
    syncFailedEFactura: string;
    syncFailedUnknown: string;
    filterOpen: string;
    filterAll: string;
    empty: string;
    emptyAll: string;
    colInvoice: string;
    colSupplier: string;
    colDate: string;
    colTotal: string;
    colLines: string;
    linesProgress: (done: number, total: number) => string;
    invoiceStatus: Record<"new" | "needs_review" | "partially_posted" | "posted" | "ignored", string>;
    lineStatus: Record<"unmatched" | "suggested" | "posted" | "ignored", string>;
    backToList: string;
    mappingsLink: string;
    exVat: string;
    withVat: string;
    vat: string;
    costBasisWithVat: string;
    costBasisExVat: string;
    qty: string;
    unitPrice: string;
    kindLabel: string;
    kinds: Record<"mug" | "notebook" | "pen" | "lf_material" | "sheet_paper" | "ink" | "garment" | "dtf_film" | "dtf_powder" | "ignore", string>;
    stockUnits: Record<"pcs" | "lm" | "sheets" | "ml" | "g", string>;
    itemLabel: string;
    itemPlaceholder: string;
    factorLabel: (stockUnit: string, invoiceUnit: string) => string;
    /** Invoice unit «kilogram» as shown in the factor label. */
    kilogramUnit: string;
    preview: (quantity: string, stockUnit: string, cost: string) => string;
    post: string;
    ignore: string;
    postAllSuggested: (count: number) => string;
    rememberedRule: (count: number) => string;
    autoReady: string;
    autoAfter: (left: number) => string;
    priceDrift: string;
    similarity: string;
    postedTo: (target: string, quantity: string, stockUnit: string, cost: string) => string;
    postedAuto: string;
    postedManual: string;
    ignoredNote: string;
    unknownTarget: string;
    errorGeneric: string;
    errorTargetNotFound: string;
    errorAlreadyDone: string;
    linkHint: string;
    linkNew: string;
    linkExisting: (date: string, quantity: string, stockUnit: string, cost: string) => string;
    provisionalTag: string;
    linkPreview: (delta: string) => string;
    errorReceiptNotFound: string;
    unpost: string;
    errorStockAlreadyUsed: string;
    errorUnpostUnsupported: string;
    errorWholeUnits: string;
    provisionalToggle: (unitCost: string) => string;
    provisionalNoPrice: string;
    provisionalHint: string;
    mappingsTitle: string;
    mappingsIntro: string;
    mappingsEmpty: string;
    mappingSupplier: string;
    mappingLine: string;
    mappingTarget: string;
    mappingFactor: string;
    mappingLastPrice: string;
    mappingAuto: string;
    autoOn: string;
    autoOff: string;
    save: string;
    delete: string;
    confirmDelete: string;
    confirmDeleteTitle: string;
  };
  /** Unified stock (единый склад): category pages, item editor, stock operations. */
  stock: {
    hubCategoriesLink: string;
    hubItemCount: (count: number) => string;
    /** Short unit after numbers: «шт», «м»… */
    units: Record<"pcs" | "m" | "ml" | "g" | "sheet", string>;
    /** Quantity with its unit, plural forms for sheets: «5 листов», «3 м». */
    qty: (qty: number, unit: "pcs" | "m" | "ml" | "g" | "sheet") => string;
    /** Unit names for selects. */
    unitNames: Record<"pcs" | "m" | "ml" | "g" | "sheet", string>;
    kinds: Record<"product" | "material" | "consumable", string>;
    movementKinds: Record<
      | "RECEIPT"
      | "RECEIPT_REVERSAL"
      | "RECEIPT_COST_CORRECTION"
      | "COST_REVALUATION"
      | "ORDER_SALE"
      | "ORDER_RETURN"
      | "PROCUREMENT_BACKLOG"
      | "INVENTORY_ADJUSTMENT"
      | "WRITE_OFF"
      | "TRANSFER"
      | "LAYOUT_TRANSFER_OUT"
      | "LAYOUT_TRANSFER_BACK"
      | "LAYOUT_POOL_RETURN",
      string
    >;
    categoryNotFound: string;
    searchPlaceholder: string;
    addItem: string;
    receiveToStock: string;
    empty: string;
    searchEmpty: string;
    colPhoto: string;
    colSku: string;
    colName: string;
    colVariants: string;
    colVariant: string;
    colColor: string;
    colSize: string;
    colStock: string;
    colAvgCost: string;
    colSellPrice: string;
    colDealerPrice: string;
    colActive: string;
    colActions: string;
    badgeActive: string;
    badgeInactive: string;
    sellableBadge: string;
    lowStock: string;
    showVariants: (count: number) => string;
    hideVariants: string;
    actionReceive: string;
    actionInventory: string;
    actionWriteOff: string;
    actionHistory: string;
    edit: string;
    delete: string;
    remove: string;
    add: string;
    open: string;
    cancel: string;
    save: string;
    deleteConfirmTitle: string;
    deleteConfirmDescription: (name: string) => string;
    deleteBlockedTitle: string;
    deleteBlockedDescription: string;
    deactivateInstead: string;
    itemAddTitle: string;
    itemEditTitle: string;
    namesSection: string;
    media: {
      save: string;
      section: string;
      descriptionLabel: string;
      descriptionHint: string;
      gallery: string;
      galleryHint: string;
      addPhoto: string;
      removePhoto: string;
      pullSupplier: string;
      pullSupplierHint: string;
      pulled: (photos: number, description: boolean) => string;
      pullFailed: string;
      bulkTitle: string;
      bulkHint: (pending: number, total: number) => string;
      bulkStart: string;
      bulkRunning: (done: number, total: number) => string;
      bulkDone: (photos: number, descriptions: number) => string;
      bulkNothing: string;
    };
    nameRo: string;
    nameRu: string;
    nameEn: string;
    photo: string;
    photoDrop: string;
    photoRemove: string;
    notes: string;
    active: string;
    sellable: string;
    itemPrintMethods: string;
    itemPrintMethodsInherited: string;
    itemPrintMethodsOwn: string;
    dtfIncludedPrint: string;
    dtfIncludedPrintWidth: string;
    dtfIncludedPrintHeight: string;
    dtfIncludedPrintUnit: string;
    dtfIncludedPrintHint: string;
    /** Largest print of a DTF bag / toy or a sublimation blank; used by the site only. */
    sitePrintSize: string;
    sitePrintWidth: string;
    sitePrintHeight: string;
    sitePrintSizeHint: string;
    uvIncludedPrint: string;
    uvDtfMethod: string;
    /** The print size is a starting value, changed per order at the same price. */
    uvSizeEditable: string;
    uvIncludedPrintHint: string;
    sellableHint: string;
    variantsSection: string;
    modeSingle: string;
    modeGrid: string;
    colorsTitle: string;
    colorHex: string;
    colorNamePlaceholder: string;
    sizesTitle: string;
    sizePlaceholder: string;
    addCommonSizes: (sizes: string) => string;
    bulkPricesTitle: string;
    applyToAll: string;
    purchaseCostHint: string;
    reorderLevel: string;
    variantLabelPlaceholder: string;
    addVariantRow: string;
    variantPhotoUpload: string;
    variantPhotoFromGallery: string;
    variantPhotoRemove: string;
    variantPhotoInherited: string;
    variantPhotoNoGallery: string;
    noVariantsHint: string;
    receiptTitle: string;
    bulkReceiptTitle: string;
    currentStock: string;
    quantityIn: (unit: string) => string;
    totalCost: string;
    unitCost: string;
    purchasedAt: string;
    supplier: string;
    note: string;
    saveReceipt: string;
    invoiceTotal: string;
    noLines: string;
    invalidLine: string;
    searchVariants: string;
    noVariantsToReceive: string;
    inventoryTitle: string;
    countedQuantity: (unit: string) => string;
    inventoryDelta: (delta: string) => string;
    inventoryNoChange: string;
    inventorySave: string;
    writeOffTitle: string;
    writeOffReason: string;
    writeOffSave: string;
    historyTitle: string;
    historyEmpty: string;
    loadMore: string;
    orderRef: (orderNumber: number) => string;
    reverseReceipt: string;
    reverseConfirmTitle: string;
    reverseConfirmDescription: string;
    categoriesTitle: string;
    categoriesIntro: string;
    categoriesEmpty: string;
    addCategory: string;
    categoryAddTitle: string;
    categoryEditTitle: string;
    code: string;
    codeHint: string;
    kind: string;
    unit: string;
    unitLockedHint: string;
    sortOrder: string;
    printDtf: string;
    printDtfHint: string;
    dtfBadge: string;
    printUv: string;
    printUvHint: string;
    uvBadge: string;
    printSublimation: string;
    printSublimationHint: string;
    sublimationBadge: string;
    /** Tier editor hint when every variant has its own tiers (UV / sublimation blanks). */
    tiersHintPerVariant: string;
    tiersTitle: string;
    tiersHint: string;
    tiersAllVariants: string;
    tierFrom: string;
    tierPieces: string;
    tierPrice: string;
    tierAddRow: string;
    tierRemoveRow: string;
    tiersFillDefaults: string;
    tiersApplyToAllColors: string;
    tiersApplyToAllVariants: string;
    tiersEmpty: string;
    tiersPriceHint: string;
    errorTiersInvalid: (color: string) => string;
    errorTiersDuplicate: (color: string) => string;
    errorTiersNeedSingle: (color: string) => string;
    errorTiersTooMany: (color: string) => string;
    errorGeneric: string;
    errorValidation: string;
    errorSkuTaken: (skus: string) => string;
    errorDuplicateSku: (skus: string) => string;
    errorCodeTaken: string;
    errorCodeInvalid: string;
    errorNameRequired: string;
    errorSkuRequired: string;
    errorVariantSkuRequired: string;
    errorNoVariants: string;
    errorUpload: string;
    errorInvalidQuantity: string;
    /** Inline hint under a quantity field / in the import report, by `QuantityProblem`. */
    quantityProblems: Record<"not_a_number" | "not_positive" | "negative" | "must_be_whole" | "too_many_decimals" | "too_large", string>;
    errorInsufficientStock: (available: string) => string;
    errorVariantHasMovements: string;
    errorLastVariant: string;
    errorReceiptFromInvoice: string;
    errorUnitLocked: string;
    /** «Принтеры» screen (/admin/stock/printers). */
    printers: {
      subtitle: string;
      technologies: Record<"roll_solvent" | "uv" | "dtf" | "toner_laser" | "sublimation", string>;
      roles: Record<"ink" | "toner" | "film" | "powder" | "paper" | "tape", string>;
      colSlot: string;
      colLoaded: string;
      colBalance: string;
      colAvgCost: string;
      colShare: string;
      colYield: string;
      notLoaded: string;
      newItem: string;
      newItemHint: string;
      buyMore: string;
      perUnit: (cost: string, unit: string) => string;
      shareSum: (percent: string) => string;
      shareSumUnder: string;
      shareSumOver: string;
      yieldMissing: string;
      inkAverage: (cost: string) => string;
      inkAverageUnknown: string;
      tonerPerSheet: (cost: string) => string;
      tonerPerSheetUnknown: string;
      addSlot: string;
      slotLabel: string;
      slotRole: string;
      deleteSlot: string;
      deleteSlotTitle: string;
      deleteSlotDescription: (label: string) => string;
      rename: string;
      save: string;
      saved: string;
      invalidShare: string;
      invalidYield: string;
      errorLabelTaken: string;
      errorRoleMismatch: string;
      errorCategoryMissing: string;
      empty: string;
      /** Link in the Epson L1800 card to the sublimation norms page. */
      sublimationNormsLink: string;
    };
  };
  /** Cabinet + admin footers and their settings section. */
  footer: {
    contactsTitle: string;
    purposePlatform: string;
    purposeWholesale: string;
    purposeGeneral: string;
    /** Name shown for a contact with an empty name. */
    studioLabel: string;
    mainPhone: string;
    addressTitle: string;
    openMap: string;
    reviews: string;
    hoursTitle: string;
    weekdayShort: Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", string>;
    /** «в пн» — used in «откроется в пн в 9:00». */
    weekdayOn: Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", string>;
    dayOff: string;
    lunch: (from: string, to: string) => string;
    statusOpen: (until: string) => string;
    statusLunch: (until: string) => string;
    statusClosedToday: (at: string) => string;
    statusClosedTomorrow: (at: string) => string;
    statusClosedOn: (dayOn: string, at: string) => string;
    statusClosed: string;
    call: (name: string) => string;
    viber: string;
    whatsapp: string;
    telegram: string;
    paymentTitle: string;
    payName: string;
    payFiscalCode: string;
    payIban: string;
    payBank: string;
    payBic: string;
    copyIban: string;
    ibanCopied: string;
    copyFailed: string;
    infoTitle: string;
    artworkTitle: string;
    leadTimesTitle: string;
    priceList: string;
    copyright: (year: number) => string;
    adminStatusAria: string;
    adminNew: string;
    adminInWork: string;
    adminReady: string;
    adminIssue: string;
    adminLowStock: (n: number) => string;
    adminBuild: string;
    adminDev: string;
    linkPrices: string;
    linkStocktake: string;
    linkTrash: string;
    linkSettings: string;
    settings: {
      sectionTitle: string;
      sectionHint: string;
      studioName: string;
      address: string;
      mapUrl: string;
      reviewsUrl: string;
      mainPhone: string;
      email: string;
      emailHint: string;
      priceListUrl: string;
      urlHint: string;
      chatTitle: string;
      chatHint: string;
      chatViber: string;
      chatTelegram: string;
      chatInstagram: string;
      chatUsernameHint: string;
      contactsTitle: string;
      contactName: string;
      contactNameHint: string;
      contactPhone: string;
      contactPurpose: string;
      addContact: string;
      removeContact: string;
      hoursTitle: string;
      hoursHint: string;
      hoursInvalid: string;
      timezone: string;
      artworkTitle: string;
      leadTimesTitle: string;
      leadTimesHint: string;
      textHint: string;
      resetDefault: string;
    };
  };
  /** Dealer self-service on own cabinet orders: edit / cancel until printing starts. */
  dealerOrder: {
    edit: string;
    cancel: string;
    editableHint: string;
    lockedPrinting: string;
    lockedPaid: string;
    writeWorkshop: string;
    cancelDialogTitle: (orderNumber: string) => string;
    cancelDialogText: string;
    cancelReasonLabel: string;
    cancelReasonPlaceholder: string;
    cancelReasonRequired: string;
    cancelConfirm: string;
    cancelKeep: string;
    cancelling: string;
    cancelFailed: string;
    lockedNow: string;
    cancelledBanner: (when: string) => string;
    cancelledReason: string;
    editedAt: (when: string) => string;
    editTitle: (orderNumber: string) => string;
    /** «Дилер изменил» — the date «11.12 12:57» follows in its own unbreakable span. */
    adminEditedBadgePrefix: string;
    /** «Дилер» chip next to the order number: the order's client is a dealer. */
    adminDealerOrderChip: string;
    adminCancelled: (who: string, when: string) => string;
    adminCancelReason: string;
    adminArchivedFiles: (count: number) => string;
  };
  /** Per-line production status (workshop board, admin orders). */
  lineStatus: {
    WAITING: string;
    NEEDS_LAYOUT: string;
    PRINTING: string;
    DONE: string;
    /** Muted label before the line's status pill: «Позиция:». */
    statePrefix: string;
    /** Tooltip of the line's status pill. */
    stateHint: (lineCode: string) => string;
    /** Button (verb): start printing the line. */
    markPrinting: string;
    /** Button (verb): the line is printed. */
    markDone: string;
    /** Text button: put the line one step back to `status` («Вернуть в «Ждёт»»). */
    undoTo: (status: string) => string;
    /** Tooltip of every per-line button: only this line changes. */
    lineActionHint: (lineCode: string) => string;
    /** One-time tip at the top of the workshop board. */
    boardTipTitle: string;
    boardTipText: string;
    boardTipDismiss: string;
    saveFailed: string;
    /** Admin list: «Печатается в цеху · готово 1 из 3». */
    summary: (orderStatus: string, done: number, total: number) => string;
    /** History entry: «#9452.1/3: Ждёт → Печатается». */
    history: (lineCode: string, from: string, to: string) => string;
    historyAction: string;
    /** History: suffix when the order status changed because its lines did. */
    historyDerived: string;
  };
  /** «Набор» (gift set): wizard, settings «Шаблоны наборов», badges. */
  /** «Библиотека макетов». */
  library: LibraryDictionary;
  lfFillers: LfFillersDictionary;
  /** «Что нового»: staff announcements (modal, list, hints). */
  announcements: AnnouncementsDictionary;
  giftSet: {
    typeLabel: string;
    typeHint: string;
    badge: (name: string, quantity: number) => string;
    dialogTitle: string;
    template: string;
    quantity: string;
    colour: string;
    variantOutOfStock: string;
    /** A ready set's colour the owner marked as gone: cannot be ordered. */
    soldOut: string;
    /** Same, for the colour the edited order was saved in (stays selectable). */
    soldOutSaved: string;
    /** «Нет в наличии: чёрный, золотой». */
    soldOutList: (colours: string) => string;
    stockLeft: (n: number) => string;
    noVariants: string;
    readyItemMissing: string;
    pricePerSet: string;
    total: string;
    dealerPriceMissing: string;
    manualPrice: string;
    manualPriceHint: string;
    apply: string;
    cancel: string;
    change: string;
    remove: string;
    /** «Убрать набор «…»?» — title of the in-app confirm. */
    removeConfirmTitle: (name: string) => string;
    /** Body of the confirm: all rows of the set and their files go away. */
    removeConfirm: string;
    /** Assembled set: an item row leaves the set (removed / changed to another type) — «Убрать кружку из набора?». */
    leaveConfirmTitle: (role: "pen" | "notebook" | "mug", change: boolean) => string;
    /** Body: the set dissolves, the other rows go at their normal price, the box goes. */
    leaveConfirm: string;
    leaveRemove: string;
    leaveChange: string;
    /** Tooltip of a set row's quantity: changed in «Изменить набор». */
    quantityInSetDialog: string;
    /** Dialog (assembled set): what the set adds, and that each item is changed in its row. */
    contents: string;
    contentsHint: string;
    /** Dialog (edit): the order keeps the price it was sold at; today's template price for reference. */
    keptOldPrice: (templatePrice: string) => string;
    /** Settings: a new template price applies to new orders only. */
    settingsPriceNote: string;
    fileFor: (label: string) => string;
    zoneSize: (w: string, h: string) => string;
    /** «+ коробка 30×23×8,5» (box size or SKU). */
    box: (size: string) => string;
    boxLine: (size: string) => string;
    /** Line type of a set's box line («Коробка набора»). */
    boxTypeLabel: string;
    /** Price cell of the box row: «входит в набор». */
    boxIncluded: string;
    /** File cell of the box row: no file needed. */
    boxNoFile: string;
    /** Box row note: written off from stock, N per set. */
    boxStockNote: string;
    /** Dialog: section title of the box. */
    boxSection: string;
    /** Ready set's stock line (the set item, e.g. «Набор с термосом · чёрный»): section and no-file note. */
    /** Dialog title of a ready set's stock unit: «Набор с термосом (коробка из Китая)». */
    readyUnitSection: (label: string) => string;
    readyUnitNoFile: string;
    shortWarning: string;
    replaceFile: string;
    boardProcurement: string;
    noBox: string;
    lineShare: (amount: string) => string;
    pickProblem: { quantity: string; variant: string; ready_item_missing: string; sold_out: string; sold_out_quantity: string };
    errors: Record<string, string>;
    settingsTitle: string;
    settingsHint: string;
    add: string;
    name: string;
    kind: string;
    kindAssembled: string;
    kindReady: string;
    active: string;
    retailPrice: string;
    dealerPrice: string;
    dealerPricePlaceholder: string;
    boxSku: string;
    boxSkuHint: string;
    components: string;
    componentRole: string;
    componentLabel: string;
    skuMatch: string;
    skuMatchHint: string;
    weight: string;
    weightHint: string;
    addComponent: string;
    readyItemSku: string;
    readyItemFound: (n: number) => string;
    readyItemNotFound: string;
    /** Ready set in «Шаблоны наборов»: the price is read from its stock card. */
    readyPriceFromStock: (sku: string) => string;
    /** Ready set: checkboxes of its colours that cannot be ordered any more. */
    settingsSoldOut: string;
    settingsSoldOutHint: string;
    createReadyItem: string;
    readyItemCreated: string;
    zones: string;
    zoneLabel: string;
    zoneWidth: string;
    zoneHeight: string;
    addZone: string;
    removeRow: string;
    removeTemplate: string;
    save: string;
    saving: string;
    saved: string;
    saveFailed: string;
    warnNoDealer: (names: string) => string;
    boxNotInStock: (sku: string) => string;
    roleNames: { pen: string; notebook: string; mug: string };
    /** Order wizard: the gift set cards and the set's block in the table. */
    cards: {
      menuTitle: string;
      menuHint: string;
      pickerTitle: string;
      pickerHint: string;
      search: string;
      empty: string;
      close: string;
      boxesLeft: (n: number) => string;
      noBoxes: string;
      pieces: (n: number) => string;
      colourTitle: (colour: string, pieces: number | null) => string;
      add: string;
      photoAlt: (name: string) => string;
      /** Button on a set card's photo: the set photo and its items' photos, big. */
      viewSet: string;
      blockTitle: (name: string) => string;
      setsLabel: string;
      setsTitle: string;
      priceOf: (unit: string, quantity: number) => string;
      manualBadge: string;
      moreActions: string;
      manualPriceAction: string;
      manualPriceSave: string;
      manualPriceReset: string;
      boxAuto: (name: string) => string;
      boxIncluded: (name: string) => string;
      readyAuto: (name: string) => string;
      readyIncluded: (name: string) => string;
      changeItem: string;
      changeItemTitle: string;
      noFile: string;
      sameFile: (where: string) => string;
      sameFileWhere: { pen: string; notebook: string; mug: string; thermos: string };
      sameFileIn: (label: string) => string;
      removeItem: string;
      settingsPhoto: string;
      settingsPhotoUpload: string;
      settingsPhotoReplace: string;
      settingsPhotoRemove: string;
      settingsPhotoHint: string;
      settingsPhotoFailed: string;
    };
  };
  /** Dealer orders without a price («Ждёт цены») and «Другое изделие». */
  photoMagnet: import("./photoMagnet").PhotoMagnetStrings;
  walkInPrint: import("./walkInPrint").WalkInPrintStrings;
  /** «Товар со склада» (`stock_item`): goods sold without printing. */
  stockGoods: {
    typeLabel: string;
    typeHint: string;
    change: string;
    /** Under each item of the picker. */
    noPrint: string;
    blockPick: string;
    commentPlaceholder: string;
    /** File cell of the wizard row. */
    noFile: string;
    boardNote: (name: string, n: number) => string;
    boardNoteTitle: string;
    boardHint: string;
    dealerReadOnly: string;
  };
  pricePending: {
    chooseType: string;
    notPaperHint: string;
    /** Same, while the product menu has the «Термосы» tile. */
    notPaperHintWithThermosTile: string;
    notPaperAction: string;
    customTypeLabel: string;
    customTypeHint: string;
    quantityLabel: string;
    customBoardSection: string;
    nameLabel: string;
    namePlaceholder: string;
    commentLabel: string;
    commentPlaceholder: string;
    blockName: string;
    fileOptional: string;
    pieces: (n: number) => string;
    studioPrices: string;
    noPriceChip: string;
    noPriceChipTitle: string;
    noPriceFilter: string;
    guardHint: string;
    willSkipNoPrice: (n: number) => string;
    unpaidSplit: (n: number, noPrice: number) => string;
    skippedNoPrice: (n: number) => string;
    waitingPrice: (n: number) => string;
    lineInOrderTotal: string;
    staffCustomHint: string;
    partialTotal: string;
    /** Staff wizard: a line without a price makes the order «Без цены» (guarded). */
    staffNoPrice: string;
  };
}
