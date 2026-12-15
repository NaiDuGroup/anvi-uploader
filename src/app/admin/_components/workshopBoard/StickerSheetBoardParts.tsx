"use client";

import { useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StickerSheetPreview } from "@/components/orders/StickerSheetPreview";
import type { WorkshopBoardLine, SheetProductLineFacts } from "@/lib/workshopBoard/types";
import { isLegacyBoardLine } from "@/lib/workshopBoard/lineStatusClient";
import { useLanguageStore } from "@/stores/useLanguageStore";

const STICKER_PDF_URL = "/api/workshop-board/sticker-sheet-pdf";

type StickerFacts = NonNullable<SheetProductLineFacts["sticker"]>;

interface StickerPreviewJson {
  fileId: string;
  thumb: string | null;
  cutD: string | null;
  fallbackReason: string | null;
  thinPartsWidened?: boolean;
  backgroundRemoved?: boolean;
  aspectMismatch?: boolean;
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
  ].join(":");
}

function loadPreview(orderLineId: string, fileId: string, sticker: StickerFacts): Promise<StickerPreviewJson | null> {
  const key = stickerPreviewCacheKey(orderLineId, fileId, sticker);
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
  const fileId = line.files[0]?.id ?? null;
  const cacheKey = fileId ? stickerPreviewCacheKey(line.orderLineId, fileId, sticker) : null;
  const [preview, setPreview] = useState<{ key: string; data: StickerPreviewJson | null } | null>(null);
  useEffect(() => {
    if (!fileId || !cacheKey || isLegacyBoardLine(line.orderLineId)) return;
    let alive = true;
    void loadPreview(line.orderLineId, fileId, sticker).then((p) => {
      if (alive) setPreview({ key: cacheKey, data: p });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds everything the preview depends on
  }, [cacheKey]);
  const current = preview && preview.key === cacheKey ? preview.data : null;
  const traced = sticker.shape === "contour" && sticker.cut;
  const notes: Array<{ id: string; text: string }> = [];
  if (line.files.length > 1) notes.push({ id: "files", text: s.multipleFiles(line.files.length) });
  if (current?.aspectMismatch) notes.push({ id: "aspect", text: s.aspectMismatch });
  if (traced && current?.fallbackReason) notes.push({ id: "fallback", text: s.tracedFallback });
  if (traced && current?.backgroundRemoved) notes.push({ id: "bg", text: s.backgroundRemoved });
  if (traced && current?.thinPartsWidened) notes.push({ id: "thin", text: s.thinPartsWidened });
  return (
    <>
      <StickerSheetPreview
        data={sticker}
        imageUrl={current?.thumb ?? null}
        cutPathD={current?.cutD ?? null}
        maxHeightPx={96}
        className="basis-full"
      />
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
  const blocked =
    line.files.length === 0
      ? s.noFile
      : line.files.length > 1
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
        {cut ? btn("cut", s.downloadCut, s.cutTitle) : null}
      </div>
      {blocked ? <p className="mt-1 text-[11px] text-amber-800">{blocked}</p> : null}
      {error ? <p className="mt-1 text-[11px] text-red-600">{error}</p> : null}
    </>
  );
}
