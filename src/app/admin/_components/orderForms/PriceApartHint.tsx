"use client";

import type { TranslationDictionary } from "@/lib/i18n/types";
import { formatAmountMdl, parseAmountMdl } from "@/lib/money";
import { priceIsTyped } from "@/app/admin/(protected)/orders/new/editPriceFill";

/**
 * Quiet line at the order price when the lines add up to another amount: a
 * price typed for one item stays when five more are added, and nobody would
 * see it. The button puts the line sum in. Both amounts are goods (without the
 * urgency fee, delivery and promo).
 */
export function PriceApartHint({
  value,
  lineSumMdl,
  onUse,
  t,
}: {
  value: { priceStr: string; autoPriceStr?: string };
  lineSumMdl: number;
  onUse: () => void;
  t: TranslationDictionary;
}) {
  const sum = formatAmountMdl(lineSumMdl, t.admin.currency);
  const text =
    parseAmountMdl(value.priceStr) === null
      ? t.orderEdit.priceEmpty(sum)
      : priceIsTyped(value)
        ? t.orderEdit.priceByHand(sum)
        : t.orderEdit.priceApart(sum);
  return (
    <p data-testid="price-apart-hint" className="mt-1 text-xs font-normal text-gray-600">
      {text}{" "}
      <button
        type="button"
        data-testid="price-use-line-sum"
        className="font-medium text-gray-900 underline underline-offset-2 hover:no-underline"
        onClick={onUse}
      >
        {t.orderEdit.useLineSum(sum)}
      </button>
    </p>
  );
}
