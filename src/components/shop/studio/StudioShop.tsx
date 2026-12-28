"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CartLine } from "@/lib/storefront/cart";
import { useCart, useHydrated } from "@/lib/storefront/cartStore";
import { studioEditorPath } from "@/lib/storefront/design";
import { formatPrice } from "@/lib/storefront/format";
import type { ShopProduct, ShopVariant } from "@/lib/storefront/types";
import { whiteOnMug } from "@/lib/studio/mugInk";
import { inkForProduct } from "@/lib/studio/productInk";
import { adaptStudioDoc } from "@/lib/studio/adapt";
import { emptyStudioDoc, studioId, type StudioDoc, type StudioKind, type StudioTextLayer } from "@/lib/studio/document";
import { measureText } from "@/lib/studio/fonts";
import { THERMOS_SMALL_PT } from "@/lib/studio/quality";
import { fitTextInZone } from "@/lib/studio/textFit";
import { INITIAL_MARK, LETTERS_MARK, fitThermosText, lineHeightFor } from "@/lib/studio/thermosText";
import { docThermosLayout } from "@/lib/thermos/thermosPrint";
import { loadStudioFields } from "@/lib/studio/fieldsStore";
import { studioShopT } from "@/lib/studio/i18n.shop";
import { studioStartT } from "@/lib/studio/i18n.start";
import { PEN_FORM_EMPTY, isPenFormDoc, penFormDoc, penFormLayout } from "@/lib/studio/penForm";
import { isOwnFilePdf, ownFileDoc, ownFileZoneMatches, takeOwnFileForStudio } from "@/lib/studio/ownFile";
import { pdfPagePicture } from "@/lib/studio/pdfPicture";
import { isStudioCartLine, studioLineQuantity, studioQuoteLine } from "@/lib/studio/productLine";
import type { StudioStarter } from "@/lib/studio/personalise";
import { STUDIO_COLOR_FIELD_KEYS, fieldsFromDoc, type StudioFields } from "@/lib/studio/smartFields";
import { deleteDoc, listDocs, loadDoc, resumableDrafts, saveDoc, type StoredStudioDoc } from "@/lib/studio/storage";
import { initialSurfaceBases, isSheetKind, printOfItem, studioSurfaces } from "@/lib/studio/surfaces";
import { FLYER_DEFAULT_FORMAT, flyerDefaultOptions, flyerFormatOfDoc, flyerListTotal, flyerOptionsOfQuote, flyerPrint, flyerProduct, flyerQuoteLine, type FlyerFormatId } from "@/lib/studio/flyer";
import { flyerFormatOfSpecs } from "./StudioFlyer";
import { designFitsBody, type StudioOccasion } from "@/lib/studio/templates";
import { cardQuoteLine } from "@/lib/studio/cardLine";
import { cardShortStart, parseCardShortState, type CardShortState } from "@/lib/studio/cardFlow";
import { cardShortDocMeasured } from "@/lib/studio/cardFlowClient";
import { CARD_BACK_ID, CARD_FRONT_ID } from "@/lib/studio/surfaces";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { studioCardT } from "@/lib/studio/i18n.card";
import { SHOP_BC_DEFAULT_PACK } from "@/lib/storefront/businessCards";
import { StudioCardSideBar, StudioCardVerify, cardWithFields } from "./StudioCard";
import { StudioCardStart } from "./StudioCardGallery";
import { StudioCardShort } from "./StudioCardShort";
import { useShopLang } from "../ShopLangProvider";
import { StudioAdded, type StudioAlsoProduct } from "./StudioAdded";
import { StudioApparelBody, type ApparelPageData } from "./StudioApparel";
import { withStepMark } from "@/hooks/useStepHistory";
import { STUDIO_HOST_PHASES, useStudioHost, useStudioQuote, type StudioHostPhase } from "./StudioHost";
import { StudioShopFrame, isFramedKind } from "./StudioShopFrame";
import { STUDIO_TOOLS, StudioApp, type StudioCatalogItem, type StudioEditorApi, type StudioExtensions } from "./StudioApp";
import { StudioCrossSell, targetProductColor, type StudioCrossSellTarget } from "./StudioCrossSell";
import { StudioMyDataPanel } from "./StudioMyData";
import { StudioPenForm } from "./StudioPenForm";
import { addLayer, isFlatFileKind } from "@/lib/studio/document";
import { PILLOW_BACK_ID, addPillowBack, pillowHasBack, pillowSides } from "@/lib/studio/pillow";
import { loadPillowBlank } from "@/lib/studio/pillowMockup";
import { pillowCanvasBackdrop } from "./pillowBackdrop";
import { StudioPillowSides } from "./StudioPillowSides";
import { StudioPersonalise } from "./StudioPersonalise";
import { StudioPreviewDock } from "./StudioPreviewDock";
import { StudioLivePicture, pictureCenterMm, useStableAssets, useStudioProductLook } from "./StudioProductPicture";
import { StudioQualityChip, StudioQualityDialog, StudioQualityList, useStudioQuality } from "./StudioQuality";
import { StudioStartScreen, StudioTemplatesPanel } from "./StudioStart";
import { StudioVerifyScreen } from "./StudioVerify";

/** Another product the design can go on (cross-sell), picked on the server from the catalog. */
export interface StudioCrossSellProduct {
  kind: StudioKind;
  slug: string;
  name: string;
  /** Variant ids, in-stock ones first (print area of the first known one). */
  variantIds: string[];
  /** Lowest catalog price per piece (display only; the cart quotes the real one). */
  price: number | null;
}

/** `form`: pens open as a form (Pens.com style); `personalise`: the short form after a template. */
/** `cardShort`: business cards and flyers, «Editare rapidă» after a gallery pick. */
type Phase = "loading" | "resume" | "start" | "personalise" | "form" | "cardShort" | "edit" | "verify" | "done";

/**
 * ANVI Studio in the shop: the editor (`StudioApp`) with the start screen,
 * templates, «Datele mele», the quality traffic light, «Verifică designul»,
 * the cart line, autosave and «Designul tău pe alte produse». Mugs,
 * notebooks, pens, thermoses and cushions are made in the constructor's steps
 * (`StudioShopFrame`); cards, flyers and apparel have their own flows.
 */
export function StudioShop(props: {
  kind: StudioKind;
  product: ShopProduct;
  variantId: string | null;
  editId: string | null;
  fromId: string | null;
  forceNew: boolean;
  fromEdit?: boolean;
  /** A cart line opened to be approved on another colour (product page / cart): straight to «Verifică designul». */
  toVerify?: boolean;
  /** Pillow: «both sides» was picked on the page before: the design starts with a back. */
  withBack?: boolean;
  /** Opened from a seasonal page: the templates of this occasion come first. */
  occasion?: StudioOccasion | null;
  crossSell: StudioCrossSellProduct[];
  /** Business cards / flyers: the other one, offered on the «added» screen. */
  also?: StudioAlsoProduct | null;
  /** Apparel (`/studio/apparel`): the live price data and the other garments. */
  apparel?: ApparelPageData | null;
}) {
  const lines = useCart();
  const hydrated = useHydrated();
  const { t: shopT, href } = useShopLang();
  // The «added» screen's «Creează încă unul» / «Continuă să editezi»: a fresh Studio (or the cart line just added)
  // without a page load — the URL follows (`replaceState`), the server props stay as they were.
  const propsSig: string = `${props.editId}|${props.fromId}|${props.forceNew}`;
  const [restart, setRestart] = useState<{ round: number; edit: string | null; sig: string; path: string; openAt: StudioHostPhase | null } | null>(null);
  const live = restart && restart.sig === propsSig ? restart : null;
  const walkIn: boolean = useStudioHost()?.walkIn != null;
  const startOver = useCallback(
    (edit: string | null, opts: { slug: string | null; variant: string | null }, openAt: StudioHostPhase | null = null) => {
      const path: string = href(studioEditorPath(props.kind, edit ? { ...opts, edit } : { ...opts, fresh: true }));
      try {
        window.history.replaceState(withStepMark(null), "", path);
      } catch {
        /* the URL only */
      }
      window.scrollTo({ top: 0 });
      setRestart((r) => ({ round: (r?.round ?? 0) + 1, edit, sig: propsSig, path, openAt }));
    },
    [props.kind, href, propsSig],
  );
  if (!hydrated) {
    return (
      <p className="m-0 py-16 text-center text-(--muted2)" aria-busy="true">
        {shopT("editorLoading")}
      </p>
    );
  }
  const editId: string | null = live ? live.edit : props.editId;
  const editLine: CartLine | null = editId ? (lines.find((l) => l.id === editId && isStudioCartLine(l, props.kind)) ?? null) : null;
  const fromId: string | null = live ? null : props.fromId;
  if (props.kind === "apparel") {
    return (
      <StudioApparelBody
        key={`${live?.round ?? 0}:${props.product.slug}:${editLine?.id ?? "new"}`}
        product={props.product}
        data={props.apparel ?? { pricing: null, products: [] }}
        editLine={editLine}
        cartDocIds={lines.map((l) => l.design?.studio?.docId).filter((x): x is string => !!x)}
        forceNew={live ? live.edit == null : props.forceNew}
        onStartOver={startOver}
      />
    );
  }
  const round: string = `${live?.round ?? 0}:${editLine?.id ?? fromId ?? "new"}`;
  const body = (
    <StudioShopBody
      key={round}
      {...props}
      fromId={fromId}
      forceNew={live ? live.edit == null : props.forceNew}
      fromEdit={live ? false : props.fromEdit}
      toVerify={live ? false : props.toVerify}
      editLine={editLine}
      cartDocIds={lines.map((l) => l.design?.studio?.docId).filter((x): x is string => !!x)}
      onStartOver={startOver}
      openAt={live?.openAt ?? null}
    />
  );
  if (walkIn || !isFramedKind(props.kind)) return body;
  return (
    <StudioShopFrame kind={props.kind} product={props.product} round={round} startQty={editLine ? studioLineQuantity(editLine.quote) : 1} path={live?.path ?? null}>
      {body}
    </StudioShopFrame>
  );
}

function StudioShopBody({
  kind,
  product,
  variantId,
  fromId,
  forceNew: askedNew,
  fromEdit = false,
  toVerify = false,
  withBack = false,
  occasion = null,
  crossSell,
  editLine,
  cartDocIds,
  also = null,
  onStartOver,
  openAt = null,
}: {
  kind: StudioKind;
  product: ShopProduct;
  variantId: string | null;
  fromId: string | null;
  forceNew: boolean;
  fromEdit?: boolean;
  toVerify?: boolean;
  withBack?: boolean;
  occasion?: StudioOccasion | null;
  crossSell: StudioCrossSellProduct[];
  editLine: CartLine | null;
  cartDocIds: string[];
  also?: StudioAlsoProduct | null;
  onStartOver: (edit: string | null, opts: { slug: string | null; variant: string | null }, openAt?: StudioHostPhase | null) => void;
  /** The step the cart line just added is opened again on. */
  openAt?: StudioHostPhase | null;
}) {
  const { lang, href, t: shopT } = useShopLang();
  // In the constructor's steps (mug, notebook, pen, thermos, pillow).
  const host = useStudioHost();
  // Another page's order flow instead of the cart: nothing is read from or kept in this browser.
  const walkIn: boolean = host?.walkIn != null;
  const forceNew: boolean = askedNew || walkIn;
  // The line the last «Adaugă în coș» put in the cart (the «added» screen).
  const [added, setAdded] = useState<CartLine | null>(null);
  const t = studioShopT(lang);
  const router = useRouter();
  const [phase, setPhaseState] = useState<Phase>("loading");
  // The ref changes with the phase at once: the editor's document-change effect
  // (a child effect, it runs before ours) must see «personalise» when picking a
  // template sets both — else that first design was never autosaved.
  const phaseRef = useRef<Phase>(phase);
  const setPhase = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhaseState(p);
  }, []);
  useEffect(() => {
    const step = phase === "resume" || phase === "done" ? phase : STUDIO_HOST_PHASES.find((x) => x === phase);
    if (step) host?.onPhase(step);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the step, not every new host object
  }, [phase]);
  useEffect(() => {
    host?.bindPhase((p) => goTo.current(p));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once
  }, []);
  // A step asked for by the frame. After «В корзину» the design is the cart line's: that line is opened again.
  const goTo = useRef<(p: StudioHostPhase) => void>(setPhase);
  useEffect(() => {
    goTo.current = (p) => {
      if (phaseRef.current === "done" && added) onStartOver(added.id, { slug: product.slug, variant: added.design?.studio?.variantId ?? variantId }, p);
      else {
        // What was said about the file just opened, or the line being changed, is not about another design.
        if (p === "start") setNote(null);
        setPhase(p);
      }
    };
  });
  const [note, setNote] = useState<string | null>(editLine ? t("editingLine") : null);
  // Pen form: signature of the last document it wrote (`penSig`).
  const isPen: boolean = kind === "pen";
  const isCard: boolean = kind === "card";
  // Flyers: the business card's flow (start → gallery → short edit → verify) plus the format.
  const isFlyer: boolean = kind === "flyer";
  const isSheet: boolean = isCard || isFlyer;
  const isPillow: boolean = kind === "pillow";
  // «Both sides» picked before the Studio: the first design gets a back (once — it may be taken off).
  const backGiven = useRef(editLine != null);
  const withAskedBack = (doc: StudioDoc, api: StudioEditorApi, next: "personalise" | "edit"): StudioDoc => {
    if (!isPillow || !withBack || backGiven.current || pillowHasBack(doc)) return doc;
    backGiven.current = true;
    const d: StudioDoc = addPillowBack(doc, api.specs, "blank");
    if (next === "edit") return d;
    return addLayer(d, PILLOW_BACK_ID, { id: studioId(), kind: "image", x: 0, y: 0, w: api.spec.widthMm, h: api.spec.heightMm, rotation: 0, src: null, mask: "rect", crop: { zoom: 1, ox: 0, oy: 0 } });
  };
  // Cushion: the pictures of the bare covers, drawn round the print on the canvas.
  const [, setBlanks] = useState(0);
  useEffect(() => {
    if (!isPillow) return;
    let gone = false;
    for (const f of new Set(product.variants.flatMap((v) => (v.fabric ? [v.fabric] : [])))) void loadPillowBlank(f).then(() => !gone && setBlanks((n) => n + 1));
    return () => {
      gone = true;
    };
  }, [isPillow, product.variants]);
  // The flyer format: the cart line's being edited, else the draft's that may be resumed (looked up
  // before the editor starts — its first document is fitted to the specs), else A5.
  const [flyerFormat, setFlyerFormat] = useState<FlyerFormatId | null>(() =>
    !isFlyer ? FLYER_DEFAULT_FORMAT : (flyerOptionsOfQuote(editLine?.quote)?.format ?? (forceNew || editLine ? FLYER_DEFAULT_FORMAT : null)),
  );
  useEffect(() => {
    if (flyerFormat != null) return;
    let cancelled = false;
    void listDocs("flyer")
      .then((docs) => {
        const d = resumableDrafts(docs, cartDocIds, product.slug)[0];
        if (!cancelled) setFlyerFormat(flyerFormatOfDoc(d?.doc) ?? FLYER_DEFAULT_FORMAT);
      })
      .catch(() => !cancelled && setFlyerFormat(FLYER_DEFAULT_FORMAT));
    return () => {
      cancelled = true;
    };
    // Once, before the editor starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const flyerPrintArea = useMemo(() => (isFlyer && flyerFormat ? flyerPrint(flyerFormat) : null), [isFlyer, flyerFormat]);
  // Flyers: the one photo of the start screen (every gallery tile and the picked template show it).
  const [flyerPhoto, setFlyerPhoto] = useState<CardShortState["photo"]>(null);
  const penSig = useRef<string | null>(null);
  const startPhase: Phase = isPen ? "form" : "start";
  const [fields, setFields] = useState<StudioFields>({});
  // Photos and name from the start screen.
  const [starter, setStarter] = useState<StudioStarter>({ photos: [], name: "" });
  // Business cards / flyers: the short edit's picks (null once the full editor owns the card) and the start screen's step.
  const [cardShort, setCardShortState] = useState<CardShortState | null>(null);
  const cardShortRef = useRef<CardShortState | null>(null);
  const setCardShort = useCallback((s: CardShortState | null) => {
    cardShortRef.current = s;
    setCardShortState(s);
  }, []);
  const [cardStartStep, setCardStartStep] = useState<"details" | "gallery">("details");
  // The side the short edit opens on («Editează versoul» on the verify step: the back).
  const [shortSide, setShortSide] = useState<"front" | "back">("front");

  // Business cards: the browser / phone «back» steps back through the flow (gallery ← short edit ← verify)
  // instead of leaving the Studio. One history entry per step deeper (same URL); the full editor counts as
  // the bottom (back from it leaves, as before — its work is in the draft).
  const cardDepth = useRef(0);
  const cardPopsToIgnore = useRef(0);
  const depthOf = useCallback((p: Phase): number => (p === "cardShort" ? 1 : p === "verify" ? (cardShortRef.current ? 2 : 1) : 0), []);
  useEffect(() => {
    if (!isSheet) return;
    const d: number = depthOf(phase);
    for (let i = cardDepth.current; i < d; i++) window.history.pushState({ ...window.history.state, studioCardStep: i + 1 }, "");
    // Stepped back with the page's own buttons: the extra entries go too (no dead «back» presses later).
    if (d < cardDepth.current) {
      cardPopsToIgnore.current += 1;
      window.history.go(d - cardDepth.current);
    }
    cardDepth.current = d;
  }, [isSheet, phase, depthOf]);
  useEffect(() => {
    if (!isSheet) return;
    const onPop = () => {
      if (cardPopsToIgnore.current > 0) {
        cardPopsToIgnore.current -= 1;
        return;
      }
      const p: Phase = phaseRef.current;
      const d: number = depthOf(p);
      if (d === 0) return;
      cardDepth.current = d - 1;
      if (p === "verify") {
        setNote(null);
        setPhase(cardShortRef.current ? "cardShort" : "edit");
      } else if (p === "cardShort") {
        setCardStartStep("gallery");
        setPhase("start");
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [isSheet, depthOf, setPhase]);
  useEffect(() => {
    if (walkIn) return;
    let cancelled = false;
    void loadStudioFields().then((r) => !cancelled && setFields((cur) => ({ ...r.fields, ...cur })));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once; the host never changes
  }, []);

  // Step of the draft offered on «Continui designul început?» (back to «Personalizează» when it was saved there).
  const resumeStep = useRef<StoredStudioDoc["step"]>(null);
  const resumeShort = useRef<CardShortState | null>(null);

  // ─── Autosave ────────────────────────────────────────────────────────
  const [saveState, setSaveStateRaw] = useState<"idle" | "saving" | "saved">("idle");
  // Set only when it changes: `onDocChange` runs in an effect after every keystroke,
  // and even a same-value setState there queues a render (fast typing then never settled).
  const saveStateRef = useRef(saveState);
  const setSaveState = useCallback((s: "idle" | "saving" | "saved") => {
    if (saveStateRef.current === s) return;
    saveStateRef.current = s;
    setSaveStateRaw(s);
  }, []);
  const timer = useRef<number | null>(null);
  const save = useRef<(() => void) | null>(null);
  // Leaving within the pause after the last change (a link, «back», the tab put away): saved at once, not lost.
  useEffect(() => {
    const now = () => {
      if (timer.current == null) return;
      window.clearTimeout(timer.current);
      save.current?.();
    };
    const onHide = () => document.visibilityState === "hidden" && now();
    window.addEventListener("pagehide", now);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", now);
      document.removeEventListener("visibilitychange", onHide);
      now();
    };
  }, []);
  const onDocChange = (doc: StudioDoc, api: StudioEditorApi) => {
    if (walkIn) return;
    const p = phaseRef.current;
    if (p !== "edit" && p !== "verify" && p !== "form" && p !== "personalise" && p !== "cardShort") return;
    if (!doc.surfaces.some((s) => s.layers.length > 0)) return;
    if (timer.current != null) window.clearTimeout(timer.current);
    setSaveState("saving");
    save.current = () => {
      timer.current = null;
      // A card still in the short edit keeps its picks (resume goes back there; verify too, while they last).
      const short: CardShortState | null = isSheet && (p === "cardShort" || p === "verify") ? cardShortRef.current : null;
      void saveDoc({ id: doc.id, kind, doc, slug: product.slug, variantId: api.variant?.id ?? null, step: short && p === "verify" ? "cardShort" : p, ...(short ? { cardShort: short } : {}) }).then(() =>
        setSaveState("saved"),
      );
    };
    timer.current = window.setTimeout(() => save.current?.(), 800);
  };

  // ─── Cross-sell targets: print area of each product's first known variant ─
  const [targets, setTargets] = useState<StudioCrossSellTarget[]>([]);
  useEffect(() => {
    if (phase !== "done" || targets.length || crossSell.length === 0) return;
    let cancelled = false;
    void Promise.all(
      crossSell.map(async (p): Promise<StudioCrossSellTarget> => {
        let item: StudioCatalogItem | null = null;
        try {
          const r = await fetch(`/api/${p.kind}-products`);
          const d = (r.ok ? await r.json() : { items: [] }) as { items?: StudioCatalogItem[] };
          item = p.variantIds.map((id) => d.items?.find((i) => i.id === id)).find((x) => x != null) ?? null;
        } catch {
          item = null;
        }
        return {
          kind: p.kind,
          slug: p.slug,
          name: p.name,
          priceText: p.price != null ? formatPrice(p.price, lang) : null,
          specs: studioSurfaces(p.kind, printOfItem(p.kind, item)).map((s) => ({ ...s, whiteAs: whiteOnMug(p.kind, null, targetProductColor(item)) })),
          item,
        };
      }),
    ).then((list) => !cancelled && setTargets(list));
    return () => {
      cancelled = true;
    };
  }, [phase, crossSell, targets.length, lang]);

  // ─── First document ──────────────────────────────────────────────────
  const initialDoc: StudioExtensions["initialDoc"] = async ({ specs, setVariant, assets }) => {
    // «Ajustează în editor» on the product page: the refused file over the whole print area, to frame and approve.
    const handed = walkIn ? null : takeOwnFileForStudio(kind, product.slug);
    const own: File | null = handed?.file ?? null;
    // The same size as the product page's check: anything else is a catalog fault (logged; the Studio's zone prints).
    if (handed && specs[0] && !ownFileZoneMatches(handed.layoutCm, specs[0])) {
      console.warn("[studio] own file: page size", handed.layoutCm, "≠ Studio zone", specs[0].widthMm, "×", specs[0].heightMm, "mm");
    }
    // The link says a file was handed over, but none is here (the page was reloaded, it waited too long) or the
    // editor could not open it: said on the first screen, with the way to upload it here.
    const ownAsked: string | null = walkIn || own ? null : new URLSearchParams(window.location.search).get("own");
    if (ownAsked === "1" || ownAsked === "type") setNote(shopT(ownAsked === "type" ? "ownFileWrongType" : "ownFileLost"));
    if (own) {
      try {
        const pdf = isOwnFilePdf(own) ? await pdfPagePicture(own, specs[0]!) : null;
        const a = await assets.addFile(pdf?.picture ?? own);
        const photo = { localId: a.localId, naturalW: a.naturalW, naturalH: a.naturalH, mime: a.mime };
        setNote(pdf && pdf.pages > 1 ? constructorT(lang)("pdfFirst", { n: pdf.pages }) : null);
        if (isPen) {
          // Pens: the file is the logo of the form (laid out whole on the barrel).
          const base: StudioDoc = emptyStudioDoc(kind, initialSurfaceBases(specs));
          setPhase("form");
          return penFormDoc(base, penFormLayout(specs[0]!, { ...PEN_FORM_EMPTY, logo: photo }, "#000000", measureText));
        }
        setPhase("personalise");
        return ownFileDoc(kind, specs, photo);
      } catch (e) {
        console.error("[studio] own file:", e);
        setNote(isOwnFilePdf(own) ? constructorT(lang)("pdfHere") : shopT("uploadFailed"));
        setPhase(startPhase);
        return null;
      }
    }
    if (editLine?.design?.studio) {
      const stored = await loadDoc(editLine.design.studio.docId);
      if (stored) {
        // The variant asked for in the link (another colour picked on the product page) wins over the one the
        // design was made on: the design moves to it, and is approved again.
        const asked: ShopVariant | undefined = variantId && variantId !== stored.variantId ? product.variants.find((v) => v.id === variantId) : undefined;
        if (asked) setVariant(asked.id);
        else if (stored.variantId) setVariant(stored.variantId);
        // A card made in the short edit opens there again (its picks were saved with it).
        const short: CardShortState | null = isSheet && stored.step === "cardShort" ? parseCardShortState(stored.cardShort) : null;
        if (short) {
          setCardShort(short);
          if (isFlyer) setFlyerPhoto(short.photo);
          setPhase("cardShort");
          return stored.doc;
        }
        // In the constructor's steps the design is changed on «Оформление»; a pen made in the editor opens there (the form would lay it out anew).
        const inSteps: Phase = host && !isPen ? "personalise" : "edit";
        setPhase(openAt ?? (toVerify ? "verify" : isPen && isPenFormDoc(stored.doc) ? "form" : inSteps));
        return asked && (kind === "thermos" || kind === "notebook") ? inkForProduct(stored.doc, asked.hex) : stored.doc;
      }
      setNote(t("photosMissing"));
      setPhase(startPhase);
      return null;
    }
    if (fromId) {
      const stored = await loadDoc(fromId);
      if (stored) {
        const d: StudioDoc = stored.doc.kind === kind ? stored.doc : adaptStudioDoc(stored.doc, kind, specs);
        setNote(t("fromOther"));
        setPhase(fromEdit ? "edit" : "verify");
        return { ...d, id: studioId("d") };
      }
    }
    if (!forceNew) {
      // Only drafts of this very product: another pen / mug has another print size and look.
      const drafts = resumableDrafts(await listDocs(kind), cartDocIds, product.slug);
      if (drafts[0]) {
        // The colour / size it was made for comes back with the design.
        if (drafts[0].variantId) setVariant(drafts[0].variantId);
        resumeStep.current = drafts[0].step ?? null;
        resumeShort.current = isSheet && drafts[0].step === "cardShort" ? parseCardShortState(drafts[0].cardShort) : null;
        setPhase("resume");
        return drafts[0].doc;
      }
    }
    setPhase(startPhase);
    return null;
  };

  const extensions: StudioExtensions = {
    // Business cards: «Datele mele» first (the details are the card).
    initialTool: isSheet ? "mydata" : "templates",
    ...(isPillow
      ? {
          surfaceBar: (api: StudioEditorApi) => (phase === "edit" ? <StudioPillowSides api={api} /> : null),
          surfaceBarStart: true,
          canvasBackdrop: (api: StudioEditorApi) => pillowCanvasBackdrop(api),
        }
      : {}),
    ...(isSheet ? { surfaceBar: (api: StudioEditorApi) => (phase === "edit" ? <StudioCardSideBar api={api} fields={fields} /> : null) } : {}),
    initialDoc,
    onDocChange,
    ...(walkIn ? { tools: STUDIO_TOOLS.filter((x) => x !== "product" && x !== "mydata") } : {}),
    status: () => (walkIn ? null : saveState === "saving" ? t("saving") : t("saved")),
    panels: {
      templates: (api) => <StudioTemplatesPanel api={api} fields={fields} />,
      mydata: (api) => <StudioMyDataPanel api={api} fields={fields} onFields={setFields} />,
    },
    extraColors: () => STUDIO_COLOR_FIELD_KEYS.map((k) => fields[k]).filter((c): c is string => !!c),
    // Upright on a thermos: what is typed in the editor shrinks to the 2 cm it has (lines as the customer breaks them).
    ...(kind === "thermos"
      ? {
          fitText: (l: StudioTextLayer, api: StudioEditorApi) => {
            if (docThermosLayout(api.doc) !== "across") return l;
            const surface = api.doc.surfaces[0]!;
            if (l.name === LETTERS_MARK) return fitThermosText(l, measureText, surface, null);
            // A monogram typed by hand no longer follows the name.
            const typed: StudioTextLayer = l.name === INITIAL_MARK ? { ...l, name: undefined } : l;
            const fit = (x: StudioTextLayer) => fitTextInZone(x, measureText, { widthMm: surface.widthMm }, { marginMm: surface.safeMm + 0.5, minPt: THERMOS_SMALL_PT });
            const asTyped = fit(typed);
            // A double name too long for one line goes on two, at its hyphen.
            const split: string = typed.text.replace(/(\p{L}-)(?=\p{L})/gu, "$1\n");
            const broken = split === typed.text || asTyped.sizePt >= typed.sizePt ? asTyped : fit({ ...typed, text: split });
            const best = broken.sizePt > asTyped.sizePt * 1.04 ? { ...broken, typed: typed.text } : asTyped;
            return { ...best, lineHeight: lineHeightFor(best.text, best.autoSize?.lh ?? best.lineHeight) };
          },
        }
      : {}),
    myFields: (api) => {
      const out: StudioFields = { ...fieldsFromDoc(api.doc) };
      for (const [k, v] of Object.entries(fields)) if (typeof v === "string" && v.trim()) (out as Record<string, string>)[k] = v;
      return out;
    },
    rightPanelTop: (api) => <QualityPanel api={api} />,
    // Business cards: no product preview over the canvas (flat card; the sides switch sits on top).
    // Puzzles and mouse pads neither: flat as the canvas, no 3D (the drawn puzzle is on «Оформление» and «Проверка»).
    ...(isSheet || isFlatFileKind(kind) ? {} : { canvasOverlay: (api: StudioEditorApi) => <StudioPreviewDock api={api} /> }),
    primaryAction: (api) =>
      phase === "edit" ? (
        <PrimaryAction
          api={api}
          hidePrice={(isPen || isSheet || isPillow) && api.isPhone}
          // In the steps the editor belongs to «Оформление»: «Готово» goes back there.
          onContinue={() => setPhase(host ? (isPen ? "form" : "personalise") : "verify")}
        />
      ) : null,
    screen: (api) => {
      // Finished for a white mug, now on a coloured one (another colour or model, a draft, the browser's «forward»):
      // back to «Дизайн», where the templates of this colour are; the name goes with it.
      const misfit: boolean = kind === "mug" && !designFitsBody(api.doc, api.bodyColor);
      if (misfit && (phase === "personalise" || phase === "edit" || phase === "verify")) return <BackToStart onBack={() => setPhase("start")} />;
      switch (phase) {
        case "loading":
          return null;
        case "resume":
          return (
            <div className="mx-auto flex max-w-md flex-col gap-4 px-4 py-12">
              <h1 className="m-0 text-2xl font-extrabold">{t("resumeTitle")}</h1>
              <p className="m-0 text-sm text-(--muted)">{t("resumeLead")}</p>
              <ResumePicture api={api} />
              <button
                type="button"
                className="min-h-12 rounded-xl bg-(--ink) font-extrabold text-white"
                onClick={() => {
                  if (resumeShort.current) {
                    setCardShort(resumeShort.current);
                    if (isFlyer) setFlyerPhoto(resumeShort.current.photo);
                    setPhase("cardShort");
                    return;
                  }
                  const onForm: boolean = resumeStep.current === "personalise" || (host != null && !isPen && resumeStep.current !== "edit");
                  setPhase(isPen && isPenFormDoc(api.doc) ? "form" : onForm ? "personalise" : "edit");
                }}
              >
                {t("resumeYes")}
              </button>
              <button
                type="button"
                className="min-h-12 rounded-xl border-[1.5px] border-(--line2) font-bold"
                onClick={() => {
                  api.replaceDoc(emptyStudioDoc(kind, initialSurfaceBases(api.specs)), { resetHistory: true });
                  // The draft brought its own colour: a new design starts on the one picked on the product page.
                  if (variantId && product.variants.some((v) => v.id === variantId)) api.setVariant(variantId);
                  resumeShort.current = null;
                  setCardShort(null);
                  setPhase(startPhase);
                }}
              >
                {t("resumeNo")}
              </button>
            </div>
          );
        case "start":
          if (isSheet) {
            return (
              <>
                {note ? <p className="m-0 bg-[#faf3dc] px-4 py-2 text-sm font-semibold text-[#7a6512]">{note}</p> : null}
                <StudioCardStart
                  api={api}
                  fields={fields}
                  onFields={setFields}
                  initialStep={cardStartStep}
                  {...(isFlyer ? { photo: flyerPhoto, onPhoto: setFlyerPhoto, onFormat: setFlyerFormat } : {})}
                  onPick={async (tpl) => {
                    // Flyers: the start screen's photo goes into the picked template.
                    const state: CardShortState = isFlyer ? { ...cardShortStart(tpl), photo: flyerPhoto } : cardShortStart(tpl);
                    const r = await cardShortDocMeasured(state, { fields, lang: api.lang, specs: api.specs, id: studioId("d") });
                    if (!r) return;
                    api.replaceDoc(r.doc, { resetHistory: true });
                    api.select(null);
                    api.setSurface(CARD_FRONT_ID);
                    setNote(null);
                    setCardShort(state);
                    setShortSide("front");
                    setPhase("cardShort");
                  }}
                  onBlank={() => {
                    api.replaceDoc(cardWithFields(emptyStudioDoc(isFlyer ? "flyer" : "card", initialSurfaceBases(api.specs)), fields), { resetHistory: true });
                    api.select(null);
                    api.setSurface(CARD_FRONT_ID);
                    setNote(null);
                    setCardShort(null);
                    setPhase("edit");
                  }}
                />
              </>
            );
          }
          return (
            <>
              {note ? <p className="m-0 bg-[#faf3dc] px-4 py-2 text-sm font-semibold text-[#7a6512]">{note}</p> : null}
              {misfit ? <p role="status" data-studio-white-only className="m-0 bg-[#faf3dc] px-4 py-2 text-sm font-semibold text-[#7a6512]">{constructorT(lang)("whiteOnly")}</p> : null}
              <StudioStartScreen
                api={api}
                fields={fields}
                starter={starter}
                onStarter={setStarter}
                occasion={occasion}
                onNext={() => setPhase("personalise")}
                onStart={(doc, next, said) => {
                  api.replaceDoc(withAskedBack(doc, api, next), { resetHistory: true });
                  api.select(null);
                  setNote(said ?? null);
                  setPhase(next);
                }}
              />
            </>
          );
        case "form":
          return (
            <>
              {note ? <p className="m-0 bg-[#faf3dc] px-4 py-2 text-sm font-semibold text-[#7a6512]">{note}</p> : null}
              <StudioPenForm
                api={api}
                lastSignature={penSig.current}
                onSignature={(sig) => {
                  penSig.current = sig;
                }}
                onContinue={() => {
                  api.select(null);
                  setNote(null);
                  setPhase("verify");
                }}
                onAdvanced={() => {
                  api.select(null);
                  setNote(null);
                  setPhase("edit");
                }}
              />
            </>
          );
        case "cardShort":
          if (!cardShort) return null;
          return (
            <StudioCardShort
              api={api}
              fields={fields}
              onFields={setFields}
              state={cardShort}
              onState={(s) => {
                setCardShort(s);
                if (isFlyer) setFlyerPhoto(s.photo);
              }}
              {...(isFlyer ? { onFormat: setFlyerFormat } : {})}
              initialSide={shortSide}
              onAdvanced={() => {
                // From here on the full editor owns the card (no way back to the short form).
                setCardShort(null);
                api.select(null);
                api.setSurface(CARD_FRONT_ID);
                setPhase("edit");
              }}
              onContinue={() => {
                api.select(null);
                setPhase("verify");
              }}
              onGallery={() => {
                setCardStartStep("gallery");
                setPhase("start");
              }}
            />
          );
        case "personalise":
          return (
            <StudioPersonalise
              api={api}
              note={note}
              onEdit={(layerId) => {
                api.select(layerId ?? null);
                setPhase("edit");
              }}
              onContinue={() => setPhase("verify")}
            />
          );
        case "verify":
          if (isSheet) {
            return (
              <CardVerifyStep
                api={api}
                editLine={editLine}
                short={cardShort}
                fields={fields}
                {...(isFlyer ? { onShort: setCardShort, onFormat: setFlyerFormat } : {})}
                onBack={() => {
                  setNote(null);
                  setShortSide("front");
                  setPhase(cardShort ? "cardShort" : "edit");
                }}
                onEditBack={() => {
                  setNote(null);
                  api.select(null);
                  api.setSurface(CARD_BACK_ID);
                  setShortSide("back");
                  setPhase(cardShort ? "cardShort" : "edit");
                }}
                onAdded={(_doc, line) => {
                  setNote(null);
                  setCardShort(null);
                  setAdded(line);
                  setPhase("done");
                }}
              />
            );
          }
          return (
            <VerifyStep
              api={api}
              editLine={editLine}
              note={note}
              onAdded={(_doc, line) => {
                // The cross-sell copy this page opened from is in the cart now: not a draft to resume.
                if (fromId) void deleteDoc(fromId);
                setNote(null);
                setAdded(line);
                setPhase("done");
              }}
            />
          );
        case "done": {
          if (!added) return null;
          // Mugs / pens: their own slug and colour; cards / flyers have one product each.
          const opts = { slug: isSheet ? null : product.slug, variant: isSheet ? null : (api.variant?.id ?? null) };
          return (
            <StudioAdded
              line={added}
              updated={editLine?.id === added.id}
              lang={lang}
              onAgain={() => onStartOver(null, opts)}
              onEdit={() => onStartOver(added.id, opts)}
              also={also}
              crossSell={
                targets.length ? (
                  <StudioCrossSell
                    doc={api.doc}
                    fromKind={kind}
                    lang={lang}
                    renderAssets={api.renderAssets}
                    targets={targets}
                    title={t("otherProducts")}
                    onAdd={async (tg) => {
                      // The adapted copy goes to its own Studio page, straight to «Verifică designul».
                      const id = studioId("d");
                      await saveDoc({ id, kind: tg.kind, doc: { ...tg.doc, id }, slug: tg.slug });
                      router.push(href(studioEditorPath(tg.kind, { slug: tg.slug, from: id })));
                    }}
                    onEdit={async (tg) => {
                      // «Editează»: the same adapted copy, opened in the editor.
                      const id = studioId("d");
                      await saveDoc({ id, kind: tg.kind, doc: { ...tg.doc, id }, slug: tg.slug });
                      router.push(href(studioEditorPath(tg.kind, { slug: tg.slug, from: id, step: "edit" })));
                    }}
                    onStart={(tg) => router.push(href(studioEditorPath(tg.kind, { slug: tg.slug, fresh: true })))}
                  />
                ) : null
              }
            />
          );
        }
        default:
          return null;
      }
    },
  };

  if (flyerFormat == null) {
    return (
      <p className="m-0 py-16 text-center text-(--muted2)" aria-busy="true">
        …
      </p>
    );
  }
  return <StudioApp kind={kind} product={product} variantId={variantId} editId={editLine?.id ?? null} extensions={extensions} printOverride={flyerPrintArea} />;
}

function QualityPanel({ api }: { api: StudioEditorApi }) {
  const q = useStudioQuality(api);
  return (
    <StudioQualityList
      q={q}
      lang={api.lang}
      selectedId={api.selectedId}
      onPick={(it) => {
        // A card's back item: show the back first.
        if (it.surfaceId) api.setSurface(it.surfaceId);
        if (it.layerId) api.select(it.layerId);
      }}
    />
  );
}

function CardVerifyStep(props: {
  api: StudioEditorApi;
  editLine: CartLine | null;
  short: CardShortState | null;
  fields: StudioFields;
  onBack: () => void;
  onAdded: (doc: StudioDoc, line: CartLine) => void;
  onShort?: (s: CardShortState) => void;
  onFormat?: (f: FlyerFormatId) => void;
  onEditBack?: () => void;
}) {
  const q = useStudioQuality(props.api);
  const { api, short, fields } = props;
  // Flyers from the short edit: another format or the back turned on / off here re-draws the document
  // from its picks (not on arrival — the short edit drew it already).
  const redrawKey: string = api.kind === "flyer" && short ? `${api.specs.map((s) => `${s.id}:${s.widthMm}x${s.heightMm}`).join(",")}|${JSON.stringify(short)}` : "";
  const firstKey = useRef(redrawKey);
  const seq = useRef(0);
  // The picks the document on screen was drawn from: until it follows a new pick, nothing is added to the cart.
  const [drawnKey, setDrawnKey] = useState(redrawKey);
  useEffect(() => {
    if (!redrawKey || !short || redrawKey === firstKey.current) return;
    firstKey.current = "";
    const n = ++seq.current;
    const forKey: string = redrawKey;
    void cardShortDocMeasured(short, { fields, lang: api.lang, specs: api.specs, id: api.doc.id }).then((r) => {
      if (n !== seq.current) return;
      if (r) api.replaceDoc(r.doc);
      setDrawnKey(forKey);
    });
    // `redrawKey` stands for the specs and the picks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [redrawKey]);
  return (
    <StudioCardVerify
      api={api}
      quality={q}
      editLine={props.editLine}
      short={short}
      fields={fields}
      relayout={redrawKey !== "" && drawnKey !== redrawKey}
      onBack={props.onBack}
      onAdded={props.onAdded}
      {...(props.onEditBack ? { onEditBack: props.onEditBack } : {})}
      {...(props.onShort ? { onShort: props.onShort } : {})}
      {...(props.onFormat ? { onFormat: props.onFormat } : {})}
    />
  );
}

function VerifyStep(props: { api: StudioEditorApi; editLine: CartLine | null; note: string | null; onAdded: (doc: StudioDoc, line: CartLine) => void }) {
  const q = useStudioQuality(props.api);
  return (
    <StudioVerifyScreen
      api={props.api}
      quality={q}
      editLine={props.editLine}
      note={props.note}
      onAdded={props.onAdded}
    />
  );
}

/** Top bar: quality chip, unit price, «Continuă» (blocked by red items; yellow ones are acknowledged first). */
function PrimaryAction({ api, onContinue, hidePrice = false }: { api: StudioEditorApi; onContinue: () => void; hidePrice?: boolean }) {
  const t = studioShopT(api.lang);
  const q = useStudioQuality(api);
  const [dialog, setDialog] = useState(false);
  // Business cards / flyers: the default pack with the sides the design has now (flyers: in its format).
  const cardSidesKey: number = isSheetKind(api.kind) ? api.doc.surfaces.length : 0;
  const sides: 1 | 2 = api.kind === "pillow" ? pillowSides(api.doc) : 1;
  const flyerFmt: FlyerFormatId | null = api.kind === "flyer" ? flyerFormatOfSpecs(api.specs) : null;
  const quoteLine = useMemo(
    () =>
      api.kind === "card"
        ? cardQuoteLine(api.doc)
        : flyerFmt
          ? flyerQuoteLine(api.doc, flyerDefaultOptions(flyerFmt))
          : api.variant
            ? studioQuoteLine(api.kind, api.product, api.variant, 1, sides)
            : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a card re-quotes only when a side is added / removed
    [api.kind, api.product, api.variant, cardSidesKey, flyerFmt, sides],
  );
  // Flyers: the list price at once (another format never shows the previous one); the rest: the live quote.
  const quote = useStudioQuote(flyerFmt ? null : quoteLine, api.lang, api.variant, 1, sides);
  const price: number | null = flyerFmt
    ? flyerListTotal(quoteLine)
    : quote.status === "done" && quote.line.ok
      ? quote.line.total
      : quote.status === "loading" && quote.previous?.ok
        ? quote.previous.total
        : null;
  const host = useStudioHost();
  const walkIn: boolean = host?.walkIn != null;
  const go = () => {
    if (!host && (q.blocks || q.yellow > 0)) setDialog(true);
    else onContinue();
  };
  return (
    <>
      <StudioQualityChip q={q} lang={api.lang} onClick={() => setDialog(true)} compact={api.isPhone} />
      {price != null && !hidePrice && !walkIn && !api.isPhone ? (
        <span className="text-sm font-extrabold whitespace-nowrap md:text-base" data-studio-top-price>
          {isSheetKind(api.kind)
            ? studioCardT(api.lang)("priceTop", { price: formatPrice(price, api.lang), n: api.kind === "flyer" ? flyerProduct().defaultPack : SHOP_BC_DEFAULT_PACK })
            : formatPrice(price, api.lang)}
        </span>
      ) : null}
      <button
        type="button"
        data-studio-continue
        onClick={go}
        disabled={q.blocks && !host}
        title={q.blocks && !host ? t("qualityBlocked") : undefined}
        aria-describedby={q.blocks && !host ? "studio-blocked" : undefined}
        className="shop-btn-dark flex h-11 flex-none items-center rounded-[10px] bg-(--ink) px-3 text-sm font-extrabold whitespace-nowrap text-white disabled:opacity-40 md:px-4 md:text-[15px]"
      >
        {walkIn ? (
          constructorT(api.lang)("done")
        ) : api.isPhone ? (
          // A phone has no room for the price beside the button: it stands in it.
          <span className="flex flex-col items-center leading-tight">
            <span>{host ? constructorT(api.lang)("done") : t("inCart")}</span>
            {price != null && !hidePrice ? (
              <span className="text-[11px] font-bold opacity-85" data-studio-top-price>
                {formatPrice(price, api.lang)}
              </span>
            ) : null}
          </span>
        ) : host ? (
          constructorT(api.lang)("done")
        ) : (
          t("continue")
        )}
      </button>
      <span id="studio-blocked" className="sr-only">
        {q.blocks ? t("qualityBlocked") : ""}
      </span>
      {dialog ? (
        <StudioQualityDialog
          q={q}
          lang={api.lang}
          onPick={(it) => {
            if (it.surfaceId && api.kind === "pillow") api.setSurface(it.surfaceId);
            if (it.layerId) api.select(it.layerId);
            setDialog(false);
          }}
          onAccept={() => {
            setDialog(false);
            onContinue();
          }}
          onClose={() => setDialog(false)}
        />
      ) : null}
    </>
  );
}

/** A step this design has no business on: straight back to «Дизайн». */
function BackToStart({ onBack }: { onBack: () => void }) {
  const go = useRef(onBack);
  useEffect(() => go.current(), []);
  return null;
}

/** The saved design on the product, on «Continui designul început?». */
function ResumePicture({ api }: { api: StudioEditorApi }) {
  const look = useStudioProductLook(api);
  const assets = useStableAssets(api.renderAssets);
  return (
    <div className="overflow-hidden rounded-xl" data-studio-resume-picture>
      <StudioLivePicture
        doc={api.doc}
        spec={api.spec}
        assets={assets}
        look={look}
        version={api.version}
        label={studioStartT(api.lang)("previewAlt")}
        centerMm={pictureCenterMm(api.doc, api.spec, look)}
      />
    </div>
  );
}
