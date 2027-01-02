"use client";

import { OrderSuccessContact } from "@/components/upload/OrderSuccessContact";
import type { OrderContactInfo } from "@/lib/studioInfo/orderContact";
import { ensureTurnstilePass } from "@/lib/turnstile/client";
import { memo, useState, useCallback, useEffect, useRef, useTransition, type ComponentType } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PillowIcon } from "@/components/icons/PillowIcon";
import { ThermosIcon } from "@/components/icons/ThermosIcon";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import CabinetHeaderBadge from "@/components/CabinetHeaderBadge";
import CabinetLoginCta from "@/components/CabinetLoginCta";
import { ORDER_ANSWER_MS, OrderSendError, orderSendFailure, orderSendText, sendOrder, type OrderSendFailure } from "@/lib/orderSubmit/sendOrder";
import { pickedFileId } from "@/lib/orderSubmit/submitIds";
import { useSubmitIds } from "@/hooks/useSubmitIds";
import { useUploadQueue } from "@/hooks/useUploadQueue";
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
import { LeaveWarning, WalkInUploadStatus } from "@/components/upload/WalkInUploadStatus";
import { isBrokenPicture, makeExactPhoto, makeReadyPhoto, missingPart, readPhoto } from "@/lib/photoCrop/browser";
import { pdfNeedsPassword } from "@/lib/pdf/openPassword";
import { fileReader, tiffPageCount } from "@/lib/photoCrop/multiFrame";
import { choiceKey, exactKey, needsLook, type PhotoDecision } from "@/lib/photoCrop/decision";
import type { PhotoPx } from "@/lib/photoCrop/geometry";
import { DocFields, PhotoFields } from "@/components/upload/PrintSettingsFields";
import { photoSizeText, shopPhotoSize } from "@/lib/storefront/printPrices";
import { paperText, presetColor, uploadSummary, type PrintColor, type SummaryGroup } from "@/lib/walkIn/paperUpload";
import { canBePhoto, DEFAULT_PRINT_SETTINGS, hasBadSize, isMisplacedPicture, isPicture, kindOf, photoLowDpi, resolveFile, settingsOf, toPhotos, uploadName, type PrintKind, type PrintSettings, type SettingsMode } from "@/lib/walkIn/printForm";
import { WALK_IN_MAX_FILES, WALK_IN_MAX_LINES, walkInLines, walkInPrice, type WalkInPrice, type WalkInPrintFile } from "@/lib/walkIn/printPrice";
import { paperOfType } from "@/lib/photoCrop/paper";
import { walkInCropDecision, walkInExact } from "@/lib/walkIn/photoCropFiles";
import type { UploadJob } from "@/lib/walkIn/uploadQueue";

interface FileEntry {
  section: PrintKind;
  id: string;
  file: File;
  /** Settings of this file («Разные параметры»); absent = the shared ones. */
  own?: PrintSettings;
  pageCount?: number;
  previewUrl?: string;
  /** The same, small: the list. */
  thumbUrl?: string;
  linkUrl?: string;
  /** A PDF that asks for a password: its pages are no reason for a price. */
  locked?: boolean;
  /** Empty or damaged: cannot be sent. */
  broken?: boolean;
  /** The file ends too early, though all of the picture may be there. */
  maybeCut?: boolean;
  /** A picture: being opened, its pixels, or null when the browser cannot open it. */
  px?: PhotoPx | "reading" | null;
  /** What is printed of it (`PhotoCropStep`). */
  crop?: PhotoDecision;
}

/** «crop»: pictures on documents' paper, on the way to the phone; «cropPhotos»: photos, by the button, and back. */
type Step = 1 | "crop" | "cropPhotos" | 2 | 3;

const newFileId = (): string => Math.random().toString(36).slice(2, 10);

/** File pickers stay in the Tab order; what is seen of them is the label around. */
const PICKER = "relative cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-gold";
/** Names in a message: the first ones. */
const someNames = (files: readonly { file: File }[], more: (n: number) => string): string =>
  files.slice(0, 5).map((f) => f.file.name).join(", ") + (files.length > 5 ? ` ${more(files.length - 5)}` : "");

/** Rows off the screen are not laid out: a list of 300 photos scrolls like one of ten. */
const ROW_OFF_SCREEN = "[content-visibility:auto] [contain-intrinsic-size:auto_60px]";

/**
 * What has to be in storage for a file of the form, null for a link. The key
 * says what the sent bytes are made from, so finish, copies, colour and sides
 * are no part of it.
 */
function uploadJob(f: FileEntry & { paperType: string; polaroid?: boolean }, hold = false): UploadJob | null {
  if (f.linkUrl) return null;
  const { file } = f;
  const job = (made: string, prepare?: () => Promise<File>): UploadJob => ({ key: `${pickedFileId(file)}|${made}`, name: file.name, file, hold, ...(prepare ? { prepare } : {}) });
  const decision = walkInCropDecision(f);
  if (decision) {
    // A framed photo that cannot be made is never replaced by the photo's own file.
    return job(`crop:${choiceKey(decision.paperType, decision.choice)}`, () => makeReadyPhoto(file, decision.paperType, decision.choice).then((made) => made.file));
  }
  if (walkInExact(f)) {
    // Nothing was asked about it: if its file cannot be made without a loss, the picture goes as it is.
    return job(exactKey(f.paperType), () =>
      makeExactPhoto(file, f.paperType).then(
        (made) => made?.file ?? file,
        () => file,
      ),
    );
  }
  return job("own");
}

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
const FileFacts = memo(function FileFacts({ entry, onRemove, label, price, lowRes }: { entry: FileEntry; onRemove: (id: string) => void; label: string; price: string | null; lowRes: string | null }) {
  const { t } = useLanguageStore();
  const w = t.walkInPrint;
  // What is wrong with it, the worst first.
  const note: string | null = entry.broken ? w.broken : entry.locked ? w.locked : entry.maybeCut ? w.maybeCut : entry.px === null ? (entry.section === "photo" ? t.photoCrop.notOpened : w.docNotShown) : lowRes;
  return (
    <>
      {entry.linkUrl ? (
        <div className="w-10 h-10 rounded-md bg-blue-50 flex items-center justify-center flex-shrink-0">
          <Link2 className="w-5 h-5 text-blue-500" />
        </div>
      ) : (entry.thumbUrl ?? entry.previewUrl) ? (
        <img
          src={entry.thumbUrl ?? entry.previewUrl}
          alt=""
          decoding="async"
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
            {note && (
              <p className={`text-xs leading-snug ${entry.broken ? "font-medium text-red-700" : "text-amber-700"}`} data-testid="upload-file-note">
                {note}
              </p>
            )}
          </>
        )}
        <p className="text-xs leading-snug text-gray-600" data-testid="upload-file-price">
          {label}
          {price && !entry.broken && (
            <>
              {" · "}
              <span className="font-semibold text-gray-900">{price}</span>
            </>
          )}
        </p>
      </div>
      <button
        type="button"
        onClick={() => onRemove(entry.id)}
        aria-label={w.remove(entry.linkUrl ?? entry.file.name)}
        className="p-1 rounded text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors flex-shrink-0"
      >
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </>
  );
});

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
            {` · ${g.label} · ${t.walkInPrint.copies(g.copies, g.names.length)}`}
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
  const [submitError, setSubmitError] = useState<"rateLimited" | "failed" | Exclude<OrderSendFailure, "rejected"> | null>(null);
  /** The files go up from the moment the first step is left. */
  const uploads = useUploadQueue();
  /** A second press before the button is off. */
  const sending = useRef(false);
  /** «Next» was pressed while pictures were still being opened. */
  const [triedNext, setTriedNext] = useState(false);
  /** «Next» was pressed while a size was missing. */
  const [sizeAsked, setSizeAsked] = useState(false);
  const phoneRef = useRef<HTMLInputElement>(null);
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

  const addFiles = useCallback(async (newFiles: readonly File[]) => {
    // Documents are opened one by one: many at once can run a phone out of memory.
    const entries: FileEntry[] = [];
    for (const picked of newFiles) {
      const name: string = uploadName(picked);
      const file: File = name === picked.name ? picked : new File([picked], name, { type: picked.type, lastModified: picked.lastModified });
      let pageCount: number | undefined;
      let locked = false;
      if (/\.tiff?$/i.test(name)) pageCount = (await tiffPageCount(fileReader(file)).catch(() => null)) ?? undefined;
      else if (/\.pdf$/i.test(name)) {
        try {
          const { PDFDocument } = await import("pdf-lib");
          const buf = await file.arrayBuffer();
          const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
          pageCount = doc.getPageCount();
        } catch { /* non-countable PDF */ }
        locked = await file.arrayBuffer().then(pdfNeedsPassword, () => false);
        if (locked) pageCount = undefined;
      }
      // Pictures are opened below, one by one too.
      const photo = isPicture(name);
      const previewUrl = photo ? undefined : await generatePreview(file);
      entries.push({
        id: newFileId(),
        file,
        section: section === "photo" && canBePhoto({ file, section }) ? ("photo" as const) : ("doc" as const),
        pageCount,
        previewUrl,
        ...(locked ? { locked } : {}),
        ...(file.size === 0 && !photo ? { broken: true } : {}),
        ...(photo ? { px: "reading" as const } : {}),
      });
    }
    setNotPictures(section === "photo" ? entries.filter((e) => e.section === "doc").length : 0);
    setFiles((prev) => [...prev, ...entries]);
    for (const e of entries) {
      if (e.px !== "reading") continue;
      void readPhoto(e.file).then(async (facts) => {
        const missing = facts ? await missingPart(e.file) : null;
        const broken: boolean = facts ? missing === "cut" : await isBrokenPicture(e.file);
        setFiles((prev) => prev.map((f) => (f.id === e.id ? { ...f, px: facts?.px ?? null, previewUrl: facts?.preview, thumbUrl: facts?.thumb, ...(broken ? { broken } : {}), ...(missing === "maybe" ? { maybeCut: true } : {}) } : f)));
      });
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

  const removeFile = useCallback((id: string) => {
    setFiles((prev) => {
      const entry = prev.find((f) => f.id === id);
      if (entry?.previewUrl?.startsWith("blob:")) {
        URL.revokeObjectURL(entry.previewUrl);
      }
      return prev.filter((f) => f.id !== id);
    });
  }, []);

  /** Settings of one file: its own from now on. */
  const updateOwn = (index: number, change: (s: PrintSettings) => PrintSettings) => {
    setFiles((prev) => prev.map((f, i) => (i === index ? { ...f, own: change(settingsOf(f, shared, "perFile")) } : f)));
  };

  const onPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked: File[] = Array.from(e.target.files ?? []);
    // Left as it is, the browser says nothing when the same file is chosen again.
    e.target.value = "";
    void addFiles(picked);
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
    void addFiles(Array.from(e.dataTransfer.files));
  };

  const pictures = files.filter((f) => f.px !== undefined);
  const reading: boolean = pictures.some((f) => f.px === "reading");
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
  // The files of a cabinet are a position each.
  const maxFiles: number = showPrices ? WALK_IN_MAX_FILES : WALK_IN_MAX_LINES;
  const overLimit: number = files.length - maxFiles;
  const overLines: number = showPrices ? walkInLines(resolved).length - WALK_IN_MAX_LINES : 0;
  const tooMany: string | null = overLimit > 0 ? t.walkInPrint.tooMany(maxFiles, overLimit) : overLines > 0 ? t.walkInPrint.tooManyLines(WALK_IN_MAX_LINES, overLines) : null;
  const broken = files.filter((f) => f.broken);
  const locked = files.filter((f) => f.locked);
  const lowRes: number = resolved.filter((f) => !f.broken && photoLowDpi(f) !== null).length;
  const badSize = resolved.find(hasBadSize);
  /** Why the first step cannot be left. */
  const blocked: string | null = broken.length ? t.walkInPrint.brokenFiles(broken.length, someNames(broken, t.walkInPrint.uploading.more)) : tooMany;
  const paperWords = (paperType: string): string => (paperType === "other" ? t.walkInPrint.noSize : paperLabel(paperType));
  const lowResText = (f: (typeof resolved)[number]): string | null => {
    const dpi = photoLowDpi(f);
    if (dpi === null) return null;
    const size = f.print?.kind === "photo" && f.print.size ? shopPhotoSize(f.print.size) : null;
    return t.walkInPrint.lowRes(size ? photoSizeText(size) : paperLabel(f.paperType), dpi);
  };
  /** «Фото 10×15 · Глянцевая», «Документ A4 · чёрно-белая печать · С двух». */
  const printLabel = (f: WalkInPrintFile): string => {
    const w = t.walkInPrint;
    const print = f.print!;
    if (print.kind === "doc") {
      return [`${w.doc} ${paperWords(f.paperType!)}`, f.color === "color" ? t.upload.summaryColor : t.upload.summaryBw, print.sides === "two" ? w.twoSidedLong : null].filter(Boolean).join(" · ");
    }
    const size = print.size ? shopPhotoSize(print.size) : null;
    return [`${w.photo} ${size ? photoSizeText(size) : paperWords(f.paperType!)}`, print.finish === "matte" ? w.matte : w.glossy].join(" · ");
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

  // Nothing goes up while sizes are being picked, nor a picture whose frame is being asked about.
  useEffect(() => {
    const picking: boolean = step === 1 || step === "cropPhotos";
    const asked = new Set(step === "crop" ? docsToCrop.map((f) => f.id) : []);
    uploads.want(orderResult ? [] : resolved.flatMap((f) => uploadJob(f, picking || asked.has(f.id)) ?? []));
  });
  const photosOnly: boolean = resolved.every((f) => f.print?.kind === "photo");

  const goToStep2 = () => {
    if (files.length === 0 || blocked) return;
    setTriedNext(reading);
    if (reading) return;
    setSizeAsked(!!badSize);
    if (badSize) {
      openSection(badSize.print!.kind);
      // The fields are marked by then.
      setTimeout(() => document.querySelector('[data-testid="upload-size-hint"][role="alert"]')?.scrollIntoView({ block: "center" }));
      return;
    }
    setStep(docsToCrop.some((f) => !f.decision.confirmed) ? "crop" : 2);
  };

  const goToStep3 = () => {
    // A cabinet session's phone is locked and replaced server-side by the session one.
    if (cabinetSession.status === "authenticated" ? phone.length < 8 : !isValidOrderPhone(phone)) {
      setPhoneError(true);
      phoneRef.current?.focus();
      return;
    }
    setPhoneError(false);
    setStep(3);
  };

  const handleSubmit = async () => {
    if (!gdprAccepted || files.length === 0 || blocked || badSize) return;
    if (docsToCrop.some((f) => !f.decision.confirmed)) {
      setStep("crop");
      return;
    }
    if (sending.current) return;
    sending.current = true;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const submitId = submitIds.for({
        phone,
        notes: notes.trim(),
        files: resolved.map((f) => {
          const d = walkInCropDecision(f);
          return { file: f.linkUrl ?? f.file, copies: f.copies, color: f.color, paperType: f.paperType, print: f.print, ...(d ? { crop: choiceKey(d.paperType, d.choice) } : {}) };
        }),
      });

      // What is still on its way is waited for; what did not load is named by `WalkInUploadStatus`.
      const jobs = resolved.map((f) => uploadJob(f));
      uploads.want(jobs.flatMap((j) => j ?? []));
      uploads.retry();
      await uploads.settled();
      const fileData = resolved.flatMap((f, i) => {
        const job = jobs[i];
        const stored = job ? uploads.result(job.key) : { fileName: f.linkUrl!, fileUrl: f.linkUrl! };
        return stored ? [{ ...stored, copies: f.copies, color: f.color, paperType: f.paperType, print: f.print, ...(job ? { pageCount: f.pageCount } : {}) }] : [];
      });
      if (fileData.length < resolved.length) return;

      // Anti-bot check (no-op unless TURNSTILE_PROTECT_UPLOADER=1).
      await ensureTurnstilePass();
      const order = await sendOrder<{ id: string; orderNumber: number; publicToken: string; price?: number | null }>("/api/orders", {
        submitId,
        phone,
        notes: notes.trim() || undefined,
        files: fileData,
        consent: orderConsentPayload(),
      }, ORDER_ANSWER_MS);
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
      const sent = orderSendFailure(err);
      setSubmitError(
        sent && sent !== "rejected" ? sent : err instanceof OrderSendError && err.status === 429 ? "rateLimited" : "failed",
      );
    } finally {
      sending.current = false;
      setSubmitting(false);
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
      <LeaveWarning queue={uploads} sending={submitting} />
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
                <label className={`${PICKER} rounded`}>
                  <span className="text-gold hover:underline font-medium">
                    {section === "photo" ? t.walkInPrint.addPhotos : t.walkInPrint.addFiles}
                  </span>
                  <input
                    type="file"
                    accept={section === "photo" ? "image/*,.heic,.heif" : undefined}
                    multiple
                    className="sr-only"
                    data-testid="upload-file-input"
                    onChange={onPicked}
                  />
                </label>
              </div>
              {/* Mobile: compact tap area */}
              <label className={`${PICKER} flex items-center justify-center gap-2 rounded-xl px-4 py-3 sm:hidden`}>
                <Upload className="w-5 h-5 text-gray-400" />
                <span className="text-sm font-medium text-gray-600">{section === "photo" ? t.walkInPrint.addPhotos : t.walkInPrint.addFiles}</span>
                <input
                  type="file"
                  accept={section === "photo" ? "image/*,.heic,.heif" : undefined}
                  multiple
                  className="sr-only"
                  data-testid="upload-file-input-mobile"
                  onChange={onPicked}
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
                  {t.walkInPrint.addLink}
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
                  <label className={`${PICKER} flex items-center gap-1.5 rounded text-sm font-medium text-gold hover:text-gold-text`}>
                    <Plus className="w-4 h-4" /> {t.upload.addMore}
                    <input
                      type="file"
                      accept={section === "photo" ? "image/*,.heic,.heif" : undefined}
                      multiple
                      className="sr-only"
                      onChange={onPicked}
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
                        sizeAsked={sizeAsked}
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
                          sizeAsked={sizeAsked}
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

                {section === "photo" && lowRes > 0 && (
                  <p role="status" className="text-sm leading-snug text-amber-700" data-testid="upload-low-res">
                    {t.walkInPrint.lowResCount(lowRes)}
                  </p>
                )}

                {/* The files: after the shared settings, so with hundreds of them the settings are still seen at once */}
                {settingsMode === "same" && (
                  <div className="border border-gray-200 rounded-xl divide-y divide-gray-100" data-testid="upload-file-list">
                    {shown.map(({ f, entry, index }) => (
                      <div key={entry.id} className={`flex items-center gap-3 px-3 py-2 ${ROW_OFF_SCREEN}`}>
                        <FileFacts entry={entry} onRemove={removeFile} label={printLabel(f)} price={priceText(index)} lowRes={lowResText(f)} />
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
                        <div key={entry.id} className="space-y-3 rounded-xl border border-gray-200 p-3 [content-visibility:auto] [contain-intrinsic-size:auto_320px] sm:p-4" data-testid="upload-file-settings">
                          <div className="flex items-center gap-3">
                            <FileFacts entry={entry} onRemove={removeFile} label={printLabel(f)} price={priceText(index)} lowRes={lowResText(f)} />
                          </div>
                          {isPhoto ? (
                            <PhotoFields
                              value={own.photo}
                              copies={own.photoCopies}
                              onChange={(photo) => updateOwn(index, (s) => ({ ...s, photo }))}
                              onCopies={(photoCopies) => updateOwn(index, (s) => ({ ...s, photoCopies }))}
                              showPrices={showPrices}
                              sizeAsked={sizeAsked}
                            />
                          ) : (
                            <DocFields
                              value={own.doc}
                              shownColor={f.color}
                              copies={own.docCopies}
                              onChange={(doc) => updateOwn(index, (s) => ({ ...s, doc }))}
                              onCopies={(docCopies) => updateOwn(index, (s) => ({ ...s, docCopies }))}
                              showPrices={showPrices}
                              sizeAsked={sizeAsked}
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

            {locked.length > 0 && (
              <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-snug text-amber-900 [overflow-wrap:anywhere]" data-testid="upload-locked">
                {t.walkInPrint.lockedFiles(someNames(locked, t.walkInPrint.uploading.more))}
              </p>
            )}

            {triedNext && reading && (
              <p role="status" className="text-sm text-gray-600">
                {t.photoCrop.reading}
                {pictures.length > 10 && ` ${t.photoCrop.staff.opening(pictures.filter((f) => f.px !== "reading").length, pictures.length)}`}
              </p>
            )}

            <div className={files.length > 0 ? "sticky bottom-0 z-10 -mx-5 space-y-2 border-t border-gray-100 bg-white px-5 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:-mx-8 sm:px-8" : ""}>
              {blocked ? (
                <p role="alert" className="text-sm text-red-700 [overflow-wrap:anywhere]" data-testid={broken.length ? "upload-broken" : "upload-too-many"}>
                  {blocked}
                </p>
              ) : sizeAsked && badSize ? (
                <p role="alert" className="text-sm text-red-700" data-testid="upload-size-missing">
                  {t.walkInPrint.sizeMissing(badSize.print!.kind === "photo")}
                </p>
              ) : (
                files.length > 0 && showPrices && <PriceTotal price={price} />
              )}
              <Button
                onClick={goToStep2}
                className="w-full"
                size="lg"
                disabled={files.length === 0 || blocked !== null}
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
              <label htmlFor="upload-phone" className="block text-sm font-medium mb-1.5">{t.upload.phoneLabel}</label>
              <Input
                id="upload-phone"
                ref={phoneRef}
                autoComplete="tel"
                aria-invalid={phoneError || undefined}
                aria-describedby={phoneError ? "upload-phone-error" : undefined}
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
                <p id="upload-phone-error" role="alert" className="text-sm text-red-600 mt-1">{t.upload.phoneError}</p>
              )}
            </div>

            <div>
              <label htmlFor="upload-notes" className="block text-sm font-medium mb-1.5">
                <FileText className="w-4 h-4 inline-block mr-1 -mt-0.5" />
                {t.upload.notesLabel}
              </label>
              <textarea
                id="upload-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.upload.notesPlaceholder}
                maxLength={500}
                rows={3}
                className="flex w-full rounded-md border border-gray-200 bg-transparent px-3 py-2 text-base shadow-sm placeholder:text-gray-500 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-gray-950 disabled:cursor-not-allowed disabled:opacity-50 resize-none"
              />
              <p className="text-xs text-gray-400 mt-1 text-right">{notes.length}/500</p>
            </div>

            <WalkInUploadStatus queue={uploads} photosOnly={photosOnly} />

            <div className="flex gap-3">
              <Button variant="outline" onClick={() => setStep(docsToCrop.length ? "crop" : 1)} className="min-w-0 flex-1 px-3" size="lg">
                <ChevronLeft className="w-4 h-4" /> {t.upload.back}
              </Button>
              <Button onClick={goToStep3} className="min-w-0 flex-1 px-3" size="lg" data-testid="upload-step2-next">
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
              {t.walkInPrint.check({ photos: resolved.length > docs.length, docs: docs.length > 0, crop: photosToCrop.length > 0 })} {t.walkInPrint.kept}
            </p>

            <OrderSummary
              groups={uploadSummary(resolved.map((f, i) => ({ name: f.fileName, label: printLabel(f), copies: f.copies, total: price.items[i]! })))}
              price={showPrices ? price : null}
            />

            <OrderConsentCheckbox checked={gdprAccepted} onChange={setGdprAccepted} />

            <WalkInUploadStatus queue={uploads} photosOnly={photosOnly} />

            {submitError && !submitting && (
              <p
                role="alert"
                className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg p-3"
                data-testid="upload-submit-error"
              >
                {submitError === "rateLimited"
                  ? t.upload.errorRateLimited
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
                {submitting ? t.common.submitting : t.walkInPrint.send}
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
