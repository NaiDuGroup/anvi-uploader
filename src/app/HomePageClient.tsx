"use client";

import { OrderSuccessContact } from "@/components/upload/OrderSuccessContact";
import type { OrderContactInfo } from "@/lib/studioInfo/orderContact";
import { ensureTurnstilePass } from "@/lib/turnstile/client";
import { useState, useCallback, useEffect, useRef, useTransition, type ComponentType } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PillowIcon } from "@/components/icons/PillowIcon";
import { ThermosIcon } from "@/components/icons/ThermosIcon";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import CabinetHeaderBadge from "@/components/CabinetHeaderBadge";
import CabinetLoginCta from "@/components/CabinetLoginCta";
import { OrderSendError, orderSendFailure, orderSendText, sendOrder, type OrderSendFailure } from "@/lib/orderSubmit/sendOrder";
import { useSubmitIds } from "@/hooks/useSubmitIds";
import { useCabinetSession } from "@/hooks/useCabinetSession";
import { walkInText } from "@/lib/walkIn/walkInText";
import { useLanguageStore } from "@/stores/useLanguageStore";
import {
  Upload,
  Plus,
  Trash2,
  Copy,
  CheckCircle,
  ShieldCheck,
  Clock,
  X,
  ChevronRight,
  ChevronLeft,
  FileText,
  Printer,
  Coffee,
  BookOpen,
  Pencil,
  Link2,
  Loader2,
  Puzzle,
  Mouse,
  Crop,
  Images,
} from "lucide-react";

type ProductRoute = "/mug" | "/notebook" | "/pen" | "/thermos" | "/pillow" | "/puzzle" | "/mousepad";

import { generatePreview } from "@/lib/generatePreview";
import { normalizeExternalLink } from "@/lib/uploads/externalLink";
import { isValidOrderPhone } from "@/lib/guestOrderLimits";
import { OrderConsentCheckbox } from "@/components/upload/OrderConsentCheckbox";
import { orderConsentPayload, privacyPolicyUrl } from "@/lib/orderConsent";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { PhotoCropStep } from "@/components/upload/PhotoCropStep";
import { makeExactPhoto, makeReadyPhoto, readPhoto } from "@/lib/photoCrop/browser";
import { fileReader, tiffPageCount } from "@/lib/photoCrop/multiFrame";
import { choiceKey, needsLook, type PhotoDecision } from "@/lib/photoCrop/decision";
import type { PhotoPx } from "@/lib/photoCrop/geometry";
import { DocFields, PhotoFields } from "@/components/upload/PrintSettingsFields";
import { photoSizeText, shopPhotoSize } from "@/lib/storefront/printPrices";
import { paperText, presetColor, uploadSummary, type PrintColor, type SummaryGroup } from "@/lib/walkIn/paperUpload";
import { canBePhoto, DEFAULT_PRINT_SETTINGS, isMisplacedPicture, isPicture, kindOf, resolveFile, settingsOf, toPhotos, uploadName, type PrintKind, type PrintSettings, type SettingsMode } from "@/lib/walkIn/printForm";
import { WALK_IN_MAX_FILES, walkInPrice, type WalkInPrice, type WalkInPrintFile } from "@/lib/walkIn/printPrice";
import { paperOfType } from "@/lib/photoCrop/paper";
import { walkInCropDecision, walkInExact } from "@/lib/walkIn/photoCropFiles";

interface FileEntry {
  section: PrintKind;
  id: string;
  file: File;
  /** Settings of this file («Разные параметры»); absent = the shared ones. */
  own?: PrintSettings;
  pageCount?: number;
  previewUrl?: string;
  linkUrl?: string;
  /** A picture: being opened, its pixels, or null when the browser cannot open it. */
  px?: PhotoPx | "reading" | null;
  /** What is printed of it (`PhotoCropStep`). */
  crop?: PhotoDecision;
}

/** «crop»: pictures on documents' paper, on the way to the phone; «cropPhotos»: photos, by the button, and back. */
type Step = 1 | "crop" | "cropPhotos" | 2 | 3;

const newFileId = (): string => Math.random().toString(36).slice(2, 10);

/** The ready file of a framed photo could not be made: the photo's own file is never sent instead. */
class PrepareError extends Error {}

interface OrderResult {
  id: string;
  orderNumber: number;
  publicToken: string;
  /** Price the order was saved with; null = the studio names it. */
  price: number | null;
  /** Lei of the priced files, when some have no price. */
  subtotal: number;
  unpriced: number;
}

function StepIndicator({ current, labels }: { current: number; labels: string[] }) {
  return (
    <div className="mb-5">
      <div className={`grid ${labels.length === 4 ? "grid-cols-4" : "grid-cols-3"}`}>
        {labels.map((label, i) => {
          const stepNum = i + 1;
          const isActive = stepNum === current;
          const isCompleted = stepNum < current;
          const done = isActive || isCompleted;
          return (
            <div key={i} className="flex flex-col items-center gap-1 relative">
              <div
                className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold transition-colors z-10 ${
                  done ? "bg-gold text-white" : "bg-gray-200 text-gray-500"
                }`}
              >
                {isCompleted ? <CheckCircle className="w-3 h-3" /> : stepNum}
              </div>
              <span className={`text-[11px] font-medium ${done ? "text-gold" : "text-gray-400"}`}>
                {label}
              </span>
              {i < labels.length - 1 && (
                <div
                  className={`absolute top-3 left-[calc(50%+12px)] right-0 h-0.5 -translate-y-1/2 ${
                    stepNum < current ? "bg-gold" : "bg-gray-200"
                  }`}
                />
              )}
              {i > 0 && (
                <div
                  className={`absolute top-3 left-0 right-[calc(50%+12px)] h-0.5 -translate-y-1/2 ${
                    i < current ? "bg-gold" : "bg-gray-200"
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** A picked file's picture, name and facts, with the button that takes it off the list. */
function FileFacts({ entry, onRemove, label, price }: { entry: FileEntry; onRemove: () => void; label: string; price: string | null }) {
  const { t } = useLanguageStore();
  return (
    <>
      {entry.linkUrl ? (
        <div className="w-10 h-10 rounded-md bg-blue-50 flex items-center justify-center flex-shrink-0">
          <Link2 className="w-5 h-5 text-blue-500" />
        </div>
      ) : entry.previewUrl ? (
        <img
          src={entry.previewUrl}
          alt=""
          className="w-10 h-10 rounded-md object-cover flex-shrink-0 bg-gray-100"
        />
      ) : (
        <div className="w-10 h-10 rounded-md bg-gray-100 flex items-center justify-center flex-shrink-0">
          <FileText className="w-5 h-5 text-gray-400" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        {entry.linkUrl ? (
          <>
            <p className="text-sm text-blue-600 truncate">{entry.linkUrl}</p>
            <p className="text-xs text-gray-400">{t.upload.externalLink}</p>
          </>
        ) : (
          <>
            <p className="text-sm text-gray-900 truncate">{entry.file.name}</p>
            <p className="text-xs text-gray-400">
              {(entry.file.size / 1024).toFixed(1)} KB
              {entry.pageCount !== undefined && ` · ${t.walkInPrint.pages(entry.pageCount)}`}
            </p>
            {entry.px === null && <p className="text-xs leading-snug text-amber-700">{t.photoCrop.notOpened}</p>}
          </>
        )}
        <p className="text-xs leading-snug text-gray-600" data-testid="upload-file-price">
          {label}
          {price && (
            <>
              {" · "}
              <span className="font-semibold text-gray-900">{price}</span>
            </>
          )}
        </p>
      </div>
      <button
        type="button"
        onClick={onRemove}
        className="p-1 rounded text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors flex-shrink-0"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </>
  );
}

/** The price of what is in the form: the sum, and how many files the studio prices. */
function PriceTotal({ price }: { price: Pick<WalkInPrice, "subtotal" | "unpriced" | "total"> }) {
  const w = useLanguageStore((s) => s.t.walkInPrint);
  return (
    <div data-testid="upload-total" aria-live="polite">
      {price.subtotal > 0 ? (
        <p className="flex items-baseline justify-between gap-3">
          <span className="text-sm text-gray-700">{price.unpriced ? w.priced : w.total}</span>
          <span className="text-xl font-bold tabular-nums text-gray-900">{w.lei(price.subtotal)}</span>
        </p>
      ) : (
        <p className="text-sm font-semibold text-gray-900">{w.totalUnknown}</p>
      )}
      {price.unpriced > 0 && (
        <p className="text-xs leading-snug text-gray-600">
          {price.subtotal > 0 && `${w.unpriced(price.unpriced)}. `}
          {w.whyUnpriced}
        </p>
      )}
    </div>
  );
}

/** The last look before sending: how many files, printed how, how many copies, for how much. */
function OrderSummary({ groups, price }: { groups: readonly SummaryGroup[]; price: WalkInPrice | null }) {
  const { t } = useLanguageStore();
  const total: number = groups.reduce((n, g) => n + g.names.length, 0);
  return (
    <section aria-labelledby="upload-summary" className="rounded-xl border border-gray-200 p-3 text-sm" data-testid="upload-summary">
      <h3 id="upload-summary" className="font-semibold text-gray-900">
        {t.upload.summaryTitle}
        {groups.length > 1 && `: ${t.common.filesCount(total)}`}
      </h3>
      <ul className="mt-1.5 space-y-1.5">
        {groups.map((g) => (
          <li key={`${g.label}|${g.copies}|${g.total === null}`} className="text-gray-700">
            <span className="font-medium text-gray-900">{t.common.filesCount(g.names.length)}</span>
            {` · ${g.label} · ${t.upload.summaryCopies(g.copies)}`}
            {price && <span className="font-semibold text-gray-900">{` · ${g.total === null ? t.walkInPrint.studioPrice : t.walkInPrint.lei(g.total)}`}</span>}
            {groups.length > 1 && <span className="block truncate text-xs text-gray-500">{g.names.join(", ")}</span>}
          </li>
        ))}
      </ul>
      {price && (
        <div className="mt-2 border-t border-gray-100 pt-2">
          <PriceTotal price={price} />
        </div>
      )}
    </section>
  );
}

/**
 * Product card on the home-page picker that triggers a client-side
 * navigation. Renders as a button (not a plain `<a>`) so it can switch
 * to a pending state — `<Link prefetch>` alone would still leave the
 * card visually unchanged for the ~1–2 s the next route takes to paint.
 */
function ProductNavCard({
  target,
  icon: Icon,
  label,
  loadingLabel,
  isLoading,
  disabled,
  onSelect,
  className = "",
}: {
  target: ProductRoute;
  className?: string;
  icon: ComponentType<{ className?: string }>;
  label: string;
  loadingLabel: string;
  isLoading: boolean;
  disabled: boolean;
  onSelect: (target: ProductRoute) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onSelect(target)}
      disabled={disabled}
      aria-busy={isLoading}
      aria-label={isLoading ? `${label} — ${loadingLabel}` : label}
      className={`flex min-w-0 flex-col items-center gap-2 rounded-xl border-2 px-1.5 py-3 sm:px-2 sm:py-4 transition-colors ${className} ${
        isLoading
          ? "border-gold bg-gold-light cursor-wait"
          : "border-gray-200 hover:border-gold hover:bg-gold-light/30"
      } ${disabled && !isLoading ? "opacity-60 cursor-not-allowed" : ""}`}
    >
      {isLoading ? (
        <Loader2 className="w-6 h-6 sm:w-7 sm:h-7 text-gold animate-spin" />
      ) : (
        <Icon className="w-6 h-6 sm:w-7 sm:h-7 text-gray-400" />
      )}
      <span
        className={`text-xs sm:text-sm font-semibold text-center ${
          isLoading ? "text-gold-text" : "text-gray-600"
        }`}
      >
        {isLoading ? loadingLabel : label}
      </span>
    </button>
  );
}

function PrivacyModal({ onClose }: { onClose: () => void }) {
  useBodyScrollLock();
  const { t, locale } = useLanguageStore();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 touch-none bg-black/50" />
      <div className="relative bg-white rounded-2xl shadow-xl max-w-md w-full p-6 text-gray-900">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 text-gray-400 hover:text-gray-600"
        >
          <X className="w-5 h-5" />
        </button>
        <div className="text-center mb-4">
          <ShieldCheck className="w-12 h-12 text-green-500 mx-auto mb-3" />
          <h2 className="text-xl font-bold text-gray-900">{t.privacy.modalTitle}</h2>
        </div>
        <p className="text-gray-600 text-sm leading-relaxed mb-6">
          {t.privacy.modalBody}{" "}
          {t.privacy.moreBefore}
          <a
            href={privacyPolicyUrl(locale)}
            target="_blank"
            rel="noopener"
            className="text-gold-text underline underline-offset-2 hover:no-underline"
          >
            {t.privacy.moreLink}
          </a>
          {t.privacy.moreAfter}
        </p>
        <div className="flex items-center gap-3 bg-gold-light rounded-lg p-3 mb-6">
          <Clock className="w-5 h-5 text-gold flex-shrink-0" />
          <p className="text-sm text-gold-text font-medium">{t.privacy.retentionBadge}</p>
        </div>
        <Button onClick={onClose} className="w-full" size="lg">
          {t.privacy.modalClose}
        </Button>
      </div>
    </div>
  );
}

export default function HomePageClient({
  showPublicCabinetLoginCta,
  mousePad = false,
  companyLogoSrc,
  contactInfo,
}: {
  showPublicCabinetLoginCta: boolean;
  /** The mouse pad is switched on for the site: its tile. */
  mousePad?: boolean;
  companyLogoSrc: string | null;
  contactInfo?: OrderContactInfo;
}) {
  const { t, locale } = useLanguageStore();
  const [step, setStep] = useState<Step>(1);
  const cardRef = useRef<HTMLDivElement>(null);

  // Navigating to /mug or /notebook can take 1–2 s on first paint
  // (heavy 3D + canvas chunks, force-dynamic server render). Pair a
  // route-scoped `loading.tsx` on those routes with a card-level
  // pending state here so the tap registers visually *immediately*
  // and stays acknowledged until the new screen takes over.
  const router = useRouter();
  const [isNavPending, startNavTransition] = useTransition();
  const [navTarget, setNavTarget] = useState<ProductRoute | null>(null);
  const navigateToProduct = useCallback(
    (target: ProductRoute) => {
      if (isNavPending) return;
      setNavTarget(target);
      startNavTransition(() => {
        router.push(target);
      });
    },
    [isNavPending, router],
  );

  useEffect(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const scrollToTop = () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    };
    scrollToTop();
    setTimeout(scrollToTop, 100);
  }, [step]);

  const [files, setFiles] = useState<FileEntry[]>([]);
  /** The part of the page that is open; the order has the files of both. */
  const [section, setSection] = useState<PrintKind>("doc");
  /** Files picked in «Фотопечать» that went to the documents. */
  const [notPictures, setNotPictures] = useState(0);
  const [settingsMode, setSettingsMode] = useState<SettingsMode>("same");
  const [shared, setShared] = useState<PrintSettings>(DEFAULT_PRINT_SETTINGS);
  const [phone, setPhone] = useState("");
  const [phoneError, setPhoneError] = useState(false);
  // Pre-fill the phone field from a logged-in customer session and lock it.
  // The server overrides the phone from the session anyway (see
  // `POST /api/orders`), but a locked, pre-filled field gives faster, less
  // confusing UX than asking the customer to type it again.
  const cabinetSession = useCabinetSession();
  const cabinetPhone = cabinetSession.session?.studioCustomer?.phone ?? null;
  useEffect(() => {
    if (cabinetSession.status === "authenticated" && cabinetPhone) {
      setPhone(cabinetPhone);
      setPhoneError(false);
    }
  }, [cabinetSession.status, cabinetPhone]);
  const [notes, setNotes] = useState("");
  const [gdprAccepted, setGdprAccepted] = useState(false);
  const submitIds = useSubmitIds();
  const [submitting, setSubmitting] = useState(false);
  /** Reason the last submit failed, shown above the submit button. */
  const [submitError, setSubmitError] = useState<"rateLimited" | "fileTooLarge" | "failed" | Exclude<OrderSendFailure, "rejected"> | null>(null);
  const [prepareFailed, setPrepareFailed] = useState<string | null>(null);
  /** «Next» was pressed while pictures were still being opened. */
  const [triedNext, setTriedNext] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ current: 0, total: 0 });
  const [orderResult, setOrderResult] = useState<OrderResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [linkInput, setLinkInput] = useState("");
  const [linkError, setLinkError] = useState(false);

  const paperLabel = useCallback(
    (v: string): string => {
      const size = paperText(v);
      return size == null ? t.upload.paperOther : v.startsWith("other:") ? t.upload.sizeCm(size) : size;
    },
    [t],
  );

  const addFiles = useCallback(async (newFiles: FileList | null) => {
    if (!newFiles) return;
    const entries: FileEntry[] = await Promise.all(
      Array.from(newFiles).map(async (picked) => {
        const name: string = uploadName(picked);
        const file: File = name === picked.name ? picked : new File([picked], name, { type: picked.type, lastModified: picked.lastModified });
        let pageCount: number | undefined;
        if (/\.tiff?$/i.test(name)) pageCount = (await tiffPageCount(fileReader(file)).catch(() => null)) ?? undefined;
        else if (/\.pdf$/i.test(name)) {
          try {
            const { PDFDocument } = await import("pdf-lib");
            const buf = await file.arrayBuffer();
            const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
            pageCount = doc.getPageCount();
          } catch { /* non-countable PDF */ }
        }
        // Pictures are opened one by one below: many at once can run a phone out of memory.
        const photo = isPicture(name);
        const previewUrl = photo ? undefined : await generatePreview(file);
        return {
          id: newFileId(),
          file,
          section: section === "photo" && canBePhoto({ file, section }) ? ("photo" as const) : ("doc" as const),
          pageCount,
          previewUrl,
          ...(photo ? { px: "reading" as const } : {}),
        };
      }),
    );
    setNotPictures(section === "photo" ? entries.filter((e) => e.section === "doc").length : 0);
    setFiles((prev) => [...prev, ...entries]);
    for (const e of entries) {
      if (e.px !== "reading") continue;
      void readPhoto(e.file).then((facts) =>
        setFiles((prev) => prev.map((f) => (f.id === e.id ? { ...f, px: facts?.px ?? null, previewUrl: facts?.preview } : f))),
      );
    }
  }, [section]);

  const addLink = useCallback(() => {
    if (!linkInput.trim()) return;
    const url = normalizeExternalLink(linkInput);
    if (!url) {
      setLinkError(true);
      return;
    }
    setLinkError(false);
    const entry: FileEntry = {
      id: newFileId(),
      file: new File([], url),
      linkUrl: url,
      section,
    };
    setFiles((prev) => [...prev, entry]);
    setLinkInput("");
  }, [linkInput, section]);

  const removeFile = (index: number) => {
    setFiles((prev) => {
      const entry = prev[index];
      if (entry?.previewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(entry.previewUrl);
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  /** Settings of one file: its own from now on. */
  const updateOwn = (index: number, change: (s: PrintSettings) => PrintSettings) => {
    setFiles((prev) => prev.map((f, i) => (i === index ? { ...f, own: change(settingsOf(f, shared, "perFile")) } : f)));
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    addFiles(e.dataTransfer.files);
  };

  const reading: boolean = files.some((f) => f.px === "reading");
  const resolved = files.map((f) => ({ ...f, ...resolveFile(f, shared, settingsMode) }));
  const price = walkInPrice(resolved);
  // A cabinet has its own prices (and its own page: a session may start while this one is open).
  const showPrices: boolean = cabinetSession.status !== "authenticated";
  const docs = resolved.filter((f) => f.print?.kind === "doc");
  /** The files of the open part, with their places in the order. */
  const shown = resolved.flatMap((f, index) => (f.print?.kind === section ? [{ f, index, entry: files[index]! }] : []));
  const elsewhere: number = files.length - shown.length;
  const misplaced: number = files.filter(isMisplacedPicture).length;
  // What the shared switch shows: the colour of every document, or neither when they differ.
  const shownColor: PrintColor | null = docs.every((f) => f.color === docs[0]?.color) ? (docs[0]?.color ?? null) : null;
  const overLimit: number = files.length - WALK_IN_MAX_FILES;
  /** «Фото 10×15 · Глянцевая», «Документ A4 · чёрно-белая печать · С двух». */
  const printLabel = (f: WalkInPrintFile): string => {
    const w = t.walkInPrint;
    const print = f.print!;
    if (print.kind === "doc") {
      return [`${w.doc} ${paperLabel(f.paperType!)}`, f.color === "color" ? t.upload.summaryColor : t.upload.summaryBw, print.sides === "two" ? w.twoSidedLong : null].filter(Boolean).join(" · ");
    }
    const size = print.size ? shopPhotoSize(print.size) : null;
    return [`${w.photo} ${size ? photoSizeText(size) : paperLabel(f.paperType!)}`, print.finish === "matte" ? w.matte : w.glossy].join(" · ");
  };
  const priceText = (i: number): string | null => (!showPrices ? null : price.items[i] == null ? t.walkInPrint.studioPrice : t.walkInPrint.lei(price.items[i]!));
  const toCrop = resolved.flatMap((f) => {
    const decision = walkInCropDecision(f);
    return decision ? [{ ...f, decision }] : [];
  });
  // A photo is framed if the customer wants to; a picture on a document's paper is asked about.
  const photosToCrop = toCrop.filter((f) => f.print?.kind === "photo");
  const docsToCrop = toCrop.filter((f) => f.print?.kind === "doc");
  const toLook: number = photosToCrop.filter((f) => needsLook(f.px as PhotoPx, paperOfType(f.paperType)!, f.decision)).length;
  const changeCrops = (changes: ReadonlyMap<string, PhotoDecision>) => setFiles((prev) => prev.map((f) => (changes.has(f.id) ? { ...f, crop: changes.get(f.id) } : f)));
  const openSection = (to: PrintKind) => {
    setSection(to);
    setNotPictures(0);
  };
  const movePictures = () => {
    const moved = toPhotos(files, shared);
    setFiles(moved.files);
    setShared(moved.shared);
    openSection("photo");
  };

  const goToStep2 = () => {
    if (files.length === 0 || overLimit > 0) return;
    setTriedNext(reading);
    if (reading) return;
    setStep(docsToCrop.some((f) => !f.decision.confirmed) ? "crop" : 2);
  };

  const goToStep3 = () => {
    // A cabinet session's phone is locked and replaced server-side by the session one.
    if (cabinetSession.status === "authenticated" ? phone.length < 8 : !isValidOrderPhone(phone)) {
      setPhoneError(true);
      return;
    }
    setPhoneError(false);
    setStep(3);
  };

  const handleSubmit = async () => {
    if (!gdprAccepted || files.length === 0 || overLimit > 0) return;
    if (docsToCrop.some((f) => !f.decision.confirmed)) {
      setStep("crop");
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    setPrepareFailed(null);

    try {
      // Anti-bot check (no-op unless TURNSTILE_PROTECT_UPLOADER=1).
      await ensureTurnstilePass();
      const resolvedFiles = resolved;
      const submitId = submitIds.for({
        phone,
        notes: notes.trim(),
        files: resolvedFiles.map((f) => {
          const d = walkInCropDecision(f);
          return { file: f.linkUrl ?? f.file, copies: f.copies, color: f.color, paperType: f.paperType, print: f.print, ...(d ? { crop: choiceKey(d.paperType, d.choice) } : {}) };
        }),
      });
      const total = resolvedFiles.length;
      setUploadProgress({ current: 0, total });

      const fileData: {
        fileName: string;
        fileUrl: string;
        copies: number;
        color: string;
        paperType: string;
        pageCount?: number;
        print?: WalkInPrintFile["print"];
      }[] = [];

      for (let i = 0; i < resolvedFiles.length; i++) {
        const entry = resolvedFiles[i];
        setUploadProgress({ current: i + 1, total });

        if (entry.linkUrl) {
          fileData.push({
            fileName: entry.linkUrl,
            fileUrl: entry.linkUrl,
            copies: entry.copies,
            color: entry.color,
            paperType: entry.paperType,
            print: entry.print,
          });
          continue;
        }

        // Made right before it is sent and let go after: many ready files at once are too much for a phone.
        const decision = walkInCropDecision(entry);
        const file: File = decision
          ? await makeReadyPhoto(entry.file, decision.paperType, decision.choice).then(
              (made) => made.file,
              () => {
                throw new PrepareError(entry.file.name);
              },
            )
          : walkInExact(entry)
            ? // Nothing was asked about it: if its file cannot be made without a loss, the picture goes as it is.
              await makeExactPhoto(entry.file, entry.paperType).then(
                (made) => made?.file ?? entry.file,
                () => entry.file,
              )
            : entry.file;

        const res = await fetch("/api/upload-url", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            fileName: file.name,
            contentType: file.type || "application/octet-stream",
            fileSize: file.size,
          }),
        });
        if (!res.ok) {
          throw new Error(
            res.status === 429 ? "rate_limited" : res.status === 413 ? "file_too_large" : "Failed to get upload URL",
          );
        }
        const { uploadUrl, fileKey, contentType } = await res.json();

        const uploadRes = await fetch(uploadUrl, {
          method: "PUT",
          // The server may sign a safer type than the browser reported.
          headers: { "Content-Type": contentType || file.type || "application/octet-stream" },
          body: file,
        });
        if (!uploadRes.ok) throw new Error("Failed to upload file");

        fileData.push({
          fileName: file.name,
          fileUrl: fileKey,
          copies: entry.copies,
          color: entry.color,
          paperType: entry.paperType,
          pageCount: entry.pageCount,
          print: entry.print,
        });
      }

      const order = await sendOrder<{ id: string; orderNumber: number; publicToken: string; price?: number | null }>("/api/orders", {
        submitId,
        phone,
        notes: notes.trim() || undefined,
        files: fileData,
        consent: orderConsentPayload(),
      });
      submitIds.clear();
      setOrderResult({
        id: order.id,
        orderNumber: order.orderNumber,
        publicToken: order.publicToken,
        price: order.price ?? null,
        subtotal: price.subtotal,
        unpriced: price.unpriced,
      });
    } catch (err) {
      console.error("Submission error:", err);
      if (err instanceof PrepareError) {
        setPrepareFailed(err.message);
        return;
      }
      const message = err instanceof Error ? err.message : "";
      const sent = orderSendFailure(err);
      setSubmitError(
        sent && sent !== "rejected" ? sent : message === "rate_limited" || (err instanceof OrderSendError && err.status === 429) ? "rateLimited" : message === "file_too_large" ? "fileTooLarge" : "failed",
      );
    } finally {
      setSubmitting(false);
      setUploadProgress({ current: 0, total: 0 });
    }
  };

  const copyTrackingLink = () => {
    if (!orderResult) return;
    const link = `${window.location.origin}/track/${orderResult.publicToken}`;
    navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (orderResult) {
    return (
      <div
        className="min-h-dvh bg-gray-50 flex items-center justify-center px-4 py-4"
        data-testid="upload-success"
      >
        <div className="bg-white rounded-2xl shadow-lg p-8 max-w-md w-full text-center text-gray-900">
          <div className="flex justify-end mb-4">
            <LanguageSwitcher />
          </div>
          <CheckCircle className="w-16 h-16 text-green-500 mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-gray-900 mb-2">{t.success.title}</h1>
          <p className="text-gray-600 mb-6">{t.success.message}</p>
          <div className="bg-gray-50 rounded-lg p-4 mb-4">
            <p className="text-sm text-gray-500 mb-1">{t.common.orderId}</p>
            <p className="text-2xl font-bold text-gray-900">
              #{String(orderResult.orderNumber).padStart(4, "0")}
            </p>
          </div>
          {showPrices && (
            <div className="mb-4 rounded-lg border border-gray-200 p-4 text-left" data-testid="upload-success-price">
              <PriceTotal
                price={
                  orderResult.price !== null
                    ? { subtotal: orderResult.price, unpriced: 0, total: orderResult.price }
                    : { subtotal: orderResult.unpriced ? orderResult.subtotal : 0, unpriced: orderResult.unpriced, total: null }
                }
              />
            </div>
          )}
          <Button onClick={copyTrackingLink} className="w-full" size="lg">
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
          <a
            href={`/track/${orderResult.publicToken}`}
            className="block mt-4 text-sm text-gold hover:underline"
            data-testid="upload-track-link"
          >
            {t.success.viewStatus}
          </a>
          <OrderSuccessContact
            orderNumber={String(orderResult.orderNumber).padStart(4, "0")}
            publicToken={orderResult.publicToken}
            info={contactInfo}
          />
          <div className="mt-6 flex items-center gap-2 justify-center text-xs text-gray-400">
            <Clock className="w-3.5 h-3.5" />
            <span>{t.privacy.successReminder}</span>
          </div>
        </div>
      </div>
    );
  }

  const stepLabels = [t.upload.stepFiles, ...(docsToCrop.length ? [t.photoCrop.step] : []), t.upload.stepDetails, t.upload.stepConfirm];

  return (
    <div className="min-h-dvh bg-gray-50 flex flex-col items-center justify-center gap-4 px-4 py-4">
      <div ref={cardRef} className="bg-white rounded-2xl shadow-lg p-5 sm:p-8 max-w-lg w-full text-gray-900">
        <div className="flex items-center justify-between gap-2 mb-1">
          <h1 className="text-xl sm:text-2xl font-bold leading-tight text-gray-900 min-w-0 break-words">{t.upload.title}</h1>
          <div className="flex min-w-0 items-center gap-2">
            <CabinetHeaderBadge />
            <LanguageSwitcher />
          </div>
        </div>
        {step === 2 && (
          <p className="text-sm text-gray-500 mb-3">{t.upload.subtitle}</p>
        )}

        {(step === "crop" || step === 2) && <StepIndicator current={stepLabels.indexOf(step === 2 ? t.upload.stepDetails : t.photoCrop.step) + 1} labels={stepLabels} />}

        {/* Step 1: Files & Settings */}
        {step === 1 && (
          <div className="space-y-4">
            {/* Product type picker */}
            {/* Full rows on every width: documents and photos (this page) across, then the six products 3 + 3;
                with the mouse pad the nine tiles are 3 × 3. */}
            <div className="grid grid-cols-6 gap-2 sm:gap-3">
              {(["doc", "photo"] as const).map((k) => {
                const Icon = k === "doc" ? Printer : Images;
                const on: boolean = section === k;
                return (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={on}
                    disabled={isNavPending}
                    onClick={() => openSection(k)}
                    data-testid={`upload-section-${k}`}
                    className={`${mousePad ? "col-span-2" : "col-span-3"} flex min-w-0 flex-col items-center gap-2 rounded-xl border-2 px-1.5 py-3 transition-colors sm:px-2 sm:py-4 ${on ? "border-gold bg-gold-light" : "border-gray-200 hover:border-gold hover:bg-gold-light/30"}`}
                  >
                    <Icon className={`h-6 w-6 sm:h-7 sm:w-7 ${on ? "text-gold" : "text-gray-400"}`} />
                    <span className={`text-center text-xs font-semibold sm:text-sm ${on ? "text-gold-text" : "text-gray-600"}`}>{k === "doc" ? t.walkInPrint.docTile : t.walkInPrint.photoTile}</span>
                  </button>
                );
              })}
              <ProductNavCard
                className="col-span-2"
                target="/mug"
                icon={Coffee}
                label={t.mug.productMug}
                loadingLabel={t.common.loading}
                isLoading={isNavPending && navTarget === "/mug"}
                disabled={isNavPending}
                onSelect={navigateToProduct}
              />
              <ProductNavCard
                className="col-span-2"
                target="/notebook"
                icon={BookOpen}
                label={walkInText(t, locale).notebook.productNotebook}
                loadingLabel={t.common.loading}
                isLoading={isNavPending && navTarget === "/notebook"}
                disabled={isNavPending}
                onSelect={navigateToProduct}
              />
              <ProductNavCard
                className="col-span-2"
                target="/pen"
                icon={Pencil}
                label={t.pen.productPen}
                loadingLabel={t.common.loading}
                isLoading={isNavPending && navTarget === "/pen"}
                disabled={isNavPending}
                onSelect={navigateToProduct}
              />
              <ProductNavCard
                className="col-span-2"
                target="/thermos"
                icon={ThermosIcon}
                label={t.thermos.productThermos}
                loadingLabel={t.common.loading}
                isLoading={isNavPending && navTarget === "/thermos"}
                disabled={isNavPending}
                onSelect={navigateToProduct}
              />
              <ProductNavCard
                className="col-span-2"
                target="/pillow"
                icon={PillowIcon}
                label={t.pillow.productPillow}
                loadingLabel={t.common.loading}
                isLoading={isNavPending && navTarget === "/pillow"}
                disabled={isNavPending}
                onSelect={navigateToProduct}
              />
              <ProductNavCard
                className="col-span-2"
                target="/puzzle"
                icon={Puzzle}
                label={t.puzzle.productPuzzle}
                loadingLabel={t.common.loading}
                isLoading={isNavPending && navTarget === "/puzzle"}
                disabled={isNavPending}
                onSelect={navigateToProduct}
              />
              {mousePad ? (
                <ProductNavCard
                  className="col-span-2"
                target="/mousepad"
                  icon={Mouse}
                  label={t.mousepad.productMousepad}
                  loadingLabel={t.common.loading}
                  isLoading={isNavPending && navTarget === "/mousepad"}
                  disabled={isNavPending}
                  onSelect={navigateToProduct}
                />
              ) : null}
            </div>

            <div
              onDragEnter={handleDrag}
              onDragLeave={handleDrag}
              onDragOver={handleDrag}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-xl text-center transition-colors ${
                dragActive
                  ? "border-gold bg-gold-light"
                  : "border-gray-300 hover:border-gray-400"
              }`}
            >
              {/* Desktop: full drop zone */}
              <div className="hidden sm:block p-8">
                <Upload className="w-10 h-10 text-gray-400 mx-auto mb-2" />
                <p className="text-gray-600 mb-2">{t.upload.dragDrop}</p>
                <label className="cursor-pointer">
                  <span className="text-gold hover:underline font-medium">
                    {section === "photo" ? t.walkInPrint.addPhotos : t.upload.browseFiles}
                  </span>
                  <input
                    type="file"
                    accept={section === "photo" ? "image/*,.heic,.heif" : undefined}
                    multiple
                    className="hidden"
                    data-testid="upload-file-input"
                    onChange={(e) => addFiles(e.target.files)}
                  />
                </label>
              </div>
              {/* Mobile: compact tap area */}
              <label className="sm:hidden flex items-center justify-center gap-2 px-4 py-3 cursor-pointer">
                <Upload className="w-5 h-5 text-gray-400" />
                <span className="text-sm font-medium text-gray-600">{section === "photo" ? t.walkInPrint.addPhotos : t.upload.browseFiles}</span>
                <input
                  type="file"
                  accept={section === "photo" ? "image/*,.heic,.heif" : undefined}
                  multiple
                  className="hidden"
                  data-testid="upload-file-input-mobile"
                  onChange={(e) => addFiles(e.target.files)}
                />
              </label>
            </div>

            {/* Link input — stacked across two lines so the URL field gets
                full width on mobile (430px Pro Max viewport had only ~120px
                left for the input when the label, field and button sat in
                a single row). Label sits on its own row, input + "Add"
                button below. */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-center gap-2 text-xs text-gray-500">
                <Link2 className="w-3.5 h-3.5" />
                <span>{t.upload.orPasteLink}</span>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  value={linkInput}
                  onChange={(e) => { setLinkInput(e.target.value); setLinkError(false); }}
                  onKeyDown={(e) => { if (e.key === "Enter") addLink(); }}
                  placeholder={t.upload.linkPlaceholder}
                  className="flex-1 text-sm h-9"
                  aria-invalid={linkError || undefined}
                  aria-describedby={linkError ? "upload-link-error" : undefined}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addLink}
                  disabled={!linkInput.trim()}
                  className="shrink-0 h-9"
                >
                  {t.upload.addLink}
                </Button>
              </div>
              {linkError && (
                <p id="upload-link-error" role="alert" className="text-xs text-red-600">
                  {t.upload.invalidLink}
                </p>
              )}
            </div>

            {notPictures > 0 && (
              <p role="status" className="text-sm text-amber-700" data-testid="upload-not-pictures">
                {t.walkInPrint.notPictures(notPictures)}
              </p>
            )}

            {section === "doc" && misplaced > 0 && (
              <div className="space-y-2 rounded-xl border border-gold bg-gold-light p-3" data-testid="upload-are-photos">
                <p className="text-sm text-gold-text">{t.walkInPrint.arePhotos(misplaced)}</p>
                <Button type="button" variant="outline" size="sm" className="h-10 w-full" onClick={movePictures}>
                  <Images className="h-4 w-4" /> {t.walkInPrint.printAsPhotos}
                </Button>
              </div>
            )}

            {shown.length > 0 && (
              <>
                {/* File summary + add more */}
                <div className="flex items-center justify-between">
                  <p className="text-sm text-gray-600">
                    {t.common.filesCount(shown.length)}
                  </p>
                  <label className="cursor-pointer flex items-center gap-1.5 text-sm text-gold hover:text-gold-text font-medium">
                    <Plus className="w-4 h-4" /> {t.upload.addMore}
                    <input
                      type="file"
                      accept={section === "photo" ? "image/*,.heic,.heif" : undefined}
                      multiple
                      className="hidden"
                      onChange={(e) => addFiles(e.target.files)}
                    />
                  </label>
                </div>

                {/* Settings mode toggle */}
                <div className="flex rounded-xl border border-gray-200 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setSettingsMode("same")}
                    aria-pressed={settingsMode === "same"}
                    className={`flex-1 px-3 py-2.5 text-sm font-medium transition-colors ${
                      settingsMode === "same"
                        ? "bg-gold text-white"
                        : "bg-white text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    {t.upload.sameSettings}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSettingsMode("perFile")}
                    aria-pressed={settingsMode === "perFile"}
                    className={`flex-1 px-3 py-2.5 text-sm font-medium transition-colors ${
                      settingsMode === "perFile"
                        ? "bg-gold text-white"
                        : "bg-white text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    {t.upload.differentSettings}
                  </button>
                </div>

                {settingsMode === "same" && (
                  <div className="rounded-xl border border-gray-200 p-3 sm:p-4">
                    {section === "photo" ? (
                      <PhotoFields
                        value={shared.photo}
                        copies={shared.photoCopies}
                        onChange={(photo) => setShared((s) => ({ ...s, photo }))}
                        onCopies={(photoCopies) => setShared((s) => ({ ...s, photoCopies }))}
                        showPrices={showPrices}
                      />
                    ) : (
                      <div className="space-y-3">
                        <DocFields
                          value={shared.doc}
                          shownColor={shownColor}
                          copies={shared.docCopies}
                          onChange={(doc) => setShared((s) => ({ ...s, doc }))}
                          onCopies={(docCopies) => setShared((s) => ({ ...s, docCopies }))}
                          showPrices={showPrices}
                        />
                        {shared.doc.color == null && shownColor == null && docs.every((f) => f.color === presetColor(f)) && (
                          <p className="text-xs leading-relaxed text-gray-500">{t.upload.colorByKind}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {section === "photo" && photosToCrop.length > 0 && (
                  <div className="space-y-1.5">
                    <Button type="button" variant="outline" className="h-10 w-full" onClick={() => setStep("cropPhotos")} data-testid="upload-crop-photos">
                      <Crop className="h-4 w-4" /> {t.walkInPrint.crop}
                    </Button>
                    <p className={`text-xs leading-relaxed ${toLook ? "text-amber-700" : "text-gray-500"}`}>{toLook ? t.walkInPrint.cropLook(toLook) : t.walkInPrint.cropHint}</p>
                  </div>
                )}

                {/* The files: after the shared settings, so with fifty of them the settings are still seen at once */}
                {settingsMode === "same" && (
                  <div className="border border-gray-200 rounded-xl divide-y divide-gray-100" data-testid="upload-file-list">
                    {shown.map(({ f, entry, index }) => (
                      <div key={entry.id} className="flex items-center gap-3 px-3 py-2">
                        <FileFacts entry={entry} onRemove={() => removeFile(index)} label={printLabel(f)} price={priceText(index)} />
                      </div>
                    ))}
                  </div>
                )}

                {/* "Per file" mode: individual controls per file */}
                {settingsMode === "perFile" && (
                  <div className="space-y-3">
                    {shown.map(({ f, entry, index }) => {
                      const own = settingsOf(entry, shared, "perFile");
                      const isPhoto: boolean = kindOf(entry) === "photo";
                      return (
                        <div key={entry.id} className="space-y-3 rounded-xl border border-gray-200 p-3 sm:p-4" data-testid="upload-file-settings">
                          <div className="flex items-center gap-3">
                            <FileFacts entry={entry} onRemove={() => removeFile(index)} label={printLabel(f)} price={priceText(index)} />
                          </div>
                          {isPhoto ? (
                            <PhotoFields
                              value={own.photo}
                              copies={own.photoCopies}
                              onChange={(photo) => updateOwn(index, (s) => ({ ...s, photo }))}
                              onCopies={(photoCopies) => updateOwn(index, (s) => ({ ...s, photoCopies }))}
                              showPrices={showPrices}
                            />
                          ) : (
                            <DocFields
                              value={own.doc}
                              shownColor={f.color}
                              copies={own.docCopies}
                              onChange={(doc) => updateOwn(index, (s) => ({ ...s, doc }))}
                              onCopies={(docCopies) => updateOwn(index, (s) => ({ ...s, docCopies }))}
                              showPrices={showPrices}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {elsewhere > 0 && (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 px-3 py-2" data-testid="upload-elsewhere">
                <p className="min-w-0 text-sm text-gray-600">{section === "doc" ? t.walkInPrint.alsoPhotos(elsewhere) : t.walkInPrint.alsoDocs(elsewhere)}</p>
                <button type="button" onClick={() => openSection(section === "doc" ? "photo" : "doc")} className="min-h-10 shrink-0 text-sm font-medium text-gold hover:text-gold-text">
                  {t.walkInPrint.show}
                </button>
              </div>
            )}

            <div className="flex items-center gap-3 bg-gray-50 rounded-lg p-3">
              <ShieldCheck className="w-5 h-5 text-green-500 flex-shrink-0" />
              <p className="text-xs text-gray-500 leading-relaxed">
                {t.upload.dataNotice}
              </p>
            </div>

            {triedNext && reading && (
              <p role="status" className="text-sm text-gray-600">
                {t.photoCrop.reading}
              </p>
            )}

            <div className={files.length > 0 ? "sticky bottom-0 z-10 -mx-5 space-y-2 border-t border-gray-100 bg-white px-5 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:-mx-8 sm:px-8" : ""}>
              {overLimit > 0 ? (
                <p role="alert" className="text-sm text-red-700" data-testid="upload-too-many">
                  {t.walkInPrint.tooMany(WALK_IN_MAX_FILES, overLimit)}
                </p>
              ) : (
                files.length > 0 && showPrices && <PriceTotal price={price} />
              )}
              <Button
                onClick={goToStep2}
                className="w-full"
                size="lg"
                disabled={files.length === 0 || overLimit > 0}
                data-testid="upload-step1-next"
              >
                {t.upload.next} <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}

        {step === "crop" && (
          <PhotoCropStep
            files={docsToCrop}
            onChange={changeCrops}
            onBack={() => setStep(1)}
            onConfirm={() => setStep(2)}
          />
        )}

        {step === "cropPhotos" && <PhotoCropStep files={photosToCrop} onChange={changeCrops} onBack={() => setStep(1)} onConfirm={() => setStep(1)} />}

        {/* Step 2: Contact & Notes */}
        {step === 2 && (
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium mb-1.5">{t.upload.phoneLabel}</label>
              <Input
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (phoneError) setPhoneError(false);
                }}
                type="tel"
                placeholder={t.upload.phonePlaceholder}
                data-testid="upload-phone"
                readOnly={cabinetSession.status === "authenticated"}
                disabled={cabinetSession.status === "authenticated"}
                className={
                  cabinetSession.status === "authenticated"
                    ? "bg-gray-100 text-gray-700"
                    : undefined
                }
              />
              {phoneError && (
                <p className="text-sm text-red-500 mt-1">{t.upload.phoneError}</p>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium mb-1.5">
                <FileText className="w-4 h-4 inline-block mr-1 -mt-0.5" />
                {t.upload.notesLabel}
              </label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.upload.notesPlaceholder}
                maxLength={500}
                rows={3}
                className="flex w-full rounded-md border border-gray-200 bg-transparent px-3 py-2 text-base shadow-sm placeholder:text-gray-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-950 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
              />
              <p className="text-xs text-gray-400 mt-1 text-right">{notes.length}/500</p>
            </div>

            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setStep(docsToCrop.length ? "crop" : 1)} className="flex-1" size="lg">
                <ChevronLeft className="w-4 h-4" /> {t.upload.back}
              </Button>
              <Button onClick={goToStep3} className="flex-1" size="lg" data-testid="upload-step2-next">
                {t.upload.next} <ChevronRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        )}

        {/* Step 3: Confirm & Submit */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="text-center">
              {companyLogoSrc ? (
                <img
                  src={companyLogoSrc}
                  alt="ANVI"
                  className="w-16 h-16 rounded-full mx-auto mb-2 object-cover"
                  width={64}
                  height={64}
                />
              ) : (
                <span
                  className="mx-auto mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-amber-100 text-sm font-bold text-amber-900"
                  aria-hidden
                >
                  A
                </span>
              )}
              <h2 className="text-lg font-bold text-gray-900">{t.upload.gdprTitle}</h2>
            </div>

            <p className="text-sm text-gray-600 text-center leading-relaxed">
              {t.upload.gdprBody}
            </p>

            <OrderSummary
              groups={uploadSummary(resolved.map((f, i) => ({ name: f.fileName, label: printLabel(f), copies: f.copies, total: price.items[i]! })))}
              price={showPrices ? price : null}
            />

            <OrderConsentCheckbox checked={gdprAccepted} onChange={setGdprAccepted} />

            {submitting && uploadProgress.total > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>
                    {t.upload.uploadingFile} {uploadProgress.current}/{uploadProgress.total}
                  </span>
                  <span>{Math.round((uploadProgress.current / uploadProgress.total) * 100)}%</span>
                </div>
                <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gold rounded-full transition-all duration-500"
                    style={{ width: `${(uploadProgress.current / uploadProgress.total) * 100}%` }}
                  />
                </div>
              </div>
            )}

            {prepareFailed && !submitting && (
              <p role="alert" className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3" data-testid="upload-prepare-error">
                {t.photoCrop.prepareFailed(prepareFailed)}
              </p>
            )}

            {submitError && !submitting && (
              <p
                role="alert"
                className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3"
                data-testid="upload-submit-error"
              >
                {submitError === "rateLimited"
                  ? t.upload.errorRateLimited
                  : submitError === "fileTooLarge"
                    ? t.upload.errorFileTooLarge
                    : submitError === "failed"
                      ? t.upload.errorSubmitFailed
                      : orderSendText(submitError, t.orderSend)}
              </p>
            )}

            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setStep(2)} className="min-w-0 flex-1 px-3" size="lg" disabled={submitting}>
                <ChevronLeft className="w-4 h-4" /> {t.upload.back}
              </Button>
              <Button
                onClick={handleSubmit}
                className="min-w-0 flex-[1.4] px-3"
                size="lg"
                disabled={!gdprAccepted || submitting}
                data-testid="upload-submit"
              >
                {submitting
                  ? `${t.common.submitting} (${uploadProgress.current}/${uploadProgress.total})`
                  : t.upload.gdprSubmit}
              </Button>
            </div>
          </div>
        )}
      </div>

      <CabinetLoginCta enabled={showPublicCabinetLoginCta} />

      {showPrivacy && <PrivacyModal onClose={() => setShowPrivacy(false)} />}
    </div>
  );
}
