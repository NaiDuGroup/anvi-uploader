import type { LeftOutReason } from "@/lib/workshopBoard/runSheetSectionBatch";
import type { PillowLineProblem } from "@/lib/pillow/pillowBatch";
import type { StockMugLineProblem } from "@/lib/workshopBoard/mugBatchFromSection";

/** Assembled stock items («Состав», second side) on the stock card and the pillow A3 sheets of the workshop board. */
export interface PillowsDictionary {
  stock: {
    title: string;
    hint: string;
    component: string;
    componentNone: string;
    componentSearch: string;
    perPiece: string;
    secondSide: string;
    secondSideHint: string;
    secondSideDealer: string;
    /** «Можно собрать: 8 шт. (этого товара 10, «Наполнитель» 8)». */
    canAssemble: (total: string, own: string, componentName: string, component: string) => string;
    cost: (own: string, component: string, total: string) => string;
    costUnknown: string;
    /** No dealer price yet: what happens to a dealer's order. */
    dealerPending: string;
    dealerSecondSidePending: string;
    printSize: string;
    printSizeHint: string;
    errors: {
      component_self: string;
      component_not_found: string;
      component_nested: string;
      component_not_allowed: string;
      component_owner_not_supported: string;
      used_as_component: (skus: string) => string;
      component_link_conflict: (skus: string) => string;
    };
  };
  sheets: {
    cta: (prints: number) => string;
    nothing: string;
    title: string;
    fresh: (prints: number, orders: number) => string;
    skipped: (prints: number) => string;
    sheetCount: (sheets: number) => string;
    geometryHint: string;
    start: string;
    aspectWarnings: (count: number) => string;
    problemsTitle: string;
    /** Pictures that will print, but not well (dialog, before the run). */
    qualityTitle: string;
    /** Why a line is left out of the sheets. */
    problem: (problem: PillowLineProblem) => string;
    historyTab: string;
    historyHint: string;
  };
  /** Artwork of one side against the print size (order form, A3 dialog). */
  artwork: {
    lowRes: (dpi: number, size: string) => string;
    /** The size this picture prints at. */
    size: (size: string) => string;
    /** «макет до 29×36 см». */
    max: string;
    /** By the files on the order form: the largest print, and what happens to a larger file. */
    maxNote: string;
    /** «Ваш файл 40×40 см будет напечатан 29×29 см»: the file's own size (pixels at its dpi) against the print. */
    shrunk: (file: string, print: string) => string;
    /** Two-sided row without one file: allowed, but the sheets cannot be built yet. */
    missingSide: { front: string; back: string };
  };
  /** Progress and result shared by the mug A4 and pillow A3 dialogs. */
  run: {
    checking: string;
    uploading: (current: number, total: number) => string;
    /** Said only about the download; the history has its own line. */
    downloaded: (sheets: number, files: number) => string;
    historySaved: (files: number) => string;
    historyTooBig: (fileName: string) => string;
    historyFailed: (fileName: string) => string;
    leftOutTitle: string;
    leftOut: Record<LeftOutReason, string>;
    pdfFailed: string;
    statusesFailed: (orders: number) => string;
    /** Several files: a browser may block all but the first download. */
    downloadAgain: string;
    reloadFailed: string;
    /** Before the download: prints that will not come out as their file looks (mug sheets). */
    warningsTitle: string;
    warningsIntro: string;
    /** The file stands across the print area (`size`, «21 × 9,6 см»; null = unknown) and is turned a quarter `direction`. */
    warningTurned: (size: string | null, direction: "cw" | "ccw") => string;
    /**
     * Other proportions (`pct` % off): fitted whole, white fields at the wrap's
     * seam ends (`ends`: the file is narrower) or top and bottom (`edges`).
     */
    warningLetterbox: (size: string | null, pct: number, fields: "ends" | "edges") => string;
    downloadAnyway: string;
    /** Stopped at the warnings: nothing downloaded or marked. */
    cancelled: string;
    /** Mug A4 dialog: why a sublimation line on a stock mug is not on the sheets (under `sheets.problemsTitle`). */
    mugProblem: (problem: StockMugLineProblem) => string;
  };
}
