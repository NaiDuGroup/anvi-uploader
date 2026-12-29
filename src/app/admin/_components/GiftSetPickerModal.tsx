"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Gift, Maximize2, Search, X } from "lucide-react";
import { StockPhotoLightbox } from "@/components/orders/StockPhotoLightbox";
import type { TranslationDictionary } from "@/lib/i18n/types";
import type { UvStockItemJson } from "@/lib/uv/dto";
import { isReadyColourSoldOut, type GiftSetCustomerType, type GiftSetTemplate } from "@/lib/giftSet/giftSet";
import {
  giftSetItemAlt,
  giftSetShortNames,
  giftSetSwatchHex,
  readyGiftSetVariants,
  type GiftSetCatalogs,
  type GiftSetChoice,
} from "@/lib/giftSet/giftSetWizard";
import {
  giftSetCardPhoto,
  giftSetCardPrice,
  giftSetContentsLine,
  giftSetGalleryPhotos,
  giftSetQuickChoice,
  giftSetUnitStock,
  type GiftSetCardPhoto,
} from "@/lib/giftSet/giftSetCards";
import { lockBodyScroll } from "@/hooks/useBodyScrollLock";
import { cn } from "@/lib/utils";

function formatMdl(n: number, locale: string, currency: string): string {
  return `${n.toLocaleString(locale, { maximumFractionDigits: 2 })} ${currency}`;
}

/**
 * Picture of a set: its photo, or the default items side by side, or a gift
 * icon. Used by the set cards and the set's block in the order table.
 */
export function GiftSetPhoto({ photo, alt, className }: { photo: GiftSetCardPhoto; alt: string; className?: string }) {
  // Photos that fail to load drop out (a collage of one becomes a photo, of none the icon).
  const [broken, setBroken] = useState<ReadonlySet<string>>(() => new Set());
  const drop = (url: string): void => setBroken((prev) => new Set(prev).add(url));
  const urls = (photo.kind === "photo" ? [photo.url] : photo.kind === "collage" ? photo.urls : []).filter((u) => !broken.has(u));
  if (urls.length === 1) {
    return (
      <span className={cn("relative block overflow-hidden bg-white", className)}>
        {/* eslint-disable-next-line @next/next/no-img-element -- stock photos from the catalog bucket, sized by CSS */}
        <img
          src={urls[0]}
          alt={alt}
          loading="lazy"
          className="h-full w-full object-contain"
          onError={() => drop(urls[0]!)}
          data-testid="gift-set-photo"
        />
      </span>
    );
  }
  if (urls.length > 1) {
    return (
      <span
        className={cn("grid overflow-hidden bg-white", urls.length > 2 ? "grid-cols-2 grid-rows-2" : "grid-cols-2", className)}
        role="img"
        aria-label={alt}
        data-testid="gift-set-photo-collage"
      >
        {urls.map((u, k) => (
          <span key={u} className={cn("block min-h-0 overflow-hidden", urls.length === 3 && k === 0 && "row-span-2")}>
            {/* eslint-disable-next-line @next/next/no-img-element -- stock photos from the catalog bucket, sized by CSS */}
            <img src={u} alt="" loading="lazy" className="h-full w-full object-contain p-0.5" onError={() => drop(u)} />
          </span>
        ))}
      </span>
    );
  }
  return (
    <span className={cn("flex items-center justify-center bg-fuchsia-50 text-fuchsia-500", className)} role="img" aria-label={alt}>
      <Gift className="h-1/3 max-h-12 w-1/3 max-w-12" aria-hidden />
    </span>
  );
}

/** Red cross over a colour that cannot be ordered («Нет в наличии»); the parent is `relative`. */
export function SoldOutCross() {
  return (
    <svg viewBox="0 0 24 24" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden data-testid="sold-out-cross">
      <path d="M4 4 20 20M20 4 4 20" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
      <path d="M4 4 20 20M20 4 4 20" stroke="#dc2626" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}

export interface GiftSetPickerModalProps {
  open: boolean;
  onClose: () => void;
  templates: readonly GiftSetTemplate[];
  catalogs: GiftSetCatalogs;
  /** Order price type: dealers see the dealer price. */
  customerType: GiftSetCustomerType;
  /** Dealers: no stock counts, no «Закупка». */
  hideStock: boolean;
  /** Public photo URL of each template by id (`WizardBootstrapData.giftSetTemplateImages`). */
  templateImages?: Readonly<Record<string, string>>;
  /** Units the unsaved order already takes: variant id, `box:<SKU>` (`giftSetReservedStock`). */
  reserved: ReadonlyMap<string, number>;
  /** Stock of the template boxes by SKU (staff). */
  boxStock?: Readonly<Record<string, number>>;
  /** Adds the set ×1 with its default items (a ready set: the colour clicked). */
  onPick: (template: GiftSetTemplate, choice: GiftSetChoice) => void;
  t: TranslationDictionary;
  locale: string;
}

/**
 * «Подарочные наборы»: one photo card per active set template, like the stock
 * item picker (mugs, notebooks). A click adds the set at once ×1 with its
 * default items; a ready set's colour dot adds that colour (hover shows its
 * photo). Number of sets, price and items are changed in the set's block.
 */
export function GiftSetPickerModal(props: GiftSetPickerModalProps) {
  if (!props.open || typeof document === "undefined") return null;
  return createPortal(<PickerDialog {...props} />, document.body);
}

function PickerDialog({
  onClose,
  templates,
  catalogs,
  customerType,
  hideStock,
  templateImages = {},
  reserved,
  boxStock,
  onPick,
  t,
  locale,
}: GiftSetPickerModalProps) {
  const c = t.giftSet.cards;
  const cur = t.admin.currency;
  const [query, setQuery] = useState<string>("");
  /** Colour pointed at per ready template (photo + price follow it). */
  const [hover, setHover] = useState<Record<string, string | null>>({});
  /** Set whose photos are open big («Посмотреть набор»). */
  const [viewing, setViewing] = useState<{ name: string; photos: string[] } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const unlock = lockBodyScroll();
    const raf = window.requestAnimationFrame(() => searchRef.current?.focus());
    return () => {
      document.removeEventListener("keydown", onKey);
      unlock();
      window.cancelAnimationFrame(raf);
    };
  }, [onClose]);

  const active = useMemo(() => templates.filter((x) => x.active), [templates]);
  const visible = useMemo(() => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return active;
    return active.filter((x) => {
      const hay = `${x.name} ${giftSetContentsLine(x)}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [active, query]);

  const available = (i: UvStockItemJson): number => i.stockQuantity - (reserved.get(i.id) ?? 0);

  function pick(template: GiftSetTemplate, readyVariantId?: string | null): void {
    const choice = giftSetQuickChoice(template, catalogs, readyVariantId);
    // The colour (or every colour) is «Нет в наличии»: nothing to add.
    if (!choice) return;
    onPick(template, choice);
    onClose();
  }

  const card = (x: GiftSetTemplate) => {
    const colours = x.kind === "ready" ? readyGiftSetVariants(x, catalogs.uv) : [];
    const names = giftSetShortNames(colours);
    const isSoldOut = (i: UvStockItemJson): boolean => isReadyColourSoldOut(x, i.sku);
    const soldOut = colours.filter(isSoldOut);
    const allSoldOut = colours.length > 0 && soldOut.length === colours.length;
    const pointed = hover[x.id] ?? null;
    const photo = giftSetCardPhoto(x, { templateImageUrl: templateImages[x.id] ?? null, catalogs, readyVariantId: pointed });
    // A ready set before a colour is picked is priced like the dialog: the first colour with a price.
    const price = giftSetCardPrice(x, customerType, catalogs.uv, pointed);
    const box = x.kind === "assembled" && x.boxSku && !hideStock
      ? giftSetUnitStock(boxStock?.[x.boxSku], reserved.get(`box:${x.boxSku}`) ?? 0, 1)
      : null;
    const readyLeft = x.kind === "ready" && !hideStock ? colours.reduce((s, i) => s + (isSoldOut(i) ? 0 : Math.max(0, available(i))), 0) : null;
    const pointedItem = pointed ? colours.find((i) => i.id === pointed) : undefined;
    const gallery = giftSetGalleryPhotos(x, { templateImageUrl: templateImages[x.id] ?? null, catalogs });
    return (
      <div
        key={x.id}
        className="group relative flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white text-left transition-[border-color,box-shadow] hover:border-gray-300 hover:shadow-md"
        data-testid={`gift-set-card-${x.id}`}
      >
        <button
          type="button"
          onClick={() => pick(x, pointed)}
          disabled={allSoldOut}
          className="flex flex-1 flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 disabled:cursor-not-allowed"
          aria-label={`${c.add}: ${x.name}`}
          data-testid={`gift-set-card-add-${x.id}`}
        >
          <span className="relative block aspect-[4/3] w-full overflow-hidden bg-gray-50">
            <GiftSetPhoto photo={photo} alt={c.photoAlt(x.name)} className={cn("absolute inset-0 h-full w-full p-2", allSoldOut && "opacity-40 grayscale")} />
            {allSoldOut ? (
              <span
                className="absolute left-2 top-2 rounded-md bg-red-50 px-1.5 py-0.5 text-[11px] font-semibold text-red-700 shadow-sm"
                data-testid={`gift-set-card-sold-out-${x.id}`}
              >
                {t.giftSet.soldOut}
              </span>
            ) : box ? (
              <span
                className={cn(
                  "absolute left-2 top-2 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums shadow-sm",
                  box.left > 0 ? "bg-white/90 text-gray-700" : "bg-red-50 text-red-700",
                )}
                data-testid={`gift-set-card-stock-${x.id}`}
              >
                {box.left > 0 ? c.boxesLeft(box.left) : c.noBoxes}
              </span>
            ) : readyLeft != null && colours.length > 0 ? (
              <span
                className={cn(
                  "absolute left-2 top-2 rounded-md px-1.5 py-0.5 text-[11px] font-medium tabular-nums shadow-sm",
                  readyLeft > 0 ? "bg-white/90 text-gray-700" : "bg-red-50 text-red-700",
                )}
                data-testid={`gift-set-card-stock-${x.id}`}
              >
                {readyLeft > 0 ? c.pieces(readyLeft) : `${t.giftSet.variantOutOfStock} · ${t.giftSet.boardProcurement}`}
              </span>
            ) : null}
          </span>
          <span className="flex flex-1 flex-col gap-0.5 px-3 pt-2">
            <span className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900">{x.name}</span>
            <span className="line-clamp-2 text-[12px] leading-snug text-gray-500">{giftSetContentsLine(x)}</span>
            {colours.length > 0 ? (
              // Always takes its line, so pointing at a colour does not grow the card and move the dots.
              <span className="block h-4 truncate text-[11px] leading-4 text-gray-600" data-testid={`gift-set-card-pointed-${x.id}`}>
                {pointedItem ? (
                  <>
                    {names.get(pointedItem.id)}
                    {!hideStock ? ` · ${available(pointedItem) > 0 ? c.pieces(available(pointedItem)) : t.giftSet.variantOutOfStock}` : ""}
                  </>
                ) : "\u00a0"}
              </span>
            ) : null}
          </span>
        </button>
        {gallery.length > 0 ? (
          // Sibling of the add button: opens the photos, never adds the set.
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setViewing({ name: x.name, photos: gallery });
            }}
            aria-label={c.viewSet}
            title={c.viewSet}
            data-testid={`gift-set-card-view-${x.id}`}
            className={cn(
              "absolute right-2 top-2 flex h-7 items-center gap-1 rounded-full bg-white/95 text-gray-700 shadow ring-1 ring-black/5 transition-opacity hover:bg-white hover:text-gray-900",
              "focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500",
              "[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-focus-within:opacity-100",
              gallery.length > 1 ? "px-2" : "w-7 justify-center",
            )}
          >
            <Maximize2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
            {gallery.length > 1 && (
              <span className="text-[11px] font-medium tabular-nums">{t.uv.editor.picker.photoCount(gallery.length)}</span>
            )}
          </button>
        ) : null}
        {colours.length > 0 ? (
          <span className="flex flex-wrap gap-1.5 px-3 pt-2" role="group" aria-label={t.giftSet.colour}>
            {colours.map((i) => {
              const left = available(i);
              if (isSoldOut(i)) {
                const name = `${names.get(i.id) ?? i.variantLabel ?? i.sku} · ${t.giftSet.soldOut}`;
                return (
                  <button
                    key={i.id}
                    type="button"
                    disabled
                    title={name}
                    aria-label={`${x.name} · ${name}`}
                    data-testid={`gift-set-card-colour-${i.sku}`}
                    className="relative h-6 w-6 cursor-not-allowed rounded-full border-2 border-white ring-1 ring-gray-300"
                  >
                    <span className="absolute inset-0 rounded-full opacity-35" style={{ backgroundColor: giftSetSwatchHex(i) }} aria-hidden />
                    <SoldOutCross />
                  </button>
                );
              }
              const label = c.colourTitle(names.get(i.id) ?? i.variantLabel ?? i.sku, hideStock ? null : left);
              return (
                <button
                  key={i.id}
                  type="button"
                  title={label}
                  aria-label={`${c.add}: ${x.name} · ${label}`}
                  data-testid={`gift-set-card-colour-${i.sku}`}
                  onMouseEnter={() => setHover((h) => ({ ...h, [x.id]: i.id }))}
                  onFocus={() => setHover((h) => ({ ...h, [x.id]: i.id }))}
                  onMouseLeave={() => setHover((h) => ({ ...h, [x.id]: null }))}
                  onClick={() => pick(x, i.id)}
                  className={cn(
                    "relative h-6 w-6 rounded-full border-2 shadow-sm transition hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60",
                    pointed === i.id ? "border-gold" : "border-white ring-1 ring-gray-300",
                    !hideStock && left <= 0 && "opacity-50",
                  )}
                  style={{ backgroundColor: giftSetSwatchHex(i) }}
                >
                  <span className="sr-only">{giftSetItemAlt(i, names.get(i.id))}</span>
                </button>
              );
            })}
          </span>
        ) : null}
        {soldOut.length > 0 && !allSoldOut ? (
          // Always on screen (no hover): which colours cannot be ordered.
          <p className="px-3 pt-1.5 text-[12px] font-medium leading-snug text-red-700" data-testid={`gift-set-card-sold-out-${x.id}`}>
            {t.giftSet.soldOutList(soldOut.map((i) => names.get(i.id) ?? i.variantLabel ?? i.sku).join(", "))}
          </p>
        ) : null}
        <span className="flex items-end justify-between gap-2 px-3 pb-3 pt-2">
          <span className="text-[15px] font-semibold tabular-nums text-gold-text" data-testid={`gift-set-card-price-${x.id}`}>
            {formatMdl(price, locale, cur)}
          </span>
          <button
            type="button"
            onClick={() => pick(x, pointed)}
            disabled={allSoldOut}
            className="rounded-lg bg-gold px-3 py-1 text-[13px] font-medium text-white shadow-sm hover:bg-gold/90 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-500"
            tabIndex={-1}
            aria-hidden
          >
            {c.add}
          </button>
        </span>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[140] flex items-center justify-center p-3 sm:p-6">
      <div className="absolute inset-0 touch-none bg-black/45" aria-hidden />
      <div
        className="relative flex max-h-[min(90vh,860px)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white text-gray-900 shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gift-set-picker-title"
        data-testid="gift-set-picker"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-gray-200 px-4 py-3.5 sm:px-5">
          <h2 id="gift-set-picker-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Gift className="h-5 w-5 text-fuchsia-600" aria-hidden />
            {c.pickerTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={c.close}
            className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        <div className="shrink-0 space-y-2 border-b border-gray-100 px-4 py-3 sm:px-5">
          {active.length > 4 ? (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden />
              <input
                ref={searchRef}
                type="search"
                autoComplete="off"
                spellCheck={false}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && visible[0]) {
                    e.preventDefault();
                    pick(visible[0]);
                  }
                }}
                placeholder={c.search}
                className="h-10 w-full rounded-lg border border-gray-200 bg-white pl-9 pr-3 text-[15px] outline-none focus:border-gray-300"
              />
            </div>
          ) : null}
          <p className="text-xs text-gray-500">{c.pickerHint}</p>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-5">
          {visible.length === 0 ? (
            <p className="py-10 text-center text-sm text-gray-500">{c.empty}</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-3">{visible.map(card)}</div>
          )}
        </div>
      </div>
      {viewing ? (
        <StockPhotoLightbox
          imageUrl={viewing.photos[0]!}
          photos={viewing.photos.slice(1)}
          name={viewing.name}
          sku={null}
          gallerySku={null}
          layerClassName="z-[150]"
          onClose={() => setViewing(null)}
        />
      ) : null}
    </div>
  );
}
