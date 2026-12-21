/**
 * Money of a business-card / flyer order line: the sell total by the one sheet
 * price (`sheetProduct/sheetPrice.ts`) or the storefront's, and the paper cost
 * of the sheets it is laid out on (one sheet, both sides, at the
 * weighted-average purchase cost).
 */

import { roundMoneyMdl } from "@/lib/largeFormat/largeFormatLinePricing";
import type { SheetProductType } from "@/lib/sheetProduct/sheetProductConfig";
import { isShopBcPack } from "@/lib/storefront/businessCards";
import type { BusinessCardCustomerType, BusinessCardLineData, SheetPaperSnapshot } from "./types";

/**
 * A retail business-card run of one of the shop's packs (100 / 200 / 300 / 500
 * / 1000) is taken as is: it need not fill whole sheets, the workshop prints
 * `ceil(run / cardsPerSheet)` sheets and the spare cards of the last one are
 * waste, as for a storefront pack. Any other run still snaps to whole sheets.
 */
export function isBusinessCardPackRun(
  productType: SheetProductType,
  customerType: BusinessCardCustomerType,
  quantity: number,
): boolean {
  return productType === "business_card" && customerType === "retail" && isShopBcPack(quantity);
}

/** Effective paper COGS per sheet: weighted average when available, else catalog hint. */
export function effectivePaperCostPerSheet(
  paper: Pick<SheetPaperSnapshot, "costPerSheet">,
  avgPaperCostPerSheet: number | null,
): number {
  if (
    typeof avgPaperCostPerSheet === "number" &&
    Number.isFinite(avgPaperCostPerSheet) &&
    avgPaperCostPerSheet > 0
  ) {
    return avgPaperCostPerSheet;
  }
  return Math.max(0, paper.costPerSheet);
}

const round2 = (n: number): number => (Number.isFinite(n) ? Math.round(n * 100) / 100 : 0);

/** The money fields of the stored line, from its sell total and the sheets it takes. */
export function sheetLineMoney(input: {
  totalSellPriceMdl: number;
  quantity: number;
  /** Printed A4+ sheets of the line's layout. */
  sheetsUsed: number;
  paper: Pick<SheetPaperSnapshot, "costPerSheet">;
  /** Weighted-average purchase cost per sheet (MDL); falls back to the catalog hint. */
  avgPaperCostPerSheet: number | null;
}): Pick<
  BusinessCardLineData,
  | "pricePerSheetMdl"
  | "pricePerCardMdl"
  | "totalSellPriceMdl"
  | "paperCostMdl"
  | "avgPaperCostPerSheetSnapshot"
  | "estimatedProfitMdl"
> {
  const total = round2(input.totalSellPriceMdl);
  const costPerSheet = effectivePaperCostPerSheet(input.paper, input.avgPaperCostPerSheet);
  const paperCostMdl = roundMoneyMdl(input.sheetsUsed * costPerSheet);
  return {
    pricePerSheetMdl: round2(total / Math.max(1, input.sheetsUsed)),
    pricePerCardMdl: round2(total / Math.max(1, input.quantity)),
    totalSellPriceMdl: total,
    paperCostMdl,
    avgPaperCostPerSheetSnapshot: costPerSheet,
    estimatedProfitMdl: round2(total - paperCostMdl),
  };
}
