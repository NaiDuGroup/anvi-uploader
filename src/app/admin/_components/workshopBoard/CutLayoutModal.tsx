"use client";

import { BodyPortal } from "@/components/BodyPortal";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2, RefreshCw, Scissors, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBodyScrollLock } from "@/hooks/useBodyScrollLock";
import { analyticContourPath, pathToSvgD } from "@/lib/largeFormat/contourGeometry";
import type { LfContourCutInput } from "@/lib/largeFormat/lfContourCutTypes";
import {
  defaultPickedLineIds,
  heldForLayoutCount,
  lfPlannerLines,
  lineIdsFromKey,
  pickedLineIdsKey,
} from "@/lib/workshopBoard/productionPick";
import { LineSelectionPanel } from "../LayoutPlannerModal";
import type { WorkshopBoardGroup } from "@/lib/workshopBoard/types";
import { useLanguageStore } from "@/stores/useLanguageStore";
import type { TranslationDictionary } from "@/lib/i18n/types";
import { DownloadMovedNotice, useDownloadMarksPrinting } from "./useDownloadMarksPrinting";

type CutT = TranslationDictionary["workshopBoard"]["cutLayout"];

const CUT_FRAME_URL = "/api/workshop-board/cut-frame-pdf";
const FRAME_LENGTH_MIN_MM = 200;
const FRAME_LENGTH_MAX_MM = 5000;

interface PlanLine {
  id: string;
  orderNumber: number;
  widthMm: number;
  heightMm: number;
  cut: LfContourCutInput;
}

interface PlanFrame {
  index: number;
  label: string;
  /** This frame's page length (the last frame is cut short). */
  lengthMm: number;
  groups: Array<{ orderNumber: number; xMm: number; yMm: number; widthMm: number; heightMm: number }>;
  placements: Array<{ orderLineId: string; fileId?: string; xMm: number; yMm: number; widthMm: number; heightMm: number; rotated: boolean }>;
}

/** Per file of the plan (lazy «contours» request): thumbnail + traced cut line (piece-local mm). */
interface FilePreview {
  fileId: string;
  fileName: string;
  thumb: string | null;
  cutD: string | null;
  fallbackReason: string | null;
  thinPartsWidened?: boolean;
  backgroundRemoved?: boolean;
  aspectMismatch?: boolean;
}

interface CutPlan {
  frameWidthMm: number;
  frameLengthMm: number;
  keepOutMm: number;
  unplacedCount: number;
  lines: PlanLine[];
  frames: PlanFrame[];
}

async function postCutFrame<T>(body: Record<string, unknown>, c: CutT): Promise<T> {
  const res = await fetch(CUT_FRAME_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string; message?: string }) | null;
  // `message`: the server's Russian text (missing file, too many frames).
  if (!res.ok || !data) throw new Error(data?.message ?? cutErrorText(data?.error, c));
  return data;
}

function cutErrorText(code: string | undefined, c: CutT): string {
  switch (code) {
    case "line_needs_layout":
      return c.errLineNeedsLayout;
    case "line_not_contour_cut":
      return c.errNotContourCut;
    case "line_not_found":
      return c.errLineNotFound;
    case "frame_not_found":
      return c.errFrameNotFound;
    default:
      return code && code.length < 200 ? c.errBuildCode(code) : c.errBuild;
  }
}

function clickDownload(url: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * SVG preview of one frame: keep-out, marks, order boxes, every piece's
 * artwork thumbnail and its real cut line — traced (from the «contours»
 * request) or the analytic rectangle / rounded one. A traced line whose file
 * has no transparency is cut as a rectangle: drawn with an amber frame.
 */
function FramePreview({
  plan,
  frame,
  lines,
  previews,
  c,
}: {
  plan: CutPlan;
  frame: PlanFrame;
  lines: Map<string, PlanLine>;
  previews: Map<string, FilePreview> | null;
  c: CutT;
}) {
  const W = plan.frameWidthMm;
  const H = frame.lengthMm;
  const k = plan.keepOutMm;
  // Analytic cut line per line (piece-local), computed once.
  const analytic = useMemo(() => {
    const m = new Map<string, string>();
    for (const l of lines.values()) m.set(l.id, pathToSvgD(analyticContourPath(l.widthMm, l.heightMm, l.cut, "cut")));
    return m;
  }, [lines]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={c.frameAria(frame.label)}>
      <rect x={0} y={0} width={W} height={H} fill="#fff" stroke="#9ca3af" strokeWidth={1} />
      <rect x={k} y={k} width={W - 2 * k} height={H - 2 * k} fill="none" stroke="#e5e7eb" strokeWidth={1} strokeDasharray="6 4" />
      {[
        [10, 10],
        [W - 10, 10],
        [10, H - 10],
        [W - 10, H - 10],
      ].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x! - 4.5} y={y! - 4.5} width={9} height={9} fill="#ffff00" />
          <circle cx={x} cy={y} r={2.5} fill="#1d1d1b" />
        </g>
      ))}
      {frame.groups.map((g, i) => (
        <g key={i}>
          <rect x={g.xMm} y={g.yMm} width={g.widthMm} height={g.heightMm} fill="none" stroke="#9ca3af" strokeWidth={0.8} />
          <text x={g.xMm} y={Math.max(8, g.yMm - 1.5)} fontSize={9} fill="#374151">
            #{g.orderNumber}
          </text>
        </g>
      ))}
      {frame.placements.map((p, i) => {
        const line = lines.get(p.orderLineId);
        if (!line) return null;
        const pv = p.fileId ? previews?.get(p.fileId) : undefined;
        const traced = line.cut.shape === "traced";
        const fallback = traced && pv != null && pv.cutD == null;
        // Piece-local (artwork) → page: rotated = turned 90° clockwise, (u, v) → (x + H − v, y + u).
        const transform = p.rotated
          ? `translate(${p.xMm + line.heightMm} ${p.yMm}) rotate(90)`
          : `translate(${p.xMm} ${p.yMm})`;
        const d = pv?.cutD ?? analytic.get(line.id) ?? "";
        return (
          <g key={i} transform={transform} data-testid={fallback ? "cut-layout-piece-fallback" : undefined}>
            {pv?.thumb ? (
              <image href={pv.thumb} x={0} y={0} width={line.widthMm} height={line.heightMm} preserveAspectRatio="none" />
            ) : null}
            {fallback ? (
              <rect x={-1.5} y={-1.5} width={line.widthMm + 3} height={line.heightMm + 3} fill="none" stroke="#f59e0b" strokeWidth={1.2} strokeDasharray="3 2" />
            ) : null}
            <path
              d={d}
              fill={pv?.thumb ? "none" : "#fde2e4"}
              stroke="#e30613"
              strokeWidth={1}
              strokeDasharray={traced && !pv ? "3 2" : undefined}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        );
      })}
      <text x={W / 2} y={H - 8} fontSize={10} textAnchor="middle" fontWeight={700} fill="#111827">
        {frame.label}
      </text>
    </svg>
  );
}

/**
 * «Раскладка резки»: ORACAL MATT / GLOSS stickers with contour cut on 370 mm
 * frames for the Purcell (CameraCut). The ticked lines of all orders of the
 * group are planned together (one stream, the last frame cut short); the
 * plan comes from the server (the same one the PDFs use). Every frame gives
 * a PRINT and a CUT pdf. On the roll the frames are tiles of the family
 * roll layout («Собрать макет»).
 */
export function CutLayoutModal({ group, onClose }: { group: WorkshopBoardGroup; onClose: () => void }) {
  useBodyScrollLock(true);
  const c = useLanguageStore().t.workshopBoard.cutLayout;
  const lines = useMemo(() => lfPlannerLines(group.lines).filter((l) => l.facts.kind === "lf" && l.facts.data.contourCut), [group.lines]);
  const held = heldForLayoutCount(group.lines);
  // Ticked lines: the same default as «Собрать макет» (not printing / printed yet) —
  // frame numbers depend on the ticked lines, so they match the printed roll.
  const defaultIds = useMemo(() => defaultPickedLineIds(lines), [lines]);
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => defaultIds);
  // Stable across board polls (new line objects every few seconds): the memo keys
  // on the sorted id string, so the plan is re-requested (and an error cleared)
  // only when the ticked set really changes — not on every poll.
  const lineIdsKey = pickedLineIdsKey(lines, selectedIds);
  const lineIds = useMemo(() => lineIdsFromKey(lineIdsKey), [lineIdsKey]);
  const orderColorMap = useMemo(() => {
    const m = new Map<number, number>();
    for (const l of lines) if (!m.has(l.orderNumber)) m.set(l.orderNumber, m.size);
    return m;
  }, [lines]);
  const toggleLine = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const [plan, setPlan] = useState<CutPlan | null>(null);
  const [lengthText, setLengthText] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const lengthMm = Number.parseInt(lengthText, 10);
  const lengthInvalid =
    lengthText.trim() !== "" && (!Number.isFinite(lengthMm) || lengthMm < FRAME_LENGTH_MIN_MM || lengthMm > FRAME_LENGTH_MAX_MM);
  const dirty = plan !== null && lengthText.trim() !== "" && !lengthInvalid && lengthMm !== plan.frameLengthMm;
  // After a failed plan request nothing is shown: «Пересчитать» retries it.
  const canRetry = plan === null && error !== null && !lengthInvalid;

  // Frame length of the shown plan (kept when the ticked lines change); last request wins.
  const appliedLengthRef = useRef<number | undefined>(undefined);
  // Frame length the roll layout uses (production setting): the first plan's length.
  const [defaultLengthMm, setDefaultLengthMm] = useState<number | null>(null);
  const requestSeq = useRef(0);
  const loadPlan = useCallback(
    async (frameLengthMm?: number) => {
      const seq = ++requestSeq.current;
      if (lineIds.length === 0) {
        setPlan(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const p = await postCutFrame<CutPlan>({ kind: "plan", orderLineIds: lineIds, ...(frameLengthMm ? { frameLengthMm } : {}) }, c);
        if (seq !== requestSeq.current) return;
        appliedLengthRef.current = p.frameLengthMm;
        if (!frameLengthMm) setDefaultLengthMm((d) => d ?? p.frameLengthMm);
        setPlan(p);
        setLengthText(String(p.frameLengthMm));
      } catch (e) {
        if (seq !== requestSeq.current) return;
        // Never show the previous plan's frames (and their Печать / Рез) under an error.
        setPlan(null);
        setError(e instanceof Error ? e.message : c.errPlan);
      } finally {
        if (seq === requestSeq.current) setLoading(false);
      }
    },
    [lineIds, c],
  );

  // First load, and again whenever the ticked lines change (same frame length).
  useEffect(() => {
    void loadPlan(appliedLengthRef.current);
  }, [loadPlan]);

  // Not the roll layout's frames: other ticks or another frame length renumber them.
  const differsFromRoll =
    selectedIds.size !== defaultIds.size ||
    [...selectedIds].some((id) => !defaultIds.has(id)) ||
    (plan !== null && defaultLengthMm !== null && plan.frameLengthMm !== defaultLengthMm);
  const resetToRollDefaults = useCallback(() => {
    setSelectedIds(defaultIds);
    if (defaultLengthMm !== null && appliedLengthRef.current !== defaultLengthMm) {
      appliedLengthRef.current = defaultLengthMm;
      setLengthText(String(defaultLengthMm));
      void loadPlan(defaultLengthMm);
    }
  }, [defaultIds, defaultLengthMm, loadPlan]);

  const recalcLengthMm = (): number | undefined =>
    lengthText.trim() !== "" && Number.isFinite(lengthMm) ? lengthMm : appliedLengthRef.current;

  const lineMap = useMemo(() => new Map((plan?.lines ?? []).map((l) => [l.id, l])), [plan]);

  // Thumbnails + traced lines of the shown plan, loaded after it (the plan stays fast).
  const [previews, setPreviews] = useState<Map<string, FilePreview> | null>(null);
  const [previewsLoading, setPreviewsLoading] = useState(false);
  const previewSeq = useRef(0);
  useEffect(() => {
    const seq = ++previewSeq.current;
    setPreviews(null);
    if (!plan || plan.frames.length === 0) {
      setPreviewsLoading(false);
      return;
    }
    setPreviewsLoading(true);
    void postCutFrame<{ files: FilePreview[] }>({ kind: "contours", orderLineIds: lineIds, frameLengthMm: plan.frameLengthMm }, c)
      .then((r) => {
        if (seq === previewSeq.current) setPreviews(new Map(r.files.map((f) => [f.fileId, f])));
      })
      .catch(() => {
        /* the preview keeps the analytic shapes */
      })
      .finally(() => {
        if (seq === previewSeq.current) setPreviewsLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per shown plan
  }, [plan]);
  // Per file of the plan: what the workshop should look at (fallback, keyed background, white borders, stretched).
  const fileNotes = useMemo(() => {
    if (!previews || !plan) return [];
    const tracedLineIds = new Set(plan.lines.filter((l) => l.cut.shape === "traced").map((l) => l.id));
    const fileTraced = new Map<string, boolean>();
    for (const f of plan.frames) {
      for (const p of f.placements) if (p.fileId) fileTraced.set(p.fileId, (fileTraced.get(p.fileId) ?? false) || tracedLineIds.has(p.orderLineId));
    }
    const out: Array<{ fileId: string; fileName: string; texts: string[]; fallback: boolean }> = [];
    for (const [id, traced] of fileTraced) {
      const p = previews.get(id);
      if (!p) continue;
      const texts: string[] = [];
      const fallback = traced && p.cutD == null;
      if (fallback) texts.push(c.tracedFallback);
      if (traced && p.backgroundRemoved) texts.push(c.backgroundRemoved);
      if (traced && p.thinPartsWidened) texts.push(c.thinPartsWidened);
      if (p.aspectMismatch) texts.push(c.aspectMismatch);
      if (texts.length) out.push({ fileId: id, fileName: p.fileName, texts, fallback });
    }
    return out;
  }, [previews, plan, c]);
  const pieces = plan?.frames.reduce((s, f) => s + f.placements.length, 0) ?? 0;

  // A frame's PRINT file moves the waiting lines on it to «Печатается» (owner, 2026-12-19);
  // the CUT file does not (as the sticker / postcard Purcell CUT buttons).
  const printing = useDownloadMarksPrinting();
  const markFramesPrinted = async (frameIndexes: readonly number[]): Promise<void> => {
    if (!plan || frameIndexes.length === 0) return;
    const ids = new Set(
      plan.frames.filter((f) => frameIndexes.includes(f.index)).flatMap((f) => f.placements.map((p) => p.orderLineId)),
    );
    await printing.markDownloaded(lines.filter((l) => ids.has(l.orderLineId)));
  };

  async function downloadOne(frameIndex: number, kind: "print" | "cut"): Promise<void> {
    if (!plan) return;
    const { downloadUrl } = await postCutFrame<{ downloadUrl: string }>(
      { kind, orderLineIds: lineIds, frameLengthMm: plan.frameLengthMm, frameIndex },
      c,
    );
    clickDownload(downloadUrl);
  }

  async function onDownload(frameIndex: number, kind: "print" | "cut"): Promise<void> {
    setBusy(`${frameIndex}:${kind}`);
    setError(null);
    try {
      await downloadOne(frameIndex, kind);
      if (kind === "print") await markFramesPrinted([frameIndex]);
    } catch (e) {
      setError(e instanceof Error ? e.message : c.errBuild);
    } finally {
      setBusy(null);
    }
  }

  async function onDownloadAll(): Promise<void> {
    if (!plan) return;
    const jobs = plan.frames.flatMap((f) => [
      [f.index, "print"],
      [f.index, "cut"],
    ]) as Array<[number, "print" | "cut"]>;
    setBusy("all");
    setError(null);
    setProgress({ done: 0, total: jobs.length });
    const printed: number[] = [];
    try {
      for (let i = 0; i < jobs.length; i++) {
        const [idx, kind] = jobs[i]!;
        await downloadOne(idx, kind);
        if (kind === "print") printed.push(idx);
        setProgress({ done: i + 1, total: jobs.length });
        // Let the browser start the download before the next one.
        await new Promise((r) => setTimeout(r, 400));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : c.errBuild);
    } finally {
      setBusy(null);
      setProgress(null);
    }
    // Frames whose PRINT got out, even when a later file failed.
    await markFramesPrinted(printed);
  }

  const title = c.title;
  return (
    <BodyPortal>
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <div
        className="max-h-[92dvh] w-full max-w-3xl overflow-y-auto overscroll-contain rounded-t-2xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-xl sm:max-h-[90vh] sm:rounded-xl sm:pb-4"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="cut-layout-modal"
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold text-gray-900">
              <Scissors className="h-4 w-4" aria-hidden />
              {title} · {group.label}
            </h2>
            <p className="mt-0.5 text-[11px] text-gray-500">
              {plan
                ? c.summary(
                    plan.frames.length,
                    plan.frameWidthMm,
                    plan.frameLengthMm,
                    plan.frames[plan.frames.length - 1]?.lengthMm ?? plan.frameLengthMm,
                    pieces,
                    Math.round(plan.frames.length * plan.frameWidthMm) / 1000,
                  )
                : c.linesCount(lineIds.length)}
            </p>
            <p className="mt-0.5 text-[11px] text-gray-500">
              {c.hint}
            </p>
            {held > 0 && <p className="mt-0.5 text-[11px] text-gray-500">{c.heldLines(held)}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={c.close}
            className="shrink-0 rounded-lg p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
          >
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>

        {lines.length > 1 && (
          <div className="mb-3">
            <LineSelectionPanel
              lines={lines}
              selectedLineIds={selectedIds}
              orderColorMap={orderColorMap}
              onToggle={toggleLine}
              onSelectAll={() => setSelectedIds(new Set(lines.map((l) => l.orderLineId)))}
              onDeselectAll={() => setSelectedIds(new Set())}
            />
          </div>
        )}

        <div className="mb-3 flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1 text-[11px] font-medium text-gray-700">
            {c.frameLength}
            <input
              type="number"
              inputMode="numeric"
              min={FRAME_LENGTH_MIN_MM}
              max={FRAME_LENGTH_MAX_MM}
              step={10}
              value={lengthText}
              onChange={(e) => setLengthText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (dirty || canRetry) && void loadPlan(recalcLengthMm())}
              aria-invalid={lengthInvalid}
              className={
                lengthInvalid
                  ? "h-9 w-28 rounded-lg border border-red-300 px-2.5 text-sm tabular-nums text-gray-900 outline-none focus:ring-2 focus:ring-red-200"
                  : "h-9 w-28 rounded-lg border border-gray-300 px-2.5 text-sm tabular-nums text-gray-900 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100"
              }
            />
          </label>
          <Button variant="outline" type="button" disabled={!(dirty || canRetry) || loading || busy !== null} onClick={() => void loadPlan(recalcLengthMm())}>
            <RefreshCw className="h-4 w-4" aria-hidden />
            {c.recalc}
          </Button>
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              disabled={!plan || plan.frames.length === 0 || dirty || loading || busy !== null}
              onClick={() => void onDownloadAll()}
              data-testid="cut-layout-download-all"
            >
              {busy === "all" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}
              {progress ? c.downloading(progress.done, progress.total) : c.downloadAll}
            </Button>
          </div>
        </div>
        {plan && plan.frames.length > 0 && <p className="-mt-1 mb-2 text-right text-[11px] text-gray-500">{c.rollViaLayoutHint}</p>}
        {lengthInvalid && (
          <p className="mb-2 text-[11px] text-red-600">
            {c.lengthRange(FRAME_LENGTH_MIN_MM, FRAME_LENGTH_MAX_MM)}
          </p>
        )}
        {dirty && <p className="mb-2 text-[11px] text-sky-700">{c.recalcToDownload}</p>}
        {plan && plan.unplacedCount > 0 && (
          <p className="mb-2 text-[11px] text-red-600">{c.unplaced(plan.unplacedCount)}</p>
        )}
        {plan?.lines.some((l) => l.cut.shape === "traced") && (
          <p className="mb-2 text-[11px] text-gray-500">
            {c.tracedNote}
          </p>
        )}
        {previewsLoading && (
          <p className="mb-2 flex items-center gap-1.5 text-[11px] text-gray-500">
            <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
            {c.contoursLoading}
          </p>
        )}
        {fileNotes.length > 0 && (
          <div
            className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-900"
            data-testid={fileNotes.some((f) => f.fallback) ? "cut-layout-traced-fallback" : "cut-layout-file-notes"}
          >
            {fileNotes.map((f) => (
              <p key={f.fileId} className="[overflow-wrap:anywhere]">
                «{f.fileName}»: {f.texts.join("; ")}
              </p>
            ))}
          </div>
        )}
        {differsFromRoll && (
          <div
            className="mb-2 flex flex-wrap items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800"
            data-testid="cut-layout-custom-warning"
          >
            <span className="min-w-0 flex-1">{c.customPickWarning}</span>
            <button
              type="button"
              disabled={loading || busy !== null}
              onClick={resetToRollDefaults}
              className="shrink-0 rounded px-1.5 py-0.5 font-medium text-amber-900 underline hover:bg-amber-100 disabled:opacity-40"
            >
              {c.resetToRollDefaults}
            </button>
          </div>
        )}
        {error && <p className="mb-2 text-[11px] text-red-600">{error}</p>}
        <DownloadMovedNotice moved={printing.moved} className="mb-2 space-y-0.5 text-[11px]" />

        {lines.length === 0 ? (
          <p className="text-xs text-gray-500">{c.noLines}</p>
        ) : lineIds.length === 0 ? (
          <p className="text-xs text-gray-500">{c.noneSelected}</p>
        ) : loading && !plan ? (
          <p className="flex items-center gap-2 py-8 text-xs text-gray-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            {c.computing}
          </p>
        ) : plan ? (
          <div className={dirty || loading ? "grid grid-cols-2 items-start gap-3 opacity-50 sm:grid-cols-4" : "grid grid-cols-2 items-start gap-3 sm:grid-cols-4"}>
            {plan.frames.map((f) => (
              <div key={f.index} className="rounded-lg border border-gray-200 bg-gray-50 p-2" data-testid="cut-layout-frame">
                <div className="mb-1 flex items-center justify-between gap-1 text-[11px] text-gray-600">
                  <span className="font-semibold text-gray-900">{f.label}</span>
                  <span className="tabular-nums" data-testid="cut-layout-frame-size">
                    {c.frameSize(plan.frameWidthMm, f.lengthMm)}
                  </span>
                  <span>{c.pieces(f.placements.length)}</span>
                </div>
                <FramePreview plan={plan} frame={f} lines={lineMap} previews={previews} c={c} />
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    className="h-7 px-1 text-xs"
                    disabled={dirty || busy !== null}
                    onClick={() => void onDownload(f.index, "print")}
                  >
                    {busy === `${f.index}:print` ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                    {c.print}
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    type="button"
                    className="h-7 px-1 text-xs"
                    disabled={dirty || busy !== null}
                    onClick={() => void onDownload(f.index, "cut")}
                  >
                    {busy === `${f.index}:cut` ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                    {c.cut}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
    </BodyPortal>
  );
}
