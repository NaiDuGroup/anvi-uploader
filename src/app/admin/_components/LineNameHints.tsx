"use client";

import { FileText, Hash, Lightbulb } from "lucide-react";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { NamedPaperFormat } from "@/lib/orderTypeHint/nameQuantity";
import type { TypeHint, TypeHintTarget } from "@/lib/orderTypeHint/orderTypeHint";
import { PRODUCT_TYPE_ICONS, lineTypeLabel } from "@/lib/productTypeIcons";
import { cn } from "@/lib/utils";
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

const ROW = "flex flex-wrap items-center gap-x-3 gap-y-1.5";
const TEXT = "flex min-w-0 items-start gap-2";
const ICON = "mt-0.5 h-4 w-4 shrink-0 text-amber-600";
const BUTTON = "h-8 px-3 text-xs";
const LINK = "py-1 text-xs text-amber-900 underline-offset-2 hover:underline";

/**
 * One block under a wizard row with everything its file name says against the
 * row: «В имени файла 48 шт, в заказе 1» (must be answered), «Похоже на
 * «Визитки»» and «В имени A3, выбран A4» (hints only). Never changes a row by itself.
 */
export function LineNameHints({
  id,
  t,
  quantity,
  highlighted,
  onSetQuantity,
  typeHints,
  onSwitchType,
  onDismissType,
  paper,
  onSetPaper,
  onKeepPaper,
}: {
  id: string;
  t: TranslationDictionary;
  quantity: { named: number; blank: boolean; kind: "ask" | "soft" | "sizes" } | null;
  /** The blocked «Далее» points at this row. */
  highlighted: boolean;
  onSetQuantity: (quantity: number) => void;
  typeHints: readonly TypeHint[];
  onSwitchType: (target: TypeHintTarget) => void;
  onDismissType: () => void;
  paper: { named: NamedPaperFormat; selected: string } | null;
  onSetPaper: (format: NamedPaperFormat) => void;
  onKeepPaper: () => void;
}) {
  const nh = t.admin.newOrderPage.nameHint;
  const asks = quantity?.kind === "ask";
  return (
    <div
      id={id}
      data-testid="line-name-hints"
      className={cn(
        "sticky left-3 w-fit max-w-[calc(100cqw-1.5rem)] space-y-2 rounded-lg border px-3 py-2 text-sm text-amber-950",
        asks ? "border-amber-400 bg-amber-50" : "border-amber-200 bg-amber-50/70",
        highlighted && "ring-2 ring-amber-500",
      )}
    >
      {quantity ? (
        <div className={ROW} data-testid={`name-quantity-${quantity.kind}`}>
          <span className={cn(TEXT, asks && "font-semibold")}>
            <Hash className={ICON} aria-hidden />
            {quantity.kind === "sizes" ? nh.quantityBySize(quantity.named) : nh.quantity(quantity.named, quantity.blank)}
          </span>
          {quantity.kind !== "sizes" ? (
            <span className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant={asks ? "default" : "outline"}
                className={BUTTON}
                onClick={() => onSetQuantity(quantity.named)}
              >
                {nh.setQuantity(quantity.named)}
              </Button>
              <Button type="button" variant="outline" className={BUTTON} onClick={() => onSetQuantity(1)}>
                {nh.keepOne}
              </Button>
            </span>
          ) : null}
        </div>
      ) : null}
      <TypeHintRow hints={typeHints} t={t} primary={!asks} onSwitch={onSwitchType} onDismiss={onDismissType} />
      {paper ? (
        <div className={ROW} data-testid="name-paper-hint">
          <span className={TEXT}>
            <FileText className={ICON} aria-hidden />
            {nh.paper(paper.named, paper.selected)}
          </span>
          <Button type="button" variant="outline" className={BUTTON} onClick={() => onSetPaper(paper.named)}>
            {nh.setPaper(paper.named)}
          </Button>
          <button type="button" className={LINK} onClick={onKeepPaper}>
            {nh.keepPaper(paper.selected)}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** «Подсказка типа» of a «Печать на бумаге» row: the order comment / file name names another product. */
function TypeHintRow({
  hints,
  t,
  primary,
  onSwitch,
  onDismiss,
}: {
  hints: readonly TypeHint[];
  t: TranslationDictionary;
  /** No question above it: the switch is the main button of the block. */
  primary: boolean;
  onSwitch: (target: TypeHintTarget) => void;
  onDismiss: () => void;
}) {
  const first = hints[0];
  if (!first) return null;
  const th = t.admin.newOrderPage.typeHint;
  const second = hints[1] && hints[1].target !== "set" ? hints[1] : null;
  const isSet = first.target === "set";
  const wording: [text: string, button: string] = first.calendar
    ? [th.calendarHint, th.makeCalendar]
    : isSet
      ? [th.setHint, th.makeSet]
      : [th.looksLike(hintLabel(first.target, t)), typeHintPicksItem(first.target) ? th.pickItem : th.switchTo];
  const Icon = PRODUCT_TYPE_ICONS[hintIconKey(first.target)];
  return (
    <div className={ROW} data-testid="line-type-hint">
      <span className={TEXT}>
        <Lightbulb className={ICON} aria-hidden />
        {wording[0]}
      </span>
      <Button
        type="button"
        variant={primary ? "default" : "outline"}
        className={BUTTON}
        onClick={() => onSwitch(first.target)}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden />
        {wording[1]}
      </Button>
      <button type="button" className={LINK} onClick={onDismiss}>
        {th.dismiss}
      </button>
      {second ? (
        <span className="text-xs text-amber-900/80">
          {th.also}{" "}
          <button
            type="button"
            className="font-medium underline-offset-2 hover:underline"
            onClick={() => onSwitch(second.target)}
          >
            {hintLabel(second.target, t)}
          </button>
        </span>
      ) : null}
    </div>
  );
}
