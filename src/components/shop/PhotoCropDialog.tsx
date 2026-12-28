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

/** A photo of the same line that goes as it was picked: the page uploads it, the dialog waits for it. */
export interface PlainUpload {
  id: string;
  name: string;
  status: "queued" | "uploading" | "done" | "error";
  pct: number;
}

const isReady = (p: ShopCropPhoto): boolean => p.ready?.key === choiceKey(p.decision.paperType, p.decision.choice);

/**
 * «Ce se tipărește» before the cart: the photos to frame, then the ready files
 * are made one by one and uploaded, and the uploads of the other photos are
 * waited for. `onDone` comes once, when every file is there; anything that
 * failed keeps the dialog open, and confirming again repeats only it.
 */
export function PhotoCropDialog({
  photos,
  uploads,
  startWith,
  confirm,
  onChange,
  onReady,
  onRetryUpload,
  onDone,
  onClose,
}: {
  photos: readonly ShopCropPhoto[];
  uploads: readonly PlainUpload[];
  startWith: string | null;
  confirm: "add" | "save" | "only";
  onChange: (changes: ReadonlyMap<string, PhotoDecision>) => void;
  onReady: (id: string, ready: ReadyRef) => void;
  onRetryUpload: (id: string) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const { t } = useShopLang();
  const texts = shopCropTexts(t, confirm);
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  /** Since the last confirm: the ready files to make, the uploads to wait for, and whether the making is over. */
  const [run, setRun] = useState<{ make: number; made: number; waitFor: ReadonlySet<string>; over: boolean } | null>(null);
  const closed = useRef(false);
  const finished = useRef(false);
  useEffect(() => {
    closed.current = false;
    return () => {
      closed.current = true;
    };
  }, []);

  // Judged by the live lists, never by what they were when confirm was pressed.
  const sending: boolean = uploads.some((u) => u.status === "queued" || u.status === "uploading");
  const notMade: number = run?.over ? photos.filter((p) => !isReady(p)).length : 0;
  const notSent: readonly PlainUpload[] = run?.over && !sending ? uploads.filter((u) => u.status === "error") : [];
  const busy: boolean = !!run && !notMade && !notSent.length;
  const complete: boolean = busy && run!.over && !sending;
  useEffect(() => {
    if (!complete || finished.current) return;
    finished.current = true;
    onDone();
  }, [complete, onDone]);

  useBodyScrollLock();
  useDialogFocus(cardRef, { busy, initialFocus: "[data-crop-title]" });
  useEscapeToClose(onClose);

  const confirmAll = async () => {
    if (busy) return;
    onChange(new Map(photos.map((p) => [p.id, { ...p.decision, confirmed: true }])));
    for (const u of uploads) if (u.status === "error") onRetryUpload(u.id);
    const todo = photos.filter((p) => !isReady(p));
    setRun({ make: todo.length, made: 0, waitFor: new Set(uploads.filter((u) => u.status !== "done").map((u) => u.id)), over: false });
    const jobs = new Set<Promise<void>>();
    for (const p of todo) {
      if (closed.current) return;
      if (jobs.size >= UPLOADS) await Promise.race(jobs);
      const { paperType, choice } = p.decision;
      try {
        const made = await makeReadyPhoto(p.file, paperType, choice);
        const job: Promise<void> = uploadArtwork(made.file, () => undefined)
          .then((ref) => {
            onReady(p.id, { key: choiceKey(paperType, choice), ref, px: made.px, thumb: made.thumb });
            setRun((r) => r && { ...r, made: r.made + 1 });
          })
          .catch(() => undefined)
          .finally(() => jobs.delete(job));
        jobs.add(job);
      } catch {
        // Not ready: counted by `notMade`.
      }
    }
    await Promise.all(jobs);
    setRun((r) => r && { ...r, over: true });
  };

  const change = (changes: ReadonlyMap<string, PhotoDecision>) => {
    if (busy) return;
    // The message was about the last press.
    setRun(null);
    onChange(changes);
  };

  const waited: readonly PlainUpload[] = uploads.filter((u) => run?.waitFor.has(u.id));
  const total: number = run ? run.make + waited.length : 0;
  const done: number = run ? run.made + waited.filter((u) => u.status === "done").length : 0;
  const share: number = run && total ? (run.made + waited.reduce((sum, u) => sum + (u.status === "done" ? 1 : u.pct / 100), 0)) / total : 0;
  const problems: string[] = [
    notMade ? texts.failed(notMade) : null,
    notSent.length ? t("cropUploadsFailed", { names: notSent.slice(0, 3).map((u) => u.name).join(", ") + (notSent.length > 3 ? "…" : "") }) : null,
  ].filter((x) => x != null);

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
            <PhotoCropPanel photos={photos} texts={texts} skin={SHOP_CROP_SKIN} busy={busy} startWith={startWith} onChange={change} />
          </div>
          <div className="flex flex-col gap-2.5 border-t border-(--line) px-4 pt-3 pb-[max(14px,env(safe-area-inset-bottom))] md:px-6 md:pb-5">
            {busy && total ? <CropProgress label={run!.over ? t("cropSending", { done, total }) : texts.preparing(done, total)} share={share} skin={SHOP_CROP_SKIN} /> : null}
            {problems.length ? (
              <p role="alert" className="m-0 rounded-[10px] bg-(--err-soft) px-3 py-2 text-sm font-semibold break-words text-(--err)">
                {problems.join(" ")}
              </p>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => void confirmAll()}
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
