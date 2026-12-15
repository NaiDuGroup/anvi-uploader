import { getDictionary, LOCALES, type Locale, type TranslationDictionary } from "@/lib/i18n";
import { lineTypeKey, lineTypeLabel } from "@/lib/productTypeIcons";
import { parseSublimationLineData } from "@/lib/sublimation/parseSublimationLineData";
import { sublimationItemDisplayName } from "@/lib/sublimation/stockItems";
import { isFlatSheetCategory } from "@/lib/sublimation/flatSheet";

/** What the goods line of an invoice says after «Заказ № 9049 — », in each document language. */
export type OrderProductLabels = Record<Locale, string>;

export interface InvoiceLabelLine {
  productType: string;
  uvLineData?: unknown;
  setData?: unknown;
  sublimationLineData?: unknown;
}

/** Wording invoices already use for these types. */
const INVOICE_TYPE_LABELS: Record<string, OrderProductLabels> = {
  paper_print: { ro: "Imprimare hârtie", ru: "Печать на бумаге", en: "Paper print" },
  mug: { ro: "Cană personalizată", ru: "Печать на кружке", en: "Custom mug" },
  notebook: { ro: "Caiet personalizat", ru: "Печать на блокноте", en: "Custom notebook" },
};

const MAX_LABELS = 4;

function lineLabel(line: InvoiceLabelLine, locale: Locale, t: TranslationDictionary): string | null {
  const own = INVOICE_TYPE_LABELS[line.productType];
  if (own) return own[locale];
  // A pillow or a puzzle is goods, not a print job: named by its item.
  const item = line.productType === "sublimation_print" ? parseSublimationLineData(line.sublimationLineData)?.item : null;
  if (item && isFlatSheetCategory(item.categoryCode)) return sublimationItemDisplayName(item, locale);
  const key = lineTypeKey(line.productType, line.uvLineData, line.setData);
  return key ? lineTypeLabel(key, t) : null;
}

/** Products of an order in plain words; a raw type code («sublimation_print») never shows. Pure. */
export function orderProductLabels(orderType: string, lines: readonly InvoiceLabelLine[]): OrderProductLabels {
  const of = (locale: Locale): string => {
    const t = getDictionary(locale);
    // A set's box is packaging, unless it is all there is.
    const goods = lines.filter((l) => l.productType !== "set_box");
    const list = goods.length ? goods : lines.length ? lines : [{ productType: orderType }];
    const labels = [...new Set(list.flatMap((l) => lineLabel(l, locale, t) ?? []))];
    if (labels.length === 0) return t.invoices.orderGoods;
    return labels.slice(0, MAX_LABELS).join(", ") + (labels.length > MAX_LABELS ? "…" : "");
  };
  return Object.fromEntries(LOCALES.map((l) => [l, of(l)])) as OrderProductLabels;
}
