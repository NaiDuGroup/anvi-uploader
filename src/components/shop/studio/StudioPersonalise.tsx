"use client";

import { startTransition, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { formatPrice } from "@/lib/storefront/format";
import { STUDIO_PHOTO_MAX_BYTES, STUDIO_PHOTO_TYPES } from "@/lib/studio/assets";
import { panCrop, type StudioImageLayer, type StudioTextLayer } from "@/lib/studio/document";
import { imageEffectiveDpi } from "@/lib/studio/document";
import { studioPhotoT } from "@/lib/studio/i18n.photo";
import { orientedSize } from "@/lib/studio/photoEdit";
import { fitAllTextBoxes } from "@/lib/studio/fonts";
import { studioShopT } from "@/lib/studio/i18n.shop";
import { studioStartT, type StudioStartKey } from "@/lib/studio/i18n.start";
import { studioQuoteLine } from "@/lib/studio/productLine";
import { initSlotDraft, syncSlotDraft, typeSlotDraft } from "@/lib/studio/slotDraft";
import { bestMugViewCenter, mugViewCenters } from "@/lib/studio/productMockup";
import { isTemplateWords, personaliseSlots, removePhotoSpot, setSlotPhoto, setSlotText, type StudioSlot } from "@/lib/studio/personalise";
import { drawLayerLocal, type StudioRenderAssets } from "@/lib/studio/render";
import { thermosTwinTemplateId } from "@/lib/studio/tallTemplates";
import { instantiateStudioTemplate, studioTemplateById } from "@/lib/studio/templates";
import { canBringBack, turnThermosDoc } from "@/lib/studio/turnThermos";
import { studioPillowT } from "@/lib/studio/i18n.pillow";
import { pillowSideDoc, pillowSides } from "@/lib/studio/pillow";
import { photoDpiNorm, studioQualityMessage } from "@/lib/studio/quality";
import { STUDIO_TEXT_FIELD_KEYS } from "@/lib/studio/smartFields";
import { plainSlotText } from "@/lib/studio/thermosText";
import { docThermosLayout, type ThermosLayout } from "@/lib/thermos/thermosPrint";
import { hasColorChoice, studioColorChoices } from "@/lib/studio/variantColors";
import { OptionPicker } from "../ProductBits";
import { useShopLang } from "../ShopLangProvider";
import type { StudioEditorApi } from "./StudioApp";
import { ConstructorTitle } from "@/components/constructor/ConstructorFrame";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { StudioHostAction, StudioHostChoice, StudioHostInkNote, useStudioHost, useStudioQuote } from "./StudioHost";
import { StudioPillowNotes, StudioPillowSides } from "./StudioPillowSides";
import { StudioLivePicture, useStableAssets, useStudioProductLook } from "./StudioProductPicture";
import { StudioQualityDialog, StudioQualityList, useStudioQuality } from "./StudioQuality";
import { StudioPhotoTools } from "./StudioPhotoTools";
import { dpiLevel } from "./StudioPanels";
import { isPhotoLayoutId } from "@/lib/studio/walkInPrint";
import { Icon, STUDIO_ICONS, Segmented, Slider, inputCls } from "./StudioUi";

/**
 * «Personalizează» (Studio v2): after a template, only its slots — photos
 * (change, zoom, drag to frame), name, date, other texts — next to a live
 * picture of the product. «Continuă» goes to «Verifică designul» (red quality
 * items block it, yellow ones are accepted in the dialog); «Editare avansată»
 * opens the full editor. One column on phones, actions pinned at the bottom.
 */

// Flyer-only fields (headline, body…) never reach «Personalizează» (flyers have their own short edit): shown as «Text N».
const FIELD_LABEL: Partial<Record<Exclude<Extract<StudioSlot, { kind: "text" }>["field"], "text">, StudioStartKey>> = {
  name: "slotName",
  title: "slotTitle",
  company: "slotCompany",
  phone: "slotPhone",
  email: "slotEmail",
  site: "slotSite",
  address: "slotAddress",
  date: "slotDate",
};

export function StudioPersonalise({
  api,
  onEdit,
  onContinue,
  onBack,
  note = null,
}: {
  api: StudioEditorApi;
  /** Full editor (optionally with a layer selected). */
  onEdit: (layerId?: string | null) => void;
  onContinue: () => void;
  /** Back to the templates. */
  onBack: () => void;
  /** Said once about the file just opened (a PDF of several pages). */
  note?: string | null;
}) {
  const ts = studioStartT(api.lang);
  const tc = constructorT(api.lang);
  const t = studioShopT(api.lang);
  const { t: shopT } = useShopLang();
  const host = useStudioHost();
  const look = useStudioProductLook(api);
  const assets = useStableAssets(api.renderAssets);
  const pillow: boolean = api.kind === "pillow";
  // Cushion: the fields of the side on screen.
  const slots: StudioSlot[] = useMemo(() => personaliseSlots(pillow ? pillowSideDoc(api.doc, api.spec.id) : api.doc), [pillow, api.doc, api.spec.id]);
  const q = useStudioQuality(api);
  const [dialog, setDialog] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // The screen scrolls as one: open at the top, not where the templates were scrolled to.
  useEffect(() => {
    root.current?.scrollIntoView({ block: "start" });
  }, []);
  const radiusMm: number = look.wrapRadiusMm ?? 0;
  const centers = radiusMm ? mugViewCenters(api.spec.widthMm, radiusMm) : null;
  // Opens turned like the template thumbnail (towards the photos); the buttons turn it a quarter at a time.
  const [auto] = useState<number>(() => (radiusMm ? bestMugViewCenter(api.doc.surfaces[0]?.layers ?? [], api.spec.widthMm, radiusMm) : 0));
  const [view, setView] = useState<0 | 1 | 2 | null>(null);
  const colorChoices = useMemo(() => studioColorChoices(api.product.variants), [api.product.variants]);
  const tpl = studioTemplateById(api.doc.templateId);
  const sides: 1 | 2 = pillow ? pillowSides(api.doc) : 1;
  const quoteLine = useMemo(() => (api.variant ? studioQuoteLine(api.kind, api.product, api.variant, 1, sides) : null), [api.kind, api.product, api.variant, sides]);
  const quote = useStudioQuote(quoteLine, api.lang, api.variant, 1, sides);
  const price: number | null =
    quote.status === "done" && quote.line.ok ? quote.line.total : quote.status === "loading" && quote.previous?.ok ? quote.previous.total : null;

  /** What stops the order, said at the button itself. */
  const red = q.items.find((i) => i.level === "red");
  const go = () => {
    if (q.blocks || q.yellow > 0) setDialog(true);
    else onContinue();
  };
  // Thermos: the same design the other way round, with the customer's texts and photos.
  const layout: ThermosLayout | null = docThermosLayout(api.doc);
  const twin = layout ? studioTemplateById(thermosTwinTemplateId(api.doc.templateId)) : null;
  const canTurn: boolean = twin != null || canBringBack(api.doc);
  /** Typed, but this way round has no place for it. */
  const keptKeys = layout || host ? STUDIO_TEXT_FIELD_KEYS.filter((k) => api.doc.kept?.[k]) : [];
  const tooSmall: boolean = layout === "across" && q.items.some((it) => it.code === "textUprightSmall");
  const turn = () => {
    if (!canTurn) return;
    const fresh = twin ? instantiateStudioTemplate(twin, api.kind, api.specs, api.lang, {}, api.productColor) : null;
    api.setDoc(fitAllTextBoxes(turnThermosDoc(api.doc, fresh, api.productColor), "all"));
  };
  /** A finding: to the editor, or — on a cushion — to the fields of the side it is on. */
  const pickItem = (it: { layerId?: string; surfaceId?: string; code: string }) => {
    if (pillow && it.surfaceId) {
      const there: boolean = it.surfaceId === api.spec.id;
      api.setSurface(it.surfaceId);
      if (!there || it.code === "photoEmpty" || it.code === "textPlaceholder") return;
    }
    onEdit(it.layerId ?? null);
  };
  const keptNote: ReactNode = keptKeys.length ? (
    <p role="status" className="m-0 text-sm font-semibold text-(--muted)" data-studio-kept>
      {ts("keptNoRoom", { what: keptKeys.map((k) => `${ts(FIELD_LABEL[k]!)}: ${api.doc.kept![k]}`).join(" · ") })}
    </p>
  ) : null;
  const layerOf = (id: string) => api.doc.surfaces.flatMap((s) => s.layers).find((l) => l.id === id);

  return (
    <div
      ref={root}
      className="mx-auto grid w-full max-w-[1180px] items-start gap-4 px-4 pt-3 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-8 md:gap-y-4 md:px-6 md:py-6"
      data-studio-personalise
    >
      <div className="flex min-w-0 flex-col gap-1 md:col-start-2 md:row-start-1">
        {host ? (
          <>
            <ConstructorTitle title={tc("customiseTitle")} lead={tc("customiseLead")} />
            {note ? <p role="status" className="m-0 mt-1 rounded-xl bg-[#faf3dc] px-3 py-2 text-sm font-semibold text-[#7a6512]">{note}</p> : null}
          </>
        ) : (
          <>
            <button type="button" onClick={onBack} className="flex min-h-11 items-center gap-1 self-start text-sm font-bold text-(--muted)">
              <Icon d={STUDIO_ICONS.back} size={18} />
              {ts("otherTemplate")}
            </button>
            <h1 className="m-0 text-2xl leading-tight font-extrabold md:text-3xl">{ts("personaliseTitle")}</h1>
            <p className="m-0 text-sm text-(--muted)">
              {tpl ? `${ts("templateFor", { name: tpl.name[api.lang] })} · ` : ""}
              {ts("personaliseLead")}
            </p>
          </>
        )}
      </div>
      {/* Phones: title, a compact picture, then the form; desktop: picture on the left, sticky. */}
      <div className="flex min-w-0 flex-col gap-3 md:sticky md:top-4 md:col-start-1 md:row-span-2 md:row-start-1">
        <div className="mx-auto w-full max-w-[300px] md:max-w-none">
          <StudioLivePicture
            doc={api.doc}
            spec={api.spec}
            assets={assets}
            look={look}
            version={api.version}
            label={ts("previewAlt")}
            centerMm={centers ? (view == null ? auto : centers[view]) : undefined}
          />
        </div>
        {centers ? (
          <div role="group" aria-label={ts("viewLabel")} className="flex gap-1 self-center rounded-[11px] bg-(--soft) p-1">
            {(["viewLeft", "viewFront", "viewRight"] as const).map((k, i) => (
              <button
                key={k}
                type="button"
                data-studio-view={i}
                aria-pressed={view === i}
                onClick={() => setView(i as 0 | 1 | 2)}
                className={`min-h-10 rounded-lg px-4 text-sm font-bold ${view === i ? "bg-white shadow-sm" : "text-(--muted)"}`}
              >
                {ts(k)}
              </button>
            ))}
          </div>
        ) : null}
        {host ? (
          <>
            <StudioHostInkNote api={api} />
            <StudioHostChoice api={api} />
          </>
        ) : hasColorChoice(colorChoices) ? (
          <OptionPicker
            title={pillow ? studioPillowT(api.lang)("fabric") : ts("color")}
            chips={pillow}
            options={colorChoices.map((c) => ({
              ...c,
              disabledLabel: shopT("optionOutOfStock", { name: c.label }),
            }))}
            value={api.variant?.id ?? ""}
            onChange={(k) => api.setVariant(k)}
          />
        ) : null}
        {pillow && !host ? <StudioPillowNotes api={api} /> : null}
      </div>

      <div className="flex min-w-0 flex-col gap-4 md:col-start-2">
        {pillow ? <StudioPillowSides api={api} block /> : null}
        {slots.length === 0 ? <p className="m-0 text-sm text-(--muted2)">{pillow && api.doc.surfaces.find((s) => s.id === api.spec.id)?.layers.length === 0 ? studioPillowT(api.lang)("backEmpty") : host && q.items.some((it) => it.code === "designEmpty") ? tc("blankCustomise") : ts("noSlots")}</p> : null}
        {layout && (canTurn || keptKeys.length > 0) ? null : keptNote}
        {layout && (canTurn || keptKeys.length > 0) ? (
          <div className="flex flex-col gap-2" data-studio-layout-switch>
            {canTurn ? (
            <div role="group" aria-label={ts("layoutLabel")} className="flex gap-1 rounded-[11px] bg-(--soft) p-1">
              {(["along", "across"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  data-studio-layout={k}
                  aria-pressed={layout === k}
                  onClick={() => (layout === k ? undefined : turn())}
                  className={`min-h-11 flex-1 rounded-lg px-3 text-sm font-bold ${layout === k ? "bg-white shadow-sm" : "text-(--muted)"}`}
                >
                  {ts(k === "along" ? "layoutAlong" : "layoutAcross")}
                </button>
              ))}
            </div>
            ) : null}
            {keptNote}
            {tooSmall && canTurn ? (
              <p role="status" className="m-0 flex flex-wrap items-center gap-x-2 rounded-xl bg-[#faf3dc] px-3 py-2 text-sm font-semibold text-[#7a6512]" data-studio-layout-advice>
                {ts("layoutTooSmall")}
                <button type="button" onClick={turn} className="min-h-9 font-extrabold underline">
                  {ts("layoutAlong")} →
                </button>
              </p>
            ) : null}
          </div>
        ) : null}
        <div className="flex flex-col gap-3">
          {slots.map((s) =>
            s.kind === "photo" ? (
              <PhotoSlot
                key={s.layerId}
                api={api}
                assets={assets}
                layer={layerOf(s.layerId) as StudioImageLayer}
                slots={slots.length}
                label={s.logo ? ts("slotLogo") : ts("slotPhoto", { n: s.index })}
              />
            ) : (
              <TextSlot
                key={s.layerId}
                label={s.field === "text" || !FIELD_LABEL[s.field] ? ts("slotText", { n: s.index }) : ts(FIELD_LABEL[s.field]!)}
                layer={layerOf(s.layerId) as StudioTextLayer}
                upright={layout === "across"}
                hint={host ? tc("writeHere") : undefined}
                onChange={(v) => api.updateDoc((d) => fitAllTextBoxes(setSlotText(d, s.layerId, v), "all"), `personalise:${s.layerId}`)}
              />
            ),
          )}
        </div>

        {q.red || q.yellow ? <StudioQualityList q={q} lang={api.lang} onPick={(it) => pickItem(it)} /> : null}

        {host ? (
          <StudioHostAction data-studio-personalise-continue onClick={go} disabled={q.blocks} note={red ? studioQualityMessage(red, api.lang).title : undefined}>
            {tc(api.item?.has3dPreview === false ? "toCheck" : "toCheck3d")}
            {price != null && !host.hidePrice ? ` · ${formatPrice(price, api.lang)}` : ""}
          </StudioHostAction>
        ) : null}
        <div className={host ? "" : "sticky bottom-0 z-10 -mx-4 flex flex-col gap-2 border-t border-(--line) bg-white px-4 py-3 md:static md:mx-0 md:border-0 md:p-0"}>
          {host ? null : (<>
          <button
            type="button"
            data-studio-personalise-continue
            onClick={go}
            disabled={q.blocks}
            title={q.blocks ? t("qualityBlocked") : undefined}
            className="shop-btn-dark flex min-h-13 items-center justify-center gap-2 rounded-xl bg-(--ink) px-5 py-3 text-[17px] font-extrabold text-white disabled:opacity-40"
          >
            <span>{ts("continue")}</span>
            {price != null ? <span className="font-bold opacity-80">· {formatPrice(price, api.lang)}</span> : null}
          </button>
          {q.blocks ? <span className="text-center text-xs font-bold text-[#a82e22]">{t("qualityBlocked")}</span> : null}
          </>)}
          <button
            type="button"
            data-studio-personalise-edit
            onClick={() => onEdit(null)}
            className={`flex min-h-12 flex-col items-center justify-center rounded-xl border-[1.5px] border-(--line2) px-4 py-1.5 font-bold ${host ? "mb-4 w-full" : ""}`}
          >
            <span>{ts("editMore")}</span>
            <span className="text-xs font-semibold text-(--muted)">{ts("editMoreSub")}</span>
          </button>
        </div>
      </div>

      {dialog ? (
        <StudioQualityDialog
          q={q}
          lang={api.lang}
          onPick={(it) => {
            setDialog(false);
            pickItem(it);
          }}
          onAccept={() => {
            setDialog(false);
            onContinue();
          }}
          onClose={() => setDialog(false)}
        />
      ) : null}
    </div>
  );
}

function TextSlot({ label, layer, upright, hint, onChange }: { label: string; /** In a field wiped out again. */ hint?: string; layer: StudioTextLayer | undefined; upright: boolean; onChange: (v: string) => void }) {
  // Upright on a thermos the Studio breaks the lines of a name itself: the field shows what was typed.
  const own: string = layer ? plainSlotText(layer, upright) : "";
  // A box that started with several lines stays a textarea: switching to an
  // <input> on the first keystroke (the sample's line break gone) lost the focus
  // and the rest of what the customer typed.
  const hasBreak: boolean = own.includes("\n");
  const [wasMultiline, setWasMultiline] = useState<boolean>(hasBreak);
  if (hasBreak && !wasMultiline) setWasMultiline(true);
  // A template sample shows as the hint until the customer types.
  const external: string = !layer || layer.placeholder ? "" : own;
  // Letters show at once from the field's own state; the document (and the
  // mug preview redrawn per letter) follows at low priority. A late document
  // value must not roll the field back: the text then appeared late and was
  // typed twice («anvi.mdanvi.md»).
  const [draft, setDraft] = useState(() => initSlotDraft(external));
  const synced = syncSlotDraft(draft, external);
  if (synced) setDraft(synced);
  if (!layer) return null;
  const value: string = (synced ?? draft).draft;
  const type = (v: string) => {
    setDraft((d) => ({ ...typeSlotDraft(d, v) }));
    startTransition(() => onChange(v));
  };
  const multiline: boolean = wasMultiline || hasBreak;
  // A template sample is selected on focus: typing replaces it instead of mixing into it.
  const selectSample = (e: { currentTarget: HTMLInputElement | HTMLTextAreaElement }) => {
    const el = e.currentTarget;
    // After the click's own caret placement (a select() right away is undone by mouseup).
    if (isTemplateWords(layer, upright)) window.requestAnimationFrame(() => el.select());
  };
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[13px] font-bold">{label}</span>
      {multiline ? (
        <textarea
          data-studio-slot-text={layer.bind ?? layer.id}
          value={value}
          placeholder={own.trim() ? own : hint}
          rows={Math.max(2, Math.min(4, own.split("\n").length))}
          maxLength={400}
          onFocus={selectSample}
          onChange={(e) => type(e.target.value)}
          className={`${inputCls} h-auto py-2`}
        />
      ) : (
        <input
          type="text"
          data-studio-slot-text={layer.bind ?? layer.id}
          value={value}
          placeholder={own.trim() ? own : hint}
          maxLength={400}
          onFocus={selectSample}
          onChange={(e) => type(e.target.value)}
          className={inputCls}
        />
      )}
    </label>
  );
}

/** A photo slot: picture with drag-to-frame, zoom, change. */
function PhotoSlot({ api, assets, layer, label, slots }: { api: StudioEditorApi; assets: StudioRenderAssets; layer: StudioImageLayer | undefined; label: string; /** Fields of this design. */ slots: number }) {
  const host = useStudioHost();
  const ts = studioStartT(api.lang);
  const input = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [tools, setTools] = useState(false);
  const tp = studioPhotoT(api.lang);
  const tc = constructorT(api.lang);
  const BOX = 128;
  const ratio: number = layer ? layer.w / layer.h : 1;
  const boxW: number = ratio >= 1 ? BOX : Math.round(BOX * ratio);
  const boxH: number = ratio >= 1 ? Math.round(BOX / ratio) : BOX;
  const pxPerMm: number = layer ? boxW / layer.w : 1;

  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx || !layer) return;
    const dpr: number = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(boxW * dpr);
    c.height = Math.round(boxH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#eef0f3";
    ctx.fillRect(0, 0, boxW, boxH);
    if (!layer.src) return;
    // The editor's renderer: the customer's adjustments (turn, colours, filter) show here too.
    drawLayerLocal(ctx, { ...layer, rotation: 0, mask: "rect", frame: undefined, opacity: undefined }, assets, { pxPerMm });
  }, [layer, assets, boxW, boxH, pxPerMm, api.version]);

  if (!layer) return null;
  const set = (patch: Partial<Pick<StudioImageLayer, "src" | "crop" | "fit">>, tag?: string) => api.updateDoc((d) => fitAllTextBoxes(setSlotPhoto(d, layer.id, patch), patch.src ? "all" : "none"), tag);
  // The whole picture with the product round it, or the place filled and the rest cut.
  const whole: boolean = layer.fit === "contain";
  const ownFile: boolean = layer.w >= api.spec.widthMm - 0.5 && layer.h >= api.spec.heightMm - 0.5;
  const offShape: boolean = ownFile && !!layer.src && Math.abs(orientedSize(layer.src).w / orientedSize(layer.src).h / (layer.w / layer.h) - 1) > 0.02;
  const zoomBy = (f: number) => set({ crop: { ...layer.crop, zoom: Math.max(1, Math.min(3, Math.round(layer.crop.zoom * f * 100) / 100)) } }, `zoom:${layer.id}`);
  const dpi: number | null = imageEffectiveDpi(layer);
  const lowRes: boolean = dpi != null && dpiLevel(dpi, photoDpiNorm(api.kind, api.spec.dpi)) === "low";
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setError(false);
    if (!(STUDIO_PHOTO_TYPES as readonly string[]).includes(f.type) || f.size > STUDIO_PHOTO_MAX_BYTES) {
      setError(true);
      return;
    }
    setBusy(true);
    try {
      const a = await api.assets.addFile(f);
      set({
        src: {
          localId: a.localId,
          naturalW: a.naturalW,
          naturalH: a.naturalH,
          mime: a.mime,
        },
        crop: { zoom: 1, ox: 0, oy: 0 },
      });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d || !layer.src) return;
    const dx: number = (e.clientX - d.x) / pxPerMm;
    const dy: number = (e.clientY - d.y) / pxPerMm;
    drag.current = { x: e.clientX, y: e.clientY };
    set({ crop: panCrop(layer, orientedSize(layer.src).w, orientedSize(layer.src).h, dx, dy) }, `crop:${layer.id}`);
  };
  const radius: string = layer.mask === "circle" ? "50%" : layer.mask === "rounded" ? "14px" : "6px";
  return (
    <div className="flex flex-col gap-2 rounded-2xl border-[1.5px] border-(--line) p-3" data-studio-slot-photo={layer.id}>
      <span className="text-[13px] font-bold">{label}</span>
      <div className="flex items-center gap-3">
        <span className="relative flex-none">
          <canvas
            ref={canvas}
            aria-label={ts("photoDragHint")}
            data-studio-slot-frame
            className="block touch-none select-none"
            style={{
              width: boxW,
              height: boxH,
              borderRadius: radius,
              cursor: layer.src ? "grab" : "default",
            }}
            onPointerDown={(e) => {
              if (!layer.src) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerMove={move}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
          />
          {layer.src ? (
            <span aria-hidden="true" className="pointer-events-none absolute bottom-1 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-bold whitespace-nowrap text-white">
              <Icon d={STUDIO_ICONS.move} size={12} />
              {ts("photoDragShort")}
            </span>
          ) : null}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <button
            type="button"
            disabled={busy}
            aria-busy={busy}
            onClick={() => input.current?.click()}
            className="flex min-h-11 items-center justify-center gap-2 rounded-xl border-[1.5px] border-(--line2) px-3 text-sm font-bold"
          >
            <Icon d={STUDIO_ICONS.images} size={18} />
            {layer.src ? ts("photoChange") : ts("photoPick")}
          </button>
          {/* Walk-in: a template may go without one of its photos (a photo layout does by itself). */}
          {host && !layer.src && slots > 1 && !isPhotoLayoutId(api.doc.templateId) ? (
            <button type="button" data-studio-slot-remove onClick={() => api.setDoc(removePhotoSpot(api.doc, layer.id))} className="min-h-11 text-sm font-semibold text-(--muted) underline">
              {tc("noPhoto")}
            </button>
          ) : null}
          {layer.src ? (
            <div className="flex flex-wrap items-end gap-1.5">
              <button type="button" aria-label={tp("zoomOut")} onClick={() => zoomBy(1 / 1.15)} disabled={layer.crop.zoom <= 1} className="flex h-11 w-11 flex-none items-center justify-center rounded-xl border-[1.5px] border-(--line2) text-lg font-bold disabled:opacity-40">
                −
              </button>
              {/* 320 px: no room between the buttons, so the slider takes its own row above them. */}
              <div className="min-w-0 flex-1 max-[359px]:order-first max-[359px]:basis-full">
                <Slider
                  label={ts("photoZoom")}
                  value={layer.crop.zoom}
                  min={1}
                  max={3}
                  step={0.05}
                  format={(v) => `${Math.round(v * 100)}%`}
                  onChange={(v) => set({ crop: { ...layer.crop, zoom: v } }, `zoom:${layer.id}`)}
                />
              </div>
              <button type="button" aria-label={tp("zoomIn")} onClick={() => zoomBy(1.15)} disabled={layer.crop.zoom >= 3} className="flex h-11 w-11 flex-none items-center justify-center rounded-xl border-[1.5px] border-(--line2) text-lg font-bold disabled:opacity-40">
                +
              </button>
            </div>
          ) : null}
        </div>
      </div>
      {host && layer.src ? (
        <Segmented
          label={tc("photoFit")}
          options={[
            { value: "contain", label: tc("photoWhole") },
            { value: "cover", label: tc("photoFill") },
          ]}
          value={whole ? "contain" : "cover"}
          onChange={(v) => set({ fit: v === "contain" ? "contain" : undefined, crop: { zoom: 1, ox: 0, oy: 0 } })}
        />
      ) : null}
      {host && offShape ? (
        <p role="status" className="m-0 rounded-xl bg-[#faf3dc] px-3 py-2 text-[13px] font-semibold text-[#6b5910]" data-studio-offshape={whole ? "contain" : "cover"}>
          {tc(whole ? "offShapeWhole" : "offShapeFill", { size: `${String(Math.round(api.spec.widthMm) / 10).replace(".", api.lang === "en" ? "." : ",")} × ${String(Math.round(api.spec.heightMm) / 10).replace(".", api.lang === "en" ? "." : ",")}` })}
        </p>
      ) : null}
      {layer.src ? <span className="text-xs text-(--muted)">{tp("frameHint")}</span> : null}
      {layer.src ? (
        <button
          type="button"
          aria-expanded={tools}
          onClick={() => setTools((v) => !v)}
          data-studio-photo-adjust
          className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border-[1.5px] px-3 text-sm font-bold ${tools ? "border-(--ink) bg-(--soft)" : "border-(--line2)"}`}
        >
          {tools ? null : <Icon d={STUDIO_ICONS.adjust} size={18} />}
          {tp(tools ? "adjustClose" : "adjustOpen")}
          {!tools && layer.src.edit ? <span className="rounded-full bg-[#e7f5ec] px-2 text-[11px] text-[#1f6b3c]">✓</span> : null}
        </button>
      ) : null}
      {layer.src && tools ? <StudioPhotoTools lang={api.lang} layer={layer} assets={assets} onSrc={(src, tag) => set({ src }, tag)} lowRes={lowRes} /> : null}
      {error ? (
        <span role="alert" className="text-xs font-bold text-[#a82e22]">
          {api.t("uploadFailed")}
        </span>
      ) : null}
      <input
        ref={input}
        type="file"
        accept={STUDIO_PHOTO_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          void onFile(f);
        }}
      />
    </div>
  );
}
