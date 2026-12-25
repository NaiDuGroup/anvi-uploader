import type { NotebookPaperKind } from "@/lib/notebook/notebookPaperKind";
import type { UvItemSource, UvPlacement, UvTechnique } from "@/lib/uv/uvConstants";
import type { UvErrorCode } from "@/lib/uv/uvErrors";

/** «UV-печать» order line: editor, order views and workshop board. */
export interface UvDictionary {
  productType: string;
  productTypeHint: string;
  placements: Record<UvPlacement, string>;
  sources: Record<UvItemSource, string>;
  errors: Record<UvErrorCode, string>;
  editor: {
    technique: string;
    techniques: Record<UvTechnique, string>;
    stickersHint: string;
    byMeter: string;
    /** UV-DTF: always two white layers, shown instead of the layer picker. */
    dtfWhiteFixed: string;
    source: string;
    item: string;
    noItems: string;
    quantity: string;
    description: string;
    descriptionPlaceholder: string;
    notes: string;
    notesPlaceholder: string;
    inStock: (count: number) => string;
    shortage: (count: number) => string;
    zones: string;
    addZone: string;
    removeZone: string;
    /** Zone name next to «UV» on the order's file list. */
    zoneFileTag: (zone: string) => string;
    placement: string;
    placementLabel: string;
    widthCm: string;
    heightCm: string;
    whiteLayers: string;
    whiteLayerOption: (layers: number) => string;
    varnish: string;
    primer: string;
    includedInItem: string;
    /** Main zone of a stock item: size from its «Параметры печати». */
    sizeFromItem: string;
    /** Centimetre unit after a size («см» / «cm»). */
    cm: string;
    /** Price of one extra / client zone per piece. */
    zonePrice: (price: string) => string;
    priceNotSet: string;
    priceNotSetLink: string;
    /** Staff row without a rate: the line can still be saved with a manual price. */
    manualPriceHint: string;
    /** Staff row without a rate that has a manual line price: it is billed at that price. */
    manualPriceUsed: string;
    tier: (minQty: number) => string;
    dealerPrice: string;
    itemTotal: string;
    printTotal: string;
    whiteTotal: string;
    varnishTotal: string;
    primerTotal: string;
    setupFee: string;
    minimumUplift: string;
    total: string;
    itemCost: string;
    itemCostMissing: string;
    inkMl: string;
    primerMl: string;
    primerCost: string;
    inkCost: string;
    directCost: string;
    margin: string;
    grossProfit: string;
    pieces: (count: number) => string;
    /** Client item: price is shown before the description, but the order is not saved without it. */
    descriptionNeeded: string;
    /** Client item: its real size, e.g. the whole box lid (cm). */
    itemSize: string;
    itemSizeHint: string;
    /** Zone size label on client items: what is priced. */
    printSize: string;
    itemSizeNeeded: string;
    photo: string;
    photoAdd: string;
    photoReplace: string;
    photoRemove: string;
    photoUploading: string;
    photoFailed: string;
    photoNeeded: string;
    photoOptional: string;
    photoOpen: string;
    /** Ink bounding box found in the artwork («≈ 15,2×15 см»). */
    inkBox: (size: string) => string;
    inkBoxAt300: string;
    inkBoxUse: string;
    inkBoxWhiteNote: string;
    /** «Далее» blockers (lowercase fragments like the wizard's). */
    blockItemPhoto: string;
    blockItemSize: string;
    picker: {
      title: string;
      close: string;
      /** Trigger link «Изменить». */
      change: string;
      clientHint: string;
      placeholder: string;
      search: string;
      all: string;
      empty: string;
      outOfStock: string;
      /** Cheapest run-size step under the card price («от 50 шт. — 110 MDL»). */
      bulkPrice: (qty: number, price: string) => string;
      printArea: (size: string) => string;
      noPrintArea: string;
      /** Under a garment price that already holds a print («с логотипом до 5×9 см»). */
      includedPrint: (size: string) => string;
      /** Notebook paper chips under the category tabs («Все · Клетка · Линейка · Датированные»). */
      paperFilter: string;
      paperKinds: Record<NotebookPaperKind, string>;
      /** Order of the cards: label of the switch and its two options. */
      sortLabel: string;
      sortNewest: string;
      sortName: string;
      /** Badge on an item first received in the last 30 days. */
      newBadge: string;
      /** «Посмотреть товар»: button on a card's photo and the view it opens. */
      viewItem: string;
      /** «5 фото» next to that button. */
      photoCount: (count: number) => string;
      otherColours: string;
      choose: string;
      backToList: string;
      description: string;
      zoomHint: string;
      noPhoto: string;
      prevPhoto: string;
      nextPhoto: string;
    };
    breakdown: {
      directCostStickers: string;
      filmSell: (meters: string) => string;
      filmSellHint: (meters: string, rate: string) => string;
      filmCost: string;
      title: string;
      /** «0,25 м² × 400/м²». */
      byArea: (sqm: string, rate: string) => string;
      /** Area price was below the zone minimum. */
      zoneMinimum: (byArea: string) => string;
      extraWhite: (layers: number, pct: string) => string;
      pctOfPrint: (pct: string) => string;
      itemPrice: string;
      perPiece: string;
      timesQty: (count: number) => string;
      setupFeeHint: string;
      minimumHint: (min: string) => string;
      costsTitle: string;
      clientItemCost: string;
      inkCmyk: string;
      inkWhite: string;
      inkVarnish: string;
      ml: (ml: string) => string;
      directCostClient: string;
      directCostClientHint: string;
    };
  };
  /** «Нормы UV-печати» on the pen / notebook catalog cards. */
  norms: {
    title: string;
    hint: string;
  };
  workshop: {
    /** «изделие 33,8×26,2 см». */
    itemSize: (size: string) => string;
    itemPhoto: string;
    /** Workshop board section of UV-DTF sticker lines (technique «transfer»). */
    sectionUvDtf: string;
    downloadPng: string;
    vectorPdfBlocked: (count: number) => string;
    filmLayout: string;
    filmLayoutTitle: string;
    /** After the film PNG was built: waiting lines moved to «Печатается». */
    filmLinesPrinting: (lines: number) => string;
    /** Orders whose lines could not be moved to «Печатается». */
    filmStatusesFailed: (orders: number) => string;
    stickers: string;
    transfer: (meters: string) => string;
    section: string;
    /** Workshop board: the one section of the UV printer (UV + UV-DTF). */
    boardSection: string;
    clientItem: string;
    white: (layers: number) => string;
    varnish: string;
    primer: string;
  };
}
