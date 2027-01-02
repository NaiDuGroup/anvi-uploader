import { hasPhotoMagnets, photoRecordQuote } from "@/lib/shop/photoLineRecord";
import { isMagnetItem, type ShopPhotoFinish } from "@/lib/storefront/printPrices";
import { lineArtworkRule, type LineArtworkRule } from "@/lib/files/lineArtwork";
import { isNotebookBackFile } from "@/lib/notebook/notebookSides";
import { toDtfPublicSummary, type DtfPublicSummary } from "@/lib/dtf/dtfPublicSummary";
import { toUvPublicSummary, type UvPublicSummary } from "@/lib/uv/uvPublicSummary";
import {
  toSublimationPublicSummary,
  type SublimationPublicSummary,
} from "@/lib/sublimation/sublimationPublicSummary";
import {
  lfLineSummaryPartsFromRaw,
  type LfLineSummaryParts,
} from "@/lib/largeFormat/lfLineSummaryLabel";
import {
  toSheetLinePublicSummary,
  type SheetLinePublicSummary,
} from "@/lib/businessCard/sheetLinePublicSummary";
import { isSheetProductType } from "@/lib/sheetProduct/sheetProductConfig";
import { clientStockItemLineData, isStockItemProductType, type ClientStockItemLineData } from "@/lib/stockItem/stockItem";
import { CUSTOM_ITEM_PRODUCT_TYPE, parseCustomItemLineData, type CustomItemLineData } from "@/lib/customItem";

/**
 * Keys of a frozen mug / notebook / pen snapshot the customer list may see:
 * names, picture and colours. Prices, purchase cost, dealer price and the SKU
 * are left out (whitelist, so a cost field added later never leaks).
 */
const SNAPSHOT_PUBLIC_KEYS = [
  "id",
  "nameRo",
  "nameRu",
  "nameEn",
  "name",
  "imageUrl",
  "isOther",
  "isFallback",
  // mug
  "bodyColorHex",
  "handleColorHex",
  "innerColorHex",
  "rimColorHex",
  // notebook
  "coverColorHex",
  "strapColorHex",
  "bookmarkColorHex",
  "paperKind",
  // pen
  "clipColorHex",
] as const;

export function toPublicProductSnapshot(raw: unknown): Record<string, unknown> | null {
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of SNAPSHOT_PUBLIC_KEYS) {
    if (k in src) out[k] = src[k];
  }
  return out;
}

export interface CabinetPhotoItem {
  size: string;
  finish: ShopPhotoFinish;
  copies: number;
  magnet: boolean;
}

/** Photos of a line with magnets, equal ones added up; null for every other line. Sizes and counts only: no price. */
function cabinetPhotoItems(shopLineData: unknown): CabinetPhotoItem[] | null {
  if (!hasPhotoMagnets(shopLineData)) return null;
  const out = new Map<string, CabinetPhotoItem>();
  for (const i of photoRecordQuote(shopLineData)!.items) {
    const magnet = isMagnetItem(i);
    const key = `${magnet}|${i.size}|${i.finish}`;
    const same = out.get(key);
    if (same) same.copies += i.copies;
    else out.set(key, { size: i.size, finish: i.finish, copies: i.copies, magnet });
  }
  return [...out.values()];
}

/** One position of an order as the customer's orders list shows it. */
export type CabinetOrderLineView = {
  id: string;
  productType: string;
  mugProductSnapshot: Record<string, unknown> | null;
  notebookProductSnapshot: Record<string, unknown> | null;
  penProductSnapshot: Record<string, unknown> | null;
  dtfSummary: DtfPublicSummary | null;
  uvSummary: UvPublicSummary | null;
  sublimationSummary: SublimationPublicSummary | null;
  largeFormatSummary: LfLineSummaryParts | null;
  sheetSummary: SheetLinePublicSummary | null;
  /** «Другое изделие»: the customer's own name, comment and pieces. */
  customItem?: CustomItemLineData | null;
  /** «Товар со склада»: the goods, their photo and pieces; nothing internal. */
  stockItem?: (ClientStockItemLineData & { photoKey: string | null }) | null;
  /** A line with photo magnets: every photo by size and finish (`magnet` false = on paper). */
  photoItems?: CabinetPhotoItem[];
  /** An exact layout size (`lineArtwork.ts`): what a replaced file must be. */
  artworkRule?: LineArtworkRule | null;
  /** A line of an order without a price that the studio has not priced yet: «Цену назначит студия». */
  pricePending?: boolean;
  /** «Другое изделие» / paper print with the studio's price: the line total (price per piece × pieces). Sell price only. */
  linePriceMdl?: number | null;
  /** «Другое изделие» without its own price on a priced order: «в сумме заказа». */
  inOrderTotal?: boolean;
};

export type CabinetOrderLineSource = {
  id: string;
  productType: string;
  mugProductSnapshot: unknown;
  notebookProductSnapshot: unknown;
  penProductSnapshot: unknown;
  largeFormatLineData: unknown;
  businessCardLineData: unknown;
  dtfLineData: unknown;
  uvLineData: unknown;
  sublimationLineData: unknown;
  /** Sublimation / UV stock item photo (`fillStockLinePhotoKeys`): a public catalog picture, safe for customers. */
  stockItemPhotoKey?: string | null;
  /** «Набор»: a ready set's zone line names the set's item, not a client item. */
  setData?: unknown;
  /** «Другое изделие» (`OrderLine.customItemData`) and the studio's price per piece. */
  customItemData?: unknown;
  /** «Товар со склада» (`OrderLine.stockItemData`). */
  stockItemData?: unknown;
  manualUnitPriceMdl?: number | null;
  /** Print record of a photo line. */
  shopLineData?: unknown;
};

/**
 * Customer-safe digest of a position: what it is, never what it cost the studio
 * nor on which sheets it is printed (the workshop's business).
 */
export function toCabinetOrderLineView(
  line: CabinetOrderLineSource,
  opts: {
    /** The order has a price (then no line says «Цену назначит студия»). */
    orderPriced?: boolean;
    /** Dealer price of this stored line (`dealerStoredLineTotalsMdl`); null = unpriced; undefined = not computed. */
    lineTotalMdl?: number | null;
    /** Copies on the line's files (the pieces a paper print line is billed for). */
    fileCopies?: number;
  } = {},
): CabinetOrderLineView {
  const custom = line.productType === CUSTOM_ITEM_PRODUCT_TYPE ? parseCustomItemLineData(line.customItemData) : null;
  const goods = isStockItemProductType(line.productType) ? clientStockItemLineData(line.stockItemData) : null;
  const unit = typeof line.manualUnitPriceMdl === "number" && line.manualUnitPriceMdl > 0 ? line.manualUnitPriceMdl : null;
  const pricePending = opts.orderPriced === false && opts.lineTotalMdl === null;
  const k = line.productType;
  const pieces = (custom ?? goods) ? (custom ?? goods)!.quantity : k === "paper_print" ? (opts.fileCopies ?? 0) : 0;
  const linePriceMdl = unit != null && pieces > 0 ? Math.round(unit * pieces * 100) / 100 : null;
  const artworkRule = lineArtworkRule(line);
  const photoItems = k === "paper_print" ? cabinetPhotoItems(line.shopLineData) : null;
  return {
    id: line.id,
    productType: k,
    ...(artworkRule ? { artworkRule } : {}),
    ...(photoItems ? { photoItems } : {}),
    mugProductSnapshot: k === "mug" ? toPublicProductSnapshot(line.mugProductSnapshot) : null,
    notebookProductSnapshot:
      k === "notebook" ? toPublicProductSnapshot(line.notebookProductSnapshot) : null,
    penProductSnapshot: k === "pen" ? toPublicProductSnapshot(line.penProductSnapshot) : null,
    dtfSummary: k === "dtf_apparel" ? toDtfPublicSummary(line.dtfLineData) : null,
    uvSummary:
      k === "uv_print"
        ? toUvPublicSummary(line.uvLineData, { setData: line.setData, photoKey: line.stockItemPhotoKey })
        : null,
    sublimationSummary:
      k === "sublimation_print"
        ? toSublimationPublicSummary(line.sublimationLineData, { photoKey: line.stockItemPhotoKey })
        : null,
    largeFormatSummary:
      k === "large_format_print" ? lfLineSummaryPartsFromRaw(line.largeFormatLineData) : null,
    sheetSummary:
      isSheetProductType(k)
        ? toSheetLinePublicSummary(line.businessCardLineData, {
            production: false,
          })
        : null,
    ...(goods ? { stockItem: { ...goods, photoKey: line.stockItemPhotoKey ?? null } } : {}),
    ...(k === CUSTOM_ITEM_PRODUCT_TYPE
      ? {
          customItem: custom,
          linePriceMdl,
          inOrderTotal: unit == null && opts.orderPriced === true,
        }
      : linePriceMdl != null
        ? { linePriceMdl }
        : {}),
    ...(pricePending ? { pricePending: true } : {}),
  };
}

/** Copies of one line's files, out of the order's files (a notebook's back cover prints the same pieces: not counted). */
export function lineFileCopies(
  files: readonly { orderLineId: string | null; copies: number; paperType?: string | null }[],
  lineId: string,
): number {
  return files.reduce((sum, f) => (f.orderLineId === lineId && !isNotebookBackFile(f) ? sum + f.copies : sum), 0);
}
