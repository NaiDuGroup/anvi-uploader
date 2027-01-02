"use client";

import { Package } from "lucide-react";
import { StockItemThumb } from "@/app/admin/_components/uv/StockItemPickerModal";
import { Button } from "@/components/ui/button";
import { CUSTOM_ITEM_COMMENT_MAX } from "@/lib/customItem";
import type { Locale, TranslationDictionary } from "@/lib/i18n/types";
import type { StockGoodsJson } from "@/lib/stockItem/stockItemCatalog";
import { stockItemDisplayName } from "@/lib/stockItem/stockItem";
import { cn } from "@/lib/utils";
import type { StockGoodsDraft } from "./stockGoodsRow";

/** «Товар со склада» row: the goods with their photo, what is left, the comment. Dealers only see it. */
export function StockGoodsRowFields({
  value,
  item,
  left,
  quantity,
  readOnly,
  onOpenPicker,
  onComment,
  t,
  locale,
}: {
  value: StockGoodsDraft;
  /** The goods as the stock card has them now; absent = archived, or a dealer's form. */
  item: StockGoodsJson | undefined;
  /** Pieces left for this row; null = not shown. */
  left: number | null;
  quantity: number;
  readOnly: boolean;
  onOpenPicker: () => void;
  onComment: (comment: string) => void;
  t: TranslationDictionary;
  locale: Locale;
}) {
  const stored = value.stored?.variantId === value.variantId ? value.stored.data : null;
  const name = item
    ? stockItemDisplayName({ names: item.itemNames, variantLabel: item.variantLabel }, locale)
    : stored
      ? stockItemDisplayName(stored, locale)
      : "—";
  const sku = item?.sku ?? stored?.sku ?? null;
  const short = left == null ? 0 : Math.max(0, quantity - left);
  return (
    <div data-testid="stock-goods-fields" className="flex min-w-0 flex-col gap-1.5">
      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-gray-200 bg-white px-2 py-1.5">
        {item ? (
          <StockItemThumb item={item} className="h-11 w-11 rounded-md border border-gray-200" />
        ) : (
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-gray-100 text-gray-400">
            <Package className="h-5 w-5" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p data-testid="stock-goods-name" className="break-words text-[13px] font-medium leading-snug text-gray-900">
            {name}
          </p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] leading-tight text-gray-500">
            {sku && !readOnly ? <span className="font-mono">{sku}</span> : null}
            {left != null ? (
              <span data-testid="stock-goods-left" className={cn("tabular-nums", short > 0 && "font-medium text-amber-700")}>
                {short > 0 ? t.uv.editor.shortage(short) : t.uv.editor.inStock(left)}
              </span>
            ) : null}
            {readOnly ? null : (
              <Button type="button" variant="outline" size="sm" className="ml-auto h-7 shrink-0 px-2 text-xs" onClick={onOpenPicker}>
                {t.stockGoods.change}
              </Button>
            )}
          </div>
        </div>
      </div>
      {readOnly ? (
        <p className="text-[11px] leading-tight text-gray-500">{t.stockGoods.dealerReadOnly}</p>
      ) : (
        <>
          <input
            type="text"
            data-testid="stock-goods-comment"
            maxLength={CUSTOM_ITEM_COMMENT_MAX}
            aria-label={t.pricePending.commentLabel}
            placeholder={`${t.pricePending.commentLabel}: ${t.stockGoods.commentPlaceholder}`}
            className="w-full min-w-0 rounded-md border border-gray-300 px-2 py-1 text-xs text-gray-900 placeholder:text-gray-400"
            value={value.comment}
            onChange={(e) => onComment(e.target.value)}
          />
          {short > 0 ? <p className="text-[11px] leading-tight text-amber-700">{t.giftSet.shortWarning}</p> : null}
        </>
      )}
    </div>
  );
}
