"use client";

/**
 * Dialog of the sublimation sheet batchers on the workshop board (mugs on A4,
 * pillows on A3): what will be assembled → progress → result. The caller
 * computes its snapshot and passes the texts, the numbers and the runner;
 * the board is refreshed by the parent through `onClose(didWork)`.
 * A single leftover print is a valid sheet, so the start threshold is 1.
 * A runner that hands over warnings (mugs: turned or letterboxed files) waits
 * here before the download: the operator downloads anyway or cancels.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useLanguageStore } from "@/stores/useLanguageStore";
import { Send, X, Loader2, CheckCircle2, AlertTriangle } from "lucide-react";
import type { MugBatchProgress, MugBatchRunResult, SheetTileWarning } from "@/lib/workshopBoard/runSheetSectionBatch";
import { sheetTileWarningText } from "@/lib/workshopBoard/sheetTileWarningText";
import { downloadBlob } from "@/lib/notebook/composeNotebookBatchPng";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";

export interface SheetSectionBatchModalProps {
  titleId: string;
  /** Texts that name the product; progress, buttons and errors are shared. */
  copy: {
    title: string;
    fresh: string;
    skipped: string;
    sheets: string;
    geometryHint: string;
    needMore: string;
    aspectWarnings: (count: number) => string;
    /** Mugs: prints that got no label tab. */
    unlabeled?: (count: number) => string;
  };
  /** Prints that will be assembled. */
  freshCount: number;
  hasSkipped: boolean;
  /** Extra block above the buttons (lines that are left out). */
  notice?: ReactNode;
  /** `confirm`: shows the warnings before the download; resolves true = download anyway. */
  run: (
    onProgress: (p: MugBatchProgress) => void,
    confirm: (warnings: readonly SheetTileWarning[]) => Promise<boolean>,
  ) => Promise<MugBatchRunResult>;
  /**
   * Called when the modal should close. `didWork === true` iff at least one
   * sheet was generated / status flipped — the parent uses this to decide
   * whether to refresh the board.
   */
  onClose: (didWork: boolean) => void;
}

type Phase =
  | { kind: "ready" }
  | { kind: "running"; progress: MugBatchProgress }
  /** Sheets are ready, nothing downloaded or marked: the operator reads the warnings. */
  | { kind: "confirm"; warnings: readonly SheetTileWarning[] }
  | { kind: "done"; result: MugBatchRunResult }
  /** Stopped before anything was printed or marked. */
  | { kind: "stopped" };

export function SheetSectionBatchModal({
  titleId,
  copy: own,
  freshCount,
  hasSkipped,
  notice,
  run,
  onClose,
}: SheetSectionBatchModalProps) {
  useBodyScrollLock();
  const { t, locale } = useLanguageStore();

  const [phase, setPhase] = useState<Phase>({ kind: "ready" });
  const didWorkRef = useRef(false);
  /** Answers the runner's question about the warnings (null when none is asked). */
  const answerRef = useRef<((downloadAnyway: boolean) => void) | null>(null);

  const canStart = freshCount >= 1 && phase.kind === "ready";
  const isRunning = phase.kind === "running";
  const isConfirming = phase.kind === "confirm";
  const isDone = phase.kind === "done" || phase.kind === "stopped";
  const runText = t.pillows.run;

  const answer = useCallback((downloadAnyway: boolean) => {
    const reply = answerRef.current;
    answerRef.current = null;
    if (!reply) return;
    if (downloadAnyway) setPhase({ kind: "running", progress: { stage: "checking", current: 0, total: 1 } });
    reply(downloadAnyway);
  }, []);

  const confirmWarnings = useCallback(
    (warnings: readonly SheetTileWarning[]) =>
      new Promise<boolean>((resolve) => {
        answerRef.current = resolve;
        setPhase({ kind: "confirm", warnings });
      }),
    [],
  );

  // Closed while asking (unmount): the run stops, nothing is printed.
  useEffect(() => () => answerRef.current?.(false), []);

  const close = useCallback(() => {
    if (isRunning) return; // never close mid-run
    if (isConfirming) {
      answer(false); // = «Отмена»: the run ends with nothing printed
      return;
    }
    onClose(didWorkRef.current);
  }, [isRunning, isConfirming, answer, onClose]);

  // Esc + overlay click (disabled while running).
  useEffect(() => {
    const handler = (e: KeyboardEvent): void => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [close]);

  // Closing the tab mid-run would lose the file or its history copy.
  useEffect(() => {
    if (!isRunning) return;
    const warn = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isRunning]);

  const handleStart = useCallback(async (): Promise<void> => {
    if (!canStart) return;
    setPhase({
      kind: "running",
      progress: {
        stage: "fetching",
        current: 0,
        total: freshCount,
      },
    });
    try {
      const result = await run((progress) => setPhase({ kind: "running", progress }), confirmWarnings);
      if (result.sheetsGenerated > 0 || result.statusesUpdated > 0 || result.leftOut.some((l) => l.reason === "changed")) {
        didWorkRef.current = true;
      }
      setPhase({ kind: "done", result });
    } catch (error) {
      // The board could not be re-read (or an unexpected failure): nothing was printed.
      console.error("sheet batch threw:", error);
      setPhase({ kind: "stopped" });
    }
  }, [canStart, run, freshCount, confirmWarnings]);

  const progressPct = useMemo(() => {
    if (phase.kind !== "running") return 0;
    const { current, total } = phase.progress;
    if (total <= 0) return 0;
    return Math.min(100, Math.round((current / total) * 100));
  }, [phase]);

  const stageLabel = (() => {
    if (phase.kind !== "running") return "";
    const copy = t.workshopBoard;
    switch (phase.progress.stage) {
      case "checking":
        return runText.checking;
      case "uploading":
        return runText.uploading(phase.progress.current + 1, phase.progress.total);
      case "fetching":
        return copy.sendMugSectionProgressFetch(
          phase.progress.current,
          phase.progress.total,
        );
      case "composing":
        return copy.sendMugSectionProgressCompose(
          phase.progress.current,
          phase.progress.total,
        );
      case "updating-status":
        return copy.sendMugSectionProgressStatus(
          phase.progress.current,
          phase.progress.total,
        );
      case "done":
        return copy.sendMugSectionDone;
      default:
        return "";
    }
  })();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="absolute inset-0 touch-none bg-black/50" />
      <div className="relative bg-white rounded-2xl shadow-xl max-w-md w-full p-6 text-gray-900">
        <button
          type="button"
          onClick={close}
          disabled={isRunning}
          className="absolute right-3 top-3.5 inline-flex h-10 w-10 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600 disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={t.workshopBoard.sendMugSectionClose}
        >
          <X className="w-5 h-5" />
        </button>

        {/* Title wraps before the close button (40 px tap target, aligned to its first line). */}
        <div className="mb-5 flex items-start gap-2 pr-10">
          <Send className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <h2 id={titleId} className="min-w-0 text-lg font-bold leading-snug [overflow-wrap:anywhere]">
            {own.title}
          </h2>
        </div>

        {/* ── Stats (ready + running + done share them) */}
        <div className="space-y-2 mb-5 text-sm">
          <StatRow
            label={own.fresh}
            tone="amber"
          />
          {hasSkipped && (
            <StatRow
              label={own.skipped}
              tone="gray"
            />
          )}
          <StatRow
            label={own.sheets}
            tone="indigo"
          />
        </div>

        <p className="mb-5 text-xs text-gray-500">
          {own.geometryHint}
        </p>

        {notice}

        {/* ── Running: progress bar */}
        {isRunning && (
          <div className="mb-5">
            <div className="mb-1 flex items-center gap-2 text-xs text-gray-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {stageLabel}
            </div>
            <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
              <div
                className="h-full bg-amber-500 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {phase.kind === "stopped" && (
          <p className="mb-5 flex items-start gap-2 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden />
            {runText.reloadFailed}
          </p>
        )}
        {phase.kind === "confirm" && (
          <div
            data-testid="sheet-batch-warnings"
            className="mb-5 max-h-[50vh] overflow-y-auto rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"
          >
            <p className="flex items-start gap-2 font-semibold text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
              {runText.warningsTitle}
            </p>
            <p className="mt-1 text-xs text-amber-900/90">{runText.warningsIntro}</p>
            <ul className="mt-2 space-y-1.5 text-xs text-amber-900">
              {phase.warnings.map((w) => (
                <li key={`${w.orderLineId}|${w.fileId}|${w.kind}`} className="[overflow-wrap:anywhere]">
                  <span className="font-semibold">
                    №{w.orderNumber} · {w.fileName}
                  </span>
                  : {sheetTileWarningText(w, runText, locale)}
                </li>
              ))}
            </ul>
          </div>
        )}
        {phase.kind === "done" && <BatchResult result={phase.result} aspectWarnings={own.aspectWarnings} unlabeled={own.unlabeled} />}

        {/* ── Actions */}
        <div className="flex gap-2">
          {isConfirming && (
            <>
              <Button variant="outline" className="flex-1" onClick={() => answer(false)}>
                {t.workshopBoard.sendMugSectionCancel}
              </Button>
              <Button className="flex-1" onClick={() => answer(true)} data-testid="sheet-batch-download-anyway">
                <Send className="w-4 h-4" />
                {runText.downloadAnyway}
              </Button>
            </>
          )}
          {!isDone && !isConfirming && (
            <Button
              variant="outline"
              className="flex-1"
              onClick={close}
              disabled={isRunning}
            >
              {t.workshopBoard.sendMugSectionCancel}
            </Button>
          )}
          {!isDone && !isConfirming && (
            <Button
              className="flex-1"
              onClick={handleStart}
              disabled={!canStart}
            >
              {isRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {t.workshopBoard.sendMugSectionStart}
            </Button>
          )}
          {isDone && (
            <Button
              variant="outline"
              className="w-full"
              onClick={close}
            >
              {t.workshopBoard.sendMugSectionClose}
            </Button>
          )}
        </div>

        {/* Edge: fresh = 0 (shouldn't normally be reachable because the CTA is
         *   disabled, but we handle anyway if the operator opens via keyboard). */}
        {freshCount === 0 && !isDone && (
          <p className="mt-3 text-xs text-amber-600">
            {own.needMore}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * What happened: green when something was printed, red when nothing was. Each
 * fact has its own line — the download, the statuses, the history — and every
 * line that was left out is named with its reason.
 */
function BatchResult({
  result,
  aspectWarnings,
  unlabeled,
}: {
  result: MugBatchRunResult;
  aspectWarnings: (count: number) => string;
  unlabeled?: (count: number) => string;
}) {
  const { t } = useLanguageStore();
  const s = t.pillows.run;
  const nothing: boolean = result.sheetsGenerated === 0;
  const saved: number = result.files.filter((f) => f.history === "saved").length;
  if (result.cancelled) {
    return (
      <p
        data-testid="sheet-batch-result"
        className="mb-5 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"
      >
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
        {s.cancelled}
      </p>
    );
  }
  const warnings: string[] = [
    ...(result.sheetsFailed > 0 ? [s.pdfFailed] : []),
    ...(result.statusesFailed > 0 ? [s.statusesFailed(result.statusesFailed)] : []),
    ...(result.aspectWarnings > 0 ? [aspectWarnings(result.aspectWarnings)] : []),
    ...(unlabeled && result.unlabeledTiles > 0 ? [unlabeled(result.unlabeledTiles)] : []),
    ...result.files.flatMap((f) =>
      f.history === "too_big" ? [s.historyTooBig(f.fileName)] : f.history === "failed" ? [s.historyFailed(f.fileName)] : [],
    ),
  ];
  const Icon = nothing ? AlertTriangle : CheckCircle2;
  return (
    <div
      data-testid="sheet-batch-result"
      className={`mb-5 max-h-[50vh] overflow-y-auto rounded-xl border p-3 text-sm ${nothing ? "border-red-100 bg-red-50" : "border-emerald-100 bg-emerald-50"}`}
    >
      <div className="flex items-start gap-2">
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${nothing ? "text-red-600" : "text-emerald-600"}`} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className={`font-medium ${nothing ? "text-red-900" : "text-emerald-900"}`}>
            {nothing ? t.workshopBoard.sendMugSectionFailedTitle : t.workshopBoard.sendMugSectionDone}
          </p>
          {!nothing && (
            <ul className="mt-1 space-y-0.5 text-xs text-emerald-800/90">
              <li>{s.downloaded(result.sheetsGenerated, result.files.length)}</li>
              <li>{t.workshopBoard.sendMugSectionResultStatuses(result.statusesUpdated)}</li>
              {saved > 0 && <li>{s.historySaved(saved)}</li>}
            </ul>
          )}
          {warnings.length > 0 && (
            <ul className="mt-1.5 space-y-0.5 text-xs text-amber-700">
              {warnings.map((w) => (
                <li key={w} className="flex items-start gap-1 [overflow-wrap:anywhere]">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                  <span>{w}</span>
                </li>
              ))}
            </ul>
          )}
          {result.leftOut.length > 0 && (
            <div className="mt-2 text-xs text-amber-900" data-testid="sheet-batch-left-out">
              <p className="font-semibold">{s.leftOutTitle}</p>
              <ul className="mt-0.5 space-y-0.5">
                {result.leftOut.map((l) => (
                  <li key={l.orderLineId} className="[overflow-wrap:anywhere]">
                    №{l.orderNumber}
                    {l.fileName ? ` · ${l.fileName}` : ""}: {s.leftOut[l.reason]}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.files.length > 1 && (
            <div className="mt-2 text-xs text-gray-700">
              <p>{s.downloadAgain}</p>
              <ul className="mt-0.5 space-y-0.5">
                {result.files.map((f) => (
                  <li key={f.fileName}>
                    <button
                      type="button"
                      className="text-left font-medium text-blue-700 underline-offset-2 [overflow-wrap:anywhere] hover:underline"
                      onClick={() => downloadBlob(f.blob, f.fileName)}
                    >
                      {f.fileName}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatRow({
  label,
  tone,
}: {
  label: string;
  tone: "amber" | "gray" | "indigo";
}) {
  const toneClass =
    tone === "amber"
      ? "bg-amber-50 text-amber-800 border-amber-100"
      : tone === "indigo"
        ? "bg-indigo-50 text-indigo-800 border-indigo-100"
        : "bg-gray-50 text-gray-600 border-gray-200";
  return (
    <div className={`rounded-lg border px-3 py-2 ${toneClass}`}>{label}</div>
  );
}
