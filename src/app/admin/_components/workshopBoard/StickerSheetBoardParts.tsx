"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StickerSheetPreview } from "@/components/orders/StickerSheetPreview";
import type { WorkshopBoardLine, SheetProductLineFacts } from "@/lib/workshopBoard/types";
import { isLegacyBoardLine } from "@/lib/workshopBoard/lineStatusClient";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { stickerPooledFileOrder, stickerPooledPages, stickerPooledPieces } from "@/lib/stickerSheet/stickerSheetFiles";

const STICKER_PDF_URL = "/api/workshop-board/sticker-sheet-pdf";

type StickerFacts = NonNullable<SheetProductLineFacts["sticker"]>;

interface StickerPreviewJson {
  fileId: string;
  thumb: string | null;
  cutD: string | null;
  /** Closed cuts in one piece (absent on answers cached before it). */
  cutCount?: number | null;
  fallbackReason: string | null;
  thinPartsWidened?: boolean;
  backgroundRemoved?: boolean;
  aspectMismatch?: boolean;
  /** «Пакет файлов»: every design of the line. */
  files?: Array<Omit<StickerPreviewJson, "files"> & { fileName?: string; copies?: number }>;
}

/**
 * One request per line + file + everything the trace / layout depends on, for
 * the whole page life (board polls re-render the cards; an edited line — new
 * size, shape, format, cut, margins — gets a fresh preview on «Обновить»).
 */
const previewCache = new Map<string, Promise<StickerPreviewJson | null>>();

export function stickerPreviewCacheKey(orderLineId: string, fileId: string, sticker: StickerFacts): string {
  return [
    orderLineId,
    fileId,
    sticker.stickerWidthMm ?? sticker.slotWidthCm * 10,
    sticker.stickerHeightMm ?? sticker.slotHeightCm * 10,
    sticker.shape,
    sticker.format,
    sticker.cut ? "cut" : "nocut",
    sticker.marginMm,
    sticker.gapCm,
    sticker.kaymaMm ?? 0,
    sticker.cutMode ?? "",
    sticker.pooled ? "pooled" : "",
  ].join(":");
}

function loadPreview(orderLineId: string, key: string): Promise<StickerPreviewJson | null> {
  let p = previewCache.get(key);
  if (!p) {
    p = fetch(STICKER_PDF_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ orderLineId, kind: "preview" }),
    })
      .then((r) => (r.ok ? (r.json() as Promise<StickerPreviewJson>) : null))
      .catch(() => null);
    previewCache.set(key, p);
  }
  return p;
}

/**
 * Board card of a sticker line: the sheet as printed (real marks, cells kept
 * clear, the artwork in every sticker, the traced cut line for «по контуру»).
 */
export function StickerSheetBoardPreview({ line, sticker }: { line: WorkshopBoardLine; sticker: StickerFacts }) {
  const { t } = useLanguageStore();
  const s = t.admin.stickerSheet;
  const pooled = sticker.pooled === true;
  const ordered = pooled ? stickerPooledFileOrder(line.files) : line.files;
  const fileId = ordered[0]?.id ?? null;
  // Pooled: the files, their copies and own sizes are part of the key (an edit re-orders / re-counts / resizes).
  const filesKey = pooled
    ? ordered.map((f) => `${f.id}*${f.copies}${f.stickerWidthMm != null ? `@${f.stickerWidthMm}x${f.stickerHeightMm}` : ""}`).join(",")
    : "";
  const cacheKey = fileId ? `${stickerPreviewCacheKey(line.orderLineId, fileId, sticker)}:${filesKey}` : null;
  const [preview, setPreview] = useState<{ key: string; data: StickerPreviewJson | null } | null>(null);
  const [page, setPage] = useState(0);
  const [showAllFiles, setShowAllFiles] = useState(false);
  useEffect(() => {
    if (!fileId || !cacheKey || isLegacyBoardLine(line.orderLineId)) return;
    let alive = true;
    void loadPreview(line.orderLineId, cacheKey).then((p) => {
      if (alive) setPreview({ key: cacheKey, data: p });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything the preview depends on
  }, [cacheKey]);
  const current = preview && preview.key === cacheKey ? preview.data : null;
  const traced = sticker.shape === "contour" && sticker.cut;
  const perFile = current?.files ?? (current ? [current] : []);
  const notes: Array<{ id: string; text: string }> = [];
  if (!pooled && line.files.length > 1) notes.push({ id: "files", text: s.multipleFiles(line.files.length) });
  if (perFile.some((f) => f.aspectMismatch)) notes.push({ id: "aspect", text: s.aspectMismatch });
  if (traced && perFile.some((f) => f.fallbackReason)) notes.push({ id: "fallback", text: s.tracedFallback });
  if (traced && perFile.some((f) => f.backgroundRemoved)) notes.push({ id: "bg", text: s.backgroundRemoved });
  if (traced && perFile.some((f) => f.thinPartsWidened)) notes.push({ id: "thin", text: s.thinPartsWidened });

  // Pooled: which design sits in each slot of the shown page. Mixed sizes: every page has its own stickers.
  const mixedPages = sticker.mixedPages;
  const slots = sticker.pagePlacements?.length ?? 0;
  const pageFiles = mixedPages
    ? mixedPages.map((p) => p.map((pl) => pl.fileId))
    : pooled
      ? stickerPooledPages(ordered, slots, sticker.pages ?? 0)
      : [];
  const pages = pooled ? Math.max(1, pageFiles.length) : 1;
  const shownPage = Math.min(page, pages - 1);
  const artById = new Map(perFile.map((f) => [f.fileId, { imageUrl: f.thumb, cutPathD: f.cutD }]));
  const cellArt = pooled
    ? (i: number) => {
        const id = pageFiles[shownPage]?.[i];
        return id ? (artById.get(id) ?? { imageUrl: null, cutPathD: null }) : null;
      }
    : undefined;
  const shownData = mixedPages ? { ...sticker, pagePlacements: mixedPages[shownPage] ?? [] } : sticker;
  const pieces = pooled ? stickerPooledPieces(ordered) : 0;
  // «Листов» pack: each file's sheets of the format (A4+: A4 halves), one design per sheet.
  const sheetsById = new Map((sticker.designSheets ?? []).map((d) => [d.id, d] as const));
  const listed = showAllFiles ? ordered : ordered.slice(0, 5);
  // Ready sheet: how many stickers the knife goes around (one design only, each file has its own number).
  const eachCount = traced && sticker.cutMode === "each" && !pooled ? (current?.cutCount ?? null) : null;
  return (
    <>
      <StickerSheetPreview
        data={shownData}
        imageUrl={current?.thumb ?? null}
        cutPathD={current?.cutD ?? null}
        cellArt={cellArt}
        maxHeightPx={96}
        className="basis-full"
      />
      {pooled && pages > 1 ? (
        <span className="flex basis-full items-center gap-1 text-[11px] text-gray-600" data-testid={`sticker-pages-${line.orderLineId}`}>
          <button
            type="button"
            className="rounded px-1 hover:bg-gray-100 disabled:opacity-30"
            disabled={shownPage === 0}
            onClick={() => setPage(shownPage - 1)}
            aria-label={s.pagePrev}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
          </button>
          {s.pageOf(shownPage + 1, pages)}
          <button
            type="button"
            className="rounded px-1 hover:bg-gray-100 disabled:opacity-30"
            disabled={shownPage >= pages - 1}
            onClick={() => setPage(shownPage + 1)}
            aria-label={s.pageNext}
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </span>
      ) : null}
      {pooled ? (
        <div className="basis-full text-[11px] text-gray-700" data-testid={`sticker-pooled-files-${line.orderLineId}`}>
          <p className="font-medium">{s.pooledSummary(ordered.length, pieces, sticker.printSheets)}</p>
          <ul className="mt-0.5 space-y-0.5">
            {listed.map((f) => (
              <li key={f.id} className="flex gap-1">
                <span className="min-w-0 flex-1 truncate" title={f.fileName}>
                  {f.fileName}
                </span>
                {sticker.bySheets && sheetsById.get(f.id) ? (
                  <span className="shrink-0 tabular-nums" data-testid="sticker-board-file-sheets">
                    {s.boardFileSheets(sheetsById.get(f.id)!.sheets, f.copies)}
                  </span>
                ) : (
                  <span className="shrink-0 tabular-nums">× {f.copies}</span>
                )}
              </li>
            ))}
          </ul>
          {ordered.length > 5 ? (
            <button type="button" className="mt-0.5 text-[11px] text-teal-700 underline" onClick={() => setShowAllFiles(!showAllFiles)}>
              {showAllFiles ? s.filesCollapse : s.filesShowAll(ordered.length)}
            </button>
          ) : null}
        </div>
      ) : null}
      {eachCount != null ? (
        <span className="basis-full text-[11px] text-gray-700" data-testid={`sticker-each-count-${line.orderLineId}`}>
          {s.eachCount(eachCount)}
        </span>
      ) : null}
      {notes.length > 0 ? (
        <div
          className="basis-full rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-900"
          data-testid={`sticker-notes-${line.orderLineId}`}
        >
          {notes.map((n) => (
            <p key={n.id} data-testid={n.id === "fallback" ? `sticker-traced-fallback-${line.orderLineId}` : `sticker-note-${n.id}-${line.orderLineId}`}>
              {n.text}
            </p>
          ))}
        </div>
      ) : null}
      {sticker.perSheetChanged ? (
        <span className="basis-full text-[10px] text-amber-800">
          {s.perSheetChanged(sticker.printPerSheet, sticker.printSheets)}
        </span>
      ) : null}
    </>
  );
}

function clickDownload(url: string, fileName: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * «Печать» (Ricoh PDF, one page per sheet) and «Рез» (CameraCut PDF, one
 * page) of a sticker line; print-only lines get «Печать» alone. A PRINT
 * download moves a waiting line to «Печатается», as the business-card sheet does.
 */
export function StickerSheetDownloadButtons({
  line,
  cut,
  held,
  onPrinted,
}: {
  line: WorkshopBoardLine;
  cut: boolean;
  /** «Нужен макет»: nothing to print until the file is replaced. */
  held: boolean;
  onPrinted: () => Promise<void>;
}) {
  const { t } = useLanguageStore();
  const s = t.admin.stickerSheet;
  const [busy, setBusy] = useState<"print" | "cut" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function download(kind: "print" | "cut"): Promise<void> {
    setBusy(kind);
    setError(null);
    try {
      const res = await fetch(STICKER_PDF_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ orderLineId: line.orderLineId, kind }),
      });
      const body = (await res.json().catch(() => null)) as { downloadUrl?: string; fileName?: string; message?: string } | null;
      if (!res.ok || !body?.downloadUrl || !body.fileName) {
        setError(body?.message ?? s.downloadFailed);
        return;
      }
      clickDownload(body.downloadUrl, body.fileName);
      if (kind === "print") await onPrinted();
    } catch {
      setError(s.downloadFailed);
    } finally {
      setBusy(null);
    }
  }

  // Why the buttons cannot be used (shown as the tooltip and under them).
  const pooled = line.facts.kind === "sheet_product" && line.facts.data.sticker?.pooled === true;
  const blocked =
    line.files.length === 0
      ? s.noFile
      : !pooled && line.files.length > 1
        ? s.multipleFiles(line.files.length)
        : held
          ? t.layoutIssue.sheetDownloadHeld
          : null;
  const btn = (kind: "print" | "cut", label: string, title: string) => (
    // The wrapper keeps the tooltip on a disabled button (disabled buttons get no pointer events).
    <span title={blocked ?? title} className="inline-flex">
      <Button
        variant="outline"
        size="sm"
        type="button"
        disabled={busy !== null || blocked != null}
        title={blocked ?? title}
        data-testid={`sticker-sheet-${kind}-${line.orderLineId}`}
        onClick={() => void download(kind)}
        className="h-7 px-2 text-xs disabled:pointer-events-none"
      >
        {busy === kind ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
        {busy === kind ? s.building : label}
      </Button>
    </span>
  );

  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {btn("print", s.downloadPrint, cut ? s.printTitle : s.printTitleNoCut)}
        {cut ? btn("cut", s.downloadCut, pooled ? s.cutTitlePooled : s.cutTitle) : null}
      </div>
      {blocked ? <p className="mt-1 text-[11px] text-amber-800">{blocked}</p> : null}
      {error ? <p className="mt-1 text-[11px] text-red-600">{error}</p> : null}
    </>
  );
}
