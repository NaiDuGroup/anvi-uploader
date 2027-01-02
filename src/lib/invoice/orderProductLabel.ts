import { getDictionary, LOCALES, type Locale, type TranslationDictionary } from "@/lib/i18n";
import { lineTypeKey, lineTypeLabel } from "@/lib/productTypeIcons";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import { sublimationItemDisplayName } from "@/lib/sublimation/stockItems";
import { isStockItemProductType, parseStockItemLineData, stockItemDisplayName } from "@/lib/stockItem/stockItem";
import { isFlatSheetCategory } from "@/lib/sublimation/flatSheet";
import { isShopPrintQuote, photoLineKind } from "@/lib/storefront/printPrices";

/** What the goods line of an invoice says after «Заказ № 9049 — », in each document language. */
export type OrderProductLabels = Record<Locale, string>;

export interface InvoiceLabelLine {
  productType: string;
  uvLineData?: unknown;
  setData?: unknown;
  sublimationLineData?: unknown;
  stockItemData?: unknown;
  /** Print record of a photo line: says which photos are magnets. */
  shopLineData?: unknown;
}

/** Wording invoices already use for these types. */
const INVOICE_TYPE_LABELS: Record<string, OrderProductLabels> = {
  paper_print: { ro: "Imprimare hârtie", ru: "Печать на бумаге", en: "Paper print" },
  mug: { ro: "Cană personalizată", ru: "Печать на кружке", en: "Custom mug" },
  notebook: { ro: "Caiet personalizat", ru: "Печать на блокноте", en: "Custom notebook" },
};

const MAGNET_LABELS: OrderProductLabels = { ro: "Magnet foto", ru: "Фотомагнит", en: "Photo magnet" };

const MAX_LABELS = 4;

/** Photos on paper, photo magnets, or a line with both. */
function paperLineLabels(line: InvoiceLabelLine, locale: Locale): string[] {
  const paper: string = INVOICE_TYPE_LABELS.paper_print![locale];
  const d = line.shopLineData as { kind?: unknown; quote?: unknown } | null | undefined;
  if (d?.kind !== "print" || !isShopPrintQuote(d.quote)) return [paper];
  const kind = photoLineKind(d.quote);
  return kind === "photo" ? [paper] : kind === "magnet" ? [MAGNET_LABELS[locale]] : [paper, MAGNET_LABELS[locale]];
}

function lineLabels(line: InvoiceLabelLine, locale: Locale, t: TranslationDictionary): string[] {
  if (line.productType === "paper_print") return paperLineLabels(line, locale);
  const own = INVOICE_TYPE_LABELS[line.productType];
  if (own) return [own[locale]];
  // A pillow or a puzzle is goods, not a print job: named by its item.
  const item = line.productType === "sublimation_print" ? parseSublimationLineData(line.sublimationLineData)?.item : null;
  if (item && isFlatSheetCategory(item.categoryCode)) return [sublimationItemDisplayName(item, locale)];
  const goods = isStockItemProductType(line.productType) ? parseStockItemLineData(line.stockItemData) : null;
  if (goods) return [stockItemDisplayName(goods, locale)];
  const key = lineTypeKey(line.productType, line.uvLineData, line.setData);
  return key ? [lineTypeLabel(key, t)] : [];
}

/** Products of an order in plain words; a raw type code («sublimation_print») never shows. Pure. */
export function orderProductLabels(orderType: string, lines: readonly InvoiceLabelLine[]): OrderProductLabels {
  const of = (locale: Locale): string => {
    const t = getDictionary(locale);
    // A set's box is packaging, unless it is all there is.
    const goods = lines.filter((l) => l.productType !== "set_box");
    const list = goods.length ? goods : lines.length ? lines : [{ productType: orderType }];
    const labels = [...new Set(list.flatMap((l) => lineLabels(l, locale, t)))];
    if (labels.length === 0) return t.invoices.orderGoods;
    return labels.slice(0, MAX_LABELS).join(", ") + (labels.length > MAX_LABELS ? "…" : "");
  };
  return Object.fromEntries(LOCALES.map((l) => [l, of(l)])) as OrderProductLabels;
}
