"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, ExternalLink, ImagePlus, Loader2, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AttachmentDTO } from "@/lib/discussions/photos";
import type { InboxDictionary } from "@/lib/i18n/inbox/types";
import type { PhotoDraft } from "./usePhotoDrafts";

/* ── composer ─────────────────────────────────────────────────────────────── */

/** Paperclip-style button: file picker (on phones: camera or gallery). */
export function AttachPhotoButton({
  t,
  onFiles,
  disabled,
  className,
}: {
  t: InboxDictionary;
  onFiles: (files: FileList | null) => void;
  disabled?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        onClick={() => ref.current?.click()}
        disabled={disabled}
        title={`${t.attachPhoto} · ${t.photoPasteHint}`}
        aria-label={t.attachPhoto}
        data-testid="attach-photo-button"
        className={cn(
          "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 transition-colors hover:bg-gray-50 hover:text-gray-800 disabled:opacity-50",
          className,
        )}
      >
        <ImagePlus className="h-4 w-4" aria-hidden />
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        data-testid="attach-photo-input"
        onChange={(e) => {
          onFiles(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}

/** Thumbnails waiting to be sent: progress ring, × to remove, retry on error. */
export function PhotoDraftStrip({
  drafts,
  t,
  onRemove,
  onRetry,
  className,
}: {
  drafts: PhotoDraft[];
  t: InboxDictionary;
  onRemove: (id: string) => void;
  onRetry: (id: string) => void;
  className?: string;
}) {
  if (drafts.length === 0) return null;
  return (
    <div className={cn("flex gap-2 overflow-x-auto pb-1", className)} data-testid="photo-draft-strip">
      {drafts.map((d) => (
        <div key={d.localId} className="flex w-16 shrink-0 flex-col items-center gap-0.5" data-status={d.status}>
          <div
            className={cn(
              "relative h-16 w-16 overflow-hidden rounded-lg border bg-gray-50",
              d.status === "error" ? "border-red-400" : "border-gray-200",
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob preview */}
            <img src={d.previewUrl} alt={d.fileName} className="h-full w-full object-cover" />
            {d.status === "preparing" || d.status === "uploading" ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/35 text-white">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                <div className="h-1 w-10 overflow-hidden rounded-full bg-white/40">
                  <div className="h-full bg-white" style={{ width: `${Math.round(d.progress * 100)}%` }} />
                </div>
              </div>
            ) : null}
            {d.status === "error" ? (
              <button
                type="button"
                onClick={() => onRetry(d.localId)}
                title={t.photoRetry}
                data-testid="photo-retry"
                className="absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-red-50/85 text-[10px] font-semibold text-red-700"
              >
                <RotateCcw className="h-4 w-4" aria-hidden />
                {t.photoRetry}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onRemove(d.localId)}
              aria-label={t.photoRemove}
              title={t.photoRemove}
              data-testid="photo-remove"
              className="absolute right-0.5 top-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </div>
          {d.status === "error" ? (
            <span className="w-full break-words text-center text-[10px] font-medium leading-tight text-red-600" role="alert">
              {t.photoUploadFailed}
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Why Send is disabled because of photos (uploading / failed). */
export function SendBlockedHint({ reason, className }: { reason: string | null; className?: string }) {
  if (!reason) return null;
  return (
    <p className={cn("text-[11px] text-amber-700", className)} data-testid="send-blocked-hint" aria-live="polite">
      {reason}
    </p>
  );
}

/** Shown over the panel while files are dragged onto it. */
export function DropOverlay({ show, t }: { show: boolean; t: InboxDictionary }) {
  if (!show) return null;
  return (
    <div className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-gold bg-[#fdf9e8]/90 text-sm font-medium text-amber-900">
      <ImagePlus className="mr-2 h-5 w-5" aria-hidden />
      {t.dropPhotos}
    </div>
  );
}

/* ── in a bubble ──────────────────────────────────────────────────────────── */

/** 1 photo = larger, 2–4 = 2-column grid, more = 3 columns. */
export function PhotoGrid({
  photos,
  t,
  onOpen,
  className,
}: {
  photos: AttachmentDTO[];
  t: InboxDictionary;
  onOpen: (index: number) => void;
  className?: string;
}) {
  if (photos.length === 0) return null;
  const single = photos.length === 1;
  const cols = single ? "grid-cols-1" : photos.length <= 4 ? "grid-cols-2" : "grid-cols-3";
  return (
    <div className={cn("grid gap-1", cols, single ? "w-56 max-w-full" : "w-60 max-w-full", className)} data-testid="photo-grid">
      {photos.map((p, i) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onOpen(i)}
          title={t.photoOpen}
          aria-label={`${t.photoOpen} ${i + 1}`}
          className={cn(
            "relative overflow-hidden rounded-lg bg-gray-200 ring-1 ring-black/5",
            single ? "max-h-72" : "aspect-square",
          )}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- access-checked same-origin route */}
          <img
            src={p.url}
            alt={p.fileName}
            loading="lazy"
            width={p.width ?? undefined}
            height={p.height ?? undefined}
            className={cn("block h-full w-full", single ? "max-h-72 object-cover" : "object-cover")}
          />
        </button>
      ))}
    </div>
  );
}

/**
 * Full-screen viewer: arrows / ← → / swipe, Esc or × closes (never a click on
 * the backdrop — project rule). Esc is caught before any panel below sees it.
 */
export function PhotoViewer({
  photos,
  index,
  t,
  onClose,
}: {
  photos: AttachmentDTO[];
  index: number;
  t: InboxDictionary;
  onClose: () => void;
}) {
  const [i, setI] = useState(index);
  const n = photos.length;
  const go = useCallback((d: number) => setI((cur) => (cur + d + n) % n), [n]);
  const touchX = useRef<number | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.stopPropagation();
        go(-1);
      } else if (e.key === "ArrowRight") {
        e.stopPropagation();
        go(1);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [go, onClose]);

  if (typeof document === "undefined" || n === 0) return null;
  const p = photos[Math.min(i, n - 1)];
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={p.fileName}
      data-testid="photo-viewer"
      className="fixed inset-0 z-[80] flex flex-col bg-black/90 text-white"
      onTouchStart={(e) => {
        touchX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        const start = touchX.current;
        touchX.current = null;
        const end = e.changedTouches[0]?.clientX;
        if (start == null || end == null || n < 2) return;
        if (end - start > 50) go(-1);
        else if (start - end > 50) go(1);
      }}
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <span className="min-w-0 truncate text-sm text-white/80">
          {n > 1 ? `${t.viewerCounter(i + 1, n)} · ` : ""}
          {p.fileName}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <a
            href={`${p.url}?download=1`}
            className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm text-white/90 hover:bg-white/10"
            title={t.viewerDownload}
          >
            <Download className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">{t.viewerDownload}</span>
          </a>
          <a
            href={p.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm text-white/90 hover:bg-white/10"
            title={t.viewerOriginal}
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">{t.viewerOriginal}</span>
          </a>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.viewerClose}
            title={t.viewerClose}
            data-testid="photo-viewer-close"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg hover:bg-white/10"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {/* eslint-disable-next-line @next/next/no-img-element -- access-checked same-origin route */}
        <img key={p.id} src={p.url} alt={p.fileName} className="max-h-full max-w-full select-none object-contain" draggable={false} />
        {n > 1 ? (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label={t.viewerPrev}
              className="absolute left-2 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 hover:bg-black/70"
            >
              <ChevronLeft className="h-6 w-6" aria-hidden />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label={t.viewerNext}
              className="absolute right-2 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/50 hover:bg-black/70"
            >
              <ChevronRight className="h-6 w-6" aria-hidden />
            </button>
          </>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
