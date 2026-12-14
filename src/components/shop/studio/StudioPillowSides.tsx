"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { lockBodyScroll } from "@/hooks/useBodyScrollLock";
import { formatPrice } from "@/lib/storefront/format";
import { fitAllTextBoxes } from "@/lib/studio/fonts";
import { studioPillowT } from "@/lib/studio/i18n.pillow";
import { addLayer, studioId, type StudioDoc } from "@/lib/studio/document";
import { pillowToFormat } from "@/lib/studio/pillowFormat";
import { PILLOW_FORMATS, pillowFormatOf, pillowSpecs, type PillowFormat } from "@/lib/studio/surfaces";
import { shopCmSizeText } from "@/lib/storefront/sizes";
import { PILLOW_BACK_ID, PILLOW_FRONT_ID, addPillowBack, pillowHasBack, removePillowBack } from "@/lib/studio/pillow";
import { ShopConfirmDialog } from "../ShopConfirmDialog";
import type { StudioEditorApi } from "./StudioApp";
import { useStudioHost } from "./StudioHost";
import { Icon, STUDIO_ICONS } from "./StudioUi";

/** «Față · Spate» of the cushion: which side is being edited, adding the back (extra price) and taking it off. */
export function StudioPillowSides({ api, block = false }: { api: StudioEditorApi; block?: boolean }) {
  const t = studioPillowT(api.lang);
  const host = useStudioHost();
  const [choosing, setChoosing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const hasBack: boolean = pillowHasBack(api.doc);
  const onBack: boolean = api.spec.id === PILLOW_BACK_ID;
  const extra: number | null = api.variant?.secondSidePrice ?? null;
  // A cover without a second-side price is printed on the front only.
  if (extra == null && !hasBack) return null;
  const price: string | null = extra != null && !host?.walkIn?.hidePrice ? formatPrice(extra, api.lang) : null;
  const tab = (on: boolean) => `flex min-h-11 items-center justify-center gap-1.5 rounded-[9px] px-3.5 text-sm font-bold whitespace-nowrap md:min-h-10 ${block ? "flex-1" : ""} ${on ? "bg-(--ink) text-white" : "text-(--ink)"}`;
  const add = (start: "copy" | "blank") => {
    let next: StudioDoc = addPillowBack(api.doc, api.specs, start);
    // The short form has no templates: a new back starts there with a place for one photo, full size.
    if (start === "blank" && block) {
      next = addLayer(next, PILLOW_BACK_ID, { id: studioId(), kind: "image", x: 0, y: 0, w: api.spec.widthMm, h: api.spec.heightMm, rotation: 0, src: null, mask: "rect", crop: { zoom: 1, ox: 0, oy: 0 } });
    }
    api.setDoc(fitAllTextBoxes(next, "bound"));
    api.setSurface(PILLOW_BACK_ID);
    setChoosing(false);
    if (start === "blank" && !block) api.openTool("templates");
  };
  return (
    <>
      <div
        role="group"
        aria-label={t("sides")}
        data-studio-pillow-sides
        className={`flex items-center gap-1 rounded-[11px] p-1 ${block ? "bg-(--soft)" : "border border-(--line) bg-white shadow-[0_2px_10px_rgba(20,33,61,0.12)]"}`}
      >
        <button type="button" aria-pressed={!onBack} data-studio-side="front" className={tab(!onBack)} onClick={() => api.setSurface(PILLOW_FRONT_ID)}>
          {t("front")}
        </button>
        {hasBack ? (
          <>
            <button type="button" aria-pressed={onBack} data-studio-side="back" className={tab(onBack)} onClick={() => api.setSurface(PILLOW_BACK_ID)}>
              {t("back")}
            </button>
            {onBack ? (
              <button type="button" data-studio-remove-back aria-label={t("removeBack")} title={t("removeBack")} className="flex h-11 w-11 flex-none items-center justify-center rounded-[9px] text-[#a82e22] md:h-10 md:w-10" onClick={() => setRemoving(true)}>
                <Icon d={STUDIO_ICONS.trash} size={18} />
              </button>
            ) : null}
          </>
        ) : (
          <button type="button" data-studio-add-back className={`${tab(false)} border border-dashed border-(--line2) bg-white ${block ? "max-[359px]:px-1.5 max-[359px]:text-xs" : ""}`} onClick={() => setChoosing(true)}>
            <span aria-hidden="true">+</span>
            <span className={block ? "" : "max-md:sr-only"}>{t("addBack")}</span>
            {block ? null : <span className="md:hidden" aria-hidden="true">{t("back")}</span>}
            {price ? <span className="text-xs font-semibold text-(--muted)">{t("addBackPrice", { price })}</span> : null}
          </button>
        )}
      </div>
      <ShopConfirmDialog
        open={removing}
        title={t("removeBackTitle")}
        description={t("removeBackConfirm")}
        confirmLabel={t("removeBack")}
        cancelLabel={t("cancel")}
        onClose={() => setRemoving(false)}
        onConfirm={() => {
          setRemoving(false);
          api.setSurface(PILLOW_FRONT_ID);
          api.setDoc(removePillowBack(api.doc));
        }}
      />
      {choosing ? <BackChooser title={t("backTitle")} lead={price ? t("backLead", { price }) : t("backLeadNoPrice")} t={t} onPick={add} onClose={() => setChoosing(false)} /> : null}
    </>
  );
}

/** «29×36 см» of a print area, in the language of the page. */
export function pillowSizeText(spec: { widthMm: number; heightMm: number }, lang: StudioEditorApi["lang"]): string {
  return shopCmSizeText(spec.widthMm / 10, spec.heightMm / 10, lang);
}

/** Square, upright or lying print, both sides alike. The two long ones are the largest that can be printed, and say so. */
export function StudioPillowFormat({ api, stacked = false }: { api: StudioEditorApi; /** One under the other (the narrow tool panel). */ stacked?: boolean }) {
  const t = studioPillowT(api.lang);
  const now: PillowFormat = pillowFormatOf(api.specs[0]);
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-studio-pillow-formats={now}>
      <b className="text-sm">{t("format")}</b>
      <div role="group" aria-label={t("format")} className={`grid max-w-[460px] gap-1.5 ${stacked ? "" : "grid-cols-3"}`}>
        {PILLOW_FORMATS.map((f) => {
          const specs = pillowSpecs(api.specs, f);
          const { widthMm, heightMm } = specs[0]!;
          const on: boolean = f === now;
          return (
            <button
              key={f}
              type="button"
              aria-pressed={on}
              data-studio-pillow-format={f}
              onClick={() => (on ? undefined : api.setDoc(pillowToFormat(api.doc, specs)))}
              className={`flex min-h-12 min-w-0 items-center rounded-xl border-[1.5px] py-2 font-bold ${stacked ? "gap-2.5 px-3 text-left text-sm" : "flex-col gap-1 px-1 text-center text-xs min-[360px]:text-[13px]"} ${on ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white text-(--ink) hover:border-(--ink)"}`}
            >
              <span aria-hidden="true" className="flex h-5 w-5 flex-none items-center justify-center">
                <span className="rounded-[2px] border-2 border-current" style={{ width: (20 * widthMm) / Math.max(widthMm, heightMm), height: (20 * heightMm) / Math.max(widthMm, heightMm) }} />
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span>{t(f)}</span>
                <span className={`text-[11px] font-semibold ${on ? "text-white/80" : "text-(--muted)"}`}>
                  {pillowSizeText(specs[0]!, api.lang)}
                  {f === "square" ? null : stacked ? ` · ${t("max")}` : <span className="block">{t("max")}</span>}
                </span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="m-0 text-xs leading-snug text-(--muted)">{t("formatNote")}</p>
    </div>
  );
}

function BackChooser({ title, lead, t, onPick, onClose }: { title: string; lead: string; t: ReturnType<typeof studioPillowT>; onPick: (s: "copy" | "blank") => void; onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLElement>("button")?.focus();
    const unlock = lockBodyScroll();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== "Tab" || !dialog.current) return;
      const all = [...dialog.current.querySelectorAll<HTMLElement>("button")];
      const first = all[0];
      const last = all[all.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      unlock();
      before?.focus?.();
    };
  }, [onClose]);
  const option = "flex w-full flex-col gap-0.5 rounded-xl border-[1.5px] border-(--line2) bg-white px-4 py-3 text-left hover:border-(--ink)";
  return createPortal(
    <div className="shop-root contents">
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-[rgba(20,33,61,0.45)] p-3 sm:items-center">
      <div ref={dialog} role="dialog" aria-modal="true" aria-label={title} data-studio-back-chooser className="flex w-full max-w-md flex-col gap-3 rounded-2xl bg-white p-4 text-(--ink)">
        <div className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <h2 className="m-0 text-lg font-extrabold">{title}</h2>
            <p className="m-0 text-sm text-(--muted)">{lead}</p>
          </div>
          <button type="button" aria-label={t("close")} onClick={onClose} className="flex h-11 w-11 flex-none items-center justify-center rounded-[10px] bg-(--soft)">
            <Icon d={STUDIO_ICONS.close} size={18} />
          </button>
        </div>
        <button type="button" data-studio-back-option="copy" className={option} onClick={() => onPick("copy")}>
          <b>{t("backCopy")}</b>
          <span className="text-sm text-(--muted)">{t("backCopySub")}</span>
        </button>
        <button type="button" data-studio-back-option="blank" className={option} onClick={() => onPick("blank")}>
          <b>{t("backBlank")}</b>
          <span className="text-sm text-(--muted)">{t("backBlankSub")}</span>
        </button>
      </div>
    </div>
    </div>,
    document.body,
  );
}

/** What the customer should know about this cover: shown on the start, the form and «Verifică designul». */
export function StudioPillowNotes({ api, approx = false }: { api: StudioEditorApi; approx?: boolean }) {
  const t = studioPillowT(api.lang);
  const fabric = api.variant?.fabric;
  // On a walk-in page it was said where the cover was chosen (the shop opens a design here directly too).
  const said: boolean = useStudioHost()?.walkIn != null && approx;
  const note: string | null = said ? null : fabric === "linen" ? t("linenWhite") : fabric === "sequin" ? t("sequinNote") : null;
  if (!note && !approx) return null;
  return (
    <div className="flex flex-col gap-1 text-[13px] leading-snug text-(--muted)" data-studio-pillow-note={fabric}>
      {note ? <p className="m-0 rounded-xl bg-[#faf3dc] px-3 py-2 font-semibold text-[#6b5910]">{note}</p> : null}
      {approx ? <p className="m-0">{t("approx")}</p> : null}
    </div>
  );
}
