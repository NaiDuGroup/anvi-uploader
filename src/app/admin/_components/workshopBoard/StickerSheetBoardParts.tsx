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
}

/** One request per line + file for the whole page life (board polls re-render the cards). */
const previewCache = new Map<string, Promise<StickerPreviewJson | null>>();

function loadPreview(orderLineId: string, fileId: string): Promise<StickerPreviewJson | null> {
  const key = `${orderLineId}:${fileId}`;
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
  const fileId = line.files[0]?.id ?? null;
  const [preview, setPreview] = useState<StickerPreviewJson | null>(null);
  useEffect(() => {
    if (!fileId || isLegacyBoardLine(line.orderLineId)) return;
    let alive = true;
    void loadPreview(line.orderLineId, fileId).then((p) => {
      if (alive) setPreview(p);
    });
    return () => {
      alive = false;
    };
  }, [line.orderLineId, fileId]);
  return (
    <>
      <StickerSheetPreview
        data={sticker}
        imageUrl={preview?.thumb ?? null}
        cutPathD={preview?.cutD ?? null}
        maxHeightPx={96}
        className="basis-full"
      />
      {sticker.shape === "contour" && sticker.cut && preview?.fallbackReason ? (
        <span className="basis-full text-[10px] text-amber-800" data-testid={`sticker-traced-fallback-${line.orderLineId}`}>
          {t.admin.stickerSheet.tracedFallback}
        </span>
      ) : null}
      {sticker.perSheetChanged ? (
        <span className="basis-full text-[10px] text-amber-800">
          {t.admin.stickerSheet.perSheetChanged(sticker.printPerSheet, sticker.printSheets)}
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

  const btn = (kind: "print" | "cut", label: string, title: string) => (
    <Button
      variant="outline"
      size="sm"
      type="button"
      disabled={busy !== null || held}
      title={held ? t.layoutIssue.sheetDownloadHeld : title}
      data-testid={`sticker-sheet-${kind}-${line.orderLineId}`}
      onClick={() => void download(kind)}
      className="h-7 px-2 text-xs"
    >
      {busy === kind ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Download className="h-3.5 w-3.5" aria-hidden />}
      {busy === kind ? s.building : label}
    </Button>
  );

  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {btn("print", s.downloadPrint, s.printTitle)}
        {cut ? btn("cut", s.downloadCut, s.cutTitle) : null}
      </div>
      {held ? <p className="mt-1 text-[11px] text-amber-800">{t.layoutIssue.sheetDownloadHeld}</p> : null}
      {error ? <p className="mt-1 text-[11px] text-red-600">{error}</p> : null}
    </>
  );
}
