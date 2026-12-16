import type { SublimationSettings } from "@/lib/printMethods/sublimationSettings";
import type { SublimationConsumableCosts } from "@/lib/sublimation/sublimationLineCalc";
import type { UvStockItemJson } from "@/lib/uv/dto";

/**
 * A blank in the sublimation editor: one active `StockVariant` of a category
 * whose `printMethods` contains "sublimation" (mugs, pillows, puzzles, …).
 * Same shape as a UV stock item plus the dealer price.
 */
export interface SublimationStockItemJson extends UvStockItemJson {
  /** `StockVariant.dealerPrice` per piece; null = dealers pay the retail tier price. */
  dealerPriceMdl: number | null;
  /**
   * Taken from stock with every piece (pillow insert); null when the item is
   * whole by itself. With a component `stockQuantity` is how many finished
   * pieces can be assembled and `unitCostMdl` the cost of both goods.
   */
  component?: SublimationComponentJson | null;
  /** Second side, retail surcharge per piece; null / absent = the option is not offered. */
  secondSidePriceMdl?: number | null;
  /** Same for dealers; null = not set yet, the studio prices a dealer's two-sided line. */
  secondSideDealerPriceMdl?: number | null;
  /** A dealer's line without `dealerPriceMdl` waits for the studio's price (puzzles; `flatSheet.ts`). */
  dealerPriceRequired?: boolean;
  /** Puzzles: the blank and its sheet from the card; `printArea` is the print file (blank + bleed). */
  puzzle?: SublimationPuzzleJson;
}

export interface SublimationPuzzleJson {
  blank: { widthCm: number; heightCm: number } | null;
  bleedMm: number | null;
  sheet: "a4" | "a3" | "a3plus";
}

export interface SublimationComponentJson {
  variantId: string;
  sku: string;
  names: { ro: string; ru: string; en: string };
  variantLabel: string | null;
  /** Pieces per finished piece. */
  quantity: number;
  /** Balance of the component itself. */
  stockQuantity: number;
  /** Cost of one component; null while unknown (always for dealers). */
  unitCostMdl: number | null;
  /** Balance of the item itself (the cover), without the component. */
  ownStockQuantity: number;
}

/** Everything the order editor needs to price a sublimation line. */
export interface SublimationCatalogJson {
  items: SublimationStockItemJson[];
  settings: SublimationSettings;
  consumableCosts: SublimationConsumableCosts;
}
