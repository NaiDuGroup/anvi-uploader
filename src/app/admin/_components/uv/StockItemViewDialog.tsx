"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X, ZoomIn } from "lucide-react";
import { ZoomView } from "@/components/catalog/ProductDetailSheet";
import { localizedDtfName } from "@/lib/dtf/stockGarments";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { isNewArrival } from "./stockPickerSort";
import {
  localizedDescription,
  parseStockItemDescription,
  type StockItemDescription,
} from "@/lib/stock/unified/itemDescription";
import { cn } from "@/lib/utils";
import {
  formatStockPickerPrice,
  stockPickerPrice,
  StockItemThumb,
  type StockPickerCustomerType,
  type StockPickerItem,
  type StockPickerPrice,
} from "./StockItemPickerModal";
import { stockColourSiblings, stockViewPhotos, wrapPhotoIndex } from "./stockItemView";

function formatNumber(value: number, locale: string): string {
  return value.toLocaleString(locale, { maximumFractionDigits: 2 });
}

interface LoadedMedia {
  /** Public URLs (variant photo, item photo, gallery). */
  photos: string[];
  description: StockItemDescription | null;
}

/** Loaded once per item / colour while the page lives: switching back is instant. */
const mediaCache = new Map<string, LoadedMedia>();

function mediaUrl(item: StockPickerItem): string {
  const q = new URLSearchParams();
  if (item.itemId) {
    q.set("item", item.itemId);
    // Garments carry «<itemId>:<colour>» — not a variant id; the server ignores it then.
    if (item.id.length <= 64) q.set("variant", item.id);
  } else {
    q.set("sku", item.itemSku ?? item.sku);
  }
  return `/api/stock-item-photos?${q.toString()}`;
}

function useItemMedia(item: StockPickerItem): LoadedMedia | null {
  const url: string = mediaUrl(item);
  const [loaded, setLoaded] = useState<{ url: string; media: LoadedMedia } | null>(null);
  useEffect(() => {
    if (mediaCache.has(url)) return;
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ urls?: unknown; description?: unknown }>) : null))
      .then((data) => {
        const photos: string[] = Array.isArray(data?.urls)
          ? data.urls.filter((u): u is string => typeof u === "string" && u !== "")
          : [];
        const media: LoadedMedia = { photos, description: parseStockItemDescription(data?.description) };
        if (data) mediaCache.set(url, media);
        setLoaded({ url, media });
      })
      .catch(() => {
        // Extra photos are a bonus: the card photo is already shown.
      });
    return () => ctrl.abort();
  }, [url]);
  return mediaCache.get(url) ?? (loaded?.url === url ? loaded.media : null);
}

export interface StockItemViewDialogProps {
  /** Item the view opened on. */
  item: StockPickerItem;
  /** Every item of the picker (other colours come from here). */
  items: readonly StockPickerItem[];
  /** Item the row is on (the «Выбрать» button marks it). */
  value: string | null;
  customerType: StockPickerCustomerType;
  /** Same as clicking the card: picks the item and closes the picker. */
  onChoose: (id: string) => void;
  /** Back to the list; the picker keeps its scroll, filters and search. */
  onClose: () => void;
  t: TranslationDictionary;
  locale: string;
}

/**
 * «Посмотреть товар» over the stock item picker: big photo with every photo of
 * the item (arrows, swipe, ← →, thumbnails, tap to zoom), the card's facts
 * (price for the order's price type, stock, print size), the description and
 * the other colours of the same model. Closes by its buttons or Escape only —
 * Escape closes the zoom first, then this view, never the picker under it.
 */
export function StockItemViewDialog(props: StockItemViewDialogProps) {
  if (typeof document === "undefined") return null;
  return createPortal(<ViewBody {...props} />, document.body);
}

function ViewBody({ item, items, value, customerType, onChoose, onClose, t, locale }: StockItemViewDialogProps) {
  const p = t.uv.editor.picker;
  const cur: string = t.admin.currency;
  const [currentId, setCurrentId] = useState<string>(item.id);
  const current: StockPickerItem = items.find((i) => i.id === currentId) ?? item;
  const [index, setIndex] = useState<number>(0);
  const [zoom, setZoom] = useState<boolean>(false);
  const [now] = useState<Date>(() => new Date());
  const closeRef = useRef<HTMLButtonElement>(null);
  const touchRef = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef<boolean>(false);

  const media: LoadedMedia | null = useItemMedia(current);
  /** Photos that failed to load drop out of the view (none left = the colour swatch). */
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  const drop = (url: string): void => setBroken((prev) => (prev.has(url) ? prev : new Set(prev).add(url)));
  const photos: string[] = useMemo(
    () => stockViewPhotos(current.imageUrl, media?.photos ?? []).filter((u) => !broken.has(u)),
    [current.imageUrl, media, broken],
  );
  const count: number = photos.length;
  const at: number = Math.min(index, Math.max(0, count - 1));
  const siblings: StockPickerItem[] = useMemo(() => stockColourSiblings(current, items), [current, items]);
  const description: string = localizedDescription(media?.description ?? null, locale);

  const go = useCallback((delta: number) => setIndex((i) => wrapPhotoIndex(i, delta, count)), [count]);

  useEffect(() => {
    // Capture phase + stop: these keys never reach the picker under the view.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" && e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        if (zoom) setZoom(false);
        else onClose();
      } else go(e.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [zoom, onClose, go]);

  // Focus moves into the view and back to the card's button when it closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => before?.focus?.({ preventScroll: true });
  }, []);

  function switchTo(id: string): void {
    setCurrentId(id);
    setIndex(0);
  }

  function onTouchStart(e: TouchEvent): void {
    const touch = e.touches[0];
    touchRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
    // A new touch: a swipe before it no longer blocks the tap (browsers rarely send a click after a swipe).
    swipedRef.current = false;
  }

  function onTouchEnd(e: TouchEvent): void {
    const start = touchRef.current;
    const touch = e.changedTouches[0];
    touchRef.current = null;
    if (!start || !touch || count < 2) return;
    const dx: number = touch.clientX - start.x;
    const dy: number = touch.clientY - start.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
      swipedRef.current = true;
      go(dx < 0 ? 1 : -1);
    }
  }

  const price: StockPickerPrice | null = stockPickerPrice(current, customerType);
  const area = current.printArea;
  const out: boolean = current.stockQuantity <= 0;
  const fresh: boolean = isNewArrival(current, now);
  const name: string = localizedDtfName(current.itemNames, locale);
  const photo: string | undefined = photos[at];

  return (
    <div
      className="fixed inset-0 z-[150] flex items-center justify-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stock-item-view-title"
      data-testid="stock-item-view"
    >
      <div className="absolute inset-0 touch-none bg-black/50" aria-hidden />
      <div className="relative flex h-full w-full flex-col overflow-hidden bg-white text-gray-900 shadow-xl sm:h-[min(90vh,820px)] sm:max-w-5xl sm:rounded-2xl">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-200 px-2 py-2 sm:px-4 sm:py-3">
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden />
            {p.backToList}
          </button>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={p.backToList}
            className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain md:flex-row md:overflow-hidden">
          <div className="flex shrink-0 flex-col bg-gray-50 md:min-w-0 md:flex-1">
            <div className="relative aspect-square w-full md:aspect-auto md:min-h-0 md:flex-1">
              {photo ? (
                <button
                  type="button"
                  onClick={() => {
                    if (swipedRef.current) {
                      swipedRef.current = false;
                      return;
                    }
                    setZoom(true);
                  }}
                  onTouchStart={onTouchStart}
                  onTouchEnd={onTouchEnd}
                  aria-label={p.zoomHint}
                  title={p.zoomHint}
                  className="absolute inset-0 flex cursor-zoom-in items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gray-300"
                  data-testid="stock-item-view-photo"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- catalog URLs, sized by CSS */}
                  <img
                    src={photo}
                    alt={name}
                    className="h-full w-full select-none object-contain p-4 sm:p-6"
                    draggable={false}
                    onError={() => drop(photo)}
                  />
                </button>
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                  <StockItemThumb item={{ ...current, imageUrl: null }} className="h-24 w-24 rounded-xl" />
                  <span className="text-xs text-gray-400">{p.noPhoto}</span>
                </div>
              )}
              {count > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => go(-1)}
                    aria-label={p.prevPhoto}
                    className="absolute left-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-gray-700 shadow hover:bg-white"
                  >
                    <ChevronLeft className="h-5 w-5" aria-hidden />
                  </button>
                  <button
                    type="button"
                    onClick={() => go(1)}
                    aria-label={p.nextPhoto}
                    className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-gray-700 shadow hover:bg-white"
                  >
                    <ChevronRight className="h-5 w-5" aria-hidden />
                  </button>
                </>
              )}
              {photo && (
                <span className="pointer-events-none absolute bottom-2 right-3 flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[11px] tabular-nums text-gray-600 shadow">
                  <ZoomIn className="h-3.5 w-3.5" aria-hidden />
                  {at + 1}/{count}
                </span>
              )}
            </div>
            {count > 1 && (
              <div className="flex shrink-0 gap-2 overflow-x-auto border-t border-gray-100 bg-white px-3 py-2 [scrollbar-width:thin]">
                {photos.map((src, i) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setIndex(i)}
                    aria-label={t.productWindow.photo(i + 1, count)}
                    aria-current={i === at}
                    className={cn(
                      "h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 bg-gray-50",
                      i === at ? "border-gold" : "border-transparent hover:border-gray-300",
                    )}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- catalog URLs, sized by CSS */}
                    <img src={src} alt="" loading="lazy" className="h-full w-full object-contain" onError={() => drop(src)} />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3 px-4 py-4 md:w-80 md:shrink-0 md:overflow-y-auto md:border-l md:border-gray-100 lg:w-96">
            <div>
              <h2 id="stock-item-view-title" className="text-lg font-semibold leading-snug">
                {name}
                {current.variantLabel && <span className="font-normal text-gray-500"> · {current.variantLabel}</span>}
              </h2>
              <p className="mt-0.5 font-mono text-xs tracking-wide text-gray-500">{current.sku}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {current.methodLabel && (
                <span className="rounded-md bg-gray-900/80 px-1.5 py-0.5 text-[11px] font-medium text-white">
                  {current.methodLabel}
                </span>
              )}
              <span
                className={cn(
                  "rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                  out ? "bg-red-50 text-red-700" : "bg-gray-100 text-gray-700",
                )}
              >
                {out ? p.outOfStock : t.uv.editor.pieces(current.stockQuantity)}
              </span>
              {fresh && (
                <span className="rounded-md bg-gold-light px-1.5 py-0.5 text-[11px] font-medium text-gold-text">
                  {p.newBadge}
                </span>
              )}
            </div>
            <p className="text-sm text-gray-600">
              {current.note ??
                (area
                  ? p.printArea(`${formatNumber(area.widthCm, locale)}×${formatNumber(area.heightCm, locale)}`)
                  : p.noPrintArea)}
            </p>
            <div>
              <p className="text-xl font-semibold tabular-nums text-gold-text">
                {price != null ? formatStockPickerPrice(price, locale, cur) : "—"}
              </p>
              {current.includedPrint && !(current.includedPrintRetailOnly && customerType === "dealer") && (
                <p className="text-xs text-gray-500">
                  {p.includedPrint(
                    `${formatNumber(current.includedPrint.widthCm, locale)}×${formatNumber(current.includedPrint.heightCm, locale)}`,
                  )}
                </p>
              )}
              {price?.bulk && (
                <p className="text-xs tabular-nums text-gray-500">
                  {p.bulkPrice(price.bulk.minQty, `${formatNumber(price.bulk.priceMdl, locale)} ${cur}`)}
                </p>
              )}
            </div>

            {siblings.length > 0 && (
              <div>
                <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-gray-500">{p.otherColours}</p>
                <div className="flex flex-wrap gap-2" data-testid="stock-item-view-colours">
                  {siblings.map((s) => {
                    const on: boolean = s.id === current.id;
                    const label: string = s.variantLabel ?? localizedDtfName(s.itemNames, locale);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => switchTo(s.id)}
                        aria-label={label}
                        aria-pressed={on}
                        title={label}
                        className={cn(
                          "h-14 w-14 overflow-hidden rounded-lg border border-gray-200 bg-white outline-none ring-offset-1 transition-shadow focus-visible:ring-2 focus-visible:ring-gray-400",
                          on ? "ring-2 ring-gold" : "hover:ring-2 hover:ring-gray-300",
                        )}
                      >
                        <StockItemThumb item={s} className="h-full w-full p-1" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {description && (
              <div>
                <p className="mb-1 text-[12px] font-semibold uppercase tracking-wide text-gray-500">{p.description}</p>
                <p className="whitespace-pre-line text-sm leading-relaxed text-gray-600">{description}</p>
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 gap-2 border-t border-gray-200 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:justify-end sm:px-4">
          <button
            type="button"
            onClick={onClose}
            className="h-11 flex-1 rounded-xl border border-gray-200 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50 sm:flex-none"
          >
            {p.backToList}
          </button>
          <button
            type="button"
            onClick={() => onChoose(current.id)}
            data-testid="stock-item-view-choose"
            className={cn(
              "h-11 flex-1 rounded-xl px-6 text-sm font-semibold transition-colors sm:flex-none",
              current.id === value ? "border-2 border-gold bg-amber-50 text-gray-900" : "bg-gold text-white hover:bg-gold/90",
            )}
          >
            {p.choose}
          </button>
        </div>
      </div>

      {zoom && photo && (
        <div className="absolute inset-0 z-20 bg-black" data-testid="stock-item-view-zoom">
          <button
            type="button"
            onClick={() => setZoom(false)}
            aria-label={t.productWindow.close}
            className="absolute right-3 top-3 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/90 text-gray-800 shadow"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
          {count > 1 && (
            <>
              <button
                type="button"
                onClick={() => go(-1)}
                aria-label={p.prevPhoto}
                className="absolute left-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-gray-800 shadow"
              >
                <ChevronLeft className="h-5 w-5" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => go(1)}
                aria-label={p.nextPhoto}
                className="absolute right-3 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-gray-800 shadow"
              >
                <ChevronRight className="h-5 w-5" aria-hidden />
              </button>
              <span className="pointer-events-none absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full bg-white/90 px-2 py-0.5 text-xs tabular-nums text-gray-700">
                {at + 1}/{count}
              </span>
            </>
          )}
          <ZoomView key={photo} src={photo} />
        </div>
      )}
    </div>
  );
}
