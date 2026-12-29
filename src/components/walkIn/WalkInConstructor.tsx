"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import CabinetHeaderBadge from "@/components/CabinetHeaderBadge";
import CabinetLoginCta from "@/components/CabinetLoginCta";
import { LazyPartWait, type LazyPartReload } from "@/components/LazyPartWait";
import { IdleResetDialog } from "@/components/IdleResetDialog";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ConstructorAction, ConstructorChoice, ConstructorFrame, ConstructorStep } from "@/components/constructor/ConstructorFrame";
import type { ArtworkState } from "@/components/shop/ArtworkUpload";
import { pickedPrintMethod } from "@/lib/printClean/uploadCheck";
import { lazyPart, type LazyPart } from "@/lib/chunks/lazyPart";
import { artworkErrorText } from "@/lib/files/lineArtwork";
import { ShopLangProvider } from "@/components/shop/ShopLangProvider";
import { QtyStepper } from "@/components/shop/ProductBits";
import { STUDIO_HOST_PHASES, type StudioHostApi, type StudioHostPhase } from "@/components/shop/studio/StudioHost";
import { OrderConsentCheckbox } from "@/components/upload/OrderConsentCheckbox";
import { SubmitErrorNote } from "@/components/upload/SubmitErrorNote";
import { MAX_ADMIN_COPIES } from "@/app/admin/_components/orderForms";
import { useCabinetSession } from "@/hooks/useCabinetSession";
import { useIdleReset } from "@/hooks/useIdleReset";
import { useStepHistory } from "@/hooks/useStepHistory";
import { useSubmitIds } from "@/hooks/useSubmitIds";
import { GUEST_PRODUCT_MAX_QUANTITY, isValidOrderPhone } from "@/lib/guestOrderLimits";
import { orderConsentPayload } from "@/lib/orderConsent";
import { orderSendFailure, orderSendText, sendOrder, type OrderSendFailure } from "@/lib/orderSubmit/sendOrder";
import { artworkOffShape } from "@/lib/storefront/artworkCheck";
import { formatPrice } from "@/lib/storefront/format";
import type { ShopLang } from "@/lib/storefront/i18n";
import { shopCmSizeText } from "@/lib/storefront/sizes";
import type { ShopProduct, ShopVariant } from "@/lib/storefront/types";
import { constructorT } from "@/lib/studio/i18n.constructor";
import { studioPillowT } from "@/lib/studio/i18n.pillow";
import { studioVariantChoiceKind } from "@/lib/studio/verifyChecklist";
import type { OrderContactInfo } from "@/lib/studioInfo/orderContact";
import { ensureTurnstilePass } from "@/lib/turnstile/client";
import { walkInText } from "@/lib/walkIn/walkInText";
import { bindWalkInModel, keepWalkInModel, takeWalkInModel } from "@/lib/walkIn/walkInReload";
import { OTHER_MODEL, WALK_IN, type WalkInArtwork, type WalkInKind } from "@/lib/walkIn/walkInKinds";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { WalkInModels } from "./WalkInModels";
import { WalkInSuccess } from "./WalkInSuccess";

const Spinner = () => (
  <div className="flex h-full min-h-[120px] items-center justify-center">
    <div className="app-spinner" aria-label="Loading" role="status" />
  </div>
);
function Wait({ part, reload }: { part: LazyPart; reload: LazyPartReload }) {
  return <LazyPartWait part={part} lang={useLanguageStore((s) => s.locale)} spinner={<Spinner />} reload={reload} />;
}
/** The anvi.md Studio with its 3D. Nothing but the model is chosen before it opens. */
const studioPart = lazyPart();
const anewWithModel: LazyPartReload = {
  note: "keepsModel",
  go: () => {
    keepWalkInModel();
    window.location.reload();
  },
};
const WalkInStudio = dynamic(() => studioPart.load(() => import("./WalkInStudio")), { ssr: false, loading: () => <Wait part={studioPart} reload={anewWithModel} /> });
/** The upload boxes: loaded with the «own file» step. */
const filesPart = lazyPart();
const WalkInFiles = dynamic(() => filesPart.load(() => import("./WalkInFiles")), { ssr: false, loading: () => <Wait part={filesPart} reload={{ note: "losesOrder" }} /> });

/** The page's own screens; the others are the Studio's. `file` and `check` are the way of a ready file. */
type Own = "model" | "file" | "check" | "order" | "done";
type Screen = Own | StudioHostPhase;
const SCREEN_RANK: Record<Screen, number> = { done: 0, model: 0, start: 1, file: 2, personalise: 2, form: 2, edit: 3, check: 4, verify: 4, order: 5 };
const isStudioScreen = (s: Screen): s is StudioHostPhase => (STUDIO_HOST_PHASES as readonly string[]).includes(s);

/** The steps as the visitor sees them, the same names for every product. */
type StepKey = "model" | "design" | "customise" | "check" | "order";
const STEP_OF: Record<Screen, StepKey> = { model: "model", start: "design", file: "customise", personalise: "customise", form: "customise", edit: "customise", check: "check", verify: "check", order: "order", done: "order" };
const STEP_NAME = { model: "stepModel", design: "stepDesign", customise: "stepCustomise", check: "stepCheck", order: "stepOrder" } as const;

/** What will be ordered: a design approved in the Studio or the visitor's own file, already uploaded. */
interface Artwork extends WalkInArtwork {
  source: "studio" | "file";
  /** What is printed, whatever the upload is called: approving the same design again is the same order. */
  content: string;
  preview: string | null;
}

/**
 * The one constructor of print.anvi.md (`/mug`, `/notebook`, `/pen`,
 * `/thermos`, `/pillow`, `/puzzle`, `/mousepad`): model, design, customising, check, order in one
 * frame. The middle steps are ANVI Studio's (`StudioHostContext`), or the
 * visitor's own file; the order is the product's (`WALK_IN`).
 */
export function WalkInConstructor({
  kind,
  models: byLang,
  showPublicCabinetLoginCta,
  contactInfo,
}: {
  kind: WalkInKind;
  /** The models in the three languages (prices: this visitor's); empty when nothing can be ordered now. */
  models: Record<ShopLang, ShopProduct[]>;
  showPublicCabinetLoginCta: boolean;
  contactInfo?: OrderContactInfo;
}) {
  const { t: shared, locale } = useLanguageStore();
  const t = walkInText(shared, locale);
  const tc = constructorT(locale);
  const config = WALK_IN[kind];
  const pillow: boolean = kind === "pillow";
  const customise: StudioHostPhase = kind === "pen" ? "form" : "personalise";
  const router = useRouter();

  const models: ShopProduct[] = byLang[locale];
  // «Другое» alone (nothing in stock) is said too: what is needed goes into the wishes.
  const choice: boolean = models.length > 1 || models[0]?.slug === OTHER_MODEL;
  const first: Screen = choice ? "model" : kind === "pen" ? "form" : "start";
  const [slug, setSlug] = useState<string>(models[0]?.slug ?? "");
  const product: ShopProduct | undefined = models.find((m) => m.slug === slug) ?? models[0];
  const [variantId, setVariantId] = useState<string>(product?.variants[0]?.id ?? "");
  const variant: ShopVariant | undefined = product?.variants.find((v) => v.id === variantId) ?? product?.variants[0];

  /** The page's screen, or the Studio. It stays mounted behind the later steps: «Назад» finds the design as it was. */
  const [own, setOwn] = useState<Own | null>(choice ? "model" : null);
  const [phase, setPhase] = useState<StudioHostPhase>(kind === "pen" ? "form" : "start");
  const showPhase = useRef<((p: StudioHostPhase) => void) | null>(null);
  const [studioOpened, setStudioOpened] = useState(!choice);
  const [hasDesign, setHasDesign] = useState(false);
  const [studioBusy, setStudioBusy] = useState(false);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  /** A new number: a new visitor, a new Studio. */
  const [visit, setVisit] = useState(0);
  const [touched, setTouched] = useState(false);

  const [artwork, setArtwork] = useState<Artwork | null>(null);
  const [file, setFile] = useState<ArtworkState | null>(null);
  const [fileBack, setFileBack] = useState<ArtworkState | null>(null);
  const [sidesPicked, setSides] = useState<1 | 2>(1);
  const [fileApproved, setFileApproved] = useState(false);

  const [quantityPicked, setQuantity] = useState(1);
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState(false);
  const [notes, setNotes] = useState("");
  const [consent, setConsent] = useState(false);
  const submitIds = useSubmitIds();
  const [submitting, setSubmitting] = useState(false);
  const [submitFailed, setSubmitFailed] = useState<{ kind: OrderSendFailure | null; text?: string | null } | null>(null);
  const [order, setOrder] = useState<{ orderNumber: number; publicToken: string } | null>(null);

  const session = useCabinetSession();
  const signedIn: boolean = session.status === "authenticated";
  const cabinetPhone: string | null = session.session?.studioCustomer?.phone ?? null;
  const maxQuantity: number = signedIn ? Math.min(MAX_ADMIN_COPIES, config.maxSignedIn) : GUEST_PRODUCT_MAX_QUANTITY;
  const quantity: number = Math.min(quantityPicked, maxQuantity);
  useEffect(() => {
    if (signedIn && cabinetPhone) {
      setPhone(cabinetPhone);
      setPhoneError(false);
    }
  }, [signedIn, cabinetPhone]);

  const hidePrice: boolean = config.hidePriceWhenSignedIn && signedIn;
  /** The back can be printed where its price is on the stock card. */
  const sides: 1 | 2 = pillow && variant?.secondSidePrice != null ? sidesPicked : 1;
  const fileReady: boolean = file?.status === "done" && (sides === 1 || fileBack?.status === "done");
  const phoneValid: boolean = signedIn ? phone.length >= 8 : isValidOrderPhone(phone);

  // ─── Steps ───────────────────────────────────────────────────────────────
  const screen: Screen = order ? "done" : (own ?? phase);
  const inStudio: boolean = order == null && own == null;
  const show = (s: Screen) => {
    if (s === "done") return;
    // What is printed may change on any step before the order: it is approved and uploaded again.
    if (s !== "order") setArtwork(null);
    if (isStudioScreen(s)) {
      setStudioOpened(true);
      setOwn(null);
      setPhase(s);
      showPhase.current?.(s);
      return;
    }
    // Back at the models the design waits on its first step: another model is drawn there anew.
    if (s === "model" && studioOpened) {
      const at: StudioHostPhase = kind === "pen" ? "form" : "start";
      setPhase(at);
      showPhase.current?.(at);
    }
    setOwn(s);
  };
  const before = (s: Screen): Screen | null => {
    switch (s) {
      case "order":
        return artwork?.source === "file" ? "check" : "verify";
      case "check":
        return "file";
      case "verify":
      case "edit":
        return customise;
      case "file":
      case "personalise":
        return "start";
      case "start":
      case "form":
        return choice ? "model" : null;
      default:
        return null;
    }
  };
  const back = () => {
    const to: Screen | null = before(screen);
    if (to) show(to);
    else router.push("/");
  };
  const steps = (["model", "design", "customise", "check", "order"] as const).filter((k) => (k !== "model" || choice) && (k !== "design" || kind !== "pen")).map((key) => ({ key, label: tc(STEP_NAME[key]) }));
  const ownFileWay: boolean = own === "file" || own === "check" || artwork?.source === "file";
  const toStep = (key: string) =>
    show(key === "model" ? "model" : key === "design" ? "start" : key === "customise" ? (ownFileWay ? "file" : customise) : ownFileWay ? "check" : "verify");
  const reach = useRef<(s: Screen) => void>(show);
  useEffect(() => {
    reach.current = show;
  });
  // The browser's «back» (and the swipe on a phone): one step back here before it leaves the page.
  useStepHistory({
    step: screen,
    rankOf: (k) => SCREEN_RANK[k as Screen],
    available: (k) => {
      if (order) return false;
      if (k === "order") return artwork != null;
      if (k === "check") return fileReady;
      return k === "personalise" || k === "edit" || k === "verify" ? hasDesign : true;
    },
    busy: submitting || studioBusy,
    onStep: (k) => show(k as Screen),
  });

  // ─── The Studio's host ───────────────────────────────────────────────────
  const start = (
    <>
      <DataNotice text={t.upload.dataNotice} />
      <CabinetLoginCta enabled={showPublicCabinetLoginCta} className="mt-0" />
    </>
  );
  const host: StudioHostApi = {
    footer: inStudio ? footer : null,
    onChangeVariant: () => show(kind === "pen" ? customise : product && product.variants.length > 1 ? "start" : choice ? "model" : "start"),
    ...(config.ownFiles ? { onOwnFile: () => show("file") } : {}),
    startNote: start,
    quantity,
    onQuantity: setQuantity,
    maxQuantity,
    onPhase: (p) => {
      // (Nothing to resume and no cart here.)
      if (p === "resume" || p === "done") return;
      setPhase(p);
      if (p !== "start") setHasDesign(true);
    },
    bindPhase: (fn) => {
      showPhase.current = fn;
    },
    onBusy: setStudioBusy,
    walkIn: {
      withPhotos: config.withPhotos,
      hidePrice,
      priceOf: config.price,
      variantId: variant?.id ?? "",
      onVariant: setVariantId,
      beforeUpload: ensureTurnstilePass,
      onDone: (d) => {
        setArtwork({ source: "studio", variantId: d.variantId, content: d.design, file: d.file, backFile: d.backFile ?? null, layout: d.layout, preview: d.preview });
        reach.current("order");
      },
    },
  };

  // ─── A visitor gone: nothing stays (it may be the studio's own computer) ──
  const reset = () => {
    const m: ShopProduct | undefined = models[0];
    setVisit((n) => n + 1);
    submitIds.clear();
    showPhase.current = null;
    setSlug(m?.slug ?? "");
    setVariantId(m?.variants[0]?.id ?? "");
    setOwn(choice ? "model" : null);
    setPhase(kind === "pen" ? "form" : "start");
    setStudioOpened(!choice);
    setHasDesign(false);
    setStudioBusy(false);
    setTouched(false);
    setArtwork(null);
    setFile(null);
    setFileBack(null);
    setSides(1);
    setFileApproved(false);
    setQuantity(1);
    setPhone(signedIn ? (cabinetPhone ?? "") : "");
    setPhoneError(false);
    setNotes("");
    setConsent(false);
    setSubmitting(false);
    setSubmitFailed(null);
    setOrder(null);
  };
  const resetRef = useRef(reset);
  useEffect(() => {
    resetRef.current = reset;
  });
  // The page was opened anew because the Studio's code did not come: on with the model chosen before.
  const chosen = useRef({ kind, slug, variantId: variant?.id ?? "" });
  useEffect(() => {
    chosen.current = { kind, slug, variantId: variant?.id ?? "" };
  });
  useEffect(() => {
    const kept = takeWalkInModel(kind);
    const m: ShopProduct | undefined = models.find((x) => x.slug === kept?.slug);
    if (m) {
      setSlug(m.slug);
      setVariantId((m.variants.find((v) => v.id === kept!.variantId) ?? m.variants[0])?.id ?? "");
      reach.current(kind === "pen" ? "form" : "start");
    }
    return bindWalkInModel(() => chosen.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on opening
  }, []);
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && resetRef.current();
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  const idle = useIdleReset({
    active: !order && touched,
    busy: submitting || studioBusy || file?.status === "uploading" || fileBack?.status === "uploading",
    onReset: reset,
  });

  // ─── Own file, order ─────────────────────────────────────────────────────
  const priceOf = (v: ShopVariant | undefined, n: number, s: 1 | 2) => (v && !hidePrice ? config.price(v, n, s) : null);
  const takeFile = () => {
    if (file?.status !== "done" || !variant || !fileReady || !fileApproved) return;
    const backRef = sides === 2 && fileBack?.status === "done" ? fileBack.ref : null;
    const pick = (r: { fileKey: string; fileName: string }) => ({ fileKey: r.fileKey, fileName: r.fileName });
    setArtwork({ source: "file", variantId: variant.id, content: [file.ref.fileKey, ...(backRef ? [backRef.fileKey] : [])].join("|"), file: pick(file.ref), backFile: backRef ? pick(backRef) : null, layout: null, preview: file.picture ?? null });
    setOwn("order");
  };
  const submit = async () => {
    if (!artwork || !consent) return;
    if (!phoneValid) return setPhoneError(true);
    setSubmitting(true);
    setSubmitFailed(null);
    try {
      // Anti-bot check (no-op unless TURNSTILE_PROTECT_UPLOADER=1).
      await ensureTurnstilePass();
      const made = await sendOrder<{ id: string; orderNumber: number; publicToken: string }>("/api/orders", {
        productType: kind,
        submitId: submitIds.for({ phone, notes: notes.trim(), quantity, variantId: artwork.variantId, content: artwork.content }),
        phone,
        notes: notes.trim() || undefined,
        ...config.order(artwork, quantity),
        consent: orderConsentPayload(),
      });
      const done = { orderNumber: made.orderNumber, publicToken: made.publicToken };
      reset();
      setOrder(done);
    } catch (err) {
      console.error(`Walk-in ${kind} submission error:`, err);
      setSubmitFailed({ kind: orderSendFailure(err), text: artworkErrorText(err, t.fileMeta, locale) });
    } finally {
      setSubmitting(false);
    }
  };

  const title: string = { mug: t.mug.productMug, notebook: t.notebook.productNotebook, pen: t.pen.productPen, thermos: t.thermos.productThermos, pillow: t.pillow.productPillow, puzzle: t.puzzle.productPuzzle, mousepad: t.mousepad.productMousepad }[kind];
  const otherHint: string = { mug: t.mug.mugProductOtherHint, notebook: t.notebook.notebookProductOtherHint, pen: t.pen.penProductOtherHint, thermos: "", pillow: "", puzzle: "", mousepad: "" }[kind];
  if (order) return <WalkInSuccess order={order} contactInfo={contactInfo} />;

  const other: boolean = slug === OTHER_MODEL;
  const hex: string | null = product && studioVariantChoiceKind(product.variants) === "color" ? (variant?.hex ?? null) : null;
  const variantText: string = product && (product.variants.length > 1 || config.ownFiles) ? (variant?.label ?? "") : "";
  const modelRow = product ? modelFirstPrice(product, config.price) : null;
  const total: number | null = priceOf(variant, quantity, artwork ? (artwork.backFile ? 2 : 1) : sides)?.total ?? null;
  const size = variant?.printCm ?? product?.printAreaCm ?? { widthCm: 17, heightCm: 2.5 };
  // A thermos takes one layout size (the server refuses another); «Подогнать» goes back to the Studio, which fits a picture.
  const box = { printCm: size, printLabel: shopCmSizeText(size.widthCm, size.heightCm, locale), bodyHex: pillow ? null : (variant?.hex ?? null), lidEnd: kind === "thermos", pillow, beforeUpload: ensureTurnstilePass, printMethod: pickedPrintMethod(kind === "thermos" ? "uv_print" : kind), ...(kind === "thermos" ? { exactCm: size, onFit: () => show("start") } : {}) };
  const tPillow = studioPillowT(locale);
  /** Said at the upload already; the check must not promise «exactly so» after it. */
  const offShape: boolean = kind === "thermos" && file?.status === "done" && artworkOffShape(file.px, size);
  const sidesText = (n: 1 | 2): string[] => (pillow ? [tc(n === 2 ? "sides2" : "sides1")] : []);

  const action =
    own === "model" ? (
      <ConstructorAction onClick={() => show(kind === "pen" ? "form" : "start")}>
        {tc("next")}
        {modelRow != null && !hidePrice ? ` · ${formatPrice(modelRow, locale)}` : ""}
      </ConstructorAction>
    ) : own === "file" ? (
      <ConstructorAction disabled={!fileReady} onClick={() => show("check")}>
        {tc("toCheck")}
      </ConstructorAction>
    ) : own === "check" ? (
      <ConstructorAction disabled={!fileReady || !fileApproved} onClick={takeFile}>
        {tc("next")}
      </ConstructorAction>
    ) : own === "order" ? (
      <ConstructorAction disabled={!consent || submitting || !artwork} onClick={() => void submit()} data-testid="walkin-submit">
        {submitting ? t.common.submitting : t.upload.gdprSubmit}
      </ConstructorAction>
    ) : null;

  return (
    <div onPointerDownCapture={() => setTouched(true)} onKeyDownCapture={() => setTouched(true)}>
      {idle.secondsLeft != null ? <IdleResetDialog title={tc("idleTitle")} text={tc("idleText", { s: idle.secondsLeft })} stayLabel={tc("idleStay")} onStay={idle.stay} /> : null}
      <ConstructorFrame
        lang={locale}
        title={title}
        tools={
          <>
            <CabinetHeaderBadge />
            <LanguageSwitcher />
          </>
        }
        steps={steps}
        current={steps.findIndex((s) => s.key === STEP_OF[screen])}
        onStep={toStep}
        onBack={back}
        backInFooter={screen !== first}
        noFooter={screen === "edit" || !product}
        locked={submitting || studioBusy}
        footerRef={setFooter}
        action={action}
      >
        {!product || !variant ? (
          <p role="status" className="m-4 rounded-xl bg-(--soft) px-3 py-6 text-center text-sm text-(--muted)">
            {tc("unavailable")}
          </p>
        ) : null}
        {product && variant && studioOpened ? (
          // `display: none` keeps the design, the photos and the chosen colour for «Назад».
          <div key={visit} hidden={!inStudio} className="absolute inset-0" data-testid={`${kind}-studio`}>
            <WalkInStudio lang={locale} host={host} kind={kind} product={product} variantId={variant.id} />
          </div>
        ) : null}
        {own === "model" ? (
          <ConstructorStep title={tc("modelTitle")} lead={tc(hidePrice ? "modelLeadNoPrice" : "modelLead")} wide>
            <WalkInModels
              lang={locale}
              models={models}
              value={slug}
              otherHint={otherHint}
              price={config.price}
              onPick={(s) => {
                setSlug(s);
                setVariantId(models.find((m) => m.slug === s)?.variants[0]?.id ?? "");
              }}
            />
            {start}
          </ConstructorStep>
        ) : null}
        {own === "file" && variant ? (
          <ConstructorStep title={tc("fileTitle")} lead={tc("fileLead")}>
            <ConstructorChoice lang={locale} hex={hex} text={variantText || product!.name} onChange={() => show("start")} />
            {pillow && variant.secondSidePrice != null ? (
              <div role="group" aria-label={tPillow("sides")} className="flex gap-1 rounded-[11px] bg-(--soft) p-1">
                {([1, 2] as const).map((n) => (
                  <button key={n} type="button" aria-pressed={sides === n} data-pillow-sides={n} onClick={() => setSides(n)} className={`min-h-11 flex-1 rounded-[9px] px-2 text-sm font-bold ${sides === n ? "bg-(--ink) text-white" : ""}`}>
                    {tPillow(n === 1 ? "oneSide" : "twoSides")}
                    {n === 2 && !hidePrice ? ` ${tPillow("addBackPrice", { price: formatPrice(variant.secondSidePrice!, locale) })}` : ""}
                  </button>
                ))}
              </div>
            ) : null}
            <WalkInFiles
              lang={locale}
              boxes={[
                { ...box, key: "front", label: sides === 2 ? t.pillow.fileFront : tc("ownFile"), value: file, onChange: newFile(setFile) },
                ...(sides === 2 ? [{ ...box, key: "back", label: t.pillow.fileBack, value: fileBack, onChange: newFile(setFileBack), pillowMaxNote: false }] : []),
              ]}
            />
          </ConstructorStep>
        ) : null}
        {own === "check" && variant ? (
          <ConstructorStep title={tc("checkTitle")} lead={offShape ? undefined : tc("checkLead")}>
            {offShape ? (
              <p role="status" className="m-0 rounded-xl bg-[#faf3dc] px-3 py-2 text-sm font-semibold text-[#6b5910]" data-walkin-offshape>
                {tc("fileOffShape", { size: box.printLabel })}
              </p>
            ) : null}
            {[file, ...(sides === 2 ? [fileBack] : [])].map((f, i) => (f?.status === "done" ? <FilePicture key={i} file={f} hex={pillow ? "#ffffff" : variant.hex} noPicture={tc("filePdf")} alt={tc("previewAlt")} /> : null))}
            <ConstructorChoice lang={locale} hex={hex} text={[variantText || product!.name, ...sidesText(sides)].join(" · ")} onChange={() => show("start")} />
            <ShopLangProvider lang={locale}>
              <div className="flex items-center justify-between gap-4">
                <b className="text-[15px]">{tc("quantity")}</b>
                <QtyStepper value={quantity} onChange={setQuantity} max={maxQuantity} label={tc("quantity")} />
              </div>
            </ShopLangProvider>
            {total != null ? (
              <div className="flex items-baseline justify-between border-t border-(--line) pt-3">
                <b>{tc("total")}</b>
                <b className="text-2xl" data-studio-total>
                  {formatPrice(total, locale)}
                </b>
              </div>
            ) : null}
            <label className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-xl p-3 text-sm font-bold ${fileApproved ? "bg-[#e8f5ec]" : "bg-[#faf3dc]"}`}>
              <input type="checkbox" data-studio-approve className="mt-0.5 h-6 w-6 flex-none accent-(--ink)" checked={fileApproved} onChange={(e) => setFileApproved(e.target.checked)} />
              <span>{tc("approveFile")}</span>
            </label>
          </ConstructorStep>
        ) : null}
        {own === "order" && artwork && variant ? (
          <ConstructorStep title={tc(signedIn ? "orderTitleSigned" : "orderTitle")} lead={signedIn ? undefined : tc("orderLead")}>
            <div className="flex items-center gap-3 rounded-2xl bg-(--soft) p-3" data-testid="walkin-summary">
              {artwork.preview ? (
                // eslint-disable-next-line @next/next/no-img-element -- data URL of the approved design
                <img src={artwork.preview} alt={tc("previewAlt")} className="h-16 max-w-[40%] flex-none rounded-lg object-contain" style={artwork.source === "file" ? { background: variant.hex } : undefined} data-testid={`${kind}-preview`} />
              ) : null}
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="text-[15px] leading-tight">{product!.name}</b>
                <span className="text-xs text-(--muted)">{[variantText, ...sidesText(artwork.backFile ? 2 : 1), tc("pcs", { n: quantity })].filter(Boolean).join(" · ")}</span>
                {artwork.source === "file" ? <span className="truncate text-xs text-(--muted)">{[artwork.file, artwork.backFile].flatMap((f) => (f ? [f.fileName] : [])).join(", ")}</span> : null}
              </span>
              {total != null ? (
                <b className="flex-none" data-testid="walkin-total">
                  {formatPrice(total, locale)}
                </b>
              ) : null}
            </div>
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              {tc("phone")}
              <input
                id={`${kind}-phone`}
                type="tel"
                autoComplete="off"
                value={phone}
                readOnly={signedIn}
                disabled={signedIn}
                aria-invalid={phoneError}
                placeholder="069 123 456"
                onChange={(e) => {
                  setPhone(e.target.value);
                  setPhoneError(false);
                }}
                className={`${FIELD} min-h-12 ${signedIn ? "bg-(--soft)" : ""} ${phoneError ? "border-(--err)" : ""}`}
              />
              {phoneError ? (
                <span role="alert" className="text-sm font-semibold text-(--err)">
                  {t.upload.phoneError}
                </span>
              ) : null}
            </label>
            <label className="flex flex-col gap-1.5 text-sm font-bold">
              {tc("notes")}
              <textarea id={`${kind}-notes`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tc(other ? "otherNotes" : "notesPlaceholder")} maxLength={500} rows={3} className={`${FIELD} resize-none py-2.5`} />
            </label>
            <div className={`rounded-xl p-3 ${consent ? "bg-[#e8f5ec]" : "bg-[#faf3dc]"}`}>
              <OrderConsentCheckbox checked={consent} onChange={setConsent} />
            </div>
            {submitFailed && !submitting ? <SubmitErrorNote text={submitFailed.text ?? orderSendText(submitFailed.kind, t.orderSend) ?? `${t.common.unexpectedError} — ${t.common.tryAgain}`} /> : null}
            <DataNotice text={t.upload.dataNotice} />
          </ConstructorStep>
        ) : null}
      </ConstructorFrame>
    </div>
  );

  /** Another file: what was approved was the one before. */
  function newFile(set: (f: ArtworkState | null) => void) {
    return (f: ArtworkState | null) => {
      setFileApproved(false);
      set(f);
    };
  }
}

const FIELD = "w-full rounded-xl border-[1.5px] border-(--line2) bg-white px-3 text-base font-normal placeholder:text-(--muted2)";

function modelFirstPrice(product: ShopProduct, price: (typeof WALK_IN)[WalkInKind]["price"]): number | null {
  const v: ShopVariant | undefined = product.variants[0];
  return v ? (price(v, 1, 1)?.total ?? null) : null;
}

function DataNotice({ text }: { text: string }) {
  return (
    <p className="m-0 flex items-center gap-3 rounded-xl bg-(--soft) p-3 text-xs leading-relaxed text-(--muted)">
      <ShieldCheck className="h-5 w-5 flex-none text-(--ok)" aria-hidden />
      {text}
    </p>
  );
}

/** A ready file on the colour it is printed on. */
function FilePicture({ file, hex, noPicture, alt }: { file: Extract<ArtworkState, { status: "done" }>; hex: string; noPicture: string; alt: string }) {
  return (
    <figure className="m-0 flex flex-col gap-1.5 rounded-2xl bg-[#f3f1ee] p-4" data-walkin-file>
      {file.picture ? (
        // eslint-disable-next-line @next/next/no-img-element -- data URL of the file
        <img src={file.picture} alt={alt} className="mx-auto max-h-[300px] max-w-full rounded-lg shadow-sm" style={{ background: hex }} />
      ) : (
        <span className="text-sm text-(--muted)">{noPicture}</span>
      )}
      <figcaption className="truncate text-center text-xs font-semibold text-(--muted)">{file.ref.fileName}</figcaption>
    </figure>
  );
}
