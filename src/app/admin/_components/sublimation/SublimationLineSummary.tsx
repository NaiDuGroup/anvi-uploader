"use client";

import type { TranslationDictionary } from "@/lib/i18n/types";
import { sublimationItemDisplayName } from "@/lib/sublimation/stockItems";
import {
  toSublimationPublicSummary,
  type SublimationPublicSummary,
} from "@/lib/sublimation/sublimationPublicSummary";
import { StockItemPlate } from "@/components/orders/OrderLineSummaries";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { cn } from "@/lib/utils";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** Order-list view of a sublimation line: blank (or the client's item with its print size) and quantity. */
export function SublimationLineSummary({
  dataRaw,
  photoKey,
  t,
  className,
}: {
  dataRaw: unknown;
  /** Stock blank's photo (`OrderLine.stockItemPhotoKey` from the server payload). */
  photoKey?: string | null;
  t: TranslationDictionary;
  className?: string;
}) {
  const data: SublimationPublicSummary | null = toSublimationPublicSummary(dataRaw, { production: true, photoKey });
  if (!data) return null;
  return <SublimationLineSummaryView data={data} t={t} className={className} />;
}

/** Renders whatever the summary carries (SKU and notes only on staff views). */
export function SublimationLineSummaryView({
  data,
  t,
  className,
}: {
  data: SublimationPublicSummary;
  t: TranslationDictionary;
  className?: string;
}) {
  const locale: string = useLanguageStore((s) => s.locale);
  const item = data.item;
  const colorDot = item?.colorHex ? (
    <span
      className="inline-block h-3 w-3 shrink-0 rounded-full border border-gray-300"
      style={{ backgroundColor: item.colorHex }}
      aria-hidden
    />
  ) : null;
  if (item) {
    // Stock blank: the same item plate as mugs (photo from the stock card, click = big view).
    return (
      <div className={cn("space-y-1 text-xs leading-snug text-gray-700", className)}>
        <StockItemPlate
          kind="sublimation"
          name={sublimationItemDisplayName(item, locale)}
          sku={data.sku ?? null}
          imageUrl={publicAssetUrlFromStorageKey(data.photoKey ?? null)}
          trailing={colorDot}
        />
        <p className="tabular-nums">
          {t.sublimation.editor.pieces(data.quantity)}
          {data.sides === 2 && <span className="ml-1 text-violet-700">· {t.sublimation.workshop.twoSided}</span>}
        </p>
      </div>
    );
  }
  return (
    <div className={cn("text-xs leading-snug text-gray-700", className)}>
      <p className="flex items-center gap-1.5 font-medium text-gray-900">
        {`${t.sublimation.workshop.clientItem}: ${data.clientItemDescription ?? "—"}`}
      </p>
      <p className="tabular-nums">
        {t.sublimation.editor.pieces(data.quantity)}
        {data.sides === 2 && <span className="ml-1 text-violet-700">· {t.sublimation.workshop.twoSided}</span>}
        {data.sizeLabel && <span className="ml-1 text-gray-500">· {data.sizeLabel}</span>}
      </p>
      {data.clientItemNotes && <p className="text-gray-500">{data.clientItemNotes}</p>}
    </div>
  );
}
