"use client";

/**
 * «Книжка A5 на спирали»: the operator uploads the booklet pages one by one
 * (PNG / JPG / PDF, a multi-page PDF is split into its pages), and downloads
 * two print-ready PDFs for the Ricoh on A4+: the double-sided inner block and
 * the one-sided covers (thick paper). Imposition and duplex rules live in
 * `src/lib/booklet/bookletImposition.ts`, the PDF in `bookletPdf.ts`. The
 * sheet is the A5 flyer's (bleed, frame, 100 %), but the duplex is not: every
 * page of the block PDF stands upright, the backs laid out for turning the
 * sheet over left to right (short-edge flip, or by hand: fronts, then backs).
 *
 * Orientation «Книжная / Альбомная»: taken from the cover (the first page)
 * until the operator picks one. Every accepted page remembers its own
 * orientation; pages of the other one stay aside (listed, not in the book),
 * so switching re-judges them without reading the files again.
 *
 * Compose is entirely client-side (pdf-lib, pages embedded as vectors, files
 * read one at a time); the only server interaction is the best-effort save
 * into the shared 6-month history, as the other tools on this page.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpenText,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  Loader2,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MenuSelect, type MenuSelectOption } from "@/components/ui/MenuSelect";
import { FileDropzone } from "@/components/upload/FileDropzone";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { cn } from "@/lib/utils";
import { downloadBlob } from "@/lib/notebook/composeNotebookBatchPng";
import { naturalCompare } from "@/lib/largeFormat/lfCutFrames";
import { parseJpegHead, parseJpegOrientation, parsePngHead } from "@/lib/files/localFileMeta";
import { uploadWorkshopBatch } from "@/lib/workshopBatches/uploadClient";
import { WORKSHOP_BATCH_MAX_BYTES } from "@/lib/workshopBatches/limits";
import {
  BOOKLET_MAX_COPIES,
  BOOKLET_MAX_PAGES,
  BOOKLET_SPINE_ZONE_MM,
  bookletFileName,
  bookletGeometry,
  bookletPageRoles,
  planBooklet,
  type BookletPageRole,
} from "@/lib/booklet/bookletImposition";
import { bookletPageFit, buildBookletPdf, type BookletPdfSource } from "@/lib/booklet/bookletPdf";
import {
  BOOKLET_IMAGE_BLEEDS_MM,
  BOOKLET_ORIENTATIONS,
  bookletImageOrientation,
  bookletPdfFileVerdict,
  bookletTrimMm,
  judgeBookletImage,
  judgeBookletPdfBoxes,
  readBookletPdfBoxes,
  type BookletImageBleedMm,
  type BookletOrientation,
  type BookletRefusal,
} from "@/lib/booklet/bookletSource";

const ACCEPT = "application/pdf,.pdf,image/png,.png,image/jpeg,.jpg,.jpeg";
/** The upright trim the composer fits pages onto (`bookletGeometry(orientation)` uses the same A5). */
function trimGeometry(orientation: BookletOrientation): { trimWidthMm: number; trimHeightMm: number } {
  const trim = bookletTrimMm(orientation);
  return { trimWidthMm: trim.widthMm, trimHeightMm: trim.heightMm };
}
const HEAD_BYTES = 2 * 1024 * 1024;
const THUMB_WIDTH_PX = 160;

interface Frac {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface PageRow {
  key: string;
  fileName: string;
  /** The booklet orientation this page fits; pages of the other one stay aside. */
  orientation: BookletOrientation;
  source: BookletPdfSource;
  /** Object URL of the thumbnail (revoked with the row); null = none could be drawn. */
  thumbUrl: string | null;
  /** PDF pages: which page of the file. */
  pdfPage?: { page: number; pages: number };
  /** Pictures: pixel size (EXIF applied). */
  px?: { width: number; height: number };
  /** PDF pages: trim inside the thumbnail. */
  pdfTrimFrac?: Frac;
  /** PDF pages: what the page shows (mm), for messages. */
  shownMm?: { width: number; height: number };
}

/** Upload refusals, worded for the booklet orientation in effect when shown. */
interface RefusalEntry {
  texts: (orientation: BookletOrientation) => string[];
}

let rowCounter = 0;
const nextKey = (prefix: string): string => `${prefix}-${Date.now()}-${++rowCounter}`;

/** Trim inside a picture thumbnail with `e` mm of bleed. */
function imageTrimFrac(e: number, orientation: BookletOrientation): Frac {
  const trim = bookletTrimMm(orientation);
  const w = trim.widthMm + 2 * e;
  const h = trim.heightMm + 2 * e;
  return { left: e / w, right: e / w, top: e / h, bottom: e / h };
}

function rowTrimFrac(row: PageRow): Frac {
  return row.pdfTrimFrac ?? imageTrimFrac(row.source.bleedMm, row.orientation);
}

/** The thumbnails share object URLs within one file; revoke each URL once. */
function releaseRows(rows: readonly PageRow[]): void {
  const urls = new Set(rows.map((r) => r.thumbUrl).filter((u): u is string => !!u));
  for (const url of urls) URL.revokeObjectURL(url);
}

type PdfJs = typeof import("pdfjs-dist");
let pdfJsPromise: Promise<PdfJs> | null = null;
function loadPdfJs(): Promise<PdfJs> {
  pdfJsPromise ??= (async () => {
    // The minified build, as `generatePreview.ts` (the plain one breaks under `next dev`).
    const pdfjs = (await import("pdfjs-dist/build/pdf.min.mjs")) as unknown as PdfJs;
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
    return pdfjs;
  })();
  return pdfJsPromise;
}

/** Small JPEG thumbnails of the given pages (0-based), one page at a time. */
async function pdfThumbs(bytes: Uint8Array, pages: readonly number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  if (pages.length === 0) return out;
  try {
    const pdfjs = await loadPdfJs();
    // pdf.js takes the buffer over: give it a copy.
    const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
    try {
      for (const index of pages) {
        const page = await doc.getPage(index + 1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: THUMB_WIDTH_PX / base.width });
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext("2d");
        if (!ctx) continue;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
        if (blob) out.set(index, URL.createObjectURL(blob));
        page.cleanup();
      }
    } finally {
      await doc.destroy();
    }
  } catch (error) {
    console.error("Booklet: PDF thumbnails failed:", error);
  }
  return out;
}

type FileKind = "pdf" | "png" | "jpg";

function sniffKind(head: Uint8Array): FileKind | null {
  if (head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46) return "pdf";
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return "png";
  if (head[0] === 0xff && head[1] === 0xd8) return "jpg";
  // A PDF may start after a few bytes of junk.
  const text = new TextDecoder("latin1").decode(head.subarray(0, 1024));
  return text.includes("%PDF-") ? "pdf" : null;
}

interface Props {
  onSaved?: () => void;
  defaultOpen?: boolean;
}

interface BuiltFile {
  url: string;
  fileName: string;
  sheets: number;
}

export function BookletA5LayoutTool({ onSaved, defaultOpen = false }: Props = {}) {
  const { t, locale } = useLanguageStore();
  const s = t.workshopBatches.booklet;
  const mmUnit = locale === "ru" ? "мм" : "mm";

  const [collapsed, setCollapsed] = useState(!defaultOpen);
  /** Every accepted page, of either orientation, in the operator's order. */
  const [rows, setRows] = useState<PageRow[]>([]);
  /** null = from the cover (the first page). */
  const [orientationChoice, setOrientationChoice] = useState<BookletOrientation | null>(null);
  const [backCover, setBackCover] = useState(false);
  const [copiesRaw, setCopiesRaw] = useState("1");
  const [reading, setReading] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [refusals, setRefusals] = useState<RefusalEntry[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);
  const [built, setBuilt] = useState<{ block: BuiltFile | null; cover: BuiltFile | null } | null>(null);

  const copies = useMemo(() => {
    const n = Math.floor(Number(copiesRaw.trim()));
    return Number.isFinite(n) && n >= 1 ? Math.min(n, BOOKLET_MAX_COPIES) : 1;
  }, [copiesRaw]);

  const orientation: BookletOrientation = orientationChoice ?? rows[0]?.orientation ?? "portrait";
  const landscape = orientation === "landscape";
  const bookRows = useMemo(() => rows.filter((r) => r.orientation === orientation), [rows, orientation]);
  const parkedRows = useMemo(() => rows.filter((r) => r.orientation !== orientation), [rows, orientation]);

  const roles = useMemo(() => bookletPageRoles(bookRows.length, backCover), [bookRows.length, backCover]);
  const plan = useMemo(
    () => planBooklet({ pageCount: bookRows.length, backCover, copies }),
    [bookRows.length, backCover, copies],
  );

  // Revoke every outstanding URL on unmount.
  const rowsRef = useRef(rows);
  rowsRef.current = rows;
  const orientationChoiceRef = useRef(orientationChoice);
  orientationChoiceRef.current = orientationChoice;
  const builtRef = useRef(built);
  builtRef.current = built;
  useEffect(() => {
    return () => {
      releaseRows(rowsRef.current);
      for (const f of [builtRef.current?.block, builtRef.current?.cover]) if (f) URL.revokeObjectURL(f.url);
    };
  }, []);

  // Built files belong to the pages and options they were made from.
  const dropBuilt = useCallback(() => {
    setBuilt((prev) => {
      for (const f of [prev?.block, prev?.cover]) if (f) URL.revokeObjectURL(f.url);
      return null;
    });
  }, []);
  useEffect(() => {
    dropBuilt();
  }, [rows, backCover, copies, orientation, dropBuilt]);

  const sizeText = useCallback(
    (r: BookletRefusal): string =>
      "widthPx" in r && r.widthPx != null
        ? `${r.widthPx} × ${r.heightPx} px`
        : "widthMm" in r && r.widthMm != null
          ? `${String(r.widthMm).replace(".", locale === "en" ? "." : ",")} × ${String(r.heightMm).replace(".", locale === "en" ? "." : ",")} ${mmUnit}`
          : "?",
    [locale, mmUnit],
  );

  const refusalText = useCallback(
    (name: string, r: BookletRefusal, o: BookletOrientation): string => {
      switch (r.reason) {
        case "landscape":
          return s.refusedLandscape(name, sizeText(r));
        case "portrait":
          return s.refusedPortrait(name, sizeText(r));
        case "size":
          return s.refusedSize(name, sizeText(r), o === "landscape");
        case "encrypted":
          return s.refusedEncrypted(name);
        default:
          return s.refusedUnreadable(name);
      }
    },
    [s, sizeText],
  );

  const addFiles = useCallback(
    async (picked: readonly File[]) => {
      if (picked.length === 0) return;
      setErrorMessage(null);
      setUploadWarning(null);
      const files = [...picked].sort((a, b) => naturalCompare(a.name, b.name));
      const refused: RefusalEntry[] = [];
      const fixed = (text: string): RefusalEntry => ({ texts: () => [text] });
      const added: PageRow[] = [];
      let room = BOOKLET_MAX_PAGES - rowsRef.current.length;
      let overflow = false;
      // The orientation pages are taken for: the operator's, else the cover's (already here or the first added).
      const current = (): BookletOrientation | null =>
        orientationChoiceRef.current ?? rowsRef.current[0]?.orientation ?? added[0]?.orientation ?? null;
      setReading({ done: 0, total: files.length });
      for (const [i, file] of files.entries()) {
        if (room <= 0) {
          overflow = true;
          break;
        }
        try {
          const head = new Uint8Array(await file.slice(0, HEAD_BYTES).arrayBuffer());
          const kind = sniffKind(head);
          const fileKey = nextKey("booklet-file");
          const load = async () => new Uint8Array(await file.arrayBuffer());
          if (!kind) {
            refused.push(fixed(s.refusedType(file.name)));
          } else if (kind === "pdf") {
            const bytes = await load();
            const boxes = await readBookletPdfBoxes(bytes);
            // A PDF is taken whole in the orientation all its pages fit (the booklet's first), or refused whole.
            const verdicts = new Map(BOOKLET_ORIENTATIONS.map((o) => [o, judgeBookletPdfBoxes(boxes, o)] as const));
            const wanted = current();
            const order = wanted ? [wanted, ...BOOKLET_ORIENTATIONS.filter((o) => o !== wanted)] : BOOKLET_ORIENTATIONS;
            const fitting = order.find((o) => bookletPdfFileVerdict(verdicts.get(o)!).ok) ?? null;
            const verdict = fitting ? bookletPdfFileVerdict(verdicts.get(fitting)!) : null;
            const okPages = verdict?.ok ? verdict.pages : [];
            if (!fitting) {
              const name = file.name;
              refused.push({
                texts: (o) => {
                  const v = bookletPdfFileVerdict(verdicts.get(o)!);
                  if (v.ok) return [];
                  const lines = v.refused.map((r) =>
                    refusalText(v.pageCount > 1 ? `${name} (${r.pageIndex + 1}/${v.pageCount})` : name, r.refusal, o),
                  );
                  if (v.pageCount > 1) lines.push(s.refusedPdfWhole(name, v.refused.map((r) => r.pageIndex + 1), v.pageCount));
                  return lines;
                },
              });
            }
            const pages = okPages.length;
            const take = okPages.slice(0, room);
            if (take.length < okPages.length) overflow = true;
            const thumbs = await pdfThumbs(bytes, take.map((p) => p.pageIndex));
            for (const page of take) {
              const sh = page.shown;
              added.push({
                key: nextKey("booklet-page"),
                fileName: file.name,
                orientation: fitting!,
                source: { kind: "pdf", fileKey, load, pageIndex: page.pageIndex, mediaBox: page.mediaBox, rotation: page.rotation, trim: page.trim, bleedMm: page.bleedMm },
                thumbUrl: thumbs.get(page.pageIndex) ?? null,
                pdfPage: { page: page.pageIndex + 1, pages },
                pdfTrimFrac: {
                  left: (page.trim.x - sh.x) / sh.width,
                  right: (sh.x + sh.width - page.trim.x - page.trim.width) / sh.width,
                  top: (sh.y + sh.height - page.trim.y - page.trim.height) / sh.height,
                  bottom: (page.trim.y - sh.y) / sh.height,
                },
                shownMm: { width: page.widthMm, height: page.heightMm },
              });
            }
            room -= take.length;
          } else {
            const parsed = kind === "png" ? parsePngHead(head) : parseJpegHead(head);
            if (!parsed) {
              refused.push(fixed(s.refusedUnreadable(file.name)));
            } else {
              // Visible size (EXIF applied) decides the page's orientation.
              const fits = bookletImageOrientation(parsed.width, parsed.height, parsed.dpi);
              const verdict = fits ? judgeBookletImage(parsed.width, parsed.height, parsed.dpi, fits) : null;
              if (!fits || !verdict?.ok) {
                const name = file.name;
                refused.push({
                  texts: (o) => {
                    const v = judgeBookletImage(parsed.width, parsed.height, parsed.dpi, o);
                    return v.ok ? [] : [refusalText(name, v.refusal, o)];
                  },
                });
              } else {
                added.push({
                  key: nextKey("booklet-page"),
                  fileName: file.name,
                  orientation: fits,
                  source: {
                    kind,
                    fileKey,
                    load,
                    bleedMm: verdict.bleedMm,
                    widthPx: parsed.width,
                    heightPx: parsed.height,
                    ...(kind === "jpg" ? { orientation: parseJpegOrientation(head) } : {}),
                  },
                  thumbUrl: URL.createObjectURL(file),
                  px: { width: parsed.width, height: parsed.height },
                });
                room -= 1;
              }
            }
          }
        } catch (error) {
          console.error("Booklet: failed to read a file:", error);
          refused.push(fixed(s.refusedUnreadable(file.name)));
        }
        setReading({ done: i + 1, total: files.length });
      }
      setReading(null);
      if (overflow) refused.push(fixed(s.tooMany(BOOKLET_MAX_PAGES)));
      setRefusals(refused);
      if (added.length > 0) setRows((prev) => [...prev, ...added]);
    },
    [s, refusalText],
  );

  const setRowBleed = useCallback((key: string, bleedMm: BookletImageBleedMm) => {
    setRows((prev) =>
      prev.map((r) => (r.key === key && r.source.kind !== "pdf" ? { ...r, source: { ...r.source, bleedMm } } : r)),
    );
  }, []);

  const removeRow = useCallback((key: string) => {
    setRows((prev) => {
      const removed = prev.find((r) => r.key === key);
      const rest = prev.filter((r) => r.key !== key);
      // Pages of one PDF share nothing but the file; each thumbnail is its own URL.
      if (removed?.thumbUrl && !rest.some((r) => r.thumbUrl === removed.thumbUrl)) URL.revokeObjectURL(removed.thumbUrl);
      return rest;
    });
  }, []);

  /** Swap with the neighbouring page of the booklet (pages set aside keep their places). */
  const moveRow = useCallback((key: string, direction: -1 | 1) => {
    setRows((prev) => {
      const index = prev.findIndex((r) => r.key === key);
      if (index < 0) return prev;
      const own = prev[index]!.orientation;
      let target = index + direction;
      while (target >= 0 && target < prev.length && prev[target]!.orientation !== own) target += direction;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      next[index] = prev[target]!;
      next[target] = prev[index]!;
      return next;
    });
  }, []);

  const removeRows = useCallback((keys: ReadonlySet<string>) => {
    setRows((prev) => {
      const rest = prev.filter((r) => !keys.has(r.key));
      const kept = new Set(rest.map((r) => r.thumbUrl));
      releaseRows(prev.filter((r) => keys.has(r.key) && !kept.has(r.thumbUrl)));
      return rest;
    });
  }, []);

  const clearAll = useCallback(() => {
    setErrorMessage(null);
    setRefusals([]);
    setOrientationChoice(null);
    setRows((prev) => {
      releaseRows(prev);
      return [];
    });
  }, []);

  const handleCompose = useCallback(async () => {
    if (bookRows.length === 0 || busy) return;
    setErrorMessage(null);
    setUploadWarning(null);
    dropBuilt();
    const geometry = bookletGeometry(orientation);
    const sources = bookRows.map((r) => r.source);
    const pageCount = bookRows.length;
    const blockPages = plan.block ? plan.leaves.reduce((n, l) => n + 1 + (l.back != null ? 1 : 0), 0) : 0;
    const coverPages = plan.backCover ? 2 : 1;
    const total = blockPages + coverPages;
    setBusy({ done: 0, total });
    try {
      const results: { block: BuiltFile | null; cover: BuiltFile | null } = { block: null, cover: null };
      const blobs: Array<{ blob: Blob; fileName: string }> = [];
      if (plan.block) {
        const fileName = bookletFileName({ pageCount, copies, part: "block", sheets: plan.block.sheets.length, orientation });
        const bytes = await buildBookletPdf({
          geometry,
          sheets: plan.block.sheets,
          sources,
          pageCount,
          title: fileName.replace(/\.pdf$/, ""),
          onProgress: (done) => setBusy({ done, total }),
        });
        const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
        blobs.push({ blob, fileName });
        results.block = { url: URL.createObjectURL(blob), fileName, sheets: plan.block.sheets.length };
      }
      {
        const fileName = bookletFileName({ pageCount, copies, part: "cover", sheets: plan.cover.sheets.length, orientation });
        const bytes = await buildBookletPdf({
          geometry,
          sheets: plan.cover.sheets,
          sources,
          pageCount,
          title: fileName.replace(/\.pdf$/, ""),
          onProgress: (done) => setBusy({ done: blockPages + done, total }),
        });
        const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
        blobs.push({ blob, fileName });
        results.cover = { url: URL.createObjectURL(blob), fileName, sheets: plan.cover.sheets.length };
      }
      setBuilt(results);
      // 1. The files first — history is a bonus, not a gate.
      for (const [i, { blob, fileName }] of blobs.entries()) {
        if (i > 0) await new Promise((resolve) => setTimeout(resolve, 600));
        downloadBlob(blob, fileName);
      }
      // 2. Best-effort history.
      let warning: string | null = null;
      for (const { blob, fileName } of blobs) {
        if (blob.size > WORKSHOP_BATCH_MAX_BYTES) {
          warning = s.historyTooBig;
          continue;
        }
        try {
          await uploadWorkshopBatch({ kind: "booklet", fileName, tileCount: Math.min(500, pageCount), blob });
          onSaved?.();
        } catch (uploadError) {
          console.error("Booklet history upload failed:", uploadError);
          warning = t.workshopBatches.historyUploadWarn;
        }
      }
      setUploadWarning(warning);
    } catch (error) {
      console.error("Booklet compose failed:", error);
      setErrorMessage(s.error);
    } finally {
      setBusy(null);
    }
  }, [bookRows, busy, plan, copies, orientation, dropBuilt, onSaved, s, t.workshopBatches.historyUploadWarn]);

  const roleLabel = (role: BookletPageRole, index: number): string => {
    if (role.kind === "cover") return s.roleCover;
    if (role.kind === "backCover") return s.roleBackCover;
    return s.roleInner(index + 1, role.leaf, role.side);
  };

  const bleedOptions: MenuSelectOption<BookletImageBleedMm>[] = BOOKLET_IMAGE_BLEEDS_MM.map((mm) => ({
    value: mm,
    label: mm === 0 ? s.bleedNone : s.bleedMm(mm),
  }));

  const innerPages = plan.leaves.reduce((n, l) => n + 1 + (l.back != null ? 1 : 0), 0);
  const blankBack = plan.leaves.some((l) => l.back == null);
  const disabled = busy != null || reading != null;

  const rowLabel = (row: PageRow): string =>
    row.pdfPage && row.pdfPage.pages > 1 ? `${row.fileName} (${row.pdfPage.page}/${row.pdfPage.pages})` : row.fileName;
  const rowSize = (row: PageRow): BookletRefusal =>
    row.px
      ? { reason: "size", widthPx: row.px.width, heightPx: row.px.height }
      : { reason: "size", widthMm: row.shownMm?.width, heightMm: row.shownMm?.height };
  const refusalLines = refusals.flatMap((r) => r.texts(orientation));
  const parkedLines = parkedRows.map((row) =>
    row.orientation === "landscape"
      ? s.refusedLandscape(rowLabel(row), sizeText(rowSize(row)))
      : s.refusedPortrait(rowLabel(row), sizeText(rowSize(row))),
  );

  return (
    <section className="mb-5 rounded-2xl border border-sky-200 bg-sky-50/40 shadow-sm" data-testid="booklet-a5-tool">
      <header className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <BookOpenText className="h-4 w-4 shrink-0 text-sky-700" aria-hidden />
          <h2 className="truncate text-sm font-semibold text-sky-900">{s.title}</h2>
          {bookRows.length > 0 && (
            <span className="rounded-full border border-sky-300 bg-white/70 px-2 py-0.5 text-[11px] font-semibold leading-none text-sky-800 tabular-nums">
              {bookRows.length} / {BOOKLET_MAX_PAGES}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="inline-flex h-7 items-center gap-1 rounded-lg border border-sky-200 bg-white/70 px-2 text-[11px] font-medium text-sky-800 hover:bg-white"
          aria-expanded={!collapsed}
        >
          {collapsed ? (
            <>
              <ChevronDown className="h-3.5 w-3.5" aria-hidden />
              {s.title}
            </>
          ) : (
            <>
              <ChevronUp className="h-3.5 w-3.5" aria-hidden />
              {t.workshopBoard.layoutClose}
            </>
          )}
        </button>
      </header>

      {!collapsed && (
        <div className="space-y-3 border-t border-sky-200 px-4 py-3">
          <p className="text-xs text-sky-900/80">{s.subtitle}</p>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-sky-900">
            <div className="inline-flex flex-wrap items-center gap-2" data-testid="booklet-orientation">
              <span className="font-medium">{s.orientationLabel}</span>
              <div role="radiogroup" aria-label={s.orientationLabel} className="inline-flex rounded-lg border border-sky-300 bg-white p-0.5">
                {BOOKLET_ORIENTATIONS.map((o) => (
                  <button
                    key={o}
                    type="button"
                    role="radio"
                    aria-checked={orientation === o}
                    disabled={disabled}
                    onClick={() => setOrientationChoice(o)}
                    className={cn(
                      "h-6 rounded-md px-2 text-[11px] font-medium transition-colors disabled:opacity-50",
                      orientation === o ? "bg-sky-600 text-white shadow-sm" : "text-sky-800 hover:bg-sky-50",
                    )}
                  >
                    {o === "landscape" ? s.orientationLandscape : s.orientationPortrait}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-sky-800/70">{s.orientationHint(landscape, orientationChoice == null && rows.length > 0)}</span>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium" title={s.backCoverHint}>
              <input
                type="checkbox"
                checked={backCover}
                onChange={(e) => setBackCover(e.target.checked)}
                disabled={disabled}
                className="h-4 w-4 rounded border-sky-300 accent-sky-600"
              />
              {s.backCover}
            </label>
            <label className="inline-flex items-center gap-2 font-medium">
              {s.copies}
              <input
                type="text"
                inputMode="numeric"
                value={copiesRaw}
                onChange={(e) => setCopiesRaw(e.target.value.replace(/[^\d]/g, ""))}
                onBlur={() => setCopiesRaw(String(copies))}
                disabled={disabled}
                aria-label={s.copies}
                className="h-7 w-16 rounded border border-sky-300 bg-white px-2 text-right tabular-nums"
              />
            </label>
            {backCover && <span className="text-[11px] text-sky-800/70">{s.backCoverHint}</span>}
          </div>

          <FileDropzone
            accept={ACCEPT}
            multiple
            disabled={disabled || rows.length >= BOOKLET_MAX_PAGES}
            onFiles={addFiles}
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-sky-300 bg-white/60 px-4 py-6 text-center text-sm text-sky-900 transition-colors hover:bg-white"
            dragActiveClassName="border-sky-500 bg-sky-100"
            ariaLabel={s.dropHint}
          >
            {(dragActive) => (
              <>
                {reading ? (
                  <Loader2 className="h-5 w-5 shrink-0 animate-spin text-sky-600" aria-hidden />
                ) : (
                  <Download className={cn("h-5 w-5 shrink-0", dragActive ? "text-sky-700" : "text-sky-500")} aria-hidden />
                )}
                <span className="font-medium">
                  {reading ? s.reading(reading.done, reading.total) : dragActive ? s.dropHintActive : s.dropHint}
                </span>
                <span className="text-[11px] text-sky-800/70">{s.limits(BOOKLET_MAX_PAGES, landscape)}</span>
              </>
            )}
          </FileDropzone>

          {refusalLines.length > 0 && (
            <div className="space-y-0.5 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-800" role="alert">
              {refusalLines.map((text, i) => (
                <p key={i} className="flex items-start gap-1">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                  {text}
                </p>
              ))}
            </div>
          )}

          {parkedRows.length > 0 && (
            <div
              className="space-y-0.5 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900"
              role="status"
              data-testid="booklet-parked"
            >
              {parkedLines.map((text, i) => (
                <p key={i} className="flex items-start gap-1">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                  {text}
                </p>
              ))}
              <p className="flex flex-wrap items-center gap-2 pt-0.5">
                <span>{s.parkedNote(parkedRows.length)}</span>
                <button
                  type="button"
                  onClick={() => removeRows(new Set(parkedRows.map((r) => r.key)))}
                  disabled={disabled}
                  className="inline-flex h-6 items-center gap-1 rounded border border-amber-300 bg-white px-2 text-[11px] font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-40"
                >
                  <X className="h-3 w-3" aria-hidden />
                  {s.parkedRemove}
                </button>
              </p>
            </div>
          )}

          {bookRows.length > 0 && (
            <>
              <p className="text-[11px] text-sky-900/70">{s.orderExplain}</p>
              <ol className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
                {bookRows.map((row, index) => {
                  const role = roles[index]!;
                  const spineRight = role.kind === "backCover" || (role.kind === "inner" && role.side === "back");
                  const frac = rowTrimFrac(row);
                  const trimW = 1 - frac.left - frac.right;
                  const zone = (BOOKLET_SPINE_ZONE_MM / bookletTrimMm(row.orientation).widthMm) * trimW;
                  const isCover = role.kind !== "inner";
                  const fit = bookletPageFit(row.source, trimGeometry(row.orientation));
                  return (
                    <li
                      key={row.key}
                      className={cn(
                        "relative flex items-stretch gap-2 rounded-lg border bg-white p-2 shadow-sm",
                        isCover ? "border-sky-400" : "border-sky-200",
                      )}
                    >
                      <span className="absolute left-1 top-1 z-10 rounded-full bg-sky-600 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white shadow">
                        {index + 1}
                      </span>
                      <div
                        className={cn(
                          "relative shrink-0 self-start overflow-hidden rounded border border-gray-200 bg-gray-50",
                          row.orientation === "landscape" ? "h-[74px] w-[105px]" : "h-[105px] w-[74px]",
                        )}
                      >
                        {row.thumbUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={row.thumbUrl} alt={row.fileName} className="absolute inset-0 h-full w-full object-fill" />
                        ) : (
                          <FileText className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 text-gray-400" aria-hidden />
                        )}
                        {(frac.left > 0 || frac.top > 0) && (
                          <span
                            aria-hidden
                            className="absolute border border-dotted border-gray-500/70"
                            style={{
                              left: `${frac.left * 100}%`,
                              right: `${frac.right * 100}%`,
                              top: `${frac.top * 100}%`,
                              bottom: `${frac.bottom * 100}%`,
                            }}
                          />
                        )}
                        <span
                          aria-hidden
                          title={s.spineZone}
                          className="absolute border-dashed border-sky-600 bg-sky-400/20"
                          style={{
                            top: `${frac.top * 100}%`,
                            bottom: `${frac.bottom * 100}%`,
                            width: `${zone * 100}%`,
                            ...(spineRight
                              ? { right: `${frac.right * 100}%`, borderLeftWidth: 1 }
                              : { left: `${frac.left * 100}%`, borderRightWidth: 1 }),
                          }}
                        />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col justify-between text-[11px]">
                        <div className="min-w-0">
                          <p className={cn("font-semibold", isCover ? "text-sky-800" : "text-gray-900")}>{roleLabel(role, index)}</p>
                          <p className="truncate text-gray-700" title={row.fileName}>
                            {row.fileName}
                          </p>
                          {row.source.kind === "pdf" ? (
                            <p className="mt-0.5 text-[10px] text-gray-500">
                              {row.pdfPage && row.pdfPage.pages > 1 ? `${s.pdfPageOf(row.pdfPage.page, row.pdfPage.pages)} · ` : "PDF · "}
                              {row.source.bleedMm > 0 ? s.pdfBleed(row.source.bleedMm) : s.pdfNoBleed}
                            </p>
                          ) : (
                            <>
                              <p className="mt-0.5 text-[10px] tabular-nums text-gray-500">
                                {row.px?.width} × {row.px?.height} px
                              </p>
                              <MenuSelect<BookletImageBleedMm>
                                className="mt-1 w-full max-w-[14rem]"
                                buttonClassName="min-h-6 h-6 rounded border-sky-300 px-1.5 text-[11px] tracking-normal shadow-none"
                                ariaLabel={`${s.bleedLabel}: ${row.fileName}`}
                                value={row.source.bleedMm as BookletImageBleedMm}
                                options={bleedOptions}
                                ignoreReselect
                                disabled={disabled}
                                onChange={(mm) => setRowBleed(row.key, mm)}
                              />
                            </>
                          )}
                          {fit.fitted && (
                            <p className="mt-0.5 flex items-start gap-1 text-[10px] font-medium text-amber-800" data-testid="booklet-page-fitted">
                              <AlertTriangle className="mt-px h-3 w-3 shrink-0" aria-hidden />
                              <span>{s.pageFitted(fit.offPct, fit.marginMm)}</span>
                            </p>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => moveRow(row.key, -1)}
                            disabled={index === 0 || disabled}
                            aria-label={s.moveUp}
                            title={s.moveUp}
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <ArrowUp className="h-3 w-3" aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveRow(row.key, 1)}
                            disabled={index === bookRows.length - 1 || disabled}
                            aria-label={s.moveDown}
                            title={s.moveDown}
                            className="inline-flex h-6 w-6 items-center justify-center rounded border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <ArrowDown className="h-3 w-3" aria-hidden />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeRow(row.key)}
                            disabled={disabled}
                            aria-label={s.remove}
                            title={s.remove}
                            className="ml-auto inline-flex h-6 w-6 items-center justify-center rounded border border-gray-200 bg-white text-red-500 hover:bg-red-50 disabled:opacity-40"
                          >
                            <X className="h-3 w-3" aria-hidden />
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>

              <div className="space-y-0.5 rounded-lg border border-sky-200 bg-white/70 px-3 py-2 text-[11px] font-medium text-sky-900 tabular-nums">
                <p>
                  {s.summaryPages(rows.length, plan.backCover ? 2 : 1, innerPages, plan.leaves.length)}
                  {blankBack && ` · ${s.summaryBlankBack}`}
                </p>
                <p>
                  {plan.block
                    ? s.summaryBlock(plan.block.sheets.length, plan.block.runs, plan.block.sheets.length * plan.block.runs)
                    : s.summaryNoBlock}
                </p>
                <p>{s.summaryCover(plan.cover.sheets.length, plan.cover.runs, plan.cover.sheets.length * plan.cover.runs)}</p>
                {plan.extraBooks > 0 && plan.block && (
                  <p className="text-amber-800">{s.extraBook(plan.block.booksMade)}</p>
                )}
              </div>

              <div className="rounded-lg border border-sky-200 bg-white/70 px-3 py-2 text-[11px] text-sky-950">
                <p className="mb-1 font-semibold">{s.instrTitle}</p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {plan.block && (
                    <>
                      <li>{s.instrBlock(landscape)}</li>
                      <li>{s.instrDuplexManual}</li>
                      <li>{s.instrDuplexAuto}</li>
                    </>
                  )}
                  <li>{s.instrCover(plan.backCover)}</li>
                  {plan.block &&
                    (plan.block.mode === "stack"
                      ? s.instrStack
                      : s.instrPairs(plan.block.runs, plan.block.booksMade)
                    ).map((line, i) => <li key={i}>{line}</li>)}
                  <li>{s.instrCoverAssembly(plan.backCover)}</li>
                  <li>{s.instrSpine(landscape)}</li>
                </ul>
              </div>
            </>
          )}

          {errorMessage && (
            <p className="flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-medium text-red-800">
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
              {errorMessage}
            </p>
          )}

          {uploadWarning && (
            <p className="flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-800">
              <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
              {uploadWarning}
            </p>
          )}

          {built && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900">
              <span className="font-medium">{s.ready}</span>
              {built.block && (
                <a href={built.block.url} download={built.block.fileName} className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-1 font-medium hover:bg-emerald-100">
                  <Download className="h-3 w-3" aria-hidden />
                  {s.downloadBlock(built.block.sheets)}
                </a>
              )}
              {built.cover && (
                <a href={built.cover.url} download={built.cover.fileName} className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-white px-2 py-1 font-medium hover:bg-emerald-100">
                  <Download className="h-3 w-3" aria-hidden />
                  {s.downloadCover(built.cover.sheets)}
                </a>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {rows.length > 0 && (
              <Button variant="outline" size="sm" onClick={clearAll} disabled={disabled}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden />
                {s.clear}
              </Button>
            )}
            <Button variant="default" size="sm" onClick={handleCompose} disabled={bookRows.length === 0 || disabled}>
              {busy ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  {s.busy(busy.done, busy.total)}
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" aria-hidden />
                  {s.cta}
                </>
              )}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
