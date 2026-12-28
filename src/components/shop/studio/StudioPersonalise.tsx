"use client";

import { startTransition, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { formatPrice } from "@/lib/storefront/format";
import { STUDIO_PHOTO_MAX_BYTES, STUDIO_PHOTO_TYPES } from "@/lib/studio/assets";
import { panCrop, type StudioImageLayer, type StudioTextLayer } from "@/lib/studio/document";
import { imageEffectiveDpi, isFlatFileKind } from "@/lib/studio/document";
import { studioPhotoT } from "@/lib/studio/i18n.photo";
import { orientedSize } from "@/lib/studio/photoEdit";
import { fitAllTextBoxes } from "@/lib/studio/fonts";
import { studioStartT } from "@/lib/studio/i18n.start";
import { studioQuoteLine } from "@/lib/studio/productLine";
import { initSlotDraft, syncSlotDraft, typeSlotDraft } from "@/lib/studio/slotDraft";
import { mugTurnCenters } from "@/lib/studio/productMockup";
import { mugPhotoAdded, mugPhotoFills } from "@/lib/studio/mugViews";
import { isLeftToEditor, isTemplateWords, personaliseSlots, removePhotoSpot, setSlotPhoto, setSlotText, type StudioSlot } from "@/lib/studio/personalise";
import { drawLayerLocal, type StudioRenderAssets } from "@/lib/studio/render";
import { thermosTwinTemplateId } from "@/lib/studio/tallTemplates";
import { instantiateStudioTemplate, studioTemplateById } from "@/lib/studio/templates";
import { canBringBack, turnThermosDoc } from "@/lib/studio/turnThermos";
import { studioPillowT } from "@/lib/studio/i18n.pillow";
import { pillowSideDoc, pillowSides } from "@/lib/studio/pillow";
import { photoDpiNorm, studioQualityMessage } from "@/lib/studio/quality";
import { plainSlotText } from "@/lib/studio/thermosText";
import { docThermosLayout, type ThermosLayout } from "@/lib/thermos/thermosPrint";
import type { StudioEditorApi } from "./StudioApp";
import { ConstructorTitle } from "@/components/constructor/ConstructorFrame";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { StudioHostAction, StudioHostChoice, StudioHostInkNote, StudioHostUndo, useStudioHost, useStudioQuote } from "./StudioHost";
import { StudioPillowFormat, StudioPillowSides } from "./StudioPillowSides";
import { StudioPuzzleEdgeNote, StudioPuzzleFormat } from "./StudioPuzzleFormat";
import { PICTURE_ASPECT, StudioLivePicture, useStableAssets, useStudioProductLook } from "./StudioProductPicture";
import { StudioLive3DLazy } from "./StudioLive3DLazy";
import { useIsMagicMug } from "./StudioMugViewBar";
import { MUG_3D_GLB_ENABLED, MUG_GLB_URL } from "@/lib/mug/mugGlbConfig";
import { use3dAvailable } from "@/lib/studio/webgl";
import { StudioQualityDialog, StudioQualityList, useStudioQuality } from "./StudioQuality";
import { StudioPhotoTools } from "./StudioPhotoTools";
import { dpiLevel } from "./StudioPanels";
import { isPhotoLayoutId } from "@/lib/studio/walkInPrint";
import { FIELD_LABEL, StudioKeptNote } from "./StudioKeptNote";
import { Icon, STUDIO_ICONS, Segmented, Slider, inputCls } from "./StudioUi";

/**
 * «Personalizează» (Studio v2): after a template, only its slots — photos
 * (change, zoom, drag to frame), name, date, other texts — next to a live
 * picture of the product. «Continuă» goes to «Verifică designul» (red quality
 * items block it, yellow ones are accepted in the dialog); «Editare avansată»
 * opens the full editor. One column on phones, actions pinned at the bottom.
 */

export function StudioPersonalise({
  api,
  onEdit,
  onContinue,
  note = null,
}: {
  api: StudioEditorApi;
  /** Full editor (optionally with a layer selected). */
  onEdit: (layerId?: string | null) => void;
  onContinue: () => void;
  /** Said once about the file just opened (a PDF of several pages). */
  note?: string | null;
}) {
  const ts = studioStartT(api.lang);
  const tc = constructorT(api.lang);
  const walkIn = useStudioHost()?.walkIn;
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
  const W: number = api.spec.widthMm;
  const layers = api.doc.surfaces[0]?.layers;
  // «Спереди»: the best view of the design as it is now (a photo added here moves it); «Слева» / «Справа»
  // a quarter turn either side of the middle of the wrap. The same points as on «Проверка».
  const centers: [number, number, number] | null = useMemo(() => (radiusMm && W > 0 ? mugTurnCenters(layers ?? [], W, radiusMm) : null), [radiusMm, layers, W]);
  // Opens turned to the front of the design as the step opens.
  const [opening] = useState<number>(() => centers?.[1] ?? W / 2);
  // The last turn asked for, with the wrap point as it was then: typing or framing a photo does not turn the
  // mug, a button pressed again (after a turn by hand) turns it back (`n`).
  const [aim, setAim] = useState<{ view: 0 | 1 | 2; mm: number; n: number } | null>(null);
  const aimAt = (view: 0 | 1 | 2, mm: number) => setAim((t) => ({ view, mm, n: (t?.n ?? 0) + 1 }));
  // A photo put into a spot (or changed): the front moves with the design, the mug turns there once.
  const photos: string = mugPhotoFills(layers ?? []);
  const [seenPhotos, setSeenPhotos] = useState<string>(photos);
  if (photos !== seenPhotos) {
    setSeenPhotos(photos);
    if (centers && mugPhotoAdded(seenPhotos, photos)) aimAt(1, centers[1]);
  }
  const view: 0 | 1 | 2 | null = aim?.view ?? null;
  // A mug with a 3D model: the live 3D of «Verifică» in place of the drawing (the drawing stays without WebGL).
  const can3d: boolean = use3dAvailable();
  const mug3d: boolean = api.kind === "mug" && api.item?.has3dPreview !== false && can3d;
  // A heat-changing mug: shown hot (the print), as «Verifică» opens it.
  const magicMug: boolean = useIsMagicMug(api);
  // The 3D turns to the same wrap points as the drawing.
  const viewRequest = useMemo(() => (!aim || W <= 0 ? null : { u: aim.mm / W, n: aim.n }), [aim, W]);
  const openingU: number | undefined = centers && W > 0 ? opening / W : undefined;
  // Fetch the mug model while the 3D code loads (they come one after the other otherwise).
  useEffect(() => {
    if (mug3d && MUG_3D_GLB_ENABLED) void fetch(MUG_GLB_URL).catch(() => undefined);
  }, [mug3d]);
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
  const tooSmall: boolean = layout === "across" && q.items.some((it) => it.code === "textUprightSmall");
  const turn = () => {
    if (!canTurn) return;
    const fresh = twin ? instantiateStudioTemplate(twin, api.kind, api.specs, api.lang, {}, api.productColor) : null;
    api.setDoc(fitAllTextBoxes(turnThermosDoc(api.doc, fresh, api.productColor), "all", api.specs));
  };
  /** A finding: to the editor, or — on a cushion — to the fields of the side it is on. */
  const pickItem = (it: { layerId?: string; surfaceId?: string; code: string }) => {
    if (pillow && it.surfaceId) {
      const there: boolean = it.surfaceId === api.spec.id;
      api.setSurface(it.surfaceId);
      if (!there || it.code === "photoEmpty" || it.code === "textPlaceholder" || it.code === "nameEmpty") return;
    }
    onEdit(it.layerId ?? null);
  };
  const keptNote: ReactNode = <StudioKeptNote api={api} />;
  const layerOf = (id: string) => api.doc.surfaces.flatMap((s) => s.layers).find((l) => l.id === id);

  return (
    <div
      ref={root}
      className="mx-auto grid w-full max-w-[1180px] items-start gap-4 px-4 pt-3 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] md:grid-rows-[auto_1fr] md:gap-x-8 md:gap-y-4 md:px-6 md:py-6"
      data-studio-personalise
    >
      <div className="flex min-w-0 flex-col gap-1 md:col-start-2 md:row-start-1">
        
            <div className="flex items-start justify-between gap-3">
              <ConstructorTitle title={tc("customiseTitle")} lead={tc("customiseLead")} />
              <StudioHostUndo api={api} />
            </div>
            {note ? <p role="status" className="m-0 mt-1 rounded-xl bg-[#faf3dc] px-3 py-2 text-sm font-semibold text-[#7a6512]">{note}</p> : null}
          
      </div>
      {/* Phones: title, a compact picture, then the form; desktop: picture on the left, sticky. */}
      <div className="flex min-w-0 flex-col gap-3 md:sticky md:top-4 md:col-start-1 md:row-span-2 md:row-start-1">
        <div className="mx-auto w-full max-w-[300px] md:max-w-none">
          {mug3d ? (
            <div
              className="relative w-full overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_50%_40%,#ffffff_0%,#eef1f5_100%)]"
              style={{ aspectRatio: String(PICTURE_ASPECT.mug) }}
              data-studio-personalise-3d
            >
              <StudioLive3DLazy
                kind={api.kind}
                item={api.item}
                spec={api.spec}
                doc={api.doc}
                renderAssets={api.renderAssets}
                version={api.version}
                interactive
                viewRequest={viewRequest}
                openingU={openingU}
                mugFill={0.8}
                magic={magicMug ? "hot" : null}
                className="h-full w-full"
                style={{ position: "absolute", inset: 0 }}
              />
            </div>
          ) : (
            <StudioLivePicture
              doc={api.doc}
              spec={api.spec}
              assets={assets}
              look={look}
              version={api.version}
              label={ts("previewAlt")}
              centerMm={centers ? (aim?.mm ?? opening) : undefined}
            />
          )}
        </div>
        {centers ? (
          <div role="group" aria-label={ts("viewLabel")} className="flex gap-1 self-center rounded-[11px] bg-(--soft) p-1">
            {(["viewLeft", "viewFront", "viewRight"] as const).map((k, i) => (
              <button
                key={k}
                type="button"
                data-studio-view={i}
                aria-pressed={view === i}
                onClick={() => {
                  // Pressed again after a turn by hand: turns back.
                  if (centers) aimAt(i as 0 | 1 | 2, centers[i]!);
                }}
                className={`min-h-10 rounded-lg px-4 text-sm font-bold ${view === i ? "bg-white shadow-sm" : "text-(--muted)"}`}
              >
                {ts(k)}
              </button>
            ))}
          </div>
        ) : null}
        
            <StudioHostInkNote api={api} />
            {isFlatFileKind(api.kind) ? <StudioPuzzleEdgeNote api={api} /> : null}
            <StudioHostChoice api={api} />
          
        
      </div>

      <div className="flex min-w-0 flex-col gap-4 md:col-start-2">
        {pillow ? <StudioPillowFormat api={api} /> : null}
        {pillow ? <StudioPillowSides api={api} block /> : null}
        {isFlatFileKind(api.kind) ? <StudioPuzzleFormat api={api} heartNote={false} /> : null}
        {slots.length === 0 ? <p className="m-0 text-sm text-(--muted2)">{pillow && api.doc.surfaces.find((s) => s.id === api.spec.id)?.layers.length === 0 ? studioPillowT(api.lang)("backEmpty") : q.items.some((it) => it.code === "designEmpty") ? tc("blankCustomise") : ts("noSlots")}</p> : null}
        {layout && (canTurn || api.doc.kept) ? null : keptNote}
        {layout && (canTurn || api.doc.kept) ? (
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
                hint={tc("writeHere")}
                onChange={(v) => api.updateDoc((d) => fitAllTextBoxes(setSlotText(d, s.layerId, v), "all", api.specs), `personalise:${s.layerId}`)}
              />
            ),
          )}
        </div>

        {q.red || q.yellow ? <StudioQualityList q={q} lang={api.lang} onPick={(it) => pickItem(it)} /> : null}

        <StudioHostAction data-studio-personalise-continue onClick={go} disabled={q.blocks} note={red ? studioQualityMessage(red, api.lang).title : undefined}>
            {tc(api.item?.has3dPreview === false ? "toCheck" : "toCheck3d")}
            {price != null && !walkIn?.hidePrice ? ` · ${formatPrice(price, api.lang)}` : ""}
          </StudioHostAction>
        <div className="">
          
          <button
            type="button"
            data-studio-personalise-edit
            onClick={() => onEdit(null)}
            className={`flex min-h-12 flex-col items-center justify-center rounded-xl border-[1.5px] border-(--line2) px-4 py-1.5 font-bold ${"mb-4 w-full"}`}
          >
            <span>{ts("editMore")}</span>
            <span className="text-xs font-semibold text-(--muted)">{ts(layers?.some(isLeftToEditor) ? "editMoreTexts" : "editMoreSub")}</span>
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
  const set = (patch: Partial<Pick<StudioImageLayer, "src" | "crop" | "fit">>, tag?: string) => api.updateDoc((d) => fitAllTextBoxes(setSlotPhoto(d, layer.id, patch), patch.src ? "all" : "none", api.specs), tag);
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
          {!layer.src && slots > 1 && !isPhotoLayoutId(api.doc.templateId) ? (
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
      {layer.src ? (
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
      {offShape ? (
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
