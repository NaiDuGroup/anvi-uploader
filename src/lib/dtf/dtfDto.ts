import type { GarmentKind } from "@/lib/dtf/dtfConstants";
import type { DtfIncludedPrint, DtfPresetOption, DtfUnitCosts } from "@/lib/dtf/dtfLineCalc";
import type { DtfSettings } from "@/lib/dtf/dtfSettings";
import type { GarmentPriceTier } from "@/lib/dtf/garmentPriceTiers";

/** One size of a printable garment colour = one unified `StockVariant`. */
export interface DtfGarmentSizeJson {
  /** `StockVariant.id`. */
  id: string;
  size: string;
  sortOrder: number;
  stockQuantity: number;
  /** `avgCost` ?? `purchaseCost` per piece; null when neither is set. */
  unitCostMdl: number | null;
  /** Retail run-size prices: the variant's `priceTiers`, else `sellPrice` from 1 piece. */
  priceTiers: GarmentPriceTier[];
  /** Dealer price per piece (`StockVariant.dealerPrice`); dealers never pay above the retail step. */
  dealerPriceMdl?: number | null;
}

export interface DtfLocalizedNames {
  ro: string;
  ru: string;
  en: string;
}

/**
 * A garment in the DTF editor: one unified stock item in one colour, from a
 * category whose `printMethods` contains "dtf". Its sizes are that colour's
 * active variants.
 */
export interface DtfGarmentJson {
  /** `<stockItemId>:<colorKey>`, see `dtfGarmentId`. */
  id: string;
  stockItemId: string;
  /** `StockItem.sku` (the picker groups colours of one model by it); absent in older fixtures. */
  itemSku?: string;
  categoryCode: string;
  categoryNames: DtfLocalizedNames;
  itemNames: DtfLocalizedNames;
  kind: GarmentKind;
  /** Item name stored in the line snapshot (default locale, with fallbacks). */
  name: string;
  colorName: string;
  colorHex: string | null;
  /** Public URL of the stock item's photo (optional: older callers and fixtures omit it). */
  imageUrl?: string | null;
  /** Photos of this colour (variant + item + gallery) when more than one; the picker's «5 фото». */
  photoCount?: number;
  /** Print size included in the item price (A4 on T-shirts, a logo on caps / socks); null/absent = without print. */
  includedPrint?: DtfIncludedPrint | null;
  /** The print is included at retail only: a dealer pays it on top of the dealer price (soft toys). */
  includedPrintRetailOnly?: true;
  /** Largest print the item takes (caps 5×9, socks 10×10); null/absent = no limit. */
  maxPrint?: DtfIncludedPrint | null;
  /** When the item first came to stock (ISO), as on the UV items; wizard bundle only. */
  firstReceivedAt?: string | null;
  variants: DtfGarmentSizeJson[];
}

export interface DtfPresetJson extends DtfPresetOption {
  isActive: boolean;
  sortOrder: number;
}

/** Everything the order editor needs to build a DTF line. */
export interface DtfCatalogJson {
  garments: DtfGarmentJson[];
  presets: DtfPresetJson[];
  settings: DtfSettings;
  unitCosts: DtfUnitCosts;
}
