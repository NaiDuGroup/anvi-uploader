"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { useDialogFocus, useEscapeToClose } from "@/hooks/useDialogFocus";
import { editorPreview } from "@/lib/photoCrop/browser";
import { withAsIs, withChoice, type PhotoDecision } from "@/lib/photoCrop/decision";
import { CROP_MAX_ZOOM, moveChoice, printedDpi, printedRect, startChoice, turnPaper, zoomChoice, type CropChoice } from "@/lib/photoCrop/geometry";
import type { PhotoCropTexts } from "@/lib/photoCrop/texts";
import { SHOP_LOW_DPI } from "@/lib/storefront/dtfPrint";
import { cropDialogHost, type CropSkin } from "./cropSkin";
import { ModeSwitch, outcomeText, printWay, type CropPhoto } from "./PhotoCropPanel";

const ZOOM_STEP = 1.15;
const ARROW_STEP = 0.04;

/** One picture, large: the frame stands still, the picture is moved and zoomed under it. */
export function PhotoCropEditor({
  photos,
  index,
  texts: t,
  skin,
  onIndex,
  onChange,
  onClose,
}: {
  photos: readonly CropPhoto[];
  index: number;
  texts: PhotoCropTexts;
  skin: CropSkin;
  onIndex: (i: number) => void;
  onChange: (id: string, d: PhotoDecision) => void;
  onClose: () => void;
}) {
  const photo = photos[index]!;
  const { px, paper, decision } = photo;
  const choice = decision.choice;
  const asIs: boolean = decision.asIs === true;
  const fill: boolean = choice.mode === "fill" && !asIs;
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState({ width: 0, height: 0 });
  const [sharp, setSharp] = useState<{ id: string; url: string } | null>(null);
  useBodyScrollLock();
  useDialogFocus(cardRef, { initialFocus: "[data-crop-stage]" });
  useEscapeToClose(onClose, { topMost: true });

  // A button switched off by its own press (the last picture, the largest zoom, «reset») would drop the focus out of the dialog.
  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    if (focused.current instanceof HTMLButtonElement && focused.current.disabled) stageRef.current?.focus({ preventScroll: true });
  });

  // Several moves can arrive before a render: they add up on the latest decision.
  const latest = useRef(decision);
  useEffect(() => {
    latest.current = decision;
  }, [decision]);
  const apply = (next: (c: CropChoice) => CropChoice) => change((d) => withChoice(d, next(d.choice)));
  const change = (next: (d: PhotoDecision) => PhotoDecision) => {
    const d = next(latest.current);
    latest.current = d;
    onChange(photo.id, d);
  };
  const zoomTo = (zoom: (now: number) => number, at?: { x: number; y: number }) =>
    fill && apply((c) => (c.mode === "fill" ? zoomChoice(px, paper, c, zoom(c.zoom), at) : c));
  const move = (dx: number, dy: number) => fill && apply((c) => (c.mode === "fill" ? moveChoice(px, paper, c, dx, dy) : c));

  // Opened = looked at.
  useEffect(() => {
    if (!decision.seen) onChange(photo.id, { ...decision, seen: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per picture
  }, [photo.id]);

  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    void editorPreview(photo.file).then((u) => {
      if (gone && u) URL.revokeObjectURL(u);
      if (gone || !u) return;
      url = u;
      setSharp({ id: photo.id, url: u });
    });
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
      setSharp(null);
    };
  }, [photo.id, photo.file]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => setStage({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, []);

  // The sheet on the stage, with room around it for what is cut.
  const sheet = asIs ? { widthCm: px.width, heightCm: px.height } : turnPaper(px, paper);
  const pad: number = Math.max(20, Math.min(stage.width, stage.height) * 0.09);
  const k: number = Math.max(0, Math.min((stage.width - 2 * pad) / sheet.widthCm, (stage.height - 2 * pad) / sheet.heightCm));
  const frame = { width: sheet.widthCm * k, height: sheet.heightCm * k };
  const left: number = (stage.width - frame.width) / 2;
  const top: number = (stage.height - frame.height) / 2;
  const r = printedRect(px, paper, choice);
  const picture = fill
    ? { width: frame.width / r.width, height: frame.height / r.height, x: left - (r.x * frame.width) / r.width, y: top - (r.y * frame.height) / r.height }
    : (() => {
        const s: number = Math.min(frame.width / px.width, frame.height / px.height);
        return { width: px.width * s, height: px.height * s, x: left + (frame.width - px.width * s) / 2, y: top + (frame.height - px.height * s) / 2 };
      })();

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const onPointerMove = (e: React.PointerEvent) => {
    const from = pointers.current.get(e.pointerId);
    if (!from || !frame.width) return;
    const to = { x: e.clientX, y: e.clientY };
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, to);
    if (!other) {
      move((from.x - to.x) / frame.width, (from.y - to.y) / frame.height);
      return;
    }
    const box = stageRef.current!.getBoundingClientRect();
    const spread = (p: { x: number; y: number }): number => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
    const mid = { x: (from.x + other.x) / 2, y: (from.y + other.y) / 2 };
    zoomTo((z) => (z * spread(to)) / spread(from), { x: (mid.x - box.left - left) / frame.width, y: (mid.y - box.top - top) / frame.height });
    move((from.x - to.x) / 2 / frame.width, (from.y - to.y) / 2 / frame.height);
  };
  const letGo = (e: React.PointerEvent) => pointers.current.delete(e.pointerId);

  // React's wheel listener is passive: the page would scroll (or zoom) under the picture.
  const onWheel = useRef<(e: WheelEvent) => void>(() => undefined);
  useEffect(() => {
    onWheel.current = (e) => {
      e.preventDefault();
      if (!frame.width) return;
      const box = stageRef.current!.getBoundingClientRect();
      const by: number = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : e.deltaMode === 1 ? 0.04 : 0.0016));
      zoomTo((z) => z * by, { x: (e.clientX - box.left - left) / frame.width, y: (e.clientY - box.top - top) / frame.height });
    };
  });
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const on = (e: WheelEvent) => onWheel.current(e);
    el.addEventListener("wheel", on, { passive: false });
    return () => el.removeEventListener("wheel", on);
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "+" || e.key === "=") zoomTo((z) => z * ZOOM_STEP);
    else if (e.key === "-" || e.key === "_") zoomTo((z) => z / ZOOM_STEP);
    else if (e.target !== stageRef.current) return;
    else if (e.key === "ArrowLeft") move(ARROW_STEP, 0);
    else if (e.key === "ArrowRight") move(-ARROW_STEP, 0);
    else if (e.key === "ArrowUp") move(0, ARROW_STEP);
    else if (e.key === "ArrowDown") move(0, -ARROW_STEP);
    else return;
    e.preventDefault();
  };

  const dpi: number = Math.floor(printedDpi(px, paper, choice) + 1e-6);
  const low: boolean = !asIs && dpi < SHOP_LOW_DPI;
  const hint: string = asIs && t.asIs ? t.asIs.hint : fill ? t.dragHint : t.wholeHint;
  const moved: boolean = choice.zoom !== 1 || choice.cx !== 0.5 || choice.cy !== 0.5;
  const round = `grid h-11 w-11 shrink-0 place-items-center rounded-full border bg-white text-xl leading-none disabled:opacity-35 ${skin.line}`;

  return createPortal(
    <div className={skin.root}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className="fixed inset-0 z-[95] flex items-center justify-center bg-[rgba(20,33,61,0.55)] md:p-4" data-crop-editor>
        <div ref={cardRef} onKeyDown={onKeyDown} onFocus={(e) => (focused.current = e.target)} className={`flex h-dvh w-full flex-col bg-white md:h-[min(860px,94dvh)] md:max-w-[820px] md:overflow-hidden md:rounded-2xl ${skin.text}`}>
          <div className="flex items-center gap-3 px-4 pt-[max(12px,env(safe-area-inset-top))] pb-2.5">
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="m-0 text-lg leading-tight font-bold">
                {t.editorTitle}
              </h2>
              <p className={`m-0 truncate text-xs ${skin.muted}`}>{photo.name}</p>
            </div>
            {photos.length > 1 ? (
              <div className="flex shrink-0 items-center gap-1.5">
                <button type="button" className={round} disabled={index === 0} onClick={() => onIndex(index - 1)} aria-label={t.prev}>
                  <Chevron back />
                </button>
                <span className="min-w-14 text-center text-sm font-semibold tabular-nums" aria-live="polite">
                  {t.position(index + 1, photos.length)}
                </span>
                <button type="button" className={round} disabled={index === photos.length - 1} onClick={() => onIndex(index + 1)} aria-label={t.next}>
                  <Chevron />
                </button>
              </div>
            ) : null}
          </div>

          <div
            ref={stageRef}
            tabIndex={0}
            role="application"
            aria-label={hint}
            data-crop-stage
            className={`relative min-h-0 flex-1 touch-none overflow-hidden bg-[#dfe4ec] outline-offset-[-3px] select-none ${fill ? "cursor-grab active:cursor-grabbing" : ""}`}
            onPointerDown={(e) => {
              if (e.pointerType === "mouse" && e.button !== 0) return;
              if (pointers.current.size >= 2) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            }}
            onPointerMove={onPointerMove}
            onPointerUp={letGo}
            onPointerCancel={letGo}
            onLostPointerCapture={letGo}
          >
            {!fill ? <span className="absolute bg-white shadow-[0_2px_14px_rgba(20,33,61,0.3)]" style={{ left, top, ...frame }} /> : null}
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the picked file */}
            <img
              src={sharp?.id === photo.id ? sharp.url : photo.preview}
              alt=""
              draggable={false}
              className={`pointer-events-none absolute top-0 left-0 max-w-none origin-top-left ${photo.gray ? "grayscale" : ""}`}
              style={{ width: picture.width, height: picture.height, transform: `translate(${picture.x}px, ${picture.y}px)` }}
            />
            {fill ? (
              <span className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_9999px_rgba(20,33,61,0.62)]" style={{ left, top, ...frame }}>
                <span className="absolute inset-y-0 left-1/3 w-1/3 border-x border-white/35" />
                <span className="absolute inset-x-0 top-1/3 h-1/3 border-y border-white/35" />
              </span>
            ) : null}
          </div>

          <div className="flex flex-col gap-2.5 px-4 pt-3 pb-[max(14px,env(safe-area-inset-bottom))]">
            <div className="flex flex-col gap-0.5 md:min-h-10" aria-live="polite">
              <span className="text-sm font-semibold">
                {photo.sizeText} · {outcomeText(t, photo)}
              </span>
              <span className={`text-sm leading-snug ${low ? `font-semibold ${skin.warnText}` : skin.muted}`} data-crop-hint>
                {low ? t.lowDpi(dpi) : hint}
              </span>
            </div>
            <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:gap-4">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <button type="button" className={round} disabled={!fill || choice.zoom <= 1} onClick={() => zoomTo((z) => z / ZOOM_STEP)} aria-label={t.zoomOut}>
                  <Sign />
                </button>
                <input
                  type="range"
                  min={1}
                  max={CROP_MAX_ZOOM}
                  step={0.01}
                  value={choice.zoom}
                  disabled={!fill}
                  onChange={(e) => {
                    const z = Number(e.target.value);
                    zoomTo(() => z);
                  }}
                  aria-label={t.zoom}
                  aria-valuetext={`${Math.round(choice.zoom * 100)}%`}
                  className={`h-11 min-w-0 flex-1 disabled:opacity-35 ${skin.accent}`}
                />
                <button type="button" className={round} disabled={!fill || choice.zoom >= CROP_MAX_ZOOM} onClick={() => zoomTo((z) => z * ZOOM_STEP)} aria-label={t.zoomIn}>
                  <Sign plus />
                </button>
                <button
                  type="button"
                  disabled={!fill || !moved}
                  onClick={() => apply((c) => startChoice(c.mode))}
                  className="min-h-11 shrink-0 px-1 text-sm font-semibold underline disabled:opacity-35"
                >
                  {t.reset}
                </button>
              </div>
              <ModeSwitch
                value={printWay(decision)}
                texts={t}
                skin={skin}
                label={t.editorTitle}
                onChange={(way) => (way === "asIs" ? change((d) => ({ ...withAsIs(d), seen: true })) : apply((c) => ({ ...c, mode: way })))}
              />
              <button type="button" onClick={onClose} className={`min-h-12 px-8 text-base md:min-h-11 ${skin.primary}`} data-crop-done>
                {t.done}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    cropDialogHost(),
  );
}

function Chevron({ back = false }: { back?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={back ? "M15 5l-7 7 7 7" : "M9 5l7 7-7 7"} />
    </svg>
  );
}

function Sign({ plus = false }: { plus?: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d={plus ? "M5 12h14M12 5v14" : "M5 12h14"} />
    </svg>
  );
}
