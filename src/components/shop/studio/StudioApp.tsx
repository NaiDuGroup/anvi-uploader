"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ComponentType, type ReactNode } from "react";
import { LazyPartWait } from "@/components/LazyPartWait";
import { getEitherWay } from "@/lib/chunks/chunkRescue";
import { lazyPart } from "@/lib/chunks/lazyPart";
import { useShopLang } from "@/components/shop/ShopLangProvider";
import type { ShopLang } from "@/lib/storefront/i18n";
import { inStock } from "@/lib/storefront/stock";
import type { ShopProduct, ShopVariant } from "@/lib/storefront/types";
import { STUDIO_PHOTO_MAX_BYTES, STUDIO_PHOTO_TYPES, StudioAssetStore } from "@/lib/studio/assets";
import {
  addLayer as addLayerTo,
  emptyStudioDoc,
  fitDocToSurfaces,
  layerBounds,
  rectsIntersect,
  updateLayer,
  type StudioDoc,
  type StudioImageLayer,
  type StudioKind,
  type StudioLayer,
  type StudioTextLayer,
  type StudioSurface,
  isFlatFileKind,
} from "@/lib/studio/document";
import { thermosViewArea, type CanvasReserve } from "@/lib/studio/canvasFit";
import { fitAllTextBoxes, fitTextBox, loadTextFonts, onStudioFontsLoaded, textFontsReady } from "@/lib/studio/fonts";
import { inkAfterMove, inkForProduct } from "@/lib/studio/productInk";
import { syncTwins } from "@/lib/studio/twins";
import { commit as commitHistory, initHistory, mapHistory, redo as redoHistory, replacePresent, resetHistory, undo as undoHistory, type History } from "@/lib/studio/history";
import { studioEditorT, type StudioEditorKey } from "@/lib/studio/i18n.editor";
import type { StudioT } from "@/lib/studio/i18n";
import { artPlace, newArtLayer, newImageLayer, placeFree, placePhotoOnStrip } from "@/lib/studio/layerFactory";
import { patchMugShell } from "@/lib/studio/patchMug";
import { whiteOnMug } from "@/lib/studio/mugInk";
import { printsWhiteInk } from "@/lib/studio/whiteInk";
import { contentBox, studioColorAt, studioInkFor } from "@/lib/studio/quality";
import { sideMargin } from "@/lib/studio/adapt";
import { fitFrame, frameFits } from "@/lib/studio/frameFit";
import { allIds, groupLayers, isOneGroup, removeLayers, ungroupLayers } from "@/lib/studio/group";
import { freeSpot, newTextPair } from "@/lib/studio/textPair";
import type { StudioFields } from "@/lib/studio/smartFields";
import type { StudioRenderAssets } from "@/lib/studio/render";
import { docThermosLayout, type ThermosLayout } from "@/lib/thermos/thermosPrint";
import { studioUvItem } from "@/lib/studio/productLine";
import type { PrintSizeCm } from "@/lib/printDimensions";
import { puzzleToFormat } from "@/lib/studio/personalise";
import { isPuzzleShape, type PuzzleShape } from "@/lib/puzzle/puzzleShape";
import { mousePadEdgeText, studioPuzzleT } from "@/lib/studio/i18n.puzzle";
import { docSurfaceBases, initialSurfaceBases, isSheetKind, pillowFormatOf, pillowSpecs, printOfItem, puzzleFormatOf, puzzleFormatSpecs, puzzleSpecs, specsForDoc, studioSurfaces, thermosSpecs, type PillowFormat, type PuzzleFormat, type StudioSurfaceSpec } from "@/lib/studio/surfaces";
import { hasColorChoice, studioColorChoices } from "@/lib/studio/variantColors";
import { studioVariantChoiceKind } from "@/lib/studio/verifyChecklist";
import { studioViewsT } from "@/lib/studio/i18n.views";
import { hasMugViews, isMagicMug } from "@/lib/studio/mugViews";
import { INK_DARK, isHardToRead, readableInk } from "@/lib/studio/contrast";
import { studioPhotoSampler } from "@/lib/studio/photoSampler";
import type { StudioCanvasBackdrop, StudioCanvasLabels } from "./StudioCanvas";
import {
  BackgroundToolPanel,
  ElementsToolPanel,
  ImagesToolPanel,
  LayersList,
  PropertiesPanel,
  useSelectionActions,
  QrToolPanel,
  TextToolPanel,
  layerName,
  useLayerActions,
  type StudioPanelCtx,
} from "./StudioPanels";
import { useStudioHost } from "./StudioHost";
import { FitLabel, Icon, STUDIO_ICONS, StudioLangSwitch } from "./StudioUi";

const canvasPart = lazyPart();
type StudioCanvasComponent = typeof import("./StudioCanvas").StudioCanvas;
/** The canvas component once its code is here (preloaded while the start screen shows). */
let loadedCanvas: StudioCanvasComponent | null = null;
const loadStudioCanvas = () =>
  canvasPart.load(() =>
    import("./StudioCanvas").then((m) => {
      loadedCanvas = m.StudioCanvas;
      return m;
    }),
  );
/** Without «start anew» in the address the Studio offers the draft it saved. */
const reopenWithDraft = () => {
  const url = new URL(window.location.href);
  url.searchParams.delete("new");
  url.searchParams.delete("own");
  window.location.replace(url);
};
function CanvasWait() {
  const { lang } = useShopLang();
  const walkIn: boolean = useStudioHost()?.walkIn != null;
  return (
    <LazyPartWait
      part={canvasPart}
      lang={lang}
      spinner={
        <div className="flex h-full w-full items-center justify-center" aria-busy="true">
          <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-(--line2) border-t-(--ink)" aria-hidden="true" />
        </div>
      }
      reload={walkIn ? { note: "losesOrder" } : { note: "keepsDesign", go: reopenWithDraft }}
    />
  );
}
/**
 * Lazy fallback when the editor opens before the preload finished. Once loaded,
 * the component is rendered directly: React holds a revealed Suspense boundary
 * back ~300 ms, which kept the canvas blank after «Încarcă designul tău».
 */
const StudioCanvasLazy = dynamic(() => loadStudioCanvas().then((m) => m.StudioCanvas), {
  ssr: false,
  // Never a blank area while the canvas code arrives.
  loading: () => <CanvasWait />,
});

export const STUDIO_TOOLS = ["templates", "text", "images", "elements", "qr", "background", "mydata", "product"] as const;
export type StudioToolId = (typeof STUDIO_TOOLS)[number];
/** The tool bar of every kind that does not pick its own (`StudioExtensions.tools`): «Produs» is the apparel panel. */
const DEFAULT_TOOLS: readonly StudioToolId[] = STUDIO_TOOLS.filter((t) => t !== "product");

const TOOL_LABEL: Record<StudioToolId, StudioEditorKey> = {
  product: "toolProduct",
  templates: "toolTemplates",
  text: "toolText",
  images: "toolImages",
  elements: "toolElements",
  qr: "toolQr",
  background: "toolBackground",
  mydata: "toolMyData",
};

/** Shorter names for the phone tool bar (seven tabs on 360–390 px). */
const PHONE_TOOL_LABEL: Partial<Record<StudioToolId, StudioEditorKey>> = {
  background: "toolBackgroundShort",
  mydata: "toolMyDataShort",
};

/** Studio data of a catalog variant (`/api/<kind>-products`): print area and colours. */
export interface StudioCatalogItem {
  id: string;
  printWidthCm: number;
  printHeightCm: number;
  printDpi: number;
  has3dPreview?: boolean;
  bodyColorHex?: string;
  coverColorHex?: string;
  [k: string]: unknown;
}

/** What extensions (templates, «Datele mele», 3D, quality, cart) see and can do. */
export interface StudioEditorApi {
  kind: StudioKind;
  lang: ShopLang;
  t: StudioT<StudioEditorKey>;
  product: ShopProduct;
  variant: ShopVariant | undefined;
  /** Pick another variant (colour) of the product. */
  setVariant: (variantId: string) => void;
  /** Catalog item of the variant (null while loading or unknown). */
  item: StudioCatalogItem | null;
  specs: StudioSurfaceSpec[];
  /** The surface being edited (business cards: «Față» / «Verso»). */
  spec: StudioSurfaceSpec;
  /** Edit another surface of the document (it must be in the document). */
  setSurface: (surfaceId: string) => void;
  doc: StudioDoc;
  /** Edit with an undo step (`tag` coalesces). */
  setDoc: (doc: StudioDoc, tag?: string) => void;
  /** Edit the document as it is at that moment (after a photo was loaded: what was typed meanwhile stays). */
  updateDoc: (change: (doc: StudioDoc) => StudioDoc, tag?: string) => void;
  /** Replace without an undo step (template applied on start, autosave restore → also `resetHistory`). */
  replaceDoc: (doc: StudioDoc, opts?: { resetHistory?: boolean }) => void;
  selectedId: string | null;
  select: (id: string | null) => void;
  assets: StudioAssetStore;
  /** Editor assets (working copies), for previews / 3D textures. */
  renderAssets: StudioRenderAssets;
  /** Undo steps, for the screens without the editor's bar. */
  history: { canUndo: boolean; canRedo: boolean; undo: () => void; redo: () => void };
  /** Bumps on every document / photo / font change: refresh a 3D texture only when it changes. */
  version: number;
  /** What the design is made on. */
  productColor: string | null;
  /** The product round it: another colour only on a mug with a white print patch (`patchMug.ts`). */
  bodyColor: string | null;
  /** Open a tool panel (null closes the phone sheet). */
  openTool: (tool: StudioToolId | null) => void;
  isPhone: boolean;
  /** Edit line in the cart (`?edit=`), if any. */
  editId: string | null;
  /** Select a text and open it for typing (its text selected, so typing replaces it). */
  editText: (layerId: string) => void;
}

export interface StudioExtensions {
  /** Panel content per tool (templates and «Datele mele» are placeholders until provided). */
  panels?: Partial<Record<StudioToolId, (api: StudioEditorApi) => ReactNode>>;
  /** Top-bar primary action (price + «Adaugă în coș»). */
  primaryAction?: (api: StudioEditorApi) => ReactNode;
  /** Replaces the «Salvat automat» status in the top bar. */
  status?: (api: StudioEditorApi) => ReactNode;
  /** Floating over the canvas, bottom-right (3D thumbnail). */
  canvasOverlay?: (api: StudioEditorApi) => ReactNode;
  /** Top of the right column on desktop / above the properties on phones (quality list). */
  rightPanelTop?: (api: StudioEditorApi) => ReactNode;
  /** Whole-screen layer above the editor (start screen, verify step); null = editor. */
  screen?: (api: StudioEditorApi) => ReactNode;
  /** First document once the print area is known (template, autosave, cart line). */
  initialDoc?: (ctx: {
    kind: StudioKind;
    specs: StudioSurfaceSpec[];
    editId: string | null;
    assets: StudioAssetStore;
    /** Restore the product colour / size the stored design was made for. */
    setVariant: (variantId: string) => void;
  }) => Promise<StudioDoc | null>;
  /** After every change (autosave). */
  onDocChange?: (doc: StudioDoc, api: StudioEditorApi) => void;
  /** Text colours offered first (brand colours). */
  extraColors?: (api: StudioEditorApi) => readonly string[];
  /** A text being typed into a fixed zone: its box adjusted (apparel: shrink, then wrap). */
  fitText?: (layer: StudioTextLayer, api: StudioEditorApi) => StudioTextLayer;
  /** «Datele mele» (QR prefill). */
  myFields?: (api: StudioEditorApi) => StudioFields;
  /** First tool open on desktop (default «text»). */
  initialTool?: StudioToolId;
  /** Over the top of the canvas, centred (business cards: «Față» / «Verso»). */
  surfaceBar?: (api: StudioEditorApi) => ReactNode;
  /** Tool bar of this kind, in order (default: every tool but «Produs»). Apparel: no background (DTF prints transparent). */
  tools?: readonly StudioToolId[];
  /** Phones: the surface bar at the top-left instead of centred (apparel: the garment preview sits top-right). */
  surfaceBarStart?: boolean;
  /** The product drawn around the edited surface on the canvas (apparel: the garment in its colour, to scale). */
  canvasBackdrop?: (api: StudioEditorApi) => StudioCanvasBackdrop | null;
}

function useMedia(query: string): boolean {
  const [m, setM] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return m;
}

function itemColor(kind: StudioKind, item: StudioCatalogItem | null, variant: ShopVariant | undefined): string | null {
  // Pens: every SKU carries the same default body colour; the colour the customer picked is the variant's.
  const c = (kind === "pen" ? variant?.hex : null) ?? item?.bodyColorHex ?? item?.coverColorHex ?? variant?.hex ?? null;
  return typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : null;
}

export function StudioApp({
  kind,
  product,
  variantId,
  editId,
  extensions = {},
  printOverride = null,
  specsOverride = null,
  colorOverride = null,
}: {
  kind: StudioKind;
  product: ShopProduct;
  variantId: string | null;
  editId: string | null;
  extensions?: StudioExtensions;
  /** Print area chosen on the page instead of the catalog item's (flyers: the format switch, `flyerPrint`). */
  printOverride?: PrintSizeCm | null;
  /**
   * The surfaces themselves, decided by the page (apparel: one surface per print zone at the picked DTF format,
   * `apparelSurfaceSpecs`); no catalog item is loaded then.
   */
  specsOverride?: StudioSurfaceSpec[] | null;
  /** Colour of the product under the design (apparel: the garment colour picked on the page). */
  colorOverride?: string | null;
}) {
  const { lang, href } = useShopLang();
  const host = useStudioHost();
  const t = useMemo(() => studioEditorT(lang), [lang]);
  const viewsT = studioViewsT(lang);
  const isPhone = useMedia("(max-width: 767px)");
  const touch = useMedia("(pointer: coarse)");

  // ─── Floating card over the canvas (3D preview dock): its corner is kept clear ──
  const [overlaySize, setOverlaySize] = useState<{ w: number; h: number } | null>(null);
  const overlayObserver = useRef<ResizeObserver | null>(null);
  const overlayRef = useCallback((el: HTMLDivElement | null) => {
    overlayObserver.current?.disconnect();
    overlayObserver.current = null;
    if (!el) {
      setOverlaySize(null);
      return;
    }
    const measure = () =>
      setOverlaySize((cur) => (cur && cur.w === el.offsetWidth && cur.h === el.offsetHeight ? cur : { w: el.offsetWidth, h: el.offsetHeight }));
    measure();
    if (typeof ResizeObserver !== "undefined") {
      overlayObserver.current = new ResizeObserver(measure);
      overlayObserver.current.observe(el);
    }
  }, []);
  // Card size plus its offset from the canvas edges (top-2 right-2 on the phone, right-4 bottom-4 otherwise).
  const canvasReserve: CanvasReserve | null =
    overlaySize && overlaySize.w > 0 && overlaySize.h > 0
      ? isPhone
        ? { w: overlaySize.w + 8, h: overlaySize.h + 8, corner: "top-right" }
        : { w: overlaySize.w + 16, h: overlaySize.h + 16, corner: "bottom-right" }
      : null;

  // The canvas code (Konva) loads while the start screen shows: picking a file or
  // a template then opens the editor at once instead of after the download.
  useEffect(() => {
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (h: number) => void };
    const preload = () => void loadStudioCanvas().catch(() => undefined);
    if (w.requestIdleCallback) {
      const h = w.requestIdleCallback(preload, { timeout: 1500 });
      return () => w.cancelIdleCallback?.(h);
    }
    const h = window.setTimeout(preload, 300);
    return () => window.clearTimeout(h);
  }, []);

  // ─── Product + catalog item ────────────────────────────────────────────
  const startVariant: ShopVariant | undefined =
    product.variants.find((v) => v.id === variantId) ?? product.variants.find((v) => inStock(v.stock)) ?? product.variants[0];
  const [variantKey, setVariantKey] = useState<string>(startVariant?.id ?? "");
  const restoreVariant = useCallback(
    (id: string) => {
      if (product.variants.some((v) => v.id === id)) setVariantKey(id);
    },
    [product.variants],
  );
  const variant: ShopVariant | undefined = product.variants.find((v) => v.id === variantKey) ?? startVariant;
  const colorChoices = useMemo(() => studioColorChoices(product.variants), [product.variants]);
  // 320 / 450 ml (or variants of one colour): named chips, not identical colour dots.
  const choiceKind = useMemo(() => studioVariantChoiceKind(product.variants), [product.variants]);
  const [items, setItems] = useState<StudioCatalogItem[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    // Business cards / flyers are not catalog items: their print size is fixed (or the page's format). Apparel: the page's zones.
    // Thermoses: size and colour come with the product (`studioUvItem`).
    // Cushions too (each cover has its own print size). Puzzles, mouse pads: the card's print file.
    if (isSheetKind(kind) || kind === "apparel" || kind === "thermos" || kind === "pillow" || isFlatFileKind(kind)) {
      setItems([]);
      return;
    }
    // Print sizes and looks, the same for every visitor.
    getEitherWay(`/api/${kind}-products`)
      .then((r) => (r.ok ? r.json() : { items: [] }))
      .then((d: { items?: StudioCatalogItem[] }) => !cancelled && setItems(d.items ?? []))
      .catch(() => !cancelled && setItems([]));
    return () => {
      cancelled = true;
    };
  }, [kind]);
  // UV mugs / pens (`uvItem`): the print size the UV line is priced at (card area, else the fallback zone).
  const item: StudioCatalogItem | null = useMemo(
    () => studioUvItem(kind, product, variant, items?.find((i) => i.id === variant?.id) ?? null) as StudioCatalogItem | null,
    [kind, product, variant, items],
  );
  const printKey = specsOverride
    ? `specs:${specsOverride.map((s) => `${s.id}=${s.widthMm}x${s.heightMm}@${s.dpi}`).join(",")}`
    : printOverride
    ? `override:${printOverride.widthCm}x${printOverride.heightCm}@${printOverride.dpi}`
    : item
      ? `${item.printWidthCm}x${item.printHeightCm}@${item.printDpi}${typeof item.bleedMm === "number" ? `+${item.bleedMm}` : ""}${kind === "puzzle" ? `:${String(item.puzzlePieces ?? "")}${String(item.puzzleShape ?? "")}` : ""}`
      : "default";
  // A magic mug prints on white ceramic (the black coating clears when hot): design on white.
  const productColor = colorOverride ? colorOverride : kind === "mug" && isMagicMug(product.slug, product.name, typeof item?.sku === "string" ? item.sku : null) ? "#ffffff" : itemColor(kind, item, variant);
  // A mug coloured outside round a white print patch: designs on white, templates and looks by its own colour.
  const patchShell: string | null = kind === "mug" && !colorOverride ? patchMugShell(item) : null;
  const bodyColor: string | null = patchShell ?? productColor;
  const whitePatch: boolean = patchShell != null;
  const whiteAs: string | undefined = whiteOnMug(kind, product, productColor);
  const whiteInk: boolean = printsWhiteInk(kind, product);
  const walkIn: boolean = host?.walkIn != null;
  const productSpecs: StudioSurfaceSpec[] = useMemo(() => {
    const own: StudioSurfaceSpec[] = specsOverride ?? studioSurfaces(kind, printOverride ?? printOfItem(kind, item));
    // Puzzle: the bleed its card says (the print file is the blank plus it), the pieces and the shape of the format.
    const base: StudioSurfaceSpec[] =
      isFlatFileKind(kind) && item
        ? puzzleFormatSpecs(own, {
            bleedMm: typeof item.bleedMm === "number" ? item.bleedMm : null,
            pieces: typeof item.puzzlePieces === "number" ? item.puzzlePieces : null,
            shape: isPuzzleShape(item.puzzleShape) ? item.puzzleShape : null,
          })
        : own;
    return whiteAs || walkIn || whitePatch || whiteInk ? base.map((s) => ({ ...s, ...(whiteAs ? { whiteAs } : {}), ...(whiteInk ? { whiteInk } : {}), ...(whitePatch ? { whitePatch } : {}), ...(walkIn ? { walkIn } : {}) })) : base;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the print area numbers
  }, [kind, printKey, whiteAs, whitePatch, whiteInk, walkIn]);

  // ─── Document + history ────────────────────────────────────────────────
  const [hist, setHist] = useState<History<StudioDoc> | null>(null);
  const doc: StudioDoc | null = hist?.present ?? null;
  // Thermos: the same print area lies along it or stands upright, as the design does (undo may turn it back).
  const layout: ThermosLayout | null = doc ? docThermosLayout(doc) : null;
  // Cushion: square or upright, as the design is.
  const pillowFormat: PillowFormat | null = doc?.kind === "pillow" ? pillowFormatOf(doc.surfaces[0]) : null;
  // Puzzle, mouse pad: lying or upright, as the design is.
  const puzzleFormat: PuzzleFormat | null = doc && isFlatFileKind(doc.kind) ? puzzleFormatOf(doc.surfaces[0]) : null;
  const specs: StudioSurfaceSpec[] = useMemo(
    () => (layout ? thermosSpecs(productSpecs, layout) : pillowFormat ? pillowSpecs(productSpecs, pillowFormat) : puzzleFormat ? puzzleSpecs(productSpecs, puzzleFormat) : productSpecs),
    [layout, pillowFormat, puzzleFormat, productSpecs],
  );
  /** The first surface (print size checks); the edited one is `spec` further down. */
  const firstSpec: StudioSurfaceSpec = specs[0]!;
  /** The print areas for the font effects (a heart puzzle's texts fit the heart), without making them re-run. */
  const specsRef = useRef<readonly StudioSurfaceSpec[]>(specs);
  useEffect(() => {
    specsRef.current = specs;
  }, [specs]);
  const docRef = useRef<StudioDoc | null>(null);
  useEffect(() => {
    docRef.current = doc;
  }, [doc]);
  const assets = useRef<StudioAssetStore>(null as unknown as StudioAssetStore);
  if (!assets.current) assets.current = new StudioAssetStore(host?.walkIn != null);
  const [assetsTick, setAssetsTick] = useState(0);
  useEffect(() => assets.current.subscribe(() => setAssetsTick((n) => n + 1)), []);
  const [fontsTick, setFontsTick] = useState(0);
  const canvasImpl = useRef<ComponentType<ComponentProps<StudioCanvasComponent>> | null>(null);

  const initStarted = useRef(false);
  const extRef = useRef(extensions);
  useEffect(() => {
    extRef.current = extensions;
  });
  useEffect(() => {
    if (items == null || initStarted.current) return;
    initStarted.current = true;
    const make = async () => {
      let gone = false;
      const setVariant = (id: string) => {
        gone = !product.variants.some((v) => v.id === id);
        restoreVariant(id);
      };
      const saved = extRef.current.initialDoc ? await extRef.current.initialDoc({ kind, specs: productSpecs, editId, assets: assets.current, setVariant }) : null;
      // Saved in a colour no longer sold: it opens on the one in view, so its automatic inks must read on that.
      const fromExt = saved && gone && (kind === "thermos" || kind === "notebook") ? inkForProduct(saved, startVariant?.hex) : saved;
      const d: StudioDoc = fromExt ? fitDocToSurfaces(fromExt, docSurfaceBases(fromExt, productSpecs)) : emptyStudioDoc(kind, initialSurfaceBases(productSpecs));
      setHist(initHistory(d));
    };
    void make();
  }, [items, kind, productSpecs, editId, restoreVariant, product.variants, startVariant?.hex]);

  // Another variant with another print size: layers follow the area.
  const puzzleShapeRef = useRef<PuzzleShape | undefined>(productSpecs[0]?.shape);
  useEffect(() => {
    // The heart puzzle and the rectangles lay a template out differently (`puzzleToFormat`).
    const fromShape: PuzzleShape | undefined = puzzleShapeRef.current;
    puzzleShapeRef.current = productSpecs[0]?.shape;
    setHist((h) => {
      if (!h) return h;
      const specs: StudioSurfaceSpec[] = specsForDoc(productSpecs, h.present);
      // Every surface (apparel: another print format on the back resizes only the back).
      const same: boolean = h.present.surfaces.every((s) => {
        const sp = specs.find((x) => x.id === s.id);
        return !sp || (s.widthMm === sp.widthMm && s.heightMm === sp.heightMm);
      });
      // Cushion (27 ↔ 29 cm): every undo step follows, or undo would bring back a design of the other size.
      if (h.present.kind === "pillow") return mapHistory(h, (d) => fitDocToSurfaces(d, docSurfaceBases(d, productSpecs)));
      // Puzzle of another format (the heart, the magnetic one): the design is laid out on the new print file anew
      // (a full photo still fills it), in every undo step too.
      // A template design whose layout changes with the format (the heart has its own) is made from it again.
      if (isFlatFileKind(h.present.kind)) return same ? h : mapHistory(h, (d) => puzzleToFormat(d, specsForDoc(productSpecs, d), fromShape, lang));
      if (same) return h;
      return replacePresent(h, fitDocToSurfaces(h.present, docSurfaceBases(h.present, specs)));
    });
    // Only another print size lays the design out again; the language of the page does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productSpecs]);

  // The customer picks another colour. Thermos: printed straight on the coloured body, so the automatic inks follow
  // it — in every undo step too, or undo would bring back white letters on a white body. Only here: a design that is
  // loaded (draft, cart line) opens exactly as it was saved.
  const changeVariant = useCallback(
    (id: string) => {
      setVariantKey(id);
      const hex: string | undefined = product.variants.find((v) => v.id === id)?.hex;
      if ((kind === "thermos" || kind === "notebook") && hex) setHist((h) => (h ? mapHistory(h, (d) => inkForProduct(d, hex)) : h));
    },
    [kind, product.variants],
  );

  // A walk-in page: another model is another product under the same open design (each notebook cover is one), so
  // `changeVariant` does not see it: the inks follow here.
  const inkedSlug = useRef(product.slug);
  const startHex: string | undefined = variant?.hex;
  useEffect(() => {
    if (inkedSlug.current === product.slug) return;
    inkedSlug.current = product.slug;
    if ((kind === "thermos" || kind === "notebook") && startHex) setHist((h) => (h ? mapHistory(h, (d) => inkForProduct(d, startHex)) : h));
  }, [kind, product.slug, startHex]);

  // A walk-in page: one choice for all its steps.
  const hostVariant: string | undefined = host?.walkIn?.variantId;
  const ownVariant: string | undefined = variant?.id;
  const hostSync = useRef({ host, changeVariant, ownVariant });
  useEffect(() => {
    hostSync.current = { host, changeVariant, ownVariant };
  });
  useEffect(() => {
    if (hostVariant && hostVariant !== hostSync.current.ownVariant) hostSync.current.changeVariant(hostVariant);
  }, [hostVariant]);
  useEffect(() => {
    if (ownVariant) hostSync.current.host?.walkIn?.onVariant(ownVariant);
  }, [ownVariant]);

  // ─── Edited surface (business cards: front / back) ─────────────────────
  const [surfaceKey, setSurfaceKey] = useState<string | null>(null);
  const [pickedIds, setPickedIds] = useState<readonly string[]>([]);
  /** Phones: taps add to what is picked. */
  const [adding, setAdding] = useState(false);
  const setSelectedId = useCallback((id: string | null) => setPickedIds(id ? [id] : []), []);
  const editedSurface = doc ? (doc.surfaces.find((s) => s.id === surfaceKey) ?? doc.surfaces[0]!) : null;
  /** In the order of the layers; those gone (undo, another template) are not picked any more. */
  const selectedIds: readonly string[] = useMemo(() => (editedSurface?.layers ?? []).filter((l) => pickedIds.includes(l.id)).map((l) => l.id), [editedSurface, pickedIds]);
  /** The one layer picked; null for none and for several. */
  const selectedId: string | null = selectedIds.length === 1 ? selectedIds[0]! : null;
  if (adding && selectedIds.length === 0) setAdding(false);
  const surfaceRef = useRef<string | null>(null);

  const setDoc = useCallback((next: StudioDoc, tag?: string) => {
    setHist((h) => (h && next !== h.present ? commitHistory(h, { ...syncTwins(h.present, next), updatedAt: Date.now() }, tag ?? null) : h));
  }, []);
  const updateDoc = useCallback((change: (doc: StudioDoc) => StudioDoc, tag?: string) => {
    setHist((h) => (h ? commitHistory(h, { ...syncTwins(h.present, change(h.present)), updatedAt: Date.now() }, tag ?? null) : h));
  }, []);
  const replaceDoc = useCallback((next: StudioDoc, opts?: { resetHistory?: boolean }) => {
    setHist((h) => (opts?.resetHistory || !h ? resetHistory(next) : replacePresent(h, next)));
  }, []);
  const undo = useCallback(() => setHist((h) => (h ? undoHistory(h) : h)), []);
  const redo = useCallback(() => setHist((h) => (h ? redoHistory(h) : h)), []);

  // Autosave and other listeners: after every document change and colour / size pick
  // (the draft keeps the variant it was made for).
  const apiRef = useRef<StudioEditorApi | null>(null);
  useEffect(() => {
    if (doc && apiRef.current) extRef.current.onDocChange?.(doc, apiRef.current);
  }, [doc, variantKey]);

  // Version for extensions: every document / photo / font change. Derived
  // while rendering (React's «adjust state on prop change»), not in an effect:
  // an effect re-rendered the whole editor once more per keystroke, and fast
  // typing in the pen form then never let React settle («Maximum update depth
  // exceeded», a dropped character).
  const [versionKey, setVersionKey] = useState({ doc, assetsTick, fontsTick, n: 0 });
  if (versionKey.doc !== doc || versionKey.assetsTick !== assetsTick || versionKey.fontsTick !== fontsTick) {
    setVersionKey({ doc, assetsTick, fontsTick, n: versionKey.n + 1 });
  }
  const version: number = versionKey.n;

  // Fonts: load the faces in use, then redraw and re-measure the text boxes.
  const fontSig: string = doc
    ? doc.surfaces
        .flatMap((s) => s.layers)
        .filter((l) => l.kind === "text")
        .map((l) => (l.kind === "text" ? `${l.fontFamily}|${l.bold}|${l.italic ?? false}|${[...new Set(l.text)].sort().join("")}` : ""))
        .join("§")
    : "";
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    const texts = doc.surfaces.flatMap((s) => s.layers).filter((l) => l.kind === "text");
    if (texts.length === 0) return;
    // Faces already here (typing in a loaded font): re-measure only when a box is off, no redraw tick.
    if (textFontsReady(texts)) {
      if (fitAllTextBoxes(doc, "bound", specsRef.current) !== doc) setHist((h) => (h ? replacePresent(h, fitAllTextBoxes(h.present, "bound", specsRef.current)) : h));
      return;
    }
    void loadTextFonts(texts).then(() => {
      if (cancelled) return;
      setFontsTick((n) => n + 1);
      setHist((h) => {
        if (!h) return h;
        const fitted = fitAllTextBoxes(h.present, "bound", specsRef.current);
        return fitted === h.present ? h : replacePresent(h, fitted);
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload when faces / characters change, and after the language switch (page refresh)
  }, [fontSig, lang]);

  // A face that arrives late (slow network, after a timeout or the language
  // switch's refresh): redraw the canvas / previews and re-measure the boxes,
  // so nothing stays in the fallback font until a reload.
  useEffect(() => {
    let frame: number | null = null;
    const off = onStudioFontsLoaded(() => {
      if (frame != null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        setFontsTick((n) => n + 1);
        setHist((h) => {
          if (!h) return h;
          const fitted = fitAllTextBoxes(h.present, "bound", specsRef.current);
          return fitted === h.present ? h : replacePresent(h, fitted);
        });
      });
    });
    return () => {
      off();
      if (frame != null) window.cancelAnimationFrame(frame);
    };
  }, []);

  // ─── Keyboard: undo / redo / delete ────────────────────────────────────
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
      const mod = e.metaKey || e.ctrlKey;
      if (mod && !typing && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && !typing && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      } else if (!typing && (e.key === "Delete" || e.key === "Backspace") && selectedIds.length > 0 && doc) {
        e.preventDefault();
        setDoc(removeLayers(doc, selectedIds));
        setSelectedId(null);
      } else if (mod && !typing && editedSurface && doc && document.querySelector("[data-studio-canvas]") && !document.querySelector('[aria-modal="true"]') && ["a", "g"].includes(e.key.toLowerCase())) {
        e.preventDefault();
        if (e.key.toLowerCase() === "a") setPickedIds(allIds(editedSurface.layers));
        else if (e.shiftKey) {
          if (editedSurface.layers.some((l) => l.group && selectedIds.includes(l.id))) setDoc(ungroupLayers(doc, editedSurface.id, selectedIds));
        }
        else if (selectedIds.length > 1 && !isOneGroup(editedSurface.layers, selectedIds)) setDoc(groupLayers(doc, editedSurface.id, selectedIds));
      } else if (e.key === "Escape") {
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo, selectedIds, setSelectedId, editedSurface, doc, setDoc]);

  // ─── Tools / phone sheet ───────────────────────────────────────────────
  const [tool, setTool] = useState<StudioToolId | null>(extensions.initialTool ?? "text");
  /** Desktop below 1280 px: the right column (properties, layers, quality) as a drawer. */
  const [sideOpen, setSideOpen] = useState(false);
  const [sheet, setSheet] = useState<StudioToolId | "props" | null>(null);
  const openTool = useCallback(
    (tl: StudioToolId | null) => {
      if (isPhone) setSheet(tl);
      else if (tl) setTool(tl);
    },
    [isPhone],
  );
  const [zoom, setZoom] = useState(1);
  const [cropMode, setCropMode] = useState(false);
  useEffect(() => setCropMode(false), [selectedId]);
  const [editTextNonce, setEditTextNonce] = useState(0);

  // ─── Photos ────────────────────────────────────────────────────────────
  const fileInput = useRef<HTMLInputElement>(null);
  /** Bumps when something is added: the upright thermos view opens wide enough to show it. */
  const [viewNonce, setViewNonce] = useState(0);
  const photoTarget = useRef<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const requestPhoto = useCallback((targetId: string | null) => {
    photoTarget.current = targetId;
    setPhotoError(null);
    fileInput.current?.click();
  }, []);
  const placePhoto = useCallback(
    async (file: File, targetId: string | null) => {
      if (!(STUDIO_PHOTO_TYPES as readonly string[]).includes(file.type)) {
        setPhotoError(t("uploadFailed"));
        return;
      }
      if (file.size > STUDIO_PHOTO_MAX_BYTES) {
        setPhotoError(t("uploadTooBig"));
        return;
      }
      try {
        const a = await assets.current.addFile(file);
        const src = { localId: a.localId, naturalW: a.naturalW, naturalH: a.naturalH, mime: a.mime };
        const cur = docRef.current;
        if (!cur) return;
        const target = targetId
          ? cur.surfaces.flatMap((s) => s.layers).find((l): l is StudioImageLayer => l.id === targetId && l.kind === "image")
          : undefined;
        if (target) {
          setDoc(updateLayer(cur, target.id, { src, crop: { zoom: 1, ox: 0, oy: 0 } }));
          setSelectedId(target.id);
        } else {
          const surface = cur.surfaces.find((x) => x.id === surfaceRef.current) ?? cur.surfaces[0]!;
          const fresh = newImageLayer(surface, src);
          // The thermos strip is narrow: in the middle a photo would cover the name or the code.
          const layer =
            cur.kind === "thermos"
              ? placePhotoOnStrip(fresh, surface.layers.filter((x) => !x.hidden).map((x) => layerBounds(x)), surface)
              : fresh;
          setDoc(addLayerTo(cur, surface.id, layer));
          setSelectedId(layer.id);
          setViewNonce((n) => n + 1);
        }
      } catch {
        setPhotoError(t("uploadFailed"));
      }
    },
    [setDoc, setSelectedId, t],
  );

  // Upright thermos designs are 17 cm tall and 2.5 wide: the view opens on the design, not on the whole strip. With the
  // properties sheet over half a phone, on the part being changed. Not followed while editing: the view stays put.
  const viewFocus: string | null = isPhone && sheet === "props" ? selectedId : null;
  const viewArea = useMemo(
    () => (layout && doc ? thermosViewArea(doc.surfaces[0]!, viewFocus) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new template / way round / focus / added layer, not every edit
    [layout, doc?.id, doc?.templateId, viewFocus, viewNonce],
  );

  if (!doc) {
    return (
      <div className={host ? "absolute inset-0 flex items-center justify-center bg-white" : "fixed inset-0 z-[60] flex items-center justify-center bg-white"}>
        <p className="m-0 text-(--muted2)" aria-busy="true">
          {t("loading")}
        </p>
      </div>
    );
  }

  // The edited surface; back to the first one when it left the document (back removed).
  const spec: StudioSurfaceSpec = specs.find((x) => x.id === surfaceKey && doc.surfaces.some((d) => d.id === x.id)) ?? firstSpec;
  const surface: StudioSurface = doc.surfaces.find((s) => s.id === spec.id) ?? doc.surfaces[0]!;
  const selected: StudioLayer | null = surface.layers.find((l) => l.id === selectedId) ?? null;
  const renderAssets = assets.current.editorAssets();

  const canUndo = (hist?.past.length ?? 0) > 0;
  const canRedo = (hist?.future.length ?? 0) > 0;
  const api: StudioEditorApi = {
    kind,
    lang,
    t,
    product,
    variant,
    setVariant: changeVariant,
    item,
    specs,
    spec,
    setSurface: (id: string) => {
      if (id === spec.id) return;
      surfaceRef.current = id;
      setSurfaceKey(id);
      setSelectedId(null);
    },
    doc,
    setDoc,
    updateDoc,
    replaceDoc,
    selectedId,
    select: setSelectedId,
    assets: assets.current,
    renderAssets,
    history: { canUndo, canRedo, undo, redo },
    version,
    productColor,
    bodyColor,
    openTool,
    isPhone,
    editId,
    editText: (id: string) => {
      setSelectedId(id);
      if (isPhone) setSheet("props");
      setEditTextNonce((n) => n + 1);
    },
  };
  apiRef.current = api;

  /** A new text in the ink that reads on what is under it. */
  const inkedText = (l: StudioTextLayer, on: StudioSurface, from: StudioDoc): StudioTextLayer => {
    // Over a photo: by its colour there (white is never picked where it is not printed).
    const box = layerBounds(l);
    const photo: string | null = spec.whiteAs || !on.layers.some((x) => ((x.kind === "image" && x.src) || x.kind === "art") && !x.hidden && rectsIntersect(layerBounds(x), box)) ? null : (studioPhotoSampler({ ...from, surfaces: [{ ...on, layers: [...on.layers, l] }] }, [spec], renderAssets)?.(on.id, box.x + box.w / 2, box.y + box.h / 2) ?? null);
    // An empty photo spot is not a photo: the product is under the letters there.
    const ink: string = photo ? readableInk(photo) : studioInkFor({ ...on, layers: on.layers.filter((x) => x.kind !== "image" || x.src) }, box, productColor, spec);
    // Thermos and notebook: the ink follows the body/cover colour from here on, until the customer picks one.
    return { ...l, color: ink, ...(kind === "thermos" || kind === "notebook" ? { autoInk: { base: l.color, shown: ink } } : {}) };
  };

  /** A change made on the canvas: a text dragged off a photo onto the cover (or back) takes the ink that reads there. */
  const canvasChange = (next: StudioDoc, tag?: string): void => {
    const follows: boolean = (kind === "thermos" || kind === "notebook") && productColor != null;
    setDoc(follows ? inkAfterMove(doc, next, productColor!, (on, x, y) => studioPhotoSampler({ ...next, surfaces: [on] }, [spec], renderAssets)?.(on.id, x, y) ?? null) : next, tag);
  };

  const ctx: StudioPanelCtx = {
    t,
    doc,
    spec,
    surface,
    selected,
    selectedIds,
    selectMany: setPickedIds,
    adding,
    setAdding,
    commit: setDoc,
    commitMove: canvasChange,
    addTextPair: (pair) => {
      const probe = newTextPair(surface, pair, { title: t("sampleTitle"), body: t("sampleSubtitle") }, (l) => l);
      // Measured in their own fonts, so these are loaded first; the document may have changed meanwhile.
      void loadTextFonts(probe).then(() => {
        const cur = docRef.current;
        const on = cur?.surfaces.find((s) => s.id === surface.id);
        if (!cur || !on) return;
        const others = on.layers.filter((x) => !x.hidden).map((x) => layerBounds(x));
        const [title, body] = newTextPair(on, pair, { title: t("sampleTitle"), body: t("sampleSubtitle") }, fitTextBox, others).map((l) => inkedText(l, on, cur)) as [StudioTextLayer, StudioTextLayer];
        setDoc(addLayerTo(addLayerTo(cur, on.id, title), on.id, body));
        setSelectedId(title.id);
        setViewNonce((n) => n + 1);
        if (isPhone) setSheet(null);
      });
    },
    addGraphic: (entry, art) => {
      const place = artPlace(entry.section, art);
      const raw = newArtLayer({ ...surface, sideMm: sideMargin(spec) }, art, { id: entry.id, name: entry.name[lang], place, ...(frameFits(entry.id) ? { fit: fitFrame } : {}) });
      // Around the design it stands in the middle whatever is there. Anything else beside it, smaller if need be: a
      // backdrop, a full photo and a frame are what it lies on.
      const gap = 1;
      const others = surface.layers
        .filter((x) => !x.hidden)
        .map((x) => ({ kind: x.kind, b: contentBox(x, {}) }))
        .filter(({ kind: k, b }) => {
          const [wide, tall] = [b.w >= surface.widthMm * 0.8, b.h >= surface.heightMm * 0.8];
          return k === "text" || k === "qr" || !(k === "image" ? wide && tall : wide || tall);
        })
        .map(({ b }) => ({ x: b.x - gap, y: b.y - gap, w: b.w + 2 * gap, h: b.h + 2 * gap }));
      // Inside the safe zone and not under the mug's handle.
      const free = { widthMm: surface.widthMm - 2 * sideMargin(spec), heightMm: surface.heightMm - 2 * spec.safeMm };
      const spot = place === "around" ? null : [1, 0.8, 0.6, 0.45].reduce<ReturnType<typeof freeSpot>>((at, k) => at ?? freeSpot({ x: (surface.widthMm - raw.w * k) / 2, y: (surface.heightMm - raw.h * k) / 2, w: raw.w * k, h: raw.h * k }, others, free), null);
      let l = spot ? { ...raw, ...spot } : raw;
      // One colour and lost on what is under it (a dark icon on a dark cover): in the ink that shows.
      if (l.colors.length === 1) {
        // A frame is seen at its edge, not in its empty middle.
        const under = studioColorAt(surface, l.x + l.w / 2, place === "around" ? l.y + l.h * 0.02 : l.y + l.h / 2, productColor, true);
        if (under && isHardToRead(l.colors[0]!, under, 2)) l = { ...l, colors: [spec.whiteAs ? INK_DARK : readableInk(under)] };
      }
      setDoc(addLayerTo(doc, surface.id, l));
      setSelectedId(l.id);
      setViewNonce((n) => n + 1);
      if (isPhone) setSheet(null);
    },
    addLayer: (raw, opts) => {
      // Upright on the thermos a line has 2 cm: a new text is fitted to it first.
      const sized = layout === "across" && raw.kind === "text" && extensions.fitText ? extensions.fitText(raw, api) : raw;
      let l = placeFree(sized, surface.layers.filter((x) => !x.hidden).map((x) => layerBounds(x)), surface);
      // A new text takes the ink that reads on what is under it (white on a dark template).
      if (opts?.autoInk && l.kind === "text") l = inkedText(l, surface, doc);
      setDoc(addLayerTo(doc, surface.id, l));
      setSelectedId(l.id);
      setViewNonce((n) => n + 1);
      if (isPhone) setSheet(null);
    },
    select: setSelectedId,
    requestPhoto,
    productColor,
    cropMode,
    setCropMode,
    editTextNonce,
    photoMissing: (id) => assets.current.isMissing(id),
    extraColors: extensions.extraColors?.(api),
    ...(extensions.fitText ? { fitText: (l: StudioTextLayer) => extensions.fitText!(l, api) } : {}),
    fields: extensions.myFields?.(api),
    lang,
    renderAssets,
  };

  // Apparel: the zone edge is the transfer's edge (no safe band). Thermos: the ink ends there, nothing is cut. Both name the zone and its size.
  const sizeText: string = `${String(surface.widthMm / 10).replace(".", lang === "en" ? "." : ",")}×${String(surface.heightMm / 10).replace(".", lang === "en" ? "." : ",")}`;
  const labels: StudioCanvasLabels = {
    bleed: kind === "thermos" ? t("printZone", { size: sizeText }) : spec.shape === "heart" ? studioPuzzleT(lang)("heartCut") : t("bleed", { mm: String(surface.bleedMm).replace(".", lang === "en" ? "." : ",") }),
    ...(kind === "thermos" ? { lid: t("lidEnd") } : { cutLine: kind === "mousepad" ? mousePadEdgeText(lang) : t("cutLine") }),
    safeZone: kind === "apparel" ? t("printZone", { size: sizeText }) : t("safeZone"),
    handle: t("handle"),
    seam: t("seam"),
    center: t("center"),
    photoPlaceholder: t("photoPlaceholder"),
    ...(hasMugViews(kind) ? { zones: [viewsT("zoneLeft"), viewsT("zoneCentre"), viewsT("zoneRight")] as const } : {}),
  };

  const toolPanel = (tl: StudioToolId): ReactNode => {
    const ext = extensions.panels?.[tl];
    if (ext) return ext(api);
    switch (tl) {
      case "text":
        return <TextToolPanel ctx={ctx} />;
      case "images":
        return <ImagesToolPanel ctx={ctx} />;
      case "elements":
        return <ElementsToolPanel ctx={ctx} />;
      case "qr":
        return <QrToolPanel ctx={ctx} />;
      case "background":
        return <BackgroundToolPanel ctx={ctx} />;
      default:
        return (
          <div className="flex flex-col gap-2">
            <h2 className="m-0 text-base font-extrabold">{t(TOOL_LABEL[tl])}</h2>
            <p className="m-0 text-sm text-(--muted2)">{t("soon")}</p>
          </div>
        );
    }
  };

  const screen = extensions.screen?.(api);
  // Chosen once, when the editor first shows: switching later would remount the canvas.
  if (!screen && !canvasImpl.current) canvasImpl.current = loadedCanvas ?? StudioCanvasLazy;
  const StudioCanvas = canvasImpl.current ?? StudioCanvasLazy;
  const canvas = (
    <StudioCanvas
      viewArea={viewArea}
      doc={doc}
      spec={spec}
      assets={renderAssets}
      redrawKey={assetsTick * 1000 + fontsTick}
      selectedIds={selectedIds}
      adding={adding}
      onSelect={(ids) => {
        setPickedIds(ids);
        if (isPhone && ids.length === 0 && sheet === "props") setSheet(null);
      }}
      onChange={canvasChange}
      productColor={productColor}
      zoom={zoom}
      onZoomChange={setZoom}
      cropMode={cropMode}
      labels={labels}
      onRequestPhoto={requestPhoto}
      onEditText={(id) => {
        setSelectedId(id);
        if (isPhone) setSheet("props");
        setEditTextNonce((n) => n + 1);
      }}
      onDropFile={(f, target) => void placePhoto(f, target)}
      touch={touch}
      reserve={canvasReserve}
      backdrop={extensions.canvasBackdrop?.(api) ?? null}
    />
  );

  const fileField = (
    <input
      ref={fileInput}
      type="file"
      accept={STUDIO_PHOTO_TYPES.join(",")}
      className="sr-only"
      tabIndex={-1}
      aria-hidden="true"
      data-studio-photo-input
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) void placePhoto(f, photoTarget.current);
      }}
    />
  );

  const surfaceBar: ReactNode = extensions.surfaceBar ? (
    <div
      className={`pointer-events-none absolute top-2 z-10 [&>*]:pointer-events-auto md:top-3 ${extensions.surfaceBarStart ? "left-2 md:left-1/2 md:-translate-x-1/2" : "left-1/2 -translate-x-1/2"}`}
    >
      {extensions.surfaceBar(api)}
    </div>
  ) : null;

  const backHref = href(`/shop/p/${product.slug}`);

  // Inside a host's frame (header, step bar, footer) the Studio fills what is left; its own bar is the editor's tools only.
  const root: string = host ? "absolute inset-0 flex flex-col overflow-hidden bg-white" : "fixed inset-0 z-[60] flex flex-col overflow-hidden bg-white";
  const topBar = (
    <header className="flex h-14 flex-none items-center gap-1 border-b border-(--line) px-2 min-[400px]:gap-2 md:h-16 md:gap-3 md:px-4">
      {host ? null : (
        <>
          <Link href={backHref} className={`flex min-h-11 items-center gap-2 no-underline ${kind === "pen" && !screen ? "max-[399px]:hidden" : ""}`} aria-label={t("back")}>
            <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-(--ink) text-[13px] font-extrabold text-[#e5c45a]">A</span>
            <span className="hidden text-base font-extrabold whitespace-nowrap sm:inline lg:hidden xl:inline">{t("brand")}</span>
          </Link>
          <span className="hidden h-7 w-px bg-(--line) md:block" />
        </>
      )}
      <button type="button" onClick={undo} disabled={!canUndo} aria-label={t("undo")} title={t("undo")} className="flex h-11 w-11 items-center justify-center rounded-[10px] bg-(--soft) md:flex-none disabled:text-[#9aa6ba] md:h-10 md:w-10">
        <Icon d={STUDIO_ICONS.undo} />
      </button>
      <button type="button" onClick={redo} disabled={!canRedo} aria-label={t("redo")} title={t("redo")} className="flex h-11 w-11 items-center justify-center rounded-[10px] bg-(--soft) md:flex-none disabled:text-[#9aa6ba] md:h-10 md:w-10">
        <Icon d={STUDIO_ICONS.redo} />
      </button>
      {/* Cushion: three named covers take the room of the colour dots; on a small laptop the saved note gives way, not the name. */}
      <span className={`hidden text-[13px] whitespace-nowrap text-(--muted2) ${kind === "pillow" ? "min-[1480px]:inline" : "xl:inline"}`}>{extensions.status ? extensions.status(api) : t("autosaved")}</span>
      <span className="flex-1" />
      {/* The narrowest phones: the language is chosen on the screens before, undo and the cart button need the room (a pen also has its way back to the form). */}
      {host ? null : <StudioLangSwitch className={screen ? "" : "max-[359px]:hidden"} />}
      {host ? null : <span className="hidden max-w-[220px] truncate text-sm font-bold xl:inline" title={product.name}>{product.name}</span>}
      {/* In a host the colour is chosen on the first step only. */}
      {/* A puzzle's formats are cards with size, pieces and price in its own panel (`StudioPuzzleFormat`). */}
      {!host && kind !== "puzzle" && hasColorChoice(colorChoices) ? (
        <div className="hidden items-center gap-1 md:flex lg:gap-1.5" role="group" aria-label={t("productColor")}>
          {colorChoices.map((c) => (
            <button
              key={c.key}
              type="button"
              aria-label={c.label}
              title={c.label}
              aria-pressed={c.key === variant?.id}
              disabled={c.disabled}
              onClick={() => changeVariant(c.key)}
              className={
                choiceKind === "color"
                  ? `h-6 w-6 rounded-full border-[1.5px] disabled:opacity-30 lg:h-7 lg:w-7 ${c.key === variant?.id ? "border-(--ink) ring-2 ring-(--ink) ring-offset-1" : "border-(--line2)"}`
                  : `h-8 max-w-[110px] truncate rounded-lg border-[1.5px] px-2 text-xs font-bold whitespace-nowrap disabled:opacity-30 ${c.key === variant?.id ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white text-(--ink)"}`
              }
              style={choiceKind === "color" ? { background: c.hex } : undefined}
            >
              {/* Cushion covers: «Satin», the size is in the tooltip — three long names push the buttons off the bar. */}
              {choiceKind === "color" ? null : kind === "pillow" ? c.label.replace(/\s*\d+×\d+.*$/, "") : c.label}
            </button>
          ))}
        </div>
      ) : null}
      <div className="hidden items-center gap-1 rounded-[10px] bg-(--soft) p-0.5 md:flex">
        <button type="button" aria-label={t("zoomOut")} title={t("zoomOut")} onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))} className="h-9 w-9 text-lg font-bold">
          −
        </button>
        <button type="button" onClick={() => setZoom(1)} title={t("zoomFit")} className="min-w-11 text-sm font-bold">
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" aria-label={t("zoomIn")} title={t("zoomIn")} onClick={() => setZoom((z) => Math.min(6, z * 1.25))} className="h-9 w-9 text-lg font-bold">
          +
        </button>
      </div>
      {extensions.primaryAction?.(api)}
    </header>
  );

  const errorNote = photoError ? (
    <p role="alert" className="m-0 bg-(--err-soft) px-4 py-2 text-sm font-bold text-(--err)">
      {photoError}
    </p>
  ) : null;

  // ─── Phone ─────────────────────────────────────────────────────────────
  if (isPhone) {
    return (
      <div className={root} data-studio-root>
        {fileField}
        {host && screen ? null : topBar}
        {errorNote}
        {screen ? (
          <div className="min-h-0 flex-1 overflow-y-auto">{screen}</div>
        ) : (
          <>
            <div className="relative min-h-[180px] flex-1 bg-[#eef1f5]">
              {canvas}
              {surfaceBar}
              {extensions.canvasOverlay ? (
                <div ref={overlayRef} className="pointer-events-none absolute top-2 right-2 [&>*]:pointer-events-auto">
                  {extensions.canvasOverlay(api)}
                </div>
              ) : null}
              {(adding || selectedIds.length === 0) && surface.layers.length > 0 ? (
                <p className="pointer-events-none absolute bottom-2 left-1/2 m-0 -translate-x-1/2 rounded-full bg-white/90 px-3 py-1 text-[11px] font-bold whitespace-nowrap text-(--muted2)">{t(adding ? "addingHint" : "pinchHint")}</p>
              ) : null}
            </div>
            {sheet ? (
              <section className="flex h-[45vh] flex-none flex-col border-t border-(--line) bg-white shadow-[0_-10px_28px_rgba(20,33,61,0.12)]" aria-label={sheet === "props" ? t("properties") : t(TOOL_LABEL[sheet])}>
                <div className="flex flex-none items-center justify-between px-4 pt-2">
                  <span className="mx-auto h-1.5 w-10 rounded-full bg-(--line2)" />
                  <button type="button" onClick={() => setSheet(null)} aria-label={t("close")} className="absolute right-2 flex h-11 w-11 items-center justify-center">
                    <Icon d={STUDIO_ICONS.close} />
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-4">
                  {sheet === "props" ? (
                    <div className="flex flex-col gap-4">
                      {/* Several picked: what is done with them comes first, half a phone has no room for both. */}
                      {selectedIds.length > 1 ? null : extensions.rightPanelTop?.(api)}
                      <PropertiesPanel ctx={ctx} />
                      <LayersList ctx={ctx} />
                    </div>
                  ) : (
                    toolPanel(sheet)
                  )}
                </div>
              </section>
            ) : null}
            {selectedIds.length > 0 && sheet !== "props" ? <PhoneContextStrip ctx={ctx} onEdit={() => setSheet("props")} /> : null}
            <nav aria-label={t("tools")} className="flex flex-none items-stretch justify-between border-t border-(--line) bg-white px-1 max-[399px]:px-0 pb-[env(safe-area-inset-bottom)]">
              {(extensions.tools ?? DEFAULT_TOOLS).map((tl) => (
                <button
                  key={tl}
                  type="button"
                  onClick={() => setSheet((s) => (s === tl ? null : tl))}
                  aria-pressed={sheet === tl}
                  className={`flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 font-bold max-[399px]:px-0 ${sheet === tl ? "bg-(--ink) text-white" : tl === "mydata" ? "text-[#7a6512]" : "text-(--ink)"}`}
                >
                  <Icon d={STUDIO_ICONS[tl]} size={20} />
                  <FitLabel text={t(PHONE_TOOL_LABEL[tl] ?? TOOL_LABEL[tl])} max={10} min={6} className="leading-[13px] tracking-tight" />
                </button>
              ))}
            </nav>
          </>
        )}
      </div>
    );
  }

  // ─── Desktop / tablet ──────────────────────────────────────────────────
  return (
    <div className={root} data-studio-root>
      {fileField}
      {host && screen ? null : topBar}
      {errorNote}
      {screen ? (
        <div className="min-h-0 flex-1 overflow-y-auto">{screen}</div>
      ) : (
        <div className="relative flex min-h-0 flex-1">
          <nav aria-label={t("tools")} className="flex w-[84px] flex-none flex-col gap-1 border-r border-(--line) px-1.5 py-2.5">
            {(extensions.tools ?? DEFAULT_TOOLS).map((tl) => (
              <button
                key={tl}
                type="button"
                onClick={() => setTool((cur) => (cur === tl ? null : tl))}
                aria-pressed={tool === tl}
                className={`flex min-h-[60px] w-[72px] flex-col items-center justify-center gap-1 rounded-xl ${
                  tool === tl ? "bg-(--ink) text-white" : tl === "mydata" ? "bg-[#faf3dc] text-[#7a6512]" : "text-(--ink)"
                }`}
              >
                <Icon d={STUDIO_ICONS[tl]} size={22} />
                <span className="text-[11px] font-bold">{t(TOOL_LABEL[tl])}</span>
              </button>
            ))}
          </nav>
          {tool ? (
            <section aria-label={t(TOOL_LABEL[tool])} data-studio-tool-panel className="w-[260px] flex-none overflow-y-auto border-r border-(--line) p-4">
              {toolPanel(tool)}
            </section>
          ) : null}
          <main className="relative min-w-0 flex-1 bg-[#eef1f5]">
            {canvas}
            {surfaceBar}
            {extensions.canvasOverlay ? (
              <div ref={overlayRef} className="pointer-events-none absolute right-4 bottom-4 [&>*]:pointer-events-auto">
                {extensions.canvasOverlay(api)}
              </div>
            ) : null}
          </main>
          {/* Below 1280 px the right column is a drawer over the canvas (the canvas keeps its width). */}
          <button
            type="button"
            data-studio-side-toggle
            aria-expanded={sideOpen}
            onClick={() => setSideOpen((o) => !o)}
            className="absolute top-3 right-4 z-30 flex min-h-10 items-center gap-1.5 rounded-[10px] border-[1.5px] border-(--line2) bg-white px-3 text-sm font-bold shadow-[0_2px_8px_rgba(20,33,61,0.12)] xl:hidden"
          >
            {sideOpen ? <Icon d={STUDIO_ICONS.close} size={16} /> : null}
            {viewsT("sidePanelShort")}
          </button>
          <aside
            aria-label={t("properties")}
            data-studio-side
            className={`${sideOpen ? "absolute top-0 right-0 bottom-0 z-20 flex bg-white pt-16 shadow-[-8px_0_24px_rgba(20,33,61,0.12)]" : "hidden"} w-[300px] flex-none flex-col gap-4 overflow-y-auto border-l border-(--line) p-4 xl:static xl:z-auto xl:flex xl:pt-4 xl:shadow-none`}
          >
            {extensions.rightPanelTop?.(api)}
            <PropertiesPanel ctx={ctx} />
            <div className="border-t border-(--line) pt-3">
              <LayersList ctx={ctx} />
            </div>
          </aside>
          {selectedIds.length > 0 && !sideOpen ? (
            <div className="absolute top-16 right-4 z-10 w-[300px] rounded-xl border border-(--line) bg-white p-3 shadow-lg xl:hidden" style={{ maxHeight: "60vh", overflowY: "auto" }}>
              <PropertiesPanel ctx={ctx} />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** Phone: quick actions for the selected layer, above the tool bar. */
function PhoneContextStrip({ ctx, onEdit }: { ctx: StudioPanelCtx; onEdit: () => void }) {
  const { t, selected, selectedIds, adding, setAdding } = ctx;
  const a = useLayerActions(ctx);
  const m = useSelectionActions(ctx);
  const btn = "flex h-12 min-w-12 items-center justify-center rounded-[10px] text-white";
  const more = (
    <button type="button" aria-label={t("pickMore")} aria-pressed={adding} onClick={() => setAdding(!adding)} className={`${btn} ${adding ? "!bg-white !text-(--ink)" : ""}`}>
      <Icon d={STUDIO_ICONS.pickMore} size={18} />
    </button>
  );
  if (!selected) {
    const title: string = t(m.oneGroup ? "groupOf" : "picked", { n: selectedIds.length });
    return (
      <div role="toolbar" aria-label={title} className="flex flex-none items-center gap-1 overflow-x-auto bg-(--ink) px-2 py-1">
        <button type="button" onClick={onEdit} className={`${btn} gap-1.5 px-3 text-sm font-bold max-[359px]:px-0`}>
          <Icon d={STUDIO_ICONS.alignLeft} size={18} />
          <span className="max-[359px]:sr-only">{t("lineUp")}</span>
        </button>
        <span className="flex min-w-0 flex-1">
          <span aria-hidden="true" className="min-w-6 rounded-full bg-white/20 px-2 py-0.5 text-center text-xs font-bold text-white">{selectedIds.length}</span>
        </span>
        {more}
        <button type="button" aria-label={t(m.oneGroup ? "ungroup" : "group")} onClick={m.oneGroup ? m.ungroup : m.group} className={btn}>
          <Icon d={m.oneGroup ? STUDIO_ICONS.ungroup : STUDIO_ICONS.group} size={18} />
        </button>
        <button type="button" aria-label={t("duplicate")} onClick={m.duplicate} className={btn}>
          <Icon d={STUDIO_ICONS.duplicate} size={18} />
        </button>
        <button type="button" aria-label={t("delete")} onClick={m.remove} className={`${btn} text-[#ff9d92]`}>
          <Icon d={STUDIO_ICONS.trash} size={18} />
        </button>
      </div>
    );
  }
  return (
    <div role="toolbar" aria-label={layerName(t, selected)} className="flex flex-none items-center gap-1 overflow-x-auto bg-(--ink) px-2 py-1">
      <button type="button" onClick={onEdit} className={`${btn} gap-1.5 px-3 text-sm font-bold max-[359px]:px-0`}>
        <Icon d={STUDIO_ICONS.edit} size={18} />
        <span className="max-[359px]:sr-only">{t("edit")}</span>
      </button>
      <span className="min-w-0 flex-1 truncate px-1 text-xs font-semibold text-white/70">{layerName(t, selected)}</span>
      <button type="button" aria-label={t("bringForward")} onClick={() => a.forward(selected.id)} className={btn}>
        <Icon d={STUDIO_ICONS.up} size={18} />
      </button>
      <button type="button" aria-label={t("duplicate")} onClick={() => a.duplicate(selected.id)} className={btn}>
        <Icon d={STUDIO_ICONS.duplicate} size={18} />
      </button>
      {/* «Lock» itself is under «Edit»: five buttons are what a phone has room for. */}
      {selected.locked ? (
        <button type="button" aria-label={t("unlock")} onClick={() => a.toggleLock(selected)} className={btn}>
          <Icon d={STUDIO_ICONS.lock} size={18} />
        </button>
      ) : (
        more
      )}
      <button type="button" aria-label={t("delete")} onClick={() => a.remove(selected.id)} className={`${btn} text-[#ff9d92]`}>
        <Icon d={STUDIO_ICONS.trash} size={18} />
      </button>
    </div>
  );
}
