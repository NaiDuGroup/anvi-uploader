"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CropProgress, PhotoCropPanel, type CropPhoto } from "@/components/photoCrop/PhotoCropPanel";
import { cropDialogHost, SHOP_CROP_SKIN } from "@/components/photoCrop/cropSkin";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { makeReadyPhoto } from "@/lib/photoCrop/browser";
import { choiceKey, type PhotoDecision } from "@/lib/photoCrop/decision";
import { shopCropTexts } from "@/lib/storefront/cropTexts";
import type { ReadyRef } from "@/lib/storefront/photoCropEntry";
import { uploadArtwork } from "@/lib/storefront/upload";
import { useShopLang } from "./ShopLangProvider";

const UPLOADS = 3;

export type ShopCropPhoto = CropPhoto & { ready?: ReadyRef };

/**
 * «Ce se tipărește» before the cart: the photos to frame, then the ready files
 * are made one by one and uploaded. `onDone` gets every ready file; one that
 * failed keeps the dialog open, and confirming again repeats only it.
 */
export function PhotoCropDialog({
  photos,
  startWith,
  confirm,
  onChange,
  onReady,
  onDone,
  onClose,
}: {
  photos: readonly ShopCropPhoto[];
  startWith: string | null;
  confirm: "add" | "save" | "only";
  onChange: (changes: ReadonlyMap<string, PhotoDecision>) => void;
  onReady: (id: string, ready: ReadyRef) => void;
  onDone: (ready: ReadonlyMap<string, ReadyRef>) => void;
  onClose: () => void;
}) {
  const { t } = useShopLang();
  const texts = shopCropTexts(t, confirm);
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState(0);
  const closed = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);
  const busy: boolean = progress != null;
  useBodyScrollLock();
  useDialogFocus(cardRef, { busy, initialFocus: "[data-crop-title]" });
  useEscapeToClose(onClose);

  const run = async () => {
    if (busy) return;
    setFailed(0);
    onChange(new Map(photos.map((p) => [p.id, { ...p.decision, confirmed: true }])));
    const out = new Map<string, ReadyRef>();
    const todo: ShopCropPhoto[] = [];
    for (const p of photos) {
      if (p.ready?.key === choiceKey(p.decision.paperType, p.decision.choice)) out.set(p.id, p.ready);
      else todo.push(p);
    }
    let done = 0;
    let errors = 0;
    if (todo.length) setProgress({ done, total: todo.length });
    const sending = new Set<Promise<void>>();
    for (const p of todo) {
      if (closed.current) return;
      if (sending.size >= UPLOADS) await Promise.race(sending);
      const { paperType, choice } = p.decision;
      try {
        const made = await makeReadyPhoto(p.file, paperType, choice);
        const job: Promise<void> = uploadArtwork(made.file, () => undefined)
          .then((ref) => {
            const ready: ReadyRef = { key: choiceKey(paperType, choice), ref, px: made.px, thumb: made.thumb };
            out.set(p.id, ready);
            onReady(p.id, ready);
            setProgress({ done: ++done, total: todo.length });
          })
          .catch(() => {
            errors++;
          })
          .finally(() => sending.delete(job));
        sending.add(job);
      } catch {
        errors++;
      }
    }
    await Promise.all(sending);
    if (closed.current) return;
    setProgress(null);
    setFailed(errors);
    if (!errors) onDone(out);
  };

  return createPortal(
    <div className="shop-root contents">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-[90] flex items-center justify-center bg-[rgba(20,33,61,0.45)] md:p-4" data-crop-dialog>
        <div ref={cardRef} className="flex h-dvh w-full flex-col bg-white text-(--ink) md:h-auto md:max-h-[92dvh] md:max-w-[720px] md:overflow-hidden md:rounded-2xl">
          <div className="flex items-center justify-between gap-3 px-4 pt-[max(12px,env(safe-area-inset-top))] pb-2 md:px-6 md:pt-5">
            <h2 id={titleId} tabIndex={-1} data-crop-title className="m-0 text-xl font-extrabold outline-none">
              {texts.title}
            </h2>
            <button type="button" onClick={onClose} aria-label={texts.close} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-(--soft)">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d="M5 5l14 14M19 5L5 19" />
              </svg>
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 md:px-6">
            <PhotoCropPanel photos={photos} texts={texts} skin={SHOP_CROP_SKIN} busy={busy} startWith={startWith} onChange={onChange} />
          </div>
          <div className="flex flex-col gap-2.5 border-t border-(--line) px-4 pt-3 pb-[max(14px,env(safe-area-inset-bottom))] md:px-6 md:pb-5">
            {progress ? <CropProgress {...progress} texts={texts} skin={SHOP_CROP_SKIN} /> : null}
            {failed ? (
              <p role="alert" className="m-0 rounded-[10px] bg-(--err-soft) px-3 py-2 text-sm font-semibold text-(--err)">
                {texts.failed(failed)}
              </p>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void run()}
              className="shop-btn-dark min-h-12 rounded-xl bg-(--ink) px-4 text-base font-extrabold text-white disabled:opacity-50"
              data-crop-confirm
            >
              {texts.confirm}
            </button>
          </div>
        </div>
      </div>
    </div>,
    cropDialogHost(),
  );
}
