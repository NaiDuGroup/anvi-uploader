"use client";

import { StockItemPlate } from "@/components/orders/OrderLineSummaries";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { publicStockItemLineData, stockItemDisplayName, type ClientStockItemLineData } from "@/lib/stockItem/stockItem";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** «Товар со склада» line in the staff order views: item plate, pieces, comment. */
export function StockItemLineSummary({
  dataRaw,
  photoKey,
  t,
  className,
}: {
  dataRaw: unknown;
  /** `OrderLine.stockItemPhotoKey` from the server payload. */
  photoKey?: string | null;
  t: TranslationDictionary;
  className?: string;
}) {
  const data = publicStockItemLineData(dataRaw);
  return data ? <StockItemLineSummaryView data={data} photoKey={photoKey} t={t} className={className} /> : null;
}

/** Renders whatever the data carries (no SKU or comment on customer views). */
export function StockItemLineSummaryView({
  data,
  photoKey,
  t,
  className,
}: {
  data: ClientStockItemLineData & { sku?: string; comment?: string };
  photoKey?: string | null;
  t: TranslationDictionary;
  className?: string;
}) {
  const locale = useLanguageStore((s) => s.locale);
  return (
    <div data-testid="stock-item-line-summary" className={cn("space-y-1 text-xs leading-snug text-gray-700", className)}>
      <StockItemPlate
        kind="stock_item"
        name={stockItemDisplayName(data, locale)}
        sku={data.sku || null}
        imageUrl={publicAssetUrlFromStorageKey(photoKey ?? null)}
      />
      <p className="tabular-nums">{t.pricePending.pieces(data.quantity)}</p>
      {data.comment ? <p className="whitespace-pre-line text-gray-600">{data.comment}</p> : null}
    </div>
  );
}
