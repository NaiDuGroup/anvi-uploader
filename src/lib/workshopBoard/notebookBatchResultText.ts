import type { TranslationDictionary } from "@/lib/i18n/types";
import type { NotebookTileWarning } from "@/lib/notebook/notebookBatchPlan";
import type { BatchRunResult } from "./runNotebookSectionBatch";

type TileWarningCopy = Pick<
  TranslationDictionary["workshopBoard"],
  "nbTileTurned" | "nbTileFitted" | "nbTileLowDpi" | "nbTileOtherSize"
>;

/** What to tell the operator about one cover of a notebook batch (board modal, manual tool). */
export function notebookTileWarningTexts(warnings: readonly NotebookTileWarning[], copy: TileWarningCopy): string[] {
  return warnings.map((w) => {
    switch (w.kind) {
      case "turned":
        return copy.nbTileTurned;
      case "fitted":
        return copy.nbTileFitted(w.marginMm);
      case "low_resolution":
        return copy.nbTileLowDpi(w.dpi);
      default:
        return copy.nbTileOtherSize(w.widthCm, w.heightCm, w.refWidthCm, w.refHeightCm);
    }
  });
}

export interface NotebookBatchResultText {
  /** What landed: the download, the history copies, the statuses. */
  done: string[];
  /** What misfired, each with its own reason and count. */
  warnings: string[];
}

/**
 * Result lines of the notebook «Собрать» modal (QA 2026-12-17): a PNG that
 * was downloaded but not saved to the history is said once, as on the mug
 * sheets («В историю не сохранён… Сохраните скачанный файл у себя»); files
 * that did not download and layouts that were not built are counted apart.
 * Then each line left out (a PDF cover) and each cover to check (turned,
 * fitted whole, low resolution, another size), by order number and file.
 */
export function notebookBatchResultText(
  result: BatchRunResult,
  copy: Pick<
    TranslationDictionary["workshopBoard"],
    | "sendNotebookSectionResultGenerated"
    | "sendNotebookSectionResultHistorySaved"
    | "sendNotebookSectionResultStatuses"
    | "sendNotebookSectionResultFilesFailed"
    | "sendNotebookSectionResultLayoutsFailed"
    | "sendNotebookSectionResultStatusesFailed"
    | "sendNotebookSectionResultHistoryFailed"
    | "sendNotebookSectionLeftOut"
  > &
    TileWarningCopy,
): NotebookBatchResultText {
  const saved: number = Math.max(0, result.batchesGenerated - result.uploadFailures);
  const done: string[] = [
    copy.sendNotebookSectionResultGenerated(result.batchesGenerated),
    ...(saved > 0 ? [copy.sendNotebookSectionResultHistorySaved(saved)] : []),
    copy.sendNotebookSectionResultStatuses(result.statusesUpdated),
  ];
  const warnings: string[] = [
    ...(result.fetchFailures > 0 ? [copy.sendNotebookSectionResultFilesFailed(result.fetchFailures)] : []),
    ...(result.batchesFailed > 0 ? [copy.sendNotebookSectionResultLayoutsFailed(result.batchesFailed)] : []),
    ...(result.statusesFailed > 0 ? [copy.sendNotebookSectionResultStatusesFailed(result.statusesFailed)] : []),
    ...(result.uploadFailures > 0 ? [copy.sendNotebookSectionResultHistoryFailed(result.uploadFailures)] : []),
    ...result.leftOut.map((l) => copy.sendNotebookSectionLeftOut(l.orderNumber, l.fileName, l.reason)),
    ...result.tileNotices.map(
      (n) =>
        `#${n.orderNumber} · ${n.fileName}${n.copies > 1 ? ` ×${n.copies}` : ""}: ${notebookTileWarningTexts(n.warnings, copy).join(" · ")}`,
    ),
  ];
  return { done, warnings };
}
