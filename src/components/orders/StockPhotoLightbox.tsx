"use client";

import { useCallback, useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { productImageList } from "@/components/catalog/ProductDetailSheet";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { cn } from "@/lib/utils";
import { publicAssetUrlFromStorageKey } from "@/lib/mug/publicAssetUrl";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** Stops a click inside the photo / lightbox from reaching the card's own handlers. */
function stop(e: MouseEvent): void {
  e.stopPropagation();
}

/**
 * Stock item photo on an order line (orders list, workshop board, «Весь заказ»):
 * a thumbnail button that opens {@link StockPhotoLightbox}. The click never
 * reaches the card around it.
 */
export function StockItemPhotoButton({
  imageUrl,
  name,
  sku,
  gallerySku,
  className,
  children,
}: {
  /** Browser URL of the main photo. */
  imageUrl: string;
  name: string;
  /** Shown under the name in the big view; null = hidden (customer views). */
  sku: string | null;
  /** Catalog SKU whose extra photos are loaded when opened; null = main photo only. */
  gallerySku: string | null;
  className?: string;
  /** The thumbnail itself (an <img>). */
  children: ReactNode;
}) {
  const [open, setOpen] = useState<boolean>(false);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title={name}
        aria-label={name}
        data-testid="stock-item-photo"
        className={cn(
          "block shrink-0 cursor-zoom-in rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950",
          className,
        )}
      >
        {children}
      </button>
      {open ? (
        <StockPhotoLightbox
          imageUrl={imageUrl}
          name={name}
          sku={sku}
          gallerySku={gallerySku}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

/**
 * Big view of a stock item: the photo, its gallery (arrows / thumbnails / ← →),
 * name and SKU. Closes on ×, Escape or a backdrop click.
 */
export function StockPhotoLightbox({
  imageUrl,
  name,
  sku,
  gallerySku,
  photos,
  layerClassName = "z-[120]",
  onClose,
}: {
  imageUrl: string;
  name: string;
  sku: string | null;
  gallerySku: string | null;
  /** Ready list shown after the main photo (a gift set: its items' photos); no request then. */
  photos?: readonly string[];
  /** Stacking layer: above a picker dialog (z-[140]) when opened from one. */
  layerClassName?: string;
  onClose: () => void;
}) {
  useBodyScrollLock(true);
  const t = useLanguageStore((s) => s.t.productWindow);
  const [gallery, setGallery] = useState<string[]>([]);
  const [index, setIndex] = useState<number>(0);
  const images = productImageList(imageUrl, photos ? [...photos] : gallery);
  const count = images.length;

  useEffect(() => {
    if (!gallerySku) return;
    const ctrl = new AbortController();
    fetch(`/api/stock-item-photos?sku=${encodeURIComponent(gallerySku)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ images?: unknown; urls?: unknown }>) : null))
      .then((data) => {
        // Server-resolved URLs match the snapshot photo (the catalog CDN setting is server-only).
        const list = Array.isArray(data?.urls)
          ? data.urls.filter((u): u is string => typeof u === "string" && u !== "")
          : Array.isArray(data?.images)
          ? data.images
              .map((k) => (typeof k === "string" ? publicAssetUrlFromStorageKey(k) : null))
              .filter((u): u is string => !!u)
          : [];
        setGallery(list);
      })
      .catch(() => {
        // Gallery is a bonus: the main photo is already shown.
      });
    return () => ctrl.abort();
  }, [gallerySku]);

  const go = useCallback(
    (delta: number) => setIndex((i) => (count === 0 ? 0 : (i + delta + count) % count)),
    [count],
  );

  useEffect(() => {
    // Capture phase + stop: Escape closes only this view, not the drawer
    // («Весь заказ», order panel) it was opened from.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== "Escape" && e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") onClose();
      else go(e.key === "ArrowLeft" ? -1 : 1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose, go]);

  if (typeof document === "undefined") return null;
  const current = images[Math.min(index, count - 1)] ?? imageUrl;

  return createPortal(
    // The portal still bubbles through the React tree: stop clicks here so the
    // card / row behind never sees them.
    <div
      className={cn("fixed inset-0 flex items-center justify-center p-3 sm:p-6", layerClassName)}
      role="dialog"
      aria-modal="true"
      aria-label={name}
      onClick={stop}
      data-testid="stock-photo-lightbox"
    >
      <button
        type="button"
        aria-label={t.close}
        className="absolute inset-0 touch-none bg-black/70"
        onClick={onClose}
        data-testid="stock-photo-lightbox-backdrop"
      />
      <div className="relative z-10 flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        <div className="flex items-start gap-3 border-b border-gray-100 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-snug text-gray-900">{name}</p>
            {sku ? <p className="mt-0.5 truncate font-mono text-xs text-gray-500">{sku}</p> : null}
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            aria-label={t.close}
            className="-mr-2 -mt-1 shrink-0"
            data-testid="stock-photo-lightbox-close"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>

        <div className="relative flex min-h-[40dvh] flex-1 items-center justify-center bg-gray-50">
          {/* eslint-disable-next-line @next/next/no-img-element -- catalog URLs, sized by CSS */}
          <img
            src={current}
            alt={name}
            className="max-h-[70dvh] w-full object-contain p-3"
          />
          {count > 1 ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => go(-1)}
                aria-label="‹"
                className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90"
              >
                <ChevronLeft className="h-5 w-5" />
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => go(1)}
                aria-label="›"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90"
              >
                <ChevronRight className="h-5 w-5" />
              </Button>
              <span className="pointer-events-none absolute bottom-2 right-3 rounded-full bg-white/90 px-2 py-0.5 text-[11px] tabular-nums text-gray-600 shadow">
                {Math.min(index, count - 1) + 1}/{count}
              </span>
            </>
          ) : null}
        </div>

        {count > 1 ? (
          <div className="flex shrink-0 gap-2 overflow-x-auto border-t border-gray-100 px-4 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {images.map((src, i) => (
              <button
                key={src}
                type="button"
                onClick={() => setIndex(i)}
                aria-label={t.photo(i + 1, count)}
                className={cn(
                  "h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 bg-gray-50",
                  i === Math.min(index, count - 1) ? "border-gold" : "border-transparent",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- catalog URLs, sized by CSS */}
                <img src={src} alt="" loading="lazy" className="h-full w-full object-contain" />
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
