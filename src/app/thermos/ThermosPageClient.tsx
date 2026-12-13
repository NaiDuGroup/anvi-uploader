"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CheckCircle, ChevronLeft, ChevronRight, Clock, Copy, FileText, Palette, ShieldCheck, Upload } from "lucide-react";
import CabinetHeaderBadge from "@/components/CabinetHeaderBadge";
import CabinetLoginCta from "@/components/CabinetLoginCta";
import { IdleResetDialog } from "@/components/IdleResetDialog";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { ArtworkUpload, type ArtworkState } from "@/components/shop/ArtworkUpload";
import { OptionPicker } from "@/components/shop/ProductBits";
import { ShopLangProvider } from "@/components/shop/ShopLangProvider";
import { STUDIO_HOST_PHASES, StudioHostContext, type StudioHostApi, type StudioHostDesign, type StudioHostPhase } from "@/components/shop/studio/StudioHost";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WIZARD_NAV_BUTTON_CLASS } from "@/components/ui/wizardNavButton";
import { OrderConsentCheckbox } from "@/components/upload/OrderConsentCheckbox";
import { OrderSuccessContact } from "@/components/upload/OrderSuccessContact";
import { MAX_ADMIN_COPIES } from "@/app/admin/_components/orderForms";
import { useSubmitIds } from "@/hooks/useSubmitIds";
import { useCabinetSession } from "@/hooks/useCabinetSession";
import { useIdleReset } from "@/hooks/useIdleReset";
import { useStepHistory } from "@/hooks/useStepHistory";
import { GUEST_PRODUCT_MAX_QUANTITY, clampCopiesInput, isValidOrderPhone } from "@/lib/guestOrderLimits";
import { orderConsentPayload } from "@/lib/orderConsent";
import type { OrderContactInfo } from "@/lib/studioInfo/orderContact";
import { shopCmSizeText } from "@/lib/storefront/sizes";
import type { ShopLang } from "@/lib/storefront/i18n";
import type { ShopProduct } from "@/lib/storefront/types";
import { studioColorChoices } from "@/lib/studio/variantColors";
import { walkInThermosPrice } from "@/lib/thermos/walkInPrice";
import { ensureTurnstilePass } from "@/lib/turnstile/client";
import { useLanguageStore } from "@/stores/useLanguageStore";

/** The anvi.md Studio with its 3D: loaded when the visitor chooses to design. */
const StudioShop = dynamic(() => import("@/components/shop/studio/StudioShop").then((m) => m.StudioShop), {
  ssr: false,
  loading: () => (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-white">
      <div className="app-spinner" aria-label="Loading" role="status" />
    </div>
  ),
});

type Step = "choose" | "file" | "details" | "confirm";
/** What is on screen, as the browser's history sees it: the page's steps and, between them, the Studio's. */
type Screen = Step | StudioHostPhase | "done";
const SCREEN_RANK: Record<Screen, number> = { done: 0, choose: 0, start: 1, file: 1, personalise: 2, edit: 3, verify: 4, details: 5, confirm: 6 };
const isStudioScreen = (s: Screen): s is StudioHostPhase => (STUDIO_HOST_PHASES as readonly string[]).includes(s);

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
  preview: string | null;
}

/**
 * Walk-in order of a printed thermos: the design comes from the same Studio
 * as on anvi.md (`StudioHostContext`: its last step hands the design over
 * instead of filling a cart) or is the visitor's own file; then the phone,
 * the consent and the order, as on `/pen`.
 */
export default function ThermosPageClient({
  products,
  showPublicCabinetLoginCta,
  contactInfo,
}: {
  /** The product in the three languages; null when it cannot be ordered now. */
  products: Record<ShopLang, ShopProduct> | null;
  showPublicCabinetLoginCta: boolean;
  contactInfo?: OrderContactInfo;
}) {
  const { t, locale } = useLanguageStore();
  const tt = t.thermos;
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
  const [ownVariantId, setOwnVariantId] = useState<string>(product?.variants[0]?.id ?? "");

  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState(false);
  const [notes, setNotes] = useState("");
  const [copiesStr, setCopiesStr] = useState("1");
  const [gdprAccepted, setGdprAccepted] = useState(false);
  const submitIds = useSubmitIds();
  const [submitting, setSubmitting] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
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
      priceOf: walkInThermosPrice,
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
        setArtwork({ source: "studio", variantId: d.variantId, content: d.design, file: d.file, preview: d.preview });
        setStudio("behind");
        setStep("details");
      },
    }),
    [tt, signedIn, quantity, maxCopies],
  );

  const ownColors = useMemo(() => studioColorChoices(product?.variants ?? []), [product]);
  const ownVariant = product?.variants.find((v) => v.id === ownVariantId) ?? product?.variants[0];
  const chosen = product?.variants.find((v) => v.id === artwork?.variantId);
  const total: number | null = !signedIn && chosen ? (walkInThermosPrice(chosen, quantity)?.total ?? null) : null;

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
    setOwnVariantId(product?.variants[0]?.id ?? "");
    setPhone(signedIn ? (cabinetPhone ?? "") : "");
    setPhoneError(false);
    setNotes("");
    setCopiesStr("1");
    setGdprAccepted(false);
    setSubmitting(false);
    setSubmitFailed(false);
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
    active: !orderResult && (studio !== "off" || step !== "choose" || ownFile != null || notes !== "" || (!signedIn && phone !== "")),
    busy: submitting || studioBusy || ownFile?.status === "uploading",
    onReset: reset,
  });

  const toDetails = () => {
    if (ownFile?.status !== "done" || !ownVariant) return;
    setArtwork({ source: "file", variantId: ownVariant.id, content: ownFile.ref.fileKey, file: { fileKey: ownFile.ref.fileKey, fileName: ownFile.ref.fileName }, preview: null });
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
    setSubmitFailed(false);
    try {
      // Anti-bot check (no-op unless TURNSTILE_PROTECT_UPLOADER=1).
      await ensureTurnstilePass();
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productType: "thermos",
          submitId: submitIds.for({ phone, notes: notes.trim(), quantity: copies, variantId: artwork.variantId, content: artwork.content }),
          phone,
          notes: notes.trim() || undefined,
          thermosVariantId: artwork.variantId,
          quantity: copies,
          file: { fileName: artwork.file.fileName, fileUrl: artwork.file.fileKey },
          consent: orderConsentPayload(),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const order = (await res.json()) as OrderResult;
      submitIds.clear();
      setOrderResult({ id: order.id, orderNumber: order.orderNumber, publicToken: order.publicToken });
      // Nothing of the visitor stays on the page (it may be the studio's computer).
      setStudio("off");
      setArtwork(null);
      setOwnFile(null);
    } catch (err) {
      console.error("Thermos submission error:", err);
      setSubmitFailed(true);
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
  const size = product?.printAreaCm ?? { widthCm: 17, heightCm: 2.5 };

  return (
    <ShopLangProvider lang={locale}>
      {idle.secondsLeft != null ? <IdleResetDialog title={tt.idleTitle} text={tt.idleText(idle.secondsLeft)} stayLabel={tt.idleStay} onStay={idle.stay} /> : null}
      {studio !== "off" && product ? (
        <StudioHostContext.Provider value={host}>
          {/* `display: none` keeps the design, the photos and the chosen colour for «Назад». */}
          <div key={visit} className="shop-root" hidden={studio !== "open"} data-testid="thermos-studio">
            <StudioShop kind="thermos" product={product} variantId={null} editId={null} fromId={null} forceNew crossSell={[]} />
          </div>
        </StudioHostContext.Provider>
      ) : null}
      {/* The Studio covers the page: keep what is behind it out of the keyboard's and screen reader's way. */}
      <div hidden={studio === "open"} className="min-h-dvh bg-gray-50 flex flex-col items-center justify-center gap-4 px-4 py-4">
        <div className="bg-white rounded-2xl shadow-lg p-5 sm:p-8 max-w-lg w-full text-gray-900">
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex min-w-0 items-center gap-2">
              <button type="button" onClick={back} aria-label={t.upload.back} className="p-1 rounded-lg hover:bg-gray-100 transition-colors shrink-0">
                <ArrowLeft className="w-5 h-5 text-gray-500" />
              </button>
              <h1 className="text-2xl font-bold text-gray-900 truncate">{tt.productThermos}</h1>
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
                {product.image ? (
                  // eslint-disable-next-line @next/next/no-img-element -- catalog photo, already small
                  <img src={product.image} alt="" className="h-28 w-28 shrink-0 object-contain" />
                ) : null}
                <div className="min-w-0 space-y-1 text-sm text-gray-600">
                  <p>{tt.lead}</p>
                  {!signedIn && product.fromPrice != null ? <p className="text-lg font-bold text-gray-900">{tt.price(product.fromPrice)}</p> : null}
                </div>
              </div>
              <button type="button" className={choice} data-testid="thermos-design" onClick={() => show(phase)}>
                <Palette className="h-7 w-7 shrink-0 text-gold" aria-hidden />
                <span className="min-w-0">
                  <b className="block text-base">{studio === "off" ? tt.design : tt.designContinue}</b>
                  <span className="block text-sm text-gray-500">{tt.designHint}</span>
                </span>
                <ChevronRight className="ml-auto h-5 w-5 shrink-0 text-gray-400" aria-hidden />
              </button>
              <button type="button" className={choice} data-testid="thermos-own-file" onClick={() => show("file")}>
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
                <OptionPicker title={`${tt.color}: ${ownVariant?.label ?? ""}`} options={ownColors} value={ownVariant?.id ?? ""} onChange={setOwnVariantId} />
                <ArtworkUpload
                  label={tt.ownFile}
                  value={ownFile}
                  onChange={setOwnFile}
                  printCm={size}
                  printLabel={shopCmSizeText(size.widthCm, size.heightCm, locale)}
                  bodyHex={ownVariant?.hex ?? null}
                  lidEnd
                  beforeUpload={ensureTurnstilePass}
                />
              </div>
              <div className="flex gap-3">
                <Button variant="outline" onClick={back} className={WIZARD_NAV_BUTTON_CLASS} size="lg">
                  <ChevronLeft className="w-4 h-4" /> {t.upload.back}
                </Button>
                <Button onClick={toDetails} className={WIZARD_NAV_BUTTON_CLASS} size="lg" disabled={ownFile?.status !== "done"}>
                  {t.upload.next} <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          ) : step === "details" ? (
            <div className="space-y-4">
              <div>
                <label htmlFor="thermos-phone" className="block text-sm font-medium mb-1.5">
                  {t.upload.phoneLabel}
                </label>
                <Input
                  id="thermos-phone"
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
                <label htmlFor="thermos-notes" className="block text-sm font-medium mb-1.5">
                  <FileText className="w-4 h-4 inline-block mr-1 -mt-0.5" />
                  {t.upload.notesLabel}
                </label>
                <textarea
                  id="thermos-notes"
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
                <label htmlFor="thermos-copies" className="text-sm text-gray-700 shrink-0">
                  {t.upload.copiesLabel}
                </label>
                <Input
                  id="thermos-copies"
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
                <img src={artwork.preview} alt={tt.previewAlt} className="mx-auto w-full max-w-sm rounded-lg" data-testid="thermos-preview" />
              ) : null}
              <dl className="divide-y divide-gray-100 rounded-lg border border-gray-200 px-3 text-sm">
                {(
                  [
                    [tt.color, chosen?.label ?? "—"],
                    ...(artwork?.source === "file" ? [[tt.file, artwork.file.fileName]] : []),
                    [t.upload.copiesLabel, copiesStr],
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
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-center text-sm text-red-700">
                  {t.common.unexpectedError} — {t.common.tryAgain}
                </p>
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
    </ShopLangProvider>
  );
}
