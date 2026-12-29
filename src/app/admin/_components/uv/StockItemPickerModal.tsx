"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Hand, Maximize2, Package, Search, X } from "lucide-react";
import { localizedDtfName } from "@/lib/dtf/stockGarments";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { UvStockItemJson } from "@/lib/uv/dto";
import { cn } from "@/lib/utils";
import { lockBodyScroll } from "@/hooks/useBodyScrollLock";
import type { NotebookPaperKind } from "@/lib/notebook/notebookPaperKind";
import { NOTEBOOKS_CATEGORY_CODE } from "@/lib/notebook/notebookVariant";
import { StockItemViewDialog } from "./StockItemViewDialog";
import { filterByPaperKind, pickerPaperChips, type PickerPaperChip } from "./stockPickerPaperFilter";
import {
  isNewArrival,
  parseStockPickerSortMode,
  sortPickerItems,
  STOCK_PICKER_SORT_MODES,
  STOCK_PICKER_SORT_STORAGE_KEY,
  type StockPickerSortMode,
} from "./stockPickerSort";

function readSavedSortMode(): StockPickerSortMode {
  try {
    return parseStockPickerSortMode(window.localStorage.getItem(STOCK_PICKER_SORT_STORAGE_KEY));
  } catch {
    return "newest";
  }
}

function formatNumber(value: number, locale: string): string {
  return value.toLocaleString(locale, { maximumFractionDigits: 2 });
}

/**
 * What the picker shows of a stock item: UV / sublimation variants fit as they
 * are; DTF garments (item × colour) are mapped to it. `methodLabel` marks how
 * the item is printed («UV-печать», «Сублимация», «DTF-печать»).
 */
export type StockPickerItem = Pick<
  UvStockItemJson,
  | "id"
  | "categoryCode"
  | "categoryNames"
  | "itemNames"
  | "variantLabel"
  | "colorHex"
  | "imageUrl"
  | "sku"
  | "stockQuantity"
  | "priceTiers"
  | "printArea"
  | "paperKind"
  | "firstReceivedAt"
> & {
  /** Dealer price per piece; dealers pay it when it is below the retail tier. */
  dealerPriceMdl?: number | null;
  /** Assembled item (pillow): a dealer without a dealer price gets no price here, the studio sets it. */
  component?: unknown;
  /** Same without a component (puzzles): never the retail price for a dealer. */
  dealerPriceRequired?: boolean;
  /** Garments: the 1-piece price of each size (card shows a range). */
  sizePricesMdl?: number[];
  /**
   * Garments: what a dealer pays for each size — the fixed dealer price, else
   * the 1-piece price (same rule as the DTF line). Absent = `sizePricesMdl`.
   */
  sizeDealerPricesMdl?: number[];
  /** Print already in the item price (a logo on caps / socks); the card says so. */
  includedPrint?: { widthCm: number; heightCm: number } | null;
  /** The print is not in the dealer price (soft toys). */
  includedPrintRetailOnly?: true;
  methodLabel?: string;
  /** Replaces the print-size line (e.g. the sizes of a garment). */
  note?: string;
  /** `StockItem.id`: the product view loads its photos and groups its colours by it. */
  itemId?: string;
  /** `StockItem.sku` when `sku` is not one (garments show their sizes there). */
  itemSku?: string;
  /** Photos of the item when more than one (card: «5 фото»). */
  photoCount?: number;
};

export type StockPickerCustomerType = "retail" | "dealer";

/** Price shown on a picker card: one piece (a range for garment sizes) plus the best run-size step. */
export interface StockPickerPrice {
  minMdl: number;
  maxMdl: number;
  /** Cheapest run-size step when it beats the 1-piece price. */
  bulk: { minQty: number; priceMdl: number } | null;
}

/**
 * Price of a stock item for the order's price type. Dealers pay the dealer
 * price when it is below the tier price (same rule as the UV / sublimation lines);
 * garments use their per-size dealer prices (DTF: the fixed dealer price).
 */
export function stockPickerPrice(
  item: Pick<StockPickerItem, "priceTiers" | "dealerPriceMdl" | "component" | "dealerPriceRequired" | "sizePricesMdl" | "sizeDealerPricesMdl">,
  customerType: StockPickerCustomerType = "retail",
): StockPickerPrice | null {
  const dealerSizes: number[] | undefined =
    customerType === "dealer" && item.sizeDealerPricesMdl?.length ? item.sizeDealerPricesMdl : undefined;
  const sizes: number[] = (dealerSizes ?? item.sizePricesMdl ?? []).filter((n) => Number.isFinite(n));
  if (sizes.length > 0) {
    return { minMdl: Math.min(...sizes), maxMdl: Math.max(...sizes), bulk: null };
  }
  if (customerType === "dealer" && (item.component != null || item.dealerPriceRequired === true) && item.dealerPriceMdl == null) return null;
  const tiers = [...item.priceTiers].sort((a, b) => a.minQty - b.minQty);
  if (tiers.length === 0) return null;
  const dealer: number | null =
    customerType === "dealer" && item.dealerPriceMdl != null ? item.dealerPriceMdl : null;
  const at = (tierPrice: number): number => (dealer != null && dealer < tierPrice ? dealer : tierPrice);
  const one: number = at(tiers[0].priceMdl);
  const last = tiers[tiers.length - 1];
  const lastPrice: number = at(last.priceMdl);
  return {
    minMdl: one,
    maxMdl: one,
    bulk: tiers.length > 1 && lastPrice < one ? { minQty: last.minQty, priceMdl: lastPrice } : null,
  };
}

/** «130 MDL» or «150–190 MDL». */
export function formatStockPickerPrice(price: StockPickerPrice, locale: string, currency: string): string {
  const fmt = (n: number): string => formatNumber(n, locale);
  return price.minMdl === price.maxMdl
    ? `${fmt(price.minMdl)} ${currency}`
    : `${fmt(price.minMdl)}–${fmt(price.maxMdl)} ${currency}`;
}

/**
 * Item photo with a colour dot in the corner; falls back to the colour swatch,
 * then to a box icon when the item has no photo (or it fails to load).
 */
export function StockItemThumb({ item, className }: { item: StockPickerItem; className?: string }) {
  const [broken, setBroken] = useState<boolean>(false);
  const photo: string | null = broken ? null : item.imageUrl;
  if (photo) {
    return (
      <span className={cn("relative block shrink-0 overflow-hidden bg-white", className)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- catalog CDN / API URLs, sized by CSS */}
        <img
          src={photo}
          alt=""
          loading="lazy"
          className="h-full w-full object-contain"
          onError={() => setBroken(true)}
        />
        {item.colorHex && (
          <span
            className="absolute bottom-1 right-1 h-3 w-3 rounded-full border-2 border-white shadow"
            style={{ backgroundColor: item.colorHex }}
            aria-hidden
          />
        )}
      </span>
    );
  }
  if (item.colorHex) {
    return (
      <span className={cn("flex shrink-0 items-center justify-center bg-gray-50", className)} aria-hidden>
        <span
          className="aspect-square h-1/2 max-h-20 rounded-full border border-black/10 shadow-inner"
          style={{ backgroundColor: item.colorHex }}
        />
      </span>
    );
  }
  return (
    <span className={cn("flex shrink-0 items-center justify-center bg-gray-100 text-gray-400", className)} aria-hidden>
      <Package className="h-1/3 w-1/3 max-h-8 max-w-8" />
    </span>
  );
}

interface Group {
  code: string;
  name: string;
  items: StockPickerItem[];
}

export interface StockItemPickerModalProps {
  open: boolean;
  onClose: () => void;
  items: readonly StockPickerItem[];
  /** Category tab the dialog opens on (null = «All»). */
  initialCategory?: string | null;
  /** Variant the row is on; null when none / the client's item. */
  value: string | null;
  onPick: (variantId: string) => void;
  /** UV only: «the client brings the item» card at the end of the grid. */
  onPickClient?: () => void;
  /** The row is on the client's item (highlights that card). */
  clientSelected?: boolean;
  /** Order price type: dealers see the dealer price. */
  customerType?: StockPickerCustomerType;
  t: TranslationDictionary;
  locale: string;
}

/**
 * Full-screen picker of stock items for a print method (UV, sublimation): one
 * place for every category — tabs, search by name / colour / SKU, photo cards
 * with the price for the order's price type, stock and print size. The dialog keeps a fixed height
 * so filtering never makes it jump. Cards open «Сначала новые» (first arrival, in
 * stock first, «Новинка» for 30 days) or «По названию»; the choice is remembered.
 */
export function StockItemPickerModal(props: StockItemPickerModalProps) {
  // Opens only after a click, so the document is always there.
  if (!props.open || typeof document === "undefined") return null;
  return createPortal(<PickerDialog {...props} />, document.body);
}

function PickerDialog({
  onClose,
  items,
  initialCategory = null,
  value,
  onPick,
  onPickClient,
  clientSelected = false,
  customerType = "retail",
  t,
  locale,
}: StockItemPickerModalProps) {
  const p = t.uv.editor.picker;
  const cur: string = t.admin.currency;
  const [query, setQuery] = useState<string>("");
  const [category, setCategory] = useState<string | null>(
    initialCategory != null && items.some((i) => i.categoryCode === initialCategory) ? initialCategory : null,
  );
  /** Notebook paper chip (null = «Все»); back to «Все» whenever the category changes. */
  const [paperKind, setPaperKind] = useState<NotebookPaperKind | null>(null);
  /** Card order; the dialog mounts only in the browser, after a click. */
  const [sortMode, setSortModeState] = useState<StockPickerSortMode>(readSavedSortMode);
  const [now] = useState<Date>(() => new Date());
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** «Посмотреть товар» open on this item; the list underneath stays as it is. */
  const [viewing, setViewing] = useState<StockPickerItem | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const unlockScroll = lockBodyScroll();
    const raf = window.requestAnimationFrame(() => {
      searchRef.current?.focus();
      scrollRef.current?.querySelector<HTMLElement>("[data-selected='true']")?.scrollIntoView({ block: "center" });
    });
    return () => {
      document.removeEventListener("keydown", onKey);
      unlockScroll();
      window.cancelAnimationFrame(raf);
    };
  }, [onClose]);

  const groups: Group[] = useMemo(() => {
    const byCode = new Map<string, Group>();
    for (const item of items) {
      const g = byCode.get(item.categoryCode);
      if (g) g.items.push(item);
      else
        byCode.set(item.categoryCode, {
          code: item.categoryCode,
          name: localizedDtfName(item.categoryNames, locale),
          items: [item],
        });
    }
    // Categories keep their catalog order; the cards inside follow the chosen order.
    return [...byCode.values()].map((g) => ({ ...g, items: sortPickerItems(g.items, sortMode, locale) }));
  }, [items, locale, sortMode]);

  /** Notebooks in view: their category tab is on, or they are the only category (no tabs). */
  const notebookGroup: Group | undefined = groups.find((g) => g.code === NOTEBOOKS_CATEGORY_CODE);
  const notebooksInView: boolean =
    notebookGroup != null && (category === NOTEBOOKS_CATEGORY_CODE || groups.length === 1);
  const paperChips: PickerPaperChip[] = useMemo(
    () => (notebooksInView && notebookGroup ? pickerPaperChips(notebookGroup.items) : []),
    [notebooksInView, notebookGroup],
  );
  const activePaper: NotebookPaperKind | null =
    paperKind != null && paperChips.some((c) => c.kind === paperKind) ? paperKind : null;

  const visibleGroups: Group[] = useMemo(() => {
    const words: string[] = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return groups
      .filter((g) => category == null || g.code === category)
      .map((g) => (g.code === NOTEBOOKS_CATEGORY_CODE && activePaper ? { ...g, items: filterByPaperKind(g.items, activePaper) } : g))
      .map((g) => ({
        ...g,
        items: words.length
          ? g.items.filter((item) => {
              const hay: string = [
                item.itemNames.ru,
                item.itemNames.ro,
                item.itemNames.en,
                item.variantLabel ?? "",
                item.sku,
                g.name,
              ]
                .join(" ")
                .toLowerCase();
              return words.every((w) => hay.includes(w));
            })
          : g.items,
      }))
      .filter((g) => g.items.length > 0);
  }, [groups, category, query, activePaper]);

  const firstVisible: StockPickerItem | undefined = visibleGroups[0]?.items[0];

  function pick(id: string): void {
    onPick(id);
    onClose();
  }

  function setFilter(next: { query?: string; category?: string | null; paperKind?: NotebookPaperKind | null }): void {
    if (next.query !== undefined) setQuery(next.query);
    if (next.category !== undefined) {
      setCategory(next.category);
      setPaperKind(null);
    }
    if (next.paperKind !== undefined) setPaperKind(next.paperKind);
    scrollRef.current?.scrollTo({ top: 0 });
  }

  function setSortMode(mode: StockPickerSortMode): void {
    setSortModeState(mode);
    try {
      window.localStorage.setItem(STOCK_PICKER_SORT_STORAGE_KEY, mode);
    } catch {
      // Private mode / storage full: the order still applies to this dialog.
    }
    scrollRef.current?.scrollTo({ top: 0 });
  }

  const tabs: { code: string | null; name: string; count: number }[] = [
    { code: null, name: p.all, count: items.length },
    ...groups.map((g) => ({ code: g.code, name: g.name, count: g.items.length })),
  ];

  const card = (item: StockPickerItem) => {
    const selected: boolean = item.id === value;
    const price: StockPickerPrice | null = stockPickerPrice(item, customerType);
    const area = item.printArea;
    const out: boolean = item.stockQuantity <= 0;
    const fresh: boolean = isNewArrival(item, now);
    const photos: number = item.photoCount ?? 0;
    return (
      <div
        key={item.id}
        className={cn("group relative grid transition", !selected && "hover:-translate-y-0.5")}
      >
        <button
          type="button"
          data-selected={selected}
          onClick={() => pick(item.id)}
          className={cn(
            "relative flex flex-col overflow-hidden rounded-xl border bg-white text-left transition",
            selected
              ? "border-gold ring-2 ring-gold/40"
              : "border-gray-200 group-hover:border-gray-300 group-hover:shadow-md",
          )}
        >
          <span className="relative block aspect-[4/3] w-full bg-gray-50">
            <StockItemThumb item={item} className="h-full w-full bg-gray-50 p-2" />
            {/* Leaves room for the view button (and the check) at the top right. */}
            <span
              className={cn(
                "absolute left-2 top-2 flex flex-wrap items-start gap-1",
                selected
                  ? photos > 1
                    ? "right-[4.5rem] sm:right-[6.5rem]"
                    : "right-[4.5rem]"
                  : photos > 1
                    ? "right-[4.5rem]"
                    : "right-10",
              )}
            >
              <span
                className={cn(
                  "rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums shadow-sm",
                  out ? "bg-red-50 text-red-700" : "bg-white/90 text-gray-700",
                )}
              >
                {out ? p.outOfStock : t.uv.editor.pieces(item.stockQuantity)}
              </span>
              {fresh && (
                <span className="rounded-md bg-gold-light px-1.5 py-0.5 text-[11px] font-medium text-gold-text shadow-sm">
                  {p.newBadge}
                </span>
              )}
            </span>
            {item.methodLabel && (
              <span className="absolute bottom-2 left-2 rounded-md bg-gray-900/80 px-1.5 py-0.5 text-[10px] font-medium text-white">
                {item.methodLabel}
              </span>
            )}
            {selected && (
              <span className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-gold text-white shadow">
                <Check className="h-4 w-4" aria-hidden />
              </span>
            )}
          </span>
          <span className="flex flex-1 flex-col gap-0.5 px-3 pb-3 pt-2">
            <span className="line-clamp-2 text-sm font-medium leading-snug text-gray-900">
              {localizedDtfName(item.itemNames, locale)}
              {item.variantLabel && <span className="font-normal text-gray-500"> · {item.variantLabel}</span>}
            </span>
            <span className="truncate font-mono text-[11px] tracking-wide text-gray-500">{item.sku}</span>
            <span className="truncate text-[11px] text-gray-500">
              {item.note ??
                (area
                  ? p.printArea(`${formatNumber(area.widthCm, locale)}×${formatNumber(area.heightCm, locale)}`)
                  : p.noPrintArea)}
            </span>
            <span className="mt-auto pt-1 text-[15px] font-semibold tabular-nums text-gold-text">
              {price != null ? formatStockPickerPrice(price, locale, cur) : "—"}
            </span>
            {item.includedPrint && !(item.includedPrintRetailOnly && customerType === "dealer") && (
              <span className="text-[11px] text-gray-500">
                {p.includedPrint(
                  `${formatNumber(item.includedPrint.widthCm, locale)}×${formatNumber(item.includedPrint.heightCm, locale)}`,
                )}
              </span>
            )}
            {price?.bulk && (
              <span className="text-[11px] tabular-nums text-gray-500">
                {p.bulkPrice(
                  price.bulk.minQty,
                  `${formatNumber(price.bulk.priceMdl, locale)} ${cur}`,
                )}
              </span>
            )}
          </span>
        </button>
        {/* Sibling of the card button (a button cannot hold another): opens the view, never picks. */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setViewing(item);
          }}
          aria-label={p.viewItem}
          title={p.viewItem}
          data-testid="stock-item-view-open"
          className={cn(
            "absolute top-2 flex h-7 items-center gap-1 rounded-full bg-white/95 text-gray-700 shadow ring-1 ring-black/5 transition-opacity hover:bg-white hover:text-gray-900",
            "focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500",
            "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100",
            photos > 1 ? "px-2" : "w-7 justify-center",
            selected ? "right-10" : "right-2",
          )}
        >
          <Maximize2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {photos > 1 && (
            // Next to the check on a phone card there is room for the icon only.
            <span className={cn("text-[11px] font-medium tabular-nums", selected && "max-sm:hidden")}>
              {p.photoCount(photos)}
            </span>
          )}
        </button>
      </div>
    );
  };

  const clientCard =
    onPickClient && category == null && !query.trim() ? (
      <button
        type="button"
        data-selected={clientSelected}
        onClick={() => {
          onPickClient();
          onClose();
        }}
        className={cn(
          "flex min-h-48 flex-col items-start justify-center gap-1.5 rounded-xl border-2 border-dashed p-4 text-left transition",
          clientSelected ? "border-gold bg-amber-50/50" : "border-gray-300 bg-gray-50 hover:border-gray-400",
        )}
      >
        <Hand className="h-6 w-6 text-gray-400" aria-hidden />
        <span className="text-sm font-semibold text-gray-900">{t.uv.sources.client}</span>
        <span className="text-xs leading-snug text-gray-500">{p.clientHint}</span>
      </button>
    ) : null;

  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center p-3 sm:p-6">
      <div className="absolute inset-0 touch-none bg-black/45" aria-hidden />
      <div
        className="relative flex h-[min(90vh,860px)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white text-gray-900 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-item-picker-title"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-200 px-4 py-3.5 sm:px-5">
          <h2 id="stock-item-picker-title" className="text-lg font-semibold tracking-tight">
            {p.title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={p.close}
            className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="shrink-0 space-y-2.5 border-b border-gray-100 px-4 py-3 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
              <input
                ref={searchRef}
                type="search"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setFilter({ query: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && firstVisible) {
                    e.preventDefault();
                    pick(firstVisible.id);
                  }
                }}
                placeholder={p.search}
                className="h-10 w-full rounded-lg border border-gray-200 bg-white pl-9 pr-3 text-[15px] outline-none focus:border-gray-300"
              />
            </div>
            <div
              className="flex shrink-0 rounded-lg bg-gray-100 p-0.5"
              role="group"
              aria-label={p.sortLabel}
            >
              {STOCK_PICKER_SORT_MODES.map((mode) => {
                const on: boolean = sortMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSortMode(mode)}
                    className={cn(
                      "rounded-md px-2.5 py-1.5 text-[13px] font-medium transition-colors",
                      on ? "bg-white text-gray-900 shadow-sm" : "text-gray-600 hover:text-gray-900",
                    )}
                  >
                    {mode === "newest" ? p.sortNewest : p.sortName}
                  </button>
                );
              })}
            </div>
          </div>
          {groups.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="tablist">
              {tabs.map((tab) => (
                <button
                  key={tab.code ?? "_all"}
                  type="button"
                  role="tab"
                  aria-selected={category === tab.code}
                  onClick={() => setFilter({ category: tab.code })}
                  className={cn(
                    "shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors",
                    category === tab.code
                      ? "bg-gray-900 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900",
                  )}
                >
                  {tab.name}
                  <span className={cn("ml-1.5 tabular-nums", category === tab.code ? "text-white/60" : "text-gray-400")}>
                    {tab.count}
                  </span>
                </button>
              ))}
            </div>
          )}
          {paperChips.length > 0 && (
            <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label={p.paperFilter}>
              {paperChips.map((chip) => {
                const on: boolean = activePaper === chip.kind;
                return (
                  <button
                    key={chip.kind ?? "_all"}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setFilter({ paperKind: chip.kind })}
                    className={cn(
                      "shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors",
                      on ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900",
                    )}
                  >
                    {chip.kind == null ? p.all : p.paperKinds[chip.kind]}
                    <span className={cn("ml-1.5 tabular-nums", on ? "text-white/60" : "text-gray-400")}>{chip.count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 sm:px-5">
          {visibleGroups.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 py-10">
              <p className="text-sm text-gray-500">{p.empty}</p>
              {onPickClient && (
                <button
                  type="button"
                  onClick={() => {
                    onPickClient();
                    onClose();
                  }}
                  className="rounded-lg border border-dashed border-gray-300 px-3 py-2 text-sm text-gray-700 hover:border-gray-400"
                >
                  {t.uv.sources.client}
                </button>
              )}
            </div>
          ) : (
            visibleGroups.map((g, gi) => (
              <section key={g.code} aria-label={g.name}>
                <h3 className="sticky top-0 z-10 -mx-1 bg-white/95 px-1 pb-2 pt-4 text-[12px] font-semibold uppercase tracking-wide text-gray-500 backdrop-blur">
                  {g.name}
                  <span className="ml-1.5 font-normal text-gray-400">{g.items.length}</span>
                </h3>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {g.items.map(card)}
                  {gi === visibleGroups.length - 1 && clientCard}
                </div>
              </section>
            ))
          )}
        </div>
      </div>
      {viewing && (
        <StockItemViewDialog
          item={viewing}
          items={items}
          value={value}
          customerType={customerType}
          onChoose={(id) => {
            setViewing(null);
            pick(id);
          }}
          onClose={() => setViewing(null)}
          t={t}
          locale={locale}
        />
      )}
    </div>
  );
}
