"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle, ChevronLeft, ChevronRight, Clock, Copy, FileText, Palette, ShieldCheck, Upload } from "lucide-react";
import CabinetHeaderBadge from "@/components/CabinetHeaderBadge";
import CabinetLoginCta from "@/components/CabinetLoginCta";
import { IdleResetDialog } from "@/components/IdleResetDialog";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import type { ArtworkState } from "@/components/shop/ArtworkUpload";
import { STUDIO_HOST_PHASES, type StudioHostApi, type StudioHostDesign, type StudioHostPhase } from "@/components/shop/studio/StudioHost";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WIZARD_NAV_BUTTON_CLASS } from "@/components/ui/wizardNavButton";
import { OrderConsentCheckbox } from "@/components/upload/OrderConsentCheckbox";
import { OrderSuccessContact } from "@/components/upload/OrderSuccessContact";
import { MAX_ADMIN_COPIES } from "@/app/admin/_components/orderForms";
import { orderSendFailure, orderSendText, sendOrder, type OrderSendFailure } from "@/lib/orderSubmit/sendOrder";
import { SubmitErrorNote } from "@/components/upload/SubmitErrorNote";
import { useSubmitIds } from "@/hooks/useSubmitIds";
import { useCabinetSession } from "@/hooks/useCabinetSession";
import { useIdleReset } from "@/hooks/useIdleReset";
import { useStepHistory } from "@/hooks/useStepHistory";
import { GUEST_PRODUCT_MAX_QUANTITY, clampCopiesInput, isValidOrderPhone } from "@/lib/guestOrderLimits";
import { orderConsentPayload } from "@/lib/orderConsent";
import type { OrderContactInfo } from "@/lib/studioInfo/orderContact";
import { shopCmSizeText } from "@/lib/storefront/sizes";
import type { ShopLang } from "@/lib/storefront/i18n";
import type { ShopProduct, ShopVariant } from "@/lib/storefront/types";
import { formatPrice } from "@/lib/storefront/format";
import { studioPillowT } from "@/lib/studio/i18n.pillow";
import { studioColorChoices } from "@/lib/studio/variantColors";
import { walkInPillowPrice } from "@/lib/pillow/walkInPrice";
import { walkInThermosPrice } from "@/lib/thermos/walkInPrice";
import { ensureTurnstilePass } from "@/lib/turnstile/client";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** The anvi.md Studio with its 3D: loaded when the visitor chooses to design. */
const WalkInStudio = dynamic(() => import("./WalkInStudio"), {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-white">
      <div className="app-spinner" aria-label="Loading" role="status" />
    </div>
  ),
});
/** The upload boxes: loaded with the «own file» step. */
const WalkInFiles = dynamic(() => import("./WalkInFiles"), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-[120px] items-center justify-center">
      <div className="app-spinner" aria-label="Loading" role="status" />
    </div>
  ),
});

type Step = "choose" | "file" | "details" | "confirm";
/** What is on screen, as the browser's history sees it: the page's steps and, between them, the Studio's. */
type Screen = Step | StudioHostPhase | "done";
const SCREEN_RANK: Record<Screen, number> = { done: 0, choose: 0, start: 1, file: 1, personalise: 2, edit: 3, verify: 4, details: 5, confirm: 6 };
const isStudioScreen = (s: Screen): s is StudioHostPhase => (STUDIO_HOST_PHASES as readonly string[]).includes(s);

/** The products of the walk-in page that are designed in the shop's Studio. */
export type WalkInProductKind = "thermos" | "pillow";

interface OrderResult {
  id: string;
  orderNumber: number;
  publicToken: string;
}

/** What is printed: a design approved in the Studio or the visitor's own file, already uploaded. */
interface Artwork {
  source: "studio" | "file";
  variantId: string;
  /** What is printed, whatever the upload is called: approving the same design again is the same order. */
  content: string;
  file: { fileKey: string; fileName: string };
  /** Pillow printed on both sides. */
  backFile: { fileKey: string; fileName: string } | null;
  preview: string | null;
}

/**
 * Walk-in order of a printed thermos (`/thermos`) or pillow (`/pillow`): the design comes from the same Studio
 * as on anvi.md (`StudioHostContext`: its last step hands the design over
 * instead of filling a cart) or is the visitor's own file; then the phone,
 * the consent and the order, as on `/pen`. The pillow adds its cover (satin,
 * linen, sequins) and the second side: a file per side.
 */
export function WalkInProductPage({
  kind,
  products,
  showPublicCabinetLoginCta,
  contactInfo,
}: {
  kind: WalkInProductKind;
  /** The product in the three languages; null when it cannot be ordered now. */
  products: Record<ShopLang, ShopProduct> | null;
  showPublicCabinetLoginCta: boolean;
  contactInfo?: OrderContactInfo;
}) {
  const { t, locale } = useLanguageStore();
  const tt = t[kind];
  const pillow: boolean = kind === "pillow";
  const tPillow = studioPillowT(locale);
  const router = useRouter();
  const product: ShopProduct | null = products?.[locale] ?? null;
  const [step, setStep] = useState<Step>("choose");
  /** The Studio stays mounted behind the later steps: «Назад» finds the design as it was. */
  const [studio, setStudio] = useState<"off" | "open" | "behind">("off");
  const [phase, setPhase] = useState<StudioHostPhase>("start");
  const showPhase = useRef<((p: StudioHostPhase) => void) | null>(null);
  const [studioBusy, setStudioBusy] = useState(false);
  /** A new number: a new visitor, a new Studio. */
  const [visit, setVisit] = useState(0);
  const [artwork, setArtwork] = useState<Artwork | null>(null);
  const [ownFile, setOwnFile] = useState<ArtworkState | null>(null);
  const [ownBack, setOwnBack] = useState<ArtworkState | null>(null);
  /** Pillow: one choice for this page and the Studio. */
  const [ownVariantId, setOwnVariantId] = useState<string>(product?.variants[0]?.id ?? "");
  const [sidesPicked, setSides] = useState<1 | 2>(1);
  /** Sides of the design made in the Studio; null before there is one. */
  const [designSides, setDesignSides] = useState<1 | 2 | null>(null);

  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState(false);
  const [notes, setNotes] = useState("");
  const [copiesStr, setCopiesStr] = useState("1");
  const [gdprAccepted, setGdprAccepted] = useState(false);
  const submitIds = useSubmitIds();
  const [submitting, setSubmitting] = useState(false);
  const [submitFailed, setSubmitFailed] = useState<{ kind: OrderSendFailure | null } | null>(null);
  const [orderResult, setOrderResult] = useState<OrderResult | null>(null);
  const [copied, setCopied] = useState(false);

  const cabinetSession = useCabinetSession();
  const signedIn: boolean = cabinetSession.status === "authenticated";
  const cabinetPhone = cabinetSession.session?.studioCustomer?.phone ?? null;
  const maxCopies: number = signedIn ? Math.min(MAX_ADMIN_COPIES, 5000) : GUEST_PRODUCT_MAX_QUANTITY;
  useEffect(() => {
    if (signedIn && cabinetPhone) {
      setPhone(cabinetPhone);
      setPhoneError(false);
    }
  }, [signedIn, cabinetPhone]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [step, studio]);

  const copies: number = Number.parseInt(copiesStr, 10);
  const copiesValid: boolean = Number.isInteger(copies) && copies >= 1 && copies <= maxCopies;
  const quantity: number = copiesValid ? copies : 1;

  const host: StudioHostApi = useMemo(
    () => ({
      onExit: () => setStudio("behind"),
      langSwitch: <LanguageSwitcher />,
      submitLabel: tt.useDesign,
      verifyLead: tt.verifyLead,
      hidePrice: signedIn,
      priceOf: pillow ? walkInPillowPrice : walkInThermosPrice,
      ...(pillow ? { variantId: ownVariantId, onVariant: setOwnVariantId, onSides: setDesignSides } : {}),
      quantity,
      onQuantity: (n) => setCopiesStr(String(n)),
      maxQuantity: maxCopies,
      onPhase: setPhase,
      bindPhase: (show) => {
        showPhase.current = show;
      },
      onBusy: setStudioBusy,
      beforeUpload: ensureTurnstilePass,
      onDone: (d: StudioHostDesign) => {
        setArtwork({ source: "studio", variantId: d.variantId, content: d.design, file: d.file, backFile: d.backFile ?? null, preview: d.preview });
        setStudio("behind");
        setStep("details");
      },
    }),
    [tt, signedIn, quantity, maxCopies, pillow, ownVariantId],
  );

  const ownColors = useMemo(() => studioColorChoices(product?.variants ?? []), [product]);
  const ownVariant = product?.variants.find((v) => v.id === ownVariantId) ?? product?.variants[0];
  const chosen = product?.variants.find((v) => v.id === artwork?.variantId);
  /** The back can be printed where its price is on the stock card. */
  const sides: 1 | 2 = pillow && ownVariant?.secondSidePrice != null ? sidesPicked : 1;
  /** The first step shows the design's price once there is a design, else the picked one. */
  const shownSides: 1 | 2 = pillow && ownVariant?.secondSidePrice != null ? (designSides ?? sidesPicked) : 1;
  const ownReady: boolean = ownFile?.status === "done" && (sides === 1 || ownBack?.status === "done");
  const total: number | null = !signedIn && chosen ? ((pillow ? walkInPillowPrice(chosen, quantity, artwork?.backFile ? 2 : 1) : walkInThermosPrice(chosen, quantity))?.total ?? null) : null;

  const phoneValid: boolean = signedIn ? phone.length >= 8 : isValidOrderPhone(phone);
  const screen: Screen = orderResult ? "done" : studio === "open" ? phase : step;
  const show = (s: Screen) => {
    if (s === "done") return;
    if (isStudioScreen(s)) {
      // The design may change from here: it is approved and uploaded again before the details.
      setArtwork(null);
      setStep("choose");
      setStudio("open");
      showPhase.current?.(s);
      return;
    }
    if (s === "file" || s === "choose") setArtwork(null);
    setStudio((cur) => (cur === "open" ? "behind" : cur));
    setStep(s);
  };
  /** Own files start with the sides the design has (a back added in the Studio). */
  const openOwnFile = () => {
    if (designSides != null && ownFile == null && ownBack == null) setSides(designSides);
    show("file");
  };
  const back = () => {
    if (step === "confirm") show("details");
    else if (step === "details") show(artwork?.source === "studio" ? "verify" : "file");
    else if (step === "file") show("choose");
    else router.push("/");
  };
  // The browser's «back» (and the swipe on a phone): one step back here before it leaves the page.
  useStepHistory({
    step: screen,
    rankOf: (k) => SCREEN_RANK[k as Screen],
    available: (k) => {
      if (orderResult) return false;
      if (isStudioScreen(k as Screen)) return studio !== "off";
      return k === "details" ? artwork != null : k === "confirm" ? artwork != null && phoneValid && copiesValid : true;
    },
    busy: submitting || studioBusy,
    onStep: (k) => show(k as Screen),
  });

  // The studio's own computer: what an earlier visitor left goes after five minutes, and when «back» brings the page from memory.
  const reset = () => {
    setVisit((n) => n + 1);
    submitIds.clear();
    setStudio("off");
    setPhase("start");
    setStudioBusy(false);
    setStep("choose");
    setArtwork(null);
    setOwnFile(null);
    setOwnBack(null);
    setSides(1);
    setDesignSides(null);
    setOwnVariantId(product?.variants[0]?.id ?? "");
    setPhone(signedIn ? (cabinetPhone ?? "") : "");
    setPhoneError(false);
    setNotes("");
    setCopiesStr("1");
    setGdprAccepted(false);
    setSubmitting(false);
    setSubmitFailed(null);
    setOrderResult(null);
  };
  const resetRef = useRef(reset);
  useEffect(() => {
    resetRef.current = reset;
  });
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => e.persisted && resetRef.current();
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  const idle = useIdleReset({
    active: !orderResult && (studio !== "off" || step !== "choose" || ownFile != null || ownBack != null || notes !== "" || (!signedIn && phone !== "")),
    busy: submitting || studioBusy || ownFile?.status === "uploading" || ownBack?.status === "uploading",
    onReset: reset,
  });

  const toDetails = () => {
    if (ownFile?.status !== "done" || !ownVariant || !ownReady) return;
    const back = sides === 2 && ownBack?.status === "done" ? { fileKey: ownBack.ref.fileKey, fileName: ownBack.ref.fileName } : null;
    setArtwork({
      source: "file",
      variantId: ownVariant.id,
      content: [ownFile.ref.fileKey, ...(back ? [back.fileKey] : [])].join("|"),
      file: { fileKey: ownFile.ref.fileKey, fileName: ownFile.ref.fileName },
      backFile: back,
      preview: null,
    });
    setStep("details");
  };

  const toConfirm = () => {
    if (!phoneValid) {
      setPhoneError(true);
      return;
    }
    if (!copiesValid) return;
    setPhoneError(false);
    setStep("confirm");
  };

  const submit = async () => {
    if (!gdprAccepted || !artwork || !copiesValid) return;
    setSubmitting(true);
    setSubmitFailed(null);
    try {
      // Anti-bot check (no-op unless TURNSTILE_PROTECT_UPLOADER=1).
      await ensureTurnstilePass();
      const order = await sendOrder<OrderResult>("/api/orders", {
        productType: kind,
        submitId: submitIds.for({ phone, notes: notes.trim(), quantity: copies, variantId: artwork.variantId, content: artwork.content }),
        phone,
        notes: notes.trim() || undefined,
        quantity: copies,
        ...(pillow
          ? {
              pillowVariantId: artwork.variantId,
              files: [artwork.file, ...(artwork.backFile ? [artwork.backFile] : [])].map((f, i) => ({ side: i === 0 ? "front" : "back", fileName: f.fileName, fileUrl: f.fileKey })),
            }
          : { thermosVariantId: artwork.variantId, file: { fileName: artwork.file.fileName, fileUrl: artwork.file.fileKey } }),
        consent: orderConsentPayload(),
      });
      submitIds.clear();
      setOrderResult({ id: order.id, orderNumber: order.orderNumber, publicToken: order.publicToken });
      // Nothing of the visitor stays on the page (it may be the studio's computer).
      setStudio("off");
      setArtwork(null);
      setOwnFile(null);
      setOwnBack(null);
    } catch (err) {
      console.error(`Walk-in ${kind} submission error:`, err);
      setSubmitFailed({ kind: orderSendFailure(err) });
    } finally {
      setSubmitting(false);
    }
  };

  if (orderResult) {
    const number: string = String(orderResult.orderNumber).padStart(4, "0");
    return (
      <div className="min-h-dvh bg-gray-50 flex items-center justify-center px-4 py-4">
        <div className="bg-white rounded-2xl shadow-lg p-8 max-w-md w-full text-center text-gray-900">
          <div className="flex justify-end mb-4">
            <LanguageSwitcher />
          </div>
          <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-gray-900 mb-2">{t.success.title}</h1>
          <p className="text-gray-600 mb-6">{t.success.message}</p>
          <div className="bg-gray-50 rounded-lg p-4 mb-4">
            <p className="text-sm text-gray-500 mb-1">{t.common.orderId}</p>
            <p className="text-2xl font-bold text-gray-900">#{number}</p>
          </div>
          <Button
            onClick={() => {
              void navigator.clipboard.writeText(`${window.location.origin}/track/${orderResult.publicToken}`);
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
            className="w-full"
            size="lg"
          >
            {copied ? (
              <>
                <CheckCircle className="w-4 h-4" /> {t.common.copied}
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" /> {t.success.copyLink}
              </>
            )}
          </Button>
          <a href={`/track/${orderResult.publicToken}`} className="block mt-4 text-sm text-gold hover:underline">
            {t.success.viewStatus}
          </a>
          <OrderSuccessContact orderNumber={number} publicToken={orderResult.publicToken} info={contactInfo} />
          <div className="mt-6 flex items-center gap-2 justify-center text-xs text-gray-400">
            <Clock className="w-3.5 h-3.5" />
            <span>{t.privacy.successReminder}</span>
          </div>
        </div>
      </div>
    );
  }

  const stepNo: number = step === "details" ? 2 : step === "confirm" ? 3 : 1;
  const stepNames = [tt.stepDesign, tt.stepDetails, t.upload.stepConfirm];
  const progress: string = tt.stepProgressLine(stepNo, stepNames.length, stepNames[stepNo - 1]!);
  const choice = "flex w-full items-center gap-4 rounded-xl border-2 border-gray-200 p-4 text-left transition-colors hover:border-gold hover:bg-gold-light/30";
  const size = ownVariant?.printCm ?? product?.printAreaCm ?? { widthCm: 17, heightCm: 2.5 };
  const ownBox = {
    printCm: size,
    printLabel: shopCmSizeText(size.widthCm, size.heightCm, locale),
    bodyHex: pillow ? null : (ownVariant?.hex ?? null),
    lidEnd: !pillow,
    square: pillow,
    beforeUpload: ensureTurnstilePass,
  };
  const picture: string | null = (pillow && ownVariant ? pillowTile(ownVariant) : null) ?? product?.image ?? null;

  return (
    <>
      {idle.secondsLeft != null ? <IdleResetDialog title={tt.idleTitle} text={tt.idleText(idle.secondsLeft)} stayLabel={tt.idleStay} onStay={idle.stay} /> : null}
      {studio !== "off" && product ? (
        // `display: none` keeps the design, the photos and the chosen colour for «Назад».
        <div key={visit} className="shop-root" hidden={studio !== "open"} data-testid={`${kind}-studio`}>
          <WalkInStudio lang={locale} host={host} kind={kind} product={product} variantId={pillow ? ownVariantId : null} withBack={sides === 2} />
        </div>
      ) : null}
      {/* The Studio covers the page: keep what is behind it out of the keyboard's and screen reader's way. */}
      <div hidden={studio === "open"} className="min-h-dvh bg-gray-50 flex flex-col items-center justify-center gap-4 px-4 py-4">
        <div className="bg-white rounded-2xl shadow-lg p-5 sm:p-8 max-w-lg w-full text-gray-900">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex min-w-0 items-center gap-2">
              <button type="button" onClick={back} aria-label={t.upload.back} className="p-1 rounded-lg hover:bg-gray-100 transition-colors shrink-0">
                <ArrowLeft className="w-5 h-5 text-gray-500" />
              </button>
              <h1 className="text-2xl font-bold text-gray-900 truncate">{pillow ? t.pillow.productPillow : t.thermos.productThermos}</h1>
            </div>
            <div className="flex min-w-0 items-center gap-2">
              <CabinetHeaderBadge />
              <LanguageSwitcher />
            </div>
          </div>

          <div className="mb-4 space-y-2">
            <div
              className="h-1.5 w-full rounded-full bg-gray-200 overflow-hidden"
              role="progressbar"
              aria-valuenow={stepNo}
              aria-valuemin={1}
              aria-valuemax={stepNames.length}
              aria-label={progress}
            >
              <div className="h-full rounded-full bg-gold transition-[width] duration-300 ease-out" style={{ width: `${(stepNo / stepNames.length) * 100}%` }} />
            </div>
            <p className="text-[11px] sm:text-xs text-gray-600 text-center leading-snug px-1" aria-live="polite">
              {progress}
            </p>
          </div>

          {!product ? (
            <p role="status" className="rounded-lg bg-gray-50 px-3 py-6 text-center text-sm text-gray-600">
              {tt.unavailable}
            </p>
          ) : step === "choose" ? (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                {picture ? (
                  // eslint-disable-next-line @next/next/no-img-element -- catalog photo, already small
                  <img src={picture} alt="" className={`h-28 w-28 shrink-0 ${pillow ? "rounded-xl object-cover sm:h-32 sm:w-32" : "object-contain"}`} />
                ) : null}
                <div className="min-w-0 space-y-1 text-sm text-gray-600">
                  <p>{signedIn || shownSides === 2 ? tt.leadNoPrice : tt.lead}</p>
                  {!signedIn && pillow && ownVariant ? (
                    <p className="text-lg font-bold text-gray-900" data-testid="pillow-price">
                      {tt.price(walkInPillowPrice(ownVariant, 1, shownSides)?.total ?? 0)}
                    </p>
                  ) : !signedIn && product.fromPrice != null ? (
                    <p className="text-lg font-bold text-gray-900">{tt.price(product.fromPrice)}</p>
                  ) : null}
                </div>
              </div>
              {pillow ? <PillowChoice variants={product.variants} value={ownVariantId} onVariant={setOwnVariantId} sides={designSides == null ? sides : null} onSides={setSides} hidePrice={signedIn} lang={locale} /> : null}
              <button type="button" className={choice} data-testid={`${kind}-design`} onClick={() => show(phase)}>
                <Palette className="h-7 w-7 shrink-0 text-gold" aria-hidden />
                <span className="min-w-0">
                  <b className="block text-base">{studio === "off" ? tt.design : tt.designContinue}</b>
                  <span className="block text-sm text-gray-500">{tt.designHint}</span>
                </span>
                <ChevronRight className="ml-auto h-5 w-5 shrink-0 text-gray-400" aria-hidden />
              </button>
              <button type="button" className={choice} data-testid={`${kind}-own-file`} onClick={openOwnFile}>
                <Upload className="h-7 w-7 shrink-0 text-gold" aria-hidden />
                <span className="min-w-0">
                  <b className="block text-base">{tt.ownFile}</b>
                  <span className="block text-sm text-gray-500">{tt.ownFileHint}</span>
                </span>
                <ChevronRight className="ml-auto h-5 w-5 shrink-0 text-gray-400" aria-hidden />
              </button>
            </div>
          ) : step === "file" ? (
            <div className="space-y-4">
              <div className="shop-root flex flex-col gap-4" style={{ fontFamily: "inherit" }}>
                {pillow ? <PillowChoice variants={product.variants} value={ownVariantId} onVariant={setOwnVariantId} sides={sides} onSides={setSides} hidePrice={signedIn} lang={locale} /> : null}
                <WalkInFiles
                  lang={locale}
                  colors={pillow ? undefined : { title: `${tt.color}: ${ownVariant?.label ?? ""}`, options: ownColors, value: ownVariant?.id ?? "", onChange: setOwnVariantId }}
                  boxes={[
                    { ...ownBox, key: "front", label: sides === 2 ? t.pillow.fileFront : tt.ownFile, value: ownFile, onChange: setOwnFile },
                    ...(sides === 2 ? [{ ...ownBox, key: "back", label: t.pillow.fileBack, value: ownBack, onChange: setOwnBack }] : []),
                  ]}
                />
              </div>
              <div className="flex gap-3">
                <Button variant="outline" onClick={back} className={WIZARD_NAV_BUTTON_CLASS} size="lg">
                  <ChevronLeft className="w-4 h-4" /> {t.upload.back}
                </Button>
                <Button onClick={toDetails} className={WIZARD_NAV_BUTTON_CLASS} size="lg" disabled={!ownReady}>
                  {t.upload.next} <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ) : step === "details" ? (
            <div className="space-y-4">
              <div>
                <label htmlFor={`${kind}-phone`} className="block text-sm font-medium mb-1.5">
                  {t.upload.phoneLabel}
                </label>
                <Input
                  id={`${kind}-phone`}
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (phoneError) setPhoneError(false);
                  }}
                  type="tel"
                  placeholder={t.upload.phonePlaceholder}
                  readOnly={signedIn}
                  disabled={signedIn}
                  aria-invalid={phoneError}
                  className={signedIn ? "bg-gray-100 text-gray-700" : undefined}
                />
                {phoneError && (
                  <p role="alert" className="text-sm text-red-500 mt-1">
                    {t.upload.phoneError}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor={`${kind}-notes`} className="block text-sm font-medium mb-1.5">
                  <FileText className="w-4 h-4 inline-block mr-1 -mt-0.5" />
                  {t.upload.notesLabel}
                </label>
                <textarea
                  id={`${kind}-notes`}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={tt.notesPlaceholder}
                  maxLength={500}
                  rows={3}
                  className="flex w-full rounded-md border border-gray-200 bg-transparent px-3 py-2 text-base shadow-sm placeholder:text-gray-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-950 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
                />
                <p className="text-xs text-gray-400 mt-1 text-right">{notes.length}/500</p>
              </div>
              <div className="flex items-center justify-between gap-3">
                <label htmlFor={`${kind}-copies`} className="text-sm text-gray-700 shrink-0">
                  {tt.quantity}
                </label>
                <Input
                  id={`${kind}-copies`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={copiesStr}
                  onChange={(e) => setCopiesStr(clampCopiesInput(e.target.value, maxCopies))}
                  onBlur={() => setCopiesStr((s) => (Number.parseInt(s, 10) >= 1 ? s : "1"))}
                  className="w-28 text-right tabular-nums"
                  aria-invalid={!copiesValid}
                />
              </div>
              <div className="flex gap-3">
                <Button variant="outline" onClick={back} className={WIZARD_NAV_BUTTON_CLASS} size="lg">
                  <ChevronLeft className="w-4 h-4" /> {t.upload.back}
                </Button>
                <Button onClick={toConfirm} className={WIZARD_NAV_BUTTON_CLASS} size="lg" disabled={!copiesValid}>
                  {t.upload.next} <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {artwork?.preview ? (
                // eslint-disable-next-line @next/next/no-img-element -- data URL of the approved design
                <img src={artwork.preview} alt={tt.previewAlt} className="mx-auto w-full max-w-sm rounded-lg" data-testid={`${kind}-preview`} />
              ) : null}
              <dl className="divide-y divide-gray-100 rounded-lg border border-gray-200 px-3 text-sm">
                {(
                  [
                    [tt.color, chosen?.label ?? "—"],
                    ...(pillow ? [[tPillow("sides"), tPillow(artwork?.backFile ? "twoSides" : "oneSide")]] : []),
                    ...(artwork?.source === "file" ? [[artwork.backFile ? t.pillow.fileFront : tt.file, artwork.file.fileName]] : []),
                    ...(artwork?.source === "file" && artwork.backFile ? [[t.pillow.fileBack, artwork.backFile.fileName]] : []),
                    [tt.quantity, copiesStr],
                    ...(total != null ? [[tt.total, tt.price(total)]] : []),
                  ] as [string, string][]
                ).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3 py-2">
                    <dt className="shrink-0 text-gray-500">{k}</dt>
                    <dd className="min-w-0 text-right font-medium [overflow-wrap:anywhere]">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-sm text-gray-600 text-center leading-relaxed">{t.pen.confirmHint}</p>
              <OrderConsentCheckbox checked={gdprAccepted} onChange={setGdprAccepted} />
              {submitFailed && !submitting && (
              <SubmitErrorNote text={orderSendText(submitFailed.kind, t.orderSend) ?? `${t.common.unexpectedError} — ${t.common.tryAgain}`} />
            )}
              <div className="flex gap-3">
                <Button variant="outline" onClick={back} className={WIZARD_NAV_BUTTON_CLASS} size="lg" disabled={submitting}>
                  <ChevronLeft className="w-4 h-4" /> {t.upload.back}
                </Button>
                <Button onClick={() => void submit()} className={WIZARD_NAV_BUTTON_CLASS} size="lg" disabled={!gdprAccepted || submitting || !copiesValid}>
                  {submitting ? t.common.submitting : t.upload.gdprSubmit}
                </Button>
              </div>
            </div>
          )}

          {step !== "confirm" && (
            <div className="mt-4 flex items-center gap-3 bg-gray-50 rounded-lg p-3">
              <ShieldCheck className="w-5 h-5 text-green-500 flex-shrink-0" />
              <p className="text-xs text-gray-500 leading-relaxed">{t.upload.dataNotice}</p>
            </div>
          )}
        </div>
        <CabinetLoginCta enabled={showPublicCabinetLoginCta} />
      </div>
    </>
  );
}

/** Small copy of our own picture (`…-1.webp` → `…-1-s.webp`, 320 px): the first step has four of them. A photo from the stock card stays as it is. */
function pillowTile(v: ShopVariant): string | null {
  const src: string | undefined = v.images[0];
  return src ? src.replace(/^(\/pillows\/[a-z]+-1)\.webp$/, "$1-s.webp") : null;
}

/** Pillow: the cover and the printed sides (`sides: null` = the design already has them). */
function PillowChoice({
  variants,
  value,
  onVariant,
  sides,
  onSides,
  hidePrice,
  lang,
}: {
  variants: ShopVariant[];
  value: string;
  onVariant: (id: string) => void;
  sides: 1 | 2 | null;
  onSides: (s: 1 | 2) => void;
  hidePrice: boolean;
  lang: ShopLang;
}) {
  const t = studioPillowT(lang);
  const picked: ShopVariant | undefined = variants.find((v) => v.id === value) ?? variants[0];
  const extra: number | null = picked?.secondSidePrice ?? null;
  const note: string | null = picked?.fabric === "linen" ? t("linenWhite") : picked?.fabric === "sequin" ? t("sequinNote") : null;
  const chip = (on: boolean) => `min-h-11 flex-1 rounded-xl border-2 px-3 py-2 text-sm font-semibold transition-colors ${on ? "border-gold bg-gold-light/40 text-gray-900" : "border-gray-200 text-gray-700 hover:border-gold"}`;
  return (
    <div className="space-y-3" data-testid="pillow-choice">
      <div role="group" aria-label={t("fabric")} className="grid grid-cols-3 gap-2">
        {variants.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-pressed={v.id === picked?.id}
            data-pillow-fabric={v.fabric}
            onClick={() => onVariant(v.id)}
            className={`flex flex-col overflow-hidden rounded-xl border-2 text-center transition-colors ${v.id === picked?.id ? "border-gold" : "border-gray-200 hover:border-gold"}`}
          >
            {pillowTile(v) ? (
              // eslint-disable-next-line @next/next/no-img-element -- own picture, already small
              <img src={pillowTile(v)!} alt="" width={160} height={160} className="aspect-square w-full object-cover" />
            ) : null}
            <span className={`flex flex-1 flex-col justify-center px-1 py-1.5 text-xs leading-tight font-semibold sm:text-sm ${v.id === picked?.id ? "bg-gold-light/40" : ""}`}>
              {v.label}
              {!hidePrice && v.price != null ? <span className="font-normal text-gray-600">{formatPrice(v.price, lang)}</span> : null}
            </span>
          </button>
        ))}
      </div>
      {note ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">{note}</p> : null}
      {sides != null && extra != null ? (
        <div role="group" aria-label={t("sides")} className="flex gap-2">
          <button type="button" aria-pressed={sides === 1} data-pillow-sides="1" className={chip(sides === 1)} onClick={() => onSides(1)}>
            {t("oneSide")}
          </button>
          <button type="button" aria-pressed={sides === 2} data-pillow-sides="2" className={chip(sides === 2)} onClick={() => onSides(2)}>
            {t("twoSides")}
            {hidePrice ? null : <span className="block text-xs font-normal text-gray-600">{t("addBackPrice", { price: formatPrice(extra, lang) })}</span>}
          </button>
        </div>
      ) : null}
    </div>
  );
}
