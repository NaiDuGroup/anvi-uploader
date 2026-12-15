"use client";

import type { ShopLang } from "@/lib/storefront/i18n";
import { psT } from "@/lib/storefront/printShop/text";

/**
 * «Pentru același preț — 52 buc. în loc de 50 (foaia se tipărește întreagă)»
 * with a one-click switch to the larger run (`psWholeSheetOffer`): the
 * product page and the cart line.
 */
export function WholeSheetOffer({
  lang,
  quantity,
  more,
  onTake,
  compact = false,
}: {
  lang: ShopLang;
  quantity: number;
  more: number;
  onTake: () => void;
  compact?: boolean;
}) {
  const t = psT(lang);
  return (
    <div
      role="status"
      data-whole-sheet-offer={more}
      className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg bg-(--ok-soft) ${compact ? "px-3 py-2" : "px-4 py-2.5"} text-sm font-semibold text-(--ok)`}
    >
      <span>{t("wholeSheetOffer", { more, n: quantity })}</span>
      <button
        type="button"
        onClick={onTake}
        className="inline-flex min-h-9 items-center rounded-lg border-[1.5px] border-current bg-white px-3 font-bold"
      >
        {t("wholeSheetTake", { more })}
      </button>
    </div>
  );
}
