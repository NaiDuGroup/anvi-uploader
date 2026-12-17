import type { TranslationDictionary } from "@/lib/i18n/types";
import type { BatchRunResult } from "./runNotebookSectionBatch";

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
  >,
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
  ];
  return { done, warnings };
}
