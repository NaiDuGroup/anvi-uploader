import type { PillowLineProblem } from "@/lib/pillow/pillowBatch";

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
    /** Why a line is left out of the sheets. */
    problem: (problem: PillowLineProblem) => string;
    historyTab: string;
    historyHint: string;
  };
}
