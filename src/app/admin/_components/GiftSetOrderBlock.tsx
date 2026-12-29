"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import { AlertTriangle, Check, Pencil, Tag, Trash2, X } from "lucide-react";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { parseGiftSetQuantity, type GiftSetCardPhoto } from "@/lib/giftSet/giftSetCards";
import { GIFT_SET_MAX_QUANTITY } from "@/lib/giftSet/giftSet";
import { GiftSetPhoto } from "@/app/admin/_components/GiftSetPickerModal";
import { LineMoreMenu, type LineMoreMenuItem } from "@/app/admin/_components/LineMoreMenu";
import { cn } from "@/lib/utils";

/**
 * A «Набор» in the order wizard's table as ONE block: header (photo, name,
 * number of sets, price, ⋯), its items as compact sub-rows, and one grey line
 * for the box / the ready set item. Each part is its own table row (the
 * table keeps its columns for the other lines); the cells span the table and
 * stay in view on a phone (sticky, as wide as the screen, like the card pack).
 */
const BLOCK_CELL = "sticky left-3 w-[calc(100cqw-1.5rem)]";
const BLOCK_BORDER = "border-fuchsia-200";

/** Header of the set block: everything about the whole set. */
export function GiftSetBlockHeader({
  photo,
  name,
  colour,
  quantity,
  onQuantity,
  unitPrice,
  totalPrice,
  manualPrice,
  allowManualPrice,
  onManualPrice,
  onChangeSet,
  onRemoveSet,
  notes,
  warning,
  blocker,
  t,
}: {
  photo: GiftSetCardPhoto;
  name: string;
  /** Ready set: the colour picked («чёрный»). */
  colour?: string | null;
  quantity: number;
  /** A valid new number of sets (1…9999). */
  onQuantity: (n: number) => void;
  /** «449 MDL» (one set) / «4 490 MDL» (all sets); null = no price to show. */
  unitPrice: string | null;
  totalPrice: string | null;
  /** «Своя цена за набор» on the set (staff), else null. */
  manualPrice: number | null;
  /** Staff only (never dealers): «Своя цена за набор» in the ⋯ menu. */
  allowManualPrice: boolean;
  onManualPrice: (price: number | null) => void;
  onChangeSet: () => void;
  onRemoveSet: () => void;
  /** Small grey notes under the title (kept old price, no box…). */
  notes?: readonly string[];
  /** «Закупка»: items / boxes short for this number of sets (staff). */
  warning?: string | null;
  /** Why the set cannot be ordered (its colour is «Нет в наличии»); shown instead of the warning. */
  blocker?: string | null;
  t: TranslationDictionary;
}) {
  const g = t.giftSet;
  const c = g.cards;
  const [qtyStr, setQtyStr] = useState<string>(String(quantity));
  const [editingPrice, setEditingPrice] = useState<boolean>(false);
  const [priceStr, setPriceStr] = useState<string>(manualPrice != null ? String(manualPrice) : "");
  // The number changed elsewhere («Изменить набор»): the field follows (adjusted while rendering, no effect).
  const [shownQuantity, setShownQuantity] = useState<number>(quantity);
  if (shownQuantity !== quantity) {
    setShownQuantity(quantity);
    if (parseGiftSetQuantity(qtyStr) !== quantity) setQtyStr(String(quantity));
  }

  const menu: LineMoreMenuItem[] = [
    ...(allowManualPrice
      ? [
          {
            key: "price",
            label: c.manualPriceAction,
            icon: Tag,
            testId: "gift-set-manual-price",
            onSelect: () => {
              setPriceStr(manualPrice != null ? String(manualPrice) : "");
              setEditingPrice(true);
            },
          },
        ]
      : []),
    { key: "change", label: g.change, icon: Pencil, testId: "gift-set-change", onSelect: onChangeSet },
    { key: "remove", label: g.remove, icon: Trash2, testId: "gift-set-remove", onSelect: onRemoveSet },
  ];

  const savePrice = (): void => {
    const n = Number(priceStr.trim().replace(",", "."));
    onManualPrice(priceStr.trim() && Number.isFinite(n) && n > 0 ? n : null);
    setEditingPrice(false);
  };

  return (
    <tr data-testid="gift-set-group-header">
      <td colSpan={6} className="px-3 pt-3">
        <div className={cn(BLOCK_CELL, "rounded-t-xl border border-b-0 bg-fuchsia-50/70 px-3 py-2.5", BLOCK_BORDER)}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="flex min-w-0 flex-1 basis-64 items-center gap-3">
              <GiftSetPhoto photo={photo} alt={c.photoAlt(name)} className="h-14 w-14 shrink-0 rounded-lg border border-fuchsia-100" />
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold leading-snug text-gray-900" data-testid="gift-set-title">
                  {c.blockTitle(name)}
                  {colour ? <span className="font-normal text-gray-600"> · {colour}</span> : null}
                </span>
                {notes && notes.length > 0 ? (
                  <span className="block text-[11px] leading-snug text-gray-500">{notes.join(" · ")}</span>
                ) : null}
              </span>
            </span>
            <label className="flex items-center gap-1.5 text-xs text-gray-600" title={c.setsTitle}>
              <input
                inputMode="numeric"
                autoComplete="off"
                maxLength={String(GIFT_SET_MAX_QUANTITY).length}
                aria-label={c.setsTitle}
                data-testid="gift-set-block-quantity"
                className={cn(
                  "w-16 rounded-md border bg-white px-2 py-1 text-center text-sm font-medium tabular-nums text-gray-900",
                  parseGiftSetQuantity(qtyStr) == null ? "border-red-300" : "border-gray-300",
                )}
                value={qtyStr}
                onChange={(e) => {
                  const v = e.target.value.replace(/\D/g, "");
                  setQtyStr(v);
                  const n = parseGiftSetQuantity(v);
                  if (n != null && n !== quantity) onQuantity(n);
                }}
                onBlur={() => {
                  if (parseGiftSetQuantity(qtyStr) == null) setQtyStr(String(quantity));
                }}
              />
              {c.setsLabel}
            </label>
            <span className="flex flex-col items-end text-right tabular-nums leading-tight" data-testid="gift-set-block-price">
              {unitPrice ? (
                <span className="text-[11px] text-gray-500">
                  {c.priceOf(unitPrice, quantity)}
                  {manualPrice != null ? (
                    <span className="ml-1 rounded bg-amber-100 px-1 py-px text-[10px] font-medium text-amber-800">{c.manualBadge}</span>
                  ) : null}
                </span>
              ) : null}
              {totalPrice ? <span className="text-[15px] font-semibold text-gray-900">{totalPrice}</span> : null}
            </span>
            <LineMoreMenu items={menu} label={c.moreActions} testId="gift-set-menu" size="sm" />
          </div>
          {editingPrice && allowManualPrice ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-700" data-testid="gift-set-manual-price-editor">
              <span>{g.manualPrice}:</span>
              <input
                inputMode="decimal"
                autoFocus
                placeholder={g.manualPriceHint}
                className="h-8 w-28 rounded-md border border-gray-300 bg-white px-2 text-sm tabular-nums"
                value={priceStr}
                onChange={(e) => setPriceStr(e.target.value.replace(/[^\d.,]/g, ""))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    savePrice();
                  } else if (e.key === "Escape") setEditingPrice(false);
                }}
                data-testid="gift-set-manual-price-input"
              />
              <span>{t.admin.currency}</span>
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md bg-gold px-2 py-1 font-medium text-white hover:bg-gold/90"
                onClick={savePrice}
              >
                <Check className="h-3.5 w-3.5" aria-hidden />
                {c.manualPriceSave}
              </button>
              {manualPrice != null ? (
                <button
                  type="button"
                  className="rounded-md border border-gray-300 bg-white px-2 py-1 text-gray-700 hover:bg-gray-50"
                  onClick={() => {
                    onManualPrice(null);
                    setEditingPrice(false);
                  }}
                >
                  {c.manualPriceReset}
                </button>
              ) : null}
              <button
                type="button"
                aria-label={g.cancel}
                className="rounded-md p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                onClick={() => setEditingPrice(false)}
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>
          ) : null}
          {blocker ? (
            <p className="mt-2 flex items-start gap-1.5 rounded-md bg-red-50 px-2 py-1.5 text-xs font-medium text-red-700" role="alert" data-testid="gift-set-sold-out">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {blocker}
            </p>
          ) : warning ? (
            <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-800" data-testid="gift-set-short">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              {warning}
            </p>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

/** One item of the set inside its block: item, file, its share of the price. */
export function GiftSetBlockItemRow({
  item,
  file,
  price,
  onRemove,
  removeLabel,
  testId,
  groupId,
}: {
  item: ReactNode;
  file: ReactNode;
  price: ReactNode;
  onRemove: () => void;
  removeLabel: string;
  testId?: string;
  groupId: string;
}) {
  return (
    <tr data-testid={testId ?? "gift-set-row"} data-gift-set-group={groupId}>
      <td colSpan={6} className="px-3 py-0">
        <div className={cn(BLOCK_CELL, "@container border-x border-t border-t-fuchsia-100 bg-white", BLOCK_BORDER)}>
          {/* Narrow (phone): item + remove, then the price on its own line, then the file; wide: one row. */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 px-3 py-2.5 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_8.5rem_auto] @3xl:gap-y-2">
            <div className="col-start-1 row-start-1 min-w-0">{item}</div>
            <div className="col-span-2 row-start-2 min-w-0 tabular-nums @max-3xl:[&_span]:mr-2 @max-3xl:[&_span]:inline @3xl:col-span-1 @3xl:col-start-3 @3xl:row-start-1 @3xl:text-right">
              {price}
            </div>
            <div className="col-span-2 row-start-3 min-w-0 @3xl:col-span-1 @3xl:col-start-2 @3xl:row-start-1">{file}</div>
            <div className="col-start-2 row-start-1 @3xl:col-start-4">
              <button
                type="button"
                aria-label={removeLabel}
                title={removeLabel}
                className="-mr-1 rounded-md p-1 text-gray-300 hover:bg-red-50 hover:text-red-600"
                onClick={onRemove}
              >
                <Trash2 className="h-4 w-4" aria-hidden />
              </button>
            </div>
          </div>
        </div>
      </td>
    </tr>
  );
}

/** Last line of the set block: the box (A/B) / the ready set item (C), no file, written off by itself. */
export function GiftSetBlockFooter({
  icon,
  text,
  stock,
  short,
  testId = "gift-set-box-line",
}: {
  icon: ReactNode;
  text: string;
  /** «на складе 12» (staff), else null. */
  stock?: string | null;
  /** «Закупка» on the line (staff): fewer units than sets. */
  short?: string | null;
  testId?: string;
}) {
  return (
    <tr data-testid={testId}>
      <td colSpan={6} className="px-3 pb-3 pt-0">
        <div
          className={cn(
            BLOCK_CELL,
            "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-b-xl border bg-gray-50 px-3 py-1.5 text-xs text-gray-600",
            BLOCK_BORDER,
          )}
        >
          {icon}
          <span>{text}</span>
          {stock ? <span className={cn(short ? "text-red-600" : "text-gray-400")}>· {stock}</span> : null}
          {short ? <span className="font-medium text-red-600">· {short}</span> : null}
        </div>
      </td>
    </tr>
  );
}
