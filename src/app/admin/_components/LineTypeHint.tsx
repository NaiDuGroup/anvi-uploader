"use client";

import { Lightbulb } from "lucide-react";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { TypeHint, TypeHintTarget } from "@/lib/orderTypeHint/orderTypeHint";
import { PRODUCT_TYPE_ICONS, lineTypeLabel } from "@/lib/productTypeIcons";
import { Button } from "@/components/ui/button";

/** Mug / notebook / pen / thermos are stock items: switching opens the item picker; «set» opens the «Набор» dialog. */
export function typeHintPicksItem(target: TypeHintTarget): boolean {
  return target === "mug" || target === "notebook" || target === "pen" || target === "thermos";
}

function hintLabel(target: TypeHintTarget, t: TranslationDictionary): string {
  if (target === "set") return t.admin.newOrderPage.typeHint.set;
  return target === "thermos" ? t.admin.newOrderPage.typeHint.thermos : lineTypeLabel(target, t);
}

/** A thermos is a stock item printed on UV: it has the UV icon. */
function hintIconKey(target: TypeHintTarget): keyof typeof PRODUCT_TYPE_ICONS {
  return target === "set" ? "gift_set" : target === "thermos" ? "uv_print" : target;
}

/**
 * «Подсказка типа» under the product menu of a «Печать на бумаге» row: the
 * order comment / file name names another product. Never switches by itself.
 */
export function LineTypeHint({
  hints,
  t,
  onSwitch,
  onDismiss,
}: {
  hints: readonly TypeHint[];
  t: TranslationDictionary;
  onSwitch: (target: TypeHintTarget) => void;
  onDismiss: () => void;
}) {
  const first = hints[0];
  if (!first) return null;
  const th = t.admin.newOrderPage.typeHint;
  const second = hints[1] && hints[1].target !== "set" ? hints[1] : null;
  const Icon = PRODUCT_TYPE_ICONS[hintIconKey(first.target)];
  const SecondIcon = second ? PRODUCT_TYPE_ICONS[hintIconKey(second.target)] : null;
  const isSet = first.target === "set";
  return (
    <div
      className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-1.5 text-xs text-amber-900"
      role="status"
      data-testid="line-type-hint"
    >
      <div className="flex items-start gap-1.5">
        <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden />
        <span className="min-w-0">
          {isSet ? (
            th.setHint
          ) : (
            <>
              <Icon className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />
              {th.looksLike(hintLabel(first.target, t))}
            </>
          )}
        </span>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 pl-5">
        <Button
          size="sm"
          type="button"
          className="h-7 px-2 text-xs"
          onClick={() => onSwitch(first.target)}
        >
          {isSet ? <Icon className="h-3 w-3" aria-hidden /> : null}
          {isSet ? th.makeSet : typeHintPicksItem(first.target) ? th.pickItem : th.switchTo}
        </Button>
        <button type="button" className="text-amber-800 underline-offset-2 hover:underline" onClick={onDismiss}>
          {th.dismiss}
        </button>
        {second && (
          <span className="text-amber-800/80">
            {th.also}{" "}
            <button
              type="button"
              className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
              onClick={() => onSwitch(second.target)}
            >
              {SecondIcon && <SecondIcon className="h-3 w-3" aria-hidden />}
              {hintLabel(second.target, t)}
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
