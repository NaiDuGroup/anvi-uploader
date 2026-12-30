"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { printLineImage, printLineTitle, printOptionsText } from "@/lib/shop/printLine";
import { newLineId, type CartLine } from "@/lib/storefront/cart";
import { dispatchCart, useCart, useHydrated } from "@/lib/storefront/cartStore";
import { readPhoto } from "@/lib/photoCrop/browser";
import type { PhotoDecision } from "@/lib/photoCrop/decision";
import { fetchOriginal, keepOriginal, originalOf } from "@/lib/storefront/photoOriginals";
import { cropDpi, cropPaper, cropPaperType, cropProblem, cropState, entryDecision, needsOriginal, originalRef, uploadsOwn, wantsReady, type ReadyRef } from "@/lib/storefront/photoCropEntry";
import { formatPrice } from "@/lib/storefront/format";
import type { ShopT } from "@/lib/storefront/i18n";
import {
  formatFileSize,
  isBigPrintFile,
  printDocThumbUrl,
  printFileKind,
  PRINT_ACCEPT,
  readPdfInfo,
  type PrintFileKind,
} from "@/lib/storefront/printFiles";
import {
  docUnitPrice,
  isMagnetSize,
  magnetUnitPrice,
  photoCard,
  photoDpi,
  photoLowRes,
  photoSizeText,
  shopPhotoSize,
  shopPrintPrice,
  SHOP_DOC_FORMATS,
  SHOP_PHOTO_DEFAULT_FINISH,
  defaultPhotoFinish,
  SHOP_PHOTO_DEFAULT_SIZE,
  SHOP_PHOTO_FINISHES,
  SHOP_PHOTO_SIZES,
  SHOP_PRINT_MAX_COPIES,
  SHOP_PRINT_MAX_FILES,
  SHOP_PRINT_SLUG,
  type PhotoCard,
  type PolaroidCard,
  type ShopDocItem,
  type ShopPhotoItem,
  type ShopPrintMode,
  type ShopPrintQuote,
} from "@/lib/storefront/printPrices";
import { SHOP_LOW_DPI } from "@/lib/storefront/dtfPrint";
import {
  CROP_NOTE_PCT,
  DOC_IMAGE_LOW_DPI,
  docFit,
  docImageDpi,
  pageMmText,
  photoCrop,
  type PhotoCrop,
} from "@/lib/storefront/printFit";
import { clampPrintPagesInput, patchPhotoChoice, printProblem, type PhotoChoice, type PhotoChoicePatch } from "@/lib/storefront/printForm";
import { leadTimeText, lineLeadTime, SHOP_BASE_LEAD_TIME, SHOP_MAGNET_LEAD_TIME, type ShopLeadTime } from "@/lib/storefront/leadTime";
import { PRINT_ORIGIN } from "@/lib/storefront/shopHost";
import type { ShopFileRef } from "@/lib/storefront/types";
import { ShopUploadError, uploadArtwork } from "@/lib/storefront/upload";
import { AddedToast } from "./AddedToast";
import { PhotoCropDialog, type ExactPhoto, type ShopCropPhoto } from "./PhotoCropDialog";
import { PhotoCropRow } from "./PhotoCropRow";
import { QtyStepper, StickyCtaLabel } from "./ProductBits";
import { UploadIcon } from "./ShopIcons";
import { useShopLang } from "./ShopLangProvider";
import { ShopSelect } from "./ShopSelect";

/** Uploads running at once. */
const UPLOAD_CONCURRENCY = 3;

type DocOptions = Omit<ShopDocItem, "pages">;

const DOC_DEFAULTS: DocOptions = { format: "A4", color: "bw", sides: "one", copies: 1 };
const PHOTO_DEFAULTS: PhotoChoice = { photo: { size: SHOP_PHOTO_DEFAULT_SIZE, finish: SHOP_PHOTO_DEFAULT_FINISH, copies: 1 } };
const MAGNET_DEFAULTS: PhotoChoice = patchPhotoChoice(PHOTO_DEFAULTS, { magnet: true });

/** A file of the list; as a `PhotoChoice` it holds its photo options (`photo`, `resizedFrom`). */
interface Entry extends PhotoChoice {
  id: string;
  name: string;
  sizeBytes: number;
  kind: PrintFileKind;
  status: "queued" | "uploading" | "done" | "error";
  pct: number;
  error?: string;
  /** The picked file, kept for a retry (gone after a reload / in edit mode). */
  file?: File;
  ref?: ShopFileRef;
  /** Document pages: null = unknown (the customer types them). */
  pages: number | null;
  pagesState: "counting" | "auto" | "manual";
  px: { width: number; height: number } | null;
  /** The browser could not open the picture (HEIC outside Safari, TIFF): nothing is checked, and the page says so. */
  pxFailed?: boolean;
  /** PDF page size, mm. */
  pageMm?: { width: number; height: number };
  pagesMixed?: boolean;
  thumb?: string;
  /** Photos: what is printed (`photoCropEntry.ts`). */
  preview?: string;
  crop?: PhotoDecision;
  ready?: ReadyRef;
  storedSize?: string;
  missing?: boolean;
  exactFailed?: string;
  doc: DocOptions;
}

type Lists = Record<ShopPrintMode, Entry[]>;

function entryId(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** The line's quote from the list; null while a document has no page count. */
function buildQuote(mode: ShopPrintMode, entries: readonly Entry[]): ShopPrintQuote | null {
  if (entries.length === 0) return null;
  if (mode === "doc") {
    if (entries.some((e) => e.pages == null)) return null;
    return { kind: "print", mode: "doc", items: entries.map((e) => ({ ...e.doc, pages: e.pages! })) };
  }
  return { kind: "print", mode: "photo", items: entries.map((e) => ({ ...e.photo })) };
}

function initialLists(editLine: CartLine | null, start: ShopPrintMode): { mode: ShopPrintMode; lists: Lists } {
  const lists: Lists = { doc: [], photo: [] };
  const q = editLine?.quote.kind === "print" ? editLine.quote : null;
  if (!q || !editLine) return { mode: start, lists };
  lists[q.mode] = q.items.map((item, i): Entry => {
    const ref = editLine.files[i];
    const px = ref?.pixelWidth && ref.pixelHeight ? { width: ref.pixelWidth, height: ref.pixelHeight } : null;
    // A photo of this visit: its picture is still here, so the size and the frame can be changed.
    const kept = q.mode === "photo" && ref ? originalOf(ref.fileKey) : null;
    const name: string = kept?.file.name ?? ref?.original?.fileName ?? ref?.fileName ?? `#${i + 1}`;
    const kind: PrintFileKind = q.mode === "photo" ? "image" : (printFileKind({ name }, "doc") ?? "pdf");
    return {
      id: entryId(),
      name,
      sizeBytes: kept?.file.size ?? ref?.original?.sizeBytes ?? ref?.sizeBytes ?? 0,
      kind,
      status: ref ? "done" : "error",
      pct: 100,
      ...(ref ? { ref } : {}),
      pages: q.mode === "doc" ? (item as ShopDocItem).pages : 1,
      // Pages read from the PDF (or an image) stay read-only; only typed counts are editable again.
      pagesState: kind === "image" || ref?.pagesCounted ? "auto" : "manual",
      px: kept ? kept.px : px,
      ...(ref?.pageMm ? { pageMm: ref.pageMm } : {}),
      ...(ref?.pagesMixed ? { pagesMixed: true } : {}),
      ...(ref?.thumb ? { thumb: ref.thumb } : {}),
      doc: q.mode === "doc" ? { ...DOC_DEFAULTS, ...(item as ShopDocItem) } : DOC_DEFAULTS,
      photo: q.mode === "photo" ? { ...(item as ShopPhotoItem) } : PHOTO_DEFAULTS.photo,
      ...(q.mode === "photo" ? { storedSize: (item as ShopPhotoItem).size } : {}),
      ...(kept
        ? {
            ...(kept.ref ? { ref: kept.ref } : { status: "queued", pct: 0, ref: undefined }),
            file: kept.file,
            pxFailed: !kept.px,
            thumb: kept.thumb,
            preview: kept.preview,
            crop: kept.decision,
            ready: kept.ready,
          }
        : {}),
    };
  });
  return { mode: q.mode, lists };
}

/**
 * «Printare foto și documente» (`/printare`): upload documents or photos,
 * options per file or for all, the page count read from PDFs, a resolution
 * warning per photo and the live price (`printPrices.ts` — the server
 * re-prices from the same list). With `editId` it edits that cart line.
 * `magnets` = the photo magnets page (`/magneti-foto`): photos only, the
 * magnet already chosen.
 */
export function PrintView({ editId = null, magnets = false }: { editId?: string | null; magnets?: boolean }) {
  const lines = useCart();
  const hydrated = useHydrated();
  const editLine: CartLine | null =
    editId && hydrated ? (lines.find((l) => l.id === editId && l.quote.kind === "print") ?? null) : null;
  return <PrintEditor key={editLine?.id ?? "new"} editLine={editLine} magnets={magnets && !editLine} />;
}

function PrintEditor({ editLine, magnets }: { editLine: CartLine | null; magnets: boolean }) {
  const { t, lang, href, paymentLive, payOnDelivery } = useShopLang();
  const router = useRouter();
  const init = useMemo(() => initialLists(editLine, magnets ? "photo" : "doc"), [editLine, magnets]);
  const [mode, setMode] = useState<ShopPrintMode>(init.mode);
  const [lists, setLists] = useState<Lists>(init.lists);
  const [docAll, setDocAll] = useState<DocOptions>(DOC_DEFAULTS);
  const [photoAll, setPhotoAll] = useState<PhotoChoice>(magnets ? MAGNET_DEFAULTS : PHOTO_DEFAULTS);
  const [notice, setNotice] = useState<string | null>(null);
  /** PDFs dropped on the photo tab: offered a one-click move to Documents. */
  const [pdfsForDocs, setPdfsForDocs] = useState<File[]>([]);
  /** «Adaugă în coș» was pressed with a problem: the message shows while the problem lasts (it clears itself). */
  const [tried, setTried] = useState(false);
  const [added, setAdded] = useState(false);
  /** The crop dialog: opened by the cart button, or from one photo's row (`id`). */
  const [cropping, setCropping] = useState<{ id: string | null } | null>(null);
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const running = useRef(0);
  // Latest lists for the upload queue (callbacks outlive renders).
  const listsRef = useRef<Lists>(lists);
  const pumpRef = useRef<() => void>(() => undefined);
  const fetching = useRef(new Set<string>());
  /** Entries being uploaded: the lists of an older render still call them queued. */
  const sending = useRef(new Set<string>());
  useEffect(() => {
    listsRef.current = lists;
    // A photo's own file is uploaded only once it is known that nothing has to be chosen on it.
    pumpRef.current();
    for (const e of lists.photo) {
      if (!needsOriginal(e) || fetching.current.has(e.id)) continue;
      fetching.current.add(e.id);
      const ref = originalRef(e)!;
      void fetchOriginal(ref)
        .then(async (file) => (file ? { file, ref, ...((await readPhoto(file)) ?? { px: null, pxFailed: true }) } : { missing: true }))
        .then((p) => setLists((s) => ({ ...s, photo: s.photo.map((x) => (x.id === e.id && !x.file ? { ...x, ...p } : x)) })));
    }
  }, [lists]);

  const entries: Entry[] = lists[mode];
  const patch = (m: ShopPrintMode, id: string, p: Partial<Entry>) =>
    setLists((s) => ({ ...s, [m]: s[m].map((e) => (e.id === id ? { ...e, ...p } : e)) }));
  const remove = (m: ShopPrintMode, id: string) => setLists((s) => ({ ...s, [m]: s[m].filter((e) => e.id !== id) }));

  /** Starts queued uploads up to the concurrency limit. */
  const pump = () => {
    for (const m of ["doc", "photo"] as const) {
      for (const e of listsRef.current[m]) {
        if (running.current >= UPLOAD_CONCURRENCY) return;
        if (e.status !== "queued" || !e.file || sending.current.has(e.id) || (m === "photo" && !uploadsOwn(e))) continue;
        running.current++;
        sending.current.add(e.id);
        const file = e.file;
        // Mark it now so the next pass does not start it again.
        listsRef.current = { ...listsRef.current, [m]: listsRef.current[m].map((x) => (x.id === e.id ? { ...x, status: "uploading" } : x)) };
        patch(m, e.id, { status: "uploading", pct: 0 });
        uploadArtwork(file, (pct) => patch(m, e.id, { pct }))
          .then((ref) => patch(m, e.id, { status: "done", pct: 100, ref }))
          .catch((err: unknown) =>
            patch(m, e.id, {
              status: "error",
              error: err instanceof ShopUploadError && err.code === "too_big" ? t("uploadTooBig") : t("uploadFailed"),
            }),
          )
          .finally(() => {
            running.current--;
            sending.current.delete(e.id);
            pump();
          });
      }
    }
  };

  useEffect(() => {
    pumpRef.current = pump;
  });

  const addFiles = (picked: FileList | readonly File[] | null, m: ShopPrintMode = mode) => {
    if (!picked?.length) return;
    const room: number = SHOP_PRINT_MAX_FILES - listsRef.current[m].length;
    const all: File[] = Array.from(picked);
    const unsupported: string[] = [];
    const pdfs: File[] = [];
    const fresh: Entry[] = [];
    for (const file of all) {
      const kind = printFileKind(file, m);
      if (!kind) {
        // A PDF on the photo tab belongs under Documents.
        if (m === "photo" && !magnets && printFileKind(file, "doc") === "pdf") pdfs.push(file);
        else unsupported.push(file.name);
        continue;
      }
      if (fresh.length >= room) continue;
      const bigPdf: boolean = kind === "pdf" && isBigPrintFile(file.size);
      fresh.push({
        id: entryId(),
        name: file.name,
        sizeBytes: file.size,
        kind,
        status: "queued",
        pct: 0,
        file,
        pages: kind === "image" ? 1 : null,
        pagesState: kind === "pdf" && !bigPdf ? "counting" : kind === "image" ? "auto" : "manual",
        px: null,
        doc: { ...docAll },
        ...photoAll,
      });
    }
    const skipped: number = all.length - unsupported.length - pdfs.length - fresh.length;
    setPdfsForDocs(pdfs);
    setNotice(
      [
        unsupported.length ? t("printUnsupported", { name: unsupported.slice(0, 3).join(", ") + (unsupported.length > 3 ? "…" : "") }) : null,
        skipped > 0 ? t("printTooMany", { n: SHOP_PRINT_MAX_FILES }) : null,
      ]
        .filter(Boolean)
        .join(" ") || null,
    );
    if (inputRef.current) inputRef.current.value = "";
    if (fresh.length === 0) return;
    listsRef.current = { ...listsRef.current, [m]: [...listsRef.current[m], ...fresh] };
    // Added to the latest list, not to `listsRef`: that one may lack what was set since the last render.
    setLists((s) => ({ ...s, [m]: [...s[m], ...fresh] }));
    // Facts read in the browser: PDF pages, photo pixels + thumbnail.
    for (const e of fresh) {
      const file = e.file!;
      if (e.pagesState === "counting") {
        void file
          .arrayBuffer()
          .then(readPdfInfo)
          .catch(() => null)
          .then((info) =>
            patch(
              m,
              e.id,
              info
                ? { pages: info.pages, pagesState: "auto", ...(info.pageMm ? { pageMm: info.pageMm, pagesMixed: info.mixed } : {}) }
                : { pagesState: "manual" },
            ),
          );
      }
      if (e.kind === "image") {
        void readPhoto(file).then((facts) => patch(m, e.id, facts ?? { pxFailed: true }));
      }
    }
    pump();
  };

  const retry = (id: string) => {
    const e = listsRef.current[mode].find((x) => x.id === id);
    if (!e?.file) return;
    patch(mode, id, { status: "queued", error: undefined, pct: 0 });
    listsRef.current = { ...listsRef.current, [mode]: listsRef.current[mode].map((x) => (x.id === id ? { ...x, status: "queued" } : x)) };
    pump();
  };

  const applyDocAll = (p: Partial<DocOptions>) => {
    setDocAll((d) => ({ ...d, ...p }));
    setLists((s) => ({ ...s, doc: s.doc.map((e) => ({ ...e, doc: { ...e.doc, ...p } })) }));
  };
  const applyPhotoAll = (p: PhotoChoicePatch) => {
    setPhotoAll((d) => patchPhotoChoice(d, p));
    setLists((s) => ({ ...s, photo: s.photo.map((e) => ({ ...e, ...patchPhotoChoice(e, p) })) }));
  };

  /** The picture again for a cart line whose file was made for another size. */
  const pickAgain = (id: string, file: File) => {
    patch("photo", id, { file, name: file.name, sizeBytes: file.size, status: "queued", pct: 0, error: undefined, ref: undefined, px: null, pxFailed: false, exactFailed: undefined, thumb: undefined, preview: undefined, crop: undefined, ready: undefined });
    void readPhoto(file).then((facts) => patch("photo", id, facts ?? { pxFailed: true }));
  };

  const quote: ShopPrintQuote | null = buildQuote(mode, entries);
  // Magnets take a day longer; an empty list promises what the next photo would be.
  const lead: ShopLeadTime = quote
    ? lineLeadTime(quote, null)
    : mode === "photo" && photoAll.photo.magnet
      ? SHOP_MAGNET_LEAD_TIME
      : SHOP_BASE_LEAD_TIME;
  const price = quote ? shopPrintPrice(quote) : null;
  // Per-file prices also while another document still has no page count.
  const itemPrice = (e: Entry): number | null => {
    const q = buildQuote(mode, [e]);
    return q ? (shopPrintPrice(q)?.total ?? null) : null;
  };
  // The picked files that go into the order, or are kept for another size; of a framed photo only the ready file is.
  const own: readonly Entry[] = mode === "photo" ? entries.filter(uploadsOwn) : entries;
  const uploading: boolean = own.some((e) => e.status === "queued" || e.status === "uploading");
  const failed: boolean = own.some((e) => e.status === "error");
  const noPages: boolean = mode === "doc" && entries.some((e) => e.pages == null);
  const problemKey = (mode === "photo" ? cropProblem(entries) : null) ?? printProblem({ count: entries.length, uploading, failed, noPages, priced: !!quote && !!price });
  // Shown after a press, while the problem lasts: typing the missing pages clears it.
  const hint: string | null = tried && problemKey ? t(problemKey) : null;

  const cropPhotos: ShopCropPhoto[] = mode === "photo" && cropping ? entries.flatMap(toCropPhoto) : [];
  const cropExact: ExactPhoto[] = mode === "photo" && cropping && !cropping.id ? entries.flatMap(toExactPhoto) : [];

  const addToCart = () => {
    const toConfirm: boolean = mode === "photo" && entries.some((e) => ["ask", "prepare", "exact"].includes(cropState(e)));
    if (toConfirm && !cropProblem(entries)) {
      setCropping({ id: null });
      return;
    }
    if (toConfirm || problemKey || !quote || !price) {
      setTried(true);
      document.querySelector("[data-crop-again]")?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    // Client-only hints kept with the cart line (the checkout sends key, name and size only).
    const files: ShopFileRef[] = (mode === "photo" ? entries.map(orderedEntry) : entries).map((e) => ({
      ...e.ref!,
      ...(e.thumb ? { thumb: e.thumb } : {}),
      ...(e.px ? { pixelWidth: e.px.width, pixelHeight: e.px.height } : {}),
      ...(mode === "doc" && e.pages ? { pages: e.pages } : {}),
      ...(mode === "doc" && e.pagesState === "auto" ? { pagesCounted: true } : {}),
      ...(mode === "doc" && e.pageMm ? { pageMm: e.pageMm } : {}),
      ...(mode === "doc" && e.pagesMixed ? { pagesMixed: true } : {}),
      ...(mode === "photo" && photoLowRes(e.px, e.photo.size, e.photo) ? { lowRes: true } : {}),
    }));
    const docLabel: string = entries[0]!.kind === "word" ? "DOC" : entries[0]!.kind === "image" ? "IMG" : "PDF";
    const line: CartLine = {
      id: editLine?.id ?? newLineId(),
      slug: SHOP_PRINT_SLUG,
      title: printLineTitle(quote, t),
      optionsText: printOptionsText(quote, t),
      image: mode === "photo" ? (files[0]!.thumb ?? printLineImage(quote)) : printDocThumbUrl(docLabel),
      quote,
      files,
      lastTotal: price.total,
      // Runs in the click handler, not during render.
      // eslint-disable-next-line react-hooks/purity
      addedAt: editLine?.addedAt ?? Date.now(),
    };
    // Nothing stale after a successful add.
    setTried(false);
    setNotice(null);
    setPdfsForDocs([]);
    if (editLine) {
      dispatchCart({ type: "update", line });
      router.push(href("/shop/cos"));
      return;
    }
    if (!dispatchCart({ type: "add", line })) return;
    // A new set starts empty (the options for all stay).
    setLists((s) => ({ ...s, [mode]: [] }));
    setAdded(true);
    window.setTimeout(() => setAdded(false), 4000);
  };

  const addLabel: string = editLine ? t("updateInCart") : t("addToCart");
  const total: number | null = price?.total ?? null;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.25fr_1fr] lg:gap-12">
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1 className="m-0 text-[26px] leading-tight font-extrabold sm:text-4xl">{t(magnets ? "printMagnetTitle" : "photoTileTitle")}</h1>
          <p className="m-0 text-base leading-relaxed text-(--muted)">{t(magnets ? "printMagnetIntro" : "printIntro")}</p>
          {/* The walk-in uploader has no magnets. */}
          {magnets ? null : (
            <a href={PRINT_ORIGIN} className="self-start text-sm font-semibold underline">
              {t("printWalkIn")}
            </a>
          )}
          {editLine ? (
            <p role="status" className="m-0 rounded-xl bg-(--warn-soft) px-4 py-2.5 text-sm font-semibold text-(--warn)">
              {t("editingLine")}
            </p>
          ) : null}
        </div>

        {magnets ? null : (
          <div className="flex gap-2" role="tablist" aria-label={t("photoTileTitle")}>
            {(["doc", "photo"] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                disabled={!!editLine && editLine.quote.kind === "print" && editLine.quote.mode !== m}
                onClick={() => {
                  setMode(m);
                  setTried(false);
                  setNotice(null);
                  setPdfsForDocs([]);
                }}
                className={`min-h-11 flex-1 rounded-[10px] border-[1.5px] px-4 font-bold disabled:opacity-40 sm:flex-none ${
                  mode === m ? "border-(--ink) bg-(--ink) text-white" : "border-(--line2) bg-white"
                }`}
              >
                {m === "doc" ? t("printModeDoc") : t("printModePhoto")}
                {lists[m].length ? ` · ${lists[m].length}` : ""}
              </button>
            ))}
          </div>
        )}

        <section aria-label={t("printApplyAll")} className="flex flex-col gap-3 rounded-[14px] border-[1.5px] border-(--line2) p-4">
          <b className="text-[15px]">{t("printApplyAll")}</b>
          {mode === "doc" ? (
            <DocOptionFields value={docAll} onChange={applyDocAll} t={t} idPrefix="all" />
          ) : (
            <PhotoOptionFields value={photoAll} onChange={applyPhotoAll} t={t} idPrefix="all" />
          )}
        </section>

        <div
          className="flex flex-col items-center gap-3 rounded-[14px] border-[1.5px] border-dashed border-(--line2) bg-(--soft) p-5 text-center"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            addFiles(e.dataTransfer.files);
          }}
        >
          <span className="text-(--muted)">
            <UploadIcon size={28} />
          </span>
          <span className="text-sm leading-snug text-(--muted)">{mode === "doc" ? t("printDocDrop") : t("printPhotoDrop")}</span>
          {mode === "doc" ? <span className="text-xs text-(--muted2)">{t("printPagesChecked")}</span> : null}
          <label
            htmlFor={inputId}
            className="shop-btn-dark inline-flex min-h-11 cursor-pointer items-center rounded-[10px] bg-(--ink) px-5 font-bold text-white focus-within:outline-2 focus-within:outline-(--ink)"
          >
            {t("printAddFiles")}
            <input
              ref={inputRef}
              id={inputId}
              type="file"
              multiple
              accept={PRINT_ACCEPT[mode]}
              className="sr-only"
              onChange={(e) => addFiles(e.target.files)}
            />
          </label>
          <span className="text-xs text-(--muted2)">{t("printFilesLimit", { n: SHOP_PRINT_MAX_FILES })}</span>
          {notice ? (
            <span role="alert" className="text-sm text-(--warn)">
              {notice}
            </span>
          ) : null}
          {mode === "photo" && pdfsForDocs.length && !editLine ? (
            <span role="alert" className="flex flex-wrap items-center justify-center gap-x-2 text-sm text-(--warn)">
              {t("printPdfToDocs")}
              <button
                type="button"
                onClick={() => {
                  const pdfs = pdfsForDocs;
                  setPdfsForDocs([]);
                  setNotice(null);
                  setTried(false);
                  setMode("doc");
                  addFiles(pdfs, "doc");
                }}
                className="min-h-10 px-1 font-semibold text-(--ink) underline"
              >
                {t("printSwitchToDocs")}
              </button>
            </span>
          ) : null}
        </div>

        {entries.length ? (
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <b className="text-[15px]">{t("printFilesN", { n: entries.length })}</b>
              <button
                type="button"
                onClick={() => setLists((s) => ({ ...s, [mode]: [] }))}
                className="min-h-10 px-1 text-sm font-semibold text-(--muted) underline"
              >
                {t("printRemoveAll")}
              </button>
            </div>
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {entries.map((e) => (
                <FileRow
                  key={e.id}
                  mode={mode}
                  entry={e}
                  price={itemPrice(e)}
                  onPatch={(p) => patch(mode, e.id, p)}
                  onRemove={() => remove(mode, e.id)}
                  onRetry={() => retry(e.id)}
                  onCrop={() => setCropping({ id: e.id })}
                  onPickAgain={(file) => pickAgain(e.id, file)}
                />
              ))}
            </ul>
          </div>
        ) : (
          <p className="m-0 text-sm text-(--muted2)">{t("printEmpty")}</p>
        )}
      </div>

      <div className="flex flex-col gap-5 lg:sticky lg:top-4">
        <div className="flex flex-col gap-3.5 rounded-2xl bg-(--soft) p-5">
          <div className="flex min-h-[64px] flex-col justify-center gap-1" aria-live="polite">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-(--muted)">{t("total")}</span>
              <span className="text-[30px] font-extrabold sm:text-[34px]">{total != null ? formatPrice(total, lang) : "—"}</span>
            </div>
            {quote ? <span className="self-end text-right text-sm text-(--muted2)">{printOptionsText(quote, t)}</span> : null}
            {hint ? (
              <span role="alert" className="text-sm font-semibold text-(--err)">
                {hint}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={addToCart}
            className="shop-btn-dark hidden rounded-xl bg-(--ink) py-4 text-[17px] font-extrabold disabled:opacity-50 md:block"
          >
            {added ? `✓ ${t("addedToCart")}` : addLabel}
          </button>
          <p aria-live="polite" className={`m-0 text-sm font-semibold ${added ? "" : "sr-only"}`}>
            {added ? (
              <>
                ✓ {t("addedToCart")} — <Link href={href("/shop/cos")}>{t("goToCart")}</Link>
              </>
            ) : null}
          </p>
          <div className="flex flex-col gap-2 text-sm text-(--muted)">
            <span>{leadTimeText(lead, t, "product")}</span>
            <span>{t("deliveryLine")}</span>
            <span>{t(paymentLive ? "paymentLine" : payOnDelivery ? "paymentLineOnDelivery" : "paymentLineSoon")}</span>
          </div>
        </div>
        <PriceList mode={mode} magnetFirst={magnets} t={t} lang={lang} />
      </div>

      <AddedToast show={added} />
      {cropping && (cropPhotos.length || cropExact.length) ? (
        <PhotoCropDialog
          photos={cropPhotos}
          exact={cropExact}
          startWith={cropping.id}
          confirm={cropping.id ? "only" : editLine ? "save" : "add"}
          onChange={(changes) => setLists((s) => ({ ...s, photo: s.photo.map((e) => (changes.has(e.id) ? { ...e, crop: changes.get(e.id) } : e)) }))}
          // The size or the frame may have changed since these were started.
          onReady={(id, ready) => setLists((s) => ({ ...s, photo: s.photo.map((e) => (e.id === id && wantsReady(e, ready.key) ? { ...e, ready } : e)) }))}
          onExactFailed={(id, paperType) =>
            setLists((s) => ({ ...s, photo: s.photo.map((e) => (e.id === id && cropPaperType(e.photo.size) === paperType ? { ...e, exactFailed: paperType } : e)) }))
          }
          uploads={cropping.id ? [] : own}
          onRetryUpload={retry}
          onDone={() => {
            setCropping(null);
            if (!cropping.id) addToCart();
          }}
          onClose={() => setCropping(null)}
        />
      ) : null}

      {/* Phone: sticky add-to-cart bar */}
      <div className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-(--line) bg-white px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] md:hidden">
        <button
          type="button"
          onClick={addToCart}
          className="shop-btn-dark @container min-h-12 flex-1 rounded-xl bg-(--ink) px-3 py-1 text-base font-extrabold disabled:opacity-50"
        >
          <StickyCtaLabel
            label={added ? `✓ ${t("addedToCart")}` : editLine ? t("updateInCart") : t("addToCartShort")}
            price={!added && total != null ? formatPrice(total, lang) : null}
          />
        </button>
      </div>
    </div>
  );
}

/** The entry with the file that is ordered: the one made for its paper, if there is one. */
function orderedEntry(e: Entry): Entry {
  const ready = ["ready", "exact_ready"].includes(cropState(e)) ? e.ready : undefined;
  if (e.file) {
    const { file, px, preview, thumb, ref, crop } = e;
    keepOriginal((ready?.ref ?? ref!).fileKey, { file, px, preview, thumb, ref, decision: crop, ready: e.ready });
  }
  if (!ready) return e;
  const own = originalRef(e);
  const original = own ? { fileKey: own.fileKey, fileName: own.fileName, sizeBytes: own.sizeBytes } : undefined;
  return { ...e, ref: { ...ready.ref, printReady: true, ...(original ? { original } : {}) }, px: ready.px, thumb: ready.thumb || e.thumb };
}

function toExactPhoto(e: Entry): ExactPhoto[] {
  if (!e.file || !["exact", "exact_ready"].includes(cropState(e))) return [];
  return [{ id: e.id, file: e.file, paperType: cropPaperType(e.photo.size)!, thumb: e.thumb, ready: e.ready }];
}

function toCropPhoto(e: Entry): ShopCropPhoto[] {
  const paper = cropPaper(e.photo.size);
  const src = e.preview ?? e.thumb;
  if (!paper || !e.file || !e.px || !src || !["ask", "prepare", "ready"].includes(cropState(e))) return [];
  return [{ id: e.id, name: e.name, file: e.file, px: e.px, preview: src, paper, sizeText: photoSizeText(shopPhotoSize(e.photo.size)!), decision: entryDecision(e), ready: e.ready }];
}

const SELECT =
  "min-h-11 w-full rounded-[10px] border-[1.5px] border-(--line2) bg-white px-3 text-[15px] font-semibold";

function Field({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm">
      <label htmlFor={id} className="text-(--muted)">
        {label}
      </label>
      {children}
    </div>
  );
}

function DocOptionFields({
  value,
  onChange,
  t,
  idPrefix,
}: {
  value: DocOptions;
  onChange: (p: Partial<DocOptions>) => void;
  t: ShopT;
  idPrefix: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
      <Field id={`${idPrefix}-format`} label={t("printFormat")}>
        <ShopSelect<DocOptions["format"]>
          id={`${idPrefix}-format`}
          className={SELECT}
          value={value.format}
          onChange={(format) => onChange({ format })}
          options={SHOP_DOC_FORMATS.map((f) => ({ value: f, label: f }))}
        />
      </Field>
      <Field id={`${idPrefix}-color`} label={t("printColor")}>
        <ShopSelect<DocOptions["color"]>
          id={`${idPrefix}-color`}
          className={SELECT}
          value={value.color}
          onChange={(color) => onChange({ color })}
          options={[
            { value: "bw", label: t("printBw") },
            { value: "color", label: t("printColorOpt") },
          ]}
        />
      </Field>
      <Field id={`${idPrefix}-sides`} label={t("printSides")}>
        <ShopSelect<DocOptions["sides"]>
          id={`${idPrefix}-sides`}
          className={SELECT}
          value={value.sides}
          onChange={(sides) => onChange({ sides })}
          options={[
            { value: "one", label: t("printOneSided") },
            { value: "two", label: t("printDuplex") },
          ]}
        />
      </Field>
      <div className="flex min-w-0 flex-col gap-1 text-sm">
        <span className="text-(--muted)">{t("printCopies")}</span>
        <QtyStepper
          size="sm"
          value={value.copies}
          max={SHOP_PRINT_MAX_COPIES}
          label={t("printCopies")}
          onChange={(copies) => onChange({ copies })}
        />
      </div>
    </div>
  );
}

function PhotoOptionFields({
  value,
  onChange,
  t,
  idPrefix,
}: {
  value: PhotoChoice;
  onChange: (p: PhotoChoicePatch) => void;
  t: ShopT;
  idPrefix: string;
}) {
  const { photo, resizedFrom } = value;
  const magnet: boolean = photo.magnet === true;
  const sizeText = (id: string): string => {
    const s = shopPhotoSize(id);
    return s ? photoSizeText(s) : id;
  };
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <Field id={`${idPrefix}-kind`} label={t("printKind")}>
        <ShopSelect<"photo" | "magnet">
          id={`${idPrefix}-kind`}
          className={SELECT}
          value={magnet ? "magnet" : "photo"}
          onChange={(kind) => onChange({ magnet: kind === "magnet" })}
          options={[
            { value: "photo", label: t("printKindPhoto") },
            { value: "magnet", label: t("printKindMagnet") },
          ]}
        />
      </Field>
      <Field id={`${idPrefix}-size`} label={t("printPhotoSize")}>
        <ShopSelect<string>
          id={`${idPrefix}-size`}
          className={SELECT}
          value={photo.size}
          onChange={(size) => onChange({ size })}
          ariaDescribedBy={resizedFrom ? `${idPrefix}-resized` : undefined}
          options={SHOP_PHOTO_SIZES.map((s) => ({
            value: s.id,
            label: photoSizeText(s),
            ...(magnet && !isMagnetSize(s.id) ? { disabled: true, hint: t("printMagnetNoSize") } : {}),
          }))}
        />
      </Field>
      <Field id={`${idPrefix}-finish`} label={t("printFinish")}>
        <ShopSelect<ShopPhotoItem["finish"]>
          id={`${idPrefix}-finish`}
          className={SELECT}
          value={photo.finish}
          onChange={(finish) => onChange({ finish })}
          options={SHOP_PHOTO_FINISHES.map((f) => ({
            value: f,
            label: `${f === "matte" ? t("printMatte") : t("printGlossy")}${f === defaultPhotoFinish(magnet) ? ` (${t("printDefault")})` : ""}`,
          }))}
        />
      </Field>
      <div className="flex min-w-0 flex-col gap-1 text-sm">
        <span className="text-(--muted)">{t("printCopies")}</span>
        <QtyStepper
          size="sm"
          value={photo.copies}
          max={SHOP_PRINT_MAX_COPIES}
          label={t("printCopies")}
          onChange={(copies) => onChange({ copies })}
        />
      </div>
      {shopPhotoSize(photo.size)?.cards ? (
        <>
          <Field id={`${idPrefix}-card`} label={t("printCardOrient")}>
            <ShopSelect<PolaroidCard | "auto">
              id={`${idPrefix}-card`}
              className={SELECT}
              value={photo.card ?? "auto"}
              onChange={(card) => onChange({ card: card === "auto" ? null : card })}
              options={[
                { value: "auto", label: t("printCardAuto") },
                { value: "portrait", label: t("printCardPortrait") },
                { value: "landscape", label: t("printCardLandscape") },
              ]}
            />
          </Field>
          <Field id={`${idPrefix}-fit`} label={t("printCardFit")}>
            <ShopSelect<"fill" | "whole">
              id={`${idPrefix}-fit`}
              className={SELECT}
              value={photo.whole ? "whole" : "fill"}
              onChange={(fit) => onChange({ whole: fit === "whole" })}
              options={[
                { value: "fill", label: t("printCardFill") },
                { value: "whole", label: t("printCardWhole") },
              ]}
            />
          </Field>
        </>
      ) : null}
      {resizedFrom ? (
        <span id={`${idPrefix}-resized`} role="alert" className="col-span-2 text-sm font-semibold text-(--warn)">
          {t("printMagnetResized", { from: sizeText(resizedFrom), size: sizeText(photo.size) })}
        </span>
      ) : null}
    </div>
  );
}

function FileRow({
  mode,
  entry: e,
  price,
  onPatch,
  onRemove,
  onRetry,
  onCrop,
  onPickAgain,
}: {
  mode: ShopPrintMode;
  entry: Entry;
  price: number | null;
  onPatch: (p: Partial<Entry>) => void;
  onRemove: () => void;
  onRetry: () => void;
  onCrop: () => void;
  onPickAgain: (file: File) => void;
}) {
  const { t, lang } = useShopLang();
  const pagesId = useId();
  const [pagesDraft, setPagesDraft] = useState<string>(e.pages != null ? String(e.pages) : "");
  const size = shopPhotoSize(e.photo.size);
  const state = mode === "photo" ? cropState(e) : "plain";
  const chosen: boolean = state === "ask" || state === "prepare" || state === "ready";
  const dpi: number | null = mode !== "photo" || state === "pick_again" ? null : chosen ? cropDpi(e) : photoDpi(e.px, e.photo.size, e.photo);
  const low: boolean = dpi != null && dpi < SHOP_LOW_DPI;
  const own: boolean = state === "plain" || state === "exact" || state === "exact_ready";
  const sending: boolean = own && (e.status === "queued" || e.status === "uploading");
  // A landscape photo goes on a landscape polaroid, unless another card is chosen: «Polaroid 10×7,5».
  const card: PhotoCard | null = mode === "photo" && size ? photoCard(size, e.px, e.photo.card) : null;
  const sizeLabel: string = size ? photoSizeText({ ...size, ...card?.card }) : e.photo.size;
  // Nothing to choose, only told: the polaroid's window, and a cart photo whose picture is not here.
  const told: boolean = !!size?.cards || (!e.file && !e.ref?.printReady && state !== "reading");
  const crop: PhotoCrop | null = mode === "photo" && told ? photoCrop(e.px, e.photo.size, e.photo) : null;
  const framed: boolean = !!e.thumb && state !== "pick_again";
  const fit = mode === "doc" ? docFit(e.pageMm, !!e.pagesMixed, e.doc.format) : null;
  const fitFormat = fit?.kind === "other" ? fit.suggest : null;
  const docDpi: number | null = mode === "doc" && e.kind === "image" ? docImageDpi(e.px, e.doc.format) : null;
  const badge: string = e.kind === "word" ? "DOC" : e.kind === "image" ? "IMG" : "PDF";

  return (
    <li className="flex flex-col gap-3 rounded-[14px] border-[1.5px] border-(--line2) p-3 sm:p-4">
      <div className="flex items-start gap-3">
        {e.thumb ? (
          // eslint-disable-next-line @next/next/no-img-element -- local thumbnail data URL
          <img src={e.thumb} alt="" className="h-14 w-14 shrink-0 rounded-lg bg-(--soft) object-cover" />
        ) : (
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-lg bg-(--soft) text-xs font-extrabold text-(--muted)">
            {badge}
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <b className="truncate text-[15px]" title={e.name}>
            {e.name}
          </b>
          <span className="text-xs text-(--muted2)">
            {e.sizeBytes ? formatFileSize(e.sizeBytes) : null}
            {mode === "doc" && e.pages != null && e.pagesState === "auto" ? ` · ${t("printPagesN", { n: e.pages })}` : ""}
            {e.px ? ` · ${e.px.width}×${e.px.height} px` : ""}
          </span>
          {sending ? (
            <span className="text-sm text-(--muted)" aria-live="polite">
              {t("uploading", { pct: e.pct })}
            </span>
          ) : null}
          {e.status === "error" && own ? (
            <span role="alert" className="text-sm text-(--err)">
              {e.error ?? t("uploadFailed")}{" "}
              {e.file ? (
                <button type="button" onClick={onRetry} className="font-semibold underline">
                  {t("printRetry")}
                </button>
              ) : null}
            </span>
          ) : null}
          {isBigPrintFile(e.sizeBytes) && e.status !== "done" ? (
            <span className="text-sm text-(--warn)">{t("printBigFile", { size: formatFileSize(e.sizeBytes) })}</span>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <b className="text-[15px]">{price != null ? formatPrice(price, lang) : "—"}</b>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`${t("uploadRemove")} — ${e.name}`}
            className="min-h-9 px-1 text-sm text-(--muted) underline"
          >
            {t("uploadRemove")}
          </button>
        </div>
      </div>
      {sending ? (
        <div className="h-1.5 overflow-hidden rounded-full bg-(--soft)" aria-hidden>
          <div className="h-full bg-(--gold) transition-[width]" style={{ width: `${e.pct}%` }} />
        </div>
      ) : null}

      {mode === "doc" ? (
        <>
          {e.pagesState === "counting" ? <span className="text-sm text-(--muted)">{t("printPagesCounting")}</span> : null}
          {e.pagesState === "manual" ? (
            <label htmlFor={pagesId} className="flex flex-wrap items-center gap-2 text-sm">
              <span className={e.pages == null ? "font-semibold text-(--warn)" : "text-(--muted)"}>
                {e.pages == null && e.kind === "pdf" ? (isBigPrintFile(e.sizeBytes) ? t("printPagesBig") : t("printPagesAsk")) : t("printPages")}
              </span>
              <input
                id={pagesId}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                value={pagesDraft}
                onChange={(ev) => {
                  const { draft, pages } = clampPrintPagesInput(ev.target.value);
                  setPagesDraft(draft);
                  onPatch({ pages });
                }}
                className="min-h-10 w-24 rounded-[10px] border-[1.5px] border-(--line2) bg-white px-3 font-semibold"
              />
            </label>
          ) : null}
          <DocOptionFields value={e.doc} onChange={(p) => onPatch({ doc: { ...e.doc, ...p } })} t={t} idPrefix={e.id} />
          {fit?.kind === "mixed" ? (
            <span role="alert" className="text-sm font-semibold text-(--warn)">
              {t("printPagesMixed", { format: e.doc.format })}
            </span>
          ) : null}
          {fit?.kind === "other" ? (
            <span role="alert" className="text-sm font-semibold text-(--warn)">
              {t("printPageOther", { page: pageMmText(e.pageMm!), format: e.doc.format })}{" "}
              {fitFormat ? <SwitchButton label={t("printChoose", { size: fitFormat })} onClick={() => onPatch({ doc: { ...e.doc, format: fitFormat } })} /> : null}
            </span>
          ) : null}
          {docDpi != null && docDpi < DOC_IMAGE_LOW_DPI ? (
            <span role="alert" className="text-sm font-semibold text-(--warn)">
              {t("printDocLowRes", { size: e.doc.format, dpi: docDpi })}
            </span>
          ) : null}
        </>
      ) : (
        <>
          <PhotoOptionFields value={e} onChange={(p) => onPatch(patchPhotoChoice(e, p))} t={t} idPrefix={e.id} />
          <PhotoCropRow entry={e} onChoose={onCrop} onSize={(size) => onPatch(patchPhotoChoice(e, { size }))} onPickAgain={onPickAgain} />
          {card && framed ? (
            <div className="flex items-center gap-3">
              <PolaroidPreview src={e.preview ?? e.thumb!} card={card} whole={e.photo.whole === true} />
              <span className="text-sm text-(--muted)">
                {t("printPolaroidLook", { size: sizeLabel })}
                {crop && crop.pct >= CROP_NOTE_PCT ? ` ${t("printCrop", { size: sizeLabel, pct: crop.pct })}` : null}
              </span>
            </div>
          ) : crop && crop.pct >= CROP_NOTE_PCT ? (
            <div className="flex items-center gap-3">
              {framed ? <CropPreview src={e.thumb!} keep={crop.keep} /> : null}
              <span className="text-sm text-(--muted)">{t(framed ? "printCropFrame" : "printCrop", { size: sizeLabel, pct: crop.pct })}</span>
            </div>
          ) : null}
          {e.pxFailed ? <span className="text-sm text-(--muted)">{t("printNotChecked")}</span> : null}
          {dpi != null ? (
            <span role={low ? "alert" : undefined} className={`text-sm ${low ? "font-semibold text-(--warn)" : "text-(--muted2)"}`}>
              {low ? t("printLowRes", { size: sizeLabel, dpi }) : t("printResOk", { size: sizeLabel, dpi })}
            </span>
          ) : null}
        </>
      )}
    </li>
  );
}

function SwitchButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="min-h-10 px-1 font-semibold text-(--ink) underline">
      {label}
    </button>
  );
}

/** The whole photo with the printed part framed; what is cut is dimmed. */
function CropPreview({ src, keep }: { src: string; keep: PhotoCrop["keep"] }) {
  return (
    <span className="relative block shrink-0 overflow-hidden rounded-md" aria-hidden="true">
      {/* eslint-disable-next-line @next/next/no-img-element -- local thumbnail data URL */}
      <img src={src} alt="" className="block max-h-24 max-w-24" />
      <span
        className="absolute border-2 border-white shadow-[0_0_0_200px_rgba(20,33,61,0.65)]"
        style={{
          left: `${(1 - keep.width) * 50}%`,
          top: `${(1 - keep.height) * 50}%`,
          width: `${keep.width * 100}%`,
          height: `${keep.height * 100}%`,
        }}
      />
    </span>
  );
}

/** The polaroid as it is made: a white card, wider at the bottom, with the photo filling its window or fitted whole in it. */
function PolaroidPreview({ src, card: { card, window: win, margin }, whole }: { src: string; card: PhotoCard; whole: boolean }) {
  const pct = (part: number, whole: number): string => `${(part / whole) * 100}%`;
  return (
    <span
      data-testid="polaroid-preview"
      aria-hidden="true"
      className="relative block shrink-0 rounded-[2px] bg-white shadow-[0_1px_6px_rgba(20,33,61,0.35)]"
      style={{ width: card.widthCm * 13, height: card.heightCm * 13 }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- local thumbnail data URL */}
      <img
        src={src}
        alt=""
        className={`absolute ${whole ? "object-contain" : "object-cover"}`}
        style={{
          left: pct(margin.left, card.widthCm),
          top: pct(margin.top, card.heightCm),
          width: pct(win.widthCm, card.widthCm),
          height: pct(win.heightCm, card.heightCm),
        }}
      />
    </span>
  );
}

function PriceList({
  mode,
  magnetFirst,
  t,
  lang,
}: {
  mode: ShopPrintMode;
  /** The magnets page: its price is the first column. */
  magnetFirst: boolean;
  t: ShopT;
  lang: Parameters<typeof formatPrice>[1];
}) {
  const photoColumns = [
    { label: t("printPhotoPrice"), price: (id: string): number | null => shopPhotoSize(id)?.tiers[0]?.priceMdl ?? null },
    { label: t("printMagnet"), price: magnetUnitPrice },
  ];
  if (magnetFirst) photoColumns.reverse();
  return (
    <section aria-labelledby="print-prices" className="flex flex-col gap-2 rounded-[14px] border-[1.5px] border-(--line2) p-4 text-sm">
      <b id="print-prices" className="text-[15px]">
        {t("printPrices")}
      </b>
      {mode === "doc" ? (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {SHOP_DOC_FORMATS.flatMap((format) =>
            (["bw", "color"] as const).map((color) => (
              <li key={`${format}-${color}`}>
                {t("printPricePage", {
                  format,
                  color: color === "color" ? t("printColorOpt") : t("printBw"),
                  one: formatPrice(docUnitPrice(format, color, "one"), lang),
                  two: formatPrice(docUnitPrice(format, color, "two"), lang),
                })}
              </li>
            )),
          )}
        </ul>
      ) : (
        <>
          <table className="w-full border-collapse">
            <thead>
              <tr className="text-(--muted2)">
                <th scope="col" className="py-1 text-left font-normal">
                  {t("printPhotoSize")}
                </th>
                {photoColumns.map((c) => (
                  <th key={c.label} scope="col" className="py-1 text-right font-normal">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SHOP_PHOTO_SIZES.map((s) => (
                <tr key={s.id} className="border-t border-(--line)">
                  <th scope="row" className="py-1 text-left font-normal">
                    {photoSizeText(s)}
                  </th>
                  {photoColumns.map((c) => {
                    const price: number | null = c.price(s.id);
                    return (
                      <td key={c.label} className="py-1 text-right font-bold">
                        {price != null ? formatPrice(price, lang) : "—"}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <span className="text-(--muted2)">{t("printPhotoCrop")}</span>
        </>
      )}
      <span className="text-(--muted2)">{t("printNoDiscount")}</span>
    </section>
  );
}
