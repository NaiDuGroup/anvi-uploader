"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ShopLang } from "@/lib/storefront/i18n";
import { STUDIO_PHOTO_MAX_BYTES, STUDIO_PHOTO_TYPES } from "@/lib/studio/assets";
import { addLayer, emptyStudioDoc, isFlatFileKind, type StudioDoc, type StudioImageSrc, type StudioKind } from "@/lib/studio/document";
import { captionsAtHome } from "@/lib/studio/textFit";
import { fitAllTextBoxes, loadTextFonts, measureText, onStudioFontsLoaded } from "@/lib/studio/fonts";
import { studioShopT } from "@/lib/studio/i18n.shop";
import { studioPillowT } from "@/lib/studio/i18n.pillow";
import { studioStartT } from "@/lib/studio/i18n.start";
import { PILLOW_FRONT_ID, applyTemplateToSide, pillowSides } from "@/lib/studio/pillow";
import { pdfPagePicture } from "@/lib/studio/pdfPicture";
import { newImageLayer } from "@/lib/studio/layerFactory";
import { orientedSize, photoEditKey } from "@/lib/studio/photoEdit";
import { pillowToFormat } from "@/lib/studio/pillowFormat";
import { PHOTO_LAYOUTS, photoLayoutsFor } from "@/lib/studio/photoLayouts";
import { keepName, withKeptName } from "@/lib/studio/keptName";
import { fillStarterPhotos, followDocName, nameInDoc, renameInDoc, orderTemplatesForPhotos, templatePhotoSlots, starterWithPhotos, switchTemplateKeepTyped, type NameBeside, type StudioStarter } from "@/lib/studio/personalise";
import { drawLayerLocal, type StudioRenderAssets } from "@/lib/studio/render";
import { type StudioFields } from "@/lib/studio/smartFields";
import { docThermosLayout } from "@/lib/thermos/thermosPrint";
import { isNearWhite } from "@/lib/studio/contrast";
import { use3dAvailable } from "@/lib/studio/webgl";
import { mugUsesGlb } from "@/lib/mug/mugGlbConfig";
import { evaluateStudioQuality } from "@/lib/studio/quality";
import { initialSurfaceBases, pillowFormatOf, pillowSpecs, puzzleSpecs, thermosSpecs, type StudioSurfaceSpec } from "@/lib/studio/surfaces";
import {
  STUDIO_INDUSTRIES,
  STUDIO_INDUSTRY_LABELS,
  STUDIO_OCCASION_LABELS,
  instantiateStudioTemplate,
  isUprightTemplate,
  studioTemplateById,
  studioOccasionsFor,
  studioTemplatesFor,
  fitsBody,
  type StudioIndustry,
  type StudioOccasion,
  type StudioTemplate,
} from "@/lib/studio/templates";
import type { StudioEditorApi } from "./StudioApp";
import { hasColorChoice, studioColorChoices } from "@/lib/studio/variantColors";
import { OptionPicker } from "../ProductBits";
import { UploadIcon } from "../ShopIcons";
import { StudioPillowFormat, StudioPillowNotes } from "./StudioPillowSides";
import { StudioPuzzleFormat } from "./StudioPuzzleFormat";
import { studioFlatT } from "@/lib/studio/i18n.puzzle";
import { StudioDesignerCard } from "./StudioDesignerCard";
import { ConstructorTitle } from "@/components/constructor/ConstructorFrame";
import { formatPrice } from "@/lib/storefront/format";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { studioViewsT } from "@/lib/studio/i18n.views";
import { studioVariantChoiceKind } from "@/lib/studio/verifyChecklist";
import { studioQuoteLine } from "@/lib/studio/productLine";
import { useShopLang } from "../ShopLangProvider";
import { StudioHostAction, useStudioHost, useStudioQuote } from "./StudioHost";
import { PICTURE_BG, cachedPicture, galleryInkColor, galleryLook, gallerySpecs, pictureSize, picturesDrawn, withGallerySampleArt, withGallerySampleQr, queuePicture, thumbAspect, useStableAssets, useStudioProductLook, type StudioProductLook } from "./StudioProductPicture";
import { useMugShots, wantMugShots, type MugShotsState } from "./mugShots";
import { Icon, STUDIO_ICONS, inputCls } from "./StudioUi";

/** A template as a fresh document for this product, with the customer's details and measured text boxes. */
export async function studioDocFromTemplate(
  tpl: StudioTemplate,
  kind: StudioKind,
  specs: readonly StudioSurfaceSpec[],
  lang: ShopLang,
  fields: StudioFields,
  productColor?: string | null,
): Promise<{ doc: StudioDoc; fontsReady: boolean }> {
  const doc = instantiateStudioTemplate(tpl, kind, specs, lang, fields, productColor);
  const fontsReady: boolean = await loadTextFonts(doc.surfaces.flatMap((s) => s.layers).filter((l) => l.kind === "text"));
  return { doc: fitAllTextBoxes(doc, "all", specs), fontsReady };
}

/** The customer's photos over the whole print area («cover»), ready to pan / zoom. */
function photoOnlyDoc(kind: StudioKind, productSpecs: readonly StudioSurfaceSpec[], photo: StudioImageSrc, whole = false): StudioDoc {
  // Thermos: a tall picture stands on it, a wide one lies along it.
  // Cushion: a ready picture is shown whole, so it takes the format of its shape.
  // Puzzle, mouse pad: lying or upright as the photo is, and the photo fills it (a puzzle has no white edge).
  const portrait: boolean = orientedSize(photo).h > orientedSize(photo).w;
  const specs =
    kind === "thermos"
      ? thermosSpecs(productSpecs, photo.naturalH > photo.naturalW * 1.5 ? "across" : "along")
      : kind === "pillow" && whole
        ? pillowSpecs(productSpecs, pillowFormatOf({ widthMm: photo.naturalW, heightMm: photo.naturalH }))
        : isFlatFileKind(kind)
          ? puzzleSpecs(productSpecs, portrait ? "tall" : "wide")
          : productSpecs;
  const d = emptyStudioDoc(kind, initialSurfaceBases(specs));
  const s = d.surfaces[0]!;
  const layer = { ...newImageLayer(s, photo), x: 0, y: 0, w: s.widthMm, h: s.heightMm, rotation: 0, ...(whole && !isFlatFileKind(kind) ? { fit: "contain" as const } : {}) };
  return addLayer(d, s.id, layer);
}

/** What a thumbnail shows: the template with the customer's details and photos. */
interface ThumbInput {
  kind: StudioKind;
  specs: readonly StudioSurfaceSpec[];
  lang: ShopLang;
  fields: StudioFields;
  photos: readonly StudioImageSrc[];
  assets: StudioRenderAssets;
  look: StudioProductLook;
  productColor: string | null;
  /** The shared 3D mug (`off`: other products, no WebGL, a mug without the model). */
  shots: MugShotsState;
}

/** The template as the customer's document (thumbnail and pick share it). */
async function starterDoc(tpl: StudioTemplate | null, i: Pick<ThumbInput, "kind" | "specs" | "lang" | "fields" | "photos" | "productColor">): Promise<{ doc: StudioDoc; fontsReady: boolean }> {
  if (!tpl) return { doc: photoOnlyDoc(i.kind, i.specs, i.photos[0]!), fontsReady: true };
  const r = await studioDocFromTemplate(tpl, i.kind, i.specs, i.lang, i.fields, i.productColor);
  return { doc: starterWithPhotos(r.doc, i.photos, { hasLogo: !!i.fields.logo }, (d) => fitAllTextBoxes(d, "all", i.specs)), fontsReady: r.fontsReady };
}

/**
 * Picture of a template on the product (mug front, pen barrel, cover) with
 * the customer's photos and name; drawn once it scrolls into view, through
 * the render queue, cached by template / photos / details / product look.
 */
function TemplateThumb({ tpl, input }: { tpl: StudioTemplate | null; input: ThumbInput }) {
  const inHost: boolean = useStudioHost() != null;
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const [cssW, setCssW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      const id = window.setTimeout(() => setVisible(true), 0);
      return () => window.clearTimeout(id);
    }
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setVisible(true), { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (visible && ref.current) setCssW(ref.current.clientWidth);
  }, [visible]);
  // Bumps when a font file arrives after the picture was drawn with a fallback.
  const [fontsEpoch, setFontsEpoch] = useState(0);
  const { kind, specs, lang, fields, photos, assets, look, productColor, shots } = input;
  const size = cssW > 0 ? pictureSize(cssW, thumbAspect(kind)) : null;
  const key: string = [tpl?.id ?? "photo", inHost ? "h" : "", lang, look.key, kind === "pillow" || isFlatFileKind(kind) ? `${specs[0]!.widthMm}x${specs[0]!.heightMm}` : "", photos.map((p) => `${p.localId ?? p.key}${p.edit ? `~${photoEditKey(p.edit)}` : ""}`).join(","), JSON.stringify(fields), size ? `${size.w}x${size.h}` : "-", fontsEpoch].join("|");
  const [shown, setShown] = useState<{ key: string; url: string; interim: boolean } | null>(null);
  const url: string | null = (shown?.key === key ? shown.url : null) ?? cachedPicture(key) ?? shown?.url ?? null;
  useEffect(() => {
    if (!visible || !size) return;
    const kept: string | null = cachedPicture(key);
    if (kept) {
      // Mugs: the picture that was here stays while the 3D starts again for the next one (back on this step, a new name).
      if (shots === "off" || shown?.key === key) return;
      let gone = false;
      void Promise.resolve().then(() => !gone && setShown({ key, url: kept, interim: false }));
      return () => {
        gone = true;
      };
    }
    // The 3D is not there (first time, or its context was lost): a picture with a mug stays until the next one.
    if (shots === "loading" && shown && !shown.interim) return wantMugShots();
    let cancelled = false;
    let off: (() => void) | null = null;
    void queuePicture(
      key,
      async () => {
        const r = await starterDoc(tpl, { kind, specs, lang, fields, photos, productColor });
        if (!r.fontsReady && !cancelled) off = onStudioFontsLoaded(() => setFontsEpoch((n) => n + 1));
        // An empty QR shows a sample code; only photo / logo spots are grey «+».
        return withGallerySampleQr(photos.length ? r.doc : withGallerySampleArt(captionsAtHome(r.doc, measureText)));
      },
      // The gallery shows a template filled in with its samples, also where they are not printed.
      { w: size.w, h: size.h, spec: { ...specs[0]!, walkIn: false }, assets, look, isCancelled: () => cancelled, turnToContent: photos.length > 0, placeholders: inHost, ...(kind === "mug" ? { mugThumb: shots === "off" ? ("drawn" as const) : ("3d" as const) } : {}) },
    ).then((u) => {
      if (!cancelled && u) setShown({ key, ...u });
    });
    // The 3D code and model come after the flat wraps of the thumbnails on screen.
    if (shots === "loading") void picturesDrawn().then(() => !cancelled && wantMugShots());
    return () => {
      cancelled = true;
      off?.();
    };
    // `key` covers the inputs; the objects themselves change identity more often.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, key, shots]);
  return (
    <span
      ref={ref}
      data-studio-thumb={tpl?.id ?? "photo"}
      data-studio-thumb-wait={shown?.interim && shown.url === url ? "" : undefined}
      className="block w-full overflow-hidden rounded-lg"
      style={{ aspectRatio: String(thumbAspect(kind)), background: PICTURE_BG }}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- generated data URL
        <img src={url} alt="" className="h-full w-full object-contain" />
      ) : null}
    </span>
  );
}

/** Where white is not printed (a gold mug): the templates whose texts cannot be read there come last. */
function readableFirst(list: readonly StudioTemplate[], kind: StudioKind, specs: readonly StudioSurfaceSpec[], productColor: string | null): StudioTemplate[] {
  if (!specs[0]?.whiteAs) return [...list];
  const faint = (tpl: StudioTemplate): boolean =>
    evaluateStudioQuality(instantiateStudioTemplate(tpl, kind, specs, "ro", {}, productColor), specs.map((s) => ({ ...s, walkIn: false })), { productColorHex: productColor }).some((i) => i.code === "lowContrast" || i.code === "qrContrast");
  const marked = list.map((tpl) => ({ tpl, faint: faint(tpl) }));
  return [...marked.filter((x) => !x.faint), ...marked.filter((x) => x.faint)].map((x) => x.tpl);
}

/** `TemplateGrid.picked`: the customer's photo alone, no template. */
export const PHOTO_ONLY = "photo";

export type Filter = { photo?: boolean; occasion?: StudioOccasion; industry?: StudioIndustry };

function TemplateFilters({ lang, occasions, filter, onFilter }: { lang: ShopLang; occasions: readonly StudioOccasion[]; filter: Filter; onFilter: (f: Filter) => void }) {
  const t = studioShopT(lang);
  const chip = (on: boolean) =>
    `min-h-11 flex-none rounded-full border-[1.5px] px-3.5 text-[13px] font-bold whitespace-nowrap ${on ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white text-(--ink)"}`;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-xs font-bold text-(--muted)">{t("filterOccasion")}</span>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          <button type="button" className={chip(!filter.occasion && !filter.industry)} onClick={() => onFilter({})}>
            {t("filterAll")}
          </button>
          {occasions.map((o) => (
            <button key={o} type="button" aria-pressed={filter.occasion === o} className={chip(filter.occasion === o)} onClick={() => onFilter({ occasion: o })}>
              {STUDIO_OCCASION_LABELS[o][lang]}
            </button>
          ))}
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-xs font-bold text-(--muted)">{t("filterIndustry")}</span>
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {STUDIO_INDUSTRIES.map((o) => (
            <button key={o} type="button" aria-pressed={filter.industry === o} className={chip(filter.industry === o)} onClick={() => onFilter({ industry: o })}>
              {STUDIO_INDUSTRY_LABELS[o][lang]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function TemplateGrid({
  api,
  fields,
  filter,
  onPick,
  columns,
  photos = [],
  onPhotoOnly,
  last,
  ownWayFirst = false,
  occasion = null,
  picked,
  layouts = false,
}: {
  api: StudioEditorApi;
  fields: StudioFields;
  filter: Filter;
  onPick: (tpl: StudioTemplate) => void;
  columns: string;
  /** The customer's photos, shown in every template. */
  photos?: readonly StudioImageSrc[];
  /** «Doar fotografia ta» card (first, when there is a photo). */
  onPhotoOnly?: () => void;
  /** Last tile (start screen: «Îl facem noi pentru tine», the designer request). */
  last?: ReactNode;
  /** Thermos, in the editor: the group the design belongs to comes first. */
  ownWayFirst?: boolean;
  /** These templates first (opened from a seasonal page). */
  occasion?: StudioOccasion | null;
  /** In a host: the template marked for «Далее» (`PHOTO_ONLY`: the photo alone), not only the one the document is made of. */
  picked?: string | null;
  /** On a walk-in page: the old photo layouts first (`photoLayouts.ts`); anvi.md's gallery does not have them. */
  layouts?: boolean;
}) {
  const t = studioShopT(api.lang);
  const ts = studioStartT(api.lang);
  const look = useStudioProductLook(api);
  const assets = useStableAssets(api.renderAssets);
  const forHost: boolean = picked !== undefined;
  const shape = api.specs[0]?.shape;
  const list = useMemo(() => {
    const own: StudioTemplate[] = layouts && !filter.occasion ? photoLayoutsFor(api.kind) : [];
    // The heart puzzle: only the templates laid out for the heart.
    const found: StudioTemplate[] = [...own, ...studioTemplatesFor(api.kind, { ...filter, body: api.productColor }, shape)];
    const all = orderTemplatesForPhotos(filter.photo ? found.filter((x) => templatePhotoSlots(x, api.kind).photos > 0) : found, api.kind, photos.length, forHost && !!fields.name);
    const fit = readableFirst(all, api.kind, api.specs, api.productColor);
    return occasion ? [...fit.filter((x) => x.occasion === occasion), ...fit.filter((x) => x.occasion !== occasion)] : fit;
  }, [api.kind, api.specs, api.productColor, filter, photos.length, occasion, forHost, layouts, fields.name, shape]);
  // Mugs: on the same 3D mug as «Оформление», where that one shows it.
  const can3d: boolean = use3dAvailable();
  const shots: MugShotsState = useMugShots(can3d && api.kind === "mug" && api.item?.has3dPreview !== false && look.mug != null && mugUsesGlb(look.mug.shape));
  // Notebook / mug / pen / thermos: thumbnails on a white sheet / product, inks for a light surface (the pick still takes the real colour).
  const input: ThumbInput = { kind: api.kind, specs: gallerySpecs(api.kind, api.specs), lang: api.lang, fields, photos, assets, look: galleryLook(look), productColor: galleryInkColor(api.kind, api.productColor), shots };
  if (list.length === 0) return <p className="m-0 py-6 text-center text-sm text-(--muted2)">{t("noTemplates")}</p>;
  const markCls: string = picked !== undefined ? "border-(--gold) shadow-[0_0_0_1px_var(--gold)]" : "border-(--ink)";
  const photoOnly: ReactNode =
    // Cushion / puzzle / mouse pad: «Photo, full size» is the first template already.
    photos.length && onPhotoOnly && api.kind !== "pillow" && !isFlatFileKind(api.kind) && !filter.occasion && !filter.industry ? (
      <li className="min-w-0">
        <button type="button" onClick={onPhotoOnly} data-studio-template="photo" {...(picked !== undefined ? { "aria-pressed": picked === PHOTO_ONLY } : {})} className={`flex w-full flex-col gap-1.5 rounded-xl border-[1.5px] p-1.5 text-left ${picked === PHOTO_ONLY ? markCls : "border-transparent hover:border-(--line2)"}`}>
          <TemplateThumb tpl={null} input={input} />
          <span className="truncate px-0.5 text-[13px] font-bold">{ts("photoOnly")}</span>
        </button>
      </li>
    ) : null;
  // Cushion: the document's template is the front's.
  const current: string | null = picked !== undefined ? picked : api.kind === "pillow" && api.spec.id !== PILLOW_FRONT_ID ? null : api.doc.templateId;
  const tile = (tpl: StudioTemplate): ReactNode => (
    <li key={tpl.id} className="min-w-0">
      <button
        type="button"
        onClick={() => onPick(tpl)}
        data-studio-template={tpl.id}
        aria-pressed={current === tpl.id}
        className={`flex w-full flex-col gap-1.5 rounded-xl border-[1.5px] p-1.5 text-left ${current === tpl.id ? markCls : "border-transparent hover:border-(--line2)"}`}
      >
        <TemplateThumb tpl={tpl} input={input} />
        <span className="truncate px-0.5 text-[13px] font-bold">{tpl.name[api.lang]}</span>
      </button>
    </li>
  );
  const lastTile: ReactNode = last ? <li className="min-w-0 p-1.5">{last}</li> : null;
  const grid = `m-0 grid list-none gap-3 p-0 ${columns}`;
  if (api.kind === "thermos") {
    // Two ways to print on it: along the thermos, or standing upright for short texts.
    return (
      <div className="flex min-w-0 flex-col gap-5">
        {(ownWayFirst && docThermosLayout(api.doc) === "across" ? (["across", "along"] as const) : (["along", "across"] as const)).map((way) => (
          <section key={way} className="flex min-w-0 flex-col gap-2" data-studio-template-group={way}>
            <div className="flex flex-col">
              <h3 className="m-0 text-base font-extrabold">{ts(way === "along" ? "groupAlong" : "groupAcross")}</h3>
              <p className="m-0 text-xs text-(--muted)">{ts(way === "along" ? "groupAlongHint" : "groupAcrossHint")}</p>
            </div>
            <ul className={grid}>
              {way === "along" ? photoOnly : null}
              {list.filter((x) => isUprightTemplate(x) === (way === "across")).map(tile)}
              {way === "across" ? lastTile : null}
            </ul>
          </section>
        ))}
      </div>
    );
  }
  return (
    <ul className={grid}>
      {photoOnly}
      {list.map(tile)}
      {lastTile}
    </ul>
  );
}

/** Name typed on the start screen, settled (thumbnails redraw once typing pauses). */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * Start screen (Main / StartPhone mockups + Studio v2 «Fă-o a ta»): the
 * customer's photos and name first — every template thumbnail shows them on
 * the product — then templates by occasion or industry; a ready design over
 * the whole area or a blank page for the full editor.
 */
export function StudioStartScreen({
  api,
  fields,
  starter: starterNow,
  onStarter,
  onStart: start,
  onNext,
  occasion = null,
}: {
  api: StudioEditorApi;
  fields: StudioFields;
  /** Photos and name typed here (kept by the page while the customer goes back and forth). */
  starter: StudioStarter;
  /** Updates from the current value (an upload finishing must not undo a name typed meanwhile). */
  onStarter: (update: (s: StudioStarter) => StudioStarter) => void;
  /** The document to work on (fresh id) and where to go: the short form after a template, else the editor. */
  onStart: (doc: StudioDoc, next: "personalise" | "edit", /** Said on the next screen. */ note?: string) => void;
  /** On with the design as it is (its template was not changed). */
  onNext: () => void;
  occasion?: StudioOccasion | null;
}) {
  const ts = studioStartT(api.lang);
  const thermos: boolean = api.kind === "thermos";
  // The customer comes back here: a name changed or wiped out in the design since is the field's too.
  const nameLive: string | null = nameInDoc(api.doc);
  const [nameAt, setNameAt] = useState<NameBeside>(() => ({ seen: nameLive, take: nameLive, before: nameLive ?? starterNow.name.trim() }));
  const typedNow: string = nameAt.take != null && nameAt.take !== starterNow.inDoc ? nameAt.take : starterNow.name;
  const { take: nameDoc, before: nameBefore } = followDocName(nameAt, nameLive, typedNow) ?? nameAt;
  if (nameLive !== nameAt.seen) setNameAt({ seen: nameLive, take: nameDoc, before: nameBefore });
  const stale: boolean = nameDoc != null && nameDoc !== starterNow.inDoc;
  const starter: StudioStarter = stale ? { ...starterNow, name: nameDoc!, inDoc: nameDoc! } : starterNow;
  useEffect(() => {
    if (stale) onStarter((s) => ({ ...s, name: nameDoc!, inDoc: nameDoc! }));
    // On the way in, and when the design's name arrives after that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nameDoc]);
  const [busy, setBusy] = useState<"photos" | "ready" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const readyInput = useRef<HTMLInputElement>(null);
  const blank = (way: "along" | "across" = "along") => emptyStudioDoc(api.kind, initialSurfaceBases(thermos ? thermosSpecs(api.specs, way) : api.specs));
  const name: string = useDebounced(starter.name.trim(), 350);
  const thumbFields: StudioFields = useMemo(() => (name ? { ...fields, name } : fields), [fields, name]);
  const nameNow: string = starter.name.trim();
  const pickFields: StudioFields = nameNow ? { ...fields, name: nameNow } : fields;
  /** On with a design; a name it has no place for is kept and said there. */
  const onStart: typeof start = (doc, next, note) => start(keepName(doc, nameNow), next, note);
  // Photos as the customer adjusted them in the design (turn, colours, filter): thumbnails show the same.
  const photos: StudioImageSrc[] = useMemo(() => {
    const edited = new Map<string, StudioImageSrc>();
    for (const l of api.doc.surfaces.flatMap((s) => s.layers)) if (l.kind === "image" && l.src?.localId && l.src.edit) edited.set(l.src.localId, l.src);
    return starter.photos.map((p) => (p.localId ? (edited.get(p.localId) ?? p) : p));
  }, [api.doc, starter.photos]);

  /** A ready layout on a walk-in page: shown whole, a PDF by its first page; anything else is said in words. */
  const [readyError, setReadyError] = useState<string | null>(null);
  const openReady = async (picked: File) => {
    const pdf: boolean = picked.type === "application/pdf" || /\.pdf$/i.test(picked.name);
    if (!pdf && (!(STUDIO_PHOTO_TYPES as readonly string[]).includes(picked.type) || picked.size > STUDIO_PHOTO_MAX_BYTES)) return setReadyError(api.t("uploadFailed"));
    try {
      const page = pdf ? await pdfPagePicture(picked, api.specs[0]!) : null;
      const a = await api.assets.addFile(page?.picture ?? picked);
      onStart(photoOnlyDoc(api.kind, api.specs, { localId: a.localId, naturalW: a.naturalW, naturalH: a.naturalH, mime: a.mime }, true), "personalise", page && page.pages > 1 ? constructorT(api.lang)("pdfFirst", { n: page.pages }) : undefined);
    } catch (e) {
      console.error("[studio] ready file:", e);
      setReadyError(pdf ? constructorT(api.lang)("pdfHere") : api.t("uploadFailed"));
    }
  };

  const addPhotos = async (files: File[]) => {
    setError(null);
    setBusy("photos");
    const added: StudioImageSrc[] = [];
    try {
      for (const f of files.slice(0, 6)) {
        if (!(STUDIO_PHOTO_TYPES as readonly string[]).includes(f.type) || f.size > STUDIO_PHOTO_MAX_BYTES) {
          setError(api.t("uploadFailed"));
          continue;
        }
        const a = await api.assets.addFile(f);
        added.push({ localId: a.localId, naturalW: a.naturalW, naturalH: a.naturalH, mime: a.mime });
      }
    } catch {
      setError(api.t("uploadFailed"));
    } finally {
      setBusy(null);
    }
    if (added.length) {
      // Puzzle: the first photo turns it its way (lying or upright); the switch above can turn it back.
      if (isFlatFileKind(api.kind) && photos.length === 0) {
        const size = orientedSize(added[0]!);
        const want = size.h > size.w ? "tall" : "wide";
        const specs = puzzleSpecs(api.specs, want);
        if (specs[0]!.widthMm !== api.specs[0]!.widthMm) api.setDoc(pillowToFormat(api.doc, specs));
      }
      onStarter((s) => ({ ...s, photos: [...s.photos, ...added].slice(0, 6) }));
      // The next step is the name: no extra tap to get there.
      if (!nameInput.current?.value.trim()) nameInput.current?.focus();
    }
  };

  // A name changed here meanwhile wins over the one in the design.
  const pick = async (tpl: StudioTemplate) => {
    const { doc: fresh0 } = await starterDoc(tpl, { kind: api.kind, specs: api.specs, lang: api.lang, fields: pickFields, photos: [], productColor: api.productColor });
    // Back from «Personalizează»: keep what the customer typed, drop the old theme's own texts.
    const cur: StudioDoc = nameNow !== nameBefore ? renameInDoc(api.doc, nameBefore, nameNow) : api.doc;
    const back: boolean = cur.templateId != null && cur.surfaces.some((s) => s.layers.length > 0);
    let doc: StudioDoc = back ? switchTemplateKeepTyped(cur, fresh0) : fresh0;
    const used = new Set(doc.surfaces.flatMap((s) => s.layers).flatMap((l) => (l.kind === "image" && l.src?.localId ? [l.src.localId] : [])));
    doc = fillStarterPhotos(doc, photos.filter((p) => !p.localId || !used.has(p.localId)), { hasLogo: !!fields.logo });
    doc = fitAllTextBoxes(doc, "all", api.specs);
    // The same template filled again: a name put on it by «Добавить имя» is put there again.
    if (nameNow && cur.templateId === doc.templateId && nameNow === nameBefore && cur.kept?.name == null) doc = withKeptName(keepName(doc, nameNow), api.specs.find((s) => s.id === doc.surfaces[0]!.id) ?? api.specs[0]!, measureText, api.productColor) ?? doc;
    // Cushion: the template is the front's, a back already made stays.
    if (api.kind === "pillow") doc = { ...doc, surfaces: [...doc.surfaces, ...cur.surfaces.filter((s) => !doc.surfaces.some((x) => x.id === s.id))] };
    onStart(doc, "personalise");
  };

  const yours: ReactNode = (
      <section aria-labelledby="studio-yours" data-studio-yours className="flex flex-wrap items-center gap-2 rounded-2xl bg-[#faf3dc] p-3 md:max-w-[560px]">
        <div className="contents">
          {/* One line: the templates start on the first screen of a phone. */}
          <h2 id="studio-yours" className="m-0 w-full text-[13px] leading-snug font-bold text-[#5c4c10]">
            {constructorT(api.lang)("yours")}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {photos.map((p, i) => (
              <span key={p.localId ?? i} className="relative h-14 w-14 flex-none overflow-hidden rounded-xl border-2 border-white bg-white shadow-sm">
                <PhotoChip src={p} assets={api.renderAssets} />
                <button
                  type="button"
                  aria-label={ts("photoRemove", { n: i + 1 })}
                  onClick={() => onStarter((s) => ({ ...s, photos: s.photos.filter((_, j) => j !== i) }))}
                  className="absolute top-0 right-0 flex h-6 w-6 items-center justify-center rounded-bl-lg bg-(--ink) text-white"
                >
                  <Icon d={STUDIO_ICONS.close} size={14} />
                </button>
              </span>
            ))}
            <button
              type="button"
              data-studio-photos-add
              disabled={busy != null}
              aria-busy={busy === "photos"}
              onClick={() => photoInput.current?.click()}
              className="flex min-h-11 items-center gap-2 rounded-xl border-[1.5px] border-(--line2) bg-white px-3.5 text-sm font-bold disabled:opacity-60"
            >
              {busy === "photos" ? (
                <span className="h-5 w-5 animate-spin rounded-full border-[3px] border-current border-t-transparent" aria-hidden="true" />
              ) : (
                <Icon d={STUDIO_ICONS.images} size={20} />
              )}
              <span aria-live="polite">{busy === "photos" ? ts("photosBusy") : starter.photos.length ? ts("photosAddMore") : ts("photosAdd")}</span>
            </button>
          </div>
          
          {error ? (
            <span role="alert" className="text-xs font-bold text-[#a82e22]">
              {error}
            </span>
          ) : null}
        </div>
        <label className="flex min-w-[130px] flex-1 flex-col">
          <span className="sr-only">{ts("nameLabel")}</span>
          <input
            type="text"
            ref={nameInput}
            data-studio-start-name
            value={starter.name}
            maxLength={60}
            autoComplete="given-name"
            placeholder={ts("slotName")}
            onChange={(e) => {
              const name = e.target.value;
              onStarter((s) => ({ ...s, name }));
            }}
            className={inputCls}
          />
        </label>
      </section>
  );
  const inputs: ReactNode = (
    <>
      <input
        ref={photoInput}
        type="file"
        multiple
        accept={STUDIO_PHOTO_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-studio-photos
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) void addPhotos(files);
        }}
      />
      <input
        ref={readyInput}
        type="file"
        accept={`${STUDIO_PHOTO_TYPES.join(",")},application/pdf,.pdf`}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-studio-start-photo
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy("ready");
          setReadyError(null);
          try {
            await openReady(f);
          } finally {
            setBusy(null);
          }
        }}
      />
    </>
  );
  return <HostStart api={api} fields={thumbFields} photos={photos} yours={yours} inputs={inputs} busy={busy != null} onPick={pick} onPhotoOnly={() => onStart(photoOnlyDoc(api.kind, api.specs, photos[0]!), "personalise")} onReady={() => readyInput.current?.click()} readyBusy={busy === "ready"} readyError={readyError} onBlank={(way) => onStart(blank(way), "edit")} onNext={onNext} renamed={nameNow !== nameBefore} occasion={occasion} />;
}

/**
 * «Дизайн» in a host's frame: the colour (asked here and nowhere else), a ready
 * file, then the templates on the product in that colour. A tap marks a
 * template, «Далее» opens it; the same one again goes on with the design as it is.
 */
function HostStart({
  api,
  fields,
  photos,
  yours,
  inputs,
  busy,
  onPick,
  onPhotoOnly,
  onReady,
  readyBusy,
  readyError,
  onBlank,
  onNext,
  renamed,
  occasion,
}: {
  api: StudioEditorApi;
  fields: StudioFields;
  photos: readonly StudioImageSrc[];
  yours: ReactNode;
  inputs: ReactNode;
  busy: boolean;
  onPick: (tpl: StudioTemplate) => Promise<void>;
  onPhotoOnly: () => void;
  onReady: () => void;
  readyBusy: boolean;
  readyError: string | null;
  onBlank: (way: "along" | "across") => void;
  onNext: () => void;
  /** The name was changed here since the design was made. */
  renamed: boolean;
  occasion: StudioOccasion | null;
}) {
  const host = useStudioHost()!;
  const walkIn = host.walkIn;
  const ts = studioStartT(api.lang);
  const thermos: boolean = api.kind === "thermos";
  const layouts: boolean = walkIn != null;
  const tc = constructorT(api.lang);
  const pillow: boolean = api.kind === "pillow";
  /** Puzzle, mouse pad: one flat file, lying or upright. */
  const puzzle: boolean = isFlatFileKind(api.kind);
  const { product, variant } = api;
  const colors = useMemo(() => studioColorChoices(product.variants), [product.variants]);
  const made: boolean = api.doc.surfaces.some((s) => s.layers.length > 0 || s.background != null);
  /** What the design on hand was started from; a blank or ready one has no template. */
  const made0: string | null = made ? api.doc.templateId : null;
  // A template for white mugs is no longer on offer after a coloured one was picked: another is marked.
  const madeOf: StudioTemplate | null = studioTemplateById(made0);
  const own: string | null = madeOf && !fitsBody(madeOf, api.productColor) ? null : made0;
  const [filter, setFilter] = useState<Filter>({});
  /** The heart puzzle has templates of its own. */
  const shape = api.specs[0]?.shape;
  const list = useMemo(() => {
    const all = orderTemplatesForPhotos([...(layouts ? photoLayoutsFor(api.kind) : []), ...studioTemplatesFor(api.kind, { body: api.productColor }, shape)], api.kind, photos.length, !!fields.name);
    return occasion ? [...all.filter((x) => x.occasion === occasion), ...all.filter((x) => x.occasion !== occasion)] : all;
  }, [api.kind, api.productColor, layouts, photos.length, fields.name, occasion, shape]);
  const [mark, setMark] = useState<string | null>(null);
  const marked: StudioTemplate | null = studioTemplateById(mark);
  const picked: string | null = (marked && !fitsBody(marked, api.productColor) ? null : mark) ?? (made && own === made0 ? own : (list[0]?.id ?? null));
  // Photo or name given here after the design was made go into it too: the same template is filled again.
  const given: string = photos.map((p) => p.localId ?? p.key).join(",");
  const [givenBefore] = useState(given);
  // From a white body to a coloured one or back: the template's inks are chosen again (the thermos, the notebook and the pen do it by themselves).
  const white: boolean = isNearWhite(api.productColor);
  const [whiteBefore] = useState(white);
  const sameBody: boolean = white === whiteBefore || api.kind !== "mug";
  const [going, setGoing] = useState(false);
  const go = async () => {
    if (made && picked === own && given === givenBefore && !renamed && sameBody) return onNext();
    if (picked === PHOTO_ONLY) return onPhotoOnly();
    const tpl = PHOTO_LAYOUTS.find((x) => x.id === picked) ?? studioTemplateById(picked);
    if (!tpl) return onNext();
    setGoing(true);
    try {
      await onPick(tpl);
    } finally {
      setGoing(false);
    }
  };
  const sides: 1 | 2 = pillow ? pillowSides(api.doc) : 1;
  const quoteLine = useMemo(() => (variant ? studioQuoteLine(api.kind, product, variant, 1, sides) : null), [api.kind, product, variant, sides]);
  const quote = useStudioQuote(quoteLine, api.lang, variant, 1, sides);
  const price: number | null = walkIn?.hidePrice ? null : quote.status === "done" && quote.line.ok ? quote.line.total : quote.status === "loading" && quote.previous?.ok ? quote.previous.total : null;
  const size = api.specs[0]!;
  const cm = (mm: number) => String(Math.round(mm) / 10).replace(".", api.lang === "en" ? "." : ",");
  const band = size.turned ? { w: size.heightMm, h: size.widthMm } : { w: size.widthMm, h: size.heightMm };
  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-5 px-4 py-5 md:px-6">
      <ConstructorTitle title={tc("designTitle")} lead={price != null ? tc("designLead", { product: product.name, price: formatPrice(price, api.lang) }) : product.name} />
      {/* A puzzle's formats are cards of their own (`StudioPuzzleFormat`), with the size, pieces and price. */}
      {hasColorChoice(colors) && !puzzle ? <HostVariants api={api} /> : null}
      {pillow ? <StudioPillowNotes api={api} /> : null}
      {pillow ? <StudioPillowFormat api={api} /> : null}
      {puzzle ? <StudioPuzzleFormat api={api} /> : null}
      {inputs}
      <button type="button" disabled={busy} onClick={host.onOwnFile ?? onReady} data-constructor-own-file className="flex min-h-[64px] w-full items-center gap-3.5 rounded-2xl border-[1.5px] border-dashed border-(--line2) bg-white px-4 py-3 text-left hover:border-(--ink) md:max-w-[560px]">
        <span className="flex-none">
          <UploadIcon size={22} />
        </span>
        <span className="flex min-w-0 flex-col">
          <b className="text-[15px]">{tc("ownFile")}</b>
          <span className="text-xs text-(--muted)" aria-live="polite">{readyBusy ? tc("fileBusy") : pillow ? tc("ownFilePillow") : puzzle ? studioFlatT(api.kind, api.lang)("ownFile") : thermos && !walkIn ? ts("readyDesignThermos") : tc("ownFileHint", { size: `${cm(band.w)} × ${cm(band.h)}` })}</span>
        </span>
      </button>
      {readyError ? (
        <p role="alert" className="m-0 -mt-2 rounded-xl bg-(--err-soft) px-3 py-2 text-sm font-semibold text-(--err) md:max-w-[560px]">
          {readyError}
        </p>
      ) : null}
      {yours}
      <section className="flex min-w-0 flex-col gap-3">
        <h2 className="m-0 text-lg font-extrabold">{tc("templates")}</h2>
        {walkIn ? (
          photoLayoutsFor(api.kind).length ? <HostFilter lang={api.lang} occasions={studioOccasionsFor(api.kind, api.productColor)} filter={filter} onFilter={setFilter} /> : null
        ) : thermos || pillow || puzzle ? null : (
          <TemplateFilters lang={api.lang} occasions={studioOccasionsFor(api.kind, api.productColor)} filter={filter} onFilter={setFilter} />
        )}
        <TemplateGrid
          api={api}
          fields={fields}
          filter={filter}
          photos={photos}
          picked={picked}
          layouts={layouts}
          occasion={occasion}
          columns={api.kind === "notebook" ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" : "grid-cols-2 lg:grid-cols-4"}
          onPhotoOnly={() => setMark(PHOTO_ONLY)}
          onPick={(tpl) => setMark(tpl.id)}
          last={
            !walkIn && (api.kind === "mug" || thermos) ? <StudioDesignerCard kind={thermos ? "thermos" : "mug"} slug={product.slug} variant={variant?.label ?? null} productName={product.name} className="h-full w-full" /> : undefined
          }
        />
      </section>
      <div className="flex flex-col gap-2 md:flex-row">
        {(thermos && !walkIn ? (["along", "across"] as const) : (["along"] as const)).map((way) => (
          <button key={way} type="button" data-studio-blank={way} onClick={() => onBlank(way)} className="flex min-h-12 flex-col items-center justify-center rounded-xl border-[1.5px] border-(--line2) px-4 py-1 font-bold md:self-start">
            {tc("blank")}
            {thermos && !walkIn ? <span className="text-xs font-semibold text-(--muted)">{ts(way === "along" ? "groupAlong" : "groupAcross")}</span> : null}
          </button>
        ))}
      </div>
      {host.startNote}
      <StudioHostAction onClick={() => void go()} disabled={busy || going || (picked == null && !made)}>
        {tc("next")}
        {price != null ? ` · ${formatPrice(price, api.lang)}` : ""}
      </StudioHostAction>
    </div>
  );
}

/** One row of chips: all, with photos, the occasions. */
function HostFilter({ lang, occasions, filter, onFilter }: { lang: ShopLang; occasions: readonly StudioOccasion[]; filter: Filter; onFilter: (f: Filter) => void }) {
  const chip = (on: boolean, label: string, f: Filter) => (
    <button key={label} type="button" aria-pressed={on} onClick={() => onFilter(f)} className={`min-h-11 flex-none rounded-full border-[1.5px] px-3.5 text-[13px] font-bold whitespace-nowrap ${on ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white"}`}>
      {label}
    </button>
  );
  return (
    <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1 shop-no-scrollbar">
      {chip(!filter.photo && !filter.occasion, studioShopT(lang)("filterAll"), {})}
      {chip(filter.photo === true, constructorT(lang)("filterPhoto"), { photo: true })}
      {occasions.map((o) => chip(filter.occasion === o, STUDIO_OCCASION_LABELS[o][lang], { occasion: o }))}
    </div>
  );
}

/** The one place the colour / cover / volume is asked. */
function HostVariants({ api }: { api: StudioEditorApi }) {
  const walkIn = useStudioHost()!.walkIn;
  const { t: shopT } = useShopLang();
  const { variants } = api.product;
  // Sold out on anvi.md: named, not to be picked. On a walk-in page the order waits for the stock.
  const gone = new Map<string, string>(walkIn ? [] : studioColorChoices(variants).flatMap((c) => (c.disabled ? [[c.key, shopT("optionOutOfStock", { name: c.label })] as const] : [])));
  const kind = studioVariantChoiceKind(variants);
  const title: string = api.kind === "pillow" ? studioPillowT(api.lang)("fabric") : kind === "volume" ? studioViewsT(api.lang)("volume") : kind === "variant" ? studioViewsT(api.lang)("variant") : studioShopT(api.lang)("color");
  if (kind === "color")
    return <OptionPicker title={`${title}: ${api.variant?.label ?? ""}`} options={studioColorChoices(variants).map((c) => ({ ...c, ...(gone.has(c.key) ? { disabledLabel: gone.get(c.key) } : {}) }))} value={api.variant?.id ?? ""} onChange={api.setVariant} />;
  return (
    <div className="flex flex-col gap-2.5" role="group" aria-label={title}>
      <b className="text-[15px]">{title}</b>
      <div className="grid grid-cols-3 gap-2 md:max-w-[560px]">
        {variants.map((v) => {
          const on: boolean = v.id === api.variant?.id;
          // «Сатин 40×40 см»: the size on its own line.
          const [, name, size] = /^(.*?)(?:,?\s+(\d+\s*[×x]\s*\d+.*))?$/.exec(v.label) ?? [null, v.label, undefined];
          const price: number | null = !walkIn ? v.price : walkIn.hidePrice ? null : (walkIn.priceOf(v, 1, 1)?.total ?? null);
          return (
            <button key={v.id} type="button" aria-pressed={on} data-constructor-variant={v.fabric ?? v.id} disabled={gone.has(v.id)} aria-label={gone.get(v.id)} onClick={() => api.setVariant(v.id)} className={`flex min-h-14 flex-col items-center justify-center rounded-xl border-[1.5px] px-1 py-2 text-center text-[13px] leading-snug disabled:opacity-40 ${on ? "border-(--gold) bg-[#faf3dc]" : "border-(--line2) bg-white"}`}>
              <b>{name}</b>
              {size ? <span className="text-[11px]">{size}</span> : null}
              {price != null ? <span className="text-[11px]">{formatPrice(price, api.lang)}</span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Small square of an uploaded photo (its working copy). */
export function PhotoChip({ src, assets }: { src: StudioImageSrc; assets: StudioRenderAssets }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const side = 112;
    c.width = side;
    c.height = side;
    // The photo as the customer adjusted it (turn, colours), cover-cropped: the editor's renderer.
    drawLayerLocal(ctx, { id: "chip", kind: "image", x: 0, y: 0, w: side, h: side, rotation: 0, src, mask: "rect", crop: { zoom: 1, ox: 0, oy: 0 } }, assets, { pxPerMm: 1 });
  }, [src, assets]);
  return <canvas ref={ref} className="block h-full w-full" aria-hidden="true" />;
}

/** «Șabloane» tool panel: switch template at any time, keeping the customer's text and photos. */
export function StudioTemplatesPanel({ api, fields }: { api: StudioEditorApi; fields: StudioFields }) {
  const t = studioShopT(api.lang);
  const [filter, setFilter] = useState<Filter>({});
  const [note, setNote] = useState(false);
  /** On a walk-in page: the photo layouts are offered here too. */
  const layouts: boolean = useStudioHost()?.walkIn != null && photoLayoutsFor(api.kind).length > 0;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h2 className="m-0 text-base font-extrabold">{t("templatesPanel")}</h2>
      <p className="m-0 text-xs text-(--muted)">{t("templatesKeep")}</p>
      {api.kind === "pillow" ? <StudioPillowFormat api={api} stacked /> : null}
      {isFlatFileKind(api.kind) ? <StudioPuzzleFormat api={api} stacked heartLines /> : null}
      {api.kind === "card" || api.kind === "thermos" || api.kind === "pillow" || isFlatFileKind(api.kind) ? null : <TemplateFilters lang={api.lang} occasions={studioOccasionsFor(api.kind, api.productColor)} filter={filter} onFilter={setFilter} />}
      {note ? (
        <p role="status" className="m-0 rounded-lg bg-[#e7f5ec] px-2 py-1.5 text-xs font-bold text-[#1f6b3c]">
          {t("templateApplied")}
        </p>
      ) : null}
      <TemplateGrid
        api={api}
        fields={fields}
        filter={filter}
        columns="grid-cols-2"
        picked={layouts ? api.doc.templateId : undefined}
        layouts={layouts}
        ownWayFirst
        onPick={async (tpl) => {
          const { doc: fresh } = await studioDocFromTemplate(tpl, api.kind, api.specs, api.lang, fields, api.productColor);
          if (api.kind === "pillow") {
            // On the side being edited; the other one stays as it is.
            api.setDoc(fitAllTextBoxes(applyTemplateToSide(api.doc, fresh, api.spec.id), "all", api.specs));
            api.select(null);
            setNote(true);
            return;
          }
          const next: StudioDoc = switchTemplateKeepTyped(api.doc, fresh);
          // A business card keeps its back: the template is the front's.
          const kept = api.doc.surfaces.filter((s) => s.id !== next.surfaces[0]?.id && !next.surfaces.some((n) => n.id === s.id));
          api.setDoc(fitAllTextBoxes({ ...next, surfaces: [...next.surfaces, ...kept] }, "all", api.specs));
          api.select(null);
          setNote(true);
        }}
      />
    </div>
  );
}
