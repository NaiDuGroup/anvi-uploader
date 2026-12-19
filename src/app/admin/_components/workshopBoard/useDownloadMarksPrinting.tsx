"use client";

import { useCallback, useState } from "react";
import { markLinesPrinting } from "@/lib/workshopBoard/lineStatusClient";
import { boardLinesByKey, waitingLinesToMarkPrinting } from "@/lib/workshopBoard/downloadMarksPrinting";
import type { WorkshopBoardLine } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { useWorkshopBoardStore } from "@/stores/useWorkshopBoardStore";

export interface DownloadMovedResult {
  /** Lines moved to «Печатается». */
  lines: number;
  /** Orders whose status write was refused («Ждёт цены», wrong phase…) or failed. */
  failedOrders: number;
}

/**
 * Layout modals (ШФ roll, VATMAN sheets, «Раскладка резки» PRINT): after a
 * file was built and handed to the browser, the waiting lines on it go to
 * «Печатается» (`downloadMarksPrinting.ts`) and the board refreshes, as after
 * the UV-DTF film. Statuses are read from the board's latest data, not from the
 * modal's copy of the group. Never throws: the download already happened.
 */
export function useDownloadMarksPrinting(): {
  moved: DownloadMovedResult | null;
  markDownloaded: (lines: readonly WorkshopBoardLine[]) => Promise<void>;
} {
  const [moved, setMoved] = useState<DownloadMovedResult | null>(null);
  const markDownloaded = useCallback(async (lines: readonly WorkshopBoardLine[]) => {
    const board = useWorkshopBoardStore.getState();
    const toPrinting = waitingLinesToMarkPrinting(lines, boardLinesByKey(board.data));
    if (toPrinting.length === 0) return;
    try {
      const r = await markLinesPrinting(toPrinting);
      // Several downloads in one modal session add up.
      setMoved((prev) => ({
        lines: (prev?.lines ?? 0) + r.linesUpdated,
        failedOrders: (prev?.failedOrders ?? 0) + r.failed,
      }));
      if (r.updated > 0) await useWorkshopBoardStore.getState().fetch(true).catch(() => {});
    } catch (e) {
      console.error("layout download: line status write failed", e);
    }
  }, []);
  return { moved, markDownloaded };
}

/** «В «Печатается»: N строк» / «Статус не обновлён у заказов: N» under a layout's download button. */
export function DownloadMovedNotice({ moved, className }: { moved: DownloadMovedResult | null; className?: string }) {
  const { t } = useLanguageStore();
  if (!moved || (moved.lines === 0 && moved.failedOrders === 0)) return null;
  return (
    <div data-testid="layout-download-moved" className={className ?? "space-y-0.5 text-[12px]"}>
      {moved.lines > 0 && <p className="text-emerald-700">{t.uv.workshop.filmLinesPrinting(moved.lines)}</p>}
      {moved.failedOrders > 0 && <p className="text-red-600">{t.uv.workshop.filmStatusesFailed(moved.failedOrders)}</p>}
    </div>
  );
}
